import { createHash } from "node:crypto";
import { as } from "./actor";
import { drillDock, drillNow, drillReady, dropDrillNow, drillView, liveDrill, stopDrillNow, turnDrill, waitingDrills } from "./drill";
import { type DockPc, dockPcs, seeBox } from "./drill-dock";
import { type BoxLive, type BoxSeen, dockWhy, type DockLook, type DrillWay, inDocker, onlyUnpacks, startWay } from "./drill-kinds";
import { type Drill, MARKS } from "./drill-lists";
import { drillsMark } from "./drill-log";
import { allDrills } from "./drill-pages";
import { list } from "./job-list";
import { mask } from "./log";
import { farView, stateOf, through } from "./pcs";
import { FIRST_PLACE, isMany, placesOf } from "./places";
import { offline, publicId, selection, target, Unavailable, upgrade } from "./relay-pcs";
import { part } from "./relay-read";
import { origin, partial } from "./relay-selection";
import { virtualId, virtualPart, virtualPcs } from "./relay-virtual";
import { nextDrill } from "./schedule";
import { cloudName } from "./steps";
import { read, type Data } from "./store";
import type { DrillReady, DrillRecord, Job, JobView, KeptFile } from "./types";
import { wayOf } from "./validate";
import { drillAnswer, drillRows, waiting } from "./virtual/drills";
import { go } from "./virtual/run";
import type { World } from "./virtual/world";

// The restore tests for the phone: what runs and waits is in its state, the lists are read with { what: "drills", ask }, and { kind: "drill", act: "now" | "stop" | "drop" | "on" | "off" } begins or stops one, deletes what one left, or switches its container on or off.
// Looking is always possible while the phone may see the state. Beginning and stopping has a switch of its own.
type Body = Record<string, unknown>;
type Result = DrillRecord["result"];
export type Speak = { tr: (text: string) => string; language: string };
type Pc = ReturnType<typeof selection>[number];
type Answer = { state: "ok" } | { state: "refused"; why: string };
export const DRILL_OFF = "폰에서 복원 테스트 꺼짐";
const FAILED = "처리 실패", CARDS = 100, LINES = 10, RECORDS = 30, FILES = 100;

const words = (e: unknown) => (e instanceof Error && e.message && !("code" in e) ? mask(e.message) : FAILED);
const hash = (what: unknown) => createHash("sha256").update(JSON.stringify(what)).digest("base64url").slice(0, 12);
const text = (value: unknown, most = 1000) => { if (value === undefined) return; if (typeof value !== "string" || value.length > most) throw new Unavailable("잘못된 설정"); return value || undefined; };
const cardId = (value: unknown) => { if (typeof value !== "string" || !/^[\w-]{1,100}$/.test(value)) throw new Unavailable("없는 백업"); return value; };
const titled = (job: Job | JobView, id: string) => { const p = placesOf(job).find((one) => one.id === id); return p ? mask((job as JobView).called?.[id] || (p.drive ? cloudName(p.drive) : p.dest)) : ""; };
const cannot = (job: JobView) => (job.method === "sync" ? "동기화 백업은 복원 테스트 없음" : job.draft ? "설정 필요" : !job.lastSuccess ? "백업 파일 없음" : "");
const hinders = ({ problem, exact, free, need }: DrillReady) => (problem ? mask(problem) : exact && free !== undefined && need !== undefined && free < need ? "테스트 폴더의 빈 용량이 모자람" : "");
const notDocked = (job: JobView) => (job.drillDocker ? "" : job.method === "sync" ? cannot(job) : job.pc && !virtualId(job.pc) ? upgrade : "도커를 쓸 수 없음");
const wayFor = (way?: DrillWay): DrillWay => ({ how: way?.how ?? "unzip", ...(way?.pc && { pc: way.pc }), ...(way?.keep && { keep: true }), ...(way?.folder && { folder: true }), ...(way?.on && { on: true }) });

// ---- What the state tells ----

// What of a card the lists are made of, besides its records.
const settings = ({ id, name, type, method, draft, drill, drillWay, drillRemoved, drillKept }: Job & Partial<Pick<JobView, "drillKept">>) => [id, name, type, method, !!draft, drill, drillWay, !!drillRemoved, drillKept];
// What another PC tells of itself to the one that the phone is connected with.
export async function ownDrills(d: Data) {
  return { waits: waitingDrills(), rev: hash([await drillsMark(), d.removedTests, d.keptDrills?.map(({ id }) => id), Object.entries(d.state).map(([id, { drill, lastSuccess }]) => [id, drill?.at, !!lastSuccess])]) };
}
type Own = Awaited<ReturnType<typeof ownDrills>>;
const toldBy = (peer: string) => (stateOf(peer)?.phone as { drills?: Partial<Own> } | undefined)?.drills;
// One with an older version does not tell: then only what its cards say of the last test.
const revThere = (peer: string) => toldBy(peer)?.rev ?? hash((stateOf(peer)?.jobs ?? []).map((j) => [j.id, j.drilled?.at, !!j.drilling]));

type Now = { pc: string; card: string; name: string } & NonNullable<JobView["drilling"]>;
type Wait = { pc: string; card: string; name: string };
export function drillsNow(d: Data, request: Body, world?: World) {
  const now: Now[] = [], waits: Wait[] = [];
  const add = (pc: string, jobs: Job[], runs: (job: Job) => JobView["drilling"], lined: readonly string[]) => {
    for (const job of jobs) {
      const its = runs(job), one = { pc, card: job.id, name: mask(job.name) };
      if (its) now.push({ ...one, ...its, ...(its.where && { where: mask(its.where) }), ...(its.dir && { dir: mask(its.dir) }) });
      else if (lined.includes(job.id)) waits.push(one);
    }
  };
  for (const { id, connected } of selection(d, request, world)) {
    if (!connected) continue;
    if (virtualId(id)) world!.run(() => add(id, virtualPart(world!, id).jobs, (job) => (job as JobView).drilling, waiting(id)));
    else {
      const peer = target(d, id);
      if (peer) add(id, stateOf(peer)?.jobs ?? [], (job) => (job as JobView).drilling, toldBy(peer)?.waits ?? []);
      else add(id, d.jobs, (job) => drillView(job.id), waitingDrills());
    }
  }
  return { now, waits };
}
export async function drillState(d: Data, world?: World) {
  const revs = [(await ownDrills(d)).rev, d.jobs.map(settings), (d.pcs?.list ?? []).map((p) => [publicId(p), farView(p).online, revThere(p.id), (stateOf(p.id)?.jobs ?? []).map(settings)]),
    world?.run(() => virtualPcs(world).map(({ id, online }) => [id, online, world.drills.rev, virtualPart(world, id).jobs.map(settings)]))];
  return { can: d.notify?.phone?.drill === true, rev: hash(revs), ...drillsNow(d, {}, world) };
}
// Without what moves all the time: that is no reason to write the whole state again. It is followed with { what: "progress", drills: true }.
export const calm = ({ now, ...rest }: Awaited<ReturnType<typeof drillState>>) => ({ ...rest, now: now.map((its) => ({ ...its, share: undefined, done: undefined, total: undefined })) });

// ---- The lists ----

type Row = { job: string; at: number; result: Result; row: () => Drill };
type Side = { pc: Pc; jobs: JobView[]; rows: Row[]; left: Map<string, number> };
const SOON = 60_000;
const fetched = new Map<string, { rev: string; at: number }>();
async function sideOf(d: Data, pc: Pc, world?: World): Promise<Side> {
  if (virtualId(pc.id)) return world!.run(() => { const { jobs } = virtualPart(world!, pc.id); return { pc, jobs, rows: jobs.flatMap(({ id }) => drillRows(id)), left: new Map() }; });
  const peer = target(d, pc.id), last = peer ? fetched.get(peer) : undefined, rev = peer ? revThere(peer) : "";
  const fresh = !!peer && (last?.rev !== rev || (!toldBy(peer) && Date.now() - last.at > SOON));
  const { records, left = [] } = await allDrills(peer, through, fresh);
  if (peer && fresh) fetched.set(peer, { rev, at: Date.now() });
  const many = new Map<string, number>();
  const rows = records.toReversed().map((r): Row => { const nth = (many.get(r.job) ?? 0) + 1; many.set(r.job, nth); return { job: r.job, at: Date.parse(r.at) || 0, result: r.result, row: () => ({ ...r, nth }) }; }).reverse();
  return { pc, jobs: peer ? stateOf(peer)?.jobs ?? [] : await list(d), rows, left: new Map(left.map(({ job, bytes }) => [job, bytes])) };
}
const byCard = (rows: Row[]) => { const all = new Map<string, Row[]>(); for (const r of rows) { const its = all.get(r.job); if (its) its.push(r); else all.set(r.job, [r]); } return all; };

const cardOf = ({ pc }: Side, job: JobView, its: Row[] = []) => {
  const why = cannot(job), noDocker = notDocked(job);
  return { ...origin(pc), id: job.id, name: mask(job.name), type: job.type, ...(its.length && { last: new Date(its[0].at).toISOString() }), n: its.length, ...(why && { why }), docker: !!job.drillDocker, ...(noDocker && { noDocker }), way: wayFor(job.drillDocker && job.drillKept ? startWay(job.type, job.drillWay) : job.drillDocker ? job.drillWay : undefined), ...(job.drillFolder && inDocker(job.type) && { folder: true }), ...(job.drillKept && { kept: job.drillKept.map(({ dir, file, ...one }) => ({ ...one, ...(dir && { dir: mask(dir) }), ...(file && { file: mask(file) }) })) }) };
};
// As on the page, see testPeriod.
function periodOf({ weekdays, days, time }: NonNullable<Job["drill"]>, { tr, language }: Speak) {
  const daily = weekdays ? weekdays.length === 7 : days === 1, [h, m] = (time ?? "").split(":").map(Number);
  const period = daily ? tr("매일") : weekdays ? [1, 2, 3, 4, 5, 6, 0].filter((day) => weekdays.includes(day)).map((day) => tr("일월화수목금토"[day])).join(" ") : tr(`${days}일마다`);
  return [period, time && new Date(2026, 0, 1, h, m).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" })].filter(Boolean).join(" ");
}
function lineOf(side: Side, job: JobView, its: Row[] = [], speak: Speak) {
  const next = job.drill && !job.draft && job.method !== "sync" ? job.drillNext ?? nextDrill(job, { drill: job.drilled ?? undefined }) : null, left = side.left.get(job.id);
  const ended = new Map<string, Drill>(), places = placesOf(job);
  // No more are looked at than it takes to know each place.
  for (const r of its) { if (ended.size > places.length) break; if (r.result === "ok" || r.result === "failed") { const one = r.row(), at = one.place || (isMany(job) ? "" : FIRST_PLACE); if (!ended.has(at)) ended.set(at, one); else if (!isMany(job)) break; } }
  return { ...cardOf(side, job, its), ...(job.drill && { period: periodOf(job.drill, speak) }), ...(next !== null && Number.isFinite(next) && { next: new Date(next).toISOString() }), ...(left !== undefined && { left }),
    dots: its.slice(0, MARKS).map((r) => { const { id, at, result, nth, message } = r.row(); return { id, at, result, nth, ...(message && { message: mask(message) }) }; }),
    places: places.map(({ id }) => { const last = ended.get(id); return { name: titled(job, id), ...(last && { at: last.at, result: last.result }) }; }) };
}
const shown = ({ message, where, dir, file, last, by, ...r }: Drill) => ({ ...r, message: mask(message), ...Object.fromEntries(Object.entries({ where, dir, file, last, by }).flatMap(([key, value]) => (value === undefined ? [] : [[key, mask(value)]]))) });

const RESULTS: readonly unknown[] = ["ok", "failed", "skipped", "stopped"] satisfies Result[];
async function lists(d: Data, { ask, card, result, page, ...request }: Body, speak: Speak, world?: World) {
  const pcs = selection(d, request, world), at = typeof page === "number" && Number.isSafeInteger(page) && page > 0 ? page : 1;
  if (card !== undefined) cardId(card);
  if (result !== undefined && !RESULTS.includes(result)) throw Error();
  const sides = await Promise.all(pcs.filter((pc) => pc.connected).map((pc) => sideOf(d, pc, world))), cut = partial(pcs);
  if (ask === "cards" || ask === "lines") {
    const all = sides.flatMap((side) => {
      const its = byCard(side.rows), has = (job: JobView) => !!job.drill || side.left.has(job.id);
      return side.jobs.filter((job) => ask === "cards" || (!job.drillRemoved && (job.method !== "sync" || has(job)))).map((job) => ({ side, job, its: its.get(job.id), first: ask === "cards" ? !cannot(job) : has(job) }));
    }).sort((a, b) => Number(b.first) - Number(a.first) || (a.its?.[0].at ?? 0) - (b.its?.[0].at ?? 0));
    const { data, ...rest } = part(all, at, ask === "cards" ? CARDS : LINES);
    const make = () => data.map(({ side, job, its }) => (ask === "cards" ? cardOf(side, job, its) : lineOf(side, job, its, speak)));
    return { ...rest, ...cut, data: world ? world.run(make) : make() };
  }
  const rows = sides.flatMap(({ pc, rows, jobs }) => { const names = new Map(jobs.map(({ id, name }) => [id, name])); return rows.filter((r) => card === undefined || r.job === card).map((r) => ({ ...r, pc, name: names.get(r.job) })); });
  if (ask === "sums") {
    type Sum = { n: number; last?: string };
    const all: Sum = { n: 0 }, results: Partial<Record<Result, Sum>> = {}, newest = new Map<Sum, number>();
    for (const r of rows) for (const sum of [all, results[r.result] ??= { n: 0 }]) { sum.n++; newest.set(sum, Math.max(newest.get(sum) ?? 0, r.at)); }
    for (const [sum, time] of newest) sum.last = new Date(time).toISOString();
    return { page: 1, pages: 1, total: all.n, ...cut, data: { all, results } };
  }
  const { data, ...rest } = part(rows.filter((r) => result === undefined || r.result === result).sort((a, b) => b.at - a.at), at, RECORDS);
  const make = () => data.map(({ row, pc, name }) => { const one = row(); return { ...shown(one), name: mask(name ?? one.name), ...origin(pc) }; });
  return { ...rest, ...cut, data: world ? world.run(make) : make() };
}

// ---- One card ----

type Spot = { pc: string; peer?: string; job: JobView; world?: World }; // peer: the PC it is on, when that is another real one
async function spotOf(d: Data, { pc, card, pcs, not }: Body, world?: World): Promise<Spot> {
  const id = cardId(card);
  if (typeof pc !== "string" || pcs !== undefined || not !== undefined) throw Error();
  const [one] = selection(d, { pc }, world);
  if (virtualId(pc) !== virtualId(id)) throw new Unavailable("없는 백업");
  const peer = virtualId(pc) ? undefined : target(d, pc);
  const jobs = virtualId(pc) ? world!.run(() => virtualPart(world!, one.id).jobs) : peer ? stateOf(peer)?.jobs ?? [] : await list(d);
  const job = jobs.find((j) => j.id === id);
  if (!job) throw new Unavailable("없는 백업");
  return { pc: one.id, peer, job, ...(virtualId(pc) && { world }) };
}
async function there<T>(peer: string, method: "GET" | "POST" | "DELETE", path: string, body?: object): Promise<T> {
  const reply = await through(peer, method === "GET" ? "view" : method === "DELETE" ? "delete" : "edit", method, `/api/drills/${path}`, body).catch(() => { throw new Unavailable(offline); });
  if (reply.status === 404) throw new Unavailable(upgrade);
  if (reply.status >= 400) throw new Unavailable(mask((reply.body as { error?: string } | null)?.error || FAILED));
  return reply.body as T;
}
type Picked = { at?: string; place?: string; stored?: string };
// made: when the backup was made. The "at" of a request is when the phone sent it.
const pickOf = ({ made, place, stored }: Body): Picked => ({ at: text(made), place: text(place), stored: text(stored) });
const query = (of: Record<string, string | undefined>) => "?" + new URLSearchParams(Object.entries(of).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])));
async function readyOf({ peer, job, world }: Spot, { at, place, stored }: Picked): Promise<DrillReady> {
  const asked = query({ at, place, stored });
  if (world) return world.run(() => drillAnswer(job.id, "ready", new URLSearchParams(asked)) as DrillReady);
  if (!peer) return drillReady(job.id, { at, ...(place !== undefined && { source: { place, name: stored ?? "" } }) });
  const ready = await there<DrillReady>(peer, "GET", `${job.id}/ready${asked}`);
  // An older version would take the file from another store.
  if (place !== undefined && !ready.scoped && !ready.problem) throw new Unavailable(upgrade);
  return ready;
}
const dockOf = ({ peer, job }: Spot, dock: string, at?: string, more = false) => (peer ? there<DockLook>(peer, "GET", `${job.id}/dock${query({ dock, at, more: more ? "yes" : undefined })}`) : drillDock(job.id, dock, at, more));

async function ready(spot: Spot, request: Body) {
  const its = await readyOf(spot, pickOf(request)), why = cannot(spot.job) || hinders(its), names = new Map<string, string>();
  const nameOf = (id: string) => { let name = names.get(id); if (name === undefined) names.set(id, name = titled(spot.job, id)); return name; };
  const told = (files: KeptFile[]) => files.slice(0, FILES).map((f) => ({ ...f, where: f.places.map(nameOf) }));
  return { ...its, ...(its.problem && { problem: mask(its.problem) }), files: told(its.files), ...(its.all && { all: told(its.all) }), ...(why && { why }) };
}
async function docks(spot: Spot, request: Body) {
  const no = notDocked(spot.job), { dock } = request;
  if (dock === undefined) return { pcs: no ? [] : await (spot.peer ? there<DockPc[]>(spot.peer, "GET", "docks") : dockPcs()), ...(no && { why: no }) };
  if (no) return { state: "bad", why: no };
  const look = await dockOf(spot, wayOf("docker", dock).pc ?? "", text(request.made), request.more === true), why = dockWhy(look);
  return { ...look, ...(why && { why: mask(why) }) };
}
// The container of a test that runs. None yet, none any more, an older version or a PC that is away for a moment: nothing to show, and no fault.
async function box(d: Data, request: Body, world?: World): Promise<{ seen: BoxSeen | null }> {
  try {
    const { peer, job, world: pretend } = await spotOf(d, request, world);
    const its = pretend ? null : await (peer ? there<{ seen?: BoxSeen | null } | null>(peer, "GET", `${job.id}/box`) : seeBox(job.id));
    return { seen: its?.seen ?? null };
  } catch (e) { if (e instanceof Unavailable && (e.message === offline || e.message === upgrade)) return { seen: null }; throw e; }
}

// ---- From the phone ----

export async function drillRead(d: Data, request: Body, speak: Speak, world?: World) {
  const { ask } = request;
  if (ask === "cards" || ask === "lines" || ask === "sums" || ask === "page") return lists(d, request, speak, world);
  if (ask === "box") return { page: 1, pages: 1, total: 1, data: await box(d, request, world) };
  if (ask !== "ready" && ask !== "docks" && ask !== "kept") throw Error();
  const spot = await spotOf(d, request, world);
  if (ask === "kept") { // whether the container that was left is on
    const test = testOf(request);
    if (!test || spot.world) throw new Unavailable(FAILED);
    const its = await (spot.peer ? there<BoxLive>(spot.peer, "GET", `${spot.job.id}/kept/${test}`) : liveDrill(spot.job.id, test));
    return { page: 1, pages: 1, total: 1, data: { ...its, ...(its.why && { why: mask(its.why) }) } };
  }
  try { return { page: 1, pages: 1, total: 1, data: { ...(await (ask === "ready" ? ready(spot, request) : docks(spot, request))) } }; } catch (e) { throw e instanceof Unavailable ? e : new Unavailable(words(e)); }
}

const testOf = ({ test }: Body) => (typeof test === "string" && /^[\w-]{1,64}$/.test(test) ? test : "");
async function order(d: Data, request: Body, world?: World) {
  const { act, how } = request;
  if (act !== "now" && act !== "stop" && act !== "drop" && act !== "on" && act !== "off") throw new Unavailable(FAILED);
  const spot = await spotOf(d, request, world), { peer, job } = spot;
  if (act === "stop") {
    if (spot.world) spot.world.run(() => drillAnswer(job.id, "stop", new URLSearchParams()));
    else await (peer ? there(peer, "POST", `${job.id}/stop`) : stopDrillNow(job.id));
    return;
  }
  if (act !== "now") {
    const test = testOf(request);
    if (!test || spot.world) throw new Unavailable(FAILED);
    if (act !== "drop") await (peer ? there(peer, "POST", `${job.id}/kept/${test}`, { on: act === "on" }) : turnDrill(job.id, test, act === "on"));
    else await (peer ? there(peer, "DELETE", `${job.id}/kept/${test}`) : dropDrillNow(job.id, test));
    return;
  }
  const picked = pickOf(request), asked = how === undefined ? undefined : wayOf(how, request.dock, request.keep, request.on, request.folder), way = asked ?? (job.drillDocker ? job.drillWay : undefined);
  const no = cannot(job) || (way?.how === "docker" && notDocked(job));
  if (no) throw new Unavailable(no);
  // As on the page: what stands in its way is told before it begins.
  const ready = await readyOf(spot, picked), why = hinders(onlyUnpacks(job.type, way?.how) ? { ...ready, need: undefined } : ready) || (way?.how === "docker" ? dockWhy(await dockOf(spot, way.pc ?? "", picked.at)) : "");
  if (why) throw new Unavailable(why);
  if (spot.world) return void spot.world.run(() => { drillAnswer(job.id, "now", new URLSearchParams(), picked); go(); });
  const { at, place, stored } = picked;
  if (peer) await there(peer, "POST", `${job.id}/now`, { at, place, stored, ...(asked && job.drillDocker && { how: asked.how, dock: asked.pc, keep: asked.keep, on: asked.on, folder: asked.folder }) });
  else await drillNow(job.id, { at, ...(place !== undefined && { source: { place, name: stored ?? "" } }), ...(asked && { way: asked }) });
}
export async function drillFor(request: Body, name: string, world?: World): Promise<Answer> {
  try {
    const d = await read();
    if (!d.notify?.phone?.drill) throw new Unavailable(DRILL_OFF);
    await as(name, () => order(d, request, world));
    return { state: "ok" };
  } catch (e) { return { state: "refused", why: words(e) }; }
}
