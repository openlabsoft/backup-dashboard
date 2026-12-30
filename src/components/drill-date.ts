import { drillDate } from "@/lib/schedule";
import type { JobView } from "@/lib/types";
import { time } from "./format";

// Use the owning PC's calendar. Older PCs supply only their next backup.
function forecast(job: JobView) {
  if (!job.enabled || !job.drill || job.draft || job.method === "sync") return null;
  return job.drillNext ?? drillDate(job, {
    drill: job.drilled ?? undefined, lastSuccess: job.lastSuccess ?? undefined,
  }, job.next ? Date.parse(job.next) : null);
}

export function nextOf(...jobs: JobView[]) {
  let first: number | null = null;
  for (const job of jobs) {
    const next = forecast(job);
    if (next !== null && Number.isFinite(next) && (first === null || next < first)) first = next;
  }
  return first === null ? "" : time(new Date(first).toISOString());
}
