import { FIXED } from "./fixed";
import type { JobView } from "./types";

export type State = "running" | "queued" | "next";
export type Turn = { job: JobView; at: number; state: State };

// Its time has come and gone, and it has not begun. turns() tells such a one at the present moment.
export const isOverdue = (job: JobView, now: number) => !job.draft && job.enabled && !!job.next && job.status !== "running" && job.status !== "queued" && Date.parse(job.next) < now - FIXED.late;
export const isLate = ({ job, at, state }: Turn, now: number) => state === "next" && at <= now + 60_000 && isOverdue(job, now);

// When a backup will be until then. How those before it ended is told in the line of what is done alone. The first time comes from the program, the ones after it from the settings.
export function turns(job: JobView, now: number, until: number): Turn[] {
  if (job.draft) return [];
  const all: Turn[] = [];
  const busy = job.status === "running" || job.status === "queued";
  if (busy) all.push({ job, at: now, state: job.status === "running" ? "running" : "queued" });
  if (!job.enabled || !job.next) return all;
  const first = Date.parse(job.next);
  if (!busy || first > now) all.push({ job, at: Math.max(first, now), state: "next" });
  const days = daysFrom(first, job.time, until);
  for (let n = 1; n < days.length; n++) {
    const { at, weekday } = days[n];
    if (at > until) return all;
    if (at > now && (job.weekdays?.length ? job.weekdays.includes(weekday) : n % Math.max(1, job.days) === 0)) all.push({ job, at, state: "next" });
  }
  return all;
}

// The same time on each day from the first one on. Most backups share their time with others, so it is worked out once for all of them.
type Day = { at: number; weekday: number };
const known = new Map<string, Day[]>();
const MOST = 5000; // before it starts over
function daysFrom(first: number, time: string | undefined, until: number): Day[] {
  const begin = new Date(first), [hour, minute] = (time ?? "").split(":").map(Number);
  const key = time ? `${begin.toDateString()} ${time}` : `${first}`;
  if (known.size > MOST) known.clear();
  let days = known.get(key);
  if (!days) known.set(key, days = [{ at: first, weekday: begin.getDay() }]);
  while (days.length < 2 || days[days.length - 1].at <= until) {
    const day = new Date(first);
    day.setDate(day.getDate() + days.length);
    if (time) day.setHours(hour, minute, 0, 0);
    days.push({ at: day.getTime(), weekday: day.getDay() });
  }
  return days;
}
