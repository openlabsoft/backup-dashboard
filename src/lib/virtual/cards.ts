import type { LogEntry } from "../types";
import { OURS } from "../virtual-id";
import type { Own } from "./drills";
import type { Log } from "./log";
import type { Drawn, Line, Lite } from "./world";

// The virtual cards. However many there are, only those are kept that something happened to: all others are worked out when somebody asks for them, from the few that differ at all. See scene.ts for these.
export type Model = { job: Drawn; log: Log; copied: Record<string, LogEntry[]>; own?: Own; lite: Lite; why: Pick<LogEntry, "message" | "step" | "stepNo" | "stepOf">[] };
export type Rule = {
  now: number; // when it was made
  pcs: number; cards: number; // on each PC
  kinds: number; kindOf: (n: number) => number; modelOf: (kind: number) => Model;
  nameOf: (n: number) => string;
  dress: (n: number, model: Model) => Drawn; // a card with its own name, PC and stores
  after: (n: number, model: Model, ran: Ran) => Partial<Drawn>; // what its card says after some more backups
  liteAfter: (n: number, model: Model, ran: Ran, copies: number) => Lite;
};

export const DEAD = 0xff;
const GONE = 0x80, OK = 0, OFF = 1, WHY = 2; // how one ended: the numbers from WHY on say why it failed
// What many cards of one PC did since they were made, in a few bytes each. The backups in the order in which they ran.
export class Small {
  n = 0;
  card = new Uint32Array(16);
  at = new Float64Array(16);
  took = new Uint32Array(16);
  how = new Uint8Array(16);
  private before = new Int32Array(16); // the one before of the same card
  private readonly last: Int32Array;
  stay?: Int32Array; // how many of the files from before are left; -1: all
  copies?: Uint8Array; // which of the copies are gone: a bit for each
  many = 0; // cards with a backup here
  alive = 0; // backups that count
  rev = 0;
  constructor(cards: number) { this.last = new Int32Array(cards).fill(-1); }
  add(card: number, at: number, took: number, how: number) {
    if (this.n === this.at.length) {
      const grown = <T extends Uint8Array | Uint32Array | Int32Array | Float64Array>(old: T): T => { const all = new (old.constructor as new (n: number) => T)(old.length * 2); all.set(old); return all; };
      this.card = grown(this.card); this.at = grown(this.at); this.took = grown(this.took); this.how = grown(this.how); this.before = grown(this.before);
    }
    const n = this.n++;
    this.card[n] = card; this.at[n] = at; this.took[n] = took; this.how[n] = how; this.before[n] = this.last[card];
    if (this.last[card] < 0) this.many++;
    this.last[card] = n;
    this.alive++;
    this.rev++;
  }
  newest(card: number) { return this.last[card]; }
  // Those of one card, the newest first.
  *of(card: number) { for (let n = this.last[card]; n >= 0; n = this.before[n]) if (this.how[n] !== DEAD) yield n; }
  forget(card: number) { for (let n = this.last[card]; n >= 0; n = this.before[n]) if (this.how[n] !== DEAD) { this.how[n] = DEAD; this.alive--; } if (this.last[card] >= 0) this.many--; this.last[card] = -1; if (this.stay) this.stay[card] = -1; if (this.copies) this.copies[card] = 0; this.rev++; }
  isDead(n: number) { return this.how[n] === DEAD; }
  has(card: number) { return this.last[card] >= 0 || (this.stay?.[card] ?? -1) >= 0 || !!this.copies?.[card]; }
}
export const endOf = (how: number) => { const its = how & ~GONE; return { ok: its === OK, off: its === OFF, why: its - WHY, gone: (how & GONE) !== 0 }; };
export const ENDS = { ok: OK, off: OFF, why: (nth: number) => WHY + nth, gone: GONE };
// What a card did since it was made, the newest first, and how many of the files from before are left of it.
export type Ran = { runs: { at: number; took: number; ok: boolean; off: boolean; why: number; gone: boolean }[]; stay: number };

const numberOf = (id: string) => { const n = id.startsWith(OURS) ? Number(id.slice(OURS.length)) : NaN; return Number.isSafeInteger(n) && n > 0 ? n - 1 : -1; };
export const QUEUED: Partial<Drawn> = { status: "queued", detail: "", trying: false, cancel: "can", stopped: null };
export const isIn = ({ all, lo, to }: Line, i: number) => i >= all || (i >= lo && i < to);
const MANY = 4; // PCs whose cards are kept ready

export class Cards {
  rule?: Rule;
  readonly own = new Map<string, Drawn>(); // those that something happened to, or that were made one by one
  private readonly by = new Map<string, Map<string, Drawn>>(); // the same by their PC
  readonly small = new Map<number, Small>(); // by the number of the PC
  private readonly away = new Map<number, Set<number>>(); // cards that are gone, by the number of their PC
  private readonly lost = new Set<number>(); // PCs that are gone
  busy = new Map<string, Partial<Drawn>>(); // what is different about a card while it runs or waits
  private readonly ready = new Map<string, Drawn[]>();
  size = 0;
  shape = 0; // another number when others go by the rule
  private readonly lines: Map<string, Line>;
  private readonly liteOf: (job: Drawn) => Lite;
  constructor(lines: Map<string, Line>, liteOf: (job: Drawn) => Lite) { this.lines = lines; this.liteOf = liteOf; }
  private count = new Map<string, number>(); // by the PC, when it is another number than the rule has

  begin(rule: Rule) { this.rule = rule; this.size += rule.pcs * rule.cards; }
  // The number of a card, or -1: it is none by the rule.
  nthOf(id: string) {
    const n = numberOf(id), { rule } = this;
    if (!rule || n < 0 || n >= rule.pcs * rule.cards) return -1;
    const p = Math.floor(n / rule.cards);
    return this.lost.has(p) || this.away.get(p)?.has(n) ? -1 : n;
  }
  pcNumber(pc: string) { const n = this.rule && pc.startsWith(`${OURS}pc-`) ? Number(pc.slice(OURS.length + 3)) - 1 : -1; return Number.isSafeInteger(n) && n >= 0 && n < this.rule!.pcs && !this.lost.has(n) ? n : -1; }
  isGone(n: number) { return !!this.away.get(Math.floor(n / this.rule!.cards))?.has(n); }
  goneOn(p: number) { return this.away.get(p); }
  ranOf(n: number): Ran | undefined {
    const p = Math.floor(n / this.rule!.cards), i = n - p * this.rule!.cards, small = this.small.get(p);
    if (!small?.has(i)) return undefined;
    return { stay: small.stay?.[i] ?? -1, runs: [...small.of(i)].map((k) => ({ at: small.at[k], took: small.took[k], ...endOf(small.how[k]) })) };
  }
  // One that nothing kept is known of, without whether it runs or waits right now.
  bare(n: number): Drawn {
    const rule = this.rule!, model = this.modelOf(n), job = rule.dress(n, model), ran = this.small.size ? this.ranOf(n) : undefined;
    if (!ran) return job;
    const copies = this.small.get(Math.floor(n / rule.cards))?.copies?.[n % rule.cards];
    return Object.assign(job, rule.after(n, model, ran), copies && { copies });
  }
  private make(n: number): Drawn {
    const job = this.bare(n), busy = this.busy.get(job.id) ?? (this.waits(n) ? QUEUED : undefined);
    return busy ? Object.assign(job, busy) : job;
  }
  // Whether it is one of all those that wait.
  waits(n: number) {
    if (!this.lines.size) return false;
    const { cards } = this.rule!, p = Math.floor(n / cards), line = this.lines.get(`${OURS}pc-${p + 1}`);
    return !!line && isIn(line, n - p * cards) && !line.skip.has(OURS + (n + 1));
  }
  // What each on a PC counts for there.
  *lites(pc: string): Generator<Lite> {
    const p = this.pcNumber(pc);
    if (p >= 0) {
      const rule = this.rule!, { cards } = rule, gone = this.away.get(p), small = this.small.get(p), own = this.by.get(pc), line = this.lines.get(pc);
      for (let i = 0, n = p * cards; i < cards; i++, n++) {
        if (gone?.has(n) || (own?.size && own.has(OURS + (n + 1)))) continue;
        const model = this.modelOf(n), lite = small?.has(i) ? rule.liteAfter(n, model, this.ranOf(n) ?? { runs: [], stay: -1 }, small.copies?.[i] ?? 0) : model.lite;
        yield line && (isIn(line, i) || (this.busy.size && this.busy.has(OURS + (n + 1)))) ? { ...lite, busy: true } : lite;
      }
    }
    for (const id of this.by.get(pc)?.keys() ?? []) yield this.liteOf(this.get(id)!);
  }
  // The number of one that goes by the rule still, or -1.
  plain(id: string) { return this.own.has(id) ? -1 : this.nthOf(id); }
  modelOf(n: number) { return this.rule!.modelOf(this.rule!.kindOf(n)); }
  has(id: string) { return this.own.has(id) || this.nthOf(id) >= 0; }
  get(id: string): Drawn | undefined {
    const own = this.own.get(id);
    if (own) { const busy = this.busy.get(id); return busy ? { ...own, ...busy } : own; }
    const n = this.nthOf(id);
    return n < 0 ? undefined : this.make(n);
  }
  // From now on it is kept as it is. Whoever does that takes over its log as well: see world.ts.
  set(id: string, job: Drawn) {
    const pc = job.pc ?? "", list = this.by.get(pc), n = this.own.has(id) ? -1 : this.nthOf(id);
    if (!this.own.has(id) && n < 0) { this.size++; this.count.set(pc, this.on(pc) + 1); }
    if (n >= 0) { const p = Math.floor(n / this.rule!.cards); this.small.get(p)?.forget(n - p * this.rule!.cards); }
    if (!this.own.has(id)) this.shape++;
    this.own.set(id, job);
    if (list) list.set(id, job); else this.by.set(pc, new Map([[id, job]]));
  }
  delete(id: string) {
    const own = this.own.get(id), n = numberOf(id), base = !!this.rule && n >= 0 && n < this.rule.pcs * this.rule.cards;
    if (!own && this.nthOf(id) < 0) return;
    const p = base ? Math.floor(n / this.rule!.cards) : -1, pc = own ? own.pc ?? "" : `${OURS}pc-${p + 1}`;
    this.count.set(pc, this.on(pc) - 1);
    this.size--;
    this.shape++;
    this.busy.delete(id);
    if (own) { this.own.delete(id); this.by.get(pc)?.delete(id); }
    if (base) { this.small.get(p)?.forget(n - p * this.rule!.cards); const gone = this.away.get(p); if (gone) gone.add(n); else this.away.set(p, new Set([n])); }
  }
  // A PC with all that is on it.
  deletePc(pc: string) {
    const p = this.pcNumber(pc);
    this.size -= this.on(pc);
    this.shape++;
    for (const id of [...this.busy.keys()]) if (this.get(id)?.pc === pc) this.busy.delete(id);
    for (const id of this.by.get(pc)?.keys() ?? []) this.own.delete(id);
    this.by.delete(pc);
    this.count.delete(pc);
    this.ready.delete(pc);
    if (p >= 0) { this.lost.add(p); this.small.delete(p); this.away.delete(p); }
  }
  on(pc: string): number { return this.count.get(pc) ?? (this.pcNumber(pc) >= 0 ? this.rule!.cards : 0); }
  owned(pc: string) { return this.by.get(pc) ?? new Map<string, Drawn>(); }
  smallOf(p: number) { let its = this.small.get(p); if (!its) this.small.set(p, its = new Small(this.rule!.cards)); return its; }
  changed(pc: string) { this.ready.delete(pc); }
  // The ids of all on one PC, in their order.
  *ids(pc: string): Generator<string> {
    const p = this.pcNumber(pc);
    if (p >= 0) { const { cards } = this.rule!, gone = this.away.get(p); for (let n = p * cards; n < (p + 1) * cards; n++) if (!gone?.has(n)) yield OURS + (n + 1); }
    for (const id of this.by.get(pc)?.keys() ?? []) if (p < 0 || this.nthOf(id) < 0) yield id;
  }
  list(pc: string): Drawn[] {
    let list = this.ready.get(pc);
    if (list) return list;
    list = [];
    for (const id of this.ids(pc)) list.push(this.get(id)!);
    if (this.ready.size >= MANY) this.ready.delete(this.ready.keys().next().value!);
    this.ready.set(pc, list);
    return list;
  }
  *values(): Generator<Drawn> { for (const pc of this.pcs()) yield* this.list(pc); }
  *pcs() { const { rule } = this, seen = new Set<string>(); for (let p = 0; p < (rule?.pcs ?? 0); p++) if (!this.lost.has(p)) { seen.add(`${OURS}pc-${p + 1}`); yield `${OURS}pc-${p + 1}`; } for (const pc of this.by.keys()) if (!seen.has(pc)) yield pc; }
}
export const pcId = (p: number) => `${OURS}pc-${p + 1}`;
