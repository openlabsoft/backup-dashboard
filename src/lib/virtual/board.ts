import { alike, bitOf, type News, type Part, type Whole } from "../news";
import type { DepotView, JobView, PcView, TrashView } from "../types";
import { FIXED } from "../fixed";
import type { Ends } from "../virtual-id";
import { going, type Lack, lacks } from "./all";
import type { Boss, Told } from "./others";
import { depotsOf, type Going } from "./stores";
import { type Moved, pcOf, shown, w } from "./world";

// What the pages of one administrator are told of the virtual world without asking: its PCs and stores, everything once and after that only what has changed. The same as board.ts does for the real ones, but with a line of its own, so that neither can get into the other.
// Of the cards only their number is told, and those that run right now: a page asks for the ones it shows, see all.ts, and is told what becomes of them.
// The first PC has no name: it stands for the cards that are on none.
// done: another number when more is different than how far something is. total: of all cards.
export type Extra = { phone: boolean; ends: Ends; moved: Moved[]; going: Going[]; cards: { total: number; done: number; running: number; queued: number; first: JobView[]; lacks: Lack[] }; others: Told };
type Piece = { view: PcView; depots: DepotView[] | null; trash: TrashView[] };
const MOST = 100; // of what was copied or moved
const LONG = 10_000; // ms: how long the end of a copy is told

export class Board {
  at = 0;
  private pieces = new Map<string, Piece>();
  private bosses: Boss[] = [];
  private extra?: Extra;
  private readonly version: () => number | null;
  constructor(version: () => number | null) { this.version = version; }

  private views(): PcView[] {
    const version = this.version();
    return [{ id: "", name: "", online: true, system: "windows", version, count: w.jobs.on("") }, ...w.pcs.map(({ id, name, online, behind }): PcView => ({ id, name, online, system: "windows", version: version && Math.max(1, version - behind), count: w.jobs.on(id) }))];
  }
  // Looks at what is new since the last time. Null: nothing.
  look(): Part | null {
    const stirred = new Set(w.stirred), views = this.views(), olds = [...this.pieces.values()].map((p) => p.view), part: Part = { part: this.at + 1 }, next = new Map<string, Piece>();
    w.stirred.clear();
    for (const view of views) {
      const { id } = view, old = this.pieces.get(id), piece: Piece = { view, depots: old?.depots ?? null, trash: old?.trash ?? [] };
      if (!old || stirred.has(id)) {
        const pc = pcOf(id), depots = pc ? depotsOf(pc) : null;
        if (!alike(piece.depots, depots)) (part.depots ??= {})[id] = piece.depots = depots;
        const trash = w.others.trash.filter((t) => t.pc === id);
        if (!alike(piece.trash, trash)) (part.trash ??= {})[id] = piece.trash = trash;
      }
      next.set(id, piece);
    }
    const bit = bitOf(olds, views);
    views.forEach((view) => { next.get(view.id)!.view = view; });
    const { bosses } = w.others, others = !alike(this.bosses, bosses);
    if (bit || others) part.pcs = { ...(bit ?? { set: [] }), ...(others && { bosses: this.bosses = bosses }) };
    this.pieces = next;
    if (Object.keys(part).length === 1) return null;
    this.at++;
    return part;
  }
  everything(): Whole & News {
    const all = [...this.pieces.values()];
    return { at: this.at, pcs: { list: all.map((p) => p.view), bosses: this.bosses }, jobs: [], trash: all.flatMap((p) => p.trash), depots: Object.fromEntries([...this.pieces].flatMap(([id, { depots }]) => (depots ? [[id, depots]] : []))) };
  }
  // Undefined: as before.
  lookExtra(): Extra | undefined {
    const now: Extra = { phone: w.phone, ends: w.ends, moved: w.moved.slice(0, MOST), going: [...w.stores.going.values()].filter(({ copying: { ended } }) => !ended || Date.now() - Date.parse(ended.at) < LONG), cards: { total: w.jobs.size, done: w.done, ...going(FIXED.going), lacks: lacks() }, others: w.others.told };
    if (alike(this.extra, now)) return undefined;
    return this.extra = now;
  }
  get lastExtra() { return this.extra; }
}
// Of the cards that a page shows those that are different from what it was told. null: it is gone.
export function lookCards(ids: string[], told: Map<string, JobView | null>): Record<string, JobView | null> | undefined {
  const news: Record<string, JobView | null> = {};
  for (const id of ids) { const now = shown(id) ?? null; if (told.has(id) && alike(told.get(id), now)) continue; told.set(id, now); news[id] = now; }
  return Object.keys(news).length ? news : undefined;
}
