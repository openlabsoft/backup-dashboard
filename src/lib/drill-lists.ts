import { sinceTime, windowOf, INDEX_LIMIT } from "./record-pages";
import { type Page, PAGE, pageById, pageOf } from "./pages";
import { finishedAt } from "./test-selection";
import type { DrillRecord, JobType } from "./types";

// Looks through all restore drills of a PC and gives as many as one answer holds. For the program, and for the page where they are only drawn.
export const MARKS = 8; // the last ones of a card
export const CARDS = Math.floor(PAGE / MARKS); // cards of which the last ones can be asked for at once

export type Drill = DrillRecord & { nth: number }; // the how manyth of its card it is
export type DrillSum = { n: number; last?: string; until: number }; // until: when the last one was over, for clearing them
export type DrillCard = { id: string; name: string; type: JobType; n: number; last: string; at: string }; // last: the id of the newest, at: when that was
export type DrillSums = { stamps?: Record<string, number[]>; all: DrillSum; results: Partial<Record<DrillRecord["result"], DrillSum>>; cards: Page<DrillCard> };
export type DrillMarks = { id: string; n: number; items: DrillRecord[]; places: Record<string, Pick<DrillRecord, "at" | "result">> };

export const byTime = (a: DrillRecord, b: DrillRecord) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const TEST_ROWS = 10;
export type DrillQuery = { index?: string; card?: string; result?: string; start?: string; take?: string; points?: string };
export type DrillPage = Page<Drill> & { counts?: number[] };

// records: always the newest first.
export function pageOfDrills(records: DrillRecord[], query: DrillQuery, after?: string): DrillPage {
  const { card, result } = query, selected = card || result ? records.filter((r) => (!card || r.job === card) && (!result || r.result === result)) : records;
  const { skip, limit, times } = windowOf(query);
  if (times.length) return { items: [], total: selected.length, counts: times.map((at) => sinceTime(selected.length, (i) => Date.parse(selected[i].at), at)) };
  const { items, ...rest } = query.start === undefined ? pageOf(selected, after) : { items: selected.slice(skip, skip + Math.min(limit, TEST_ROWS)), total: selected.length };
  const count = new Map<string, number>(), nth = new Map<string, number>(), seen = new Set(items.map((r) => r.id));
  for (const r of records.toReversed()) { const n = (count.get(r.job) ?? 0) + 1; count.set(r.job, n); if (seen.has(r.id)) nth.set(r.id, n); }
  return { items: items.map((r) => ({ ...r, nth: nth.get(r.id)! })), ...rest };
}

// How they ended, of all or of one card, and every card there are records of.
export function sumsOfDrills(records: DrillRecord[], card?: string, after?: string, index = false): DrillSums {
  const stamps: Record<string, number[]> | undefined = index && !card && !after && records.length <= INDEX_LIMIT ? {} : undefined;
  const all: DrillSum = { n: 0, until: 0 }, results: DrillSums["results"] = {}, cards = new Map<string, DrillCard>();
  for (const r of records) {
    const its = cards.get(r.job);
    if (its) its.n++; else cards.set(r.job, { id: r.job, name: r.name, type: r.type, n: 1, last: r.id, at: r.at });
    if (card && r.job !== card) continue;
    if (stamps) (stamps[r.result] ??= []).push(Date.parse(r.at) || 0);
    for (const sum of [all, results[r.result] ??= { n: 0, until: 0 }]) {
      sum.n++;
      sum.last ??= r.at;
      sum.until = Math.max(sum.until, finishedAt(r));
    }
  }
  return { all, results, ...(stamps && { stamps }), cards: pageById([...cards.values()], ({ id }) => id, after) };
}

// The last ones of some cards, and how it went last at each place.
export function marksOfDrills(records: DrillRecord[], jobs: string[]): DrillMarks[] {
  const wanted = new Set(jobs.slice(0, CARDS)), found = new Map<string, DrillMarks>();
  for (const r of records) {
    if (!wanted.has(r.job)) continue;
    let its = found.get(r.job);
    if (!its) found.set(r.job, its = { id: r.job, n: 0, items: [], places: {} });
    its.n++;
    if (its.items.length < MARKS) its.items.push(r);
    if (r.result === "ok" || r.result === "failed") its.places[r.place ?? ""] ??= { at: r.at, result: r.result };
  }
  return [...found.values()];
}
