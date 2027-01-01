import { useSyncExternalStore } from "react";
import type { Shape } from "@/lib/file-kind";
import type { ExploreCloud, ExplorePage, ExploreRole } from "@/lib/explore-types";
import type { JobType, S3 } from "@/lib/types";
import { cloudOf } from "./clouds";
import { idOf } from "./pane";
import { cloudWord } from "./words";

// What this browser keeps for the explorer: the folders that were pinned, those that were opened often, and the files with a star.
// store: the one that the folder lies in, or the disk; top: that store itself.
export type Place = { pc: string; path: string; name: string; store?: string; role?: ExploreRole; shared?: boolean; cloud?: ExploreCloud };
type Opened = Place & { n: number; last: number };
// A backup file, as the lists of the start page show it. place: as the program calls where it lies, see ExploreFind.
export type Star = { pc: string; job: string; place: string; name: string; at?: string; bytes?: number | null; card: string; type: JobType; shape: Shape; title: string; copy: boolean; shared: boolean; drive?: { s3?: { kind: S3["kind"] } }; account: string };
export const starId = ({ pc, job, place, name }: Pick<Star, "pc" | "job" | "place" | "name">) => JSON.stringify([pc, job, place, name]);

function kept<T>(key: string) {
  const read = (): T[] => { try { const all: unknown = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(all) ? all as T[] : []; } catch { return []; } };
  let now = read();
  const pages = new Set<() => void>(), tell = () => { for (const page of pages) page(); };
  // Another window of the explorer changed it.
  addEventListener("storage", (e) => { if (e.key === key || e.key === null) { now = read(); tell(); } });
  const listen = (page: () => void) => { pages.add(page); return () => { pages.delete(page); }; };
  return {
    get: () => now,
    use: () => useSyncExternalStore(listen, () => now),
    set: (next: T[]) => { now = next; try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* until the page closes */ } tell(); },
  };
}
const pins = kept<Place>("explorer-pins"), opened = kept<Opened>("explorer-opened"), stars = kept<Star>("explorer-stars");
const same = (a: Place, b: Pick<Place, "pc" | "path">) => idOf(a.pc, a.path) === idOf(b.pc, b.path);

export const usePins = pins.use;
export const isPinned = (one: Pick<Place, "pc" | "path">) => pins.get().some((its) => same(its, one));
export const pin = ({ pc, path, name, store, role, shared, cloud }: Place) => { if (!isPinned({ pc, path })) pins.set([...pins.get(), { pc, path, name, store, role, shared, cloud }]); };
export const unpin = (one: Pick<Place, "pc" | "path">) => pins.set(pins.get().filter((its) => !same(its, one)));
export const fillPin = (one: Place) => pins.set(pins.get().map((its) => (same(its, one) ? one : its)));
export function movePin(from: number, to: number) {
  const next = [...pins.get()], [one] = next.splice(from, 1);
  next.splice(to, 0, one);
  pins.set(next);
}

// How often a folder was opened counts less the longer ago that was: half after two weeks.
const MOST = 60, SHOWN = 4, HALF = 14 * 24 * 60 * 60 * 1000;
const weight = ({ n, last }: Opened, now: number) => n * 0.5 ** ((now - last) / HALF);
export function visit(one: Place) {
  const now = Date.now(), was = opened.get().find((its) => same(its, one));
  opened.set([{ ...one, n: (was ? weight(was, now) : 0) + 1, last: now }, ...opened.get().filter((its) => its !== was)].slice(0, MOST));
}
const TWICE = 1.5; // opened once is not often
export function useOften(): Place[] {
  const all = opened.use(), pinned = pins.use(), now = all[0]?.last ?? 0;
  return all.filter((one) => weight(one, now) > TWICE && !pinned.some((its) => same(its, one))).sort((a, b) => weight(b, now) - weight(a, now)).slice(0, SHOWN);
}

export const useStars = stars.use;
export function turnStar(one: Star) {
  const id = starId(one), rest = stars.get().filter((its) => starId(its) !== id);
  stars.set(rest.length < stars.get().length ? rest : [one, ...rest]);
}

// A folder as its page tells it.
export function placeOf(pc: string, page: ExplorePage): Place {
  const { path, name, store, way } = page;
  return { pc, path, name, store: store ? (store.cloud ? undefined : store.name) : page.cloud ? undefined : way[0]?.name, role: store?.role, shared: store?.shared, cloud: cloudOf(page) };
}
// Where it lies, in words that are not translated: the store or the disk, and the PC; of a cloud its account.
export const lineOf = ({ pc, store, cloud }: Place, pcName: (pc: string) => string) => (cloud ? [cloudWord(cloud), cloud.account ?? pcName(pc)] : [store, pcName(pc)]).filter(Boolean).join(", ");
