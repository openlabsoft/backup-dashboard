import { useEffect, useRef, useState } from "react";
import { PAST_ROWS, type Past, type PastPage, pastOf } from "@/lib/plan-sums";
import type { JobView } from "@/lib/types";
import { shareOut } from "./log-pages";
import { everyPage, query } from "./paged";
import { byPc, fromAll } from "./plan-pages";
import { askAll, type Crowd } from "./virtual-line";

type Source = { total: number; read: (start: number, take: number) => Promise<Past[]>; since: (times: number[]) => Promise<number[]> };

// The backups of one day on one PC, of which only those that are asked for are read.
async function sourceOf(jobs: JobView[], from: number, to: number, of: string): Promise<Source> {
  const get = async (start: number, take: number, times?: number[]) => {
    const part = { start: String(start), take: String(take), points: times?.join() };
    const [answer] = await fromAll<PastPage>(jobs, `/api/jobs/past/day${query({ from, to, of, ...part })}`, () => { const all = pastOf(from, to, false); return { add: all.add, over: () => all.over({ part }) }; });
    return answer;
  };
  const first = await get(0, 0);
  if (first.counts) return { total: first.total, read: async (start, take) => (await get(start, take)).items, since: async (times) => (await get(0, 0, times)).counts! };
  // A PC with an older version knows no such pages.
  const all = await everyPage(async (after) => (await fromAll<PastPage>(jobs, `/api/jobs/past/day${query({ from, to, of, after })}`, () => pastOf(from, to, false), { after }))[0], (one) => one.id);
  return { total: all.length, read: async (start, take) => all.slice(start, start + take), since: async (times) => times.map((at) => all.filter((one) => Date.parse(one.at) >= at).length) };
}

// The same of all virtual cards that are shown.
async function sourceOfAll(crowd: Crowd, from: number, to: number): Promise<Source> {
  const get = (start: number, take: number, times?: number[]) => askAll<PastPage>(`/api/jobs/past/day${query({ from, to, start: String(start), take: String(take), points: times?.join() })}`, crowd);
  return { total: (await get(0, 0)).total, read: async (start, take) => (await get(start, take)).items, since: async (times) => (await get(0, 0, times)).counts! };
}

type Shown = { revision: number; key: string; page: number; rows: Past[]; total: number };
// One page of the backups of a day, the newest first. Only the first one takes in what ends meanwhile: the others stay as they were, and go on where the one before ended.
export function useDayPage(jobs: JobView[], of: string, day: string, newest: string, crowd?: Crowd) {
  const [revision, refresh] = useState(0);
  const [shown, setShown] = useState<Shown | null>(null);
  const [choice, choose] = useState({ key: "", page: 1 });
  const key = `${of} ${day}`, page = choice.key === key ? choice.page : 1;
  const now = useRef({ jobs, crowd }), known = useRef(shown);
  useEffect(() => { now.current = { jobs, crowd }; known.current = shown; });
  useEffect(() => {
    if (!day) return;
    const old = known.current?.key === key ? known.current : undefined;
    if (page > 1 && old?.page === page && old.revision === revision) return;
    let left = false;
    void (async () => {
      const start = new Date(`${day}T00:00`), from = start.getTime(), to = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1).getTime();
      const { jobs, crowd } = now.current, its = of ? jobs.filter((job) => job.id === of) : jobs, one = its.length === 1 ? its[0].id : "";
      // The order of the PCs, for backups of the same moment.
      const sources = new Map(await Promise.all([...byPc(its).values()].map(async (group, i) => [String(i).padStart(6, "0"), await sourceOf(group, from, to, one)] as const)));
      if (crowd && !of) sources.set("virtual", await sourceOfAll(crowd, from, to));
      const totals = new Map([...sources].flatMap(([id, { total }]) => (total ? [[id, total] as const] : [])));
      const all = [...totals.values()].reduce((n, some) => n + some, 0);
      const total = page > 1 && old && old.total <= all ? old.total : all, current = Math.min(page, Math.max(1, Math.ceil(total / PAST_ROWS)));
      const split = (n: number) => shareOut(all - total + n, totals, (id, times) => { if (left) throw new Error(); return sources.get(id)!.since(times); });
      const [begin, end] = await Promise.all([split((current - 1) * PAST_ROWS), split(current * PAST_ROWS)]);
      if (left) return;
      const rows = (await Promise.all([...totals.keys()].map((id) => { const skip = begin.get(id)!, take = end.get(id)! - skip; return take ? sources.get(id)!.read(skip, take) : []; }))).flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      if (!left) setShown({ revision, key, page: current, rows, total });
    })().catch(() => { /* what was read last stays until the next time */ });
    return () => { left = true; };
  }, [key, of, day, page, newest, revision]);
  const its = shown?.key === key ? shown : undefined;
  return { reload: () => refresh(n => n + 1), rows: its?.rows ?? [], total: its?.total, page, setPage: (to: number) => choose({ key, page: to }) };
}
