import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { as } from "./actor";
import { titled, within } from "./depot-place";
import { sharedFor } from "./depots";
import { check as meetsOther, freeFolder } from "./end-folders";
import { roots } from "./explore";
import type { ExplorePage, ExploreRoots } from "./explore-types";
import { free as freeName, starts } from "./filename";
import { EMPTY_FOLDER, makeReady, testPath } from "./folder";
import { formOf } from "./job-form";
import { MOST } from "./limits";
import { through } from "./pcs";
import { routeFor } from "./relay-explore";
import { offline, Unavailable, upgrade } from "./relay-pcs";
import { virtualId } from "./relay-virtual";
import { knownCapacity } from "./room";
import { folderName, gb } from "./steps";
import { addAct, read, tempHome, update, type Data } from "./store";
import { notTop } from "./top";
import type { In, Job } from "./types";
import { folder, lacking, parseJob, type Shared, text } from "./validate";
import { exploreAnswer } from "./virtual/explore";
import { aboutJob } from "./virtual/run";
import { blankCard } from "./virtual/scene";
import { put, w, type World } from "./virtual/world";

// A new backup of a folder, made from the phone: { kind: "add", pc, source, store or dest, weekdays or days, time, keep, name, once, check? }. It is looked at just as one from the page is, and one with a fault leaves nothing behind, not even a draft.
// once: one for each that the person adds. The same one again, because the answer got lost, tells of the card that is there already.
type Body = Record<string, unknown>;
type At = "source" | "to" | "plan" | "name";
type Answer = { state: "ok"; id?: string; name: string; size?: number; files?: number; free?: number; notes?: string[] } | { state: "refused"; why: string; at?: At };
const OFF = "폰에서 백업 추가 꺼짐", FAILED = "처리 실패", CROSSED = "원본 폴더와 저장할 위치는 서로 안에 들어 있을 수 없음";
const COUNTING = 6000, KEPT = 200; // ms that are waited for the size of the folder; how many that were added are remembered

class Fault extends Error { constructor(readonly at: At, why: string) { super(why); } }
const words = (e: unknown) => (e instanceof Error && e.message && !("code" in e) ? e.message : FAILED);
async function part<T>(at: At, work: () => T | Promise<T>): Promise<T> {
  try { return await work(); } catch (e) { throw e instanceof Fault ? e : new Fault(at, words(e)); }
}

// ---- What is asked for ----

type Wish = { source: string; store?: string; dest?: string; name: string; keep: number; time: string; weekdays?: number[]; days?: number };
function wishOf(b: Body): Wish {
  const fail = (at: At, why: string): never => { throw new Fault(at, why); }, count = (value: unknown, most: number) => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= most;
  const { weekdays, days, keep } = b, source = text(b.source), dest = text(b.dest), store = text(b.store), time = text(b.time), name = text(b.name).replace(/\p{C}+/gu, "").trim().slice(0, 80);
  if (!source) fail("source", "원본 폴더 입력 필요");
  if (!store === !dest) fail("to", "저장할 위치 필요");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail("plan", "백업 시작 시각이 올바르지 않음");
  if ((weekdays === undefined) === (days === undefined)) fail("plan", "백업 주기 필요");
  if (weekdays !== undefined && (!Array.isArray(weekdays) || !weekdays.length || weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6))) fail("plan", "요일 필요");
  if (days !== undefined && !count(days, MOST.days)) fail("plan", `백업 주기는 1~${MOST.days} 사이의 숫자여야 함`);
  if (!count(keep, MOST.keep)) fail("plan", `백업 파일 최대 보관 개수는 1~${MOST.keep} 사이의 숫자여야 함`);
  if (!name) fail("name", "이름 필요");
  return { source, ...(store ? { store } : { dest }), name, keep: keep as number, time, ...(weekdays ? { weekdays: [...new Set(weekdays as number[])].sort() } : { days: days as number }) };
}
// The form that the page would send, with what it offers for all the rest.
const formFor = (job: Job, { source, store, dest, name, keep, time, weekdays, days }: Wish, prefix: string): Body => ({
  ...formOf(job), type: "folder", name, source, prefix, keep, time, ...(weekdays ? { repeat: "weekdays", weekdays } : { repeat: "days", days }),
  ...(store ? { share: "yes", depot: store } : { share: "no", storage: "folder", dest }),
});
// ---- On this PC ----

// How much there is to back up. Nothing when that takes too long.
async function sizeOf(top: string) {
  const until = Date.now() + COUNTING, folders = [top];
  let size = 0, files = 0;
  while (folders.length) {
    const dir = folders.pop()!, here: string[] = [];
    for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) if (e.isDirectory()) folders.push(path.join(dir, e.name)); else if (e.isFile()) here.push(path.join(dir, e.name));
    for (let i = 0; i < here.length && Date.now() < until; i += 64) for (const one of await Promise.all(here.slice(i, i + 64).map((at) => fs.stat(at).then((s) => s.size, () => 0)))) size += one;
    if (Date.now() >= until) return;
    files += here.length;
  }
  return { size, files };
}
async function freeAt(at: string): Promise<number | undefined> {
  const room = await fs.statfs(at).catch(() => undefined), up = path.dirname(at);
  return room ? (room.blocks ? room.bavail * room.bsize : undefined) : up === at ? undefined : freeAt(up);
}

const depotFor = (d: Data, { store }: Wish) => {
  if (!store) return;
  const depots = d.depots ?? [], depot = depots.find((one) => one.id === store && !one.copy);
  if (!depot) throw new Fault("to", "없는 공용 저장소");
  const lack = lacking(depot);
  if (lack) throw new Fault("to", `공용 백업 저장소 "${titled(depots, depot)}" 사용 불가. ${lack}`);
  return depot;
};
const everyJob = (d: Data) => [...d.jobs, ...(d.trash ?? []).map((t) => t.job)];
function parsed(d: Data, job: Job, wish: Wish, shares: Shared) {
  const its = parseJob(formFor(job, wish, freeName(folderName(wish.source), [...starts(everyJob(d)).values()])), d.jobs, job, undefined, { ...shares, depots: d.depots ?? [] });
  if (its.draft) throw new Error("설정 필요");
  return its;
}

const before = (d: Data, once?: string): Answer | undefined => {
  const was = once && d.added?.find((one) => one.once === once);
  return was ? { state: "ok", id: was.id, name: everyJob(d).find((j) => j.id === was.id)?.name ?? was.name } : undefined;
};
async function add(body: Body): Promise<Answer> {
  const asks = body.check === true, once = typeof body.once === "string" && /^[\w-]{8,64}$/.test(body.once) ? body.once : undefined, known = asks ? undefined : before(await read(), once);
  if (known) return known;
  const wish = wishOf(body), notes: string[] = [];
  await part("source", async () => {
    wish.source = folder(wish.source, "원본 폴더");
    if (await testPath(wish.source, "folder") === EMPTY_FOLDER) notes.push(EMPTY_FOLDER);
    if (within(wish.source, tempHome)) throw new Error("중간 저장 폴더와 원본 폴더, 저장할 위치는 서로 안에 들어 있을 수 없음");
  });
  const d = await read(), job: Job = { type: "folder", id: randomUUID(), name: wish.name, source: wish.source, address: "", program: "", dest: "", days: 0, keep: 0, draft: true, enabled: true };
  return part("to", async () => {
    const depot = depotFor(d, wish);
    if (wish.dest !== undefined) { notTop(wish.dest); wish.dest = folder(wish.dest, "백업 파일 폴더"); }
    const at = depot ? depot.dest : wish.dest!;
    // It can be saved in the folder of a project, as on the page: that is only told.
    if (at) await testPath(at, "save").catch((e: Error) => { if (!e.message.includes("프로젝트 폴더")) throw e; notes.push(e.message); });
    const link: In | undefined = depot && !depot.drive ? { id: depot.id, sub: await freeFolder(depot, job, everyJob(d), [wish.source, tempHome]) } : undefined, folders = link && new Map([[link.id, link]]);
    // First without making anything, also in Google Drive.
    const trial = parsed(d, job, wish, { depots: [], ...(folders && { folders }), ...(depot?.drive && !depot.drive.s3 && { addresses: new Map([[depot.id, `https://drive.google.com/drive/folders/${depot.id}`]]) }) });
    if (asks) {
      const [sum, free] = await Promise.all([sizeOf(wish.source), depot?.drive ? knownCapacity(depot.drive)?.free ?? undefined : freeAt(at)]);
      if (sum && free !== undefined && free < sum.size) notes.push(`남은 용량(${gb(free)})이 원본(${gb(sum.size)})보다 작아서 모자랄 수 있음`);
      return { state: "ok", name: trial.name, ...sum, ...(free !== undefined && { free }), notes };
    }
    const why = at && await makeReady(at);
    if (why) throw new Error(why);
    const shares = await sharedFor(formFor(job, wish, ""), job, folders);
    let answer: Answer = { state: "ok", id: job.id, name: trial.name };
    await update((now) => {
      const was = before(now, once), mine = depotFor(now, wish), from = new Date().toISOString();
      if (was) { answer = was; return; }
      if (mine && link) meetsOther(now, { depot: mine, link, slot: "" }, job);
      const made: Job = { ...parsed(now, job, wish, { ...shares, ...(folders && { folders }) }), id: job.id, enabled: true, scheduledFrom: from };
      now.jobs.push(made);
      if (once) now.added = [{ once, id: job.id, name: made.name, at: from }, ...now.added ?? []].slice(0, KEPT);
      addAct(now, made, "새로 추가");
    });
    return answer;
  });
}

// One after the other: the same one twice at once makes one card.
let chain: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const its = chain.then(work); chain = its.catch(() => {}); return its; };
const said = (work: () => Promise<Answer>): Promise<Answer> => work().catch((e): Answer => ({ state: "refused", why: words(e), ...(e instanceof Fault && { at: e.at }) }));
const addHere = (body: Body) => said(() => (body.check === true ? add(body) : inTurn(() => add(body))));

type Shelf = { id: string; name: string; path: string; cloud?: object; free?: number; no?: string };
const shelvesOf = ({ stores }: ExploreRoots, lackOf: (id: string) => string = () => ""): Shelf[] => stores.filter((s) => s.role === "backup" && s.shared).slice(0, 100).map(({ id, name, at, cloud, free, no = lackOf(id) }) => ({ id, name, path: at, ...(cloud && { cloud }), ...(free !== null && { free }), ...(no && { no }) }));
async function shelvesHere() {
  const its = await roots(true), { depots = [] } = await read();
  return shelvesOf(its, (id) => { const depot = depots.find((one) => one.id === id); return depot ? lacking(depot) : ""; });
}

// ---- On a virtual PC ----

const doneThere = new WeakMap<World, Map<string, string>>();
const slash = (at: string) => `${at.toLowerCase().replace(/\\+$/, "")}\\`;
function addVirtual(world: World, pc: string, body: Body): Answer {
  const past = doneThere.get(world) ?? new Map<string, string>(), once = body.check !== true && typeof body.once === "string" ? body.once : "", was = w.jobs.get(past.get(once) ?? "");
  if (was) return { state: "ok", id: was.id, name: was.name };
  const wish = wishOf(body), there = (at: At, raw: string) => { try { return (exploreAnswer(pc, "list", { path: raw, pick: true }) as ExplorePage).path; } catch (e) { throw new Fault(at, words(e)); } };
  const shelf = shelvesOf(exploreAnswer(pc, "roots", {}) as ExploreRoots).find((one) => one.id === wish.store);
  wish.source = there("source", wish.source);
  if (wish.store && (!shelf || shelf.no)) throw new Fault("to", shelf?.no ?? "없는 공용 저장소");
  if (wish.dest) { try { notTop(wish.dest); } catch (e) { throw new Fault("to", words(e)); } wish.dest = there("to", wish.dest); }
  const to = wish.dest ?? (shelf!.cloud ? "" : shelf!.path), same = wish.dest && w.jobs.list(pc).find((j) => j.dest && slash(j.dest) === slash(to));
  if (to && (slash(to).startsWith(slash(wish.source)) || (wish.dest && slash(wish.source).startsWith(slash(to))))) throw new Fault("to", CROSSED);
  if (same) throw new Fault("to", `"${same.name}" 백업이 이미 쓰는 저장 위치`);
  if (body.check === true) return { state: "ok", name: wish.name, ...(shelf?.free !== undefined && { free: shelf.free }), notes: [] };
  const card = { ...blankCard("folder", pc), name: wish.name, manual: true }, press = (method: string, its?: Body) => aboutJob(card.id, "", method, new URLSearchParams(), its);
  put(card);
  try { press("PUT", { ...formFor(card, wish, card.prefix!), tempDir: "D:\\temp", more: [], loose: true }); } catch (e) { press("DELETE"); throw new Fault("to", words(e)); }
  if (once) doneThere.set(world, past.set(once, card.id));
  return { state: "ok", id: card.id, name: wish.name };
}

// ---- From the phone, and from the PC that it is connected with ----

const may = (d: Data) => { if (!d.notify?.phone?.add) throw new Unavailable(OFF); };
async function askPeer<T>(pc: string, body: Body): Promise<T> {
  const reply = await through(pc, "edit", "POST", "/api/jobs/phone-add", { body }, "phone").catch(() => { throw new Unavailable(offline); });
  const { why, result } = (reply.body ?? {}) as { why?: string; result?: T };
  if (reply.status !== 200 || (why === undefined && result === undefined)) throw new Unavailable(upgrade);
  if (why !== undefined) throw new Unavailable(why);
  return result!;
}
export async function addRead(d: Data, { pc, pcs, not }: Body, world?: World) {
  may(d);
  if (pcs !== undefined || not !== undefined) throw new Unavailable(FAILED);
  const { from, peer } = routeFor(d, { pc }, world);
  const stores = peer ? await askPeer<Shelf[]>(peer, { what: "stores" }) : virtualId(from) ? world!.run(() => shelvesOf(exploreAnswer(from, "roots", {}) as ExploreRoots)) : await shelvesHere();
  return { page: 1, pages: 1, total: stores.length, data: { stores } };
}
export const addFor = (d: Data, request: Body, name: string, world?: World): Promise<Answer> => said(async () => {
  may(d);
  const { from, peer } = routeFor(d, { pc: request.pc }, world), { source, store, dest, weekdays, days, time, keep, name: called, once, check } = request, body = { source, store, dest, weekdays, days, time, keep, name: called, once, check };
  if (virtualId(from)) return world!.run(() => addVirtual(world!, from, body));
  return as(name, () => (peer ? askPeer<Answer>(peer, { what: "add", ...body }) : addHere(body)));
});
export async function addPeer(body: Body) {
  try { return { result: body.what === "stores" ? await shelvesHere() : await addHere(body) }; } catch (e) { return { why: words(e) }; }
}
