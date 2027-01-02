import path from "node:path";
import { handed } from "./chain-read";
import { randomBytes } from "node:crypto";
import { FIXED } from "./fixed";
import { copyView, notCopying, storesOf } from "./copies";
import { allStores, ownStore, titled } from "./depot-place";
import { afresh, copyThere, inCloud, onDisk, STORE } from "./disk-files";
import { carry, downloadCopy, standing, type Standing } from "./disk-moves";
import { accountMail } from "./cloud-accounts";
import { copyOnDisk, grantPhone, locate } from "./download";
import { given } from "./lock";
import { isLast } from "./disk-view";
import { deleting, drop, verify, type TaskView } from "./disks";
import { KEEPS, LOCKED, refuseLocked } from "./file-marks";
import { checkCopyPath, GUEST } from "./guests";
import { mask } from "./log";
import { sendingCard } from "./parcels";
import { asOne, follow as watch, placeTitle } from "./operations";
import { isListed, only, placesOf } from "./places";
import { kindOf } from "./relay-eggs";
import { fileTag, inventory, safe, type EggSource, type SourceFile } from "./relay-read";
import { virtualId, virtualPart, virtualPcs, type VirtualPart } from "./relay-virtual";
import { knownCapacity, onDisk as diskRoom } from "./room";
import { plainName } from "./steps";
import { ship, shippingCard, shipThere, shipView } from "./ship";
import { bucketOf } from "./steps";
import { CHANGED as SWAPPED } from "./swap";
import { addAct, read, readHistory, shared, update, type Data } from "./store";
import type { Job } from "./types";
import { lacking, storeFields } from "./validate";
import { disksAnswer } from "./virtual/disks";
import { mailOn } from "./virtual-id";
import { depotsOf, send, standing as standingOn } from "./virtual/stores";
import { faultOf, isBusy, keptOf, stir, type World } from "./virtual/world";

type Body = Record<string, unknown>;
type Failure = { fid: string; why: string };
type Choice = { id: string; name: string; kind: string; free: number | null; shared: boolean; tag: string; own?: true; account?: string; bucket?: string }; // own: of that very card
// there: the file with that name that lies in the store already
// sub: another folder there than that of its card; route: from one PC to another
type Item = { file: SourceFile; target?: Choice & { sub?: string }; size: number; tag: string; there?: Standing; route?: { pc: string; to: string } };
export type FileItem = Item;
type Check = { items: Item[]; refused: Failure[]; size: number };
export type Action = "copy" | "move" | "delete";
type Order = { act: Action; fids: string[]; pc: string; store?: string };
const CHANGED = "백업 파일 또는 저장소 변경";
const FULL = "빈 용량이 모자람";
const BUSY = "진행 중";
const LAST = "마지막 성공 백업은 삭제 불가";
export const nonce = () => randomBytes(24).toString("base64url");
const why = (e: unknown) => {
  const text = e instanceof Error ? e.message : String(e);
  if (/ENOSPC|용량이 모자|공간이 부족/.test(text)) return FULL;
  return [CHANGED, FULL, BUSY, LAST, "이미 그 저장소에 있음", "백업 중. 끝난 뒤 가능", "동기화 백업은 삭제 불가",
    "백업할 때와 내용이 달라 삭제 불가", "연결 끊김", "취소됨", SWAPPED, LOCKED, KEEPS].includes(text) ? text : "백업 파일 확인 또는 처리 불가";
};

export function orderOf(b: Body): Order {
  const { act, pc, fids, store } = b;
  if (typeof act !== "string" || !["copy", "move", "delete"].includes(act) ||
      (b.check !== undefined && typeof b.check !== "boolean") ||
      typeof pc !== "string" || !pc || b.pcs !== undefined || b.not !== undefined ||
      !Array.isArray(fids) || !fids.length || fids.length > 50 || new Set(fids).size !== fids.length ||
      !fids.every(id => typeof id === "string" && /^[\w-]{43}$/.test(id)) ||
      (act === "delete" ? store !== undefined : typeof store !== "string" || !store)) throw Error();
  return { act: act as Action, pc, fids, store: store as string | undefined };
}

function simulated(d: Data, pc: string, world?: World) {
  if (!world || !d.dev) return;
  const id = pc === d.relay?.pc ? "" : virtualPcs(world).find(p => p.id === pc && p.online)?.id;
  if (id !== undefined) return world.run(() => virtualPart(world, id));
}

async function choices(d: Data, id: string, part?: VirtualPart): Promise<Choice[]> {
  const choice = (id: string, title: string, kind: string, free: number | null, shared: boolean, root: unknown, about: Pick<Choice, "own" | "account" | "bucket"> = {}) => ({
    id, name: /[\\/:@]/.test(title) ? "영구 저장소" : safe(title, "영구 저장소"), kind, free, shared, tag: fileTag([id, kind, shared, root]), ...about,
  });
  if (virtualId(id)) {
    if (!part) return [];
    return part.world.run(() => {
      const pc = part.world.pcs.find(p => p.id === part.pc);
      if (!part.jobs.some(j => j.id === id) && ![...part.world.stores.guests].some(g => g.id === id && g.pc === part.pc)) return [];
      const job = part.jobs.find(j => j.id === id), mine = new Set([...job?.stores?.map(s => s.depot?.id) ?? [], ...job?.cloudStores?.map(s => s.id) ?? []]);
      return (pc ? depotsOf(pc) : []).filter(s => s.copy && !s.lacks).map(s =>
        choice(s.id, s.title, kindOf(s.drive), s.room?.free ?? null, true, [s.dest, s.drive],
          { ...(mine.has(s.id) && { own: true }), bucket: bucketOf(s.drive), account: s.drive && !bucketOf(s.drive) ? mailOn(pc!.id) : undefined }));
    });
  }
  if (part?.pc) return [];
  const job = d.jobs.find(j => j.id === id && !j.draft);
  if (!job && !d.guests?.some(g => g.job.id === id)) return [];
  const all = allStores(d);
  const destinations = all.filter(s => s.copy && !s.pending && ownStore(s, id) && !lacking(s)).map(s => ({
    id: s.id, title: titled(all, s), dest: s.dest, drive: s.drive, shared: true,
  }));
  if (job) for (const s of storesOf(job.stores)) if (!s.depot) destinations.push({ ...s, shared: false, drive: undefined });
  const usable = destinations.filter(s => !!s.dest || s.drive).flatMap(s => {
    let sub = job?.stores?.find(t => t.depot?.id === s.id)?.depot?.sub;
    if (s.shared && !s.drive && job && !sub) {
      const stores = job.stores ?? [];
      const sent = stores.map(t => t.depot ? { id: t.id, share: "yes", depot: t.depot.id } : { id: t.id, dest: t.dest });
      try {
        sub = storeFields([...sent, { share: "yes", depot: s.id }], job, d.jobs.filter(j => j !== job),
          { depots: d.depots ?? [], gone: d.trash?.map(t => t.job), job }, stores).at(-1)?.depot?.sub;
      } catch { return []; }
    }
    return [{ ...s, sub }];
  });
  const mine = new Set([...job?.stores?.map(s => s.depot?.id) ?? [], ...d.cardClouds?.filter(s => s.owner === id).map(s => s.link) ?? []]);
  return Promise.all(usable.map(async s => {
    const room = s.drive ? knownCapacity(s.drive) : await diskRoom(s.dest);
    return choice(s.id, s.title, kindOf(s.drive), room?.free ?? null, s.shared,
      [s.dest, s.drive, job?.name, s.sub],
      { ...((!s.shared || mine.has(s.id)) && { own: true }), account: s.drive && accountMail(s.drive), bucket: bucketOf(s.drive) });
  }));
}

export async function phoneStores(d: Data, pc: string, card: unknown, world?: World) {
  if (!card || typeof card !== "string") throw Error();
  const part = simulated(d, pc, world);
  if (virtualId(pc) && (!part?.pc || !virtualId(card))) throw Error();
  const stores = await choices(d, card, part);
  return stores.map(({ id, name, kind, free, own, account, bucket }) => ({ id, name, kind, free, own, account, bucket }));
}

async function original(job: Job, f: SourceFile, act: Action) {
  const log = await readHistory(job.id), all = placesOf(job), place = all.find(p => p.id === f.from);
  if (!place || !isListed(place)) throw Error(CHANGED);
  const list = await (place.drive ? inCloud : onDisk)(only(job, place), place.id, all.length === 1, log, undefined, true);
  const matching = list.filter(k => !k.sync && k.name === f.name);
  if (matching.length !== 1 || !matching[0].stamp) throw Error(CHANGED);
  if (act !== "copy" && isLast(job, log, await afresh(job, log), f.from, f.name)) throw Error(LAST);
  const size = await verify(job, place, f.name, log);
  return { size, stamp: matching[0].stamp };
}

// The owning PC alone can resolve its opaque file IDs. Never take a path from the phone.
export async function phoneFile(d: Data, fid: string) {
  if (typeof fid !== "string" || !/^[\w-]{43}$/.test(fid)) throw Error();
  const matches: EggSource[] = [];
  await inventory(d, { page: 1, by: "file" }, undefined, undefined, f => { if (f.fid === fid) matches.push(f); });
  if (matches.length !== 1) throw Error();
  const file = matches[0], { id, from, name } = file;
  if (file.virtual || virtualId(id) || !name || /[\\/:\0]/.test(name) || name === "." || name === "..") throw Error();
  if (from.startsWith(GUEST) || from.startsWith(STORE)) return grantPhone(await given((await downloadCopy(id, from, name)).found, id));
  const job = d.jobs.find(j => j.id === id && !j.draft);
  const place = job && placesOf(job).find(p => p.id === from && isListed(p));
  if (!job || !place || !file.at) throw Error();
  await original(job, file, "copy");
  const found = !place.drive && file.dir ? await copyOnDisk(file.dir, path.join(file.dir, name), name) : await locate(only(job, place), name);
  if (!found) throw Error();
  return grantPhone(await handed(only(job, place), found));
}

const ships = (target: Choice, from: string) => target.kind !== "folder" || from.startsWith(GUEST);
async function inspect(d: Data, file: SourceFile, order: Order, part?: VirtualPart): Promise<Item> {
  const { id, name, from, virtual } = file;
  if (virtual !== virtualId(id) || !name || /[\\/:\0]/.test(name) || name === "." || name === "..") throw Error(CHANGED);
  const stores = order.store ? (await choices(d, id, part)).filter(s => s.id === order.store) : [];
  if (order.store && stores.length !== 1) throw Error(CHANGED);
  const target = stores[0];
  if (target && (target.id === file.depot || from.startsWith(STORE + target.id + " "))) throw Error("이미 그 저장소에 있음");
  let size = file.bytes, stamp = "";
  if (virtual) {
    if (!part) throw Error(CHANGED);
    part.world.run(() => {
      const job = part.world.jobs.get(id);
      if (!job || job.method === "sync" || isBusy(job) || part.world.stores.routes.has(id) || part.world.tasks.by.get(part.pc)?.task.over === false) throw Error(BUSY);
      if (order.act !== "copy" && !from.startsWith(STORE) && keptOf(job)[0]?.at === file.at) throw Error(LAST);
      if (!from.startsWith(STORE) && faultOf(job).changed?.includes(name)) throw Error(CHANGED);
    });
  } else {
    if (part?.pc || shared.active.has(id) || shippingCard(id) || sendingCard(id) || d.state[id]?.status === "running" || deleting()) throw Error(BUSY);
    notCopying(id);
    if (order.act === "delete") await refuseLocked({ job: id, place: from, name });
    const job = d.jobs.find(j => j.id === id && !j.draft);
    if (from.startsWith(GUEST)) {
      if (target && !target.shared) throw Error(CHANGED);
      await downloadCopy(id, from, name);
    } else {
      if (!job || !file.at) throw Error(CHANGED);
      if (job.method === "sync") throw Error("동기화 백업은 삭제 불가");
      if (from.startsWith(STORE)) {
        const store = storesOf(job.stores).find(s => from.startsWith(STORE + s.id + " "));
        if (!store) throw Error(CHANGED);
        const copy = await copyThere(job, store, from, name, true);
        await checkCopyPath(store.dest, copy.file);
        size = copy.bytes;
      } else {
        ({ size, stamp } = await original(job, file, order.act));
      }
    }
  }
  if (size === null || !Number.isSafeInteger(size) || size < 0 || file.bytes !== null && size !== file.bytes) throw Error(CHANGED);
  if (target && target.free !== null && size > target.free) throw Error(FULL);
  let there: Standing | undefined;
  if (target) {
    const wish = { id, name, from, pc: virtual ? part!.pc : "", to: virtual ? part!.pc : "", depot: target.id };
    there = virtual ? part!.world.run(() => standingOn(id, wish)) : !ships(target, from) ? await standing(id, { name, from, [target.shared ? "depot" : "store"]: target.id })
      : d.guests?.some(g => g.job.id === id && (g.name === name || plainName(g.name) === name)) ? await shipThere(wish, "edit") : undefined;
    if (there?.same) throw Error("이미 그 저장소에 있음");
  }
  return { file, size, target, there, tag: fileTag([file.fid, stamp, size, target?.tag, there?.there?.mark]) };
}

async function check(d: Data, order: Order, part?: VirtualPart): Promise<Check> {
  const found = new Map<string, SourceFile | null>(), wanted = new Set(order.fids);
  await inventory(d, { page: 1, by: "file" }, part, f => {
    if (wanted.has(f.fid)) found.set(f.fid, found.has(f.fid) ? null : f);
  });
  const items: Item[] = [], refused: Failure[] = [];
  let size = 0;
  for (const fid of order.fids) {
    try {
      const file = found.get(fid);
      if (!file) throw Error(CHANGED);
      const item = await inspect(d, file, order, part);
      const free = item.target?.free;
      if (free != null && size + item.size > free) throw Error(FULL);
      items.push(item);
      size += item.size;
    } catch (e) { refused.push({ fid, why: why(e) }); }
  }
  return { items, refused, size };
}

type Track = { share: number; ended?: { good: boolean; text: string } };
async function launch(item: Item, act: Action, overwrite: boolean, part?: VirtualPart): Promise<() => Track> {
  const { file: { id, name, from, virtual }, target, route } = item;
  if (act === "delete") {
    const tasks = part?.world.tasks;
    const task = virtual ? part!.world.run(() => {
      const started = disksAnswer(part!.pc, "drop", new URLSearchParams(), { id, name, place: from, single: true }) as TaskView;
      const current = part!.world.tasks.by.get(part!.pc)!.task;
      if (current.id !== started.id) throw Error();
      return current;
    }) : await drop(id, from, name, false, true);
    return () => {
      if (virtual && tasks !== part?.world.tasks) throw Error(CHANGED);
      return { share: 0, ended: task.over ? { good: task.rows[0].state === "gone", text: task.rows[0].why ?? "" } : undefined };
    };
  }
  if (!target) throw Error(CHANGED);
  const move = act === "move", over = overwrite ? item.there?.there?.mark : undefined;
  if (virtual) {
    const { world, pc } = part!;
    world.run(() => send(id, { name, from, pc, to: route?.to ?? pc, depot: target.id, over }, move));
    const stores = world.stores;
    return () => {
      if (stores !== world.stores) throw Error(CHANGED);
      return stores.going.get(id)!.copying;
    };
  }
  if (route || ships(target, from)) {
    await ship({ id, name, from, pc: route?.pc ?? "", to: route?.to ?? "", depot: target.id, over }, move || over ? "delete" : "edit", move);
    return () => shipView(id)!;
  }
  await carry(id, { name, from, [target.shared ? "depot" : "store"]: target.id, ...(target.sub && { sub: target.sub }), ...(over && { over }) }, move);
  return () => copyView(id)!;
}

type Ticket = { owner: string; order: Order; signature: string; until: number };
const tickets = new Map<string, Ticket>();
const signature = (plan: Check) => fileTag([plan.items.map(i => i.tag), plan.refused]);
type Progress = { state: "running" | "ok" | "failed"; done: number; failed: Failure[]; count: number; percent: number };
// Of the explorer: what comes before and after the files, and what is told of them. See relay-explore.ts.
type More = { before: () => Promise<void>; after: () => Promise<void>; say: (e: unknown) => string; stopped: () => boolean; begins: (item: Item) => void; ends: () => void; tell: (progress: Progress) => object };
type Task = { more?: More; owner: string; act: Action; expires: NodeJS.Timeout; progress: Progress; next?: () => Promise<void>; quiet?: NodeJS.Timeout };
const tasks = new Map<string, Task>();

async function record(name: string, act: Action, done: number, size: number, failed: number, part?: VirtualPart) {
  const word = { delete: "삭제", copy: "복사", move: "이동" }[act];
  const text = `백업 파일 ${word} ${done}개 (${size} B)`, tone = failed ? "failed" : "ok";
  if (!part) return update(d => addAct(d, null, text, tone, name, { size }));
  const { world, pc } = part;
  world.run(() => {
    const at = new Date().toISOString(), id = "virtual-phone-" + nonce();
    const row = { id, at, text, name: "가상", by: name, size };
    world.others.done.unshift({ pc, at: Date.now(), act: { ...row, job: "", tone }, rec: { ...row, kinds: [], end: tone } });
    world.others.rev++;
    stir(pc);
  });
}

// Only the holder of the continuation can start another file. A lost connection
// leaves the current page operation to finish safely, without starting the next.
export function runFiles(owner: string, name: string, order: Order, overwrite: boolean, plan: Check, part: VirtualPart | undefined, allowed: () => boolean, about: { name: string; from?: string; to?: string }, more?: More) {
  const key = nonce(), count = plan.items.length;
  const progress: Progress = { state: "running", done: 0, failed: [], count, percent: 0 };
  const task: Task = { more, owner, progress, act: order.act, expires: setTimeout(() => { tasks.delete(key); more?.ends(); }, FIXED.relayRead).unref() };
  tasks.set(key, task);
  let size = 0, index = 0, at: string | undefined;
  // Whoever holds the continuation can be gone without a word.
  const over = () => { at ??= new Date().toISOString(); shared.changed?.(); };
  task.quiet = setTimeout(() => { if (task.next) over(); else task.quiet!.refresh(); }, FIXED.relayRetry).unref();
  const see = () => {
    if (progress.state !== "running") at ??= new Date().toISOString();
    return { count, share: progress.percent / 100, ended: at ? {
      good: progress.state === "ok", text: progress.state === "running" ? "연결 끊김" : progress.failed[0]?.why ?? "", at } : undefined };
  };
  const { from, to, name: file } = about;
  const what = { pc: part?.pc ?? "", act: order.act, name: count === 1 ? file : undefined, from, to };
  if (part && plan.items[0]?.file.virtual) part.world.run(() => { part.world.stores.operations.add(what, see); stir(part.pc); });
  else watch(what, see);
  const close = async () => {
    await more?.after();
    await record(name, order.act, progress.done, size, progress.failed.length, plan.items[0].file.virtual ? part : undefined);
    progress.state = progress.failed.length || more?.stopped() ? "failed" : "ok";
    more?.ends();
    over();
  };
  const next = async () => {
    if (more?.stopped()) return close();
    const item = plan.items[index], { fid } = item.file;
    try {
      if (!allowed()) throw Error("연결 끊김");
      if (more && !index) await more.before();
      more?.begins(item);
      const data = await read(), active = simulated(data, order.pc, part?.world);
      // The explorer has looked at them just now, and each is looked at again on its way.
      const single = more ? undefined : await check(data, { ...order, fids: [fid] }, active);
      if (single && single.items[0]?.tag !== item.tag || !allowed()) throw Error(CHANGED);
      const see = await asOne(() => launch(item, order.act, overwrite, active));
      for (;;) {
        const { share, ended } = see();
        if (ended) {
          if (!ended.good || ended.text === "이미 있음") throw Error(ended.text);
          break;
        }
        progress.percent = Math.floor((index + share) * 100 / count);
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      progress.done++;
      size += item.size;
    } catch (e) {
      if (!more?.stopped()) progress.failed.push({ fid, why: (more?.say ?? why)(e) });
    }
    index++;
    progress.percent = Math.floor(index * 100 / count);
    if (index === count) await close();
    else task.next = next;
  };
  task.next = next;
  return key;
}

export async function fileStep(body: Body, owner: string, name: string, world?: World, allowed = () => true) {
  if (typeof body.follow === "string") {
    const task = tasks.get(body.follow);
    if (!task || task.owner !== owner || task.act !== body.act || !allowed()) throw Error();
    task.expires.refresh();
    task.quiet?.refresh();
    const start = task.next;
    if (start && body.advance === true) {
      delete task.next;
      void start().catch(() => { task.progress.state = "failed"; task.more?.ends(); });
    }
    if (task.progress.state !== "running") { clearTimeout(task.expires); clearTimeout(task.quiet); tasks.delete(body.follow); }
    return { ...(task.more?.tell(task.progress) as Progress | undefined ?? task.progress), more: !!task.next };
  }
  const order = orderOf(body);
  if (body.overwrite !== undefined && (typeof body.overwrite !== "boolean" || body.check === true || order.act === "delete")) throw Error();
  let ticket: Ticket | undefined;
  if (body.check !== true) {
    if (typeof body.once !== "string") throw Error();
    ticket = tickets.get(body.once);
    if (!ticket || ticket.owner !== owner || ticket.until <= Date.now() || JSON.stringify(ticket.order) !== JSON.stringify(order)) throw Error();
    tickets.delete(body.once);
  } else if (body.once !== undefined) throw Error();
  const d = await read(), part = simulated(d, order.pc, world);
  if (virtualId(order.pc) && !part?.pc) throw Error();
  const plan = await check(d, order, part);
  if (!allowed() || new Set(plan.items.map(i => i.file.virtual)).size > 1) throw Error();
  if (!ticket) {
    const once = nonce(), until = Date.now() + 5 * 60_000;
    if (plan.items.length) {
      tickets.set(once, { owner, order, signature: signature(plan), until });
      setTimeout(() => tickets.delete(once), until - Date.now()).unref();
    }
    const there = plan.items.flatMap(({ file: { fid, name }, there: its }) => its?.there ? [{ fid, name: mask(name), size: its.sent?.bytes, at: its.sent?.at, has: { size: its.there.bytes, at: its.there.at } }] : []);
    return { state: "ok" as const, ...(there.length && { there }), count: plan.items.length, size: plan.size, refused: plan.refused, once: plan.items.length ? once : undefined };
  }
  if (ticket.signature !== signature(plan) || ticket.until <= Date.now()) throw Error(CHANGED);
  const froms = new Set(plan.items.map(({ file: { id, from, virtual } }) =>
    placeTitle(virtual ? part?.world.run(() => part.world.jobs.get(id)) : d.jobs.find(j => j.id === id), from)));
  const follow = runFiles(owner, name, order, body.overwrite === true, plan, part, allowed, {
    name: plan.items[0].file.name, from: froms.size === 1 ? [...froms][0] : undefined, to: plan.items[0].target?.name });
  return { state: "running" as const, follow, count: plan.items.length, done: 0, failed: [], percent: 0 };
}
