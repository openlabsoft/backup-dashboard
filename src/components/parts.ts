import type { Job, JobView } from "@/lib/types";

// Under which name a part of the settings of a backup is remembered as folded or not.
export const partOf = (job: Job, part: string) => `set ${(job as JobView).pc ?? ""} ${(job as JobView).id} ${part}`;
