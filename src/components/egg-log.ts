import { useEffect, useState } from "react";
import type { JobView, LogEntry } from "@/lib/types";
import { FIRST_PLACE, placesOf } from "@/lib/places";
import { fileOf } from "@/lib/steps";
import { ask } from "./ask";
import { bytes } from "./format";
import { logs, OURS } from "./pretend-state";

// Each place has a name of its own for it. An older entry only knows that of the first one.
export const calledAt = (e: LogEntry, id: string) => (e.names ? e.names[id] : id === FIRST_PLACE ? fileOf(e.message) : undefined);
// The backups that were made, the newest first. A run that found nothing changed made no new one, so only those with a name count.
// The first occurrence wins even if it failed or was removed.
export function retained(log: LogEntry[]) {
  const seen = new Set<string>();
  return log.filter((e) => {
    if (seen.has(e.message)) return false;
    seen.add(e.message);
    return e.ok && !e.gone;
  });
}

export const made = (job: JobView, log: LogEntry[], id?: string) => job.method === "sync"
  ? log.filter((e) => e.ok)
  : retained(log).filter((e) => id ? calledAt(e, id) : fileOf(e.message));
export const countAt = (job: JobView, id: string) => (job.more?.length ? (job.counts ? job.counts[id] : id === FIRST_PLACE ? job.count : job.saved?.[id]?.count) : job.count) ?? null;
export const mostOf = (job: JobView) => (job.method === "sync" ? 1 : job.keep);

// How many are kept at one place, and how big they are together. `exact`: not when the size of an older one was not written down.
export function keptAt(job: JobView, log: LogEntry[], id: string) {
  const count = countAt(job, id), n = Math.min(mostOf(job), count ?? 0);
  const entries = made(job, log, id), kept = entries.slice(0, n);
  return { count, last: entries[0], sum: kept.reduce((all, e) => all + (e.size ?? 0), 0), exact: kept.length === n && kept.every((e) => e.size !== undefined) };
}
export const sumText = ({ sum, exact }: { sum: number; exact: boolean }) => (sum ? (exact ? `총 ${bytes(sum)}` : `${`총 ${bytes(sum)}`} 이상`) : "");

// The eggs and the rows for each place ask in the same React commit.
// Share just that request, never a response from an earlier refresh.
const reading = new Map<string, Promise<{ log?: LogEntry[] }>>();
function readLog(id: string) {
  const current = reading.get(id);
  if (current) return current;
  const request = ask<{ log?: LogEntry[] }>(`/api/jobs/${id}/log`);
  reading.set(id, request);
  queueMicrotask(() => reading.delete(id));
  return request;
}

// Its last few entries come with the job. All of them are fetched when they are asked for, or when they do not tell the size of every backup.
export function useLog(job: JobView, asked: boolean): [LogEntry[], (change: (log: LogEntry[]) => LogEntry[]) => void] {
  const [log, setLog] = useState<LogEntry[]>(job.log);
  const newest = job.log[0]?.at;
  const counts = JSON.stringify(job.counts);
  const whole = asked || placesOf(job).some(({ id }) => made(job, job.log, id).length < (countAt(job, id) ?? 0));
  useEffect(() => {
    if (!whole) return;
    let left = false;
    readLog(job.id).then((body) => { if (!left && body.log) setLog(body.log); }).catch(() => { /* the latest ones are known anyway */ });
    return () => { left = true; };
  }, [whole, job.id, newest, job.count, counts]);
  if (job.id.startsWith(OURS)) return [logs.get(job.id) ?? job.log, setLog];
  if (!whole) return [job.log, setLog];
  return [log[0]?.at === newest ? log : [...job.log, ...log], setLog];
}
