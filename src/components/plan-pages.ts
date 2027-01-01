import { readLog } from "@/lib/read-log";
import type { JobView, LogEntry } from "@/lib/types";
import { ask } from "./ask";
import { paged } from "./paged";
import { HERE, OURS } from "@/lib/virtual-id";
import { askAll, type Crowd } from "./virtual-line";

// The calendar and the statistics are worked out by each PC. Where one cannot do that, its logs are read here and the same is made of them.
type Next = { first?: number; after?: string };
type Maker<T> = { add: (job: JobView, log: LogEntry[]) => void; over: (next: Next) => T };

async function here<T>(jobs: JobView[], make: () => Maker<T>, next: Next, part: JobView[], wrong: string[]): Promise<T> {
  const all = make();
  const logs = await Promise.all(jobs.map((job) => readLog(job.id, (path) => ask(path)).catch((e: Error) => { part.push(job); wrong.push(e.message); return job.log; })));
  jobs.forEach((job, i) => all.add(job, logs[i]));
  return all.over(next);
}

// Virtual cards that are on no PC are asked for by themselves.
export const byPc = (jobs: JobView[]) => Map.groupBy(jobs, (job) => job.pc ?? (job.id.startsWith(OURS) ? HERE : ""));

// One answer from every PC with cards among these. part: those of which only the latest are known, as their PC cannot be asked. wrong: why. crowd: the virtual ones, which answer all together.
export async function fromAll<T>(jobs: JobView[], url: string, make: () => Maker<T>, next: Next = {}, part: JobView[] = [], wrong: string[] = [], crowd?: Crowd): Promise<T[]> {
  const real = byPc(jobs);
  return Promise.all([
    ...[...real].map(([pc, its]) => paged(pc, url, () => here(its, make, next, part, wrong)).catch((e: Error) => {
      wrong.push(e.message);
      const all = make();
      for (const job of its) { part.push(job); all.add(job, job.log); }
      return all.over(next);
    })),
    ...(crowd ? [askAll<T>(url, crowd).catch((e: Error) => { wrong.push(e.message); return make().over(next); })] : []),
  ]);
}
