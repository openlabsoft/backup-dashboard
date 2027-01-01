import { type Lines, linesOf } from "./latest-lines";
import { alike, bitOf, type News, type Shipment, type Part, type Whole } from "./news";
import { bossesView, farView, hereView, stateOf, stirred, type Known } from "./pcs";
import { type Boss } from "./pc-link";
import type { Act, DepotView, JobView, NotifyView, PcsView, PcView, TrashView, UpdateView } from "./types";

// What all open pages show, kept from one look to the next, so that only the PCs that said something are looked at. Out of that comes what has changed: see news.ts.
// It is the same as `together` and `pcsView` in pcs.ts give, only step by step.
type Piece = { view: PcView; jobs: JobView[]; trash: TrashView[]; depots: DepotView[] | null; ids: string[] }; // ids: of all it told, also of those that count for another PC
type Own = { jobs: JobView[]; trash: TrashView[]; depots: DepotView[] };
type Now = { ships?: Shipment[]; own: Own; pcs?: Known; bosses?: Boss[]; acts: Act[]; notify: NotifyView; waiting: number; update: UpdateView };

let ships: Shipment[] | undefined;
let lines: Lines = { done: [], drills: [] };
let at = 0;
let order: string[] = [];
let pieces = new Map<string, Piece>();
const told = new Map<string, number>(); // how many PCs tell of an id: only one counts
let doubles = 0;
let bosses: PcsView["bosses"] = [], acts: Act[] = [], notify: NotifyView | undefined, waiting = 0, update: UpdateView | undefined;

function count(ids: string[], by: 1 | -1) {
  for (const id of ids) {
    const before = told.get(id) ?? 0, now = before + by;
    if (now) told.set(id, now);
    else told.delete(id);
    if (by === 1 && before === 1) doubles++;
    if (by === -1 && now === 1) doubles--;
  }
}
const listed = <T extends { id: string }>(list: T[] | undefined) => (Array.isArray(list) ? list : []).filter((one) => typeof one?.id === "string");

// Looks at what is new. The part that tells of it, or null when all is as it was. `must`: a part in any case.
export function look({ own, pcs, bosses: all, ...rest }: Now, must = false): { part: Part | null; cards: number } {
  const known = pcs?.list ?? [];
  const stir = new Set(stirred);
  stirred.clear();
  const part: Part = { part: at + 1 };
  let cards = 0, changed = must;
  const nextOrder = ["", ...known.map((p) => p.id)];
  const entries = new Map(known.map((p) => [p.id, p]));
  const views: PcView[] = [], olds: PcView[] = [];

  // First which ids there are, as that says whether any of them is there twice.
  const raw = new Map<string, { jobs: JobView[]; trash: TrashView[]; depots: DepotView[] | null; ids: string[] }>();
  const see = (id: string, from: { jobs?: JobView[]; trash?: TrashView[]; depots?: DepotView[] } | undefined) => {
    const jobs = listed(from?.jobs), trash = listed(from?.trash);
    const ids = [...jobs, ...trash].map((one) => one.id), before = pieces.get(id)?.ids ?? [];
    if (ids.length !== before.length || ids.some((one, i) => one !== before[i])) { count(before, -1); count(ids, 1); }
    raw.set(id, { jobs, trash, depots: Array.isArray(from?.depots) ? from.depots : null, ids });
  };
  const here = new Set(nextOrder);
  const wereDoubles = doubles > 0;
  for (const [id, { ids }] of pieces) if (!here.has(id)) count(ids, -1);
  see("", own);
  for (const { id } of known) if (stir.has(id) || !pieces.has(id)) see(id, stateOf(id));
  // With an id that is there twice it matters who comes first, so then all are gone through.
  const twice = wereDoubles || doubles > 0;
  if (twice) for (const { id } of known) if (!raw.has(id)) see(id, stateOf(id));

  const next = new Map<string, Piece>(), taken = new Set<string>();
  const fresh = <T extends { id: string }>(list: T[], pc: string) => (pc || twice ? list.flatMap((one) => {
    if (twice && pc && taken.has(one.id)) return [];
    if (twice) taken.add(one.id);
    return [pc ? { ...one, pc } : one];
  }) : [...list]);
  for (const id of nextOrder) {
    const old = pieces.get(id), now = raw.get(id), entry = entries.get(id);
    const view = !id ? hereView(own.jobs) : now || stir.has(id) || !old || old.view.name !== entry!.name || old.view.system !== entry!.system || (!old.view.online && old.view.disconnectedAt !== entry!.disconnectedAt) ? farView(entry!) : old.view;
    const piece: Piece = { view, jobs: old?.jobs ?? [], trash: old?.trash ?? [], depots: old?.depots ?? null, ids: now?.ids ?? old?.ids ?? [] };
    if (now) {
      const jobs = fresh(now.jobs, id), bit = bitOf(piece.jobs, jobs);
      if (bit) { (part.jobs ??= {})[id] = bit; cards += bit.set.length; }
      piece.jobs = jobs;
      const trash = fresh(now.trash, id);
      if (!alike(piece.trash, trash)) (part.trash ??= {})[id] = piece.trash = trash;
      const depots = id && now.depots ? now.depots.map((one) => ({ ...one, pc: id })) : now.depots;
      if (!alike(piece.depots, depots)) (part.depots ??= {})[id] = piece.depots = depots;
    }
    next.set(id, piece);
    views.push(view);
  }
  for (const id of order) olds.push(pieces.get(id)!.view);
  const pcsBit = bitOf(olds, views), nowBosses = bossesView(all);
  views.forEach((view) => { next.get(view.id)!.view = view; });
  const sameBosses = alike(bosses, nowBosses);
  if (pcsBit || !sameBosses) part.pcs = { set: [], ...pcsBit, ...(!sameBosses && { bosses: nowBosses }) };
  if (!alike(acts, rest.acts)) part.acts = rest.acts;
  if (!alike(notify, rest.notify)) part.notify = rest.notify;
  if (!alike(ships, rest.ships)) part.ships = rest.ships;
  if (!alike(update, rest.update)) part.update = rest.update;
  if (waiting !== rest.waiting) changed = true;
  pieces = next;
  order = nextOrder;
  if (part.jobs || part.pcs) {
    const nowLines = linesOf([...pieces.values()].flatMap((p) => p.jobs));
    if (!alike(lines, nowLines)) part.lines = lines = nowLines;
  }
  bosses = nowBosses;
  ({ acts, notify, waiting, update, ships } = rest);
  if (Object.keys(part).length > 1) changed = true;
  if (!changed) return { part: null, cards: 0 };
  at++;
  return { part: { ...part, waiting }, cards };
}

// Everything, as it was at the last look.
export function everything(): Whole & News {
  const all = [...pieces.values()];
  return {
    at,
    pcs: { list: all.map((p) => p.view), bosses },
    acts,
    ships,
    lines,
    jobs: all.flatMap((p) => p.jobs),
    trash: all.flatMap((p) => p.trash),
    depots: Object.fromEntries([...pieces].flatMap(([id, { depots }]) => (depots ? [[id, depots]] : []))),
    notify,
    waiting,
    update,
  };
}
export const number = () => at;

// Something went wrong on the way: starts over, and every page gets everything the next time.
export function reset() {
  at++;
  order = [];
  pieces = new Map();
  told.clear();
  doubles = 0;
}
