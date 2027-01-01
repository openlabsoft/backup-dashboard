import { FIRST_PLACE, placesOf } from "./places";
import { calledAt, mostOf, retained } from "./kept-log";
import { fileOf, stepText } from "./steps";
import type { Job, JobView, LogEntry, Out } from "./types";

// What the statistics reckon with. For the page and for the program.

// One run that counts. A cancelled one does not, as in the calendar. size: what it added to the places it is kept at, added up.
export type Run<T extends Job = JobView> = { job: T; at: number; ok: boolean; size: number; ms: number; step: string; message: string };

// Include today, or the current month for the twelve monthly bars. Use local calendar boundaries across DST.
export function runningStart(span: "week" | "month" | "year", now: number, offset = 0) {
  const date = new Date(now), y = date.getFullYear(), m = date.getMonth();
  return span === "year" ? new Date(y, m + 1 + (offset - 1) * 12, 1).getTime()
    : new Date(y, m, date.getDate() + 1 + (offset - 1) * (span === "week" ? 7 : 30)).getTime();
}

// A backup that is kept equal to the original is one folder. Every run tells how big all of it is, but only what it grew by is new.
const isSync = (job: Job, e: LogEntry) => job.method === "sync" && !fileOf(e.message);
export function runsOf<T extends Job>(job: T, log: LogEntry[]): Run<T>[] {
  let before = 0;
  return [...log].reverse().flatMap((e): Run<T>[] => {
    if (e.cancelled) return [];
    let size = e.ok ? e.size ?? 0 : 0;
    // A measured zero resets the baseline. Failed and unmeasured runs do not.
    if (e.ok && e.size !== undefined && isSync(job, e)) [size, before] = [Math.max(0, size - before), size];
    const places = e.names ? Object.keys(e.names).length || placesOf(job).length : 1;
    return [{ job, at: Date.parse(e.at), ok: e.ok, size: size * places, ms: e.durationMs, step: stepText(e), message: e.message }];
  });
}

// What the backups that are still there take, at every place: counted as on the backup card, see Eggs.tsx. sure: false when the size of one of them was not written down, or a place cannot be looked at.
export function taken(job: JobView, log: LogEntry[]): { size: number; sure: boolean } {
  const sync = job.method === "sync";
  const good = sync ? log.filter((e) => e.ok && e.size !== undefined) : retained(log);
  let size = 0, sure = true;
  for (const { id } of placesOf(job)) {
    const main = id === (job.placeId ?? FIRST_PLACE);
    const count = (job.counts ? job.counts[id] : main ? job.count : job.saved?.[id]?.count) ?? null;
    const made = sync ? good : good.filter((e) => calledAt(e, id));
    if (count === null) { sure &&= !made.length; continue; }
    const most = Math.min(mostOf(job), count), kept = made.slice(0, most);
    size += kept.reduce((n, e) => n + (e.size ?? 0), 0);
    sure &&= kept.length === most && kept.every((e) => e.size !== undefined);
  }
  return { size, sure };
}

// ms: of the `timed` ones together, so that the sums of several PCs can be put together too. out: how many older backups were deleted, as there were more than are kept; outSize: how big they were together, without the outBlind ones, of which that is not known.
const ADDS = ["n", "ok", "size", "ms", "timed", "out", "outSize", "outBlind"] as const;
export type Sum = Record<(typeof ADDS)[number], number>;
export const noSum = (): Sum => ({ n: 0, ok: 0, size: 0, ms: 0, timed: 0, out: 0, outSize: 0, outBlind: 0 });
// A PC with an older version does not tell all of it.
export const joinSum = (to: Sum, one: Partial<Sum>, times = 1) => { for (const key of ADDS) to[key] += (one[key] ?? 0) * times; return to; };
export const lessSum = (a: Sum, b: Sum) => joinSum({ ...a }, b, -1);
export function addOut(sum: Sum, { n, size, blind = 0 }: Out) { sum.out += n; sum.outSize += size; sum.outBlind += blind; }
export function addRun(sum: Sum, { ok, size, ms }: Pick<Run, "ok" | "size" | "ms">) {
  sum.n++;
  sum.size += size;
  if (!ok) return;
  sum.ok++;
  if (ms > 0) { sum.timed++; sum.ms += ms; }
}
export type Why = { key: string; step: string; message: string; n: number };
