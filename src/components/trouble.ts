import type { JobStatus, JobView } from "@/lib/types";

// Its last backup failed, or it could not back up now. That has to be seen at once: its band and the queue turn red until it works again.
const WORD: Partial<Record<JobStatus, string>> = { failed: "실패", retry: "실패", disconnected: "연결 안 됨", space: "공간 부족", late: "밀림" };
export const trouble = (job: JobView): string | undefined => WORD[job.status];
