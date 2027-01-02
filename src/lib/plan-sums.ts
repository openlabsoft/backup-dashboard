import type { Stored } from "./stored-log";
import { counts, sum } from "./month-count";
import { inTime, type Page, PAGE, pageById, pageOf } from "./pages";
import { sinceTime, type Wanted, windowOf } from "./record-pages";
import { addOut, addRun, noSum, runsOf, type Sum, taken, type Why } from "./run-sums";
import { turns } from "./turns";
import type { JobView, LogEntry } from "./types";

// What the calendar and the statistics say of all logs together: one log after the other is added, and at the end there are the sums and as many of each list as one answer holds. For the program, and for the page where a PC cannot be asked for it.
// Days, weeks and years begin where the page says, as only it knows its language and its clock.

// Which of the parts a time belongs to: `edges` are where they begin and, last, where they end.
function partOf(edges: number[], at: number) {
  if (!(at >= edges[0]) || at >= edges[edges.length - 1]) return -1;
  let low = 0, high = edges.length - 1;
  while (high - low > 1) { const mid = (low + high) >> 1; if (edges[mid] <= at) low = mid; else high = mid; }
  return low;
}

// ---- The calendar

export type State = "ok" | "failed" | "running" | "queued" | "next";
export type One = { id: string; job: string; at: string; state: State; entry?: LogEntry };
// ended, bad: how many cards ended a backup that day, and how many of them failed the last time.
export type Day = Partial<Record<State, number>> & { n: number; ended: number; bad: number; first: One[] };
export const FIT = 3; // backups that are shown in a day
export type Span = [from: number, to: number];
export type Counted = { done: number; left: number };
export type CardCounts = { id: string; sums: Counted[] };
export type Calendar = { days: Day[]; next?: number; sums: Counted[]; cards: Page<CardCounts> };
// edges: where the days begin, the last one being the end. spans: how many backups the plan has within each of these, for all cards and for each. brief: without the backups of the days. first: the day the answer begins with.
export const MONTH_ROWS = 20;
export const monthIds = (rows?: string) => rows && rows !== "none" ? new Set(rows.split(",").slice(0, MONTH_ROWS)) : undefined;
export type Asked = { rows?: string; edges: number[]; spans: Span[]; until: number; first?: number; after?: string; brief?: boolean };

const early = (a: One, b: One) => Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
// Of those at the same time the one stands first whose card does: nth is its place in the list.
const onesOf = (job: JobView, nth: number, log: LogEntry[], now: number, until: number): One[] => [
  ...log.filter((e) => !e.cancelled).map((entry): One => ({ id: `${String(nth).padStart(6, "0")} ${job.id} ${entry.at}`, job: job.id, at: entry.at, state: entry.ok ? "ok" : "failed", entry })),
  ...turns(job, now, until).map(({ at, state }): One => ({ id: `${String(nth).padStart(6, "0")} ${job.id} ${state === "next" ? at : state}`, job: job.id, at: new Date(at).toISOString(), state })),
];

export function calendarOf({ edges, spans, until, rows, brief = false }: Asked) {
  const now = Date.now(), days: Day[] = edges.slice(1).map(() => ({ n: 0, ended: 0, bad: 0, first: [] })), cards: CardCounts[] = [], sums = spans.map((): Counted => ({ done: 0, left: 0 }));
  let place = 0;
  return {
    add(job: JobView, log: LogEntry[]) {
      const last = new Map<number, { at: number; ok: boolean }>(); // how this card ended on each day
      for (const one of edges.length > 1 ? onesOf(job, place++, log, now, until) : []) {
        const at = Date.parse(one.at), nth = partOf(edges, at);
        if (nth < 0) continue;
        const day = days[nth];
        day.n++;
        day[one.state] = (day[one.state] ?? 0) + 1;
        if (one.entry && (last.get(nth)?.at ?? -Infinity) <= at) last.set(nth, { at, ok: one.state === "ok" });
        if (brief) continue;
        const before = day.first.findIndex((other) => early(one, other) < 0);
        if (before >= 0) day.first.splice(before, 0, one); else if (day.first.length < FIT) day.first.push(one);
        if (day.first.length > FIT) day.first.pop();
      }
      for (const [nth, { ok }] of last) { days[nth].ended++; if (!ok) days[nth].bad++; }
      if (!spans.length) return;
      const counted = counts(job, log, turns(job, now, until)), its = spans.map(([from, to]): Counted => { const { done, left } = sum(counted, from, to); return { done, left }; });
      its.forEach(({ done, left }, i) => { sums[i].done += done; sums[i].left += left; });
      if (rows !== "none") cards.push({ id: job.id, sums: its });
    },
    // next: the day the next answer begins with, as one holds only so many backups.
    over({ first = 0, after }: Pick<Asked, "first" | "after"> = {}): Calendar {
      let end = first, held = 0;
      while (end < days.length && (brief || held + days[end].first.length <= PAGE)) held += days[end++].first.length;
      return { days: days.slice(first, end), ...(end < days.length && { next: end }), sums, cards: pageById(cards, ({ id }) => id, after) };
    },
  };
}
// The same day on several PCs.
export const joinDays = (all: Day[]): Day => all.reduce<Day>((a, b) => {
  const sum: Day = { n: a.n + b.n, ended: a.ended + b.ended, bad: a.bad + b.bad, first: [...a.first, ...b.first].sort(early).slice(0, FIT) };
  for (const state of ["ok", "failed", "running", "queued", "next"] as const) if (a[state] || b[state]) sum[state] = (a[state] ?? 0) + (b[state] ?? 0);
  return sum;
}, { n: 0, ended: 0, bad: 0, first: [] });

// Every backup between two times, the first one first.
export const DAY_ROWS = 10;
export type DayPage = Page<One> & { order?: [number, string][] };
export function dayOf(from: number, to: number, until: number) {
  const now = Date.now(), all: One[] = [];
  let place = 0;
  return {
    add(job: JobView, log: LogEntry[]) { for (const one of onesOf(job, place++, log, now, until)) { const at = Date.parse(one.at); if (at >= from && at < to) all.push(one); } },
    over({ after, part }: { after?: string; part?: Part } = {}): DayPage {
      all.sort(early);
      if (part?.start === undefined) return pageOf(all, after, true);
      const { skip, limit } = windowOf(part);
      if (!limit) return { items: [], total: all.length, order: all.map((one) => [Date.parse(one.at), one.id]) };
      return { items: all.slice(skip, skip + Math.min(limit, DAY_ROWS)), total: all.length };
    },
  };
}

// ---- The statistics

export type Room = { size: number; sure: boolean };
export type CardSums = { id: string; sum: Sum; room: Room };
export type Statistics = { order?: [number, number, string[]][]; spans: Sum[]; since: Sum[]; first: number | null; size: number; room: Room; why: Page<Why>; cards: Page<CardSums>; outSince?: number; stored?: (Stored | null)[]; storedSince?: number };

export const STATS_ROWS = 15;
// Across PCs only the sort keys are needed before the visible IDs are known.
export function cardPage(cards: CardSums[], after?: string, rows?: string): Pick<Statistics, "cards" | "order"> {
  if (rows !== "order") return { cards: pageById(cards, ({ id }) => id, after) };
  const groups = Map.groupBy(cards, ({ sum }) => sum.n + ":" + sum.ok);
  return {
    order: [...groups.values()].map((group) => {
      const { n, ok } = group[0].sum;
      return [n, n - ok, group.map(({ id }) => id)];
    }),
    cards: { items: [], total: cards.length },
  };
}
export const statsIds = (rows?: string) => rows && rows !== "order" ? new Set(rows.split(",").slice(0, STATS_ROWS)) : undefined;

// add: `found` is the same log with the places that older backups do not tell, see found-log.ts. Only what is still kept is counted with it: what a run wrote then went to a single place.
// stored: what lay in the permanent stores at the end of each span, null where nobody looked; storedSince: from when on that is written down, see stored-log.ts.
// since: from when on each of the tiles at the top counts. first: when the first run was. outSince: from when on the log says which older backups were deleted, 0 when it always did. A PC that does not tell it has an older version.
export function statisticsOf({ edges, since, rows }: { rows?: string; edges: number[]; since: number[] }) {
  const spans = edges.slice(1).map(noSum), tiles = since.map(noSum), cards: CardSums[] = [], why = new Map<string, Why>(), room: Room = { size: 0, sure: true };
  let first: number | null = null, size = 0;
  return {
    add(job: JobView, log: LogEntry[], found = log) {
      const its = noSum(), takes = taken(job, found);
      for (const run of runsOf(job, log)) {
        if (first === null || run.at < first) first = run.at;
        size += run.size;
        since.forEach((from, i) => { if (run.at >= from) addRun(tiles[i], run); });
        const nth = partOf(edges, run.at);
        if (nth < 0) continue;
        addRun(spans[nth], run);
        addRun(its, run);
        if (!run.ok) tellWhy(why, run);
      }
      // Also of a run that was cancelled or failed after that.
      for (const { at: time, out } of log) {
        if (!out) continue;
        const at = Date.parse(time), nth = partOf(edges, at);
        since.forEach((from, i) => { if (at >= from) addOut(tiles[i], out); });
        if (nth >= 0) { addOut(spans[nth], out); addOut(its, out); }
      }
      room.size += takes.size;
      room.sure &&= takes.sure;
      cards.push({ id: job.id, sum: its, room: takes });
    },
    over: ({ after }: { after?: string } = {}): Statistics => ({ spans, since: tiles, first, size, room, why: pageOfWhy(why), ...cardPage(cards, after, rows) }),
  };
}
function tellWhy(all: Map<string, Why>, { step, message }: { step: string; message: string }) {
  const key = `${step}\n${message}`, known = all.get(key);
  if (known) known.n++; else all.set(key, { key, step, message, n: 1 });
}
const pageOfWhy = (all: Map<string, Why>, after?: string) => pageById([...all.values()], ({ key }) => key, after);

// Why backups failed between two times.
export function reasonsOf(from: number, to: number) {
  const all = new Map<string, Why>();
  return {
    add(job: JobView, log: LogEntry[]) { for (const run of runsOf(job, log)) if (!run.ok && run.at >= from && run.at < to) tellWhy(all, run); },
    over: ({ after }: { after?: string } = {}) => pageOfWhy(all, after),
  };
}

// ---- What was backed up on each day

// id: the day as whoever looks calls it, 2026-12-31. at: where it stands among the days. newest: when the last one of it was.
export type PastDay = { id: string; at: string; newest: string; ok: number; bad: number; off: number };
export function pastDaysOf(nameOf: (at: number) => string) {
  const days = new Map<string, PastDay>();
  return {
    add(_: JobView, log: LogEntry[]) {
      for (const e of log) {
        const id = nameOf(Date.parse(e.at));
        let day = days.get(id);
        if (!day) days.set(id, day = { id, at: `${id}T00:00:00Z`, newest: e.at, ok: 0, bad: 0, off: 0 });
        if (Date.parse(e.at) > Date.parse(day.newest)) day.newest = e.at;
        if (e.ok) day.ok++; else if (e.cancelled) day.off++; else day.bad++;
      }
    },
    over: ({ after }: { after?: string } = {}): Page<PastDay> => pageOf([...days.values()].sort(inTime), after),
  };
}
export const PAST_ROWS = 10; // on one page of the list
export type PastPage = Page<Past> & { counts?: number[] };
export type Part = Pick<Wanted, "start" | "take" | "points">;
export type Past = { id: string; job: string; at: string; entry: LogEntry; eggs?: Omit<import("./file-eggs").Egg, "job">[] };
// off: only those that were cancelled, all but those, or both.
export type Off = boolean | "all";
export const offOf = (value: unknown): Off => (value === "all" ? "all" : value === "yes");
export const fitsOff = (cancelled: boolean, off: Off) => off === "all" || cancelled === off;
// Every backup between two times, the newest first. part: only so many from one on, and how many there are since some times.
export function pastOf(from: number, to: number, off: Off) {
  const all: Past[] = [];
  let place = 0;
  return {
    add(job: JobView, log: LogEntry[]) {
      const nth = String(place++).padStart(6, "0");
      for (const entry of log) { const at = Date.parse(entry.at); if (at >= from && at < to && fitsOff(!entry.ok && !!entry.cancelled, off)) all.push({ id: `${nth} ${job.id} ${entry.at}`, job: job.id, at: entry.at, entry }); }
    },
    over({ after, part }: { after?: string; part?: Part } = {}): PastPage {
      all.sort(inTime);
      if (part?.start === undefined) return pageOf(all, after);
      const { skip, limit, times } = windowOf(part);
      return { items: all.slice(skip, skip + limit), total: all.length, counts: times.map((at) => sinceTime(all.length, (i) => Date.parse(all[i].at), at)) };
    },
  };
}
