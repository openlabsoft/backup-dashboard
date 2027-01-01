import { useEffect, useRef, useState } from "react";
import { countAt, made } from "@/lib/kept-log";
import type { Page } from "@/lib/pages";
import { placesOf } from "@/lib/places";
import type { JobView, LogEntry } from "@/lib/types";
import { ask } from "./ask";
import { bytes } from "./format";
import { everyPage, paged, query } from "./paged";

export * from "@/lib/kept-log";
export const sumText = ({ sum, exact }: { sum: number; exact: boolean }) => (sum ? (exact ? `총 ${bytes(sum)}` : `${`총 ${bytes(sum)}`} 이상`) : "");

// What the log says of the backups that are still kept, the newest first: never of all there ever were.
export async function keptLog(job: JobView): Promise<LogEntry[]> {
  const entries = await everyPage<Entry>((after) => paged<Page<Entry>>(job.pc ?? "", `/api/jobs/${job.id}/log/page${query({ kept: "yes", after })}`, async () => {
    const items = (await ask<{ log?: LogEntry[] }>(`/api/jobs/${job.id}/log`)).log!.map((entry, i): Entry => ({ ...entry, id: `${entry.at} ${i}` }));
    return { items, total: items.length };
  }), ({ id }) => id);
  return entries;
}
type Entry = LogEntry & { id: string };

// The eggs and the rows for each place ask in the same React commit.
// Share just that request, never a response from an earlier refresh.
const reading = new Map<string, Promise<LogEntry[]>>();
function readLog(job: JobView) {
  const current = reading.get(job.id);
  if (current) return current;
  const request = keptLog(job);
  reading.set(job.id, request);
  queueMicrotask(() => reading.delete(job.id));
  return request;
}

// Its last few entries come with the job. Those of all that are kept are fetched when they are asked for, or when they do not tell the size of every backup.
// `need`: only so many of the newest are shown.
export function useLog(job: JobView, asked: boolean, need = Infinity): [LogEntry[], (change: (log: LogEntry[]) => LogEntry[]) => void] {
  const [log, setLog] = useState<LogEntry[]>(job.log);
  const now = useRef(job);
  useEffect(() => { now.current = job; });
  const newest = job.log[0]?.at;
  const counts = JSON.stringify(job.counts);
  const whole = asked || placesOf(job).some(({ id }) => made(job, job.log, id).length < Math.min(need, countAt(job, id) ?? 0));
  useEffect(() => {
    if (!whole) return;
    let left = false;
    readLog(now.current).then((log) => { if (!left) setLog(log); }).catch(() => { /* the latest ones are known anyway */ });
    return () => { left = true; };
  }, [whole, job.id, newest, job.count, counts]);
  if (!whole) return [job.log, setLog];
  // Where the files of an older one lie is only told with those that are kept.
  const names = new Map(log.map((e) => [e.at, e.names]));
  return [log[0]?.at === newest ? log : [...job.log.map((e) => (e.names ? e : { ...e, names: names.get(e.at) })), ...log], setLog];
}
