import { FIRST_PLACE, placesOf } from "./places";
import { isPre } from "./pre";
import { fileOf } from "./steps";
import type { JobView, LogEntry } from "./types";

// What the log of a card tells of the backups that are kept. For the page and for the program.

// Each place has a name of its own for it, and none once its file there was deleted. An older entry only knows that of the first one.
export const calledAt = (e: LogEntry, id: string) => (e.goneAt?.includes(id) ? undefined : e.names ? e.names[id] : id === FIRST_PLACE ? fileOf(e.message) : undefined);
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

export const made = (job: Pick<JobView, "method">, log: LogEntry[], id?: string) => job.method === "sync"
  ? log.filter((e) => e.ok)
  : retained(log).filter((e) => id ? calledAt(e, id) : fileOf(e.message));
export const countAt = (job: JobView, id: string) => (job.more?.length ? (job.counts ? job.counts[id] : id === (job.placeId ?? FIRST_PLACE) ? job.count : job.saved?.[id]?.count) : job.count) ?? null;
export const mostOf = (job: Pick<JobView, "method" | "keep" | "over">) => (job.method === "sync" ? 1 : job.over ? Infinity : job.keep);

// Those from before a restore lie there too, but are counted for themselves.
const preIn = (kept: LogEntry[], id: string) => kept.filter((e) => isPre(calledAt(e, id) ?? fileOf(e.message))).length;
export const ordinary = ({ count, pre = 0 }: { count: number | null; pre?: number }) => Math.max(0, (count ?? 0) - pre);

// How many are kept at one place, and how big they are together. `exact`: not when the size of an older one was not written down.
export const keptAt = (job: JobView, log: LogEntry[], id: string) => keptOf(job, log, id, countAt(job, id));
export function keptOf(job: Pick<JobView, "method" | "keep" | "over">, log: LogEntry[], id: string, count: number | null) {
  const n = Math.min(mostOf(job), count ?? 0);
  const entries = made(job, log, id), kept = entries.slice(0, n);
  return { count, last: entries[0], sum: kept.reduce((all, e) => all + (e.size ?? 0), 0), exact: kept.length === n && kept.every((e) => e.size !== undefined), pre: preIn(kept, id) };
}

// ---- The kept backups in parts, for the popup with all of them

// nth: how many are newer, counted over all places; in: the places where it lies.
export type Laid = LogEntry & { nth: number; in: string[] };
type Sum = { count: number | null; bytes: number; exact: boolean; pre?: number };
// known: how many of this place the log tells of; all: of every place together; names: how many of those can be ticked.
export type Shelf = { items: Laid[]; known: number; all: number; names: number; sums: Record<string, Sum> };
// log: the newest first.
export function laidOut(job: JobView, log: LogEntry[]) {
  const places = placesOf(job), found = new Map<LogEntry, string[]>();
  for (const { id } of places) {
    for (const e of made(job, log, places.length > 1 ? id : undefined).slice(0, Math.min(mostOf(job), countAt(job, id) ?? 0))) found.set(e, [...found.get(e) ?? [], id]);
  }
  return log.filter((e) => found.has(e)).map((e, nth): Laid => ({ ...e, nth, in: found.get(e)! }));
}
export function shelfOf(job: JobView, log: LogEntry[], place: string, start: number, count: number): Shelf {
  const all = laidOut(job, log), here = all.filter((e) => e.in.includes(place));
  return {
    items: here.slice(start, start + count), known: here.length, all: all.length, names: all.filter((e) => fileOf(e.message)).length,
    sums: Object.fromEntries(placesOf(job).map(({ id }) => { const { count, sum: bytes, exact, pre } = keptAt(job, log, id); return [id, { count, bytes, exact, ...(pre && { pre }) }]; })),
  };
}
