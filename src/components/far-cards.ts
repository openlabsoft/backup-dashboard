import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { OURS } from "@/lib/virtual-id";
import type { JobView, PcView } from "@/lib/types";
import type { Only } from "./list-only";
import { query } from "./paged";
import { askAll, type Crowd, useVirtual } from "./virtual-line";

// The virtual cards of the list: which are looked for is found by the program, as they are not here.
export const sameAsked = (typed: string, only: Only) => (typed.trim() || only !== "all" ? query({ typed: typed.trim(), only }).slice(1) : "");
type Found = { counts: Record<Only, number>; pcs: Record<string, number> };
// How many there are of each sort, and how many of those that are looked for on each PC. Except for running backups these stay while the same is looked for: the cards do not jump when one turns into something else.
export function useSift(crowd: Crowd | undefined, typed: string, only: Only, live?: number): Found | undefined {
  const [known, setKnown] = useState<{ of: string; its: Found }>(), asks = sameAsked(typed, only), of = crowd ? `${asks} ${crowd.hide} ${crowd.many}` : "", key = crowd ? `${asks} ${crowd.key} ${live ?? ""}` : "";
  useEffect(() => {
    if (!crowd) return;
    let left = false;
    const timer = setTimeout(() => void askAll<Found>(`/api/cards/sift${asks && `?${asks}`}`, crowd).then((its) => { if (!left) setKnown((had) => ({ of, its: only !== "busy" && had?.of === of ? { ...its, pcs: had.its.pcs } : its })); }, () => {}), typed.trim() && known?.of !== of ? 150 : 0); // while somebody types
    return () => { left = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says all of it
  }, [key]);
  return crowd && known?.its;
}

type Chunk = { ids: string[]; busy?: symbol };
const EACH = 100; // cards in one answer
// The ids of the virtual cards that stand on the open pages of the list, read once a page of a PC comes near. A card that is not here yet has a place.
export function useFarPages(list: PcView[], pages: Record<string, number>, asks: string, per: number, busy?: Found) {
  const [known, setKnown] = useState<{ asks: string; by: Map<string, Chunk> }>({ asks, by: new Map() }), held = useVirtual().held, now = useRef({ list, pages, busy });
  useLayoutEffect(() => { now.current = { list, pages, busy }; }); // before the list asks for what is near
  const stamp = useMemo(() => busy && Symbol(), [busy]);
  const by = known.asks === asks ? known.by : NOTHING, going = useRef(new Map<string, Found | undefined>());
  const want = useCallback((pcs: string[]) => {
    for (const pc of pcs) {
      const { list, pages } = now.current, one = list.find(({ id }) => id === pc);
      if (!one || !pc.startsWith(OURS)) continue;
      const page = Math.min(pages[pc] ?? 1, busy ? Math.ceil((busy.pcs[pc] || 1) / per) : Infinity);
      const chunk = Math.floor((page - 1) * per / EACH), key = `${pc} ${chunk}`, all = `${asks} ${key} ${one.count}`;
      if (going.current.has(all) && going.current.get(all) === busy) continue;
      going.current.set(all, busy);
      void askAll<{ ids: string[] }>(`/api/cards/page?pc=${pc}&at=${chunk * EACH}${asks && `&${asks}`}`, { hide: "" }).then(({ ids }) => {
        if (busy === now.current.busy) setKnown((had) => ({ asks, by: new Map(had.asks === asks ? had.by : []).set(key, { ids, busy: stamp }) }));
      }, () => {}).finally(() => { if (going.current.get(all) === busy) going.current.delete(all); });
    }
  }, [asks, per, busy, stamp]);
  // With another number of cards the pages that were read are read again.
  const counts = list.flatMap(({ id, count }) => (id.startsWith(OURS) ? `${id} ${count}` : [])).join(), before = useRef(counts);
  useEffect(() => {
    if (before.current === counts) return;
    const had = new Set(before.current.split(","));
    before.current = counts;
    want(counts.split(",").flatMap((one) => { const pc = one.split(" ")[0]; return !had.has(one) && [...by.keys()].some((key) => key.startsWith(`${pc} `)) ? [pc] : []; }));
  }, [counts, want, by]);
  return useMemo(() => ({
    want,
    stale: (pc: string, from: number) => !!busy && by.get(`${pc} ${Math.floor(from / EACH)}`)?.busy !== stamp,
    of: (pc: string, from: number, many: number): JobView[] => { const ids = by.get(`${pc} ${Math.floor(from / EACH)}`)?.ids, first = from % EACH; return Array.from({ length: Math.max(0, many) }, (_, i) => { const id = ids?.[first + i]; return (id && held.get(id)) || { id: id ?? `${pc} ${from + i}`, pc, indexOnly: true } as unknown as JobView; }); },
  }), [by, held, want, busy, stamp]);
}
const NOTHING = new Map<string, Chunk>();
