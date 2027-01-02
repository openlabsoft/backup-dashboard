import { virtualEggs } from "./disks";
import { keptAt, shelfOf } from "../kept-log";
import { counts, sum } from "../month-count";
import { type Page, PAGE, pageById, pageOf } from "../pages";
import { placesOf } from "../places";
import type { Entry } from "../plans";
import { type Asked, type Calendar, calendarOf, monthIds, type CardCounts, type CardSums, type Counted, dayOf, type Off, type Part, pastDaysOf, pastOf, type Room, type Statistics, cardPage, statsIds } from "../plan-sums";
import { type Wanted, wants, windowOf, sinceTime, INDEX_LIMIT } from "../record-pages";
import { oldWords, recordText, type Say } from "../record-text";
import { drillRec, type Kind, type Rec, type RecordKey } from "../records";
import { joinSum as join, lessSum as less, noSum, type Why } from "../run-sums";
import { cloudName, fileOf, stepText } from "../steps";
import { turns } from "../turns";
import type { JobView, LogEntry } from "../types";
import type { Log } from "./log";
import { recordsOn } from "./others";
import { addCopies, noCopies } from "./copied";
import { cardsOn, copiedOf, keptOf, keptSize, logOf as logFor, w } from "./world";

// The records, the calendar, the statistics and the history of virtual cards: the same answers as plans.ts and records-read.ts give of the real ones. Of the logs only that part is made that an answer holds or has to look through.

const logOf = (job: JobView): Log => logFor(job.id)!;
const cards = (pc: string, of?: string) => cardsOn(pc).filter((job) => !!logFor(job.id) && (!of || job.id === of));

// ---- The calendar

const FEW = 3; // of the latest, that say from when on the plan goes on
export function calendar(pc: string, { first, after, ...asked }: Asked, mine = cards(pc)): Calendar {
  const { edges, spans, until } = asked, now = Date.now(), days = calendarOf({ ...asked, spans: [] }), sums = spans.map((): Counted => ({ done: 0, left: 0 })), its: CardCounts[] = [];
  const ids = monthIds(asked.rows);
  for (const job of mine) {
    if (ids && !ids.has(job.id)) continue;
    const log = logOf(job);
    days.add(job, edges.length > 1 ? log.between(edges[0], edges[edges.length - 1]) : []);
    if (!spans.length) continue;
    // Before the latest ones there was one each day, always by the plan.
    const few = log.added.length + FEW, latest = counts(job, log.latest(few), turns(job, now, until));
    const all = spans.map(([from, to]): Counted => { const { done, left } = sum(latest, from, to); return { done: done + Math.max(0, log.since(from) - Math.max(few, log.since(to))), left }; });
    all.forEach(({ done, left }, i) => { sums[i].done += done; sums[i].left += left; });
    if (asked.rows !== "none") its.push({ id: job.id, sums: all });
  }
  return { ...days.over({ first }), sums, cards: pageById(its, ({ id }) => id, after) };
}
export function calendarDay(pc: string, from: number, to: number, until: number, after?: string, part?: Part, mine = cards(pc)) {
  const all = dayOf(from, to, until);
  for (const job of mine) all.add(job, logOf(job).between(from, to));
  return all.over({ after, part });
}

// ---- The statistics

export function statistics(pc: string, { edges, since, of, after, rows }: { rows?: string; edges: number[]; since: number[]; of?: string; after?: string }): Statistics {
  const spans = edges.slice(1).map(noSum), tiles = since.map(noSum), its: CardSums[] = [], room: Room = { size: 0, sure: true }, why = new Map<string, Why>();
  let first: number | null = null, size = 0;
  const ids = statsIds(rows), stored = noCopies(edges);
  for (const job of cards(pc, of)) {
    if (ids && !ids.has(job.id)) continue;
    addCopies(stored, copiedOf(job.id), edges);
    const log = logOf(job), sums = log.sumsAt([-Infinity, ...edges, ...since]), [all] = sums, at = sums.slice(1, 1 + edges.length), own = noSum(), takes = { size: keptSize(job), sure: true };
    if (log.length) { const oldest = log.timeAt(log.length - 1); if (first === null || oldest < first) first = oldest; }
    size += all.size;
    spans.forEach((span, i) => { const its = less(at[i], at[i + 1]); join(span, its); join(own, its); });
    tiles.forEach((tile, i) => join(tile, sums[1 + edges.length + i]));
    if (edges.length > 1) tellWhy(why, log, edges[0], edges[edges.length - 1]);
    room.size += takes.size;
    its.push({ id: job.id, sum: own, room: takes });
  }
  return { spans, since: tiles, first, size, room, why: pageById([...why.values()], ({ key }) => key), ...cardPage(its, after, rows), outSince: 0, stored, storedSince: 0 };
}
function tellWhy(all: Map<string, Why>, log: Log, from: number, to: number) {
  log.reasons(from, to, (why, times) => {
    const step = stepText(why as LogEntry), { message } = why, key = `${step}\n${message}`, known = all.get(key);
    if (known) known.n += times; else all.set(key, { key, step, message, n: times });
  });
}
export function reasons(pc: string, from: number, to: number, of?: string, after?: string): Page<Why> {
  const all = new Map<string, Why>();
  for (const job of cards(pc, of)) tellWhy(all, logOf(job), from, to);
  return pageById([...all.values()], ({ key }) => key, after);
}

// ---- What was backed up on each day

const DAY = 86_400_000;
// The days of one answer alone are gone through: a hundred of them, from the newest that is asked for.
export function pastDays(pc: string, dayName: (at: number) => string, of?: string, after?: string) {
  const its = cards(pc, of), last = after ? Number(after.split(" ")[0]) : undefined; // the day that was given last, at midnight in Greenwich
  const to = last === undefined ? Infinity : last + 2 * DAY;
  const near = (find: (log: Log) => number | undefined) => its.flatMap((job) => find(logOf(job)) ?? []);
  const newest = near((log) => { const n = log.since(to); return n < log.length ? log.timeAt(n) : undefined; }).reduce((a, b) => Math.max(a, b), -Infinity);
  const oldest = near((log) => (log.length ? log.timeAt(log.length - 1) : undefined)).reduce((a, b) => Math.min(a, b), Infinity);
  // Where nothing was backed up for a long time more has to be gone through. The oldest day that was looked at may not be whole: it is only given when there is no older one.
  for (let span = PAGE + 5; ; span *= 4) {
    const from = newest - span * DAY, days = pastDaysOf(dayName);
    for (const job of its) days.add(job, logOf(job).between(from, to));
    const all = days.over({ after });
    if (!(oldest < from) || all.next) return all;
  }
}
export function past(pc: string, from: number, to: number, off: Off, of?: string, after?: string, part?: Part) {
  const all = pastOf(from, to, off);
  for (const job of cards(pc, of)) all.add(job, logOf(job).between(from, to));
  const page = all.over({ after, part });
  if (off !== true && part?.start !== undefined) virtualEggs(page.items);
  return page;
}

// ---- The history of one card

export function history(job: JobView, kept: boolean, after?: string): Page<Entry> & { sums: object } {
  const log = logOf(job), files = kept || !after ? keptOf(job) : [], sums = after ? {} : Object.fromEntries(placesOf(job).map((p) => { const { count, sum: bytes, exact, last } = keptAt(job, files, p.id); return [p.id, { count, bytes, exact, last: last?.at }]; }));
  if (kept) return { ...pageOf(files.map((e): Entry => ({ ...e, id: e.at })), after), sums };
  const from = after ? log.since(Number(after.split(" ")[0])) : 0, end = Math.min(log.length, from + PAGE), items = log.slice(from, end).map((e): Entry => ({ ...e, id: e.at }));
  return { items, total: log.length, ...(end < log.length && items.length && { next: `${Date.parse(items[items.length - 1].at)} ${items[items.length - 1].id}` }), sums };
}

export const shelf = (job: JobView, place: string, start: number, count: number) => shelfOf(job, keptOf(job), place, Math.max(0, start), Math.min(PAGE, count));

// ---- The records

const BACKUP: Kind[] = ["backup"];
export function backupRec(job: JobView, e: LogEntry): Rec {
  const file = e.gone ? "삭제됨" : e.ok ? fileOf(e.message) : undefined, facts: [string, string][] = file ? [["백업 파일", file], ...(e.gone ? [] : [["저장 위치", job.drive ? cloudName(job.drive) : job.dest] as [string, string]])] : [];
  return { id: `${job.id} ${e.at}`, kinds: BACKUP, at: e.at, end: e.ok ? "ok" : e.cancelled ? "off" : "failed", name: job.name, card: true, type: job.type, text: e.message, size: e.size, ms: e.durationMs || undefined, step: e.step && stepText(e), facts };
}
// The backups of a card and its drills, each the newest first. fits: every one of them is wanted, or only what this says of the record.
type Source = { name: string; length: number; timeAt: (n: number) => number; rec: (n: number) => Rec; bad: () => Iterable<number>; names?: string[]; finder?: (word: string, say: Say, pc: string) => Finder; since: (at: number) => number };
function* sources(pc: string, { off = "", card }: Wanted, bytes: (n: number) => string): Generator<Source> {
  const without = new Set(off.split(","));
  // What was made besides, of all cards together: without a name of its own, so that every one of them is looked at.
  const all = recordsOn(pc).filter(({ rec }) => (!card || rec.name === card) && !rec.kinds.every((kind) => without.has(kind)));
  if (all.length) yield { name: "", names: [...new Set(all.flatMap(({ rec }) => (rec.type ? [rec.name] : [])))], length: all.length, timeAt: (n) => all[n].at, rec: (n) => all[n].rec, bad: () => all.flatMap(({ rec }, i) => (rec.end === "failed" ? [i] : [])), since: (at) => sinceTime(all.length, (n) => all[n].at, at) };
  if (!without.has("backup")) for (const job of cards(pc)) if (!card || job.name === card) {
    const log = logOf(job);
    if (log.length) yield { name: job.name, length: log.length, timeAt: (n) => log.timeAt(n), rec: (n) => backupRec(job, log.at(n)), bad: () => log.failed(), finder: (word, say, called) => finderOf(job, log, word, say, called), since: (at) => log.since(at) };
  }
  if (!without.has("drill")) for (const own of w.drills.of(pc)) if (own.length && (!card || own.job.name === card)) {
    const all = [...own.shown()], bad = all.flatMap((n, i) => (own.result(n) === "failed" ? [i] : []));
    yield { name: own.job.name, length: all.length, timeAt: (n) => own.timeAt(all[n]), rec: (n) => drillRec(own.at(all[n]), bytes), bad: () => bad, since: (at) => { let low = 0, high = all.length; while (low < high) { const mid = (low + high) >> 1; if (own.timeAt(all[mid]) >= at) low = mid + 1; else high = mid; } return low; } };
  }
}

// Which records of a card have a word in them, without putting each into words: those that ended the same way only differ in their times.
export type Finder = { at: (n: number) => boolean };
const stampOf = (at: Date) => `${at.getFullYear()}${no2(at.getMonth() + 1)}${no2(at.getDate())}-${no2(at.getHours())}${no2(at.getMinutes())}${no2(at.getSeconds())}`;
const no2 = (n: number) => String(n).padStart(2, "0");
export function finderOf(job: JobView, log: Log, word: string, say: Say, pc: string): Finder {
  const textAt = (n: number) => recordText(oldWords(backupRec(job, log.at(n))), pc, say), digits = /\d/.test(word), thisYear = new Date().getFullYear();
  if (!digits) {
    // Without a number in it, the word is in all that ended the same way in the same month, or in none of them.
    const known = new Map<string, boolean>();
    return { at(n) {
      const at = new Date(log.timeAt(n)), key = `${log.kindAt(n)} ${at.getMonth()} ${at.getFullYear() === thisYear}`;
      let has = known.get(key);
      if (has === undefined) known.set(key, has = textAt(n).includes(word));
      return has;
    } };
  }
  const known = new Map<string, string[]>();
  return { at(n) {
    const time = log.timeAt(n), stamp = stampOf(new Date(time)), head = `${say.day(time)} ${say.date(time)} ${say.hour(time)}`.toLowerCase(), key = log.kindAt(n);
    let rest = known.get(key);
    if (!rest) known.set(key, rest = textAt(n).slice(head.length).split(stamp));
    return (head + (rest.length > 1 ? rest.join(stamp) : rest[0])).includes(word);
  } };
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const order = (a: RecordKey, b: RecordKey) => Date.parse(b.at) - Date.parse(a.at) || byId(a.id, b.id);
const pause = () => new Promise<void>((done) => setImmediate(done));
const TURN = 20; // ms of looking through before others get their turn
type Found = { rev: string; mine: Promise<(number[] | undefined)[]> };
const looked = new WeakMap<object, Map<string, Found>>();

// all: whether only some of the texts are wanted. Counting these takes a look at every record, which is done once for all pages of the same question.
// Keep offsets, not full records. Rebuild on a change of scene, records, filters or language.
const positions = new WeakMap<object, Map<string, { key: string; read: (start: number, take: number) => Rec[]; total: number; of: number; mark: string }>>();
export async function recordPage(pc: string, wanted: Wanted, say: Say, after?: string) {
  const world = w, word = wanted.find?.trim().toLowerCase() ?? "", bad = !!wanted.bad;
  const [, time, id] = /^(-?\d+) ([\s\S]+)$/.exec(after ?? "") ?? [], last = id === undefined ? undefined : { at: new Date(Number(time)).toISOString(), id };
  const revision = world.rev;
  const pageKey = JSON.stringify([revision, world.drills.rev, world.others.rev, wanted.off, wanted.card, wanted.bad, wanted.find, wanted.pc, wanted.lang, wanted.zone]);
  const saved = positions.get(world.jobs)?.get(pc);
  const { skip, limit, times } = windowOf(wanted);
  if (saved?.key === pageKey && !after && !times.length && limit && wanted.start !== undefined) {
    return { items: saved.read(skip, limit), total: saved.total, of: saved.of, mark: saved.mark, counts: [] };
  }
  const its = [...sources(pc, wanted, say.bytes)], whole = [...sources(pc, {}, say.bytes)].reduce((n, one) => n + one.length, 0);
  const fits = word ? wants({ find: word, pc: wanted.pc }, say)! : undefined;
  const isWanted = (rec: Rec) => (!bad || rec.end === "failed") && (!fits || fits(rec, (one) => one));
  let began = Date.now();
  const breathe = async () => { if (Date.now() - began < TURN) return; await pause(); began = Date.now(); };

  let matches: (number[] | undefined)[] = [];
  if (fits || bad) {
    const known = looked.get(world) ?? new Map<string, Found>();
    const key = JSON.stringify([pc, wanted.off, wanted.card, bad, word, wanted.pc, wanted.lang, wanted.zone]);
    const rev = JSON.stringify([world.rev, its.length, whole]);
    looked.set(world, known);
    let found = known.get(key);
    if (found?.rev !== rev) {
      const index = async () => {
        const positions: (number[] | undefined)[] = [];
        for (const one of its) {
          const all = !word || one.name.toLowerCase().includes(word) || (wanted.pc ?? "").toLowerCase().includes(word);
          if (all && !bad) { positions.push(undefined); continue; }
          const finder = !all && one.finder?.(word, say, wanted.pc ?? ""), ids: number[] = [];
          let i = 0;
          for (const k of bad ? one.bad() : range(one.length)) {
            if (all || (finder ? finder.at(k) : isWanted(one.rec(k)))) ids.push(k);
            if (!(++i & 1023)) await breathe();
          }
          positions.push(ids);
        }
        return positions;
      };
      if (known.size > 20) known.clear();
      known.set(key, found = { rev, mine: index() });
    }
    matches = await found.mine;
  }

  const selected = its.map((one, i) => {
    const ids = matches[i];
    if (!ids) return one;
    const timeAt = (n: number) => one.timeAt(ids[n]);
    return { length: ids.length, timeAt, since: (at: number) => sinceTime(ids.length, timeAt, at), rec: (n: number) => one.rec(ids[n]) };
  });
  const total = selected.reduce((n, one) => n + one.length, 0);
  const since = (at: number) => selected.reduce((n, one) => n + one.since(at), 0);
  const info = { total, of: whole, mark: `${world.jobs.size} ${whole}`, counts: times.map(since) };
  if (wanted.index === "yes" && !limit && !times.length && total <= INDEX_LIMIT && wanted.take === "0") {
    const entries = selected.flatMap((one) => Array.from({ length: one.length }, (_, i) => ({ one, i, time: one.timeAt(i) })));
    entries.sort((a, b) => b.time - a.time || order(a.one.rec(a.i), b.one.rec(b.i)));
    if (world.rev === revision) {
      const cache = positions.get(world.jobs) ?? new Map();
      positions.set(world.jobs, cache);
      cache.set(pc, { key: pageKey, total, of: whole, mark: info.mark, read: (start: number, take: number) => entries.slice(start, start + take).map(({ one, i }) => one.rec(i)) });
    }
    return { ...info, items: [], stamps: entries.map((e) => e.time) };
  }
  if (!limit || skip >= total) return { ...info, items: [] };
  // Seek by time, leaving only ties at the boundary for the heap.
  let start = last ? Number(time) + 1 : Infinity, pass = 0;
  if (skip) {
    let low = -8.64e15, high = 8.64e15;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (since(mid) > skip) low = mid; else high = mid;
    }
    start = high;
    pass = skip - since(high);
  }
  const heads = selected.map((one) => ({ one, n: start === Infinity ? 0 : one.since(start), at: 0 })).filter((head) => head.n < head.one.length);
  for (const head of heads) head.at = head.one.timeAt(head.n);
  const heap = new Heap(heads), items: Rec[] = [];
  let more = false;
  for (let steps = 1; ; steps++) {
    const head = heap.top;
    if (!head) break;
    const same = [head];
    // Those at the very same time stand in the order of their ids.
    heap.pop();
    while (heap.top && heap.top.at === head.at) { same.push(heap.top); heap.pop(); }
    const recs = same.map(({ one, n }) => one.rec(n)).filter((rec) => !last || order(last, rec) < 0).sort(order);
    for (const one of same) if (++one.n < one.one.length) { one.at = one.one.timeAt(one.n); heap.push(one); }
    for (const rec of recs) {
      if (pass) pass--; else if (items.length < limit) items.push(rec); else more = true;
    }
    if (more || (wanted.start !== undefined && items.length === limit) || (!last && items.length + skip === total)) break;
    if (!(steps & 255)) await breathe();
  }
  const end = items.at(-1);
  return { items, ...info, ...(more && end ? { next: `${Date.parse(end.at)} ${end.id}` } : {}) };
}
function* range(n: number) { for (let i = 0; i < n; i++) yield i; }

// The newest on top.
class Heap<T extends { at: number }> {
  private readonly all: T[];
  constructor(all: T[]) { this.all = all; all.sort((a, b) => b.at - a.at); }
  get top(): T | undefined { return this.all[0]; }
  push(one: T) {
    const { all } = this;
    let i = all.push(one) - 1;
    while (i) { const up = (i - 1) >> 1; if (all[up].at >= one.at) break; all[i] = all[up]; i = up; }
    all[i] = one;
  }
  pop() {
    const { all } = this, last = all.pop();
    if (!last || !all.length) return;
    let i = 0;
    for (;;) { let down = 2 * i + 1; if (down >= all.length) break; if (down + 1 < all.length && all[down + 1].at > all[down].at) down++; if (all[down].at <= last.at) break; all[i] = all[down]; i = down; }
    all[i] = last;
  }
}

export const recordCards = (pc: string, after?: string) => pageById([...new Set([...sources(pc, {}, String)].flatMap(({ name, names = [name] }) => names))], (name) => name, after);
export function recordCounts(pc: string, from: number[], old: number[]) {
  const all = [...sources(pc, {}, String)], total = all.reduce((n, one) => n + one.length, 0), since = (at: number) => all.reduce((n, one) => n + one.since(at), 0);
  return { total, from: from.map(since), old: old.map((at) => total - since(at)) };
}
