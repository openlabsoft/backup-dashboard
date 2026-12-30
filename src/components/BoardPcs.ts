import type { JobView } from "@/lib/types";

// The program sends the whole list again when one thing in it changes. Here every PC keeps the backups it had as long as nothing about them is new, so that only what changed is worked out again.
const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((key) => same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
};
// What is done is only added to at one end and taken away at the other: its ends tell whether it is the same.
function sameJob(a: JobView, b: JobView) {
  if (a === b) return true;
  const { log: one, ...rest } = a, { log: other, ...its } = b;
  return one.length === other.length && same(one[0], other[0]) && same(one.at(-1), other.at(-1)) && same(rest, its);
}

export const pcOf = (job: JobView) => job.pc ?? "";
export type Own = Map<string, JobView[]>;
export function sorter() {
  let given: JobView[] | undefined, last: Own = new Map();
  return (jobs: JobView[]): Own => {
    if (jobs === given) return last;
    const all: Own = new Map();
    for (const job of jobs) {
      const own = all.get(pcOf(job));
      if (own) own.push(job);
      else all.set(pcOf(job), [job]);
    }
    for (const [pc, own] of all) {
      const before = last.get(pc);
      if (before?.length === own.length && own.every((job, i) => sameJob(before[i], job))) all.set(pc, before);
    }
    given = jobs;
    return (last = all);
  };
}

// Something that is told of the backups of a PC, worked out once as long as they stay the same.
export function once<T>(work: (jobs: JobView[]) => T) {
  const known = new WeakMap<JobView[], { is: T }>();
  return (jobs: JobView[]): T => {
    const was = known.get(jobs);
    if (was) return was.is;
    const is = work(jobs);
    known.set(jobs, { is });
    return is;
  };
}
