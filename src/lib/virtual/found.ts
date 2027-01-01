import { type Page, pageById } from "../pages";
import { sinceTime, type Wanted, windowOf } from "../record-pages";
import { oldWords, recordText, type Say } from "../record-text";
import { drillRec, KINDS, type Rec } from "../records";
import type { LogEntry } from "../types";
import { OURS } from "../virtual-id";
import { DEAD, endOf, type Small } from "./cards";
import { type Crowd, crowdOf, did, idOf, type Kind, membersOf } from "./crowd";
import type { Own } from "./drills";
import { backupRec, finderOf } from "./lists";
import { FINE, type Log } from "./log";
import { testsOf } from "./tested";
import { logOf, w } from "./world";

// The records of all virtual PCs that are shown together, as lists.ts gives those of one of them.
// Billions of them cannot be looked through. What is looked for is found by what a record is put together from: the day and the hour, which are the same for all cards, the time in the name of its file, the names of the card and its PC, and the words that are the same for all that ended like it. For each word it is worked out once which days have it.
const DAY = 86_400_000, SOME = 2000, STAMP = 15; // STAMP: letters of 20261231-143005
const BACKUP = Object.fromEntries(KINDS).backup as string, DRILL = Object.fromEntries(KINDS).drill as string;
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const no2 = (n: number) => String(n).padStart(2, "0");
const stampOf = (at: Date) => `${at.getFullYear()}${no2(at.getMonth() + 1)}${no2(at.getDate())}-${no2(at.getHours())}${no2(at.getMinutes())}${no2(at.getSeconds())}`;

// ---- Which moments have a word in how they are written

const texts = new WeakMap<Say, Map<number, string>>();
type Ends = { always: boolean; ends: string[]; cross: { ends: string; rest: string }[] };
// after: what always stands behind the time. Of a word that goes on beyond that, `cross` tells what has to stand there.
function headsOf(word: string, say: Say, after: string) {
  let days = texts.get(say);
  if (!days) texts.set(say, days = new Map());
  const has = new Map<number, boolean>(), minutes = new Map<number, Ends>(), tails = new Map<string, Map<number, boolean>>(), known = days;
  const textOf = (day: number, at: number) => { let text = known.get(day); if (text === undefined) known.set(day, text = `${say.day(at)} ${say.date(at)} `.toLowerCase()); return text; };
  const endsOf = (hour: string): Ends => {
    const rest = `${hour}${after}`.toLowerCase(), ends: string[] = [], cross: Ends["cross"] = [];
    for (let s = 1; s < word.length; s++) {
      const more = word.slice(s);
      if (rest.startsWith(more)) ends.push(word.slice(0, s)); else if (more.startsWith(rest)) cross.push({ ends: word.slice(0, s), rest: more.slice(rest.length) });
    }
    for (let p = 0; p < hour.length; p++) { const part = rest.slice(p); if (word.length > part.length && word.startsWith(part)) cross.push({ ends: "", rest: word.slice(part.length) }); }
    return { always: rest.includes(word), ends, cross };
  };
  const endsWith = (tail: string, day: number, at: number) => { let its = tails.get(tail); if (!its) tails.set(tail, its = new Map()); let is = its.get(day); if (is === undefined) its.set(day, is = textOf(day, at).endsWith(tail)); return is; };
  // How far the clock there is from Greenwich, once for each day. Where it changes on that day it is asked each time.
  const far = (at: number) => Date.parse(`${say.day(at)}T${say.hour(at)}:00Z`) - Math.floor(at / 60_000) * 60_000;
  const offs = new Map<number, number | null>();
  const look = (at: number) => {
    const there = Math.floor(at / DAY);
    let off = offs.get(there);
    if (off === undefined) { const a = far(there * DAY); offs.set(there, off = a === far((there + 1) * DAY - 60_000) ? a : null); }
    const local = at + (off ?? far(at)), day = Math.floor(local / DAY), minute = Math.floor((local - day * DAY) / 60_000);
    let its = minutes.get(minute), is = has.get(day);
    if (!its) minutes.set(minute, its = endsOf(`${no2(Math.floor(minute / 60))}:${no2(minute % 60)}`));
    if (is === undefined) has.set(day, is = textOf(day, at).includes(word));
    return { day, its, is };
  };
  return {
    at(at: number) { const { day, its, is } = look(at); return is || its.always || its.ends.some((tail) => endsWith(tail, day, at)); },
    // What has to stand behind it so that the word is there all the same.
    crossAt(at: number) { const { day, its } = look(at); return its.cross.filter(({ ends }) => endsWith(ends, day, at)).map(({ rest }) => rest); },
  };
}

const ANY = "\x01"; // where it is all the same what stands there
// Where a word can lie so that part of it is the time in the name of a file. text: with a \0 for each letter of that time.
type Lies = { from: number; need: string }; // from: where it begins, below 0 when before that text; need: what has to stand at each place of the time
function liesOf(word: string, text: string): Lies[] {
  const all = new Map<string, Lies>(), marks: number[] = [];
  for (let i = text.indexOf("\0"); i >= 0; i = text.indexOf("\0", i + STAMP)) marks.push(i);
  if (!marks.length) return [];
  for (let from = 1 - word.length; from + word.length <= text.length; from++) {
    const need = Array.from({ length: STAMP }, () => ANY);
    let fits = true, touches = false;
    for (let k = 0; k < word.length && fits; k++) {
      const at = from + k;
      if (at < 0) continue;
      if (text[at] !== "\0") { fits = text[at] === word[k]; continue; }
      const place = at - marks.findLast((one) => one <= at)!;
      touches = true;
      if (need[place] !== ANY && need[place] !== word[k]) fits = false;
      need[place] = word[k];
    }
    if (!fits || !touches || (need[8] !== ANY && need[8] !== "-")) continue;
    all.set(`${Math.min(from, 0)} ${need.join("")}`, { from, need: need.join("") });
  }
  return [...all.values()];
}
const fits = (need: string, text: string) => { for (let i = 0; i < need.length; i++) if (need[i] !== ANY && need[i] !== text[i]) return false; return true; };

// ---- One word in all that goes by the rule

// Which records of a kind have it. members: how many cards there are, named: how many are called like that, by how it ended where that counts, odd: how many have which of the overlaps. head, stamp: by the how manyth of the rule, whether the day and hour have it, or the time in the name of the file; seconds: the same where the second counts too; always: how those ended that have it whenever they were.
// Few words begin in one part and end in the next: cross goes from the time into the names, rights from the names into the time of the file. whole: from the time over all of the names into that of the file.
type Mask = Uint8Array;
type Look = { tails: Map<number, string>; always: Set<number>; head: Mask; stamp: Mask; seconds: { mask: Mask; second: string }[]; cross?: { mask: Mask; rest: string }; rights: { mask: Mask; second: string; ends: string; whole?: true }[]; dated: boolean; members: number; named: Map<number, number>; odd: Map<number, Map<number, number>> };
class Seeker {
  readonly looks = new Map<number, Look>();
  private readonly rule = w.jobs.rule!;
  private readonly names: string[];
  private readonly heads: ReturnType<typeof headsOf>;
  private readonly headMasks = new Map<number, { mask: Mask; any: boolean; cross?: { mask: Mask; rest: string } }>();
  private readonly dayMasks = new Map<string, Mask>();
  private readonly days = new Map<string, string[]>();
  private readonly over: boolean; // whether it can go from the names into how it ended
  private readonly word: string;
  private readonly bad: boolean;
  private readonly say: Say;
  private readonly only?: string;
  constructor(word: string, bad: boolean, say: Say, only?: string) {
    const names = new Map(w.pcs.map(({ id, name }) => [id, name]));
    this.names = Array.from({ length: this.rule.pcs }, (_, p) => (names.get(`${OURS}pc-${p + 1}`) ?? "").toLowerCase());
    this.word = word; this.bad = bad; this.say = say; this.only = only;
    this.heads = headsOf(word, say, ` ${BACKUP} `);
    this.over = [" 성공 ", " 실패 "].some((end) => { for (let s = 1; s < word.length; s++) if (end.startsWith(word.slice(s)) || word.slice(s).startsWith(end)) return true; return false; });
  }
  private nameOf(n: number) { return `${this.rule.nameOf(n).toLowerCase()} ${this.names[Math.floor(n / this.rule.cards)]}`; }
  // What stands behind the names in one that ended like that. Of the name of a file the time is left open.
  private tailOf({ job, log }: Kind["model"], how: number) {
    let e: LogEntry = { ok: how === FINE, at: new Date(0).toISOString(), durationMs: 0, ...log.textOf(how) };
    if (how === FINE) { let n = 0; while (n < log.length && !log.brief(n).ok) n++; if (n < log.length) { const one = log.at(n); e = { ...one, message: one.message.replaceAll(stampOf(new Date(one.at)), "\0".repeat(STAMP)) }; } }
    const text = recordText({ ...oldWords(backupRec(job, e)), name: "" }, "", this.say), begin = `${BACKUP}   `;
    return text.slice(text.indexOf(begin) + begin.length - 1);
  }
  private dayAt(first: number, i: number) { const at = new Date(first); return at.setDate(at.getDate() - i - 1); }
  private *headMask(first: number, runs: number) {
    let its = this.headMasks.get(first);
    if (!its) {
      const mask = new Uint8Array(runs), crosses = this.word.includes(` ${BACKUP} `.toLowerCase()), other = new Uint8Array(crosses ? runs : 0);
      let any = false, rest: string | undefined;
      for (let i = 0; i < runs; i++) {
        const at = this.dayAt(first, i);
        if (this.heads.at(at)) { mask[i] = 1; any = true; }
        if (crosses) for (const one of this.heads.crossAt(at)) { rest = one; other[i] = 1; }
        if (!(i % SOME)) yield;
      }
      this.headMasks.set(first, its = { mask, any, ...(rest !== undefined && { cross: { mask: other, rest } }) });
    }
    return its;
  }
  private *dayMask(need: string, first: number, runs: number) {
    const base = new Date(first).toDateString(), key = `${base} ${need}`;
    let mask = this.dayMasks.get(key), days = this.days.get(base);
    if (!days) { days = []; for (let i = 0; i < runs; i++) { days.push(stampOf(new Date(this.dayAt(first, i))).slice(0, 8)); if (!(i % SOME)) yield; } this.days.set(base, days); }
    if (!mask) { mask = new Uint8Array(runs); for (let i = 0; i < runs; i++) if (fits(need, days[i])) mask[i] = 1; this.dayMasks.set(key, mask); }
    return mask;
  }
  private inDate({ head, stamp, always, seconds }: Look, log: Log, i: number, how: number) { return !!head[i] || always.has(how) || (how === FINE && (!!stamp[i] || seconds.some(({ mask, second }) => mask[i] && fits(second, no2(log.secondOf(i)))))); }
  private inName(n: number, tail: string) { return ` ${BACKUP} ${this.nameOf(n)}${this.over ? tail : " "}`.includes(this.word); }
  // The bits of what stands in the names for a word that goes over from one part into another.
  private overlaps(n: number, look: Look, how: number) {
    let bits = 0;
    if (look.cross && `${this.nameOf(n)}${look.tails.get(how) ?? ""}`.startsWith(look.cross.rest)) bits |= 1;
    look.rights.forEach(({ ends, whole }, k) => { if (whole ? this.nameOf(n) === ends : this.nameOf(n).endsWith(ends)) bits |= 2 << k; });
    return bits;
  }
  private overlapsAt(bits: number, { cross, rights }: Look, log: Log, i: number, how: number) { return !!(bits & 1 && cross!.mask[i]) || (how === FINE && rights.some(({ mask, second }, k) => !!(bits & (2 << k)) && !!mask[i] && fits(second, no2(log.secondOf(i))))); }

  // Gets a kind ready: which of its days have the word, and how many of its cards are called like it.
  *learn(crowd: Crowd, { kind, model }: Kind): Generator<void, void> {
    const { log } = model, { to, first } = log.span, ends = [...(this.bad ? [] : [FINE]), ...model.why.map((_, i) => i)], tails = new Map(ends.map((how) => [how, this.tailOf(model, how)]));
    const { mask: head, any, cross } = yield* this.headMask(first, to), time = stampOf(new Date(this.dayAt(first, 0))).slice(9, 13), stamp = new Uint8Array(to), seconds: Look["seconds"] = [], rights: Look["rights"] = [];
    if (!this.bad) for (const { from: at, need } of liesOf(this.word, tails.get(FINE)!)) {
      if (!fits(need.slice(9, 13), time)) continue;
      const mask = yield* this.dayMask(need.slice(0, 8), first, to), second = need.slice(13);
      if (at < 0) rights.push({ mask, second, ends: this.word.slice(0, -at) });
      else if (second === ANY + ANY) { for (let i = 0; i < to; i++) if (mask[i]) stamp[i] = 1; } else seconds.push({ mask, second });
    }
    if (cross && !this.bad) for (const { from: at, need } of liesOf(cross.rest, tails.get(FINE)!)) {
      if (at >= 0 || !fits(need.slice(9, 13), time)) continue;
      const day = yield* this.dayMask(need.slice(0, 8), first, to);
      rights.push({ mask: day.map((is, i) => is & cross.mask[i]), second: need.slice(13), ends: cross.rest.slice(0, -at), whole: true });
    }
    const look: Look = { tails, always: new Set(ends.filter((how) => tails.get(how)!.includes(this.word))), head, stamp, seconds, cross, rights, dated: false, members: 0, named: new Map(), odd: new Map() };
    look.dated = any || look.always.size > 0 || seconds.length > 0 || stamp.includes(1);
    this.looks.set(kind, look);
    const odd = !!cross || rights.length > 0;
    let k = 0;
    for (const n of membersOf(crowd, kind)) {
      if (!this.isOnly(n)) continue;
      look.members++;
      for (const key of this.over ? ends : [0]) {
        if (this.inName(n, look.tails.get(key) ?? "")) { look.named.set(key, (look.named.get(key) ?? 0) + 1); continue; }
        const bits = odd ? this.overlaps(n, look, this.over ? key : FINE) : 0;
        if (bits) { let its = look.odd.get(key); if (!its) look.odd.set(key, its = new Map()); its.set(bits, (its.get(bits) ?? 0) + 1); }
      }
      if (!(++k % 200)) yield;
    }
  }
  // How many cards of a kind have it in the how manyth of the rule.
  many({ kind, model }: Kind, i: number) {
    const look = this.looks.get(kind)!, how = this.over || this.bad || look.dated ? model.log.kindOf(i) : FINE;
    if (this.bad && how === FINE) return 0;
    if (look.dated && this.inDate(look, model.log, i, how)) return look.members;
    const key = this.over ? how : 0;
    let n = look.named.get(key) ?? 0;
    for (const [bits, some] of look.odd.get(key) ?? []) if (this.overlapsAt(bits, look, model.log, i, how)) n += some;
    return n;
  }
  // Whether all cards of the kind have it there.
  all({ kind, model }: Kind, i: number) { const look = this.looks.get(kind)!; return look.dated && this.inDate(look, model.log, i, model.log.kindOf(i)); }
  fits(n: number, { kind, model }: Kind, i: number) {
    const look = this.looks.get(kind)!, how = model.log.kindOf(i);
    return this.inName(n, look.tails.get(how) ?? "") || ((!!look.cross || look.rights.length > 0) && this.overlapsAt(this.overlaps(n, look, this.over ? how : FINE), look, model.log, i, how));
  }
  isOnly(n: number) { return !this.only || this.rule.nameOf(n) === this.only; }
}

// ---- The list

type One = { id: string; rec: () => Rec; pc: string };
type Stream = { at: number; ones: () => Generator<void, One[]>; next: () => Generator<void, void> }; // at: of the next ones, -Infinity: there are none. ones: all at that moment
// What is known of a question: how many there are on each day, by the rule and of what came since. It stays for as long as no other cards go by the rule.
type Known = { key: string; seeker?: Seeker; days?: Float64Array; tests?: Float64Array; did: Map<Small, { k: number; its: number[] }>; last: number };
const asked = new WeakMap<object, Map<string, Known>>();
const drillSay = (say: Say, word: string) => headsOf(word, say, ` ${DRILL} `);
// The days are counted backwards from this one.
const dayBase = () => { const at = new Date(w.jobs.rule?.now ?? Date.now()); at.setHours(0, 0, 0, 0); at.setDate(at.getDate() + 1); return at; };
const dayBegin = (k: number) => { const at = dayBase(); at.setDate(at.getDate() - k - 1); return at.getTime(); };
const dayOf = (time: number) => { const at = new Date(time); at.setHours(0, 0, 0, 0); return Math.max(0, Math.round((dayBase().getTime() - at.getTime()) / DAY) - 1); };
const shiftOf = (first: number) => dayOf(first - DAY);

// When the drills of a kind were and how they ended: the same for all its cards.
type Tests = { times: Float64Array; end: Uint8Array; ends: string[]; day: Uint16Array };
const tests = new WeakMap<object, Tests>();
function* testsIn(own: Own, say: Say) {
  let its = tests.get(own.mark);
  if (!its) {
    its = { times: new Float64Array(own.all), end: new Uint8Array(own.all), ends: [], day: new Uint16Array(own.all) };
    const keys = new Map<string, number>(), begin = `${DRILL}   `;
    for (let n = 0; n < own.all; n++) {
      const { result, message } = own.endAt(n), by = n < own.added.length ? own.added[n].by ?? "" : "", key = `${result} ${message} ${by}`;
      its.times[n] = own.timeAt(n);
      its.day[n] = dayOf(its.times[n]);
      let k = keys.get(key);
      if (k === undefined) { const text = recordText({ ...oldWords(drillRec(own.at(n), say.bytes)), name: "" }, "", say); keys.set(key, k = its.ends.length); its.ends.push(text.slice(text.indexOf(begin) + begin.length - 1)); }
      its.end[n] = k;
      if (!(n % 200)) yield;
    }
    tests.set(own.mark, its);
  }
  return its;
}
// Whether a drill has the word: by itself, or with these names.
function drillFinder({ times, end, ends }: Tests, word: string, heads: ReturnType<typeof headsOf>) {
  const has = ends.map((tail) => tail.includes(word));
  return {
    alone: (n: number) => has[end[n]] || heads.at(times[n]),
    with: (n: number, names: string) => heads.crossAt(times[n]).some((rest) => `${names}${ends[end[n]]}`.startsWith(rest)) || ` ${DRILL} ${names}${ends[end[n]]}`.includes(word),
    named: (n: number, names: string) => ` ${DRILL} ${names}${ends[end[n]]}`.includes(word),
    end,
  };
}

export function* recordPage(off: string, wanted: Wanted, say: Say): Generator<void, Page<Rec> & { of: number; mark: string; pcs: string[]; counts: number[] }> {
  const crowd = crowdOf(off), { jobs } = w, { rule } = jobs, word = wanted.find?.trim().toLowerCase() ?? "", bad = !!wanted.bad, only = wanted.card || undefined, without = new Set((wanted.off ?? "").split(","));
  const { skip, limit, times } = windowOf(wanted), names = new Map([["", ""], ...w.pcs.map(({ id, name }) => [id, name] as [string, string])]);
  const backups = !without.has("backup"), tests = !without.has("drill"), online = new Set([...crowd.pcs.map(({ id }) => id), ...(crowd.none ? [""] : [])]), called = Array.from({ length: rule?.pcs ?? 0 }, (_, p) => names.get(`${OURS}pc-${p + 1}`) ?? ""), nameIn = (n: number) => called[Math.floor(n / rule!.cards)];
  const drills = [...testsOf(off)].filter(({ own, kind }) => kind >= 0 || online.has(own.job.pc ?? ""));
  let k = 0, whole = crowd.own.reduce((n, { id }) => n + logOf(id)!.length, 0);
  for (const { model, many } of crowd.kinds) whole += model.log.length * many;
  for (const { own, many } of drills) whole += own.length * many;
  for (const { small } of crowd.ran) whole += small.alive;
  const others = w.others.done.filter(({ pc }) => online.has(pc)); // what was made besides, see others.ts
  whole += others.length;

  let mine = asked.get(jobs);
  if (!mine) asked.set(jobs, mine = new Map());
  const id = JSON.stringify([off, word, bad, only, [...without], wanted.lang, wanted.zone]), key = `${jobs.shape} ${w.drills.rev} ${drills.length}`;
  let known = mine.get(id);
  if (known?.key !== key) {
    if (mine.size > 12) mine.delete([...mine].sort((a, b) => a[1].last - b[1].last)[0][0]);
    known = { key, did: new Map(), last: 0, ...(word && rule && { seeker: new Seeker(word, bad, say, only) }) };
    mine.set(id, known);
  }
  known.last = Date.now();
  const { seeker } = known, matches = (n: number) => !only || rule!.nameOf(n) === only, heads = word ? drillSay(say, word) : undefined, plain = !word && !only && !bad;

  // ---- By the rule: how many on each day
  const cardsOf = new Map<number, number>(); // of a kind: those with the name that is looked for
  const cardsIn = (its: Pick<Kind, "kind" | "many">, crowd: Crowd) => { if (!only) return its.many; let n = cardsOf.get(its.kind); if (n === undefined) { n = 0; for (const one of membersOf(crowd, its.kind)) if (matches(one)) n++; cardsOf.set(its.kind, n); } return n; };
  const manyAt = (its: Kind, i: number) => (seeker ? seeker.many(its, i) : bad && its.model.log.kindOf(i) === FINE ? 0 : cardsIn(its, crowd));
  const runs = Math.max(0, ...crowd.kinds.map(({ model }) => model.log.span.to)) + 2;
  if (backups && rule && !known.days) {
    const days = new Float64Array(runs);
    for (const its of crowd.kinds) {
      if (seeker) yield* seeker.learn(crowd, its);
      const { from, to, first } = its.model.log.span, shift = shiftOf(first);
      for (let i = from; i < to; i++) { days[i + shift] += manyAt(its, i); if (!(++k % SOME)) yield; }
    }
    known.days = days;
  }
  const finders = new Map<Own, ReturnType<typeof drillFinder>>(), told = new Map<Own, Tests>();
  for (const { own } of tests ? drills : []) { const its = yield* testsIn(own, say); told.set(own, its); if (word) finders.set(own, drillFinder(its, word, heads!)); }
  const crossed = word.includes(` ${DRILL} `.toLowerCase()), byEnd = new Map<string, number>(); // how many cards are called like that, by the kind and the end
  const drillMany = (some: (typeof drills)[number], n: number) => {
    const { own, kind, crowd } = some, finder = finders.get(own);
    if (bad && own.result(n) !== "failed") return 0;
    if (kind < 0) return (!only || own.job.name === only) && (!finder || finder.alone(n) || finder.with(n, `${own.job.name} ${names.get(own.job.pc ?? "")}`.toLowerCase())) ? 1 : 0;
    if (!finder || finder.alone(n)) return cardsIn(some, crowd);
    const id = `${drills.indexOf(some)} ${crossed ? n : finder.end[n]}`;
    let many = byEnd.get(id);
    if (many === undefined) { many = 0; for (const m of membersOf(crowd, kind)) if (matches(m) && finder.with(n, `${rule!.nameOf(m)} ${nameIn(m)}`.toLowerCase())) many++; byEnd.set(id, many); }
    return many;
  };
  if (tests && !known.tests) {
    const days = new Float64Array(Math.max(1, ...[...told.values()].map(({ day }) => (day.length ? day[day.length - 1] : 0))) + 2);
    for (const some of drills) { const { day } = told.get(some.own)!; for (const n of some.own.shown()) { const many = drillMany(some, n); if (many) days[day[n]] += many; if (!(++k % 200)) yield; } }
    known.tests = days;
  }

  // ---- What came since then, and the cards that are kept: each by itself
  const short = (n: number, small: Small, k: number): Rec => { const model = jobs.modelOf(n), { ok, off, why } = endOf(small.how[k]), at = new Date(small.at[k]); return backupRec({ ...model.job, name: rule!.nameOf(n) }, { ok, ...(off && { cancelled: true }), at: at.toISOString(), durationMs: small.took[k], ...(ok ? { message: w.goodOf!(n, at) } : off ? { message: "취소함" } : model.why[why]) } as LogEntry); };
  const isWanted = (rec: Rec, pc: string) => (!bad || rec.end === "failed") && (!only || rec.name === only) && (!word || recordText(oldWords(rec), pc, say).includes(word));
  type Single = { length: number; timeAt: (n: number) => number; ones: (n: number) => One };
  const single: Single[] = [];
  if (backups) for (const { p, small } of crowd.ran) {
    let its = known.did.get(small);
    if (!its) known.did.set(small, its = { k: 0, its: [] });
    // Only the new ones are looked at each time. Some can have gone since.
    for (; its.k < small.n; its.k++) { if (small.how[its.k] === DEAD) continue; const n = p * rule!.cards + small.card[its.k]; if (plain || isWanted(short(n, small, its.k), nameIn(n))) its.its.push(its.k); if (!(++k % 200)) yield; }
    if (its.its.some((one) => small.how[one] === DEAD)) its.its = its.its.filter((one) => small.how[one] !== DEAD);
    const all = its.its, { length } = all, where = (n: number) => all[length - 1 - n];
    single.push({ length, timeAt: (n) => small.at[where(n)], ones: (n) => { const at = small.at[where(n)], m = p * rule!.cards + small.card[where(n)]; return { id: `${idOf(m)} ${new Date(at).toISOString()}`, pc: `${OURS}pc-${p + 1}`, rec: () => { const job = jobs.bare(m); return backupRec(job, logOf(job.id)!.added.find((e) => Date.parse(e.at) === at)!); } }; } });
  }
  if (backups) for (const job of crowd.own) {
    if (only && job.name !== only) continue;
    const log = logOf(job.id)!, pc = job.pc ?? "", finder = word ? finderOf(job, log, word, say, names.get(pc) ?? "") : undefined;
    let at: number[] | undefined;
    if (finder || bad) { at = []; for (let n = 0; n < log.length; n++) { const { ok, off } = log.brief(n); if (!(bad && (ok || off)) && (!finder || finder.at(n))) at.push(n); if (!(++k % 500)) yield; } }
    const where = (n: number) => (at ? at[n] : n);
    single.push({ length: at?.length ?? log.length, timeAt: (n) => log.timeAt(where(n)), ones: (n) => { const rec = backupRec(job, log.at(where(n))); return { id: rec.id, pc, rec: () => rec }; } });
  }

  { const its: typeof others = []; for (const one of others) { if (!one.rec.kinds.every((kind) => without.has(kind)) && isWanted(one.rec, names.get(one.pc) ?? "")) its.push(one); if (!(++k % 200)) yield; } single.push({ length: its.length, timeAt: (n) => its[n].at, ones: (n) => ({ id: its[n].rec.id, pc: its[n].pc, rec: () => its[n].rec }) }); }

  // ---- Where one is among them
  const { days = new Float64Array(), tests: testDays = new Float64Array() } = known, all = Math.max(days.length, testDays.length), sums = new Float64Array(all + 1);
  for (let i = 0; i < all; i++) sums[i + 1] = sums[i] + (days[i] ?? 0) + (testDays[i] ?? 0);
  const total = sums[all] + single.reduce((n, one) => n + one.length, 0);
  // Those of one day that come from the rule.
  const testsBy = tests ? drills : [], days1 = new Map<number, { at: number; many: number }[]>();
  const onDay = (day: number) => {
    let list = days1.get(day);
    if (list) return list;
    list = [];
    if (days[day]) for (const its of crowd.kinds) { const { log } = its.model, { from, to, first } = log.span, i = day - shiftOf(first); if (i >= from && i < to) { const many = manyAt(its, i); if (many) list.push({ at: log.startOf(i), many }); } }
    if (testDays[day]) for (const some of testsBy) { const { day: on, times } = told.get(some.own)!; let low = 0, high = on.length; while (low < high) { const mid = (low + high) >> 1; if (times[mid] >= dayBegin(day - 1)) low = mid + 1; else high = mid; } for (let n = low; n < on.length && on[n] === day; n++) if (!some.own.isHidden(n)) { const many = drillMany(some, n); if (many) list.push({ at: times[n], many }); } }
    days1.set(day, list);
    return list;
  };
  const since = (at: number) => {
    const own = single.reduce((n, one) => n + sinceTime(one.length, one.timeAt, at), 0);
    if (at <= dayBegin(all)) return own + sums[all];
    const day = Math.min(all, at > dayBegin(-1) ? 0 : dayOf(at));
    return own + sums[day] + onDay(day).reduce((n, one) => n + (one.at >= at ? one.many : 0), 0);
  };
  const info = { total, of: whole, mark: `${jobs.size} ${whole}`, counts: [] as number[] };
  for (const at of times) { info.counts.push(since(at)); yield; }
  if (!limit || skip >= total) return { ...info, items: [], pcs: [] };
  let from = Infinity, pass = 0;
  if (skip) {
    let low = Math.min(dayBegin(all + 1), ...single.flatMap((one) => (one.length ? [one.timeAt(one.length - 1) - 1] : []))), high = Date.now() + 10 * DAY;
    while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (since(mid) > skip) low = mid; else high = mid; yield; }
    from = high;
    pass = skip - since(high);
  }

  // ---- The ones that are given
  const streams: Stream[] = [];
  if (backups && rule) for (const its of crowd.kinds) {
    const { log } = its.model, { from: begin, to, first } = log.span, shift = shiftOf(first);
    let i = begin - 1;
    if (from !== Infinity) { i = Math.max(begin, dayOf(from) - shift) - 1; while (i + 1 < to && log.startOf(i + 1) >= from) i++; }
    const stream: Stream = {
      at: 0,
      *next() { for (i++; i < to; i++) { if (!days[i + shift]) { if (!(++k % SOME)) yield; continue; } if (manyAt(its, i)) break; if (!(++k % SOME)) yield; } stream.at = i < to ? log.startOf(i) : -Infinity; },
      *ones() { const all: One[] = [], e = log.at(i - begin + log.length - (to - begin)), whole = !seeker || seeker.all(its, i); for (const n of membersOf(crowd, its.kind)) { if (!matches(n) || (!whole && !seeker.fits(n, its, i))) continue; all.push({ id: `${idOf(n)} ${e.at}`, pc: `${OURS}pc-${Math.floor(n / rule!.cards) + 1}`, rec: () => backupRec(rule!.dress(n, its.model), e) }); if (!(++k % 200)) yield; } return all; },
    };
    streams.push(stream);
  }
  for (const some of testsBy) {
    const { own, kind, crowd } = some, { times } = told.get(own)!, finder = finders.get(own);
    let n = from === Infinity ? -1 : sinceTime(times.length, (i) => times[i], from) - 1;
    const stream: Stream = {
      at: 0,
      *next() { for (n++; n < times.length; n++) { if (!own.isHidden(n) && drillMany(some, n)) break; if (!(++k % 200)) yield; } stream.at = n < times.length ? times[n] : -Infinity; },
      *ones() {
        if (kind < 0) { const rec = drillRec(own.at(n), say.bytes); return [{ id: rec.id, pc: own.job.pc ?? "", rec: () => rec }]; }
        const all: One[] = [], alone = !finder || finder.alone(n), nth = n;
        for (const m of membersOf(crowd, kind)) { if (!matches(m) || (!alone && !finder!.with(n, `${rule!.nameOf(m)} ${nameIn(m)}`.toLowerCase()))) continue; all.push({ id: `drill ${OURS}drill-${m + 1}-${n - own.added.length}`, pc: `${OURS}pc-${Math.floor(m / rule!.cards) + 1}`, rec: () => drillRec(own.with(rule!.dress(m, jobs.modelOf(m))).at(nth), say.bytes) }); if (!(++k % 200)) yield; }
        return all;
      },
    };
    streams.push(stream);
  }
  for (const one of single) {
    let n = from === Infinity ? -1 : sinceTime(one.length, one.timeAt, from) - 1;
    const stream: Stream = { at: 0, *next() { n++; yield; stream.at = n < one.length ? one.timeAt(n) : -Infinity; }, *ones() { yield; return [one.ones(n)]; } };
    streams.push(stream);
  }
  const items: One[] = [];
  for (const one of streams) yield* one.next();
  while (items.length < limit) {
    let at = -Infinity;
    for (const one of streams) if (one.at > at) at = one.at;
    if (at === -Infinity) break;
    const same: One[] = [];
    for (const one of streams) if (one.at === at) { same.push(...yield* one.ones()); yield* one.next(); }
    same.sort((a, b) => byId(a.id, b.id));
    for (const one of same) { if (pass) pass--; else if (items.length < limit) items.push(one); }
    yield;
  }
  return { ...info, items: items.map(({ rec }) => rec()), pcs: items.map(({ pc }) => pc) };
}

// The names of all cards there are records of.
export function* recordCards(off: string, after?: string): Generator<void, Page<string>> {
  const crowd = crowdOf(off), { rule } = w.jobs, names = new Set(crowd.own.filter(({ id }) => logOf(id)!.length).map(({ name }) => name));
  for (const { kind } of crowd.kinds) { for (const n of membersOf(crowd, kind)) names.add(rule!.nameOf(n)); yield; }
  for (const own of w.drills.by.values()) if (own.length) names.add(own.job.name);
  const online = new Set([...crowd.pcs.map(({ id }) => id), ...(crowd.none ? [""] : [])]);
  for (const { pc, rec } of w.others.done) if (rec.type && online.has(pc)) names.add(rec.name);
  return pageById([...names], (name) => name, after);
}
export function* recordCounts(off: string, from: number[], old: number[]): Generator<void, { total: number; from: number[]; old: number[] }> {
  const crowd = crowdOf(off), online = new Set([...crowd.pcs.map(({ id }) => id), ...(crowd.none ? [""] : [])]);
  let total = 0, k = 0;
  const since = [...from, ...old].map(() => 0), ats = [...from, ...old];
  const add = (length: number, many: number, at: (time: number) => number) => { total += length * many; ats.forEach((time, i) => { since[i] += at(time) * many; }); };
  for (const { model, many } of crowd.kinds) { add(model.log.length, many, (at) => model.log.since(at)); yield; }
  for (const { id } of crowd.own) add(logOf(id)!.length, 1, (at) => logOf(id)!.since(at));
  for (const { own, kind, many } of testsOf(off)) if (kind >= 0 || online.has(own.job.pc ?? "")) { const all = [...own.shown()]; add(all.length, many, (at) => { let low = 0, high = all.length; while (low < high) { const mid = (low + high) >> 1; if (own.timeAt(all[mid]) >= at) low = mid + 1; else high = mid; } return low; }); yield; }
  const others = w.others.done.filter(({ pc }) => online.has(pc));
  add(others.length, 1, (at) => sinceTime(others.length, (n) => others[n].at, at));
  for (const one of did(crowd)) { total++; ats.forEach((time, i) => { if (one.at >= time) since[i]++; }); if (!(++k % SOME)) yield; }
  return { total, from: since.slice(0, from.length), old: since.slice(from.length).map((n) => total - n) };
}
