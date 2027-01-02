import { storePath } from "./store-path";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import { notCopying, putPlace, storesOf } from "./copies";
import { list as objects, rootOf as prefix } from "./bucket";
import { asJob, freeSub, inside, titled, usesOf, within } from "./depot-place";
import { cardStores, linkedFolder, makeRoom, sharedFor } from "./depots";
import { drillView } from "./drill";
import { list } from "./drive";
import { change, driveParent, make, ROOM } from "./drive-folder";
import { dropFolder, dropParent } from "./dropbox";
import { folderName, folderPath } from "./folder-name";
import { rootOf } from "./guests";
import { oneFolder, oneParent } from "./onedrive";
import { sendingCard } from "./parcels";
import { folderFor, overlaps, OWN, placesOf, storeSub } from "./places";
import { shippingCard } from "./ship";
import { MARKER } from "./status";
import { fileOf } from "./steps";
import { read, readHistory, shared, update, type Data } from "./store";
import type { Depot, In, Job, Store } from "./types";
import { driveFolderId, folder, lacking, parseJob, type Shared, text } from "./validate";

const taken = "이미 사용 중인 폴더";
const changed = "저장 위치 변경됨";
const same = (a: string, b: string) => a.normalize("NFC").toUpperCase() === b.normalize("NFC").toUpperCase();
const busy = new Set<string>();
const jobs = (d: Data) => [...d.jobs, ...(d.trash ?? []).map((t) => t.job)];
type Field = Record<string, unknown>;
type Move = { run: () => Promise<void>; undo: () => Promise<void> };
// slot: which place or store of the card it is for. What that had before is its own.
type Plan = { slot: unknown; prepare?: () => Promise<void>; linked?: boolean; depot: Depot; link: In; old?: In; address?: string; files?: boolean; move?: Move; create?: () => Promise<string> };
export const problem = (id: string, why: string) => new Error("끝 폴더:" + id + ":" + why);

const takenBy = (job: Job) => `"${job.name}" 카드가 사용 중인 폴더`;
const isTaken = (why: string) => why === taken || why.endsWith("카드가 사용 중인 폴더");

export function check(d: Data, { depot, link, slot }: Pick<Plan, "depot" | "link" | "slot">, job: Job) {
  const { sub } = link;
  if (!depot.id.startsWith(OWN) && JSON.stringify(d.depots?.find((s) => s.id === depot.id)) !== JSON.stringify(depot)) throw new Error(changed);
  const root = rootOf(depot);
  const sameStore = new Set(d.depots?.filter((s) => rootOf(s) === root).map((s) => s.id));
  const own = (owner: string, id: string) => owner === job.id && id === slot;
  // Copies of several cards can lie in one folder: each only knows its own, and the page tells of it, see store-fault.ts.
  if (!depot.copy || depot.drive) for (const other of jobs(d)) {
    const places = placesOf(other).filter((p) => !own(other.id, p.id)), stores = (other.stores ?? []).filter((s) => !own(other.id, s.id));
    for (const p of [...places, ...stores]) {
      if (!p.depot || !sameStore.has(p.depot.id)) continue;
      if (overlaps(p.depot.sub, sub) || p.depot.previous?.some((o) => overlaps(o.sub, sub))) throw new Error(takenBy(other));
    }
    if (!depot.drive) {
      const paths = [other.source, ...other.also ?? [], other.tempDir, ...places.map((p) => p.dest), ...stores.map((s) => s.dest && path.join(s.dest, storeSub(other, s)))];
      if (paths.some((p) => p && within(p.toUpperCase(), path.join(depot.dest, sub).toUpperCase()))) throw new Error(takenBy(other));
    }
  }
  const linked = d.cardClouds?.find((s) => !own(s.owner, s.key) && s.link && sameStore.has(s.link) && s.tail && [s.tail, ...s.tail.previous ?? []].some((p) => overlaps(p.sub, sub)));
  if (linked) { const other = jobs(d).find((j) => j.id === linked.owner); throw new Error(other ? takenBy(other) : taken); }
  if (d.guests?.some((g) => g.root === root && overlaps(g.sub, sub))) throw new Error(taken);
}

// Whether that folder can be had: it is not there yet, or nothing but files of this card is in it.
async function usable(dest: string, sub: string, job: Job, copy?: boolean) {
  if (!await there(dest, sub)) return true;
  const at = path.join(dest, sub), names = await fs.readdir(at);
  if (!names.length) return true;
  if (!copy) return names.includes(MARKER) && await fs.readFile(path.join(at, MARKER), "utf8").then((text) => JSON.parse(text).jobId === job.id).catch(() => false);
  const known = new Set((await readHistory(job.id)).flatMap((e) => (e.ok ? [fileOf(e.message), ...Object.values(e.names ?? {})] : [])));
  return names.every((name) => known.has(name));
}
// The whole store can still be missing: it is made with the settings.
const there = async (dest: string, sub: string, parents = false) => (await fs.stat(dest).then(() => true, () => false)) && storePath(dest, sub, parents);
// The name that a folder gets by itself is never one that something else uses.
export async function freeFolder(depot: Depot, job: Job, all: Job[], paths: string[]) {
  const reserved: string[] = [];
  for (;;) {
    const sub = freeSub(depot, job, all, paths, reserved);
    if (depot.drive || reserved.includes(sub) || await usable(depot.dest, sub, job, depot.copy)) return sub;
    reserved.push(sub);
  }
}

async function disk(plan: Plan, job: Job, d: Data) {
  const { depot: { id, dest, copy }, old, link } = plan;
  const open = () => usable(dest, link.sub, job, copy);
  if (!copy && !await open()) throw new Error(taken);
  plan.prepare = async () => { if (!await there(dest, link.sub, true) || copy || await open()) return; throw new Error(taken); };
  if (!old || !await there(dest, old.sub)) return;
  const from = path.join(dest, old.sub), to = path.join(dest, link.sub);
  const stat = await fs.lstat(from, { bigint: true });
  if (!stat.isDirectory()) throw new Error(taken);
  const files = await fs.readdir(from);
  if (!files.length) return;
  if (!copy && (!files.includes(MARKER) || JSON.parse(await fs.readFile(path.join(from, MARKER), "utf8")).jobId !== job.id)) throw new Error(taken);
  plan.files = true;
  const mine = (s: Store, j: Job) => !(j.id === job.id && (s.id === plan.slot || s.depot?.id === id)) && !!s.dest && within(path.join(s.dest, storeSub(j, s)).toUpperCase(), from.toUpperCase());
  if (jobs(d).some((j) => j.stores?.some((s) => mine(s, j)))) return;
  // Files of another card lie there too, or something is at the new place already: then nothing is moved.
  if (jobs(d).some((j) => j.id !== job.id && j.stores?.some((s) => s.depot?.id === id && overlaps(s.depot.sub, old.sub)))) return;
  if (await there(dest, link.sub) && (await fs.readdir(to)).length) return;
  const rename = async (a: string, b: string) => {
    if (!await storePath(dest, a === from ? old.sub : link.sub)) throw new Error(changed);
    const now = await fs.lstat(a, { bigint: true });
    if (!now.isDirectory() || now.dev !== stat.dev || now.ino !== stat.ino) throw new Error(changed);
    if (await storePath(dest, b === to ? link.sub : old.sub)) await fs.rmdir(b); // an empty one
    await fs.rename(a, b);
  };
  plan.move = { run: () => rename(from, to), undo: () => rename(to, from) };
}

async function cloud(plan: Plan, job: Job) {
  const { depot, old, link, address } = plan;
  const drive = depot.drive!, s3 = drive.s3;
  if (!s3) {
    const target = asJob(depot), root = driveFolderId(drive.folder);
    const children = (parent: string) => list<{ id: string; name: string; appProperties?: Record<string, string> }>(target, "'" + parent + "' in parents and trashed = false", "id,name,appProperties");
    const leaf = (sub: string) => sub.split("/").at(-1)!;
    const available = async (parent: string, sub: string) => {
      if (parent && (await children(parent)).some((c) => same(c.name, leaf(sub)))) throw new Error(taken);
    };
    let parent = await driveParent(target, root, link.sub, false);
    await available(parent, link.sub);
    plan.prepare = async () => {
      parent = await driveParent(target, root, link.sub, true);
      await available(parent, link.sub);
    };
    if (old && address) {
      const before = await driveParent(target, root, old.sub, false);
      if (!before) throw new Error(changed);
      const id = driveFolderId(address), room = (await children(before)).find((c) => c.id === id);
      if (!room || room.name !== leaf(old.sub) || room.appProperties?.[ROOM] !== job.id) throw new Error(changed);
      plan.files = !!(await list(target, "'" + id + "' in parents and trashed = false", "id")).length;
      const rename = async (from: string, to: string, sub: string) => {
        await available(to, sub);
        try { await change(target, id, { name: leaf(sub) }, from === to ? "" : "&addParents=" + encodeURIComponent(to) + "&removeParents=" + encodeURIComponent(from)); }
        catch (e) { if (!(await children(to)).some((c) => c.id === id && c.name === leaf(sub))) throw e; }
      };
      plan.move = { run: () => rename(before, parent, link.sub), undo: () => rename(parent, before, old.sub) };
    }
    plan.create = async () => "https://drive.google.com/drive/folders/" + (await make(target, { name: leaf(link.sub), parents: [parent], appProperties: { [ROOM]: job.id } })).id;
    return;
  }
  const base = prefix(s3);
  if (s3.kind === "onedrive" || s3.kind === "dropbox") {
    const look = (name: string) => (s3.kind === "onedrive" ? oneFolder : dropFolder)(s3, base + name);
    const parentKey = (sub: string) => (base + sub).split("/").slice(0, -1).join("/");
    if (link.sub.includes("/")) plan.prepare = async () => {
      await (s3.kind === "onedrive" ? oneParent : dropParent)(s3, parentKey(link.sub));
      if (await look(link.sub)) throw new Error(taken);
    };
    if (await look(link.sub)) throw new Error(taken);
    const room = old && await look(old.sub);
    if (!old || !room) return;
    if (!room.folder) throw new Error(taken);
    plan.files = true;
    const rename = async (a: string, b: string) => {
      const source = await look(a);
      if (!source || source.id !== room.id || await look(b)) throw new Error(changed);
      const parent = s3.kind === "onedrive" && parentKey(a) !== parentKey(b) ? await oneParent(s3, parentKey(b)) : undefined;
      try { await source.rename(s3.kind === "onedrive" ? b.split("/").at(-1)! : b, parent); } catch (e) { if ((await look(b))?.id !== room.id) throw e; }
    };
    plan.move = { run: () => rename(old.sub, link.sub), undo: () => rename(link.sub, old.sub) };
    return;
  }
  // Object stores have no atomic rename. Never emulate it by deleting the source.
  const names = (await objects(s3, base)).map(({ key }) => key.slice(base.length));
  if (names.some((name) => {
    if (!name.endsWith("/")) return overlaps(name, link.sub);
    const dir = name.slice(0, -1);
    return same(dir, link.sub) || dir.toUpperCase().startsWith(link.sub.toUpperCase() + "/");
  })) throw new Error(taken);
  plan.files = !!old && names.some((name) => name.startsWith(old.sub + "/"));
}

// Compute the suggestion only when asked. Saving keeps the name the user saw.
export function matchedFolder(data: Data, job: Job, depot: Depot) {
  const all = jobs(data), root = rootOf(depot);
  const stores = new Set(data.depots?.filter((s) => rootOf(s) === root).map((s) => s.id));
  const reserved: string[] = [];
  const reserve = (owner: string, link?: In) => {
    if (!link || !stores.has(link.id)) return;
    if (owner !== job.id) reserved.push(link.sub);
    for (const old of link.previous ?? []) reserved.push(old.sub);
  };
  for (const other of all) for (const place of [...placesOf(other), ...other.stores ?? []]) reserve(other.id, place.depot);
  for (const s of data.cardClouds ?? []) reserve(s.owner, s.tail);
  const current = depot.copy && depot.drive ? linkedFolder(data, depot, job.id)?.sub : undefined;
  for (const g of data.guests ?? []) if (g.root === root && (g.job.id !== job.id || g.sub !== current)) reserved.push(g.sub);
  const card = depot.copy && depot.drive ? { id: job.id, name: job.name + " (" + os.hostname() + ")" } : job;
  return freeSub(depot, card, all, [job.source, ...job.also ?? []].filter(Boolean), reserved);
}

// The folder that a card gets in a cloud for copies when it is linked to it. One that has copies of this card already goes on with theirs.
async function firstFolder(data: Data, job: Job, depot: Depot): Promise<In & { address?: string }> {
  const lack = lacking(depot);
  if (lack) throw problem(depot.id, lack);
  const root = rootOf(depot), known = data.guests?.find((g) => g.job.id === job.id && g.root === root);
  if (known) return { id: depot.id, sub: known.sub, address: known.address };
  const sub = matchedFolder(data, job, depot);
  try { return { id: depot.id, sub, ...(!depot.drive!.s3 && { address: await makeRoom(depot, job, sub) }) }; }
  catch { throw problem(depot.id, "저장소 확인 불가"); }
}

// The same settings without the end folder that cannot be had there: the card keeps the one that it has, or else gets one by itself.
function without(body: Field, job: Job, depots: Depot[], clouds: Data["cardClouds"], id: string, again: boolean): Field {
  const linked = clouds?.some((s) => s.owner === job.id && s.link === id) || usesOf(id, [job]).length > 0, depot = depots.find((d) => d.id === id);
  const other = (one: Field): Field => id === OWN + one?.id ? { ...one, tailMode: undefined } : (one?.share !== "yes" || one.depot !== id ? one : { ...one, tail: undefined, tailMatch: undefined, ...(linked || again ? { tailMode: undefined } : { tailMode: "auto", tailWas: "" }) });
  const stores = Array.isArray(body.stores) ? body.stores.filter((s) => !(again && !linked && depot?.drive && s?.share === "yes" && s.depot === id)).map(other) : body.stores;
  return { ...other(body), ...(Array.isArray(body.more) && { more: body.more.map(other) }), ...(stores !== undefined && { stores }) };
}

type Save = (shares: Shared, verify: (data: Data) => void) => Promise<void>;
// lost: an end folder that cannot be had is told there, and the rest is saved. Without it nothing is.
export async function withFolders(body: Field, job: Job, save: Save, lost?: Set<string>) {
  const tried: string[] = [];
  for (let now = body; ;) try { return await attempt(now, job, save); } catch (e) {
    const [, id, why] = (lost && /^끝 폴더:([^:]+):([\s\S]+)$/.exec((e as Error).message)) ?? [];
    if (!id || why === changed || tried.filter((one) => one === id).length > 1) throw e;
    const { depots = [], cardClouds } = await read(), depot = depots.find((d) => d.id === id);
    now = without(now, job, depots, cardClouds, id, tried.includes(id));
    tried.push(id);
    lost!.add(`저장 안 됨: ${depot ? titled(depots, depot) : storesOf(job.stores).find((s) => id === OWN + s.id)?.title ?? ""} 끝 폴더. ${why}`);
  }
}

async function attempt(body: Field, job: Job, save: Save) {
  if (typeof body.enabled === "boolean" || typeof body.drill === "boolean" || body.rename !== undefined || typeof body.called === "string") return save(await sharedFor(body, job), () => {});
  const oldPlaces = placesOf(job);
  if (body.more !== undefined && !Array.isArray(body.more)) throw new Error(changed);
  if (body.placeWas !== undefined && body.placeWas !== oldPlaces[0].id) throw new Error(changed);
  const sent = [{ ...body, id: body.placeId ?? oldPlaces[0].id }, ...Array.isArray(body.more) ? body.more : oldPlaces.slice(1).map(({ id }) => ({ id }))] as Field[];
  const changing = sent[0].id !== oldPlaces[0].id || oldPlaces.some((p) => {
    const next = sent.find((v) => v?.id === p.id);
    return !next || (next.placeOff !== undefined && (next.placeOff === "yes") !== !!p.placeOff);
  }) || sent.some((v) => v?.placeOff === "yes" && !oldPlaces.some((p) => p.id === v.id && p.placeOff));
  const verifyPlaces = (d: Data) => {
    if (!changing) return;
    notCopying(job.id);
    if (shared.active.has(job.id) || shared.runs.has(job.id) || drillView(job.id) || shippingCard(job.id) || sendingCard(job.id)) throw new Error("백업, 복사 또는 복원 훈련 중");
    if (JSON.stringify(d.jobs.find((one) => one.id === job.id)) !== JSON.stringify(job)) throw new Error(changed);
  };
  const data = await read(), plans: Plan[] = [], folders = new Map<string, In>(), tails: NonNullable<Shared["tails"]> = new Map();
  verifyPlaces(data);
  const fields = [body, ...Array.isArray(body.more) ? body.more : [], ...Array.isArray(body.stores) ? body.stores : []] as Field[];
  const rows = Array.isArray(body.stores) ? body.stores as Field[] : [];
  for (const v of rows) {
    // In a store of the card alone: the same, as if that were a store for all that only this card uses. One that is called after the card goes on with its name.
    if (!v || v.share === "yes" || v.cloud || !v.tailMode || !text(v.dest)) continue;
    const id = OWN + text(v.id), manual = v.tailMode === "manual";
    let dest = text(v.dest), good = true;
    try { dest = folder(dest, "영구 저장소 폴더"); } catch { good = false; } // that is told by itself
    const depot: Depot = { id, name: "", copy: true, dest };
    const source = job.stores?.find((s) => s.id === v.id && !s.depot && s.dest && rootOf(s) === rootOf(depot));
    if (!manual && !source?.tail?.sub) continue;
    const old: In | undefined = source && { id, sub: storeSub(job, source), ...(source.tail?.sub && { manual: true }), ...(source.tail?.previous && { previous: source.tail.previous }) };
    if (old && v.tailWas !== old.sub) throw problem(id, changed);
    let sub: string;
    try { sub = manual ? folderPath(v.tail) : folderFor(job); } catch (e) { throw problem(id, (e as Error).message.startsWith("폴더 이름으로") ? "잘못된 폴더 이름" : (e as Error).message); }
    if (old?.sub === sub && !!old.manual === manual) continue;
    const link: In = { id, sub, ...(manual && { manual: true }), ...(old?.previous && { previous: old.previous }) };
    folders.set(id, link);
    if (good && old?.sub !== sub) plans.push({ slot: v.id, depot, old, link });
  }
  for (const v of fields) {
    if (v?.share !== "yes" || !v.depot || !v.tailMode) continue;
    const depot = data.depots?.find((s) => s.id === v.depot);
    if (!depot) continue;
    const linked = !!(depot.copy && depot.drive);
    const chosen = linked && data.cardClouds?.some((s) => s.owner === job.id && s.link === depot.id && s.key === v.id);
    if (linked && (body.cardClouds !== true || (!chosen && v.tailWas))) throw problem(depot.id, changed);
    if (!!depot.copy !== (Array.isArray(body.stores) && body.stores.includes(v))) throw problem(depot.id, changed);
    const source = depot.copy ? job.stores?.find((s) => s.id === v.id) : placesOf(job).find((p) => p.id === (v === body ? body.placeId ?? job.placeId ?? "first" : v.id));
    const cloudLink = chosen ? linkedFolder(data, depot, job.id) : undefined;
    const old = linked ? cloudLink : source?.depot?.id === depot.id ? source.depot : undefined;
    const match = v.tailMode === "auto" && v.tailMatch === "yes";
    if (linked && !chosen && v.tailMode === "auto" && !match) { tails.set(depot.id, await firstFolder(data, job, depot)); continue; }
    if (linked && !old && v.tailMode === "auto" && !match) continue;
    if (old && !old.manual && v.tailMode === "auto" && !v.tailWas && !match) continue;
    if (v.tailWas !== (old?.sub ?? "")) throw problem(depot.id, changed);
    const manual = v.tailMode === "manual";
    if (old && !manual && !old.manual && !match) continue;
    if (manual && old?.manual && old.sub === v.tail) continue;
    try {
      if (depot.pending || lacking(depot)) throw new Error("저장소 확인 불가");
      const local = !!depot.copy && !depot.drive, mine = [job.source, ...job.also ?? [], job.tempDir ?? "", ...placesOf(job).filter((p) => p.id !== v.id && p.id !== source?.id).map((p) => p.dest), ...(job.stores ?? []).filter((s) => s.id !== v.id && s.dest).map((s) => path.join(s.dest, storeSub(job, s)))];
      // Under another entry for the same folder the card goes on with the folder that it has there.
      const twin = local && !old ? job.stores?.find((s) => s.depot && s.depot.id !== depot.id && s.dest && rootOf(s) === rootOf(depot))?.depot : undefined;
      const sub = manual ? folderPath(v.tail) : match ? folderName(v.tail) : twin ? twin.sub : linked ? folderFor({ id: job.id, name: job.name + " (" + os.hostname() + ")" }) : await freeFolder(depot, job, jobs(data), mine);
      if (!sub || (depot.drive?.s3 && (prefix(depot.drive.s3) + sub).length > 200)) throw new Error("안에 만들 폴더가 올바르지 않음");
      if (old?.sub === sub && !!old.manual === manual) continue;
      if (old && (!old.sub || folderPath(old.sub) !== old.sub)) throw new Error(changed);
      if (local && folders.has(depot.id)) continue; // two stores of the card can be the same one
      if (folders.has(depot.id) || (!local && usesOf(depot.id, [job]).length > Number(!!old))) throw new Error(taken);
      const link: In = { id: depot.id, sub, ...(manual && { manual: true }), ...(old?.previous && { previous: old.previous }) };
      folders.set(depot.id, link);
      if (old?.sub !== sub) plans.push({ slot: source?.id ?? v.id, linked, depot, old, link, address: linked ? cloudLink?.address : source && "drive" in source ? source.drive?.folder : undefined });
    } catch (e) {
      const reason = (e as Error).message;
      throw problem(depot.id, reason.startsWith("폴더 이름으로") ? "잘못된 폴더 이름" : reason);
    }
  }
  if (!folders.size) return save({ ...await sharedFor(body, job), tails }, verifyPlaces);
  if (JSON.stringify(data.jobs.find((one) => one.id === job.id)) !== JSON.stringify(job)) throw new Error(changed);
  if (shared.active.has(job.id) || shared.runs.has(job.id) || drillView(job.id) || shippingCard(job.id) || sendingCard(job.id)) throw new Error("백업, 복사 또는 복원 훈련 중");
  if (plans.some((p) => busy.has(p.depot.id))) throw new Error("저장 위치 변경 중");
  shared.active.add(job.id);
  for (const p of plans) busy.add(p.depot.id);
  const done: Plan[] = [];
  try {
    for (const p of plans) {
      try {
        check(data, p, job);
        if (p.depot.drive) await cloud(p, job);
        else await disk(p, job, data);
      } catch (e) {
        const reason = (e as Error).message;
        throw problem(p.depot.id, isTaken(reason) || reason === changed ? reason : "저장소 확인 불가");
      }
    }
    if (plans.some((p) => p.files) && body.tailAction !== "move" && body.tailAction !== "leave") throw new Error("끝 폴더 변경");
    const shares = await sharedFor(body, job, folders);
    const preview = { ...data };
    const addresses = new Map(shares.addresses);
    for (const p of plans) if (p.create && !p.old) addresses.set(p.depot.id, "https://drive.google.com/drive/folders/" + p.depot.id);
    const parsed = parseJob({ ...cardStores(preview, job.id, body, { folders, addresses, tails }, body.loose === true ? [] : undefined), type: job.type }, data.jobs.filter((j) => j.id !== job.id), job, body.loose === true ? [] : undefined, { ...shares, folders, addresses });
    for (const p of plans) {
      if (p.depot.id.startsWith(OWN)) { if (!parsed.stores?.some((s) => s.id === p.slot && (s.tail?.sub ?? "") === (p.link.manual ? p.link.sub : ""))) throw problem(p.depot.id, changed); }
      else {
        const uses = [...placesOf(parsed), ...parsed.stores ?? []].filter((v) => v.depot?.id === p.depot.id);
        if (p.linked ? !preview.cardClouds?.some((s) => s.owner === job.id && s.link === p.depot.id) : !uses.length || (uses.length > 1 && !p.depot.copy) || !uses.some((u) => u.depot === p.link)) throw problem(p.depot.id, changed);
      }
      if (p.files && body.tailAction === "move" && !p.move) throw problem(p.depot.id, "폴더 이름 변경 미지원");
    }
    for (const p of plans) {
      const leave = p.files && body.tailAction === "leave";
      if (leave && p.old) p.link.previous = [...p.link.previous ?? [], { sub: p.old.sub, ...(p.create && { address: p.address }) }];
      try {
        await p.prepare?.();
        if (p.create && (!p.old || leave)) shares.addresses!.set(p.depot.id, await p.create());
        else if (p.move && !leave) {
          await p.move.run();
          done.push(p);
        }
      } catch {
        throw problem(p.depot.id, "폴더 변경 실패");
      }
    }
    await save({ ...shares, folders, tails }, (d) => {
      if (changing) notCopying(job.id);
      if (JSON.stringify(d.jobs.find((one) => one.id === job.id)) !== JSON.stringify(job) || shippingCard(job.id) || sendingCard(job.id) || drillView(job.id)) throw new Error(changed);
      for (const p of plans) {
        try { check(d, p, job); }
        catch (e) { throw problem(p.depot.id, (e as Error).message); }
      }
      for (const s of d.cardClouds ?? []) {
        if (!s.link || s.owner !== job.id) continue;
        const link = folders.get(s.link);
        if (!link) continue;
        const plan = plans.find((p) => p.depot.id === s.link);
        s.tail = { ...link, address: shares.addresses?.get(s.link) ?? linkedFolder(d, plan?.depot ?? d.depots!.find((one) => one.id === s.link)!, job.id)?.address };
        if (plan?.move && body.tailAction === "move") for (const g of d.guests ?? []) {
          if (g.job.id === job.id && g.root === rootOf(plan.depot) && g.sub === plan.old?.sub) g.sub = link.sub;
        }
      }
    });
  } catch (e) {
    // If a directory cannot go back, keep just its confirmed new location.
    // Other successful renames still get their own rollback.
    const stranded: Plan[] = [];
    for (const p of done.reverse()) {
      try { await p.move!.undo(); }
      catch { stranded.push(p); }
    }
    if (stranded.length) await update((d) => {
      const live = jobs(d).find((j) => j.id === job.id);
      if (!live) return;
      for (const { depot, link, old } of stranded) {
        const place = placesOf(live).find((p) => p.depot?.id === depot.id && p.depot.sub === old?.sub);
        const store = live.stores?.find((s) => s.depot?.id === depot.id && s.depot.sub === old?.sub);
        const own = live.stores?.find((s) => depot.id === OWN + s.id);
        if (own) own.tail = { sub: link.sub, ...(link.previous && { previous: link.previous }) };
        if (place) putPlace(live, place.id, { ...inside(depot, link.sub, !!place.drive?.files, place.drive?.folder), depot: link });
        if (store) store.depot = link;
        const cloud = d.cardClouds?.find((s) => s.owner === job.id && s.link === depot.id);
        if (cloud) {
          cloud.tail = { ...link, address: linkedFolder(d, depot, job.id)?.address };
          for (const g of d.guests ?? []) if (g.job.id === job.id && g.root === rootOf(depot) && g.sub === old?.sub) g.sub = link.sub;
        }
      }
    });
    throw e;
  } finally {
    shared.active.delete(job.id);
    for (const p of plans) busy.delete(p.depot.id);
  }
}
