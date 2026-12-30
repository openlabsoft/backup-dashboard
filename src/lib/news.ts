import type { Act, Copying, DepotView, JobView, NotifyView, PcsView, PcView, TrashView, UpdateView } from "./types";

// What an open page is told: everything once, and after that only what has changed. Both ends count along. Whoever missed something asks for everything again.
// Nothing in here knows where it runs: the page takes its news with this file too.
export const PARTS = 1; // how the parts look; an end that says another number, or none, gets everything each time

export type Shipment = { id: string; name: string; type: JobView["type"]; pc: string; copying: Copying };
export type News = { ships?: Shipment[]; pcs?: PcsView; jobs?: JobView[]; depots?: Record<string, DepotView[]>; acts?: Act[]; trash?: TrashView[]; notify?: NotifyView; waiting?: number; update?: UpdateView; error?: string };
// Of a list: those that are new or different, and, when others are in it or in another order, the ids of all.
export type Bit<T> = { set: T[]; ids?: string[] };
// jobs, trash and depots are by the id of their PC, empty for the one that is asked. depots: null when that PC tells of none.
export type Part = { ships?: Shipment[]; part: number; pcs?: Bit<PcView> & { bosses?: PcsView["bosses"] }; jobs?: Record<string, Bit<JobView>>; trash?: Record<string, TrashView[]>; depots?: Record<string, DepotView[] | null>; acts?: Act[]; notify?: NotifyView; waiting?: number; update?: UpdateView };
export type Whole = News & { at?: number }; // at: the number that the next part comes after; none from an older version

// The same as text. A value that is undefined is not sent, so it is as if it were not there.
export function alike(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((one, i) => alike(one, (b as unknown[])[i]));
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  for (const key in x) if (!alike(x[key], y[key])) return false;
  for (const key in y) if (y[key] !== undefined && x[key] === undefined) return false;
  return true;
}

type Named = { id: string };
// What has changed from one list to the next, or nothing. `now` gets the old ones back where they are alike, so that the next look is quick.
export function bitOf<T extends Named>(before: T[], now: T[]): Bit<T> | undefined {
  const known = new Map(before.map((one) => [one.id, one]));
  const set: T[] = [];
  now.forEach((one, i) => {
    const old = known.get(one.id);
    if (old && alike(old, one)) now[i] = old;
    else set.push(one);
  });
  const moved = before.length !== now.length || now.some((one, i) => one.id !== before[i].id);
  return set.length || moved ? { set, ...(moved && { ids: now.map((one) => one.id) }) } : undefined;
}
// The list after that. Null: one of them was never told of.
export function withBit<T extends Named>(before: T[], { set, ids }: Bit<T>): T[] | null {
  const fresh = new Map(set.map((one) => [one.id, one]));
  if (!ids) {
    const all = before.map((one) => { const now = fresh.get(one.id); fresh.delete(one.id); return now ?? one; });
    return fresh.size ? null : all;
  }
  for (const one of before) if (!fresh.has(one.id)) fresh.set(one.id, one);
  const all = ids.map((id) => fresh.get(id));
  return all.every((one) => one !== undefined) ? all as T[] : null;
}

// ---- The page ----

export type Model = { at: number; pcs: PcView[]; bosses: PcsView["bosses"]; jobs: Map<string, JobView[]>; trash: Map<string, TrashView[]>; depots: Record<string, DepotView[]> };
const byPc = <T extends { pc?: string }>(all: T[] = []) => {
  const lists = new Map<string, T[]>();
  for (const one of all) {
    const pc = one.pc ?? "", list = lists.get(pc);
    if (list) list.push(one);
    else lists.set(pc, [one]);
  }
  return lists;
};

// Takes one message. news: what is new, always as if everything had been sent, but only the parts of it that are different. Null: something is missing in between, so everything has to be asked for.
export function take(model: Model | null, message: Whole | Part): { model: Model | null; news: News } | null {
  if (!("part" in message)) {
    if (message.at === undefined || !message.pcs) return { model, news: message }; // from an older version, or only a problem
    return { model: { at: message.at, pcs: message.pcs.list, bosses: message.pcs.bosses, jobs: byPc(message.jobs), trash: byPc(message.trash), depots: message.depots ?? {} }, news: message };
  }
  if (!model || message.part !== model.at + 1) return null;
  const next: Model = { ...model, at: message.part };
  const news: News = { ships: message.ships, acts: message.acts, notify: message.notify, waiting: message.waiting, update: message.update };
  if (message.pcs) {
    const list = withBit(model.pcs, message.pcs);
    if (!list) return null;
    next.pcs = list;
    next.bosses = message.pcs.bosses ?? model.bosses;
    news.pcs = { list, bosses: next.bosses };
  }
  const flat = <T,>(lists: Map<string, T[]>) => next.pcs.flatMap(({ id }) => lists.get(id) ?? []);
  const moved = !!message.pcs?.ids; // the PCs stand in another order, or others are there
  if (message.jobs || moved) {
    next.jobs = new Map(model.jobs);
    for (const [pc, bit] of Object.entries(message.jobs ?? {})) {
      const list = withBit(model.jobs.get(pc) ?? [], bit);
      if (!list) return null;
      next.jobs.set(pc, list);
    }
    news.jobs = flat(next.jobs);
  }
  if (message.trash || moved) {
    next.trash = new Map([...model.trash, ...Object.entries(message.trash ?? {})]);
    news.trash = flat(next.trash);
  }
  if (message.depots || moved) {
    const all = { ...model.depots, ...message.depots };
    next.depots = news.depots = Object.fromEntries(next.pcs.flatMap(({ id }) => (all[id] ? [[id, all[id]]] : [])));
  }
  if (moved) {
    const here = new Set(next.pcs.map(({ id }) => id));
    for (const lists of [next.jobs, next.trash]) for (const id of lists.keys()) if (!here.has(id)) lists.delete(id);
  }
  return { model: next, news };
}
