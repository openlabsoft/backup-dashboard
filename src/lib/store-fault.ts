import path from "node:path";
import { key, titled, within } from "./depot-place";
import { placesOf, storeSub, storeSubs } from "./places";
import type { CardCloud, Depot, Job, Note, Store } from "./types";
import { folder } from "./validate";
import { permanentName } from "./words";

// What is not right with the copy stores of a backup. None of it keeps the backup from running: a store that could harm other files is left alone when something is copied, moved or tidied up.

export type Card = Pick<Job, "id" | "name" | "source" | "also" | "dest" | "more" | "tempDir">;
// Where the copies of this backup lie there. Only that folder counts, not the whole one that was chosen.
export const copiesAt = (job: Pick<Job, "id" | "name">, store: Store) => path.join(store.dest, storeSub(job, store));
const near = (at: string, dirs: (string | undefined)[]) => dirs.some((dir) => !!dir && within(dir, at));
// A folder in which the backup itself reads or writes: nothing there is ever taken for a copy.
export const isOwn = (job: Omit<Card, "id" | "name">, at: string) => near(at, [job.source, ...job.also ?? [], job.tempDir, ...placesOf(job).map((p) => p.dest)]);
// It lies in the folders of the backup itself. The settings are not saved with that.
export const crossing = (job: Card, store: Store) => (store.dest && path.isAbsolute(store.dest) && isOwn(job, copiesAt(job, store)) ? `겹치는 폴더: ${copiesAt(job, store)}` : undefined);

// Why a store must not be used. others: the other backups.
export function storeFault(job: Card, store: Store, others: Job[]): string | undefined {
  if (!store.dest) return;
  try { folder(store.dest, "영구 저장소 폴더"); } catch (e) { return (e as Error).message; }
  const at = copiesAt(job, store), other = others.find((o) => near(at, [o.source, ...o.also ?? [], ...placesOf(o).map((p) => p.dest)]));
  return crossing(job, store) ?? (other && `"${other.name}" 백업과 겹치는 폴더: ${at}`);
}
export function refuse(job: Job, store: Store, jobs: Job[]) {
  const why = storeFault(job, store, jobs.filter((j) => j.id !== job.id));
  if (why) throw new Error(why);
}

// Two stores can be the same folder. Every file there counts once: for the first of them.
export function ownSubs(job: Job, store: Store, past: string[] = []): string[] {
  const all = job.stores ?? [], had = new Set<string>();
  for (const one of all.slice(0, Math.max(0, all.findIndex((s) => s.id === store.id)))) if (one.dest) for (const sub of [...storeSubs(job, one), ...past]) had.add(key(path.join(one.dest, sub)));
  return [...storeSubs(job, store), ...past].filter((sub) => !had.has(key(path.join(store.dest, sub))));
}

// The other stores of this card whose copies lie in the same folder: one file there is a file of all of them.
export const sharing = (job: Pick<Job, "id" | "name" | "stores">, id: string): Store[] => {
  const mine = job.stores?.find((s) => s.id === id);
  return mine?.dest ? job.stores!.filter((s) => s.id !== id && s.dest && key(copiesAt(job, s)) === key(copiesAt(job, mine))) : [];
};

// All there is to say, as the stores are now. bad: that store is not used.
export function storeNotes(job: Job, { jobs, depots = [], cardClouds = [] }: { jobs: Job[]; depots?: Depot[]; cardClouds?: CardCloud[] }): Note[] {
  if (!job.stores?.length || job.method === "sync") return [];
  const others = jobs.filter((j) => j.id !== job.id), clouds = new Set(cardClouds.filter((s) => s.owner === job.id).map((s) => s.position));
  const notes: Note[] = [], good: { title: string; at: string }[] = [];
  let nth = -1;
  for (const store of job.stores) {
    do nth++; while (clouds.has(nth)); // as they are numbered on the page
    const depot = depots.find((d) => d.id === store.depot?.id), title = depot ? titled(depots, depot) : permanentName(store.name) || `영구 저장소 ${nth + 1}`;
    const fault = storeFault(job, store, others);
    if (fault) notes.push({ text: `${title}: ${fault}`, ...(crossing(job, store) && { bad: true as const }) });
    else if (store.dest) good.push({ title, at: copiesAt(job, store) });
  }
  for (const all of Map.groupBy(good, ({ at }) => key(at)).values()) if (all.length > 1) notes.push({ text: `같은 폴더를 쓰는 영구 저장소: ${all.map((s) => s.title).join(", ")} (${all[0].at})` });
  for (const { title, at } of good) {
    const outer = good.find((s) => key(s.at) !== key(at) && key(at).startsWith(key(s.at)));
    if (outer) notes.push({ text: `${title}: ${outer.title} 안에 있는 폴더 ${at}` });
    const other = others.find((o) => o.stores?.some((s) => s.dest && key(copiesAt(o, s)) === key(at)));
    if (other) notes.push({ text: `${title}: "${other.name}" 카드가 사용 중인 폴더 ${at}` });
  }
  return notes;
}
