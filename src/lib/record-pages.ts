import { type Page, pageOf, PAGE, numbersOf } from "./pages";
import { oldWords, recordText, type Say } from "./record-text";
import { isGone, type Kind, type Rec } from "./records";

// Looks through all records, however many there are, and gives as many as one answer holds. For the program, and for the page where a PC has a version without such answers.

type Item = { id: string; at: string; kinds: Kind[]; ms?: number };
// Bound the optional time index per PC. Larger lists still use count queries.
export const INDEX_LIMIT = 10_000;
export type Wanted = { index?: string; start?: string; take?: string; points?: string; off?: string; card?: string; bad?: string; find?: string; pc?: string; lang?: string; zone?: string }; // off: kinds that are not wanted; pc: how the PC is called where the text is looked for

export function wants({ off = "", card, bad, find = "", pc = "" }: Wanted, say: Say) {
  const without = new Set(off.split(",").filter(Boolean)), word = find.trim().toLowerCase(), inside = !!card || !!bad || !!word;
  if (!without.size && !inside) return undefined;
  return <T extends Item>(one: T, recOf: (one: T) => Rec) => {
    if (without.size && one.kinds.every((kind) => without.has(kind))) return false;
    if (!inside) return true;
    const rec = recOf(one);
    return (!card || rec.name === card) && (!bad || rec.end === "failed") && (!word || recordText(oldWords(rec), pc, say).includes(word));
  };
}

export function windowOf({ start, take, points }: Wanted) {
  return { skip: Math.max(0, numbersOf(start, 1)[0] ?? 0), limit: Math.max(0, Math.min(PAGE, numbersOf(take, 1)[0] ?? PAGE)), times: numbersOf(points, 50) };
}
export function sinceTime(length: number, time: (i: number) => number, at: number) {
  let low = 0, high = length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (time(mid) >= at) low = mid + 1; else high = mid;
  }
  return low;
}

// Count probes for one filter share its index until the underlying list changes.
const filtered = new WeakMap<Item[], { key: string; rows: Item[] }>();

// all: the newest first. of: how many there are without looking for some.
export function findRecords<T extends Item>(all: T[], recOf: (one: T) => Rec, wanted: Wanted, say: Say, after?: string): Page<Rec> & { of: number; counts?: number[]; stamps?: number[] } {
  const fits = wants(wanted, say);
  let rows = all;
  if (fits) {
    const { off, card, bad, find, pc, lang, zone } = wanted;
    const key = JSON.stringify([off, card, bad, find, pc, lang, zone]), cached = filtered.get(all);
    if (cached?.key === key) rows = cached.rows as T[];
    else { rows = all.filter((one) => fits(one, recOf)); filtered.set(all, { key, rows }); }
  }
  if (wanted.start !== undefined) {
    const { skip, limit, times } = windowOf(wanted);
    const counts = times.map((at) => sinceTime(rows.length, (i) => Date.parse(rows[i].at), at));
    return { items: rows.slice(skip, skip + limit).map(recOf), total: rows.length, of: all.length, counts, ...(wanted.index === "yes" && !limit && !times.length && rows.length <= INDEX_LIMIT && { stamps: rows.map((r) => Date.parse(r.at)) }) };
  }
  const { items, ...rest } = pageOf(rows, after);
  return { items: items.map(recOf), ...rest, of: all.length };
}

// How many there are from each of these times on, and how many would go when only what is newer than each of `old` is kept.
export function countRecords(all: Item[], from: number[], old: number[]) {
  const times = all.map((one) => Date.parse(one.at)), now = Date.now();
  const least = (at: number) => { let low = 0, high = times.length; while (low < high) { const mid = (low + high) >> 1; if (times[mid] >= at) low = mid + 1; else high = mid; } return low; };
  return { total: all.length, from: from.map(least), old: old.map((before) => all.reduce((n, one) => n + Number(isGone(one, before, now)), 0)) };
}
