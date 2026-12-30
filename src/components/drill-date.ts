import { nextDrill } from "@/lib/schedule";
import type { JobView } from "@/lib/types";
import { time } from "./format";

export function nextOf(...jobs: JobView[]) {
  let first: number | null = null;
  for (const job of jobs) {
    if (!job.drill || job.draft || job.method === "sync") continue;
    const next = job.drillNext ?? nextDrill(job, { drill: job.drilled ?? undefined });
    if (next !== null && Number.isFinite(next) && (first === null || next < first)) first = next;
  }
  return first === null ? "" : time(new Date(first).toISOString());
}
