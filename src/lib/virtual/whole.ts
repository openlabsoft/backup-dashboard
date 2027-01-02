import { type Page, PAGE, pageById } from "../pages";
import { sinceTime, windowOf } from "../record-pages";
import { type Asked, type Calendar, calendarOf, type CardSums, type Counted, type Day, FIT, fitsOff, joinDays, type Off, type One, type Part, type PastDay, type Past, type PastPage, type Statistics, statisticsOf } from "../plan-sums";
import { counts, sum } from "../month-count";
import { addOut, joinSum as join, lessSum as less, noSum, type Sum, type Why } from "../run-sums";
import { stepText } from "../steps";
import { turns } from "../turns";
import type { JobView, LogEntry } from "../types";
import { virtualEggs } from "./disks";
import { endOf } from "./cards";
import { type Crowd, crowdOf, did, idNumber, idOf, type Kind, membersOf, views } from "./crowd";
import { addCopies, noCopies } from "./copied";
import { copiedOf, leftOf, cardsOn, type Drawn, keptSize, logOf, w } from "./world";

// The calendar and the statistics of all virtual PCs that are shown together: the same answers as lists.ts gives of one of them. See crowd.ts for how.
type Viewed<T> = T & { views: Record<string, JobView> };

const partOf = (edges: number[], at: number) => { if (!(at >= edges[0]) || at >= edges[edges.length - 1]) return -1; let low = 0, high = edges.length - 1; while (high - low > 1) { const mid = (low + high) >> 1; if (edges[mid] <= at) low = mid; else high = mid; } return low; };
const SOME = 2000; // of many, before others may have their turn

// What is reckoned of a kind stays for as long as the same is asked.
const memos = new WeakMap<object, Map<string, unknown[]>>();
export function memo<T>(rule: object, key: string): T[] {
  let mine = memos.get(rule);
  if (!mine) memos.set(rule, mine = new Map());
  let its = mine.get(key);
  if (!its) { if (mine.size >= 12) mine.delete(mine.keys().next().value!); mine.set(key, its = []); }
  return its as T[];
}

// ---- The statistics

type Told = { spans: Sum[]; since: Sum[]; all: Sum; first: number; why: Map<string, Why> };
function toldOf(log: NonNullable<ReturnType<typeof logOf>>, edges: number[], since: number[]): Told {
  const sums = log.sumsAt([-Infinity, ...edges, ...since]), at = sums.slice(1, 1 + edges.length), why = new Map<string, Why>();
  if (edges.length > 1) log.reasons(edges[0], edges[edges.length - 1], (one, times) => addWhy(why, one, times));
  return { all: sums[0], spans: edges.slice(1).map((_, i) => less(at[i], at[i + 1])), since: sums.slice(1 + edges.length), first: log.length ? log.timeAt(log.length - 1) : Infinity, why };
}
function addWhy(all: Map<string, Why>, one: Pick<LogEntry, "message" | "step" | "stepNo" | "stepOf">, times: number) {
  const step = stepText(one as LogEntry), key = `${step}\n${one.message}`, had = all.get(key);
  if (had) had.n += times; else all.set(key, { key, step, message: one.message, n: times });
}
// How much the kept files of a card take that did more since it was made. The same for all that did as much of it.
function keptNow() {
  const { jobs } = w, rule = jobs.rule, seen = memo<Map<string, number>>(rule ?? jobs, "kept")[0] ??= new Map();
  return (n: number, kind: number) => {
    const ran = jobs.ranOf(n), model = rule!.modelOf(kind);
    if (!ran) return model.lite.kept;
    const key = `${kind} ${ran.stay} ${ran.runs.map((r) => (r.ok ? (r.gone ? "x" : "o") : "")).join("")}`;
    let size = seen.get(key);
    if (size === undefined) { if (seen.size > 50_000) seen.clear(); seen.set(key, size = rule!.liteAfter(n, model, ran, 0).kept); }
    return size;
  };
}

// from: the how manyth of the table of all cards. of: only that card, see lists.ts.
export function* statistics(off: string, { edges, since, from, take = PAGE }: { edges: number[]; since: number[]; from: number; take?: number }): Generator<void, Viewed<Statistics & { groups: [n: number, bad: number, many: number][]; away: Past3 }>> {
  const crowd = crowdOf(off), { jobs } = w, { rule } = jobs, spans = edges.slice(1).map(noSum), tiles = since.map(noSum), room = { size: 0, sure: true }, why = new Map<string, Why>(), inAll = noSum();
  const add = (told: Told, times: number) => { told.spans.forEach((one, i) => { join(spans[i], one, times); join(inAll, one, times); }); told.since.forEach((one, i) => join(tiles[i], one, times)); size += told.all.size * times; first = Math.min(first, told.first); for (const one of told.why.values()) { const had = why.get(one.key); if (had) had.n += one.n * times; else why.set(one.key, { ...one, n: one.n * times }); } };
  let size = 0, first = Infinity;
  const stored = noCopies(edges);
  const known = memo<Told>(rule ?? jobs, `stats ${edges} ${since}`);
  const groups: { bad: number; n: number; kind: number; more: number; many: number; id?: string }[] = []; // cards that did as much and failed as often
  const group = (n: number, ok: number, one: { kind: number; more: number; many: number; id?: string }) => groups.push({ n, bad: n - ok, ...one });
  for (const { kind, model, many } of crowd.kinds) {
    add(known[kind] ??= toldOf(model.log, edges, since), many);
    room.size += model.lite.kept * many;
    addCopies(stored, model.copied, edges, many);
    yield;
  }
  // What came since then.
  const lately = new Map<number, number>(); // cards with more in these spans: how many, and how many of them went well
  let k = 0;
  if (crowd.ran.length) {
    const kept = keptNow();
    for (const one of did(crowd)) {
      const { ok, off, why: nth } = endOf(one.how), kind = rule!.kindOf(one.n);
      if (!off) {
        const its: Sum = { ...noSum(), n: 1, ok: ok ? 1 : 0, size: ok ? w.sizeAfter!(one.n, one.nth) : 0, ms: ok ? one.took : 0, timed: ok && one.took > 0 ? 1 : 0 }, part = partOf(edges, one.at), out = ok && w.outAfter!(one.n, one.nth);
        if (out) addOut(its, out);
        size += its.size;
        since.forEach((from, i) => { if (one.at >= from) join(tiles[i], its); });
        if (part >= 0) { join(spans[part], its); join(inAll, its); lately.set(one.n, (lately.get(one.n) ?? 0) + 65536 + its.ok); if (!ok) addWhy(why, rule!.modelOf(kind).why[nth], 1); }
      }
      if (!(++k % SOME)) yield;
    }
    for (const { p, small } of crowd.ran) {
      for (let i = 0, n = p * rule!.cards; i < rule!.cards; i++, n++) if (small.has(i) && jobs.plain(idOf(n)) >= 0) { const kind = rule!.kindOf(n); room.size += kept(n, kind) - rule!.modelOf(kind).lite.kept; if (!(++k % 200)) yield; }
    }
  }
  // Copies that were deleted since.
  for (const { p, small } of crowd.ran) for (let i = 0; i < (small.copies?.length ?? 0); i++) {
    const n = p * rule!.cards + i, gone = small.copies![i];
    if (!gone || jobs.plain(idOf(n)) < 0) continue;
    const all = jobs.modelOf(n).copied;
    addCopies(stored, all, edges, -1);
    addCopies(stored, leftOf(all, gone), edges);
    if (!(++k % SOME)) yield;
  }
  const others = new Map<string, number>(), less = new Map<number, number>();
  for (const [n, more] of lately) { const kind = rule!.kindOf(n), key = `${kind} ${more}`; others.set(key, (others.get(key) ?? 0) + 1); less.set(kind, (less.get(kind) ?? 0) + 1); if (!(++k % SOME)) yield; }
  const sumOf = (told: Told) => { let n = 0, ok = 0; for (const one of told.spans) { n += one.n; ok += one.ok; } return { n, ok }; };
  for (const { kind, many } of crowd.kinds) { const { n, ok } = sumOf(known[kind]), rest = many - (less.get(kind) ?? 0); if (rest) group(n, ok, { kind, more: 0, many: rest }); }
  for (const [key, many] of others) { const [kind, more] = key.split(" ").map(Number), { n, ok } = sumOf(known[kind]); group(n + (more >> 16), ok + (more & 65535), { kind, more, many }); }
  for (const job of crowd.own) {
    const told = toldOf(logOf(job.id)!, edges, since), { n, ok } = sumOf(told);
    add(told, 1);
    addCopies(stored, copiedOf(job.id), edges);
    room.size += keptSize(job);
    group(n, ok, { kind: -1, more: 0, many: 1, id: job.id });
    yield;
  }
  // Of PCs that are away only the latest ones are known.
  const away = awayOf(crowd);
  if (away.jobs.length) {
    const all = statisticsOf({ edges, since });
    for (const job of away.jobs) all.add(job, job.log);
    const its = all.over();
    its.spans.forEach((one, i) => join(spans[i], one)); its.since.forEach((one, i) => join(tiles[i], one)); size += its.size; if (its.first !== null) first = Math.min(first, its.first); room.size += its.room.size; room.sure &&= its.room.sure;
    for (const one of its.why.items) { const had = why.get(one.key); if (had) had.n += one.n; else why.set(one.key, one); }
    for (const job of away.jobs) { const one = statisticsOf({ edges, since }); one.add(job, job.log); const { sum } = one.over().cards.items[0]; group(sum.n, sum.ok, { kind: -1, more: 0, many: 1, id: job.id }); }
  }
  // The table: the ones that fail the most stand first.
  groups.sort((a, b) => b.bad / (b.n || 1) - a.bad / (a.n || 1) || b.bad - a.bad || b.n - a.n || a.kind - b.kind);
  const ids: string[] = [], order: [number, number, number][] = [];
  let at = 0, rows = 0;
  for (const { n, bad, many } of groups) { rows += many; const end = order.at(-1); if (end && end[0] === n && end[1] === bad) end[2] += many; else order.push([n, bad, many]); }
  for (const { kind, more, many, id } of groups) {
    if (ids.length >= take) break;
    if (at + many <= from) { at += many; continue; }
    if (id) { ids.push(id); at++; continue; }
    for (const n of membersOf(crowd, kind)) {
      if ((lately.get(n) ?? 0) !== more) continue;
      if (at++ >= from) ids.push(idOf(n));
      if (ids.length >= take) break;
    }
    yield;
  }
  const off3 = new Set(away.jobs.map(({ id }) => id));
  const items = ids.map((id): CardSums => {
    const job = w.jobs.get(id)!, its = noSum();
    if (off3.has(id)) { const one = statisticsOf({ edges, since }); one.add(job, job.log); const { sum, room } = one.over().cards.items[0]; return { id, sum, room }; }
    for (const one of toldOf(logOf(id)!, edges, []).spans) join(its, one);
    return { id, sum: its, room: { size: keptSize(job), sure: true } };
  });
  return { spans, since: tiles, first: first === Infinity ? null : first, size, room, why: pageById([...why.values()], ({ key }) => key), cards: { items, total: rows }, groups: order, away: away.told, outSince: 0, stored, storedSince: 0, views: views(ids) };
}
export function* reasons(off: string, from: number, to: number, after?: string): Generator<void, Page<Why>> {
  const crowd = crowdOf(off), { rule } = w.jobs, all = new Map<string, Why>();
  for (const { model, many } of crowd.kinds) { model.log.reasons(from, to, (one, times) => addWhy(all, one, times * many)); yield; }
  for (const job of crowd.own) logOf(job.id)!.reasons(from, to, (one, times) => addWhy(all, one, times));
  let k = 0;
  for (const one of did(crowd)) { const { ok, off, why } = endOf(one.how); if (!ok && !off && one.at >= from && one.at < to) addWhy(all, rule!.modelOf(rule!.kindOf(one.n)).why[why], 1); if (!(++k % SOME)) yield; }
  for (const { log } of awayOf(crowd).jobs) for (const e of log) if (!e.ok && !e.cancelled && Date.parse(e.at) >= from && Date.parse(e.at) < to) addWhy(all, e, 1);
  return pageById([...all.values()], ({ key }) => key, after);
}

// The cards of PCs that cannot be asked, and which of them are told of by name.
type Past3 = { total: number; items: Pick<JobView, "id" | "name" | "type" | "pc">[] };
function awayOf(crowd: Crowd): { jobs: Drawn[]; told: Past3 } {
  const jobs = crowd.away.flatMap(({ id }) => cardsOn(id));
  return { jobs, told: { total: jobs.length, items: jobs.slice(0, PAGE).map(({ id, name, type, pc }) => ({ id, name, type, pc })) } };
}

// ---- The calendar

const early = (a: One, b: One) => Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const place = (id: string) => String(idNumber(id)).padStart(9, "0");
// ranked: of those at the same moment the ones that run stand first, then those that wait.
const RANK = { running: 1, queued: 2, next: 3, ok: 3, failed: 3 };
const oneOf = (id: string, at: number, state: One["state"], entry?: LogEntry, ranked = false): One => ({ id: `${ranked ? RANK[state] : ""}${place(id)} ${id} ${entry ? entry.at : state === "next" ? at : state}`, job: id, at: new Date(at).toISOString(), state, ...(entry && { entry }) });
const plus = (day: Day, state: One["state"], many: number) => { day.n += many; day[state] = (day[state] ?? 0) + many; };
const few = (day: Day, one: One, most = FIT) => { if (day.first.length === most && early(day.first[most - 1], one) <= 0) return; day.first.push(one); day.first.sort(early); if (day.first.length > most) day.first.pop(); };
const FEW = 3; // of the latest, that say from when on the plan goes on: as in lists.ts

// How many a card has by its plan within each of these spans, done and still to come.
function planOf(job: JobView, spans: Asked["spans"], now: number, until: number, log = logOf(job.id)!): Counted[] {
  const some = log.added.length + FEW, latest = counts(job, log.latest(some), turns(job, now, until));
  return spans.map(([from, to]) => { const { done, left } = sum(latest, from, to); return { done: done + Math.max(0, log.since(from) - Math.max(some, log.since(to))), left }; });
}
// plan: only what is still to come, with so many of each day.
export function* calendar(off: string, { edges, spans, until, brief = false, first = 0 }: Asked, plan = 0): Generator<void, Viewed<Calendar>> {
  const most = plan || FIT, crowd = crowdOf(off), { jobs } = w, { rule } = jobs, now = Date.now(), days = edges.slice(1).map((): Day => ({ n: 0, ended: 0, bad: 0, first: [] })), sums = spans.map((): Counted => ({ done: 0, left: 0 }));
  // What stands in the days of one kind. last: the last one of its day.
  type Lines = { log: { day: number; at: number; ok: boolean; n: number; last: boolean }[]; next: { day: number; at: number }[]; plan: Counted[] };
  const known = memo<Lines>(rule ?? jobs, `calendar ${plan > 0} ${edges} ${spans} ${until} ${new Date(now).toDateString()} ${Math.floor(now / 1_800_000)}`);
  const nextOf = (job: JobView) => turns(job, now, until).flatMap(({ at, state }) => { const day = partOf(edges, at); return state === "next" && day >= 0 ? [{ day, at }] : []; });
  const linesOf = ({ kind, model }: Kind): Lines => {
    const job = rule!.dress(kindFirst(kind), model), log: Lines["log"] = [];
    if (edges.length > 1 && !plan) for (let n = model.log.since(edges[edges.length - 1]), end = model.log.since(edges[0]); n < end; n++) { const { at, ok } = model.log.brief(n), day = partOf(edges, at); if (day >= 0) log.push({ day, at, ok, n, last: log.at(-1)?.day !== day }); }
    return { log, next: edges.length > 1 ? nextOf(job) : [], plan: spans.length ? planOf(job, spans, now, until, model.log) : [] };
  };
  const kindFirst = (kind: number) => (rule!.kinds > 1320 ? Math.floor(kind / 5) : kind);
  const chance = edges.slice(1).map((): { at: number; kind: number; n: number }[] => []); // of each day the first ones, by their kind
  const maybe = (day: number, at: number, kind: number, n: number) => { const all = chance[day]; if (all.length >= most * 4 && all[all.length - 1].at < at) return; all.push({ at, kind, n }); all.sort((a, b) => a.at - b.at); if (all.length > most * 8) all.length = most * 8; };
  for (const its of crowd.kinds) {
    const { log, next, plan } = known[its.kind] ??= linesOf(its), { many, kind } = its;
    for (const { day, at, ok, n, last } of log) { const d = days[day]; plus(d, ok ? "ok" : "failed", many); if (last) { d.ended += many; if (!ok) d.bad += many; } if (!brief) maybe(day, at, kind, n); }
    for (const { day, at } of next) { plus(days[day], "next", many); if (!brief) maybe(day, at, kind, -1); }
    plan.forEach(({ done, left }, i) => { sums[i].done += done * many; sums[i].left += left * many; });
    yield;
  }
  // What many did since then: it stands in its day, and what comes next can be on another one.
  let k = 0;
  if (crowd.ran.length) {
    const ended = new Map<number, { day: number; ok: boolean; at: number }>(), moved = new Map<string, { next: Lines["next"]; plan: Counted[] }>();
    const over = (n: number) => {
      const { day, ok, at } = ended.get(n)!, kind = rule!.kindOf(n), before = known[kind].log.find((one) => one.day === day);
      if (!before) { days[day].ended++; if (!ok) days[day].bad++; } else if (at >= before.at && before.ok !== ok) days[day].bad += ok ? -1 : 1;
    };
    for (const one of did(crowd)) {
      const { ok, off } = endOf(one.how), day = partOf(edges, one.at);
      if (!off && day >= 0 && !plan) {
        plus(days[day], ok ? "ok" : "failed", 1);
        const had = ended.get(one.n);
        if (had && had.day !== day) over(one.n);
        ended.set(one.n, { day, ok, at: one.at });
        if (!brief && (days[day].first.length < FIT || Date.parse(days[day].first[FIT - 1].at) >= one.at)) few(days[day], oneOf(idOf(one.n), one.at, ok ? "ok" : "failed", logOf(idOf(one.n))!.added.find((e) => Date.parse(e.at) === one.at)));
      }
      if (!(++k % SOME)) yield;
    }
    for (const n of ended.keys()) { over(n); if (!(++k % SOME)) yield; }
    for (const { p, small } of crowd.ran) for (let i = 0; i < rule!.cards; i++) {
      const n = p * rule!.cards + i;
      if (small.newest(i) < 0 || jobs.plain(idOf(n)) < 0) continue;
      const kind = rule!.kindOf(n), ran = jobs.ranOf(n)!, base = known[kind], [h, m] = rule!.modelOf(kind).job.time!.split(":").map(Number);
      const key = `${kind} ${ran.runs.map((r) => { const d = new Date(r.at); return `${d.toDateString()}${d.getHours() * 60 + d.getMinutes() < h * 60 + m}${r.ok}${r.off}`; }).join()}`;
      let its = moved.get(key);
      if (!its) { const job = jobs.bare(n); moved.set(key, its = { next: edges.length > 1 ? nextOf(job) : [], plan: spans.length ? planOf(job, spans, now, until) : [] }); }
      for (const { day } of base.next) plus(days[day], "next", -1);
      for (const { day } of its.next) plus(days[day], "next", 1);
      its.plan.forEach(({ done, left }, i) => { sums[i].done += done - base.plan[i].done; sums[i].left += left - base.plan[i].left; });
      if (!(++k % 200)) yield;
    }
  }
  // What runs and what waits stands at this moment.
  const today = partOf(edges, now), { running, queued } = busyOf(crowd);
  if (today >= 0) {
    if (running.length) plus(days[today], "running", running.length);
    if (queued) plus(days[today], "queued", queued);
    if (!brief) { for (const id of running.slice(0, most)) few(days[today], oneOf(id, now, "running", undefined, plan > 0), most); let some = 0; for (const id of queue(crowd)) { few(days[today], oneOf(id, now, "queued", undefined, plan > 0), most); if (++some >= most) break; } }
  }
  const all = calendarOf({ edges, spans, until, brief });
  const ours = (job: JobView) => { for (const { at, state } of turns(job, now, until)) { const day = partOf(edges, at); if (day < 0) continue; plus(days[day], state, 1); few(days[day], oneOf(job.id, at, state, undefined, true), most); } };
  if (plan) for (const job of [...crowd.own, ...awayOf(crowd).jobs]) ours(jobs.busy.has(job.id) ? { ...job, status: "ok" } : job);
  else for (const job of crowd.own) { const log = logOf(job.id)!; all.add(jobs.busy.has(job.id) ? { ...job, status: "ok" } : job, edges.length > 1 ? log.between(edges[0], edges[edges.length - 1]) : []); if (spans.length) planOf(job, spans, now, until).forEach(({ done, left }, i) => { sums[i].done += done; sums[i].left += left; }); yield; }
  if (!plan) for (const job of awayOf(crowd).jobs) { all.add(job, job.log); if (spans.length) { const latest = counts(job, job.log, turns(job, now, until)); spans.forEach(([from, to], i) => { const { done, left } = sum(latest, from, to); sums[i].done += done; sums[i].left += left; }); } }
  const own = all.over(), whole: Day[] = [];
  for (let from = 0; ;) { const part = from ? all.over({ first: from }) : own; whole.push(...part.days); if (part.next === undefined) break; from = part.next; }
  days.forEach((day, i) => {
    let left = most;
    for (const { at, kind, n } of chance[i]) {
      let some = 0;
      for (const m of membersOf(crowd, kind)) { const id = idOf(m); if (n < 0 && jobs.ranOf(m) && Date.parse(jobs.bare(m).next ?? "") !== at) continue; few(day, oneOf(id, at, n < 0 ? "next" : jobs.modelOf(m).log.brief(n).ok ? "ok" : "failed", n < 0 ? undefined : jobs.modelOf(m).log.at(n), plan > 0), most); if (++some >= most) break; }
      if ((left -= some) <= -most * 4) break;
    }
  });
  const joined = plan ? days : days.map((day, i) => joinDays([day, whole[i] ?? { n: 0, ended: 0, bad: 0, first: [] }]));
  return { days: joined.slice(first), sums, cards: { items: [], total: 0 }, views: views(joined.slice(first).flatMap((day) => day.first.map((one) => one.job))) };
}
// The same for some of the cards by themselves, in the order in which they are listed.
export function calendarRows(off: string, from: number, { spans, until }: Pick<Asked, "spans" | "until">, take = PAGE) {
  const now = Date.now(), crowd = crowdOf(off), away = new Set(crowd.away.map(({ id }) => id)), ids = idsAt(crowd, from, take);
  const items = ids.map((id) => { const job = w.jobs.get(id)!; return { id, sums: away.has(job.pc ?? "") ? spans.map(([from, to]) => { const { done, left } = sum(counts(job, job.log, turns(job, now, until)), from, to); return { done, left }; }) : planOf(job, spans, now, until) }; });
  return { items, total: totalOf(crowd), views: views(ids) };
}
const shownPcs = ({ pcs, away, none }: Crowd) => { const on = new Set([...pcs, ...away].map(({ id }) => id)); return [...w.pcs.filter(({ id }) => on.has(id)).map(({ id }) => id), ...(none ? [""] : [])]; };
export const totalOf = (crowd: Crowd) => shownPcs(crowd).reduce((n, pc) => n + w.jobs.on(pc), 0);
// So many cards from the how manyth on, in the order of the PCs.
export function idsAt(crowd: Crowd, from: number, most: number): string[] {
  const ids: string[] = [];
  let at = 0;
  for (const pc of shownPcs(crowd)) {
    const many = w.jobs.on(pc);
    if (at + many > from) for (const id of w.jobs.ids(pc)) { if (at++ >= from) ids.push(id); if (ids.length >= most) return ids; } else at += many;
  }
  return ids;
}

// ---- What runs and what waits

export function busyOf(crowd: Crowd) {
  const { jobs } = w, running: string[] = [], on = new Set([...crowd.pcs.map(({ id }) => id), ...(crowd.none ? [""] : [])]);
  let queued = 0;
  for (const [pc, line] of w.lines) {
    if (!on.has(pc)) continue;
    if (line.now) running.push(line.now);
    queued += line.some.size;
    const p = jobs.pcNumber(pc);
    if (p < 0) continue;
    const { cards } = jobs.rule!, gone = jobs.goneOn(p), own = jobs.owned(pc);
    const inLine = (i: number) => { const id = idOf(p * cards + i); return !gone?.has(p * cards + i) && !own.has(id) && !line.skip.has(id) && !line.some.has(id) && line.now !== id; };
    if (!gone?.size && !own.size && !line.skip.size && !line.some.size) queued += Math.max(0, cards - line.all) + Math.max(0, line.to - line.lo);
    else { for (let i = line.lo; i < line.to; i++) if (inLine(i)) queued++; for (let i = Math.max(line.all, line.to); i < cards; i++) if (inLine(i)) queued++; }
  }
  return { running, queued };
}
// Those that wait, in the order of the PCs and their cards. after: only what comes after that one.
export function* queue(crowd: Crowd, after = -1): Generator<string> {
  const { jobs } = w;
  for (const pc of shownPcs(crowd)) {
    const line = w.lines.get(pc);
    if (!line) continue;
    const p = jobs.pcNumber(pc);
    if (p >= 0 && after >= (p + 1) * jobs.rule!.cards && !line.some.size) continue;
    for (const id of jobs.ids(pc)) if (idNumber(id) > after && line.now !== id && (jobs.busy.has(id) || (jobs.plain(id) >= 0 && jobs.waits(idNumber(id))))) yield id;
  }
}

// ---- One day of it

// Every backup between two times, the first one first. now: what the page took for this moment when it asked the first time, so that what waits stays where it is.
export function* calendarDay(off: string, { from, to, until, now, only, after, most = PAGE, probe }: { from: number; to: number; until: number; now: number; only?: "plan"; after?: string; most?: number; probe?: Probe }): Generator<void, Viewed<Page<One>>> {
  const crowd = crowdOf(off), { jobs } = w, { rule } = jobs, [, time, last] = /^(-?\d+) ([\s\S]+)$/.exec(after ?? "") ?? [], since = last === undefined ? -Infinity : Number(time), items: One[] = [];
  const comes = (one: One) => { const at = Date.parse(one.at); return at > since || (at === since && one.id > last); };
  let total = 0, k = 0;
  const single: One[] = []; // of cards that are kept, and what came since
  const take = (one: One) => { total++; if (probe) return void probe.ats.push(Date.parse(one.at)); if (comes(one)) single.push(one); if (single.length > 4 * most) { single.sort(early); single.length = most + 1; } };
  const inside = (at: number) => at >= from && at < to;
  const begins = Number(last?.split(" ")[0].slice(only ? 1 : 0) ?? 0), rank = only ? Number(last?.[0] ?? 0) : 0;
  const ones = (job: JobView, log: LogEntry[]) => { for (const e of log) if (!only && !e.cancelled && inside(Date.parse(e.at))) take(oneOf(job.id, Date.parse(e.at), e.ok ? "ok" : "failed", e)); for (const { at, state } of turns(job, now, until)) if (inside(at)) take(oneOf(job.id, at, state, undefined, !!only)); };
  for (const job of crowd.own) { ones(job, only ? [] : logOf(job.id)!.between(from, to)); yield; }
  for (const job of awayOf(crowd).jobs) ones(job, job.log);
  const { running, queued } = busyOf(crowd), kept = new Set(crowd.own.map(({ id }) => id));
  if (inside(now)) for (const id of running) if (!kept.has(id)) take(oneOf(id, now, "running", undefined, !!only));
  const others = new Map<number, number>(); // whose next one is another than that of its kind
  for (const { p, small } of crowd.ran) for (let i = 0; i < rule!.cards; i++) {
    const n = p * rule!.cards + i;
    if (small.newest(i) < 0 || jobs.plain(idOf(n)) < 0) continue;
    const kind = rule!.kindOf(n), at = nextAfter(rule!.modelOf(kind).job.time!, small.at[small.newest(i)] + small.took[small.newest(i)]);
    if (at !== Date.parse(rule!.modelOf(kind).job.next!)) others.set(n, at);
    if (!(++k % SOME)) yield;
  }
  if (!only) for (const one of did(crowd)) { const { ok, off } = endOf(one.how); if (!off && inside(one.at)) { const its = { id: `${place(idOf(one.n))} ${idOf(one.n)} ${new Date(one.at).toISOString()}`, job: idOf(one.n), at: new Date(one.at).toISOString(), state: ok ? "ok" as const : "failed" as const }; take(its); } if (!(++k % SOME)) yield; }
  // What the kinds have that day, by the time.
  const heads: Head[] = [], next = new Map<string, Head>();
  for (const { kind, model, many } of crowd.kinds) {
    if (!only) for (let n = model.log.since(to), end = model.log.since(from); n < end; n++) { heads.push({ at: model.log.timeAt(n), kind, n, many }); total += many; }
    for (const { at, state } of turns({ ...model.job, status: "ok" }, now, until)) if (state === "next" && inside(at)) { const head = { at, kind, n: -1, many }; heads.push(head); next.set(`${kind} ${at}`, head); total += many; }
    yield;
  }
  for (const [n, other] of others) { const kind = rule!.kindOf(n), model = rule!.modelOf(kind); for (const { at } of turns({ ...model.job, status: "ok" }, now, until)) if (inside(at)) { total--; const head = next.get(`${kind} ${at}`); if (head) head.many--; } for (const { at } of turns({ ...model.job, status: "ok", next: new Date(other).toISOString() }, now, until)) if (inside(at)) take(oneOf(idOf(n), at, "next", undefined, !!only)); if (!(++k % 200)) yield; }
  if (inside(now)) { const many = queued - crowd.own.filter(({ status }) => status === "queued").length; total += many; heads.push({ at: now, kind: -1, n: 0, many }); }
  heads.sort((a, b) => a.at - b.at);
  if (probe) { probe.heads = heads; return { items: [], total, views: {} }; }
  for (let i = 0; i < heads.length && items.length <= most;) {
    const { at } = heads[i], same: One[] = [], begin = at === since ? begins : 0;
    let end = i;
    for (; end < heads.length && heads[end].at === at; end++) {
      if (at < since || (at === since && last === LAST) || (at === since && only && rank === 3 && heads[end].kind < 0)) continue;
      const { kind, n } = heads[end];
      let some = 0;
      if (kind < 0) { for (const id of queue(crowd, at === since && only && rank === 1 ? -1 : begin - 1)) { if (kept.has(id)) continue; const one = oneOf(id, at, "queued", undefined, !!only); if (comes(one)) { same.push(one); if (++some > most) break; if (!(some % 200)) yield; } } continue; }
      const model = rule!.modelOf(kind);
      for (const m of membersOf(crowd, kind, at === since && only && rank < 3 ? 0 : begin)) { if (n < 0 && others.has(m)) continue; const one = n < 0 ? oneOf(idOf(m), at, "next", undefined, !!only) : oneOf(idOf(m), at, model.log.brief(n).ok ? "ok" : "failed", model.log.at(n)); if (comes(one)) { same.push(one); if (++some > most) break; if (!(some % 200)) yield; } }
      yield;
    }
    items.push(...same.sort(early));
    i = end;
  }
  const all = [...items, ...single].sort(early), page = all.slice(0, most), end = page.at(-1);
  for (const one of page.slice(-PAGE)) if (!one.entry && (one.state === "ok" || one.state === "failed")) one.entry = logOf(one.job)!.added.find((e) => e.at === one.at);
  return { items: page, total, ...(end && all.length > most && { next: `${Date.parse(end.at)} ${end.id}` }), views: views(page.slice(-PAGE).map(({ job }) => job)) };
}
type Head = { at: number; kind: number; n: number; many: number };
type Probe = { ats: number[]; heads: Head[] };
const LAST = "\uffff"; // comes after every id
// So many of a day from the how manyth on. counts: how many come before some times.
export function* dayPart(off: string, day: { from: number; to: number; until: number; now: number; only?: "plan" }, part: Part): Generator<void, Viewed<Page<One> & { counts: number[] }>> {
  const { skip, limit, times } = windowOf(part), probe: Probe = { ats: [], heads: [] }, { total } = yield* calendarDay(off, { ...day, probe });
  const own = Float64Array.from(probe.ats).sort(), sums = [0], { heads } = probe;
  for (const { many } of heads) sums.push(sums[sums.length - 1] + many);
  const lower = (length: number, timeAt: (i: number) => number, at: number) => { let low = 0, high = length; while (low < high) { const mid = (low + high) >> 1; if (timeAt(mid) < at) low = mid + 1; else high = mid; } return low; };
  const before = (at: number) => lower(own.length, (i) => own[i], at) + sums[lower(heads.length, (i) => heads[i].at, at)], counts = times.map(before);
  if (!limit || skip >= total) return { items: [], total, counts, views: {} };
  // The last moment before which there are not more than these.
  let low = day.from, high = day.to;
  while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (before(mid) <= skip) low = mid; else high = mid; }
  const pass = skip - before(low), { items } = yield* calendarDay(off, { ...day, after: `${low - 1} ${LAST}`, most: pass + limit }), page = items.slice(pass);
  return { items: page, total, counts, views: views(page.map(({ job }) => job)) };
}
const nextAfter = (time: string, now: number) => { const [h, m] = time.split(":").map(Number), at = new Date(now); at.setHours(h, m, 0, 0); if (at.getTime() < now) at.setDate(at.getDate() + 1); return at.getTime(); };

// ---- What was backed up on each day

const DAY = 86_400_000;
export function* pastDays(off: string, dayName: (at: number) => string, after?: string): Generator<void, Page<PastDay>> {
  const crowd = crowdOf(off), days = new Map<string, PastDay>(), names = new Map<number, string>(), last = after ? Number(after.split(" ")[0]) : undefined, to = last === undefined ? Infinity : last + 2 * DAY;
  const nameOf = (at: number) => { const minute = Math.floor(at / 60_000); let name = names.get(minute); if (!name) names.set(minute, name = dayName(at)); return name; };
  const add = (at: number, which: "ok" | "bad" | "off", many: number) => {
    const id = nameOf(at);
    let day = days.get(id);
    if (!day) days.set(id, day = { id, at: `${id}T00:00:00Z`, newest: new Date(at).toISOString(), ok: 0, bad: 0, off: 0 });
    if (at > Date.parse(day.newest)) day.newest = new Date(at).toISOString();
    day[which] += many;
  };
  let newest = -Infinity, k = 0, oldest = Infinity;
  const logs = [...crowd.kinds.map(({ model, many }) => ({ log: model.log, many })), ...crowd.own.map(({ id }) => ({ log: logOf(id)!, many: 1 }))].filter(({ log }) => log.length);
  for (const { log } of logs) { const n = log.since(to); if (n < log.length) newest = Math.max(newest, log.timeAt(n)); oldest = Math.min(oldest, log.timeAt(log.length - 1)); }
  for (const one of did(crowd)) if (one.at < to) newest = Math.max(newest, one.at);
  const from = newest - (PAGE + 5) * DAY;
  for (const { log, many } of logs) { for (let n = log.since(to), end = log.since(from); n < end; n++) { const { at, ok, off } = log.brief(n); add(at, ok ? "ok" : off ? "off" : "bad", many); } yield; }
  for (const one of did(crowd)) { if (one.at >= from && one.at < to) { const { ok, off } = endOf(one.how); add(one.at, ok ? "ok" : off ? "off" : "bad", 1); } if (!(++k % SOME)) yield; }
  for (const { log } of awayOf(crowd).jobs) for (const e of log) { const at = Date.parse(e.at); if (at >= from && at < to) add(at, e.ok ? "ok" : e.cancelled ? "off" : "bad", 1); }
  const all = [...days.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).filter((day) => last === undefined || Date.parse(day.at) < last), whole = oldest < from ? all.slice(0, -1) : all, items = whole.slice(0, PAGE), end = items.at(-1);
  return { items, total: whole.length, ...(end && (oldest < from || whole.length > PAGE) && { next: `${Date.parse(end.at)} ${end.id}` }) };
}
// Every backup between two times, the newest first. off: only those that were cancelled, or all but those.
// Where the page begins that starts with the how manyth one: with what is before that moment, without so many. need: so many have to be looked for.
function* nthOf(crowd: Crowd, from: number, to: number, off: Off, part: Part) {
  const { skip, limit, times } = windowOf(part), ats: number[] = [], fits = (e: LogEntry) => { const at = Date.parse(e.at); return at >= from && at < to && fitsOff(!e.ok && !!e.cancelled, off); };
  let k = 0;
  for (const { id } of crowd.own) for (const e of logOf(id)!.between(from, to)) if (fits(e)) ats.push(Date.parse(e.at));
  for (const job of awayOf(crowd).jobs) for (const e of job.log) if (fits(e)) ats.push(Date.parse(e.at));
  for (const one of did(crowd)) { if (one.at >= from && one.at < to && fitsOff(endOf(one.how).off, off)) ats.push(one.at); if (!(++k % SOME)) yield; }
  const own = Float64Array.from(ats).sort().reverse(), heads: { at: number; many: number }[] = [];
  if (off !== true) for (const { model, many } of crowd.kinds) { for (let n = model.log.since(to), end = model.log.since(from); n < end; n++) heads.push({ at: model.log.timeAt(n), many }); yield; }
  heads.sort((a, b) => b.at - a.at);
  const sums = [0];
  for (const { many } of heads) sums.push(sums[sums.length - 1] + many);
  const since = (at: number) => sinceTime(own.length, (i) => own[i], at) + sums[sinceTime(heads.length, (i) => heads[i].at, at)], total = own.length + sums[heads.length], counts = times.map(since);
  if (!limit || skip >= total) return { total, counts, need: 0, pass: 0, before: Infinity };
  let low = from - 1, high = to;
  while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (since(mid) > skip) low = mid; else high = mid; }
  const pass = skip - since(high);
  return { total, counts, need: pass + limit, pass, before: high };
}
export function* past(pcs: string, from: number, to: number, off: Off, after?: string, part?: Part): Generator<void, Viewed<PastPage>> {
  const crowd = crowdOf(pcs), { rule } = w.jobs, nth = part?.start === undefined ? undefined : yield* nthOf(crowd, from, to, off, part);
  if (nth && !nth.need) return { items: [], total: nth.total, counts: nth.counts, views: {} };
  const [, time, last] = /^(-?\d+) ([\s\S]+)$/.exec(after ?? "") ?? [], before = nth ? nth.before : last === undefined ? Infinity : Number(time), most = nth?.need ?? PAGE;
  const late = (a: Past, b: Past) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? -1 : 1), pastOne = (id: string, entry: LogEntry): Past => ({ id: `${place(id)} ${id} ${entry.at}`, job: id, at: entry.at, entry });
  const comes = (one: Past) => { const at = Date.parse(one.at); return at < before || (at === before && last !== undefined && one.id > last); };
  let total = 0, k = 0;
  const single: Past[] = [], fits = (e: LogEntry) => { const at = Date.parse(e.at); return at >= from && at < to && fitsOff(!e.ok && !!e.cancelled, off); };
  const take = (one: Past) => { total++; if (comes(one)) single.push(one); if (single.length > 4 * most) { single.sort(late); single.length = most + 1; } };
  for (const { id } of crowd.own) for (const e of logOf(id)!.between(from, to)) if (fits(e)) take(pastOne(id, e));
  for (const job of awayOf(crowd).jobs) for (const e of job.log) if (fits(e)) take(pastOne(job.id, e));
  for (const one of did(crowd)) { if (one.at >= from && one.at < to && fitsOff(endOf(one.how).off, off)) take({ id: `${place(idOf(one.n))} ${idOf(one.n)} ${new Date(one.at).toISOString()}`, job: idOf(one.n), at: new Date(one.at).toISOString(), entry: undefined as never }); if (!(++k % SOME)) yield; }
  const heads: { at: number; kind: number; n: number }[] = [], items: Past[] = [];
  if (off !== true) for (const { kind, model, many } of crowd.kinds) { for (let n = model.log.since(to), end = model.log.since(from); n < end; n++) { heads.push({ at: model.log.timeAt(n), kind, n }); total += many; } yield; }
  heads.sort((a, b) => b.at - a.at);
  for (let i = 0; i < heads.length && items.length <= most;) {
    const { at } = heads[i], same: Past[] = [], begin = at === before && last !== undefined ? Number(last.split(" ")[0]) : 0;
    let end = i;
    for (; end < heads.length && heads[end].at === at; end++) {
      if (at > before || (nth && at === before)) continue;
      const { kind, n } = heads[end], entry = rule!.modelOf(kind).log.at(n);
      let some = 0;
      for (const m of membersOf(crowd, kind, begin)) { const one = pastOne(idOf(m), entry); if (comes(one)) { same.push(one); if (++some > most) break; } }
    }
    items.push(...same.sort(late));
    i = end;
    yield;
  }
  const all = [...items, ...single].sort(late), page = all.slice(nth?.pass ?? 0, most), end = page.at(-1);
  for (const one of page) one.entry ??= logOf(one.job)!.added.find((e) => e.at === one.at)!;
  if (nth && !off) virtualEggs(page);
  if (nth) return { items: page, total, counts: nth.counts, views: views(page.map(({ job }) => job)) };
  return { items: page, total, ...(end && all.length > PAGE && { next: `${Date.parse(end.at)} ${end.id}` }), views: views(page.map(({ job }) => job)) };
}
