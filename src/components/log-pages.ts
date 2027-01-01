import { drillUrl, loadTests } from "@/lib/test-selection";
import { useEffect, useRef, useState } from "react";
import { language, tr } from "@/i18n";
import { FIXED } from "@/lib/fixed";
import { PAGE, type Page } from "@/lib/pages";
import { countRecords, findRecords, sinceTime, type Wanted, wants } from "@/lib/record-pages";
import type { Say } from "@/lib/record-text";
import { drillRec, type Keeping, newest, type Rec, type Selection, visibleDrills } from "@/lib/records";
import type { PcView } from "@/lib/types";
import { ALL, OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import { bytes, date, dayKey, hour } from "./format";
import { at, pcNameOf } from "./me";
import { askAll, type Crowd } from "./virtual-line";
import { everyPage, paged, query, virtualRows } from "./paged";

// The records of all PCs as one list, the newest first, of which only the selected page is read. What is looked for is looked for by the programs, in everything they have.
export type Row = { rec: Rec; pc: string; on: string; time: number }; // on: the id of that PC
type Answer = Page<Rec> & { pcs?: string[]; stamps?: number[]; counts?: number[]; of: number; keep?: Keeping; mark: string }; // of: how many there are at all; mark: another one when any of them is new or gone

export const say: Say = {
  tr, bytes, day: (time) => dayKey(new Date(time).toISOString()), hour: (time) => hour(new Date(time).toISOString()),
  // The year only where it is not this one.
  date: (time) => date(time, new Date(time).getFullYear() !== new Date().getFullYear()),
};
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

// ---- A PC with an older version: all it has, once in a round

type Whole = { round: number; value: Promise<{ all: Rec[]; keep?: Keeping; mark: string }> };
const wholes = new Map<string, Whole>();
let reads = 0;
function wholeOf(pc: string, round: number) {
  let known = wholes.get(pc);
  if (known?.round !== round) {
    const read = async () => {
      const [{ records, keep }, drills] = await Promise.all([ask<{ records: Rec[]; keep?: Keeping }>(at(pc, "/api/logs/records")), oldDrills(pc)]);
      const all = [...records, ...visibleDrills(drills.map((one) => drillRec(one, bytes)), keep)].sort((a, b) => newest(a, b));
      return { all, keep, mark: `old ${++reads}` };
    };
    wholes.set(pc, known = { round, value: read() });
  }
  return known.value;
}
async function oldDrills(pc: string) {
  return (await loadTests((from, after) => ask(at(pc, drillUrl(from, after))))).records;
}

const read = ({ id, name }: PcView, wanted: Wanted, round: number) => paged<Answer>(id, `/api/logs/page${query({ ...wanted, pc: name, lang: language, zone })}`, async () => {
  const { all, keep, mark } = await wholeOf(id, round);
  return { ...findRecords(all, (one) => one, { ...wanted, pc: name }, say), keep, mark };
});
const namesOf = (pc: string, round: number) => everyPage((after) => paged<Page<string>>(pc, `/api/logs/cards${query({ after })}`, async () => {
  const { all } = await wholeOf(pc, round), items = [...new Set(all.filter((r) => r.type).map((r) => r.name))];
  return { items, total: items.length };
}), (name) => name);

// ---- The list

// Whether one of them stands before the other in the list.
const before = (a: Row, b: Row) => b.time - a.time || newest(a.rec, b.rec, a.on, b.on);
const rowOf = (rec: Rec, { id, name }: Pick<PcView, "id" | "name">): Row => ({ rec, pc: name, on: id, time: Date.parse(rec.at) });

// crowd: the virtual PCs, which answer all together when no single one is looked at. drawn: what is only on this page, by the PC it is shown for.
export function useRecordPages(list: PcView[], place: string, wanted: Wanted, drawn: Map<string, Rec[]>, crowd?: Crowd) {
  const [sources, setSources] = useState<{ round: number; key: string; page: number; rows: Row[]; total: number; by: Map<string, Answer> } | null>(null);
  const [wrong, setWrong] = useState(""), [refreshing, setRefreshing] = useState(false), [cards, setCards] = useState(new Map<string, { mark: string; names: string[] }>());
  const [round, setRound] = useState(0);
  const [choice, choose] = useState({ key: "", page: 1 });
  const key = JSON.stringify([wanted, place]), requested = choice.key === key ? choice.page : 1;
  if (choice.key !== key) choose({ key, page: 1 });
  const now = useRef({ list, drawn, crowd }), last = useRef(0), known = useRef(sources);
  useEffect(() => { now.current = { list, drawn, crowd }; known.current = sources; });
  // Leave an older page alone while live records arrive.
  useEffect(() => {
    if (!list.length || requested !== 1) return;
    const timer = setTimeout(() => { last.current = Date.now(); setRound((n) => n + 1); }, Math.max(last.current ? 700 : 0, last.current + FIXED.records - Date.now()));
    return () => clearTimeout(timer);
  }, [list, requested]);
  useEffect(() => {
    if (!round) return;
    let left = false;
    const timer = setTimeout(async () => {
      const [filter, where] = JSON.parse(key) as [Wanted, string];
      const { crowd } = now.current, whole = where === "all" ? crowd : undefined; // the virtual ones as one
      const pcs: PcView[] = now.current.list.filter((pc) => (where === "all" && !(whole && pc.id.startsWith(OURS))) || pc.id === where);
      if (whole) pcs.push({ ...pcs[0], id: ALL, name: "", online: true });
      const by = new Map<string, Answer>(), totals = new Map<string, number>(), problems: string[] = [];
      const parts = new Map<string, (start: number, take: number, points?: number[]) => Promise<Answer>>();
      const local = new Map<string, Row[]>();
      const own = (pc: PcView, records: Rec[]) => {
        const fits = wants({ ...filter, pc: pc.name }, say);
        const rows = records.filter((r) => !fits || fits(r, (one) => one)).map((rec) => rowOf(rec, pc)).sort(before);
        if (rows.length) local.set(pc.id + "\\0", rows);
      };
      try {
        await Promise.all(pcs.map(async (pc) => {
          const records = now.current.drawn.get(pc.id);
          const get = (start: number, take: number, points?: number[]) => { const asks = { ...filter, start: String(start), take: String(take), index: !take && !points && pcs.length > 1 && pc.id !== ALL ? "yes" : undefined, points: points?.join() }; return pc.id === ALL ? askAll<Answer>(`/api/logs/page${query({ ...asks, lang: language, zone })}`, whole!) : read(pc, asks, round); };
          if (pc.online) try {
            const old = known.current;
            const cached = pc.id.startsWith(OURS) && old?.round === round && old.key === key ? old.by.get(pc.id) : undefined;
            const info = cached?.stamps ? cached : await get(0, 0);
            if (records) own(pc, records);
            if (pc.id === ALL) for (const one of now.current.list) if (one.id.startsWith(OURS) && now.current.drawn.has(one.id)) own(one, now.current.drawn.get(one.id)!);
            by.set(pc.id, info);
            if (info.total) { parts.set(pc.id, get); totals.set(pc.id, info.total); }
            return;
          } catch (e) { problems.push(pc.name + ": " + (e as Error).message); }
          const old = known.current;
          if (old?.key === key) {
            const cached = old.by.get(pc.id);
            if (cached) by.set(pc.id, cached);
            own(pc, old.rows.filter((row) => row.on === pc.id).map((row) => row.rec));
          }
        }));
        for (const [id, rows] of local) totals.set(id, rows.length);
        const total = [...totals.values()].reduce((a, b) => a + b, 0);
        const page = Math.min(requested, Math.max(1, Math.ceil(total / PAGE)));
        // Locate both boundaries in the merged time order using counts alone.
        const split = (n: number) => totals.size === 1 ? new Map([[totals.keys().next().value!, Math.min(total, n)]]) :
          shareOut(n, totals, async (id, points) => {
            if (left) throw new Error();
            const rows = local.get(id);
            if (rows) return points.map((at) => sinceTime(rows.length, (i) => rows[i].time, at));
            const times = by.get(id)?.stamps;
            if (times) return points.map((at) => sinceTime(times.length, (i) => times[i], at));
            return (await parts.get(id)!(0, 0, points)).counts!;
          });
        const [from, to] = await Promise.all([split((page - 1) * PAGE), split(page * PAGE)]);
        if (left) return;
        const batch = await virtualRows<Rec>("logs", [...parts.keys()].map((pc) => ({ pc, start: from.get(pc)!, take: to.get(pc)! - from.get(pc)! })), { ...filter, lang: language, zone });
        const chunks = await Promise.all(pcs.map(async (pc) => {
          const start = from.get(pc.id) ?? 0, take = (to.get(pc.id) ?? 0) - start;
          const id = pc.id + "\\0", rows = local.get(id)?.slice(from.get(id), to.get(id)) ?? [];
          if (take) {
            const batched = batch.get(pc.id), result = batched ? { items: batched, pcs: undefined } : await parts.get(pc.id)!(start, take);
            rows.push(...result.items.map((rec, i) => rowOf(rec, result.pcs ? { id: result.pcs[i], name: pcNameOf(result.pcs[i]) } : pc)));
          }
          return rows;
        }).concat([...local].flatMap(([id, rows]) => (pcs.some((pc) => pc.id + "\0" === id) ? [] : [Promise.resolve(rows.slice(from.get(id), to.get(id)))]))));
        if (!left) setSources({ round, key, page, rows: chunks.flat().sort(before), total, by });
      } catch (e) { problems.push((e as Error).message); }
      if (!left) { setWrong([...new Set(problems)].join(", ")); setRefreshing(false); }
    }, known.current && known.current.key !== key ? 150 : 0);
    return () => { left = true; clearTimeout(timer); };
  }, [round, key, requested]);

  // Which cards there are to choose from.
  const marks = [...(sources?.by ?? [])].map(([pc, { mark }]) => `${pc} ${mark}`).sort().join();
  useEffect(() => {
    let left = false;
    for (const [pc, { mark }] of known.current?.by ?? []) void (async () => {
      const { crowd } = now.current, names = await (pc === ALL ? crowd ? everyPage((after) => askAll<Page<string>>(`/api/logs/cards${query({ after })}`, crowd), (name) => name) : Promise.resolve(null) : namesOf(pc, round)).catch(() => null);
      if (!left && names) setCards((all) => (all.get(pc)?.mark === mark ? all : new Map(all).set(pc, { mark, names })));
    })();
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the round is only for a PC with an older version
  }, [marks]);

  const asked = sources ? JSON.parse(sources.key) as [Wanted, string] : undefined;
  const again = () => { choose({ key, page: 1 }); setRefreshing(true); last.current = Date.now(); setRound((n) => n + 1); };
  const shownFor = place === "all" ? [...cards] : [...cards].filter(([pc]) => pc === place);
  return { rows: sources?.rows ?? [], total: sources?.total ?? 0, page: sources?.page ?? 1, selectedPage: Math.min(requested, Math.max(1, Math.ceil((sources?.total ?? 0) / PAGE))), setPage: (page: number) => choose({ key, page }), asked, by: sources?.by ?? new Map<string, Answer>(), names: shownFor.flatMap(([, { names }]) => names), done: !!sources, wrong, again, refreshing, round };
}

// ---- How many there are, for deleting them

export type Counts = { total: number; revision: string; from: number[]; old: number[] };
export const countsOf = (pc: string, round: number, from: number[], old: number[] = []) => paged<Counts>(pc, `/api/logs/counts${query({ from: from.join(), old: old.join() })}`, async () => {
  const [{ all }, { entries, revision }] = await Promise.all([wholeOf(pc, round), ask<Selection>(at(pc, "/api/logs/selection"))]);
  // What is counted has to be the very same as what would be deleted there.
  if (!revision || entries.length !== all.length || entries.some((e, i) => e.id !== all[i].id || e.at !== all[i].at)) throw new Error("삭제 대상 확인 불가");
  return { ...countRecords(all, from, old), revision };
});

// How many of the newest `most` of all PCs together are on each: from when on there are just as many is found by asking for the counts at some times, again and again between two of them.
const EACH = 50;
export async function shareOut(most: number, totals: Map<string, number>, ask: (pc: string, from: number[]) => Promise<number[]>): Promise<Map<string, number>> {
  const pcs = [...totals.keys()].sort((a, b) => (a < b ? -1 : 1)), sum = (all: number[]) => all.reduce((n, one) => n + one, 0);
  if (sum([...totals.values()]) <= most) return new Map(totals);
  if (most <= 0) return new Map(pcs.map((pc) => [pc, 0]));
  let low = -8.64e15, high = 8.64e15; // at `low` there are at least so many, at `high` fewer
  const above = new Map(pcs.map((pc) => [pc, 0])), here = new Map(totals);
  // First around now, where they are.
  let times = [0, ...Array.from({ length: EACH - 2 }, (_, i) => Date.now() - (EACH - 3 - i) ** 2 * 6 * 3_600_000), Date.now() + 86_400_000];
  while (high - low > 1) {
    const at = [...new Set(times)].filter((t) => t > low && t < high);
    const counts = await Promise.all(pcs.map((pc) => ask(pc, at)));
    at.forEach((time, i) => {
      const n = sum(counts.map((all) => all[i]));
      if (n >= most ? time > low : time < high) pcs.forEach((pc, p) => (n >= most ? here : above).set(pc, counts[p][i]));
      if (n >= most) low = Math.max(low, time); else high = Math.min(high, time);
    });
    const step = (high - low) / (EACH + 1);
    times = step < 1 ? Array.from({ length: Math.min(EACH, high - low - 1) }, (_, i) => low + 1 + i) : Array.from({ length: EACH }, (_, i) => Math.floor(low + step * (i + 1)));
  }
  // All of the same moment: by the order of the PCs, as in the list.
  let left = most - sum([...above.values()]);
  return new Map(pcs.map((pc) => { const more = Math.min(left, here.get(pc)! - above.get(pc)!); left -= more; return [pc, above.get(pc)! + more]; }));
}
