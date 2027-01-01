import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ExploreAsk, ExploreEntry, ExplorePage, ExploreSort } from "@/lib/explore-types";
import { PAGE } from "@/lib/pages";
import type { Spot } from "./link";
import { listOf } from "./own";

// What tells one thing from another on the page: the PC and the path, never the name.
export const idOf = (pc: string, path: string) => JSON.stringify([pc, path]);
export type Order = { sort: ExploreSort; down: boolean };
export type Search = { word: string; deep: boolean };

// One open folder: what is in it, and what of it is chosen. The view with two halves has two of them.
export type Pane = {
  spot: Spot; pc: string; page: ExplorePage | null; busy: boolean; problem: string;
  search: Search; look: (search: Search) => void;
  more: () => void; // the next lines
  again: () => void; // reads it anew, and keeps what is chosen
  chosen: ExploreEntry[]; picked: ReadonlySet<string>; // picked: their paths
  choose: (paths: string[]) => void;
};
const NONE: Search = { word: "", deep: false };

export type First = { path: string; chosen?: string }; // what is chosen in a folder that opens: a new one is taken once
export function usePane(spot: Spot, { sort, down }: Order, eggs: boolean, first?: First): Pane {
  const pc = spot.kind === "home" ? "" : spot.pc, path = spot.kind === "folder" ? spot.path : "", key = idOf(pc, path);
  const [search, setSearch] = useState({ key, ...NONE }), now = search.key === key ? search : NONE;
  const asked = JSON.stringify([key, sort, down, eggs, now.word, now.deep]);
  const [got, setGot] = useState<{ asked: string; key: string; page: ExplorePage | null; problem: string }>({ asked: "", key: "", page: null, problem: "" });
  const [picks, setPicks] = useState<{ key: string; paths: string[] }>({ key, paths: [] }), [taken, setTaken] = useState<First>();
  if (first !== taken && first?.path === path) { setTaken(first); setPicks({ key, paths: first.chosen ? [first.chosen] : [] }); }
  const turn = useRef(0), filling = useRef(false);

  const read = useCallback(async () => {
    const mine = ++turn.current;
    filling.current = false;
    if (!path) return;
    const body: ExploreAsk = { path, sort, down, ...(eggs && { eggs }), ...(now.word && { word: now.word, deep: now.deep }) };
    try {
      const page = await listOf(pc, body);
      if (mine === turn.current) setGot({ asked, key, page, problem: "" });
    } catch (e) {
      if (mine === turn.current) setGot((was) => ({ asked, key, page: was.key === key ? was.page : null, problem: (e as Error).message }));
    }
  }, [asked, key, pc, path, sort, down, eggs, now.word, now.deep]);
  useEffect(() => { const timer = setTimeout(() => void read(), now.word ? 250 : 0); return () => clearTimeout(timer); }, [read, now.word]);

  const page = got.key === key ? got.page : null;
  const more = useCallback(async () => {
    if (!page?.next || filling.current || got.asked !== asked) return;
    filling.current = true;
    const mine = turn.current;
    try {
      const next = await listOf(pc, { path, sort, down, ...(eggs && { eggs }), after: page.next, ...(now.word && { word: now.word, deep: now.deep }) });
      if (mine === turn.current) setGot((was) => ({ ...was, page: was.page && { ...next, entries: [...was.page.entries, ...next.entries] } }));
    } catch { /* asked again when the end is reached again */ }
    if (mine === turn.current) filling.current = false;
  }, [page, got.asked, asked, pc, path, sort, down, eggs, now.word, now.deep]);

  const picked = useMemo(() => new Set(picks.key === key ? picks.paths : []), [picks, key]);
  const chosen = useMemo(() => page?.entries.filter((one) => picked.has(one.path)) ?? [], [page, picked]);
  // The big folders are still counted: it looks again, later each time.
  const counts = !!page && page.entries.some((one) => one.inside === "looks"), looked = useRef({ key: "", times: 0 });
  useEffect(() => {
    if (!counts || page.entries.length > PAGE) return;
    if (looked.current.key !== key) looked.current = { key, times: 0 };
    if (looked.current.times > 8) return;
    const timer = setTimeout(() => { looked.current.times++; void read(); }, 1500 * 1.6 ** looked.current.times);
    return () => clearTimeout(timer);
  }, [counts, page, key, read]);
  // It can lie far down: the lines up to it are read.
  const far = !!taken?.chosen && picked.has(taken.chosen) && !chosen.length && !!page?.next;
  useEffect(() => { if (far) void more(); }, [far, more]);
  const choose = useCallback((paths: string[]) => setPicks({ key, paths }), [key]);
  const look = useCallback((next: Search) => setSearch({ key, ...next }), [key]);
  return { spot, pc, page, busy: !!path && got.asked !== asked, problem: got.asked === asked ? got.problem : "", search: now, look, more: () => void more(), again: () => void read(), chosen, picked, choose };
}
