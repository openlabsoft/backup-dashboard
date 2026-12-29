import type { Job, JobType } from "@/lib/types";

// What can be backed up, in the order of the menu.
export const TYPE_NAME: Record<JobType, string> = { folder: "일반 폴더", gitea: "Gitea", perforce: "퍼포스", forgejo: "Forgejo", gitlab: "GitLab", svn: "SVN" };
export const TYPES = Object.keys(TYPE_NAME) as JobType[];

// A backup without a name goes by its kind.
export const nameOf = (job: Pick<Job, "name" | "type">) => job.name || TYPE_NAME[job.type];
