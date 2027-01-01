import { type Drill, type DrillPage, type DrillQuery, type DrillSum, type DrillSums, TEST_ROWS } from "../drill-lists";
import { PAGE } from "../pages";
import { sinceTime, windowOf } from "../record-pages";
import { nextDrill } from "../schedule";
import { finishedAt } from "../test-selection";
import type { DrillRecord, JobView } from "../types";
import { type Crowd, crowdOf, idNumber, idOf, membersOf, views } from "./crowd";
import type { Own } from "./drills";
import { OURS } from "../virtual-id";
import { shown, w } from "./world";

// The restore drills of all virtual PCs that are shown together: the same answers as drills.ts gives of one of them. See crowd.ts for how.
type Some = { own: Own; kind: number; many: number; crowd: Crowd }; // those of all cards of a kind, or, with -1, of one card
// Where the records of all cards of a PC were taken away, the PCs of the same sort are looked at by themselves.
function sortsOf(off: string): { hidden: string[]; crowd: Crowd }[] {
  const { drills, jobs } = w, whole = crowdOf(off), sorts = new Map<string, Set<string>>();
  for (const [pc, which] of drills.hides) if (jobs.pcNumber(pc) >= 0) { const key = [...which].sort().join(); sorts.set(key, (sorts.get(key) ?? new Set()).add(pc)); }
  if (!sorts.size) return [{ hidden: [], crowd: whole }];
  const without = (pcs: Iterable<string>) => crowdOf([off, ...[...pcs].map((pc) => pc.slice(OURS.length + 3))].filter(Boolean).join());
  return [{ hidden: [], crowd: without(drills.hides.keys()) }, ...[...sorts].map(([key, pcs]) => ({ hidden: key.split(","), crowd: without(whole.pcs.map(({ id }) => id).filter((pc) => !pcs.has(pc))) }))];
}
const leftOf = (own: Own | undefined, job: JobView, hidden: string[]) => { if (!own || !hidden.length) return own; const its = own.with(job); for (const result of hidden) its.hide(result); return its; };
export function* testsOf(off: string, card?: string): Generator<Some> {
  const { drills, jobs } = w, whole = crowdOf(off);
  if (card) { const own = drills.ownOf(card); if (own) yield { own, kind: -1, many: 1, crowd: whole }; return; }
  for (const { hidden, crowd } of sortsOf(off)) for (const { kind, model, many } of crowd.kinds) { const own = leftOf(model.own, model.job, hidden); if (own?.length) yield { own, kind, many, crowd }; }
  const on = new Set([...whole.pcs, ...whole.away].map(({ id }) => id));
  for (const own of drills.by.values()) if (own.length && (own.job.pc ? on.has(own.job.pc) : whole.none)) yield { own, kind: -1, many: 1, crowd: whole };
  // Of PCs that are away the records are here all the same.
  if (whole.away.length) for (const { id } of whole.away) for (const its of jobs.ids(id)) { if (drills.by.has(its)) continue; const own = drills.ownOf(its); if (own?.length) yield { own, kind: -1, many: 1, crowd: whole }; }
}

type Told = { all: DrillSum; results: DrillSums["results"]; newest?: DrillRecord };
function toldOf(own: Own): Told {
  const its: Told = { all: { n: 0, until: 0 }, results: {} };
  for (const n of own.shown()) {
    const result = own.result(n), fresh = !its.results[result], r = fresh || !its.newest ? own.at(n) : undefined;
    its.newest ??= r;
    for (const sum of [its.all, its.results[result] ??= { n: 0, until: 0 }]) {
      sum.n++;
      if (r && (!sum.last || Date.parse(r.at) > Date.parse(sum.last))) sum.last = r.at;
      if (r) sum.until = Math.max(sum.until, finishedAt(r));
    }
  }
  return its;
}
// The same for as long as nothing comes to them or goes: all cards of a kind have the very same.
const told = new WeakMap<object, Told>();
const known = (own: Own) => { let its = told.get(own.mark); if (!its) told.set(own.mark, its = toldOf(own)); return its; };

export function* sums(off: string, card?: string): Generator<void, Pick<DrillSums, "all" | "results"> & { cards: number; waits: string[]; running?: string; soon: number | null }> {
  const all: DrillSum = { n: 0, until: 0 }, results: DrillSums["results"] = {}, crowd = crowdOf(off), on = new Set(crowd.pcs.map(({ id }) => id));
  const add = (to: DrillSum, one: DrillSum, many: number) => { to.n += one.n * many; to.until = Math.max(to.until, one.until); if (one.last && (!to.last || Date.parse(one.last) > Date.parse(to.last))) to.last = one.last; };
  let cards = 0;
  for (const { own, many } of testsOf(off, card)) {
    const its = known(own);
    add(all, its.all, many);
    for (const [which, one] of Object.entries(its.results) as [keyof typeof results, DrillSum][]) add(results[which] ??= { n: 0, until: 0 }, one, many);
    cards += many;
    yield;
  }
  let soon: number | null = null;
  const next = (job: JobView) => { if (!job.drill || job.draft || job.method === "sync") return; const at = job.drillNext ?? nextDrill(job, { drill: job.drilled ?? undefined }); if (at !== null && Number.isFinite(at) && (soon === null || at < soon)) soon = at; };
  if (card) { const job = w.jobs.get(card); if (job) next(job); } else { for (const { model } of crowd.kinds) next(model.job); for (const job of crowd.own) next(job); }
  const here = (id: string) => on.has(w.jobs.get(id)?.pc ?? "");
  return { all, results, cards, waits: [...w.drills.waits.keys()].filter(here), running: [...w.drills.live.keys()].find(here), soon };
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// When those of a kind were: the same for all its cards.
const timed = new WeakMap<object, Float64Array>();
const timesOf = (own: Own) => { let its = timed.get(own.mark); if (!its) timed.set(own.mark, its = Float64Array.from({ length: own.all }, (_, n) => own.timeAt(n))); return its; };
// As many as one page holds, the newest first: only those that are given are made.
export function* page(off: string, query: DrillQuery): Generator<void, DrillPage & { views: Record<string, JobView> }> {
  const { card, result } = query, { skip, limit, times } = windowOf(query), groups: (Some & { all: number[]; at: Float64Array; since: (at: number) => number })[] = [];
  let total = 0;
  for (const some of testsOf(off, card)) {
    const { own } = some, at = timesOf(own), all = [...own.shown()].filter((n) => !result || own.result(n) === result);
    if (all.length) groups.push({ ...some, all, at, since: (time) => sinceTime(all.length, (i) => at[all[i]], time) });
    total += all.length * some.many;
    yield;
  }
  const count = (at: number) => groups.reduce((n, one) => n + one.since(at) * one.many, 0);
  if (times.length) return { items: [], total, counts: times.map(count), views: {} };
  if (skip >= total) return { items: [], total, views: {} };
  let start = Infinity, pass = 0;
  if (skip) {
    let low = Math.min(...groups.map(({ at }) => at[at.length - 1])) - 1, high = Date.now() + 864e5;
    while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (count(mid) > skip) low = mid; else high = mid; yield; }
    start = high;
    pass = skip - count(high);
  }
  const heads = groups.map((one) => ({ ...one, i: skip ? one.since(start) : 0 })), items: Drill[] = [], most = Math.min(limit, TEST_ROWS), timeOf = ({ all, at, i }: (typeof heads)[number]) => (i < all.length ? at[all[i]] : -Infinity);
  while (items.length < most) {
    const at = heads.reduce((most, one) => Math.max(most, timeOf(one)), -Infinity), same: { id: string; own: Own; n: number; m: number }[] = [];
    if (at === -Infinity) break;
    for (const head of heads) if (timeOf(head) === at) {
      const n = head.all[head.i++], { own } = head, idIn = (m: number) => (n < own.added.length ? own.at(n).id : `${OURS}drill-${m + 1}-${n - own.added.length}`);
      if (head.kind < 0) same.push({ id: idIn(idNumber(own.job.id)), own, n, m: -1 }); else for (const m of membersOf(head.crowd, head.kind)) same.push({ id: idIn(m), own, n, m });
    }
    for (const { own, n, m } of same.sort((a, b) => byId(a.id, b.id))) {
      if (pass) { pass--; continue; }
      if (items.length >= most) break;
      const its = m < 0 ? own : own.with(w.jobs.get(idOf(m))!);
      let nth = 0;
      for (const k of its.shown()) if (k >= n) nth++;
      items.push({ ...its.at(n), nth });
    }
    yield;
  }
  return { items, total, views: views(items.map(({ job }) => job)) };
}

// The cards in the order of the page: first those with regular drills, and of them those whose last one was the longest ago. from: the how manyth.
export type Tested = { id: string; at?: string; last?: string };
export function* lines(off: string, from: number, most = PAGE): Generator<void, { items: Tested[]; total: number; groups: [has: number, at: number, many: number][]; views: Record<string, JobView> }> {
  const crowd = crowdOf(off), groups: { has: boolean; at: number; r?: DrillRecord; kind: number; many: number; id?: string; of: Crowd }[] = [], { jobs, drills } = w;
  const row = (job: JobView, own: Own | undefined, kind: number, many: number, of = crowd) => { if (job.drillRemoved) return; const r = own?.length ? known(own).newest : undefined; groups.push({ has: !!job.drill, at: r ? Date.parse(r.at) : 0, r, kind, many, of, ...(kind < 0 && { id: job.id }) }); };
  for (const { hidden, crowd: of } of sortsOf(off)) for (const { kind, model, many } of of.kinds) { row(model.job, leftOf(model.own, model.job, hidden), kind, many, of); yield; }
  for (const job of crowd.own) row(job, drills.ownOf(job.id), -1, 1);
  for (const { id } of crowd.away) for (const job of jobs.list(id)) row(job, drills.ownOf(job.id), -1, 1);
  groups.sort((a, b) => Number(b.has) - Number(a.has) || a.at - b.at || a.kind - b.kind);
  const items: Tested[] = [], line = (id: string, r?: DrillRecord): Tested => ({ id, ...(r && { at: r.at, last: r.id.replace(/^(virtual-drill-)\d+(-\d+)$/, `$1${idNumber(id) + 1}$2`) }) });
  let at = 0;
  for (const { kind, many, id, r, of } of groups) {
    if (items.length >= most) break;
    if (at + many <= from) { at += many; continue; }
    if (id) { items.push(line(id, r)); at++; continue; }
    for (const n of membersOf(of, kind)) { if (at++ >= from) items.push(line(idOf(n), r)); if (items.length >= most) break; }
  }
  const order: [number, number, number][] = [];
  for (const { has, at, many } of groups) { const end = order.at(-1); if (end && end[0] === Number(has) && end[1] === at) end[2] += many; else order.push([Number(has), at, many]); }
  return { items, total: groups.reduce((n, { many }) => n + many, 0), groups: order, views: views(items.map(({ id }) => id)) };
}
// The cards with regular drills, the one that was tested last first, as in latest-lines.ts: for the line under the schedule.
export function* switched(off: string, most: number): Generator<void, string[]> {
  const crowd = crowdOf(off), timeOf = ({ drilling, drilled }: JobView) => Date.parse(drilling?.at ?? drilled?.at ?? "") || 0;
  const all: { at: number; ids: Iterable<string> }[] = [...crowd.own, ...crowd.away.flatMap(({ id }) => w.jobs.list(id))].flatMap((job) => (job.drill ? [{ at: timeOf(shown(job.id) ?? job), ids: [job.id] }] : []));
  yield;
  for (const { kind, model } of crowd.kinds) if (model.job.drill) for (const n of membersOf(crowd, kind)) { all.push({ at: timeOf(shown(idOf(n)) ?? model.job), ids: firstOf(crowd, kind, most) }); break; }
  const ids: string[] = [];
  for (const one of all.sort((a, b) => b.at - a.at)) for (const id of one.ids) { if (ids.length >= most) return ids; ids.push(id); }
  return ids;
}
function* firstOf(crowd: Crowd, kind: number, most: number) { for (const n of membersOf(crowd, kind)) { if (most-- <= 0) return; yield idOf(n); } }
