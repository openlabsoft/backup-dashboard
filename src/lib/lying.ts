import { type Egg, separate, type Spot } from "./file-eggs";
import { placesOf, STORE_PLACE } from "./places";
import { isPre } from "./pre";
import type { JobView } from "./types";

// What lies at each place of a card and in each of its permanent stores, for the eggs in their lines, and all of it together.
// eggs: the newest first; bytes: as far as they are known, exact: of all of them. locked: how many are; pre: how many are from before a restore.
export type Lying = { id: string; total: number; bytes: number; exact: boolean; locked?: number; pre?: number; eggs: Omit<Egg, "job">[] };
export const WHOLE = ""; // instead of a place: every backup once, with all places where it lies. total: of these backups. The page shows every file by itself instead
export type LyingAsked = { at?: string; start?: number; count?: number }; // at: only this one
export const MOST_LYING = 200;
export const storeAt = (id: string) => `${STORE_PLACE}${id}`;

const isBefore = (egg: Egg) => egg.spots.some((s) => isPre(s.file.name));
const isLocked = (egg: Egg) => egg.spots.some((s) => s.file.lock);
export function lyingOf(job: JobView, eggs: Egg[], { at, start = 0, count = 0 }: LyingAsked): Lying[] {
  const lines: [string, (s: Spot) => boolean][] = [
    ...placesOf(job).map(({ id }): [string, (s: Spot) => boolean] => [id, (s) => !s.copy && s.id === id]),
    // A copy can also have come by way of the store that all backups use.
    ...(job.stores ?? []).map(({ id, depot }): [string, (s: Spot) => boolean] => [storeAt(id), (s) => s.copy && (s.id.startsWith(`${storeAt(id)} `) || (!!depot && !!s.file.guest && s.file.depot === depot.id))]),
    ...(job.cloudStores ?? []).map(({ id }): [string, (s: Spot) => boolean] => [storeAt(id), (s) => s.copy && !!s.file.guest && s.file.depot === id]),
  ];
  const byId = new Map(eggs.map((egg) => [egg.id, egg.spots]));
  // Of a file by itself also where else its backup lies.
  const alone = (egg: Egg) => separate(egg).map((one) => ({ ...one, also: byId.get(egg.id)!.filter((s) => s !== one.spots[0]) }));
  const only = (has: (s: Spot) => boolean) => eggs.flatMap((egg) => { const spots = egg.spots.filter(has); return spots.length ? [{ ...egg, spots }] : []; });
  const all: [string, Egg[]][] = at === undefined ? [[WHOLE, only((s) => lines.some(([, has]) => has(s)))]] : [];
  return [...all, ...lines.filter(([id]) => at === undefined || id === at).map(([id, has]): [string, Egg[]] => [id, only(has)])].map(([id, some]) => {
    const here = id === WHOLE ? some : some.flatMap(alone), withPc = (s: Spot, of: JobView) => ({ ...s, pc: s.pc || of.pc || "" });
    return {
      id, total: here.length, bytes: here.reduce((n, egg) => n + (egg.size ?? 0), 0), exact: here.every((egg) => egg.size != null), ...(here.some(isLocked) && { locked: here.filter(isLocked).length }), ...(here.some(isBefore) && { pre: here.filter(isBefore).length }),
      eggs: here.slice(start, start + Math.min(MOST_LYING, count)).map(({ job: of, ...egg }) => ({ ...egg, spots: egg.spots.map((s) => withPc(s, of)), ...(egg.also && { also: egg.also.map((s) => withPc(s, of)) }) })),
    };
  });
}
