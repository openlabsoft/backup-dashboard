import { lanesOf, type LaneView, storeOfLane } from "../card-lanes";
import { type Egg, type Side, shelfOf } from "../file-eggs";
import { wordOf } from "../file-kind";
import { storeKey } from "../file-stores";
import { TYPE_NAME } from "../names";
import { FIRST_PLACE } from "../places";
import type { Shelf as File } from "../shelves";
import { fileOf } from "../steps";
import type { LogEntry } from "../types";
import { endOf, type Model, type Small } from "./cards";
import { idNumber, idOf as cardId, membersOf, crowdOf, type Crowd } from "./crowd";
import { copyFile, madeOf, mainFile, spotsOn } from "./disks";
import type { Log } from "./log";
import { nameAt } from "./scene";
import { copiesOf, COPIES, depotIds, idOf } from "./stores";
import { copiedOf, diskOf, isLost, logOf, pcOf, w, type World } from "./world";

// The backup files of all virtual cards that go by the rule, for the page of the files. There can be ten million of them: none is made before it is to be seen. What many cards have the same is reckoned once. The cards that are kept are not among these: they are put together as the real ones are, see file-pages.ts.
// The files of a card stand in one order: those it saved since it was made, then those by the rule, both the newest first, and at last the copies of which the original is gone. As a card copies only its newest files at the start, these are few.
const FEW = 4; // so many of the newest files by the rule can have copies, see copiesFor()
export const STEP = 1e8; // more than there are cards on a PC: where a card stands is the number of its PC times this, and its own there
const plain = (text: string) => text.normalize("NFC").toLowerCase();

// What is looked for. words: all of them have to be there; dates: what can be read of a time; place: where one of its files lies; from, to: when it was made.
export type Seek = { words?: { all: string[]; dates: (at: number) => string }; place?: string; from?: number; to?: number };
type Copy = { store: string; nth: number; size: number }; // nth: of which file by the rule
type Kin = { log: Log; keep: number; many: number; disk: string; cloud?: object; copies: Copy[]; type: string; first: LogEntry | undefined };
type Sum = { n: number; bytes: number };
// What fits of the files by the rule of all cards that are alike. runs: from where to where, one pair after the other; main, copies: at which places they lie.
type Part = { kind: number; left: number; gone: number; runs: number[]; n: number; main: Sum; copies: Map<string, Sum>; files: number; mode: Mode };
type State = { n: number; kind: number; left: number; gone: number; fresh: number[] }; // left: how many by the rule; gone: a bit for each copy that is; fresh: those since, as numbers in the journal
type Mode = 0 | 1 | 2 | -1; // where one of its files has to lie: anywhere, where it was saved, in a copy store, nowhere
type Marks = { of: Uint32Array; main: number; copies: Map<string, number> };
export type On = { at: number; n: Uint16Array; cards: number; fresh: number[] }; // of one PC: how many files of each card fit; fresh: which of those that came since
export type Match = { seek: Seek; on: On[]; parts: Map<Part, number>; eggs: number; cards: number; partOf: (state: State, on: On) => Part | undefined; freshFits: (k: number, state: State, on: On) => boolean };
export type Which = "main" | string; // where a card was saved, or the id of a copy store

const kins = new WeakMap<Model, Kin>();
function kinOf(kind: number): Kin {
  const model = w.jobs.rule!.modelOf(kind);
  let kin = kins.get(model);
  if (!kin) {
    const { log, job, copied, lite } = model, few = log.keptFiles(Math.min(FEW, lite.count)).map(({ at }) => at);
    kins.set(model, kin = { log, keep: job.keep, many: lite.count, disk: diskOf(job), cloud: job.drive && (job.drive.s3 ? { s3: { kind: job.drive.s3.kind } } : {}), type: job.type, first: log.keptFiles(1)[0], copies: Object.entries(copied).flatMap(([store, files]) => files.map((e) => ({ store, nth: few.indexOf(e.at), size: e.size ?? 0 }))) });
  }
  return kin;
}
const alive = ({ copies }: Kin, gone: number) => copies.filter((_, bit) => !(gone & (1 << bit)));
const inRuns = (runs: number[], end = Infinity) => { let n = 0; for (let i = 0; i < runs.length && runs[i] < end; i += 2) n += Math.min(runs[i + 1], end) - runs[i]; return n; };
const holds = (runs: number[], j: number) => { for (let i = 0; i < runs.length && runs[i] <= j; i += 2) if (j < runs[i + 1]) return true; return false; };
const nthIn = (runs: number[], nth: number) => { for (let i = 0; i < runs.length; i += 2) { const many = runs[i + 1] - runs[i]; if (nth < many) return runs[i] + nth; nth -= many; } return -1; };

// Where the kept cards stand among the others.
export function placesOfKept(): Map<string, number> {
  const all = new Map<string, number>(), cards = w.jobs.rule?.cards ?? 0;
  w.pcs.forEach(({ id: pc }, order) => { let more = cards; const p = w.jobs.pcNumber(pc); for (const id of w.jobs.owned(pc).keys()) { const i = p < 0 ? -1 : idNumber(id) - p * cards; all.set(id, order * STEP + (i >= 0 && i < cards ? i : more++)); } });
  return all;
}
export class Far {
  readonly pcs: { id: string; p: number; order: number }[] = [];
  readonly key: string; // the same for as long as nothing is different
  private readonly crowd: Crowd;
  private readonly world: World;
  // ids: the PCs that are shown.
  constructor(world: World, ids: Set<string>) {
    this.world = world;
    const off = w.pcs.flatMap(({ id }) => (ids.has(id) ? [] : id.slice(id.lastIndexOf("-") + 1))).join();
    this.crowd = crowdOf(off);
    const on = new Set(this.crowd.pcs.map(({ id }) => id));
    w.pcs.forEach(({ id }, order) => { const p = w.jobs.pcNumber(id); if (p >= 0 && on.has(id)) this.pcs.push({ id, p, order }); });
    this.key = JSON.stringify([world.done, w.jobs.shape, off, on.size]);
  }

  private smallOn(at: number): Small | undefined { return w.jobs.small.get(this.pcs[at].p); }
  private stateOf(n: number, small: Small | undefined, i: number): State {
    const kind = w.jobs.rule!.kindOf(n), kin = kinOf(kind);
    if (!small?.has(i)) return { n, kind, left: kin.many, gone: 0, fresh: [] };
    const fresh: number[] = [];
    for (const k of small.of(i)) { const { ok, gone } = endOf(small.how[k]); if (ok && !gone && fresh.length < kin.keep) fresh.push(k); }
    const stay = small.stay?.[i] ?? -1, left = Math.min(kin.keep - fresh.length, stay < 0 ? kin.many : Math.min(kin.many, stay));
    return { n, kind, left, gone: small.copies?.[i] ?? 0, fresh };
  }
  private at(n: number) { const { cards } = w.jobs.rule!, p = Math.floor(n / cards); return { at: this.atOf(p), i: n - p * cards }; }
  private stateAt(n: number) { const { at, i } = this.at(n); return at < 0 ? undefined : { at, i, state: this.stateOf(n, this.smallOn(at), i) }; }
  private modeOf(place: string | undefined, pc: string, { disk, cloud }: Kin): Mode { return !place ? 0 : place === (cloud ? disk : `${pc} ${disk}`) ? 1 : place === `${pc} ${COPIES}` ? 2 : -1; }

  // ---- What fits

  *match(seek: Seek): Generator<void, Match> {
    const { rule } = w.jobs, { place, from = -Infinity, to = Infinity } = seek, words = seek.words?.all.slice(0, 30) ?? [], all = 2 ** words.length - 1;
    const bitsOf = (text: string) => words.reduce((bits, word, i) => (text.includes(word) ? bits | (1 << i) : bits), 0);
    const marks = new Map<number, Marks>(), minutes = new Map<number, number>(), names = new Map<string, number>(), known = new Map<string, Part | undefined>();
    const dated = (at: number) => { const minute = Math.floor(at / 60_000); let bits = minutes.get(minute); if (bits === undefined) minutes.set(minute, bits = bitsOf(seek.words!.dates(at))); return bits; };
    const digits = words.map((word) => /\d/.test(word));
    function* mark(n: number, kind: number): Generator<void, void> {
      const kin = kinOf(kind), model = rule!.modelOf(kind), of = new Uint32Array(kin.many), its: Marks = { of, main: 0, copies: new Map() };
      marks.set(kind, its);
      if (!kin.first) return;
      const job = rule!.dress(n, model), spots = shelfOf(job, NO_SPOTS, [mainFile(job, kin.first, true), ...copiesOf(job).map(({ store, place }) => copyFile(job, store, place, kin.first!))].map((file): File => ({ ...file, key: "one", entry: kin.first })), []).eggs[0].spots;
      const [main, ...copies] = spots.map((s) => bitsOf(plain(`${s.name} ${wordOf(s.form)}`)));
      its.main = main;
      copiesOf(job).forEach(({ store }, i) => its.copies.set(store.id, copies[i]));
      const file = fileOf(kin.first.message)!, own = `virtual-${kin.type}`, end = file.endsWith(".zip") ? ".zip" : "", same = bitsOf(`${plain(`${TYPE_NAME[model.job.type]} ${kin.type}`)}`) | words.reduce((bits, word, i) => (!digits[i] && file.toLowerCase().includes(word) ? bits | (1 << i) : bits), 0);
      const numbers = words.flatMap((word, i) => (digits[i] ? [[word, 1 << i] as const] : []));
      let j = 0;
      for (const at of kin.log.fileTimes()) {
        if (j === kin.many) break;
        let bits = same | dated(at);
        if (numbers.length) { const name = nameAt(own, new Date(at)) + end; for (const [word, bit] of numbers) if (name.includes(word)) bits |= bit; }
        of[j++] = bits;
        if (!(j % 500)) yield;
      }
    }
    const named = (n: number) => { const name = rule!.nameOf(n); let bits = names.get(name); if (bits === undefined) names.set(name, bits = bitsOf(plain(name))); return bits; };
    const pcBits = this.pcs.map(({ id }) => (words.length ? bitsOf(plain(pcOf(id)!.name)) : 0));
    const needOf = (n: number, at: number) => (words.length ? all & ~pcBits[at] & ~named(n) : 0);

    const partOf = ({ n, kind, left, gone }: State, on: On): Part | undefined => {
      const kin = kinOf(kind), mode = this.modeOf(place, this.pcs[on.at].id, kin);
      if (mode < 0) return undefined;
      const need = needOf(n, on.at), key = `${kind} ${left} ${gone} ${mode} ${need}`;
      if (known.has(key)) return known.get(key);
      const copies = alive(kin, gone), its = marks.get(kind), lo = to === Infinity ? 0 : kin.log.keptFrom(kin.many, to), hi = from === -Infinity ? kin.many : kin.log.keptFrom(kin.many, from), runs: number[] = [];
      const few = Array.from({ length: Math.min(FEW, kin.many) }, (_, j) => copies.filter((c) => c.nth === j));
      const add = (a: number, b: number) => { if (a >= b) return; if (runs.at(-1) === a) runs[runs.length - 1] = b; else runs.push(a, b); };
      const one = (j: number) => {
        const its2 = few[j] ?? [];
        if ((j >= left && !its2.length) || (mode === 1 && j >= left) || (mode === 2 && !its2.length)) return;
        if (need) { let bits = its!.of[j] | (j < left ? its!.main : 0); for (const c of its2) bits |= its!.copies.get(c.store) ?? 0; if ((bits & need) !== need) return; }
        add(j, j + 1);
      };
      for (let j = lo; j < Math.min(hi, FEW); j++) one(j);
      if (mode !== 2) { const begin = Math.max(lo, FEW), end = Math.min(hi, left); if (!need) add(begin, end); else for (let j = begin; j < end; j++) if (((its!.of[j] | its!.main) & need) === need) add(j, j + 1); }
      const part: Part = { kind, left, gone, runs, n: inRuns(runs), main: { n: inRuns(runs, left), bytes: 0 }, copies: new Map(), files: 0, mode };
      for (let i = 0; i < runs.length; i += 2) part.main.bytes += kin.log.fileSizes(Math.min(runs[i], left), Math.min(runs[i + 1], left));
      for (const c of copies) if (holds(runs, c.nth)) { const sum = part.copies.get(c.store) ?? { n: 0, bytes: 0 }; sum.n++; sum.bytes += c.size; part.copies.set(c.store, sum); }
      part.files = part.main.n + [...part.copies.values()].reduce((n, sum) => n + sum.n, 0);
      known.set(key, part);
      return part;
    };
    const freshFits = (k: number, { n, kind }: State, on: On) => {
      const small = this.smallOn(on.at)!, at = small.at[k];
      if (at < from || at >= to) return false;
      const kin = kinOf(kind), mode = this.modeOf(place, this.pcs[on.at].id, kin);
      if (mode === -1 || mode === 2) return false;
      const need = needOf(n, on.at);
      if (!need) return true;
      const text = plain(`${fileOf(w.goodOf!(n, new Date(at)))} ${TYPE_NAME[rule!.modelOf(kind).job.type]} ${kin.type}`);
      return ((bitsOf(text) | dated(at) | (marks.get(kind)?.main ?? 0)) & need) === need;
    };

    const found: Match = { seek, on: [], parts: new Map(), eggs: 0, cards: 0, partOf, freshFits };
    for (let at = 0; at < this.pcs.length; at++) {
      const { id, p } = this.pcs[at], { cards } = rule!, gone = w.jobs.goneOn(p), own = w.jobs.owned(id), small = this.smallOn(at), on: On = { at, n: new Uint16Array(cards), cards: 0, fresh: [] }, any = !!gone?.size || !!own.size;
      found.on.push(on);
      for (let i = 0, n = p * cards; i < cards; i++, n++) {
        if (any && (gone?.has(n) || own.has(cardId(n)))) continue;
        const state = this.stateOf(n, small, i);
        if (words.length && !marks.has(state.kind)) yield* mark(n, state.kind);
        const part = partOf(state, on);
        let many = part?.n ?? 0;
        if (part?.n) found.parts.set(part, (found.parts.get(part) ?? 0) + 1);
        for (const k of state.fresh) if (freshFits(k, state, on)) { on.fresh.push(k); many++; }
        if (!many) continue;
        on.n[i] = many;
        on.cards++;
        found.eggs += many;
        if (!(i % 200)) yield;
      }
      on.fresh.sort((a, b) => a - b);
      found.cards += on.cards;
      yield;
    }
    return found;
  }
  // The how manyth of each card on a PC of which something fits, there or in one of its stores, and how much.
  *cardsOn(m: Match, on: On, which?: Which): Generator<{ i: number; n: number }> {
    const { cards } = w.jobs.rule!, first = this.pcs[on.at].p * cards;
    for (let i = 0; i < cards; i++) if (on.n[i]) { const n = which === undefined ? on.n[i] : this.sumOf(m, first + i, which).n; if (n) yield { i, n }; }
  }
  // How big those of a card were that it saved since it was made.
  private freshSizes({ n, fresh }: State, small: Small, i: number) {
    const sizes = new Map<number, number>();
    if (!fresh.length) return sizes;
    const goods = [...small.of(i)].filter((k) => endOf(small.how[k]).ok);
    let nth = goods.length;
    for (const k of goods) sizes.set(k, w.sizeAfter!(n, nth--));
    return sizes;
  }
  // What fits of one card.
  sumOf(m: Match, n: number, which?: Which): Sum {
    const its = this.stateAt(n), on = its && m.on[its.at];
    if (!its || !on || w.jobs.plain(cardId(n)) < 0) return { n: 0, bytes: 0 };
    const part = m.partOf(its.state, on), sum = { n: 0, bytes: 0 }, add = (one?: Sum) => { sum.n += one?.n ?? 0; sum.bytes += one?.bytes ?? 0; };
    if (which === undefined || which === "main") {
      add(part?.main);
      if (its.state.fresh.length) { const small = this.smallOn(its.at)!, sizes = this.freshSizes(its.state, small, its.i); for (const k of its.state.fresh) if (m.freshFits(k, its.state, on)) add({ n: 1, bytes: sizes.get(k) ?? 0 }); }
    }
    if (which === undefined) { for (const one of part?.copies.values() ?? []) sum.bytes += one.bytes; sum.n = (part?.n ?? 0) + sum.n - (part?.main.n ?? 0); } else if (which !== "main") add(part?.copies.get(which));
    return sum;
  }

  // The same for each of its stores by itself. What is looked for at the place of one is not at the others.
  lanes(m: Match, n: number): LaneView[] {
    const its = this.stateAt(n), on = its && m.on[its.at], job = w.jobs.get(cardId(n));
    if (!its || !on || !job) return [];
    const mode = m.partOf(its.state, on)?.mode, { place } = m.seek;
    return lanesOf(job).flatMap((lane): LaneView[] => {
      const store = storeOfLane(lane.key), which = store === undefined ? "main" : this.whichAt(store, n), sum = !which || (which === "main" ? mode === 2 : mode === 1) ? NONE : this.sumOf(m, n, which);
      return sum.n || !place ? [{ ...lane, ...sum }] : [];
    });
  }
  private runsOf({ kind, left, gone, runs, mode }: Part, side?: Side): number[] {
    if (!side) return runs;
    const found: number[] = [];
    if (side === "main") { if (mode !== 2) for (let i = 0; i < runs.length && runs[i] < left; i += 2) found.push(runs[i], Math.min(runs[i + 1], left)); return found; }
    if (mode !== 1) for (const j of [...new Set(alive(kinOf(kind), gone).map(({ nth }) => nth))].sort((a, b) => a - b)) if (holds(runs, j)) found.push(j, j + 1);
    return found;
  }
  // How many there are on one side. split: every place counts by itself.
  many(m: Match, side: Side, split: boolean) {
    let n = side === "main" ? m.on.reduce((n, { fresh }) => n + fresh.length, 0) : 0;
    for (const [part, times] of m.parts) n += times * (split && side === "copies" && part.mode !== 1 ? [...part.copies.values()].reduce((n, one) => n + one.n, 0) : inRuns(this.runsOf(part, side)));
    return n;
  }

  // ---- All of it together

  // How many there are on each PC, as head() tells it of all. known: what was told before, for as long as nothing on that PC is different.
  *filesOn(known: Map<string, { mark: string; files: number }>): Generator<void, Map<string, number>> {
    const all = new Map<string, number>(), { rule, shape } = w.jobs;
    for (let at = 0; at < this.pcs.length; at++) {
      const { id, p } = this.pcs[at], mark = `${w.revs.get(id) ?? 0} ${shape}`, had = known.get(id);
      let files = had?.mark === mark ? had.files : 0;
      if (had?.mark !== mark) {
        const { cards } = rule!, gone = w.jobs.goneOn(p), own = w.jobs.owned(id), small = this.smallOn(at);
        for (let i = 0, n = p * cards; i < cards; i++, n++) {
          if (gone?.has(n) || (own.size && own.has(cardId(n)))) continue;
          const state = this.stateOf(n, small, i);
          files += state.left + state.fresh.length + alive(kinOf(state.kind), state.gone).length;
        }
        known.set(id, { mark, files });
        yield;
      }
      all.set(id, files);
    }
    return all;
  }

  *head(m: Match) {
    const places = new Map<string, { id: string; pc?: string; cloud?: { s3?: { kind: string } }; name?: string; about?: string }>();
    let files = 0, bytes = 0, last = 0;
    for (const [part, many] of m.parts) {
      files += many * part.files;
      bytes += many * (part.main.bytes + [...part.copies.values()].reduce((n, one) => n + one.bytes, 0));
      if (part.n) last = Math.max(last, kinOf(part.kind).log.fileTime(part.runs[0]));
    }
    yield;
    for (const on of m.on) {
      const { id, p } = this.pcs[on.at], { cards } = w.jobs.rule!, small = this.smallOn(on.at);
      if (on.fresh.length) for (const { i } of this.cardsOn(m, on)) { const state = this.stateOf(p * cards + i, small, i); if (!state.fresh.length) continue; const sizes = this.freshSizes(state, small!, i); for (const k of state.fresh) { files++; bytes += sizes.get(k) ?? 0; last = Math.max(last, small!.at[k]); } }
      for (const { i } of this.cardsOn(m, on)) {
        const state = this.stateOf(p * cards + i, small, i), kin = kinOf(state.kind), main = kin.cloud ? kin.disk : `${id} ${kin.disk}`;
        if ((state.left || state.fresh.length) && !places.has(main)) places.set(main, kin.cloud ? { id: main, cloud: kin.cloud, about: "가상" } : { id: main, name: kin.disk, pc: id });
        if (!places.has(`${id} ${COPIES}`) && alive(kin, state.gone).length) places.set(`${id} ${COPIES}`, { id: `${id} ${COPIES}`, name: COPIES, pc: id });
      }
      yield;
    }
    return { eggs: m.eggs, cards: m.cards, files, bytes, last: last ? new Date(last).toISOString() : "", places: [...places.values()] };
  }
  checked() { return new Map(this.crowd.pcs.map((pc) => [pc.id, depotIds(pc)])); }

  // What lies in each store. all: also where they were saved.
  *stores(m: Match, all: boolean): Generator<void, { id: string; cards: number; files: number; bytes: number }[]> {
    const found: { id: string; cards: number; files: number; bytes: number }[] = [];
    for (const on of m.on) {
      const { id: pc, p } = this.pcs[on.at], { cards } = w.jobs.rule!, small = this.smallOn(on.at), by = new Map<string, { cards: number; files: number; bytes: number }>();
      const add = (which: string, { n, bytes }: Sum) => { if (!n) return; let its = by.get(which); if (!its) by.set(which, its = { cards: 0, files: 0, bytes: 0 }); its.cards++; its.files += n; its.bytes += bytes; };
      for (let i = 0; i < cards; i++) {
        if (!on.n[i]) continue;
        const n = p * cards + i, state = this.stateOf(n, small, i), kin = kinOf(state.kind), part = m.partOf(state, on), mode = this.modeOf(m.seek.place, pc, kin);
        if (mode !== 1) for (const [store, sum] of part?.copies ?? []) add(store, sum);
        if (all && mode !== 2) add(kin.disk, state.fresh.length ? this.sumOf(m, n, "main") : part?.main ?? NONE);
      }
      for (const [which, sum] of by) found.push({ id: storeKey(pc, idOf(pc, which)), ...sum });
      yield;
    }
    return found;
  }
  // Which PC and which of its places a store is.
  storeAt(key: string): { on: number; which: (kind: number) => Which | undefined } | undefined {
    let pc = "", id = "";
    try { [pc, id] = JSON.parse(key) as [string, string]; } catch { return undefined; }
    const on = this.pcs.findIndex((one) => one.id === pc), copy = ["copy", "archive"].find((which) => idOf(pc, which) === id);
    return on < 0 ? undefined : { on, which: (kind) => copy ?? (idOf(pc, kinOf(kind).disk) === id ? "main" : undefined) };
  }
  whichAt(key: string, n: number) { return this.storeAt(key)?.which(w.jobs.rule!.kindOf(n)); }
  *cardsIn(m: Match, key: string, all: boolean): Generator<{ i: number; n: number }> {
    const store = this.storeAt(key), on = store && m.on[store.on];
    if (!on) return;
    const { id, p } = this.pcs[on.at], { cards, kindOf } = w.jobs.rule!;
    for (let i = 0; i < cards; i++) {
      if (!on.n[i]) continue;
      const kind = kindOf(p * cards + i), which = store!.which(kind);
      if (this.chosen(m, id, kind, which, all)) { const { n } = this.sumOf(m, p * cards + i, which); if (n) yield { i, n }; }
    }
  }
  // Whether what lies there is wanted, as chosen() in file-pages.ts has it.
  private chosen(m: Match, pc: string, kind: number, which: Which | undefined, all: boolean): which is Which {
    if (which === undefined) return false;
    const mode = this.modeOf(m.seek.place, pc, kinOf(kind));
    return which === "main" ? all && mode !== 2 : mode !== 1;
  }
  numberAt(at: number, i: number) { return this.pcs[at].p * w.jobs.rule!.cards + i; }
  // The number of a card that is one of these, or -1.
  numberOf(id: string) { const n = w.jobs.plain(id); return n < 0 || this.at(n).at < 0 ? -1 : n; }

  // ---- The files themselves

  // Which files of a card fit, by where they stand among all of it.
  positions(m: Match, n: number, from = 0, count = Infinity, which?: Which): number[] {
    const its = this.stateAt(n), on = its && m.on[its.at], found: number[] = [];
    if (!its || !on) return found;
    const { state } = its, { left, fresh } = state, part = m.partOf(state, on), kin = kinOf(state.kind), copies = alive(kin, state.gone), add = (at: number) => { if (from > 0) from--; else if (found.length < count) found.push(at); };
    if (which === undefined || which === "main") fresh.forEach((k, at) => { if (m.freshFits(k, state, on)) add(at); });
    const alone = [...new Set(copies.map(({ nth }) => nth))].filter((j) => j >= left).sort((a, b) => a - b);
    for (let i = 0; part && i < part.runs.length && found.length < count; i += 2) {
      let [j] = part.runs.slice(i, i + 1);
      const end = part.runs[i + 1];
      // Many are gone past at once.
      if (which === undefined || which === "main") { const past = Math.min(from, Math.max(0, Math.min(end, left) - j)); j += past; from -= past; }
      for (; j < end && found.length < count; j++) {
        if (which === "main" ? j >= left : which !== undefined && !copies.some((c) => c.nth === j && c.store === which)) continue;
        add(fresh.length + (j < left ? j : left + alone.indexOf(j)));
      }
    }
    return found;
  }
  eggs(n: number, positions: number[]): Egg[] {
    const id = cardId(n), job = w.jobs.get(id), pc = pcOf(job?.pc);
    if (!job || !pc) return [];
    const log = logOf(id)!, count = job.count ?? 0, all = copiesOf(job).flatMap(({ store, place, files }) => files.map((e) => ({ store, place, e }))), since = log.keptSince(count), spots = this.spotsOf(pc.id), found: Egg[] = [];
    const alone = [...new Set(all.flatMap(({ e }) => (Date.parse(e.at) < since ? e.at : [])))].sort().reverse(), dirs = new Map(copiesOf(job).map(({ store, place }) => [place, { dir: `${store.dest}\\${(store.depot?.sub ?? job.depot?.sub ?? job.name).replaceAll("/", "\\")}`, store: store.title }]));
    for (let k = 0; k < positions.length;) {
      const from = positions[k];
      let to = from;
      while (k < positions.length && positions[k] === to) { k++; to++; }
      const main = log.keptPart(count, from, Math.min(to, count)), times = new Set([...main.map(({ at }) => at), ...alone.slice(Math.max(0, from - count), Math.max(0, to - count))]);
      const files = [
        ...all.flatMap(({ store, place, e }): File[] => (times.has(e.at) ? [{ ...copyFile(job, store, place, e), ...dirs.get(place), ...madeOf(job, e, false) }] : [])),
        ...main.map((e, i): File => ({ ...mainFile(job, e, !from && !i), dir: job.drive ? job.drive.folder : job.dest, ...madeOf(job, e, true) })),
      ];
      shelfOf(job, spots, files, []).eggs.forEach((egg, i) => { egg.nth = from + i + 1; if (from) egg.fresh = false; found.push(egg); });
    }
    return found;
  }
  private readonly spots = new Map<string, ReturnType<typeof spotMap>>();
  private spotsOf(pc: string) { let its = this.spots.get(pc); if (!its) this.spots.set(pc, its = spotMap(pc)); return its; }

  // ---- All files one after the other, the newest first

  // others: the files of all other cards in that order, and where each stands. split: every place counts by itself; side: only what lies there. Gives what stands from the how manyth on: one of the others, or the how manyth file of a card.
  *list(m: Match, others: Lined[], split: boolean, first: number, count: number, side?: Side): Generator<void, { others: number; n: number; at: number; skip: number; take: number }[]> {
    type Way = { part: Part; next: number; time: number }; // next: the how manyth that fits
    const cuts = new Map([...m.parts.keys()].flatMap((part): [Part, Part][] => { const runs = this.runsOf(part, side); return runs.length ? [[part, side ? { ...part, runs, n: inRuns(runs) } : part]] : []; }));
    const parts = [...cuts.values()], news0 = m.on.map(({ fresh }) => (side === "copies" ? [] : fresh)), kinds = new Set(parts.map(({ kind }) => kind)), since = new Map<number, number>();
    const extra = (part: Part, c: number) => side === "main" ? 0 : alive(kinOf(part.kind), part.gone).reduce((n, { nth }) => n + Number(nth < c && holds(part.runs, nth)), 0);
    const weight = (part: Part, c: number) => (split ? (side === "copies" ? 0 : inRuns(part.runs, Math.min(c, part.left))) + extra(part, c) : inRuns(part.runs, c));
    const smalls = m.on.map((on) => this.smallOn(on.at)), before: number[] = [0];
    for (const { weight } of others) before.push(before.at(-1)! + (split ? weight : 1));
    const search = (many: number, isNew: (i: number) => boolean) => { let low = 0, high = many; while (low < high) { const mid = (low + high) >> 1; if (isNew(mid)) low = mid + 1; else high = mid; } return low; };
    const freshSince = (at: number, i: number) => news0[i].length - search(news0[i].length, (k) => smalls[i]!.at[news0[i][k]] < at);
    // How many there are from a time on.
    const many = function* (at: number): Generator<void, number> {
      let sum = before[search(others.length, (i) => others[i].at >= at)], n = 0;
      news0.forEach((fresh, i) => { if (fresh.length) sum += freshSince(at, i); });
      for (const kind of kinds) { since.set(kind, kinOf(kind).log.keptFrom(kinOf(kind).many, at)); if (!(++n % 1000)) yield; }
      for (const [part, cut] of cuts) sum += m.parts.get(part)! * weight(cut, since.get(part.kind)!);
      return sum;
    };
    let low = -1e13, high = 1e13; // the newest time from which on there are more than `first`
    if ((yield* many(low)) <= first) return [];
    while (high - low > 1) { const mid = Math.floor((low + high) / 2); if ((yield* many(mid)) > first) low = mid; else high = mid; yield; }
    let skip = first - (yield* many(low + 1)), left = count;
    const timeOf = (part: Part, nth: number) => (nth < part.n ? kinOf(part.kind).log.fileTime(nthIn(part.runs, nth)) : -Infinity);
    const ways = parts.map((part): Way => { const next = inRuns(part.runs, since.get(part.kind)!); return { part, next, time: timeOf(part, next) }; });
    let other = search(others.length, (i) => others[i].at > low);
    const news = news0.map((fresh, i) => fresh.length - freshSince(low + 1, i) - 1), found: { others: number; n: number; at: number; skip: number; take: number }[] = [];
    while (left > 0) {
      let time = others[other]?.at ?? -Infinity;
      for (const way of ways) if (way.time > time) time = way.time;
      news0.forEach((fresh, i) => { if (news[i] >= 0) time = Math.max(time, smalls[i]!.at[fresh[news[i]]]); });
      if (time === -Infinity) break;
      const same: { place: number; weight: number; others: number; n: number; at: number }[] = [];
      for (; others[other]?.at === time; other++) same.push({ place: others[other].place, weight: others[other].weight, others: other, n: -1, at: 0 });
      const now = new Set<number>();
      for (const way of ways) if (way.time === time) { now.add(way.part.kind); way.next++; way.time = timeOf(way.part, way.next); }
      for (const kind of now) {
        const kin = kinOf(kind), j = kin.log.keptFrom(kin.many, time) - 1;
        let n = 0;
        for (const number of membersOf(this.crowd, kind)) {
          if (!(++n % 200)) yield;
          const { cards } = w.jobs.rule!, on = m.on[this.atOf(Math.floor(number / cards))];
          if (!on) continue;
          const i = number % cards, state = this.stateOf(number, smalls[on.at], i), whole = m.partOf(state, on), part = whole && cuts.get(whole);
          if (!part || !holds(part.runs, j)) continue;
          const copies = alive(kin, state.gone), alone = new Set(copies.flatMap(({ nth }) => (nth >= state.left && nth < j ? nth : []))).size;
          same.push({ place: this.pcs[on.at].order * STEP + i, others: -1, n: number, at: state.fresh.length + (j < state.left ? j : state.left + alone), weight: (side === "copies" ? 0 : Number(j < state.left)) + (side === "main" ? 0 : copies.filter(({ nth }) => nth === j).length) });
        }
      }
      m.on.forEach((on, i) => {
        const small = smalls[i]!, { cards } = w.jobs.rule!;
        for (; news[i] >= 0 && small.at[on.fresh[news[i]]] === time; news[i]--) {
          const k = on.fresh[news[i]], card = small.card[k], number = this.pcs[on.at].p * cards + card, at = this.stateOf(number, small, card).fresh.indexOf(k);
          if (at >= 0) same.push({ place: this.pcs[on.at].order * STEP + card, others: -1, n: number, at, weight: 1 });
        }
      });
      same.sort((a, b) => a.place - b.place);
      for (const { weight, others, n, at } of same) {
        const its = split ? weight : 1;
        if (skip >= its) { skip -= its; continue; }
        const take = Math.min(left, its - skip);
        found.push({ others, n, at, skip, take });
        skip = 0;
        left -= take;
        if (!left) break;
      }
      yield;
    }
    return found;
  }
  private numbers?: Map<number, number>;
  private atOf(p: number) { return (this.numbers ??= new Map(this.pcs.map((pc, at) => [pc.p, at]))).get(p) ?? -1; }

  // ---- What can be tidied up

  // Of one card at each of its places: its id, and how many.
  groupsOf(m: Match, n: number): { pc: string; job: string; place: string; copy: boolean; store: string; n: number; which: Which }[] {
    const its = this.stateAt(n);
    if (!its) return [];
    const { id: pc } = this.pcs[its.at], job = w.jobs.get(cardId(n))!, copies = new Map(copiesOf(job).map(({ store, place }) => [store.id, place])), mode = this.modeOf(m.seek.place, pc, kinOf(its.state.kind));
    return ["main", ...copies.keys()].flatMap((which) => {
      if (which === "main" ? mode === 2 : mode === 1) return [];
      const { n: many } = this.sumOf(m, n, which);
      return many ? [{ pc, job: job.id, place: which === "main" ? FIRST_PLACE : copies.get(which)!, copy: which !== "main", store: storeKey(pc, idOf(pc, which === "main" ? kinOf(its.state.kind).disk : which)), n: many, which }] : [];
    });
  }
  names(m: Match, n: number, which: Which, from: number, count: number): string[] {
    const eggs = this.eggs(n, this.positions(m, n, from, count, which)), place = which === "main" ? FIRST_PLACE : copiesOf(w.jobs.get(cardId(n))!).find(({ store }) => store.id === which)?.place;
    return eggs.flatMap(({ spots }) => spots.flatMap((s) => (s.id === place ? s.file.name : [])));
  }
  // The most files that a card of each PC has at one place, kept cards too.
  *most(): Generator<void, { pc: string; copy: boolean; n: number; stores: number }[]> {
    const found: { pc: string; copy: boolean; n: number; stores: number }[] = [], kinds = new Map<number, Map<string, number>>();
    for (const { id: pc, p } of this.pcs) {
      const { cards, kindOf } = w.jobs.rule!, small = w.jobs.small.get(p);
      let main = 0, copies = 0;
      const mains = new Set<string>(), stores = new Set<string>();
      for (const job of w.jobs.owned(pc).values()) {
        if (job.wrong) continue;
        if (!isLost(job) && job.count) { main = Math.max(main, job.count); mains.add(diskOf(job)); }
        for (const [store, files] of Object.entries(copiedOf(job.id))) if (files.length) { copies = Math.max(copies, files.length); stores.add(store); }
      }
      for (let i = 0; i < cards; i++) {
        const n = p * cards + i, kind = kindOf(n), gone = small?.copies?.[i] ?? 0;
        if (w.jobs.plain(cardId(n)) < 0) continue;
        const many = small?.has(i) ? this.stateOf(n, small, i).left + this.stateOf(n, small, i).fresh.length : kinOf(kind).many;
        if (many) { main = Math.max(main, many); mains.add(kinOf(kind).disk); }
        let its = gone ? undefined : kinds.get(kind);
        if (its === undefined) { its = new Map(); for (const { store } of alive(kinOf(kind), gone)) its.set(store, (its.get(store) ?? 0) + 1); if (!gone) kinds.set(kind, its); }
        for (const [store, files] of its) { copies = Math.max(copies, files); stores.add(store); }
      }
      if (main) found.push({ pc, copy: false, n: main, stores: mains.size });
      if (copies) found.push({ pc, copy: true, n: copies, stores: stores.size });
      yield;
    }
    return found;
  }
}
export type Lined = { at: number; place: number; weight: number };
const NONE: Sum = { n: 0, bytes: 0 }, NO_SPOTS = new Map<string, never>();
const spotMap = (pc: string) => new Map(spotsOn(pcOf(pc)!).map((s) => [s.id, s]));
