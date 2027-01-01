import { missingOf } from "@/lib/missing-settings";
import type { JobView } from "@/lib/types";
import { exe } from "./me";

export const missing = (job: JobView) => missingOf(job, (name) => exe(name, job));
