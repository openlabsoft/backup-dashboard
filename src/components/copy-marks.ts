import { useEffect, useEffectEvent, useState } from "react";
import type { Drive, JobView, StoreView } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import { copiedTo } from "./Copies";

// Which backups of a virtual card lie in which copy store, by the name of the file: marked on their eggs.
type Mark = { id: string; title: string; drive?: Pick<Drive, "s3"> };
const NONE = new Map<string, Mark[]>();
export function useCopyMarks(job: JobView): Map<string, Mark[]> {
  const [marks, setMarks] = useState(NONE);
  const virtual = job.id.startsWith(OURS), key = `${job.id} ${job.count} ${(job as { copies?: number }).copies ?? 0}`;
  const read = useEffectEvent(async () => {
    const { stores } = await ask<{ stores: (StoreView & Mark & { many: number })[] }>(`/api/jobs/${job.id}/copies?has=no`), all = new Map<string, Mark[]>();
    for (const { id, title, drive, many } of stores) if (many) for (const name of await copiedTo(job, id)) all.set(name, [...(all.get(name) ?? []), { id, title, drive }]);
    return all;
  });
  useEffect(() => {
    if (!virtual) return;
    let left = false;
    read().then((all) => { if (!left) setMarks(all); }, () => { /* without them then */ });
    return () => { left = true; };
  }, [virtual, key]);
  return marks;
}
