import { sinceTime, windowOf, INDEX_LIMIT } from "../record-pages";
import { type DrillPage, type DrillQuery, TEST_ROWS, type Drill, type DrillCard, type DrillMarks, type DrillSum, type DrillSums, MARKS } from "../drill-lists";
import { START } from "../limits";
import { pageById } from "../pages";
import { FIRST_PLACE } from "../places";
import { cloudName, fileOf } from "../steps";
import { finishedAt } from "../test-selection";
import type { Drilled, DrillReady, DrillRecord, DrillStep, DrillStepId, JobView, LogEntry } from "../types";
import { OURS } from "../virtual-id";
import { type Log, luck } from "./log";
import { change, freeOf, isLost, keptOf, logOf, lostText, MAKES, one, pcOf, stir, w } from "./world";

// Virtual restore drills: those there were, and one right now. Nothing is unpacked anywhere. Those from before the card was made are worked out by a rule, as its log is.
type Result = DrillRecord["result"];
type Step = Exclude<DrillStepId, "dock" | "put" | "boot" | "look" | "drop">; // nothing virtual is put in Docker
type End = { result: Result; message: string; at?: DrillStepId }; // at: the step it ends at
const PACE: Partial<Record<DrillStepId, number>> & Record<Step, number> = { find: 700, fetch: 4000, room: 700, unpack: 6000, clear: 700 }; // ms for a step of one right now
export const HOME = `${MAKES}\\virtual\\drill`;
const GROWS = 2.4, SPARE = 1.2; // how much bigger one is when it is unpacked, and what is wanted besides
const OK: End = { result: "ok", message: "" };

const failures = (job: JobView): End[] => [{ result: "failed", message: "압축 파일이 깨짐", at: "unpack" }, { result: "failed", message: "백업 파일이 저장 위치에 없음", at: "find" }, ...(job.drive ? [{ result: "failed", message: job.drive.s3 ? `${cloudName(job.drive)}에 연결할 수 없음. 인터넷 문제` : "구글에 연결할 수 없음. 인터넷 문제", at: "fetch" } as End] : [])];
const SKIPPED: End = { result: "skipped", message: "테스트 폴더의 빈 용량이 모자라 건너뜀", at: "room" };
const STOPS = ["같은 백업이 시작되어 양보", "버전업 또는 대시보드 중지로 중단", "직접 중단"];
// What goes wrong with one when that was asked for: the file cannot be read, or it is no longer there.
export const BROKEN: End = { result: "failed", message: "압축 파일이 깨짐", at: "unpack" }, MISSING: End = { result: "failed", message: "백업 파일이 저장 위치에 없음", at: "find" };

// All there is to tell about one, from its beginning to its end.
function record(id: string, job: JobView, entry: LogEntry | undefined, began: number, { result, message, at: stop }: End, by?: string): DrillRecord {
  const packed = entry?.size ?? 0, size = Math.round(packed * GROWS), files = Math.max(1, Math.round(size / 2.5e6)), cloud = !!job.drive, need = Math.round(size * SPARE);
  const took: Record<Step, number> = { find: 900, fetch: cloud ? packed / 4e4 : 0, room: 400, unpack: size / 2.5e5, clear: 1500 };
  const steps: DrillStep[] = [];
  let at = began, over = false;
  for (const id of ["find", "fetch", "room", "unpack", "clear"] as const) {
    if (over && id !== "clear") continue;
    const none = id === "fetch" && !cloud, here = id === stop, ms = none ? 0 : Math.max(1, Math.round(took[id] * (here ? 0.4 : 1)));
    steps.push({ id, at: new Date(at).toISOString(), ms, result: none ? "none" : here ? result : "ok" });
    at += ms;
    over ||= here;
  }
  const part = stop === "unpack" ? 0.4 : 1, open = steps.some((s) => s.id === "unpack"), got = cloud && steps.some((s) => s.id === "fetch") ? Math.round(packed * (stop === "fetch" ? 0.4 : 1)) : 0;
  return {
    id, job: job.id, name: job.name, type: job.type, result, at: new Date(began).toISOString(), durationMs: at - began, message, ...(by !== undefined && { by }),
    place: FIRST_PLACE, where: job.drive ? cloudName(job.drive) : job.dest, dir: HOME, file: entry && fileOf(entry.message),
    ...(stop !== "find" && { parts: 1, packed }), ...(open && { files: Math.round(files * part), size: Math.round(size * part) }), most: got + (open ? Math.round(size * part) : 0), ...(open && stop === "unpack" && { last: "virtual/data-0042.bin" }),
    ...(steps.some((s) => s.id === "room") && { need, free: result === "skipped" ? Math.round(need * 0.55) : need * 4 }), steps,
  };
}
const drilled = ({ result, at, message, file, files, size, durationMs }: DrillRecord): Drilled => ({ result: result as Drilled["result"], at, message, file, files, size, durationMs });

// Those of one card. The how manyth is counted from the newest: first the ones since it was made, then those by the rule.
export class Own {
  added: DrillRecord[] = [];
  private hidden: ReadonlySet<number> = new Set(); // of those by the rule
  private readonly start: number = 0;
  private readonly skip: number; // of its log: what comes there later is not counted
  readonly old: number;
  private readonly nth: number; // what its luck goes by
  private readonly wrong: End[];
  job: JobView;
  private readonly log: Log;
  private readonly days: number;
  private readonly ends: "ok" | "failed" | "mixed";
  private readonly first?: End;
  constructor(job: JobView, log: Log, days: number, ends: "ok" | "failed" | "mixed", first?: End, nth?: number) { this.job = job; this.log = log; this.days = days; this.ends = ends; this.first = first;
    this.skip = log.added.length;
    this.nth = nth ?? Number(job.id.slice(OURS.length));
    this.wrong = failures(job);
    const { length } = log;
    let n = 0;
    // None that would still run now.
    for (; n < length; n++) { const b = log.brief(n); if (!b.ok) continue; const e = log.at(n); if (b.at + e.durationMs + 60_000 + (e.size ?? 0) / 1e4 <= Date.now()) break; }
    this.start = n;
    let many = days && n < length ? Math.floor((length - 1 - n) / days) + 1 : 0;
    if (many && !log.brief(this.nthRun(many - 1)).ok) many--;
    this.old = many;
  }
  mark = {}; // another thing when any of them came or went
  // The same ones for another card.
  with(job: JobView): Own { return Object.assign(Object.create(Own.prototype) as Own, this, { job }); }
  // Every so many days, each after a backup that went well.
  private nthRun(k: number) { let n = this.start + k * this.days; while (n + 1 < this.log.length - this.shift && !this.log.brief(n + this.shift).ok) n++; return n + this.shift; }
  private get shift() { return this.log.added.length - this.skip; }
  get length() { return this.added.length + this.old - this.hidden.size; }
  private endOf(k: number): End {
    if (!k && this.first) return this.first;
    const chance = luck(this.nth, k, 5), which = luck(this.nth, k, 6), failed = this.wrong[Math.floor(which * this.wrong.length)];
    if (this.ends === "ok") return OK;
    if (this.ends === "failed" && !k) return failed;
    return chance < 0.1 ? failed : chance < 0.17 ? SKIPPED : chance < 0.24 ? { result: "stopped", message: STOPS[Math.floor(which * STOPS.length)], at: "unpack" } : OK;
  }
  // k: of all, hidden ones too.
  get all() { return this.added.length + this.old; }
  isHidden(n: number) { return n >= this.added.length && this.hidden.has(n - this.added.length); }
  endAt(n: number): Pick<End, "result" | "message"> { return n < this.added.length ? this.added[n] : this.endOf(n - this.added.length); }
  result(n: number): Result { return n < this.added.length ? this.added[n].result : this.endOf(n - this.added.length).result; }
  timeAt(n: number) {
    if (n < this.added.length) return Date.parse(this.added[n].at);
    const run = this.nthRun(n - this.added.length);
    return this.log.timeAt(run) + this.log.at(run).durationMs + 60_000;
  }
  at(n: number): DrillRecord {
    if (n < this.added.length) return this.added[n];
    const k = n - this.added.length, entry = this.log.at(this.nthRun(k));
    return record(`${OURS}drill-${this.job.id.slice(OURS.length)}-${k}`, this.job, entry, Date.parse(entry.at) + entry.durationMs + 60_000, this.endOf(k));
  }
  *shown() { for (let n = 0; n < this.all; n++) if (!this.isHidden(n)) yield n; }
  hide(result: string) {
    const before = this.length, hidden = new Set(this.hidden);
    for (let k = 0; k < this.old; k++) if (!result || this.endOf(k).result === result) hidden.add(k);
    this.hidden = hidden;
    this.mark = {};
    this.added = this.added.filter((r) => !!result && r.result !== result);
    return before - this.length;
  }
}

type Live = { plan: DrillRecord; began: number; since: number; i: number; steps: DrillStep[] };
export class Drills {
  readonly by = new Map<string, Own>(); // by the card; one that is gone still has its records
  readonly waits = new Map<string, string | undefined>(); // and which kept backup, by when it was made: else the newest one
  readonly live = new Map<string, Live>();
  private made = 0;
  rev = 0; // another number when a record came or went
  private readonly who: string;
  constructor(who: string) { this.who = who; }

  // Those there were of one card. With what its card says of the last one. ended: how the last one went, when that is given.
  begin(job: JobView, log: Log, days: number, ends: "ok" | "failed" | "mixed", ended?: End, nth?: number): { own: Own; card: Partial<JobView> } {
    const own = new Own(job, log, days, ends, ended, nth);
    let last: DrillRecord | undefined;
    for (let n = 0; n < own.all && !last; n++) if (own.result(n) !== "stopped") last = own.at(n);
    return { own, card: { drill: { days, dir: "", time: START.drillTime, from: new Date().toISOString() }, drillHome: HOME, drilled: last ? drilled(last) : null } };
  }
  readonly hides = new Map<string, Set<string>>(); // by the PC: which results of all its cards were taken away
  ownOf(id: string): Own | undefined {
    const own = this.by.get(id), n = own ? -1 : w.jobs.plain(id), its = n < 0 ? undefined : w.jobs.modelOf(n).own;
    if (!its) return own;
    const mine = its.with(w.jobs.get(id)!), hides = this.hides.get(mine.job.pc ?? "");
    if (hides) for (const result of hides) mine.hide(result);
    return mine;
  }
  private own(job: JobView) {
    let own = this.by.get(job.id);
    if (!own) this.by.set(job.id, own = this.ownOf(job.id) ?? new Own(job, logOf(job.id)!, 0, "ok"));
    return own;
  }
  get on() { return this.waits.size + this.live.size > 0; }
  forget(id: string) { this.waits.delete(id); this.live.delete(id); this.by.delete(id); }
  add(job: JobView, record: DrillRecord) { const own = this.own(job); own.added = [record, ...own.added]; own.mark = {}; this.rev++; }
  of(pc: string): Own[] {
    const all: Own[] = [];
    for (const id of w.jobs.ids(pc)) { const own = this.ownOf(id); if (own) all.push(own); }
    for (const [id, own] of this.by) if ((own.job.pc ?? "") === pc && !w.jobs.has(id)) all.push(own);
    return all;
  }

  start(job: JobView) {
    const entry = pick(job, this.waits.get(job.id));
    this.waits.delete(job.id);
    if (!entry) return stir(job.pc); // deleted meanwhile
    const little = roomOf(job) < needOf(job, entry);
    const lost = isLost(job), chance = Math.random();
    const end: End = lost ? { result: "failed", message: lostText(job), at: "find" } : little ? SKIPPED : w.ends === "ok" ? OK : w.ends === "failed" || chance < 0.2 ? one(failures(job)) : chance < 0.3 ? SKIPPED : OK;
    const at = Date.now();
    this.live.set(job.id, { plan: record(`${OURS}drill-now-${++this.made}`, job, entry, at, end, this.who), began: at, since: at, i: -1, steps: [] });
  }

  // One more moment of all that run. On every PC one at a time, and only while no backup runs there.
  tick() {
    const at = Date.now();
    for (const id of [...this.waits.keys()]) {
      const job = w.jobs.get(id);
      if (!job) this.waits.delete(id);
      else if (!w.lines.has(job.pc ?? "") && !([...this.live.keys()].some((id) => w.jobs.get(id)?.pc === job.pc))) this.start(job);
    }
    for (const [id, it] of [...this.live]) {
      const job = w.jobs.get(id), { plan } = it;
      if (!job) { this.live.delete(id); continue; }
      const here = plan.steps[it.i], pace = here && (here.result === "none" ? 0 : PACE[here.id]! * (here.id !== "clear" && here.result !== "ok" ? 0.4 : 1));
      if (!here || at - it.since >= pace) {
        const last = it.steps.at(-1);
        if (last && here.result !== "none") Object.assign(last, { ms: Math.max(1, at - it.since), result: here.result });
        const next = plan.steps[++it.i];
        it.since = at;
        if (!next) { this.finish(job, { ...plan, durationMs: at - it.began, steps: it.steps }); continue; }
        it.steps.push({ id: next.id, at: new Date(at).toISOString(), ms: 0, result: next.result === "none" ? "none" : "ok" });
      }
      const step = plan.steps[it.i], part = Math.min(1, (at - it.since) / PACE[step.id]!), packed = plan.packed ?? 0, whole = packed * GROWS;
      const cloud = !!job.drive, from = cloud ? 0.5 : 0, moves = step.id === "fetch" && cloud ? packed : step.id === "unpack" ? whole : 0;
      const share = step.id === "find" ? 0 : step.id === "fetch" ? part * from : step.id === "room" ? from : step.id === "unpack" ? from + part * (1 - from) : 1;
      change(id, { drilling: { share, at: plan.at, where: plan.where, steps: structuredClone(it.steps), packed, done: moves * part, total: moves } });
    }
  }
  // The next regular one is not counted from this one, which a person asked for: as in drill.ts.
  private finish(job: JobView, record: DrillRecord) {
    const before = job.drilled;
    this.live.delete(job.id);
    this.add(job, record);
    change(job.id, { drilling: null, ...(record.result !== "stopped" && { drilled: { ...drilled(record), regular: before ? (before.regular === undefined ? { at: before.at, result: before.result } : before.regular) : null } }) });
  }
  // Also when its own backup begins: that comes first.
  stop(id: string, message = "직접 중단") {
    this.waits.delete(id);
    const it = this.live.get(id), job = w.jobs.get(id);
    if (!it || !job) return;
    const at = Date.now(), last = it.steps.at(-1);
    if (last && last.result !== "none" && !last.ms) Object.assign(last, { ms: Math.max(1, at - it.since), result: "stopped" });
    const open = it.steps.some((s) => s.id === "unpack"), { files, size, most, last: file, ...rest } = it.plan;
    this.finish(job, { ...rest, result: "stopped", message, durationMs: at - it.began, ...(open && { files, size, most, last: file ?? "virtual/data-0042.bin" }), steps: [...it.steps.filter((s) => s.id !== "clear"), { id: "clear", at: new Date(at).toISOString(), ms: 300, result: "ok" }] });
  }
}

const roomOf = (job: JobView) => freeOf(pcOf(job.pc)!.disks.find((d) => d.id === MAKES)!, job.pc!);
const pick = (job: JobView, at?: string) => { const kept = keptOf(job); return kept.find((e) => e.at === at) ?? kept[0]; };
function needOf(job: JobView, entry: LogEntry) { const packed = entry.size ?? 0; return Math.round(packed * GROWS * SPARE + (job.drive ? packed : 0)); }

// ---- The lists

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const numberOf = (own: Own, n: number) => { let nth = 0; for (const k of own.shown()) if (k >= n) nth++; return nth; };

// As many as one answer holds, of all cards together, the newest first: only the ones that are given are made.
export function drillPage(pc: string, query: DrillQuery, after?: string): DrillPage {
  const { card, result } = query, { skip, limit, times } = windowOf(query);
  const [, time, id] = /^(-?\d+) ([\s\S]+)$/.exec(after ?? "") ?? [], owns = w.drills.of(pc).filter(({ job }) => !card || job.id === card);
  let total = 0;
  const groups = owns.map((own) => {
    const all = [...own.shown()].filter((n) => !result || own.result(n) === result);
    total += all.length;
    const times: number[] = [];
    return { own, all, since: (at: number) => sinceTime(all.length, (i) => times[i] ??= own.timeAt(all[i]), at) };
  });
  const count = (at: number) => groups.reduce((n, group) => n + group.since(at), 0);
  if (times.length) return { items: [], total, counts: times.map(count) };
  if (skip >= total) return { items: [], total };
  let start = Infinity, pass = 0;
  if (skip) {
    let low = -8.64e15, high = 8.64e15;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (count(mid) > skip) low = mid; else high = mid;
    }
    start = high;
    pass = skip - count(high);
  }
  const heads = groups.flatMap(({ own, all, since }) => {
    let i = skip ? since(start) : 0;
    if (id !== undefined) {
      // Those that were given already.
      let low = 0, high = all.length;
      while (low < high) { const mid = (low + high) >> 1; if (own.timeAt(all[mid]) > Number(time)) low = mid + 1; else high = mid; }
      i = low;
      while (i < all.length && own.timeAt(all[i]) === Number(time) && byId(own.at(all[i]).id, id) <= 0) i++;
    }
    return i < all.length ? [{ own, all, i, at: own.timeAt(all[i]) }] : [];
  });
  const items: Drill[] = [];
  while (items.length < (query.start === undefined ? limit : Math.min(limit, TEST_ROWS)) && heads.length) {
    let best = heads[0];
    for (const one of heads) if (one.at > best.at || (one.at === best.at && one !== best && byId(one.own.at(one.all[one.i]).id, best.own.at(best.all[best.i]).id) < 0)) best = one;
    const n = best.all[best.i];
    if (pass) pass--; else items.push({ ...best.own.at(n), nth: numberOf(best.own, n) });
    if (++best.i < best.all.length) best.at = best.own.timeAt(best.all[best.i]); else heads.splice(heads.indexOf(best), 1);
  }
  const end = items.at(-1);
  return { items, total, ...(end && heads.length && { next: `${Date.parse(end.at)} ${end.id}` }) };
}

export function drillSums(pc: string, card?: string, after?: string, index = false): DrillSums {
  const stamps: Partial<Record<Result, number[]>> = {};
  const all: DrillSum = { n: 0, until: 0 }, results: DrillSums["results"] = {}, cards: DrillCard[] = [];
  for (const own of w.drills.of(pc)) {
    if (!own.length) continue;
    const seen = new Set<Result>();
    let newest: DrillRecord | undefined;
    for (const n of own.shown()) {
      const result = own.result(n), fresh = !seen.has(result);
      const r = !newest || fresh ? own.at(n) : undefined;
      newest ??= r;
      if (card && own.job.id !== card) break;
      if (index && !after && !card && all.n < INDEX_LIMIT) (stamps[result] ??= []).push(own.timeAt(n));
      seen.add(result);
      for (const sum of [all, results[result] ??= { n: 0, until: 0 }]) {
        sum.n++;
        if (r && (!sum.last || Date.parse(r.at) > Date.parse(sum.last))) sum.last = r.at;
        if (r) sum.until = Math.max(sum.until, finishedAt(r));
      }
    }
    if (newest) cards.push({ id: own.job.id, name: own.job.name, type: own.job.type, n: own.length, last: newest.id, at: newest.at });
  }
  return { all, results, ...(index && !after && !card && all.n <= INDEX_LIMIT && { stamps }), cards: pageById(cards, ({ id }) => id, after) };
}

export const drillMarks = (jobs: string[]): DrillMarks[] => jobs.flatMap((id): DrillMarks[] => {
  const own = w.drills.ownOf(id);
  if (!own?.length) return [];
  const items: DrillRecord[] = [], places: DrillMarks["places"] = {};
  for (const n of own.shown()) {
    const result = own.result(n), ends = !places[FIRST_PLACE] && (result === "ok" || result === "failed");
    if (items.length >= MARKS && places[FIRST_PLACE]) break;
    if (items.length < MARKS) items.push(own.at(n));
    if (ends) places[FIRST_PLACE] = { at: new Date(own.timeAt(n)).toISOString(), result };
  }
  return [{ id, n: own.length, items, places }];
});
// All of one card, the newest first: each is only made when it is asked for.
export function drillRows(id: string) {
  const own = w.drills.ownOf(id), all = own ? [...own.shown()] : [];
  return all.map((n, i) => ({ job: id, at: own!.timeAt(n), result: own!.result(n), row: (): Drill => ({ ...own!.at(n), nth: all.length - i }) }));
}
export const waiting = (pc: string) => [...w.drills.waits.keys()].filter((id) => (w.jobs.get(id)?.pc ?? "") === pc);

// One drill of a card: looked at, begun or stopped.
export function drillAnswer(id: string, what: string, query: URLSearchParams, body?: unknown): unknown {
  const job = w.jobs.get(id);
  if (!job) throw new Error("백업을 찾을 수 없음");
  if (!job.pc) throw new Error("가상 백업 카드에서는 안 됨");
  if (what === "ready") {
    const entry = pick(job, query.get("at") ?? undefined), scoped = query.has("place"), files = keptOf(job).map((e) => ({ at: e.at, name: fileOf(e.message)!, size: e.size, places: [FIRST_PLACE] }));
    if (!entry) return { files, dir: HOME, problem: "테스트할 백업 파일 없음" } satisfies DrillReady;
    const ready: DrillReady = { scoped, ...(scoped && { all: files, auto: FIRST_PLACE }), files: scoped ? files.filter((f) => f.at === entry.at) : files, file: entry.at, place: FIRST_PLACE, dir: HOME, free: roomOf(job) };
    return isLost(job) ? { ...ready, problem: lostText(job) } : { ...ready, packed: entry.size, need: needOf(job, entry), exact: !job.drive };
  }
  if (what === "remove") { w.drills.stop(id, "복원 테스트 제거로 중단"); change(id, { drill: undefined, drillRemoved: true }); }
  else if (what === "stop") w.drills.stop(id);
  else if (w.drills.live.has(id) || w.drills.waits.has(id)) throw new Error("이미 테스트 중이거나 차례를 기다리는 중");
  else if (!keptOf(job).length) throw new Error("테스트할 백업 파일 없음");
  else {
    change(id, { drillRemoved: undefined });
    w.drills.waits.set(id, (body as { at?: string } | undefined)?.at);
  }
  return { ok: true };
}
