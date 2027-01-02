import { createHash } from "node:crypto";
import { stopCopy } from "./copies";
import { standing, type Standing } from "./disk-moves";
import { about, find, listOf, makeIn, roots, shelfOf } from "./explore";
import { isAccount, isCloud } from "./explore-cloud";
import { insideOf } from "./explore-count";
import { all, OUTSIDE } from "./explore-lines";
import { carryAll, checkAll, rename } from "./explore-moves";
import { packNo, realOf, written, zipOf } from "./explore-path";
import type { ExploreAbout, ExploreCheck, ExploreEntry, ExploreFolder, ExploreFound, ExploreGoal, ExploreItem, ExplorePage, ExploreRoots, ExploreStep } from "./explore-types";
import { sureBackup, zipAbout, zipList } from "./explore-zip";
import { inOrder } from "./disk-files";
import { GUEST } from "./guests";
import { through } from "./pcs";
import { nonce, runFiles, type Action, type FileItem } from "./relay-files";
import { target, Unavailable, upgrade } from "./relay-pcs";
import { fileTag, inventory, type SourceFile } from "./relay-read";
import { virtualId, virtualPart, virtualPcs, type VirtualPart } from "./relay-virtual";
import { shipThere, stopShip } from "./ship";
import { phoneSend, SENDS, sendStep } from "./relay-send";
import { read, type Data } from "./store";
import type { Level } from "./types";
import { exploreAnswer } from "./virtual/explore";
import { standing as standingOn, stopBringing } from "./virtual/stores";
import type { World } from "./virtual/world";

// The backup file explorer for the phone: what there is, as the page has it, and moving, copying and deleting, which the page does by itself, see components/explorer/moves.ts and Put.tsx.
// An order of the phone has to be short, so what was chosen is called by an id. Only the PC that it lies on knows which path that is, and only while it has told it.
type Body = Record<string, unknown>;
const OFF = "폰에서 파일 관리 꺼짐", SETTING = "대시보드에서만 설정 가능", LOST = "목록이 바뀜. 새로 고침 필요", CHANGED = "확인한 뒤에 파일이 바뀜. 다시 확인 필요";
const SAME = "같은 저장소입니다", ONLY_CARD = "이 카드의 폴더에만 놓을 수 있음", NOT_OURS = "백업 파일이 아니라 보기만 가능", NO_ZIP = "가상 백업 파일은 열어 보기 불가";
const CHOSEN = 100, TOLD = 50, KEPT = 50_000, VALID = 5 * 60_000, COUNTING = 8000; // chosen at once, told one by one, ids that are remembered, ms that a question holds, ms that are waited for a count

const known = new Map<string, string>();
// The same on whichever PC it is asked for.
function idOf(pc: string, path: string) {
  const id = createHash("sha256").update(JSON.stringify([virtualId(pc) ? pc : "", path])).digest("base64url").slice(0, 16);
  known.delete(id);
  known.set(id, path);
  if (known.size > KEPT) known.delete(known.keys().next().value!);
  return id;
}
const pathOf = (id: string) => { const path = known.get(id); if (path === undefined) throw new Error(LOST); return path; };
const text = (e: unknown) => (e instanceof Error && !("code" in e) ? e.message : "처리 실패");
// Outside of the stores the phone can only look, whatever the page on this PC may do there: nothing is made, changed or deleted there, and nothing goes there.
async function isOut(path: unknown, part?: VirtualPart) {
  if (typeof path !== "string" || !path) throw new Error("처리 실패");
  return !(part ? (part.world.run(() => exploreAnswer(part.pc, "check", { to: path })) as ExploreCheck).goal?.depot : isCloud(path) ? !isAccount(path) : await shelfOf(path));
}
const partOf = (world: World | undefined, pc: string) => (world && virtualId(pc) ? world.run(() => virtualPart(world, pc)) : undefined);

// ---- Looking ----

// By what the phone calls a file everywhere else, as for a download. Without it there is none.
const nameOf = (id: string, from: string, name: string) => JSON.stringify([id, from, name]);
async function filesOn(part?: VirtualPart) {
  const files: SourceFile[] = [];
  await inventory(await read(), { page: 1, by: "file" }, part, (file) => { files.push(file); });
  return files;
}
async function tagsFor(entries: ExploreEntry[], part?: VirtualPart) {
  const its = entries.some((one) => one.file) ? await filesOn(part).catch(() => []) : [];
  return new Map(its.map(({ id, from, name, fid }) => [nameOf(id, from, name), fid]));
}
// The names of the folders that a line of a search lies in, from its store or disk down.
function whereIn({ way, store, path }: ExplorePage, entry: ExploreEntry) {
  const top = way.findIndex((step) => step.path === store?.path), names = way.slice(Math.max(0, top)).map((step, i) => (i === 0 && top >= 0 ? store!.name : step.name));
  return [...names, ...realOf(entry.path).slice(realOf(path).length).split(/[\\/|]/).filter(Boolean).slice(0, -1)].join(", ");
}

// Why a backup cannot be opened like a folder; empty when it can, and none of what is no zip or the like.
function packOf({ name, folder, file }: ExploreEntry, virtual: boolean) {
  const no = folder || !file || file.shape === "folder" ? undefined : packNo(name);
  return no === undefined ? {} : { pack: no || (virtual ? NO_ZIP : "") };
}
// In a zip. pick: why a file in it cannot be fetched, empty when it can.
async function inside(zip: string, { ask, ...body }: Body, acts: boolean) {
  await sureBackup(zip, acts);
  const line = ({ free, ...its }: ExploreEntry) => ({ ...its, id: idOf("", its.path), ...(!its.folder && { pick: acts ? free?.copy ?? "" : OFF }) });
  if (ask === "about") {
    const its = await zipAbout(body, acts);
    return { page: 1, pages: 1, total: 1, data: { ...its, entry: line(its.entry), ...(!isCloud(zip) && { address: written(String(body.path)) }) } };
  }
  if (ask !== "list") throw new Error("조회 불가");
  const its = await zipList(body, acts), deep = body.deep === true && !!body.word;
  return { page: 1, pages: 1, total: its.total, data: { ...its, entries: its.entries.map((one) => ({ ...line(one), ...(deep && { where: whereIn(its, one) }) })) } };
}

// Only the folders of the disks, to choose one for a new backup, see relay-add.ts.
async function pickIn(ask: unknown, { path, after, sort, down, word }: Body, part?: VirtualPart) {
  const body = { path, after, sort, down, word, pick: true }, asked = async <T>(what: string, real: () => Promise<T>): Promise<T> => (part ? part.world.run(() => exploreAnswer(part.pc, what, body)) as T : real());
  const answer = (data: object, total = 1) => ({ page: 1, pages: 1, total, data: { ...data, pick: true } });
  if (ask === "roots") {
    const its = await asked<ExploreRoots>("roots", () => roots(true));
    return answer({ whole: true, stores: its.stores.filter((one) => !one.cloud), drives: its.drives.filter((one) => !one.cloud) });
  }
  if (ask !== "list" || isCloud(path) || zipOf(path)) throw new Error("폴더만 선택 가능");
  const { entries, total, name, way, up, next, path: at } = await asked<ExplorePage>("list", () => listOf(body, true));
  return answer({ path: at, name, way, up, entries: entries.map(({ path, name, folder, bytes, at }) => ({ id: idOf(part?.pc ?? "", path), path, name, folder, bytes, at })), total, ...(next && { next }) }, total);
}

// acts: the phone may do something with files. If not, it sees only the stores, as a member who may only look does.
async function look({ ask, ...body }: Body, acts: boolean, part?: VirtualPart) {
  if (body.pick === true) return pickIn(ask, body, part);
  const zip = zipOf(body.path)?.zip;
  if (zip !== undefined) { if (part) throw new Error(NO_ZIP); return inside(zip, { ask, ...body }, acts); }
  const asked = async <T>(what: string, real: () => Promise<T>, its: Body = body): Promise<T> => (part ? part.world.run(() => exploreAnswer(part.pc, what, its)) as T : real());
  // out: it lies outside of the stores. What the page can do there, see outs.ts and explore-free.ts, the phone is not told of.
  const line = (its: ExploreEntry, tags?: Map<string, string>, out = false, entry: ExploreEntry = out ? { ...its, file: undefined } : its) => ({ ...entry, free: undefined, take: undefined, ...packOf(entry, !!part), ...(out && { no: all(OUTSIDE), ...(entry.folder && { drop: OUTSIDE }) }), id: idOf(part?.pc ?? "", entry.path), ...(entry.file && { file: { ...entry.file, main: undefined, fid: tags?.get(nameOf(entry.file.card.id, entry.file.place, entry.file.name)) } }), ...(!acts && { no: all(OFF), ...(entry.folder && { drop: OFF }) }) });
  const answer = (data: object, total = 1) => ({ page: 1, pages: 1, total, data });
  if (ask === "roots") {
    const its = await asked<ExploreRoots>("roots", () => roots(acts));
    return answer({ ...its, ...(!acts && { whole: false, drives: its.drives.filter((one) => one.cloud) }) });
  }
  if (ask === "list") {
    const its = await asked<ExplorePage>("list", () => listOf(body, acts));
    if (!acts && !its.store && !isAccount(its.path)) throw new Error("권한 없음. 저장소 안만 볼 수 있음");
    const tags = await tagsFor(its.entries, part), deep = body.deep === true && !!body.word, outs = new Set(its.store || !acts ? [] : await inOrder(its.entries, async ({ path }) => (await isOut(path, part) ? path : "")));
    return answer({ ...its, entries: its.entries.map((one) => ({ ...line(one, tags, outs.has(one.path)), ...(deep && { where: whereIn(its, one) }) })), into: its.into || SETTING, ...(!its.store && { make: OUTSIDE, drop: OUTSIDE }), ...(!acts && { make: OFF, drop: OFF, ...(its.send !== undefined && { send: OFF }) }) }, its.total);
  }
  const named = async () => {
    const files = (await filesOn(part)).filter((file) => file.fid === body.fid);
    if (files.length !== 1) throw new Error("백업 파일이 저장 위치에 없음");
    return { job: files[0].id, place: files[0].from, name: files[0].name };
  };
  // How many files a backup holds. Each question and its answer go over the relay, so a long count is waited for here, and only then is it asked again.
  if (ask === "inside") {
    if (part) throw new Error(NO_ZIP);
    const wish = await named(), until = Date.now() + COUNTING;
    let its = await insideOf(wish, acts);
    while ("seen" in its && Date.now() < until) its = await insideOf(wish, acts);
    return answer(its);
  }
  if (ask === "find") {
    const wish = body.fid !== undefined ? await named() : body;
    const its = await asked<ExploreFound>("find", () => find(wish, acts), wish);
    return answer({ ...its, ...(its.entry && { entry: line(its.entry, await tagsFor([its.entry], part), await isOut(its.entry.path, part)) }) });
  }
  if (ask !== "about") throw new Error("조회 불가");
  const its = await asked<ExploreAbout>("about", () => about(body, acts));
  const { path, file } = its.entry, files = file ? await filesOn(part).catch(() => []) : [], others = files.filter((one) => one.id === file!.card.id && one.name === file!.name && one.from !== file!.place && one.at === file!.at);
  const stores = others.length ? (await asked<ExploreRoots>("roots", () => roots(acts), {})).stores : [];
  const also = await inOrder(others, async ({ id, from, name, depot }) => {
    const store = stores.find((one) => one.id === depot) ?? stores.find((one) => !one.shared && one.cards.some((card) => card.id === id) && (one.id === from || from.startsWith(`store ${one.id} `)));
    const wish = { job: id, place: from, name }, lies = store && await asked<ExploreFound>("find", () => find(wish, acts), wish).catch(() => undefined);
    return lies && { path: lies.path, name: store.name, role: store.role, shared: store.shared, ...(store.cloud && { cloud: store.cloud }) };
  });
  return answer({ ...its, entry: line(its.entry, new Map(files.map((one) => [nameOf(one.id, one.from, one.name), one.fid])), await isOut(path, part)), ...(!isCloud(path) && { address: realOf(path) }), ...(file && { also: also.filter((one) => !!one) }) });
}

// ---- What is to be done ----

// fids, store: as the lists of files call them, see relay-files.ts. That is for what goes to a store of another PC, and is answered in the shape of there.
type What = { ids?: string[]; to?: string; fids?: string[]; store?: string };
type Order = What & { act: Action };
type Inspected = ExploreCheck & { fids?: Record<string, string> }; // fids: by the path
const some = (its: unknown, most: number, shape: RegExp): its is string[] => Array.isArray(its) && !!its.length && its.length <= most && new Set(its).size === its.length && its.every((id) => typeof id === "string" && shape.test(id));
const ACTS = ["move", "copy", "delete"];
export const levelOf = ({ act, overwrite, ask }: Body): Level => (ask !== undefined ? "view" : act === "folder" || act === "inspect" || (SENDS.includes(String(act)) && overwrite !== true) || (act === "copy" && overwrite !== true) ? "edit" : "delete");
function orderOf({ act, ids, to, fids, store, overwrite, check }: Body): Order {
  const marks = overwrite === undefined || (typeof overwrite === "boolean" && check !== true && act !== "delete");
  if (fids !== undefined) {
    if ((act !== "move" && act !== "copy") || !marks || ids !== undefined || to !== undefined || !some(fids, 50, /^[\w-]{43}$/) || typeof store !== "string" || !store) throw new Error("처리 실패");
    return { act, fids, store };
  }
  if (!ACTS.includes(String(act)) || !marks || !some(ids, CHOSEN, /^[\w-]{16}$/) || (act === "delete" ? to !== undefined : typeof to !== "string" || !to)) throw new Error("처리 실패");
  return { act: act as Action, ids, ...(act !== "delete" && { to: to as string }) };
}

// Where it lies and where it goes: empty is this PC, else one that is connected here or a virtual one.
export type Route = { from: string; to: string; world?: World };
async function askPeer<T>(pc: string, body: Body, owner = ""): Promise<T> {
  const reply = await through(pc, levelOf(body), "POST", "/api/jobs/phone-explore", { owner, body }, "phone");
  const { why, result } = (reply.body ?? {}) as { why?: string; result?: T };
  if (reply.status !== 200 || (why === undefined && result === undefined)) throw new Unavailable(upgrade);
  if (why !== undefined) throw new Unavailable(why);
  return result!;
}
async function inspect(pc: string, what: What, world?: World): Promise<Inspected> {
  if (pc && !virtualId(pc)) return askPeer(pc, { act: "inspect", ...what });
  const { ids, fids, store } = what, part = partOf(world, pc), asked = async (way: string, body: Body) => part!.world.run(() => exploreAnswer(pc, way, body));
  let { to } = what, named: Record<string, string> | undefined;
  if (store !== undefined) {
    const { stores } = part ? await asked("roots", {}) as ExploreRoots : await roots(true);
    to = stores.find((one) => one.shared && one.id === store)?.path;
    if (to === undefined) throw new Error("없는 저장 위치");
  }
  if (fids) {
    const wanted = new Set(fids), files = (await filesOn(part)).filter((one) => wanted.has(one.fid));
    named = Object.fromEntries((await inOrder(files, async ({ id, from, name, fid }) => {
      const wish = { job: id, place: from, name }, found = await (part ? asked("find", wish) as Promise<ExploreFound> : find(wish, true)).catch(() => undefined);
      return found?.entry ? [[found.entry.path, fid] as const] : [];
    })).flat());
  }
  const paths = ids?.map(pathOf) ?? (named && Object.keys(named)), body = { ...(paths?.length && { paths }), ...(to !== undefined && { to }) };
  const its = part ? await asked("check", body) as ExploreCheck : await checkAll(body);
  for (const { entry, of } of its.items) if (!of && await isOut(entry.path, part)) entry.no = all(OUTSIDE);
  for (const one of its.folders) if (await isOut(one.path, part)) { one.no = all(OUTSIDE); delete one.swift; }
  if (its.goal && await isOut(to, part)) its.goal.no = OUTSIDE;
  return { ...its, ...(named && { fids: named }) };
}

type Goal = NonNullable<FileItem["target"]>;
const same = (a: string, b = "") => a.normalize("NFC").toUpperCase() === b.normalize("NFC").toUpperCase();
// The store that one of them goes to, or why it cannot go there.
function goalFor({ entry: { file, no }, rel, here }: ExploreItem, goal: ExploreGoal, { from, to }: Route): { target?: Goal; why: string } {
  if (goal.no) return { why: goal.no };
  if (!file) return { why: no?.copy ?? NOT_OURS };
  if (here) return { why: SAME };
  if (goal.job && (goal.job !== file.card.id || from !== to || file.guest)) return { why: "다른 백업 카드의 저장소" };
  const sub = [goal.sub, rel].filter(Boolean).join("/"), own = !sub || same(sub, goal.homes[file.card.id]), far = !!goal.cloud || from !== to || !!file.guest;
  // What comes from another PC, or goes into a cloud, always lies in the folder that its card has there.
  if (!own && (goal.store || far || virtualId(file.card.id))) return { why: ONLY_CARD };
  return { why: "", target: { id: goal.depot ?? goal.store!, name: goal.title, kind: goal.cloud ? "cloud" : "folder", free: goal.free, shared: !!goal.depot, tag: "", ...(sub && goal.depot && !far && !virtualId(file.card.id) && { sub }) } };
}

type Plan = { tags: Map<string, string>; items: FileItem[]; there: FileItem[]; stays: { id?: string; name: string; why: string }[]; swift: ExploreFolder[]; folders: ExploreFolder[]; goal?: ExploreGoal; mark: string };
async function planOf({ act, ids, fids, to, store }: Order, route: Route): Promise<Plan> {
  const cross = route.from !== route.to, into = { ...(to !== undefined && { to }), ...(store !== undefined && { store }) }, its = await inspect(route.from, { ...(ids && { ids }), ...(fids && { fids }), ...(!cross && into) }, route.world), goal = cross && act !== "delete" ? (await inspect(route.to, into, route.world)).goal : its.goal;
  if (act !== "delete" && !goal || fids && !its.fids) throw new Error(upgrade); // it has a version that does not know of these names
  if (act !== "delete" && goal!.no) for (const one of its.folders) one.no[act] = goal!.no; // not even the folders themselves
  const tags = new Map(Object.entries(its.fids ?? {}).map(([path, fid]) => [idOf(route.from, path), fid]));
  const folders = its.folders.filter((one) => !one.no[act]), swift = folders.filter((one) => act === "move" && one.swift && !cross), left = new Set(its.folders.filter((one) => one.no[act]).map((one) => one.path)), quick = new Set(swift.map((one) => one.path));
  const stays: Plan["stays"] = its.folders.flatMap((one) => (one.no[act] ? [{ name: one.name, why: one.no[act] }] : []));
  const rows = await inOrder(its.items.filter(({ of }) => !of || (!left.has(of) && !quick.has(of))), async (item): Promise<{ id: string; item?: FileItem; name: string; why: string }> => {
    const { entry } = item, { file, name } = entry, id = idOf(route.from, entry.path), no = entry.no?.[act] ?? "", { target: store, why } = act === "delete" ? { why: file ? "" : NOT_OURS } : goalFor(item, goal!, route);
    if (!file || why || no) return { id, name, why: why || no || NOT_OURS };
    const virtual = virtualId(file.card.id), one: FileItem = { file: { fid: id, id: file.card.id, name: file.name, from: file.place, bytes: entry.bytes, virtual }, size: entry.bytes ?? 0, tag: "", target: store, ...(cross && { route: { pc: route.from, to: route.to } }) };
    if (!store) return { id, item: one, name, why: "" };
    const wish = { id: file.card.id, name: file.name, from: file.place, pc: route.from, to: route.to, depot: store.id }, far = store.kind === "cloud" || cross || !!file.guest;
    let there: Standing | undefined;
    try {
      // On one PC it is known already which of them lie there.
      if (virtual) there = route.world!.run(() => standingOn(wish.id, wish));
      else if (far) there = await shipThere(wish, "edit");
      else if (item.there) there = await standing(wish.id, { name: wish.name, from: wish.from, [store.shared ? "depot" : "store"]: store.id, ...(store.sub && { sub: store.sub }) });
    } catch (e) { return { id, name, why: text(e) }; }
    return there?.same ? { id, name, why: SAME } : { id, item: { ...one, there }, name, why: "" };
  });
  const items = rows.flatMap((one) => one.item ?? []);
  stays.push(...rows.filter((one) => !one.item).map(({ id, name, why }) => ({ id, name, why })));
  const met = new Set(tags.values());
  for (const fid of fids ?? []) if (!met.has(fid)) { tags.set(fid, fid); stays.push({ id: fid, name: "", why: "백업 파일이 저장 위치에 없음" }); }
  const mark = fileTag([items.map((i) => [i.file.fid, i.size, i.there?.there?.mark]), stays, folders.map((one) => [one.path, one.files, one.bytes]), goal?.depot, goal?.store, goal?.sub]);
  return { tags, items, there: items.filter((one) => one.there?.there), stays, swift, folders: folders.filter((one) => !quick.has(one.path)), goal, mark };
}

type Ticket = { owner: string; order: string; mark: string; until: number };
const tickets = new Map<string, Ticket>(), running = new Map<string, { owner: string; stop: () => void }>();
const sum = (some: { size: number }[]) => some.reduce((n, one) => n + one.size, 0);

// A question, a start, or something that is done at once. What goes on after a start is followed by way of fileStep.
export async function exploreStep(body: Body, owner: string, name: string, route: Route, allowed = () => true): Promise<object> {
  const { act } = body, part = partOf(route.world, route.from);
  if (act === "inspect") return inspect(route.from, { ids: body.ids, to: body.to, fids: body.fids, store: body.store } as What, route.world);
  if (act === "stop") {
    const one = typeof body.once === "string" ? running.get(body.once) : undefined;
    if (!one || one.owner !== owner) throw new Error("복사 중이 아님");
    one.stop();
    return { state: "ok" };
  }
  if (act === "folder" || act === "rename") {
    if (await isOut(body.path, part)) throw new Error(OUTSIDE);
    const its = { path: body.path, name: body.name }, done = part ? part.world.run(() => exploreAnswer(part.pc, String(act), its)) as ExploreStep : await (act === "folder" ? makeIn : rename)(its);
    return { state: "ok", ...done, id: idOf(route.from, done.path) };
  }
  const order = orderOf(body), key = JSON.stringify([order, route.from, route.to]), cross = route.from !== route.to;
  let ticket: Ticket | undefined;
  if (body.check !== true) {
    ticket = typeof body.once === "string" ? tickets.get(body.once) : undefined;
    if (!ticket || ticket.owner !== owner || ticket.until <= Date.now() || ticket.order !== key) throw new Error("다시 확인 필요");
    tickets.delete(String(body.once));
  }
  const plan = await planOf(order, route), { items, there, stays, swift, folders, goal } = plan, { act: way } = order;
  if (!allowed()) throw new Error(OFF);
  const quick = { count: swift.reduce((n, one) => n + one.files, 0), size: swift.reduce((n, one) => n + one.bytes, 0) };
  const bare = way === "delete" ? folders.filter((one) => !one.files) : [], total = quick.count + bare.length; // bare: empty folders, each of them counts as one that is done
  const full = goal?.free != null && sum(items.filter((one) => !one.there?.there)) > goal.free;
  if (!ticket) {
    const once = nonce(), until = Date.now() + VALID, any = !full && (items.length > 0 || swift.length > 0 || folders.length > 0);
    if (any) { tickets.set(once, { owner, order: key, mark: plan.mark, until }); setTimeout(() => tickets.delete(once), VALID).unref(); }
    const cards = way === "copy" ? [] : [...new Map([...swift, ...folders].flatMap((one) => one.cards).map((card) => [card.id, card.name])).values()];
    const stores = bare.flatMap((one) => one.store ?? []); // they stay known as stores, and the next backup makes their folders again
    if (order.fids) return {
      state: "ok", ...(any && { once }), ...(there.length && { there: there.map(({ file, there: its }) => ({ fid: plan.tags.get(file.fid), name: file.name, size: its!.sent?.bytes, at: its!.sent?.at, has: { size: its!.there!.bytes, at: its!.there!.at } })) }),
      count: items.length, size: sum(items), refused: [...stays.map(({ id, why }) => ({ fid: plan.tags.get(id!), why })), ...(full ? items.map(({ file }) => ({ fid: plan.tags.get(file.fid), why: "용량 부족" })) : [])],
    };
    return {
      state: "ok", ...(any && { once }), ...(full && { why: "용량 부족" }), count: items.length + quick.count, size: sum(items) + quick.size, title: goal?.title ?? "", free: goal?.free ?? null, folders: swift.length + folders.length, cards, ...(way === "delete" && { empty: bare.length, stores }),
      there: there.slice(0, TOLD).map(({ file, there: its }) => ({ id: file.fid, name: file.name, size: its!.sent?.bytes, at: its!.sent?.at, has: { size: its!.there!.bytes, at: its!.there!.at } })), thereCount: there.length, stays: stays.slice(0, TOLD), staysCount: stays.length,
    };
  }
  if (ticket.mark !== plan.mark) throw new Error(CHANGED);
  const over = body.overwrite === true, sent = over ? items : items.filter((one) => !one.there?.there), skipped = items.length - sent.length, extra: { id: string; name: string; why: string }[] = [], once = String(body.once);
  // A folder that stays in its store only gets another path. Of the others only the folders themselves are left, once their files have gone.
  const carry = async (its: ExploreFolder[]) => {
    if (!its.length || cross) return true;
    return carryAll({ paths: its.map((one) => one.path), ...(order.to !== undefined && { to: order.to }), move: way !== "copy" }, true).then(() => true, (e) => { extra.push({ id: "", name: its.length === 1 ? its[0].name : "", why: text(e) }); return false; });
  };
  if (full && sent.length) throw new Error("용량 부족");
  let moved = 0;
  const before = async () => { if (await carry(swift)) moved += quick.count; };
  const after = async () => { await carry(folders.filter((one) => !bare.includes(one))); for (const one of bare) if (await carry([one])) moved++; };
  if (!sent.length) {
    await before();
    await after();
    if (order.fids) return { state: "ok", done: 0, failed: [], count: 0, percent: 100 };
    return { state: extra.length ? "failed" : "ok", done: moved, count: total, percent: 100, skipped, failed: extra, failedCount: extra.length };
  }
  const names = new Map(sent.map(({ file }) => [file.fid, file.name]));
  let stopped = false, current: FileItem | undefined;
  const halt = ({ file, target: store, route: its }: FileItem) => (way === "delete" ? undefined : file.virtual ? route.world!.run(() => stopBringing(file.id)) : store!.kind === "cloud" || its || file.from.startsWith(GUEST) ? stopShip(file.id) : stopCopy(file.id));
  const follow = runFiles(owner, name, { act: way, pc: route.from, fids: [] }, over, { items: sent, refused: [], size: sum(sent) }, part, allowed, { name: sent[0].file.name, to: goal?.title }, {
    before, after: async () => { if (!stopped) await after(); }, say: text, stopped: () => stopped, begins: (item) => { current = item; }, ends: () => { running.delete(once); },
    tell: ({ state, done, count, percent, failed }) => {
      if (order.fids) return { state, done, failed: failed.map(({ fid, why }) => ({ fid: plan.tags.get(fid) ?? fid, why })), count, percent };
      const all = [...extra, ...failed.map(({ fid, why }) => ({ id: fid, name: names.get(fid) ?? "", why }))];
      return { state: state === "ok" && extra.length ? "failed" : state, done: done + moved, count: count + total, percent, skipped, failed: all.slice(0, TOLD), failedCount: all.length, ...(stopped && { stopped }) };
    },
  });
  // What is at its very end cannot be stopped any more. Nothing comes after it then.
  running.set(once, { owner, stop: () => { stopped = true; try { if (current) halt(current); } catch { /* It ends by itself. */ } } });
  if (order.fids) return { state: "running", follow, count: sent.length, done: 0, failed: [], percent: 0 };
  return { state: "running", follow, done: 0, count: sent.length + total, percent: 0, skipped, failed: [], failedCount: 0 };
}

// ---- From the phone ----

function sideOf(d: Data, pc: unknown, world?: World) {
  if (typeof pc !== "string" || !pc) throw new Unavailable("처리 실패");
  if (!virtualId(pc)) return target(d, pc) ?? "";
  if (!world || !d.dev || !virtualPcs(world).some((one) => one.id === pc && one.online)) throw new Unavailable("PC 연결 끊김");
  return pc;
}
// peer: the PC that does it all by itself. What goes from one PC to another is looked after here.
export function routeFor(d: Data, { pc, toPc }: Body, world?: World): Route & { peer?: string } {
  const from = sideOf(d, pc, world), to = toPc === undefined ? from : sideOf(d, toPc, world);
  if (from !== to && !!virtualId(from) !== !!virtualId(to)) throw new Unavailable("가상 PC와 실제 PC 사이는 불가");
  return { from, to, world, ...(from && from === to && !virtualId(from) && { peer: from }) };
}
export async function exploreRead(d: Data, request: Body, world?: World) {
  const { from, peer } = routeFor(d, { pc: request.pc }, world), { ask, path, after, sort, down, word, deep, eggs, job, place, name, fid } = request, pick = request.pick === true, can = d.notify?.phone;
  if (typeof ask !== "string" || request.pcs !== undefined || request.not !== undefined) throw Error();
  const acts = pick || !!can?.files, body = { ask, path, after, sort, down, word, deep, eggs, job, place, name, fid, ...(pick && { pick }) };
  if (pick && !can?.add && !can?.stores) throw new Unavailable("폰에서 백업 추가 꺼짐");
  return told(async () => {
    const its = await (peer ? askPeer<Awaited<ReturnType<typeof look>>>(peer, { ...body, acts }) : look(body, acts, partOf(world, from)));
    if (pick && (its.data as { pick?: true }).pick !== true) throw new Unavailable(upgrade); // it has a version that tells of files too
    return its;
  });
}
export const exploreOrder = (d: Data, request: Body, owner: string, name: string, world: World | undefined, allowed: () => boolean) => told<object>(() => {
  const { act, ids, to, fids, store, path, name: called, check, once, overwrite } = request;
  if (act === "inspect") throw new Unavailable("처리 실패");
  const route = routeFor(d, request, world);
  if (act === "send" || act === "mirror") {
    if (virtualId(route.from) || request.toPc !== undefined) throw new Unavailable("가상 PC에는 폰 파일 보내기 불가");
    const { peer } = route;
    return phoneSend(request, (its) => (peer ? askPeer<object>(peer, its, owner) : sendStep(its, owner, name)), !!peer, allowed);
  }
  if (SENDS.includes(String(act))) throw new Unavailable("처리 실패"); // only behind a pass, or by another PC
  const body = { act, ids, to, fids, store, path, name: called, check, once, overwrite };
  return route.peer ? askPeer<object>(route.peer, body, owner) : exploreStep(body, owner, name, route, allowed);
});
// The reasons are in words that can be shown.
async function told<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (e) { throw e instanceof Unavailable ? e : new Unavailable(text(e)); }
}

// Asked by the PC that the phone is connected with. level: how much that may do here.
export async function explorePeer(body: Body, owner: unknown, name: string, may: (level: Level) => boolean) {
  try {
    if (!may(levelOf(body))) throw new Error(body.act === "mirror" ? "폰 백업 권한 없음" : "권한 없음"); // told apart from a version that does not know of it, see relay-send.ts
    if (body.ask !== undefined) {
      if (body.pick === true && !may("edit")) throw new Error("권한 없음");
      return { result: await look(body, body.acts === true && may("edit")) };
    }
    if (typeof owner !== "string" || (!owner && body.act !== "inspect")) throw new Error("권한 없음");
    if (SENDS.includes(String(body.act))) return { result: await sendStep(body, owner, name) };
    return { result: await exploreStep(body, owner, name, { from: "", to: "" }) };
  } catch (e) { return { why: text(e) }; }
}
