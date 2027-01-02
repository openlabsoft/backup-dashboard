import { useEffect, useRef, useState } from "react";
import type { JobView } from "@/lib/types";
import { PAST_ROWS, type Past, type PastPage, pastOf } from "@/lib/plan-sums";
import { shareOut } from "./log-pages";
import { everyPage, query } from "./paged";
import { byPc, fromAll } from "./plan-pages";
import { askAll, type Crowd } from "./virtual-line";

type Source = { total: number; read: (start: number, take: number) => Promise<Past[]>; since: (times: number[]) => Promise<number[]> };

const ALL = { from: 0, to: 8.64e15, off: "all" } as const; // of all times, also those that were cancelled

// The backups on one PC, of which only those that are asked for are read.
async function sourceOf(jobs: JobView[], of: string, wrong: string[]): Promise<Source> {
  const get = async (start: number, take: number, times?: number[]) => {
    const part = { start: String(start), take: String(take), points: times?.join() };
    const [answer] = await fromAll<PastPage>(jobs, `/api/jobs/past/day${query({ ...ALL, of, ...part })}`, () => { const all = pastOf(ALL.from, ALL.to, ALL.off); return { add: all.add, over: () => all.over({ part }) }; }, {}, [], wrong);
    return answer;
  };
  const first = await get(0, 0);
  if (first.counts) return { total: first.total, read: async (start, take) => (await get(start, take)).items, since: async (times) => (await get(0, 0, times)).counts! };
  // A PC with an older version knows no such pages.
  const all = await everyPage(async (after) => (await fromAll<PastPage>(jobs, `/api/jobs/past/day${query({ ...ALL, of, after })}`, () => pastOf(ALL.from, ALL.to, ALL.off), { after }))[0], (one) => one.id);
  return { total: all.length, read: async (start, take) => all.slice(start, start + take), since: async (times) => times.map((at) => all.filter((one) => Date.parse(one.at) >= at).length) };
}

// The same of all virtual cards that are shown.
async function sourceOfAll(crowd: Crowd): Promise<Source> {
  const get = (start: number, take: number, times?: number[]) => askAll<PastPage>(`/api/jobs/past/day${query({ ...ALL, start: String(start), take: String(take), points: times?.join() })}`, crowd);
  return { total: (await get(0, 0)).total, read: async (start, take) => (await get(start, take)).items, since: async (times) => (await get(0, 0, times)).counts! };
}

type Shown = { wrong?: string; revision: number; key: string; page: number; rows: Past[]; total: number };
// One page of all backups, the newest first. Only the first one takes in what ends meanwhile: the others stay as they were, and go on where the one before ended.
export function usePastPage(jobs: JobView[], of: string, newest: string, crowd?: Crowd) {
  const [revision, refresh] = useState(0);
  const [shown, setShown] = useState<Shown | null>(null);
  const [choice, choose] = useState({ key: "", page: 1 });
  const key = of, page = choice.key === key ? choice.page : 1;
  const now = useRef({ jobs, crowd }), known = useRef(shown), held = useRef<{ count: string; sources: Map<string, Source> }>(undefined);
  useEffect(() => { now.current = { jobs, crowd }; known.current = shown; });
  useEffect(() => {
    const old = known.current?.key === key ? known.current : undefined;
    if (page > 1 && old?.page === page && old.revision === revision) return;
    let left = false;
    void (async () => {
      const { jobs, crowd } = now.current, its = of ? jobs.filter((job) => job.id === of) : jobs, one = its.length === 1 && !(crowd && !of) ? its[0].id : "", wrong: string[] = [];
      // Another page is of the same count: then only its lines are asked for.
      const count = `${revision} ${newest} ${key}`;
      let sources = held.current?.count === count ? held.current.sources : undefined;
      if (!sources) {
        // The order of the PCs, for backups of the same moment.
        sources = new Map(await Promise.all([...byPc(its).values()].map(async (group, i) => [String(i).padStart(6, "0"), await sourceOf(group, one, wrong)] as const)));
        if (crowd && !of) sources.set("virtual", await sourceOfAll(crowd));
        if (left) return;
        if (!wrong.length) held.current = { count, sources };
      }
      const from = sources;
      const totals = new Map([...sources].flatMap(([id, { total }]) => (total ? [[id, total] as const] : [])));
      const all = [...totals.values()].reduce((n, some) => n + some, 0);
      const total = page > 1 && old && old.total <= all ? old.total : all, current = Math.min(page, Math.max(1, Math.ceil(total / PAST_ROWS)));
      const split = (n: number) => shareOut(all - total + n, totals, (id, times) => { if (left) throw new Error(); return from.get(id)!.since(times); });
      const [begin, end] = await Promise.all([split((current - 1) * PAST_ROWS), split(current * PAST_ROWS)]);
      if (left) return;
      const rows = (await Promise.all([...totals.keys()].map((id) => { const skip = begin.get(id)!, take = end.get(id)! - skip; return take ? from.get(id)!.read(skip, take) : []; }))).flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      if (!left) setShown({ revision, key, page: current, rows, total, wrong: wrong[0] });
    })().catch(() => { /* what was read last stays until the next time */ });
    return () => { left = true; };
  }, [key, of, page, newest, revision]);
  const its = shown?.key === key ? shown : undefined;
  return { reload: () => refresh(n => n + 1), rows: its?.rows ?? [], total: its?.total, wrong: its?.wrong, page: its && page > Math.ceil(its.total / PAST_ROWS) ? its.page : page, setPage: (to: number) => choose({ key, page: to }) };
}
