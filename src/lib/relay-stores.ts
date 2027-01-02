import { createHash } from "node:crypto";
import { as } from "./actor";
import { depotViews, removeDepot, renameDepot, saveDepot } from "./depots";
import { accountsHere } from "./disk-view";
import { makeReady, testPath } from "./folder";
import { mask } from "./log";
import { farView, stateOf, through } from "./pcs";
import { routeFor } from "./relay-explore";
import { offline, publicId, selection, target, Unavailable, upgrade } from "./relay-pcs";
import { part } from "./relay-read";
import { origin, partial } from "./relay-selection";
import { virtualId, virtualPart, virtualPcs } from "./relay-virtual";
import { signsIn } from "./steps";
import { read, type Data } from "./store";
import { notTop } from "./top";
import type { Depot, DepotView } from "./types";
import { folder, parseDepot, sameFolder, text } from "./validate";
import { mailOn, OURS, virtualUses } from "./virtual-id";
import { editDepot } from "./virtual/edit-depot";
import { exploreAnswer } from "./virtual/explore";
import type { ExplorePage } from "./explore-types";
import { depotsOf } from "./virtual/stores";
import { cardsOn, pcOf, type World } from "./virtual/world";

// The stores for all backups, for the phone: read with { what: "shared" }, and { kind: "stores", act } changes them.
// Looking is always possible while the phone may see the state. Changing has a switch of its own, and it is only for what no backup can lose anything by:
// add { dest, copy, name, once, check? }, name { id, name }, and as long as no backup uses it move { id, dest, check? } and remove { id }. Signing in to a cloud stays with the page.
type Body = Record<string, unknown>;
type At = "to" | "name";
type Answer = { state: "ok"; id?: string; free?: number; notes?: string[]; same?: string[] } | { state: "refused"; why: string; at?: At };
export const STORES_OFF = "폰에서 공용 저장소 변경 꺼짐";
const FAILED = "처리 실패", ROWS = 100, USES = 100, SOON = 1500, IN_USE = "쓰는 백업이 있어 PC에서만 가능", CLOUD = "클라우드는 PC에서만 변경 가능", TAKEN = "이미 있는 공용 저장소";

class Fault extends Error { constructor(readonly at: At, why: string) { super(why); } }
const words = (e: unknown) => (e instanceof Error && e.message && !("code" in e) ? mask(e.message) : FAILED);

// ---- What there is ----

// The stores of a PC as the page has them: of this one, of one that is connected, or of a virtual one.
function depotsOn(d: Data, pc: string, world?: World): DepotView[] {
  if (virtualId(pc)) return world!.run(() => { const its = pcOf(pc), { jobs } = virtualPart(world!, pc); return its ? depotsOf(its).map((one) => ({ ...one, uses: virtualUses(one, jobs) })) : []; });
  const peer = target(d, pc);
  return peer ? stateOf(peer)?.depots ?? [] : depotViews(d);
}
const nameOf = (depots: DepotView[], id: string) => mask(depots.find((one) => one.id === id)?.title ?? "");
const inOrder = (depots: DepotView[]) => [...depots.filter((one) => !one.copy), ...depots.filter((one) => one.copy)];

function rowOf(one: DepotView, depots: DepotView[], account?: string) {
  const { id, title, copy, dest, drive, lacks, room, uses, same } = one, cloud = drive && { kind: drive.s3?.kind ?? "google", ...(account && { account }) };
  return {
    id, name: mask(title), permanent: !!copy, path: mask(dest || (drive?.s3 ? drive.folder : "")), ...(cloud && { cloud }), ...(drive && (!drive.s3 || signsIn(drive.s3)) && { signs: true }),
    ...(lacks && { lacks: lacks === "연결 필요" ? "login" : "setup", why: mask(lacks) }),
    ...(typeof room?.free === "number" && { free: room.free }), ...(typeof room?.total === "number" && { size: room.total }),
    n: new Set(uses.map((use) => use.job)).size, uses: uses.slice(0, USES).map((use) => ({ card: use.job, name: mask(use.name), type: use.type, at: mask(dest ? use.at : use.sub ?? use.at) })),
    ...(same?.length && { same: same.map((id) => nameOf(depots, id)).filter(Boolean) }),
  };
}

// Whose the clouds are. Not waited for long: then it is not known.
const soon = <T>(work: Promise<T>, none: T) => Promise.race([work.catch(() => none), new Promise<T>((done) => { setTimeout(() => done(none), SOON).unref(); })]);
async function accountsOn(d: Data, pc: string): Promise<Record<string, string>> {
  const peer = target(d, pc);
  if (!peer) return soon(accountsHere(), {});
  return soon(through(peer, "view", "GET", "/api/disks/accounts", undefined).then(({ status, body }) => (status === 200 && (body as { accounts?: Record<string, string> }).accounts) || {}), {});
}

export async function storesRead(d: Data, request: Body, world?: World) {
  const pcs = selection(d, request, world), page = typeof request.page === "number" && Number.isSafeInteger(request.page) && request.page > 0 ? request.page : 1;
  const all = await Promise.all(pcs.filter((pc) => pc.connected).map(async (pc) => {
    const depots = depotsOn(d, pc.id, world), clouds = depots.some((one) => one.drive), accounts = clouds && !virtualId(pc.id) ? await accountsOn(d, pc.id) : {};
    return inOrder(depots).map((one) => ({ ...rowOf(one, depots, virtualId(pc.id) ? mailOn(pc.id) : accounts[`store ${one.id}`]), ...origin(pc) }));
  }));
  return { ...part(all.flat(), page, ROWS), ...partial(pcs) };
}

// What the state tells: whether they can be changed, how many there are on each PC, and a mark that is another one once a list is another one. How much room there is left changes all the time and does not count.
export function storesState(d: Data, world?: World) {
  const n: Record<string, number> = {}, marks: unknown[] = [];
  const add = (pc: string, depots: DepotView[]) => { n[pc] = depots.length; marks.push([pc, depots.map(({ id, title, copy, dest, drive, lacks, uses }) => [id, title, copy, dest, drive?.folder, drive?.s3?.kind, lacks, uses.map((use) => [use.job, use.name])])]); };
  add(d.relay!.pc, depotViews(d));
  for (const peer of d.pcs?.list ?? []) if (farView(peer).online) add(publicId(peer), stateOf(peer.id)?.depots ?? []);
  // Of a virtual one the cards do not count: there can be very many.
  world?.run(() => { for (const { id, online } of virtualPcs(world)) { const pc = online && pcOf(id); if (pc) add(id, depotsOf(pc)); } });
  return { can: d.notify?.phone?.stores === true, n, rev: createHash("sha256").update(JSON.stringify(marks)).digest("base64url").slice(0, 12) };
}

// ---- Changing on this PC ----

const clean = (value: unknown) => text(value).replace(/\p{C}+/gu, "").trim().slice(0, 40);
const called = (value: unknown) => { const name = clean(value); if (!name) throw new Fault("name", "이름 필요"); return name; };
// The same one for the same press: sent again because the answer got lost, it is there already.
const idFor = (once: unknown) => { if (typeof once !== "string" || !/^[\w-]{8,64}$/.test(once)) throw new Error(FAILED); return createHash("sha256").update(`store ${once}`).digest("hex").slice(0, 16); };
const findIn = (d: Data, id: unknown): DepotView => { const one = depotViews(d).find((depot) => depot.id === id); if (!one) throw new Error("없는 공용 저장소"); return one; };
const free = (one: DepotView) => { if (one.drive) throw new Error(CLOUD); if (one.uses.length) throw new Error(IN_USE); };

// Looks at a folder just as the page does, and changes nothing. old: the store that goes there.
async function lookAt(d: Data, dest: unknown, copy: boolean, id: string, old?: Depot): Promise<{ at: string; notes: string[]; same: string[] }> {
  try {
    notTop(dest);
    const at = folder(dest, "백업 파일 폴더"), notes: string[] = [];
    // It can lie in the folder of a project, as on the page: that is only told.
    await testPath(at, "save").catch((e: Error) => { if (!e.message.includes("프로젝트 폴더")) throw e; notes.push(mask(e.message)); });
    const { depot, wrong } = parseDepot({ storage: "folder", dest: at, copy }, id, d.jobs, d.depots ?? [], old);
    if (wrong.length) throw new Error(wrong.join(". "));
    const views = depotViews(d);
    return { at: depot.dest, notes, same: sameFolder(d.depots ?? [], depot).map((one) => nameOf(views, one.id)) };
  } catch (e) { throw new Fault("to", words(e)); }
}
// Made before it is saved: one that cannot be made leaves nothing behind.
const made = async (at: string) => { const why = await makeReady(at); if (why) throw new Fault("to", mask(why)); };
const told = ({ notes, same }: { notes: string[]; same: string[] }, id?: string): Answer => ({ state: "ok", ...(id && { id }), ...(notes.length && { notes }), ...(same.length && { same }) });

async function change(body: Body): Promise<Answer> {
  const { act, check } = body, d = await read(), asks = check === true;
  if (act === "add") {
    const copy = body.copy === true, name = called(body.name), id = asks ? "00000000" : idFor(body.once), was = d.depots?.find((one) => one.id === id);
    if (was) { if (!was.copy === !copy) return { state: "ok", id }; throw new Error(TAKEN); }
    const its = await lookAt(d, body.dest, copy, id);
    if (asks) return told(its);
    await made(its.at);
    const { wrong } = await saveDepot(id, { storage: "folder", dest: its.at, name, ...(copy && { copy }) });
    if (wrong) { await removeDepot(id); throw new Fault("to", wrong.join(". ")); }
    return told(its, id);
  }
  const one = findIn(d, body.id);
  if (act === "name") await renameDepot(one.id, called(body.name));
  else if (act === "remove") { if (one.drive) throw new Error(CLOUD); if (one.uses.length) throw new Error("쓰는 백업이 있어 삭제 불가"); await removeDepot(one.id); }
  else if (act === "move") {
    free(one);
    const its = await lookAt(d, body.dest, !!one.copy, one.id, d.depots!.find(({ id }) => id === one.id));
    if (asks) return told(its);
    await made(its.at);
    free(findIn(await read(), one.id)); // a backup can have been linked to it meanwhile; saveDepot refuses that too, for it is not told what to do with the files
    const { wrong } = await saveDepot(one.id, { storage: "folder", dest: its.at });
    if (wrong) throw new Fault("to", wrong.join(". "));
    return told(its, one.id);
  } else throw new Error(FAILED);
  return { state: "ok", id: one.id };
}

// One after the other, so that the same press twice at once makes one store.
let chain: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const its = chain.then(work); chain = its.catch(() => {}); return its; };
const said = (work: () => Promise<Answer>): Promise<Answer> => work().catch((e): Answer => ({ state: "refused", why: words(e), ...(e instanceof Fault && { at: e.at }) }));
const changeHere = (body: Body) => said(() => (body.check === true ? change(body) : inTurn(() => change(body))));

// ---- On a virtual PC ----

function changeVirtual(world: World, id: string, body: Body): Answer {
  const pc = pcOf(id)!, { act } = body, asks = body.check === true, all = depotsOf(pc);
  const there = () => { try { notTop(body.dest); return (exploreAnswer(id, "list", { path: text(body.dest), pick: true }) as ExplorePage).path; } catch (e) { throw new Fault("to", words(e)); } };
  const put = (depot: string, form: Body, method = "PUT") => editDepot(pc, depot, method, form);
  if (act === "add") {
    const name = called(body.name), copy = body.copy === true, depot = asks ? "" : `${OURS}store-${idFor(body.once)}`;
    if (!asks && all.some((one) => one.id === depot)) return { state: "ok", id: depot };
    const dest = there();
    if (!asks) put(depot, { storage: "folder", dest, name, copy });
    return { state: "ok", ...(depot && { id: depot }) };
  }
  const one = all.find((depot) => depot.id === body.id);
  if (!one) throw new Error("없는 공용 저장소");
  if (act === "name") put(one.id, { called: called(body.name) });
  else if (act === "remove") { if (one.drive) throw new Error(CLOUD); put(one.id, {}, "DELETE"); }
  else if (act === "move") { free({ ...one, uses: virtualUses(one, cardsOn(id)) }); const dest = there(); if (!asks) put(one.id, { storage: "folder", dest }); }
  else throw new Error(FAILED);
  return { state: "ok", id: one.id };
}

// ---- From the phone, and from the PC that it is connected with ----

async function askPeer(pc: string, body: Body): Promise<Answer> {
  const reply = await through(pc, "admin", "POST", "/api/depots/phone", { body }, "phone").catch(() => { throw new Unavailable(offline); });
  const { result } = (reply.body ?? {}) as { result?: Answer };
  if (reply.status !== 200 || !result) throw new Unavailable(upgrade);
  return result;
}
export const storeFor = (request: Body, name: string, world?: World): Promise<Answer> => said(async () => {
  const d = await read();
  if (d.notify?.phone?.stores !== true) throw new Unavailable(STORES_OFF);
  const { from, peer } = routeFor(d, { pc: request.pc }, world), { act, id, dest, copy, name: called, once, check } = request, body = { act, id, dest, copy, name: called, once, check };
  if (virtualId(from)) return world!.run(() => changeVirtual(world!, from, body));
  return as(name, () => (peer ? askPeer(peer, body) : changeHere(body)));
});
export const storesPeer = async (body: Body) => ({ result: await changeHere(body) });
