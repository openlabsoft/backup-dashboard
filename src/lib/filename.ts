import path from "node:path";
import type { Job, JobType } from "./types";

// What the files and folders of a backup are called: a start of one's own, then the date. No two backups share a start.
export const FIRST: Record<JobType, string> = { folder: "folder", perforce: "perforce", svn: "svn", gitea: "gitea", forgejo: "forgejo", gitlab: "gitlab" };
const same = (s: string) => s.normalize("NFC").toLowerCase();

// The wanted one, or else with the first number that is free: perforce, perforce-02, perforce-03.
export function free(wanted: string, taken: string[], numbered = (n: string) => `${wanted}-${n}`) {
  const all = new Set(taken.map(same));
  for (let n = 1; ; n++) {
    const one = n === 1 ? wanted : numbered(String(n).padStart(2, "0"));
    if (!all.has(same(one))) return one;
  }
}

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
