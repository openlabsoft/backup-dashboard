import { FIXED } from "./fixed";
import type { JobView, LogEntry } from "./types";

// What the two lines at the top of the page show of all cards: the backups that ended last, and the cards with a regular restore test, the one that was tested last first. No more than so many of each are sent, and drawn.
// For the program, for real cards as for virtual ones, and for the page, which puts both together.
export type Ended = { job: string } & Pick<LogEntry, "at" | "ok" | "message" | "size" | "durationMs">;
export type Lines = { done: Ended[]; drills: string[] };
type Timed<T> = { at: number; one: T };

// The newest ones without sorting all: there can be tens of thousands. Those of the same moment stay in the order they came in.
function newest<T>(all: Iterable<Timed<T>>, most: number): T[] {
  let kept: Timed<T>[] = [], least = -Infinity;
  const cut = () => { kept = kept.sort((a, b) => b.at - a.at).slice(0, most); if (kept.length === most) least = kept[most - 1].at; };
  for (const one of all) if (one.at > least || kept.length < most) { kept.push(one); if (kept.length >= most * 2) cut(); }
  cut();
  return kept.map(({ one }) => one);
}

function* ended(jobs: Iterable<JobView>): Generator<Timed<Ended>> {
  for (const job of jobs) for (const { cancelled, at, ok, message, size, durationMs } of job.log) if (!cancelled) yield { at: Date.parse(at), one: { job: job.id, at, ok, message, size, durationMs } };
}
function* tested<T>(jobs: Iterable<JobView>, of: (job: JobView) => T): Generator<Timed<T>> {
  for (const job of jobs) if (job.drill) yield { at: Date.parse(job.drilling?.at ?? job.drilled?.at ?? "") || 0, one: of(job) };
}
export const linesOf = (jobs: JobView[]): Lines => ({ done: newest(ended(jobs), FIXED.done), drills: newest(tested(jobs, ({ id }) => id), FIXED.drills) });

// On the page: what was sent of the real and of the virtual ones, with their cards. A card that has not come in yet, or is gone, is left out.
export function linesFor(jobs: JobView[], all: Lines[]) {
  const by = new Map(jobs.map((job) => [job.id, job]));
  const done = all.flatMap((lines) => lines.done).flatMap((entry) => { const job = by.get(entry.job); return job ? [{ at: Date.parse(entry.at), one: { job, entry } }] : []; });
  return { done: newest(done, FIXED.done), drills: newest(tested(all.flatMap((lines) => lines.drills).flatMap((id) => by.get(id) ?? []), (job) => job), FIXED.drills) };
}
