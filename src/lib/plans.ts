import { countAt, keptAt, made, mostOf, shelfOf } from "./kept-log";
import { foundLog } from "./found-log";
import { list } from "./job-list";
import { PAGE, pageOf } from "./pages";
import { placesOf } from "./places";
import { type Asked, calendarOf, monthIds, dayOf, type Off, type Part, pastDaysOf, pastOf, reasonsOf, statisticsOf, statsIds } from "./plan-sums";
import { recentEggs } from "./recent-eggs";
import { sayer } from "./say";
import { read, readHistory } from "./store";
import { view } from "./disk-view";
import { isOld, storedIn } from "./stored-log";
import type { JobView, LogEntry } from "./types";

// The calendar, the statistics and the history of a card, worked out here so that a page never needs the whole log.

const oneCard = (all: JobView[], of?: string) => (of ? all.filter((job) => job.id === of) : all);
// Goes through the logs one after the other: all of them at once would be in memory twice.
// find: also where the files of older backups lie.
async function each(jobs: JobView[], look: Maker<unknown>["add"], find = false) {
  for (const job of jobs) { const log = await readHistory(job.id); look(job, log, find ? await foundLog(job, log) : undefined); }
}
// The answers that belong together, such as the first hundred cards and the next, are of the same count. It is kept for as long as somebody goes on asking.
type Next = { first?: number; after?: string; part?: Part };
type Maker<T> = { add: (job: JobView, log: LogEntry[], found?: LogEntry[]) => void; over: (next: Next) => T };
const KEEP = 10 * 1000; // ms
const counted = new Map<string, { all: Maker<unknown>; timer: NodeJS.Timeout }>();
async function told<T>(name: string, make: () => Maker<T>, next: Next, of?: string, ids?: Set<string>, find?: boolean) {
  const known = counted.get(name), again = known && (next.first || next.after || next.part?.points || Number(next.part?.take)), all = again ? known.all as Maker<T> : make();
  if (!again) {
    const jobs = oneCard(await list(), of);
    await each(ids ? jobs.filter((job) => ids.has(job.id)) : jobs, all.add, find);
  }
  clearTimeout(counted.get(name)?.timer);
  counted.set(name, { all, timer: setTimeout(() => counted.delete(name), KEEP).unref() });
  return all.over(next);
}

export const calendar = ({ first, after, ...asked }: Asked) => told(`calendar ${JSON.stringify(asked)}`, () => calendarOf(asked), { first, after }, undefined, monthIds(asked.rows));
export const calendarDay = (from: number, to: number, until: number, after?: string, part?: Part) => told(`day ${from} ${to} ${until}`, () => dayOf(from, to, until), { after, part });
const FRESH = 10 * 1000, WAITS = 2000; // ms
export async function statistics({ of, after, ...asked }: Parameters<typeof statisticsOf>[0] & { of?: string; after?: string }) {
  const all = await told(`statistics ${of ?? ""} ${JSON.stringify(asked)}`, () => statisticsOf(asked), { after }, of, statsIds(asked.rows), true), { outSince } = await read();
  const since = { ...all, outSince: outSince ? Date.parse(outSince) : Date.now() };
  if (after || statsIds(asked.rows)) return since;
  return { ...since, ...await storedNow(asked.edges, of) };
}
// What lies in the permanent stores now, if the disks answer soon.
export async function storedNow(edges: number[], of?: string) {
  if (isOld(FRESH)) await Promise.race([view().catch((e) => console.error("disks not looked at", e)), new Promise((done) => setTimeout(done, WAITS).unref())]);
  return storedIn(edges, of);
}
export const reasons = (from: number, to: number, of?: string, after?: string) => told(`reasons ${of ?? ""} ${from} ${to}`, () => reasonsOf(from, to), { after }, of);

export async function pastDays(zone?: string, of?: string, after?: string) {
  const { day } = await sayer("ko", zone);
  return told(`past days ${of ?? ""} ${zone}`, () => pastDaysOf(day), { after }, of);
}
export async function past(from: number, to: number, off: Off, of?: string, after?: string, part?: Part) {
  const page = await told(`past ${of ?? ""} ${from} ${to} ${off}`, () => pastOf(from, to, off), { after, part }, of);
  if (off !== true && part?.start !== undefined && page.items.length) {
    page.items = page.items.map(row => ({ ...row }));
    await recentEggs(page.items).catch(() => { /* The history stays readable without the disks. */ });
  }
  return page;
}

// ---- The history of one card

export type Entry = LogEntry & { id: string };
// kept: only the backups that are still there, at `place` or, without one, anywhere. sums: how many there are at each place and how big they are together.
export async function history(id: string, { kept, place, after }: { kept?: boolean; place?: string; after?: string }) {
  const job = (await list()).find((one) => one.id === id);
  if (!job) throw new Error("없는 백업");
  const whole = await readHistory(id), log = kept ? await foundLog(job, whole) : whole, ids = new Map<LogEntry, string>(), seen = new Map<string, number>();
  for (const e of log.toReversed()) { const n = seen.get(e.at) ?? 0; seen.set(e.at, n + 1); ids.set(e, n ? `${e.at} #${n}` : e.at); }
  const places = placesOf(job), one = place ? places.filter((p) => p.id === place) : places;
  const stays = kept && new Set(one.flatMap((p) => { const many = places.length > 1; return made(job, log, many ? p.id : undefined).slice(0, Math.min(mostOf(job), countAt(job, p.id) ?? 0)); }));
  const all = (stays ? log.filter((e) => stays.has(e)) : log).map((e): Entry => ({ ...e, id: ids.get(e)! }));
  return {
    ...pageOf(all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? -1 : 1)), after),
    sums: Object.fromEntries(places.map((p) => { const { count, sum: bytes, exact, last } = keptAt(job, log, p.id); return [p.id, { count, bytes, exact, last: last?.at }]; })),
  };
}
// Some of the backups that are kept at one place, from any point on: for the popup that shows them in pages.
export async function shelf(id: string, place: string, start: number, count: number) {
  const job = (await list()).find((one) => one.id === id);
  if (!job) throw new Error("없는 백업");
  const log = await foundLog(job, await readHistory(id));
  return shelfOf(job, log.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)), place, Math.max(0, start), Math.min(PAGE, count));
}
