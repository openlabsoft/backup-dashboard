import { free } from "./names";
import path from "node:path";
import { FIRST } from "./steps";
import type { Job } from "./types";

export { free };

// Backups from before every kind had a start of its own go on with what they had until they are saved again.
const inCloud = (job: Job) => job.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").trim() || job.type;
export const cloudStart = (job: Job) => job.prefix ?? (job.type === "gitea" ? "gitea" : inCloud(job));
export const zipStart = (job: Job) => job.prefix ?? (job.type === "folder" ? path.basename(job.source) || "folder" : FIRST[job.type]); // a whole drive has no name

// What the settings show for each: what was set, or what it would get now.
export function starts(jobs: Job[]): Map<string, string> {
  const taken = jobs.flatMap((j) => j.prefix ?? []);
  return new Map(jobs.map((job) => {
    if (job.prefix !== undefined) return [job.id, job.prefix];
    const one = free((job.drive ? cloudStart(job) : zipStart(job)).slice(0, 56), taken);
    taken.push(one);
    return [job.id, one];
  }));
}
