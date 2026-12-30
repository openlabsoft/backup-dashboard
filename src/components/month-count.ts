import type { JobView, LogEntry } from "@/lib/types";
import type { Turn } from "./turns";

// How often a backup is made by its plan, for the calendar: what the plan did so far, and what it will still do.
// One that is tried again after a failure belongs to the same turn, and one that somebody started by hand to none.
export type Count = { at: number; done: boolean };
const DAY = 24 * 60 * 60 * 1000;
const SLACK = 1000; // a clock that was set a little

function atTime(from: number, days: number, time: string) {
  const [hour, minute] = time.split(":").map(Number);
  const day = new Date(from);
  day.setDate(day.getDate() + days);
  return day.setHours(hour, minute, 0, 0);
}

// The next turn after a backup, by the settings as they are now. The same as in lib/schedule.ts.
function turnAfter(job: JobView, start: number, end: number) {
  if (!job.time) return end + job.days * DAY;
  if (job.weekdays?.length) {
    for (let n = 0; n <= 7; n++) {
      const at = atTime(end, n, job.time);
      if (at > end && job.weekdays.includes(new Date(at).getDay())) return at;
    }
  }
  const every = Math.max(1, job.days);
  let at = atTime(start, every, job.time);
  for (let n = 2; at <= end; n++) at = atTime(start, n * every, job.time);
  return at;
}

// The first turn after the settings were saved.
function firstTurn(job: JobView, from: number) {
  if (!job.time) return 0;
  for (let n = 0; n <= 7; n++) {
    const at = atTime(from, n, job.time);
    if (at >= from && (!job.weekdays?.length || job.weekdays.includes(new Date(at).getDay()))) return at;
  }
  return from;
}

// log: in any order. turns: those of turns.ts, from now on.
export function counts(job: JobView, log: LogEntry[], turns: Turn[]): Count[] {
  const all: Count[] = [];
  const changed = Date.parse(job.scheduledFrom ?? "");
  let last: { start: number; end: number } | undefined; // the last turn, or a backup that went well: the plan goes on from there
  // What the plan was before the settings were saved is not known: then the first one of a day counts.
  const isTurn = (at: number, known: boolean) => {
    if (!known) return !all.length || new Date(all[all.length - 1].at).toDateString() !== new Date(at).toDateString();
    const from = Number.isNaN(changed) ? 0 : changed;
    const due = last ? turnAfter(job, last.start, last.end) : 0;
    return at >= (due && due >= from ? due : from ? firstTurn(job, from) : 0) - SLACK;
  };
  for (const entry of log.filter((e) => !e.cancelled).map((e) => ({ ...e, start: Date.parse(e.at) })).sort((a, b) => a.start - b.start)) {
    const turn = isTurn(entry.start, entry.start >= changed);
    if (turn) all.push({ at: entry.start, done: true });
    if (turn || entry.ok) last = { start: entry.start, end: entry.start + entry.durationMs };
  }
  for (const { at, state } of turns) {
    if (state !== "next" && job.trying) continue;
    const start = state === "running" ? job.progress?.began ?? at : at;
    if (!isTurn(start, true)) continue;
    all.push({ at: start, done: false });
    last = { start, end: start };
  }
  return all;
}

export function sum(all: Count[], from: number, to: number) {
  let done = 0, left = 0;
  for (const one of all) if (one.at >= from && one.at < to) { if (one.done) done++; else left++; }
  return { done, left, all: done + left };
}
