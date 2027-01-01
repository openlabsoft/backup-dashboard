import { addOut, type Sum } from "../run-sums";
import { fileOf } from "../steps";
import type { LogEntry } from "../types";
import type { Ends } from "../virtual-id";

// The log of a virtual card. Of what it did before it was made nothing is kept but the rule: each entry is worked out when it is asked for, always the same one. How many there are and how big they are together comes from the rule as well.
// Only what happens to the card afterwards is remembered.

// Always the same number for the same question, from 0 to 1.
export function luck(...of: number[]) {
  let h = 0x9e3779b9;
  for (const n of of) { h = Math.imul(h ^ (n | 0), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; }
  return (h >>> 0) / 4294967296;
}
const between = (from: number, to: number, luck: number) => from + luck * (to - from);

// keep: how many files stay, so that each new one is the end of an older one; runs: how many there would be; skip: so many of the newest never were; beaten: so many of the newest failed, whatever comes; calm: the latest two went well.
export type Rule = { nth: number; runs: number; keep?: number; size: number; first: number; ends: Ends; calm?: boolean; skip?: number; beaten?: { count: number; why: Why }; why: Why[]; good: (at: Date) => string };
type Why = Pick<LogEntry, "message" | "step" | "stepNo" | "stepOf">;

export const FINE = -1, BEATEN = -2; // instead of the number of a reason
const FAILS = 11, SHRINKS = 0.0015, LEAST = 0.4; // every so manyth fails; the older the smaller, down to a part of the size
const ROUND = 110; // after so many everything is as before, but for the size of the first ones
const STEADY = 440; // from then on the size has reached its least
const NONE: Why = { message: "" };
const reckoned = new WeakMap<Rule, (i: number) => Sum>();

export class Log {
  added: LogEntry[] = []; // since it was made, the newest first
  rev = 0; // another number when anything is different
  private gone: [from: number, to: number][] = []; // of those by the rule that went well, counted from the newest: which files were deleted
  private readonly fail: number; // which of each FAILS fails
  private readonly skip: number;
  readonly old: number; // how many there are by the rule
  private readonly rule: Rule;
  constructor(rule: Rule) { this.rule = rule;
    this.fail = (((-3 * rule.nth) % FAILS) + FAILS) % FAILS;
    this.skip = Math.min(rule.skip ?? 0, rule.runs);
    this.old = rule.runs - this.skip;
  }
  // The same log for another card, or for this one before something happens to it. The rule and what was reckoned from it is shared.
  clone() { const log = new Log(this.rule); log.added = this.added; log.gone = this.gone; log.rev = this.rev; return log; }
  static readonly empty = () => new Log({ nth: 0, runs: 0, size: 0, first: 0, ends: "ok", why: [], good: () => "" });
  get length() { return this.added.length + this.old; }

  // ---- By the rule. i: how manyth it is from the newest of all.
  private fails(i: number) {
    const { ends, calm, nth, beaten } = this.rule;
    if (beaten && i < beaten.count) return true;
    if (ends === "ok" || (calm && i < 2)) return false;
    return i ? i % FAILS === this.fail : ends === "failed" || nth % 4 === 0;
  }
  private failsBefore(i: number) {
    let n = 0;
    for (let k = 0; k < Math.min(i, FAILS); k++) if (this.fails(k)) n++;
    return i > FAILS && this.rule.ends !== "ok" ? n + Math.floor((i - 1 - this.fail) / FAILS) : n;
  }
  private goodBefore(i: number) { return i - this.failsBefore(i) - (this.skip - this.failsBefore(this.skip)); }
  // By the calendar: a day is not always as long. Within the minute, so the order is that of the days.
  startOf(i: number) {
    const at = new Date(this.rule.first);
    at.setDate(at.getDate() - i - 1);
    return at.setSeconds(1 + Math.floor(luck(this.rule.nth, i, 1) * 49));
  }
  private sizeOf(i: number) { return Math.round(this.rule.size * Math.max(LEAST, 1 - i * SHRINKS) * between(0.99, 1.01, luck(this.rule.nth, i % ROUND, 2))); }
  private lasts(i: number, ok: boolean) { const chance = luck(this.rule.nth, i % ROUND, 3); return Math.round(ok ? this.sizeOf(i) / 6e4 + between(4e3, 2e4, chance) : between(4e3, 9e4, chance)); }
  private beatenAt(i: number) { return !!this.rule.beaten && i < this.rule.beaten.count; }
  private reasonOf(i: number) { return Math.floor(luck(this.rule.nth, i % ROUND, 4) * this.rule.why.length); }
  private whyOf(i: number): Why {
    return this.beatenAt(i) ? this.rule.beaten!.why : this.rule.why[this.reasonOf(i)] ?? NONE;
  }
  private entryOf(i: number): LogEntry {
    const at = this.startOf(i), ok = !this.fails(i), its = { at: new Date(at).toISOString(), durationMs: this.lasts(i, ok) };
    if (!ok) return { ok: false, ...its, ...this.whyOf(i) };
    return { ok: true, ...its, message: this.rule.good(new Date(at)), size: this.sizeOf(i), ...(this.isGone(this.goodBefore(i)) && { gone: true }), ...this.outOf(this.goodBefore(i)) };
  }
  // What was deleted when the how manyth of them was made.
  private outOf(nth: number) { const { keep } = this.rule; return keep && nth + keep < this.goods ? { out: { n: 1, size: this.sizeOf(this.placeOf(nth + keep)) } } : undefined; }

  // ---- All of them, the newest first
  at(n: number): LogEntry { return n < this.added.length ? this.added[n] : this.entryOf(n - this.added.length + this.skip); }
  timeAt(n: number) { return n < this.added.length ? Date.parse(this.added[n].at) : this.startOf(n - this.added.length + this.skip); }
  // The same without the words: for looking through many.
  brief(n: number) {
    if (n < this.added.length) { const e = this.added[n]; return { at: Date.parse(e.at), ok: e.ok, off: !e.ok && !!e.cancelled }; }
    const i = n - this.added.length + this.skip;
    return { at: this.startOf(i), ok: !this.fails(i), off: false };
  }
  // The same for all entries that differ in nothing but their time and size.
  kindAt(n: number): string {
    if (n < this.added.length) return `new ${this.added.length - n}`;
    const i = n - this.added.length + this.skip;
    return this.fails(i) ? this.beatenAt(i) ? "beaten" : `why ${this.reasonOf(i)}` : "ok";
  }
  // For looking through many without working out each: by the rule alone, the how manyth of all of it.
  get span() { return { from: this.skip, to: this.rule.runs, first: this.rule.first, nth: this.rule.nth, fail: this.fail }; }
  secondOf(i: number) { return 1 + Math.floor(luck(this.rule.nth, i, 1) * 49); }
  kindOf(i: number) { return this.fails(i) ? (this.beatenAt(i) ? BEATEN : this.reasonOf(i)) : FINE; }
  textOf(kind: number): Why { return kind === BEATEN ? this.rule.beaten?.why ?? NONE : this.rule.why[kind] ?? NONE; }
  // How many of them began at that time or later.
  since(at: number) {
    let n = 0;
    while (n < this.added.length && Date.parse(this.added[n].at) >= at) n++;
    if (n < this.added.length) return n;
    return n + this.oldSince(at) - this.skip;
  }
  private oldSince(at: number) {
    const { runs, first } = this.rule;
    if (at === -Infinity) return runs;
    let i = Math.max(this.skip, Math.min(runs, Math.round((first - at) / 86_400_000) - 1));
    while (i > this.skip && this.startOf(i - 1) < at) i--;
    while (i < runs && this.startOf(i) >= at) i++;
    return i;
  }
  slice(from: number, to: number) { const all: LogEntry[] = []; for (let n = Math.max(0, from); n < Math.min(to, this.length); n++) all.push(this.at(n)); return all; }
  between(from: number, to: number) { return this.slice(this.since(to), this.since(from)); }
  *[Symbol.iterator]() { for (let n = 0; n < this.length; n++) yield this.at(n); }
  latest(n: number) { return this.slice(0, n); }
  get last() { return this.length ? this.at(this.length - 1) : undefined; }

  // ---- The backup files
  private isGone(nth: number) { return this.gone.some(([from, to]) => nth >= from && nth < to); }
  // The how manyth of all that is, of those by the rule that went well.
  private placeOf(nth: number) {
    let low = this.skip, high = this.rule.runs;
    while (low < high) { const mid = (low + high) >> 1; if (this.goodBefore(mid + 1) > nth) high = mid; else low = mid + 1; }
    return low;
  }
  private get goods() { return this.goodBefore(this.rule.runs); }
  get files() { return this.added.filter((e) => e.ok && !e.gone).length + this.goods - this.gone.reduce((n, [from, to]) => n + to - from, 0); }
  // The newest so many that are not deleted, as parts of those by the rule.
  private kept(count: number) {
    const added = this.added.filter((e) => e.ok && !e.gone).slice(0, count), parts: [number, number][] = [];
    let left = count - added.length, at = 0;
    for (const [from, to] of [...this.gone, [this.goods, this.goods] as const]) {
      const n = Math.min(left, from - at);
      if (n > 0) { parts.push([at, at + n]); left -= n; }
      at = to;
      if (left <= 0) break;
    }
    return { added, parts };
  }
  keptFiles(count: number): LogEntry[] { return this.keptPart(count, 0, count); }
  // From the how manyth to the how manyth of them.
  keptPart(count: number, first: number, end: number): LogEntry[] {
    const { added, parts } = this.kept(count), all = added.slice(first, end);
    let before = added.length;
    for (const [from, to] of parts) {
      const a = Math.max(from, from + first - before), b = Math.min(to, from + end - before);
      before += to - from;
      for (let i = a < b ? this.placeOf(a) : 0, n = a; n < b; i++) if (!this.fails(i)) { all.push(this.entryOf(i)); n++; }
    }
    return all;
  }
  // Of a log that nothing happened to: when the how manyth of its files was made, for all of them from one on, and how big some of them are together.
  *fileTimes(from = 0) { for (let i = this.placeOf(from); i < this.rule.runs; i++) if (!this.fails(i)) yield this.startOf(i); }
  fileTime(nth: number) { return this.startOf(this.placeOf(nth)); }
  fileSizes(from: number, to: number) { const sums = this.sums(); return from < to ? sums(this.placeOf(to - 1) + 1).size - sums(this.placeOf(from)).size : 0; }
  // How many of them were made at that time or later, and how big the first so many are together.
  keptFrom(count: number, at: number) {
    const { added, parts } = this.kept(count), nth = this.goodBefore(this.oldSince(at));
    return added.filter((e) => Date.parse(e.at) >= at).length + parts.reduce((n, [from, to]) => n + Math.max(0, Math.min(to, nth) - from), 0);
  }
  // Only the newest so many of them stay. What came before the first log of this card does not come back.
  cut(count: number, stay: number) {
    const { added, parts } = this.kept(count), rest = Math.max(0, stay - added.length), left: [number, number][] = [];
    const goes = new Set(added.slice(stay));
    if (goes.size) this.added = this.added.map((e) => (goes.has(e) ? { ...e, gone: true } : e));
    let seen = 0;
    for (const [from, to] of parts) { const some = Math.min(to - from, Math.max(0, rest - seen)); if (some < to - from) left.push([from + some, to]); seen += to - from; }
    if (left.length) this.gone = Log.joined([...this.gone, ...left]);
    this.rev++;
  }
  private static joined(parts: [number, number][]) {
    return parts.toSorted((a, b) => a[0] - b[0]).reduce<[number, number][]>((list, part) => { const last = list.at(-1); if (last && last[1] >= part[0]) last[1] = Math.max(last[1], part[1]); else list.push([...part]); return list; }, []);
  }
  // When the oldest of them was made.
  keptSince(count: number) {
    const { added, parts } = this.kept(count), last = parts.at(-1);
    return last ? this.startOf(this.placeOf(last[1] - 1)) : added.length ? Date.parse(added[added.length - 1].at) : Infinity;
  }
  private sized = { key: "", size: 0 };
  keptSize(count: number) {
    const key = `${this.rev} ${count}`;
    if (this.sized.key !== key) {
      const { added, parts } = this.kept(count), sums = parts.length ? this.sums() : undefined;
      this.sized = { key, size: added.reduce((n, e) => n + (e.size ?? 0), 0) + parts.reduce((n, [from, to]) => n + sums!(this.placeOf(to - 1) + 1).size - sums!(this.placeOf(from)).size, 0) };
    }
    return this.sized.size;
  }
  // Another file is deleted. False: there is no such one.
  remove(name: string) {
    const n = this.added.findIndex((e) => e.ok && !e.gone && fileOf(e.message) === name);
    if (n >= 0) this.added = this.added.with(n, { ...this.added[n], gone: true });
    else {
      const nth = this.nthOf(name);
      if (nth < 0 || this.isGone(nth)) return false;
      this.gone = Log.joined([...this.gone, [nth, nth + 1]]);
    }
    this.rev++;
    return true;
  }
  // By the time in its name.
  private nthOf(name: string) {
    const [, y, mo, d, h, mi, s] = /-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(?:\.\w+)?$/.exec(name) ?? [];
    if (!y) return -1;
    const at = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)).getTime(), i = this.oldSince(at) - 1;
    return i >= this.skip && i < this.rule.runs && !this.fails(i) && fileOf(this.rule.good(new Date(this.startOf(i)))) === name ? this.goodBefore(i) : -1;
  }
  file(name: string): LogEntry | undefined {
    const own = this.added.find((e) => e.ok && fileOf(e.message) === name);
    if (own) return own;
    const nth = this.nthOf(name);
    return nth < 0 ? undefined : this.entryOf(this.placeOf(nth));
  }
  add(entry: LogEntry) { this.added = [entry, ...this.added]; this.rev++; }

  // ---- What the statistics reckon with
  // How many there are before the ith by the rule, and how big they are together.
  private sums(): (i: number) => Sum {
    let known = reckoned.get(this.rule);
    if (!known) reckoned.set(this.rule, known = this.reckon());
    return known;
  }
  private reckon(): (i: number) => Sum {
    const most = Math.min(this.rule.runs, STEADY + ROUND), all = { n: new Float64Array(most + 1), ok: new Float64Array(most + 1), size: new Float64Array(most + 1), ms: new Float64Array(most + 1) };
    for (let i = 0; i < most; i++) {
      const there = i >= this.skip, ok = there && !this.fails(i);
      all.n[i + 1] = all.n[i] + Number(there);
      all.ok[i + 1] = all.ok[i] + Number(ok);
      all.size[i + 1] = all.size[i] + (ok ? this.sizeOf(i) : 0);
      all.ms[i + 1] = all.ms[i] + (ok ? this.lasts(i, true) : 0);
    }
    return (i) => {
      const rounds = i > most ? Math.floor((i - STEADY) / ROUND) : 0, rest = i - rounds * ROUND;
      const of = (part: Float64Array) => part[rest] + (rounds ? rounds * (part[STEADY + ROUND] - part[STEADY]) : 0), ok = of(all.ok);
      return { n: of(all.n), ok, size: of(all.size), ms: of(all.ms), timed: ok, out: 0, outSize: 0, outBlind: 0 };
    };
  }
  // What the ones before the ith by the rule deleted: from the first one on that did not stay, as many as were made.
  private outsBefore(i: number) {
    const { keep } = this.rule, out = keep ? Math.max(0, Math.min(this.goods - keep, this.goodBefore(i))) : 0;
    return { out, outSize: out ? this.fileSizes(keep!, keep! + out) : 0 };
  }
  // Between each two of these times, that is from one to the next.
  sumsAt(times: number[]): Sum[] {
    const sums = this.sums(), whole = sums(this.rule.runs);
    return times.map((at) => {
      const i = this.oldSince(at), { n, ok, size, ms } = i === this.rule.runs ? whole : sums(i), all: Sum = { n, ok, size, ms, timed: ok, ...this.outsBefore(i), outBlind: 0 };
      for (const { at: time, out } of this.added) if (out && Date.parse(time) >= at) addOut(all, out);
      for (const e of this.added) if (!e.cancelled && Date.parse(e.at) >= at) { all.n++; if (e.ok) { all.ok++; all.size += e.size ?? 0; if (e.durationMs > 0) { all.timed++; all.ms += e.durationMs; } } }
      return all;
    });
  }
  // Why they failed between two times, and how often.
  reasons(from: number, to: number, tell: (why: Why, times: number) => void) {
    for (const e of this.added) if (!e.ok && !e.cancelled && Date.parse(e.at) >= from && Date.parse(e.at) < to) tell(e, 1);
    const begin = this.oldSince(to), end = this.oldSince(from);
    if (this.rule.ends !== "ok" || this.rule.beaten) {
      let i = begin;
      for (; i < end && i < FAILS; i++) if (this.fails(i)) tell(this.whyOf(i), 1);
      if (this.rule.ends === "ok") return;
      while (i < end && i % FAILS !== this.fail) i++;
      // The same ones come back after each round.
      for (let n = 0; n < ROUND / FAILS && i < end; n++, i += FAILS) tell(this.whyOf(i), Math.floor((end - 1 - i) / ROUND) + 1);
    }
  }
  // The how manyth of all that failed: for looking through these alone.
  *failed(from = 0) {
    for (let n = from; n < this.added.length; n++) if (!this.added[n].ok && !this.added[n].cancelled) yield n;
    const base = this.added.length - this.skip;
    let i = Math.max(this.skip, from - base);
    for (; i < this.rule.runs && i < FAILS; i++) if (this.fails(i)) yield i + base;
    if (this.rule.ends === "ok") return;
    while (i % FAILS !== this.fail) i++;
    for (; i < this.rule.runs; i += FAILS) yield i + base;
  }
  // How many failed, cancelled ones not among them.
  get bad() { return this.added.filter((e) => !e.ok && !e.cancelled).length + this.failsBefore(this.rule.runs) - this.failsBefore(this.skip); }
}
