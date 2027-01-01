import { ALL, OURS } from "../virtual-id";
import type { JobView } from "../types";
import { type Model, type Small } from "./cards";
import { type Drawn, type Pc, shown, w, type World } from "./world";

// All virtual PCs that are shown, looked at together. A million cards are not gone through one by one: as only so many differ from each other, each of these is reckoned once, times how many there are of it. Apart from them stand the cards that are kept, and what many cards did since they were made.
export type Kind = { kind: number; model: Model; many: number };
export type Crowd = {
  key: string;
  pcs: Pc[]; // those that can be asked
  away: Pc[]; // those that cannot
  none: boolean; // with the cards that are on no PC
  has: Uint8Array; // by the number of a PC of the rule: whether it is among these
  kinds: Kind[];
  own: Drawn[]; // the cards that are kept
  ran: { p: number; small: Small }[]; // where something happened to many cards
  total: number;
};
export { ALL };

// off: which are not shown, by their numbers: "3-10,15". 0: the cards that are on none.
function hidden(off: string) {
  const all = new Set<number>();
  for (const part of off ? off.split(",") : []) {
    const [from, to = from] = part.split("-").map(Number);
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || to - from > 1e6) throw new Error("PC 선택 필요");
    for (let n = from; n <= to; n++) all.add(n);
  }
  return all;
}
const known = new WeakMap<object, Map<string, Crowd & { shape: string; of: Pc[] }>>();
export function crowdOf(off = ""): Crowd {
  const { jobs, pcs: all } = w, { rule } = jobs, shape = `${jobs.shape}`;
  let mine = known.get(jobs);
  if (!mine) known.set(jobs, mine = new Map());
  let its = mine.get(off);
  if (!its || its.shape !== shape || its.of !== all) {
    const without = hidden(off), shown = all.filter(({ id }) => !without.has(Number(id.slice(OURS.length + 3)))), pcs = shown.filter((p) => p.online), has = new Uint8Array(rule?.pcs ?? 0), many = new Int32Array(rule?.kinds ?? 0);
    let total = 0;
    for (const { id } of pcs) {
      total += jobs.on(id);
      const p = jobs.pcNumber(id);
      if (p < 0) continue;
      has[p] = 1;
      const first = p * rule!.cards, gone = jobs.goneOn(p), own = jobs.owned(id);
      for (let n = first; n < first + rule!.cards; n++) many[rule!.kindOf(n)]++;
      for (const n of gone ?? []) many[rule!.kindOf(n)]--;
      for (const id of own.keys()) { const n = Number(id.slice(OURS.length)) - 1; if (n < rule!.pcs * rule!.cards) many[rule!.kindOf(n)]--; }
    }
    const kinds: Kind[] = [];
    many.forEach((n, kind) => { if (n) kinds.push({ kind, model: rule!.modelOf(kind), many: n }); });
    if (mine.size > 8) mine.clear();
    mine.set(off, its = { key: off, pcs, away: shown.filter((p) => !p.online), none: !without.has(0), has, kinds, own: [], ran: [], total: total + (without.has(0) ? 0 : jobs.on("")), shape, of: all });
  }
  // These change while the others stay.
  const on = [...its.pcs.map(({ id }) => id), ...(its.none ? [""] : [])];
  its.own = on.flatMap((pc) => [...jobs.owned(pc).keys()].map((id) => jobs.get(id)!));
  its.ran = [...jobs.small].flatMap(([p, small]) => (its.has[p] ? [{ p, small }] : []));
  return its;
}
// The cards of a kind that go by the rule, in their order. from: from this number on.
export function* membersOf({ has }: Crowd, kind: number, from = 0): Generator<number> {
  const { jobs } = w, rule = jobs.rule!, all = rule.pcs * rule.cards, even = rule.kindOf(kind) === kind && rule.kinds === ROUND;
  const first = even ? kind : Math.floor(kind / (rule.kinds / ROUND));
  for (let n = first + Math.max(0, Math.ceil((from - first) / ROUND)) * ROUND; n < all; n += ROUND) {
    if (!has[Math.floor(n / rule.cards)] || (!even && rule.kindOf(n) !== kind) || jobs.plain(idOf(n)) < 0) continue;
    yield n;
  }
}
const ROUND = 1320; // as in scene.ts
export const idOf = (n: number) => OURS + (n + 1);
export const idNumber = (id: string) => Number(id.slice(OURS.length)) - 1;

// Everything one after the other that many cards did since they were made. nth: the how manyth that went well it is of its card.
export type Did = { n: number; at: number; took: number; how: number; nth: number };
export function* did({ ran }: Pick<Crowd, "ran">): Generator<Did> {
  const { cards } = w.jobs.rule ?? { cards: 0 }, one: Did = { n: 0, at: 0, took: 0, how: 0, nth: 0 };
  for (const { p, small } of ran) {
    const nth = new Uint16Array(cards);
    for (let k = 0; k < small.n; k++) {
      const how = small.how[k];
      if (how === 0xff) continue;
      const i = small.card[k];
      if (!(how & 0x7f)) nth[i]++;
      one.n = p * cards + i; one.at = small.at[k]; one.took = small.took[k]; one.how = how; one.nth = nth[i];
      yield one; // always the same thing with other numbers in it
    }
  }
}
// Long work goes on in small parts, so that the program does everything else meanwhile: real backups come first. Whoever works gives way with a yield.
const TURN = 15; // ms
export async function long<T>(world: World, work: Generator<void, T>): Promise<T> {
  for (;;) {
    const said = await inTurn(() => world.run(() => { const until = performance.now() + TURN; for (;;) { const one = work.next(); if (one.done || performance.now() > until) return one; } }));
    if (said.done) return said.value;
  }
}
// One part at a time, whoever it is for, and room for everything else after each: many can be asked for at once.
const parts: (() => void)[] = [];
let goes = false;
function next() { const part = parts.shift(); if (part) part(); goes = parts.length > 0; if (goes) setImmediate(next); }
export const inTurn = <T>(part: () => T) => new Promise<T>((done, fail) => { parts.push(() => { try { done(part()); } catch (e) { fail(e as Error); } }); if (!goes) { goes = true; setImmediate(next); } });
export const views = (ids: Iterable<string>): Record<string, JobView> => Object.fromEntries([...new Set(ids)].flatMap((id) => { const job = shown(id); return job ? [[id, job]] : []; }));
