import { HELD } from "./held";
import type { JobType } from "./types";

export const TYPE_NAME: Record<JobType, string> = { folder: "일반 폴더", gitea: "Gitea", perforce: "퍼포스", forgejo: "Forgejo", gitlab: "GitLab", svn: "SVN", ...HELD };

export const no2 = (n: number) => String(n).padStart(2, "0"); // of a date or a time
const same = (s: string) => s.normalize("NFC").toLowerCase();

// The wanted one, or else with the first number that is free: perforce, perforce-02, perforce-03.
export function free(wanted: string, taken: string[], numbered = (n: string) => `${wanted}-${n}`) {
  const all = new Set(taken.map(same));
  for (let n = 1; ; n++) {
    const one = n === 1 ? wanted : numbered(String(n).padStart(2, "0"));
    if (!all.has(same(one))) return one;
  }
}

// Only card names start at 01. File prefixes keep their unnumbered first choice.
export function cardName(type: JobType, jobs: { name: string }[], virtual = false) {
  const label = (virtual ? "가상 " : "") + TYPE_NAME[type];
  return free(label + " 01", jobs.map((job) => job.name), (n) => label + " " + n);
}
