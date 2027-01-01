import type { Lines } from "./latest-lines";
import type { Act, Copying, DepotView, JobView, NotifyView, PcsView, PcView, TrashView, UpdateView } from "./types";

// What an open page is told: everything once, and after that only what has changed. Both ends count along. Whoever missed something asks for everything again.
// Nothing in here knows where it runs: the page takes its news with this file too.
export const PARTS = 1; // how the parts look; an end that says another number, or none, gets everything each time

export type Shipment = { id: string; name: string; type: JobView["type"]; pc: string; copying: Copying };
export type News = { ships?: Shipment[]; pcs?: PcsView; jobs?: JobView[]; depots?: Record<string, DepotView[]>; acts?: Act[]; trash?: TrashView[]; notify?: NotifyView; waiting?: number; update?: UpdateView; error?: string; lines?: Lines };
// Of a list: those that are new or different, and, when others are in it or in another order, the ids of all.
export type Bit<T> = { set: T[]; ids?: string[] };
// jobs, trash and depots are by the id of their PC, empty for the one that is asked. depots: null when that PC tells of none.
export type Part = { ships?: Shipment[]; part: number; pcs?: Bit<PcView> & { bosses?: PcsView["bosses"] }; jobs?: Record<string, Bit<JobView>>; trash?: Record<string, TrashView[]>; depots?: Record<string, DepotView[] | null>; acts?: Act[]; notify?: NotifyView; waiting?: number; update?: UpdateView; lines?: Lines };
export type Rest = { rest: { jobs?: JobView[]; trash?: TrashView[] }; last: boolean };
export type Ahead = { ahead: Record<string, JobView[]> };
export type Whole = News & { cards?: JobView[]; more?: true; at?: number }; // at: the number that the next part comes after; none from an older version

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

// No message holds more than so many cards. What the page asks for is told in several then: the beginning of everything and the rest after it, or what is new of many cards ahead of the part it belongs to.
export function cut(message: Whole | Part, most: number): (Whole | Part | Rest | Ahead)[] {
  const pieces = <T,>(all: T[]) => Array.from({ length: Math.ceil(all.length / most) }, (_, i) => all.slice(i * most, (i + 1) * most));
  if ("part" in message) {
    const ahead: Ahead[] = [], jobs = Object.fromEntries(Object.entries(message.jobs ?? {}).map(([pc, bit]) => {
      for (const set of pieces(bit.set.slice(most))) ahead.push({ ahead: { [pc]: set } });
      return [pc, { ...bit, set: bit.set.slice(0, most) }];
    }));
    return ahead.length ? [...ahead, { ...message, jobs }] : [message];
  }
  const { jobs = [], trash = [] } = message, later = [...pieces(jobs.slice(most)).map((jobs) => ({ jobs })), ...pieces(trash.slice(most)).map((trash) => ({ trash }))];
  if (!later.length) return [message];
  return [{ ...message, jobs: jobs.slice(0, most), trash: trash.slice(0, most), more: true }, ...later.map((rest, i): Rest => ({ rest, last: i === later.length - 1 }))];
}

// ---- The page ----

export type Model = { ahead?: Map<string, JobView[]>; at: number; pcs: PcView[]; bosses: PcsView["bosses"]; jobs: Map<string, JobView[]>; trash: Map<string, TrashView[]>; depots: Record<string, DepotView[]> };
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
export function take(model: Model | null, message: Whole | Part | Rest | Ahead): { model: Model | null; news: News } | null {
  if ("ahead" in message) {
    if (!model) return null;
    const ahead = new Map(model.ahead);
    for (const [pc, set] of Object.entries(message.ahead)) ahead.set(pc, [...(ahead.get(pc) ?? []), ...set]);
    return { model: { ...model, ahead }, news: {} };
  }
  if ("rest" in message) {
    if (!model) return null;
    const { rest } = message, next = { ...model }, joined = <T extends { pc?: string }>(lists: Map<string, T[]>, more: T[]) => { const all = new Map(lists); for (const [pc, list] of byPc(more)) all.set(pc, [...(all.get(pc) ?? []), ...list]); return all; };
    const inOrder = <T,>(lists: Map<string, T[]>) => next.pcs.flatMap(({ id }) => lists.get(id) ?? []);
    if (rest.jobs) next.jobs = joined(model.jobs, rest.jobs);
    if (rest.trash) next.trash = joined(model.trash, rest.trash);
    return { model: next, news: { ...(rest.jobs && { jobs: inOrder(next.jobs) }), ...(rest.trash && { trash: inOrder(next.trash) }) } };
  }
  // Card details answer the page selection, without advancing the live sequence.
  if ("cards" in message && message.cards) {
    if (!model) return null;
    const jobs = new Map(model.jobs);
    for (const [pc, list] of byPc(message.cards)) {
      const details = new Map(list.map((job) => [job.id, job]));
      if (jobs.has(pc)) jobs.set(pc, jobs.get(pc)!.map((job) => details.get(job.id) ?? job));
    }
    return { model: { ...model, jobs }, news: { jobs: model.pcs.flatMap(({ id }) => jobs.get(id) ?? []) } };
  }
  if (!("part" in message)) {
    if (message.at === undefined || !message.pcs) return { model, news: message }; // from an older version, or only a problem
    return { model: { at: message.at, pcs: message.pcs.list, bosses: message.pcs.bosses, jobs: byPc(message.jobs), trash: byPc(message.trash), depots: message.depots ?? {} }, news: message };
  }
  if (!model || message.part !== model.at + 1) return null;
  const next: Model = { ...model, at: message.part, ahead: undefined };
  const news: News = { ships: message.ships, acts: message.acts, notify: message.notify, waiting: message.waiting, update: message.update, lines: message.lines };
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
      const ahead = model.ahead?.get(pc), list = withBit(model.jobs.get(pc) ?? [], ahead ? { ...bit, set: [...ahead, ...bit.set] } : bit);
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
