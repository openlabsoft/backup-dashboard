import { useEffect, useMemo, useRef, useState } from "react";
import { TEST_ROWS, type DrillPage, CARDS, type Drill, type DrillCard, type DrillMarks, type DrillSums } from "@/lib/drill-lists";
import { sinceTime } from "@/lib/record-pages";
import { shareOut } from "./log-pages";
import type { DrillRecord, JobView, PcView } from "@/lib/types";
import { restoreText } from "@/lib/words";
import { ask } from "./ask";
import { everyPage, query, virtualRows } from "./paged";
import { pollAfter } from "./poll";
import { askAll, type Crowd, heldCard } from "./virtual-line";
import { ALL, OURS } from "@/lib/virtual-id";

export type Rec = Drill & { pc: string };
type Left = { job: string; bytes: number }; // what drills left behind on the disk
export type Card = DrillCard & { pc: string };
export type Sums = Pick<DrillSums, "all" | "results">;
type Said = DrillSums & { revision?: string; waits: string[]; left?: Left[] };
export const cardKey = (pc: string | undefined, id: string) => JSON.stringify([pc ?? "", id]);

// This PC keeps the records of the others, also for when they are away.
const readSums = (pc: string, card?: string, fresh?: boolean, after?: string, index = false) => ask<Said>(`/api/drills/sums${query({ pc, card, index: index ? "yes" : "", fresh: fresh ? "yes" : "", after })}`);
const readPage = (pc: string, card: string, result: string, start: number, take: number, points?: number[]) => ask<DrillPage>(`/api/drills/page${query({ pc, card, result, start, take, points: points?.join() })}`);
const readMarks = async (pc: string, jobs: string[]) => (await ask<{ cards: DrillMarks[] }>(`/api/drills/marks${query({ pc, jobs: jobs.join() })}`)).cards;

const told = <T extends DrillRecord>(r: T): T => ({ ...r, message: restoreText(r.message) });
export function together(all: Sums[]): Sums {
  const one = (sums: (Sums["all"] | undefined)[]) => sums.reduce<Sums["all"]>((a, b) => (b ? { n: a.n + b.n, until: Math.max(a.until, b.until), last: [a.last, b.last].filter((at): at is string => !!at).sort((x, y) => Date.parse(y) - Date.parse(x))[0] } : a), { n: 0, until: 0 });
  return { all: one(all.map((s) => s.all)), results: Object.fromEntries((["ok", "failed", "skipped", "stopped"] as const).map((which) => [which, one(all.map((s) => s.results[which]))])) };
}

type Far = Sums & { waits: string[]; running?: string; soon: number | null };
type Look = { key: string; round: number; by: Map<string, Sums & { stamps?: Record<string, number[]>; revision?: string; cards: DrillCard[] }>; waits: string[]; left: Left[]; running?: string; soon?: number | null };

// What there is to say about every drill on the PCs that are shown, read anew when one begins or ends. pick: the card and the result that are looked for; near: the cards of which the last ones are shown.
export function useRecords(list: PcView[], jobs: JobView[], pick: { pc?: string; card: string; result: string }, near: { pc?: string; id: string }[], page: number, crowd?: Crowd) {
  const [look, setLook] = useState<Look | null>(null);
  const [asked, again] = useState(0);
  const key = `${asked} ${crowd?.key} ${list.map((p) => `${p.id} ${p.online}`).join()} ${jobs.map((j) => `${j.id} ${j.drilled?.at ?? ""} ${!!j.drilling}`).join()}`;
  const now = useRef({ list, crowd }), rounds = useRef(0);
  useEffect(() => { now.current = { list, crowd }; });
  useEffect(() => {
    let left = false;
    // The virtual PCs answer as one.
    const { list, crowd } = now.current, whole = crowd ? askAll<Far>("/api/drills/sums", crowd).then((its) => its, () => undefined) : Promise.resolve(undefined);
    void Promise.all(list.map(async ({ id }) => {
      try {
        const first = await readSums(id, undefined, true, undefined, list.length + Number(!!crowd) > 1), cards = first.cards.next ? [...first.cards.items, ...await everyPage(async (after) => (await readSums(id, undefined, false, after ?? first.cards.next)).cards, (card) => card.id)] : first.cards.items;
        return { id, waits: first.waits, left: first.left ?? [], its: { stamps: first.stamps, all: first.all, results: first.results, revision: first.revision, cards } };
      } catch { return { id, waits: [], left: [], its: { all: { n: 0, until: 0 }, results: {}, cards: [] } }; }
    })).then(async (parts) => { const far = await whole; if (!left) setLook({ key, round: ++rounds.current, by: new Map<string, Sums & { stamps?: Record<string, number[]>; revision?: string; cards: DrillCard[] }>([...parts.map((p): [string, typeof p.its] => [p.id, p.its]), ...(far ? [[ALL, { all: far.all, results: far.results, cards: [] }] as [string, Sums & { cards: DrillCard[] }]] : [])]), waits: [...parts.flatMap((p) => p.waits), ...far?.waits ?? []], left: parts.flatMap((p) => p.left), running: far?.running, soon: far?.soon }); });
    return () => { left = true; };
  }, [key]);
  // A short one can be over before anything was told of it: looked at until nothing waits any more.
  const waiting = !!look?.waits.length;
  useEffect(() => {
    if (!waiting) return;
    const stop = pollAfter(() => again((i) => i + 1), 2000, true);
    return stop;
  }, [waiting]);

  // ---- The list
  const round = look?.round ?? 0, wanted = JSON.stringify([pick.pc, pick.card, pick.result]);
  const indexes = useMemo(() => {
    const times = new Map<string, number[]>();
    for (const [pc, { stamps }] of look?.by ?? []) if (stamps && !pick.card) {
      const selected = pick.result ? [...stamps[pick.result] ?? []] : Object.values(stamps).flat();
      times.set(pc, selected.sort((a, b) => b - a));
    }
    return times;
  }, [look, pick.card, pick.result]);
  const [lines, setLines] = useState<{ key: string; page: number; records: Rec[]; total: number } | null>(null);
  const [chosen, setChosen] = useState<{ card: string; sums: Sums } | null>(null);
  const known = useRef(lines);
  useEffect(() => { known.current = lines; });
  useEffect(() => {
    if (!look) return;
    let left = false;
    const [pc, card, result] = JSON.parse(wanted) as [string | null, string, Drill["result"] | ""];
    const read = async () => {
      const selected = card ? await readSums(pc ?? "", card) : undefined;
      if (left) return;
      if (selected) setChosen({ card: JSON.stringify([pc, card]), sums: selected });
      const old = known.current;
      if (page > 1 && old?.key === wanted && old.page === page) return;
      // A virtual card is looked for on its own PC.
      const pcs = card && pc?.startsWith(OURS) ? [pc] : [...look!.by.keys()].filter((id) => pc === null || pc === id);
      const read = (id: string, start: number, take: number, points?: number[]) => (id === ALL ? askAll<DrillPage>(`/api/drills/page${query({ result, start, take, points: points?.join() })}`, now.current.crowd!) : readPage(id, card, result, start, take, points));
      // Keep the original PC order for tests with the same timestamp.
      const totals = new Map<string, number>();
      pcs.forEach((id, i) => {
        const sums = selected ?? look!.by.get(id)!;
        const n = result ? sums.results[result]?.n : sums.all.n;
        if (n) totals.set(String(i).padStart(10, "0"), n);
      });
      const total = [...totals.values()].reduce((n, count) => n + count, 0);
      const current = Math.min(page, Math.max(1, Math.ceil(total / TEST_ROWS)));
      const split = (n: number) => totals.size === 1 ? new Map([[totals.keys().next().value!, Math.min(n, total)]]) :
        shareOut(n, totals, async (key, points) => {
          if (left) throw new Error();
          const times = indexes.get(pcs[Number(key)]);
          if (times) return points.map((at) => sinceTime(times.length, (i) => times[i], at));
          return (await read(pcs[Number(key)], 0, 0, points)).counts!;
        });
      const [from, to] = await Promise.all([split((current - 1) * TEST_ROWS), split(current * TEST_ROWS)]);
      if (left) return;
      const batch = await virtualRows<Drill>("drills", [...totals.keys()].map((key) => ({ pc: pcs[Number(key)], start: from.get(key)!, take: to.get(key)! - from.get(key)! })), { card, result });
      const chunks = await Promise.all([...totals.keys()].map(async (key) => {
        const id = pcs[Number(key)], start = from.get(key)!, take = to.get(key)! - start;
        if (!take) return [];
        const items = batch.get(id) ?? (await read(id, start, take)).items;
        return items.map((r): Rec => ({ ...told(r), pc: id === ALL ? heldCard(r.job)?.pc ?? "" : id }));
      }));
      const records = chunks.flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      if (!left) setLines({ key: wanted, page: current, records, total });
    };
    void read().catch(() => {}); // keep the last page until the next refresh
    return () => { left = true; };
  }, [look, wanted, page, indexes]);

  // ---- The last ones of the cards that are shown
  const [marks, setMarks] = useState(new Map<string, DrillMarks & { round: number }>());
  const shown = JSON.stringify([...Map.groupBy(near, (job) => job.pc ?? "")].map(([pc, its]) => [pc, [...new Set(its.map((job) => job.id))].sort()]));
  const got = useRef(marks);
  useEffect(() => { got.current = marks; });
  useEffect(() => {
    if (!round) return;
    let left = false;
    for (const [pc, ids] of JSON.parse(shown) as [string, string[]][]) {
      const wants = ids.filter((id) => got.current.get(cardKey(pc, id))?.round !== round);
      for (let i = 0; i < wants.length; i += CARDS) {
        const some = wants.slice(i, i + CARDS);
        void readMarks(pc, some).then((cards) => {
          if (left) return;
          const by = new Map(cards.map((card) => [card.id, card]));
          setMarks((all) => { const next = new Map(all); for (const id of some) { const its = by.get(id); next.set(cardKey(pc, id), { id, n: 0, places: {}, ...its, items: (its?.items ?? []).map(told), round }); } return next; });
        }, () => {});
      }
    }
    return () => { left = true; };
  }, [shown, round]);

  // A test can finish after the tab has already closed.
  const pending = useRef<Set<ReturnType<typeof setTimeout>> | null>(null);
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    pending.current = timers;
    return () => {
      pending.current = null;
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, []);
  const refresh = () => {
    const timers = pending.current;
    if (!timers) return;
    again((i) => i + 1);
    const timer = setTimeout(() => {
      timers.delete(timer);
      again((i) => i + 1);
    }, 1500);
    timers.add(timer);
  };
  const cards = useMemo((): Card[] => [...look?.by ?? []].flatMap(([pc, { cards }]) => cards.map((card) => ({ ...card, pc }))), [look]);
  const whole = useMemo(() => together([...look?.by.values() ?? []]), [look]);
  const of = JSON.stringify([pick.pc, pick.card]), sums = pick.card ? (chosen?.card === of ? chosen.sums : undefined) : whole;
  return {
    records: lines?.records ?? [], total: lines?.total ?? 0, shownPage: Math.min(page, Math.max(1, Math.ceil((lines?.total ?? 0) / TEST_ROWS))), cards, marks, sums, by: look?.by ?? new Map() as Look["by"], waits: look?.waits ?? [], left: look?.left ?? [], running: look?.running, soon: look?.soon ?? null,
    loaded: !!look, current: look?.key === key && lines?.key === wanted && lines.page === page && !!sums, again: refresh, discard: () => again((i) => i + 1),
  };
}
