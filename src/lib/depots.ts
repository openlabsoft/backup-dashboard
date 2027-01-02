import path from "node:path";
import { actor } from "./actor";
import { changePlace, changeStore, notCopying, putPlace, startOver } from "./copies";
import { asJob, freeSub, inside, titled, type Use, usesOf } from "./depot-place";
import { rootOf } from "./guests";
import { makeReady, openFolder } from "./folder";
import { crossing } from "./store-fault";
import { roomIn } from "./drive-folder";
import { connection } from "./google";
import { folderFor, overlaps, placesOf, storeSub } from "./places";
import { diskThere } from "./platform";
import { roomsOf } from "./room";
import { onlyFiles, signsIn } from "./steps";
import { addAct, read, shared, update } from "./store";
import { notTop, topOf } from "./top";
import { MOST } from "./limits";
import type { CloudView, Depot, DepotView, Drive, Job, Way } from "./types";
import { wayOf } from "./ways";
import { permanentName } from "./words";
import { checkPlace, driveFolderId, finishSetup, lacking, meets, parseDepot, sameFolder, type Shared, text } from "./validate";

// Stores that all backups of this PC can use: a folder or a cloud that is set up once. Each backup gets a folder of its own in it.
// A place that lies in one keeps its whole address itself, so a backup runs without asking anything here. What is changed at a store is carried to all its places.
type Data = Awaited<ReturnType<typeof read>>;
const find = (d: Data, id: string) => {
  const depot = d.depots?.find((one) => one.id === id);
  if (!depot) throw new Error("없는 공용 저장소");
  return depot;
};
// Shows the folder of a store in a window on this PC. Only what is saved here can be opened, never an address that someone sends.
export async function openDepot(id: string) {
  const { dest, drive } = find(await read(), id);
  if (drive) throw new Error("폴더가 아니라 클라우드");
  return openFolder(dest, "save");
}
const placeAt = (job: Job, id: string) => placesOf(job).find((p) => p.id === id);
const filesOf = (job: Job) => !!onlyFiles(job);
const whereOf = ({ dest, drive }: Pick<Depot, "dest" | "drive">) => (drive ? [drive.s3?.kind ?? "google", drive.s3?.region, drive.folder].join(" ") : dest);
const trashed = (d: Data) => (d.trash ?? []).map((t) => t.job);

// Without what has to stay on this PC. Also of a place of a backup.
export const shown = (drive: Drive, way?: Way): Drive => ({ ...(drive.s3 && { s3: { ...drive.s3, secretKey: undefined } }), clientId: drive.clientId, folder: drive.folder, files: drive.files, split: drive.split, splitGb: drive.splitGb, hasSecret: !!(drive.s3 ? drive.s3.secretKey : drive.clientSecret), ends: drive.ends, joined: drive.joined, connection: connection(drive), ...(way && { way }) });

// Only capacity belongs on the page. The internal disk grouping key can contain a cloud token.
function depotRoom(depot: Depot) {
  if (depot.pending) return;
  const room = roomsOf({ ...asJob(depot), draft: undefined, enabled: true }, undefined, [null]).first;
  if (!room) return;
  const { known, total, free, need, more, short, pathFault } = room;
  return { known, total, free, need, more, short, pathFault };
}

// Persistent credentials stay outside Job: older dashboards spread a job's unknown fields into their replies.
// shares: with the folders that a cloud for all gets for this card, when it is linked to it only now.
// lost: what cannot be kept is told there and left as it was, instead of refusing all.
export function cardStores(d: Data, owner: string, body: Record<string, unknown>, shares?: Partial<Shared>, lost?: string[]) {
  if (body.cardClouds !== true || !Array.isArray(body.stores)) return body;
  if (body.stores.length > MOST.places) throw new Error(`영구 저장소는 ${MOST.places}곳까지`);
  const keep = (d.cardClouds ?? []).filter((s) => s.owner !== owner);
  const keys = new Set<string>(), folders = [];
  for (const [position, one] of body.stores.entries()) {
    const key = text(one?.id);
    const depot = one?.share === "yes" ? d.depots?.find((s) => s.id === one.depot && s.copy && s.drive) : undefined;
    if (((one?.cloud || depot) && !/^[a-z0-9-]{8,36}$/.test(key)) || keys.has(key)) throw new Error("없는 영구 저장소");
    keys.add(key);
    const old = d.cardClouds?.find((s) => s.owner === owner && s.key === key);
    const back = (why: string) => { if (!lost) throw new Error(why); lost.push(`저장 안 됨: ${why}`); if (old) keep.push({ ...old, position }); };
    if (one.share === "yes" && old?.link && old.link === one.depot) {
      keep.push({ ...old, position });
    } else if (depot) {
      const lack = lacking(depot), folder = shares?.folders?.get(depot.id);
      if (lack) { back(`공용 영구 저장소 "${titled(d.depots!, depot)}" 사용 불가. ${lack}`); continue; }
      if (lost && body.stores.some((other, i) => i !== position && other?.share === "yes" && other.depot === one.depot && (i < position || d.cardClouds?.some((s) => s.owner === owner && s.key === other.id && s.link === one.depot)))) { back("한 백업에서 같은 공용 저장소는 한 번만 사용 가능"); continue; }
      // The name that the line has on this card stays with it, whatever it goes to.
      const named = old ? old.link ? old.called : old.name : d.jobs.find((j) => j.id === owner)?.stores?.find((s) => s.id === key)?.name || text(one.name).slice(0, 40);
      const tail = folder ? { ...folder, address: shares?.addresses?.get(depot.id) } : shares?.tails?.get(depot.id);
      if (!tail || keep.some((s) => s.owner !== owner && s.link === depot.id && s.tail?.sub === tail.sub)) throw new Error("저장 위치 변경됨");
      keep.push({ id: "private_" + crypto.randomUUID(), name: depot.name, ...(named && { called: named }), copy: true, dest: "", owner, key, position, link: depot.id, tail });
    } else if (one.share !== "yes" && one.cloud) {
      const id = old?.id ?? "private_" + crypto.randomUUID();
      let parsed: ReturnType<typeof parseDepot>;
      try {
        const all = [...d.depots ?? [], ...keep.filter((s) => !s.link)];
        parsed = parseDepot({ ...one.cloud, name: one.name, copy: true }, id, d.jobs, all, old);
        const [twin] = sameFolder(all, parsed.depot);
        if (twin) throw new Error(`이미 등록한 공용 저장소: "${titled(all, twin)}"`);
      }
      catch (e) { back((e as Error).message); continue; }
      const { depot } = parsed;
      if (!depot.drive || old?.link) throw new Error("없는 영구 저장소");
      keep.push({ ...depot, owner, key, position });
    } else folders.push(old ? { ...one, name: old.called ?? old.name } : one);
  }
  const links = keep.flatMap((s) => (s.owner === owner && s.link) || []);
  if (new Set(links).size < links.length) throw new Error("한 백업에서 같은 공용 저장소는 한 번만 사용 가능");
  if (d.cardClouds || keep.length) d.cardClouds = keep;
  return { ...body, stores: folders };
}

// A converted permanent cloud still has a card link. Its earlier transfers
// remember their individual folders, even if there was never a saved choice.
export function linkedFolder(d: Data, depot: Depot, owner: string) {
  const link = d.cardClouds?.find((s) => s.owner === owner && s.link === depot.id);
  if (!link) return;
  if (link.tail) return link.tail;
  const old = d.guests?.find((g) => g.job.id === owner && g.root === rootOf(depot));
  if (old) return { id: depot.id, sub: old.sub, address: old.address };
}

// What a card calls a cloud for its copies.
export const calledOn = ({ depots = [] }: Pick<Data, "depots">, s: NonNullable<Data["cardClouds"]>[number]) => (s.link && permanentName(s.called ?? "")) || titled(depots, (s.link && depots.find((d) => d.id === s.link)) || s);

export function cloudsFor(data: Data, owner: string): CloudView[] {
  return (data.cardClouds ?? []).flatMap((s) => {
    if (s.owner !== owner) return [];
    const depot = s.link ? data.depots?.find((d) => d.id === s.link) : s;
    if (!depot?.drive) return [];
    return [{ id: depot.id, key: s.key, position: s.position, link: s.link, ...(s.link && { tail: linkedFolder(data, depot, owner) }), name: (s.link && s.called) || depot.name, dest: "", copy: true,
      drive: shown(depot.drive, wayOf(data, depot.drive)), title: calledOn(data, s), lacks: lacking(depot), same: sameFolder(data.depots ?? [], depot).map((d) => d.id), room: depotRoom(depot), uses: [] }];
  });
}

// The cards that are linked to a cloud for copies.
const cardsOf = ({ jobs, cardClouds = [] }: Pick<Data, "jobs" | "cardClouds">, id: string) => cardClouds.flatMap((s) => { const job = s.link === id && jobs.find((j) => j.id === s.owner); return job ? [{ job, tail: s.tail }] : []; });

export const depotViews = ({ depots = [], jobs, ways, cardClouds }: Data): DepotView[] => depots.map((depot) => ({
  id: depot.id, name: depot.name, copy: !!depot.copy, dest: depot.dest, ...(depot.drive && { drive: shown(depot.drive, wayOf({ ways }, depot.drive)) }), title: titled(depots, depot), lacks: lacking(depot), same: sameFolder(depots, depot).map((d) => d.id),
  room: depot.dest || depot.drive ? depotRoom(depot) : undefined,
  ...(depot.copy && depot.drive && { forCards: true as const }),
  uses: [...usesOf(depot.id, jobs).map(({ job, place, store, sub }) => {
    const its = place && placeAt(job, place);
    return { job: job.id, name: job.name, type: job.type, copy: !!store, sub, at: its ? its.drive ? its.drive.folder : its.dest : depot.dest && path.join(depot.dest, sub) };
  }), ...cardsOf({ jobs, cardClouds }, depot.id).map(({ job, tail }) => ({ job: job.id, name: job.name, type: job.type, copy: true, sub: tail?.sub, at: tail?.sub ?? "" }))],
}));

// Up to version 410 one list was for both: places of backups, and the copies that are made by hand. Each goes where it is used, and one that is used for both is in both lists. Only the links are changed, no place and no file.
export async function splitDepots() {
  if ((await read()).depotsSplit) return;
  await update((d) => {
    d.depotsSplit = true;
    const all = [...d.jobs, ...trashed(d)], more: Depot[] = [];
    for (const depot of d.depots ?? []) {
      const uses = usesOf(depot.id, all), copies = uses.filter((u) => u.store);
      if (depot.copy || !copies.length || depot.drive) continue;
      if (copies.length === uses.length) { depot.copy = true; continue; }
      const twin: Depot = { ...depot, id: crypto.randomUUID().slice(0, 8), copy: true };
      more.push(twin);
      for (const { job, store, sub } of copies) job.stores!.find((s) => s.id === store)!.depot = { id: twin.id, sub };
    }
    if (more.length) d.depots = [...d.depots!, ...more];
    if (d.depots?.some((one) => one.copy)) addAct(d, null, "공용 저장소를 백업 저장소와 영구 저장소로 분리", "did", "");
  });
}

// The folder in a shared folder of Google Drive for a backup that has none there yet: made before anything is saved, for that asks Google.
export async function sharedFor(body: Record<string, unknown>, job: Job, folders?: Shared["folders"]): Promise<Shared> {
  const d = await read(), { depots = [] } = d, addresses = new Map<string, string>();
  for (const one of [body, ...(Array.isArray(body.more) ? body.more as Record<string, unknown>[] : [])]) {
    const depot = one?.share === "yes" ? depots.find((o) => o.id === text(one.depot) && !o.copy) : undefined;
    if (!depot?.drive || folders?.has(depot.id) || depot.drive.s3 || lacking(depot) || placesOf(job).some((p) => p.depot?.id === depot.id)) continue;
    addresses.set(depot.id, await makeRoom(depot, job, freeSub(depot, job, [...d.jobs, ...trashed(d)])));
  }
  return { depots, addresses, gone: trashed(d) };
}
export const makeRoom = (depot: Depot, job: Job, sub: string) => roomIn(asJob(depot), driveFolderId(depot.drive!.folder), job.id, sub);

function free(uses: Use[]) {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  for (const { job } of uses) {
    if (shared.active.has(job.id)) throw new Error(`"${job.name}" 백업 중. 끝난 뒤 가능`);
    notCopying(job.id);
  }
}

// Saved as it was entered. While no backup uses it, it can have blanks. `lacks`: what is still to be done then. `failed`: backups that could not go along, which keep the old place for themselves alone.
export async function saveDepot(id: string, body: Record<string, unknown>): Promise<{ wrong?: string[]; failed?: string[]; lacks?: string; same?: true }> {
  if (!/^[a-z0-9-]{8,36}$/.test(id)) throw new Error("없는 공용 저장소");
  const d = await read(), old = d.depots?.find((one) => one.id === id), uses = usesOf(id, d.jobs);
  const { depot, wrong } = parseDepot(body, id, d.jobs, d.depots ?? [], old);
  const same = sameFolder(d.depots ?? [], depot).length > 0 && { same: true as const }; // told, and saved even so
  if (old?.pending) depot.pending = true;
  if (old && (uses.length || (old.pending && d.cardClouds?.some((s) => s.link === id)))) {
    const lack = wrong[0] ?? (lacking(depot) === "연결 필요" ? "" : lacking(depot));
    const filling = old.pending;
    if (lack && !(filling && !wrong.length && lack === "설정 필요")) throw new Error(`쓰는 백업이 있어 저장 불가. ${lack}`);
    if ((old.drive ? old.drive.s3?.kind ?? "google" : "") !== (depot.drive ? depot.drive.s3?.kind ?? "google" : "")) throw new Error("쓰는 백업이 있으면 종류 변경 불가");
    if (filling) {
      free(uses);
      if (depot.dest && !diskThere(depot.dest)) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    } else if (whereOf(old) !== whereOf(depot)) return { ...await relocate(depot, uses, body.files), ...same };
  }
  if (old && !old.pending && !old.drive !== !depot.drive && cardsOf(d, id).length) throw new Error("쓰는 백업이 있으면 종류 변경 불가");
  const moved = !!old && rootOf(old) !== rootOf(depot);
  await update((d) => {
    if (moved && depot.drive?.s3 && depot.copy) freeTails(d, depot);
    // The folders of the cards lay in the old one: they are made again in the new one.
    if (old && whereOf(old) !== whereOf(depot)) for (const s of d.cardClouds ?? []) if (s.link === id) delete s.tail?.address;
    const at = d.depots?.findIndex((one) => one.id === id) ?? -1, now = at < 0 ? depot : { ...depot, name: d.depots![at].name };
    if (at < 0) (d.depots ??= []).push(now);
    else d.depots![at] = now;
    // The same keys and the same way of sending for all that lie in it. In the trash too: they can come back.
    const filling = old?.pending;
    for (const { job, place, store, sub } of usesOf(id, [...d.jobs, ...trashed(d)])) {
      if (place) {
        const at = placeAt(job, place)!;
        const next = inside(now, sub, filesOf(job), filling ? undefined : at.drive?.folder);
        if (filling && next.dest) checkPlace(job, place, next.dest, d.jobs.filter((j) => j.id !== job.id));
        putPlace(job, place, { ...next, depot: at.depot });
        if (moved && depot.drive) apart(d, job);
      }
      if (filling && now.dest && store) {
        const its = job.stores!.find((s) => s.id === store)!, why = crossing(job, { ...its, dest: now.dest });
        if (why) throw new Error(`"${job.name}": ${why}`);
        its.dest = now.dest;
      }
    }
    if (filling) finishSetup(d);
    if (at < 0 || JSON.stringify(old) !== JSON.stringify(now)) {
      const title = titled(d.depots!, now);
      addAct(d, null, now.copy ? (at < 0 ? `공용 영구 저장소 등록 ${title}` : `공용 영구 저장소 변경 ${title}`) : at < 0 ? `공용 백업 저장소 등록 ${title}` : `공용 백업 저장소 변경 ${title}`);
    }
  });
  const why = !wrong.length && depot.dest ? await makeReady(depot.dest) : undefined;
  return { ...(wrong.length ? { wrong } : (why || lacking(depot)) && { lacks: why || lacking(depot) }), ...same };
}

// The store can be the same folder as another one. What it is changed to must not lay two places of a card, or two cards, into one folder there.
function apart(d: Data, job: Job) {
  const why = meets(job, [...d.jobs, ...trashed(d)].filter((j) => j.id !== job.id));
  if (why) throw new Error(`"${job.name}": ${why}`);
}
// The same for the folders that cards have in a cloud for copies.
function freeTails(d: Data, depot: Depot) {
  const root = rootOf(depot), kin = new Set(d.depots?.filter((s) => s.id !== depot.id && rootOf(s) === root).map((s) => s.id));
  for (const { owner, tail } of d.cardClouds?.filter((s) => s.link === depot.id) ?? []) {
    if (!tail) continue;
    const other = d.cardClouds!.find((s) => s.owner !== owner && s.link && kin.has(s.link) && s.tail && overlaps(s.tail.sub, tail.sub))?.owner ?? d.guests?.find((g) => g.root === root && g.job.id !== owner && overlaps(g.sub, tail.sub))?.job.id;
    if (other) throw new Error(`"${d.jobs.find((j) => j.id === other)?.name ?? other}" 카드가 사용 중인 폴더`);
  }
}

// Another folder for a store and for all that lie in it. Until a backup has arrived there it keeps the old place for itself alone: whatever breaks off, it goes on as before.
async function relocate(depot: Depot, uses: Use[], how: unknown) {
  const files = (["move", "copy", "leave"] as const).find((one) => one === how);
  if (!files) throw new Error("백업 파일을 옮길지 선택 필요");
  free(uses);
  const { jobs } = await read(), addresses = new Map<string, string>();
  if (depot.drive) {
    if (files !== "leave") throw new Error("클라우드는 백업 파일 안 옮기기만 가능");
    if (!depot.drive.s3) {
      if (lacking(depot)) throw new Error(`공용 저장소 사용 불가. ${lacking(depot)}`);
      for (const { job, sub } of uses) addresses.set(job.id, await makeRoom(depot, job, sub));
    }
  } else {
    if (!diskThere(depot.dest)) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    for (const { job, place, sub } of uses) if (place) try { checkPlace(job, place, inside(depot, sub, false).dest, jobs.filter((j) => j.id !== job.id)); } catch (e) { throw new Error(`"${job.name}": ${(e as Error).message}`); }
  }
  await update((d) => {
    const now = find(d, depot.id), title = titled(d.depots!, now);
    free(uses);
    Object.assign(now, { dest: depot.dest, drive: depot.drive });
    for (const { job, place, store, sub } of usesOf(depot.id, d.jobs)) {
      if (store) delete job.stores!.find((s) => s.id === store)!.depot;
      else if (!depot.drive) putPlace(job, place!, { ...placeAt(job, place!)!, depot: undefined });
      else {
        putPlace(job, place!, { ...inside(now, sub, filesOf(job), addresses.get(job.id)), depot: placeAt(job, place!)!.depot });
        apart(d, job);
        startOver(d, job, place!);
        delete d.trials?.[job.id];
      }
    }
    unlink(trashed(d), depot.id);
    addAct(d, null, now.copy ? `공용 영구 저장소 위치 변경 ${title}` : `공용 백업 저장소 위치 변경 ${title}`);
  });
  if (depot.dest) await makeReady(depot.dest);
  if (depot.drive) { for (const { job } of uses) for (const key of shared.probes.keys()) if (key.startsWith(job.id)) shared.probes.delete(key); return {}; }
  const failed: string[] = [];
  for (const { job, place, store, sub } of uses) {
    const link = { id: depot.id, sub };
    await (store ? changeStore(job.id, store, depot.dest, files, link, path.join(old(job, store), sub)) : changePlace(job.id, place!, inside(depot, sub, false).dest, files, link)).catch((e: Error) => { failed.push(`${job.name}: ${e.message}`); });
  }
  return { ...(failed.length && { failed }) };
}
const old = (job: Job, store: string) => job.stores!.find((s) => s.id === store)!.dest;

// They stay where they are, as places of their backups alone.
function unlink(jobs: Job[], id: string) {
  for (const { job, place, store } of usesOf(id, jobs)) {
    if (place) putPlace(job, place, { ...placeAt(job, place)!, depot: undefined });
    else { const one = job.stores!.find((s) => s.id === store)!; delete one.depot; }
  }
}

export const renameDepot = (id: string, name: string) => update((d) => {
  const depot = find(d, id), before = titled(d.depots!, depot);
  depot.name = name.slice(0, 40);
  const after = titled(d.depots!, depot);
  if (before !== after) addAct(d, null, depot.copy ? `공용 영구 저장소 이름 변경 ${before} → ${after}` : `공용 백업 저장소 이름 변경 ${before} → ${after}`);
});

// Only from the list: nothing in the folder or in the cloud is touched.
export const removeDepot = (id: string) => update((d) => {
  const depot = find(d, id), uses = [...usesOf(id, d.jobs), ...cardsOf(d, id)];
  if (uses.length) throw new Error(`쓰는 백업이 있어 삭제 불가: ${uses.map((u) => u.job.name).join(", ")}`);
  const title = titled(d.depots!, depot);
  addAct(d, null, depot.copy ? `공용 영구 저장소 삭제 ${title}` : `공용 백업 저장소 삭제 ${title}`);
  unlink(trashed(d), id);
  d.depots = d.depots!.filter((one) => one !== depot);
});

// Out of the trash: with the keys that its stores have now.
export function refresh(d: Data, job: Job) {
  for (const { id, depot, drive } of placesOf(job)) {
    if (!depot) continue;
    const its = d.depots?.find((one) => one.id === depot.id);
    putPlace(job, id, its ? { ...inside(its, depot.sub, filesOf(job), drive?.folder), depot } : { ...placeAt(job, id)!, depot: undefined });
  }
}

// The place of one backup becomes a store for all, a copy store one for copies. Nothing moves: the store is the folder above, and the backup keeps the folder it has.
// there: what the store is called that was there for the same folder already. It is used then, and no second one is made.
export async function shareFrom(jobId: string, at: { place?: string; store?: string; empty?: boolean }, name = ""): Promise<{ id: string; there?: string }> {
  return update((d) => {
    const job = d.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error("없는 백업");
    free([{ job, sub: "" }]);
    if (!name.trim()) throw new Error("이름 필요");
    const cloud = at.store && d.cardClouds?.find((s) => s.owner === jobId && s.key === at.store && !s.link);
    if (cloud) {
      const shared: Depot = { id: crypto.randomUUID().slice(0, 8), name: name.slice(0, 40), copy: true, dest: "", drive: cloud.drive };
      const lack = lacking(shared);
      if (lack && lack !== "설정 필요" && lack !== "연결 필요") throw new Error(lack);
      if (d.depots?.some((s) => s.copy && titled(d.depots!, s) === shared.name)) throw new Error(`이미 등록한 공용 저장소: "${shared.name}"`);
      if (lack) shared.pending = true;
      (d.depots ??= []).push(shared);
      cloud.link = shared.id;
      delete cloud.drive;
      addAct(d, null, `공용 영구 저장소 등록 ${shared.name} (${job.name})`, "did", actor());
      return { id: shared.id };
    }
    if (at.empty && at.store && /^[a-z0-9-]{8,36}$/.test(at.store) && !job.stores?.some((s) => s.id === at.store)) {
      if (job.method === "sync" || d.cardClouds?.some((s) => s.owner === jobId && s.key === at.store)) throw new Error("없는 영구 저장소");
      if ((job.stores?.length ?? 0) + (d.cardClouds?.filter((s) => s.owner === jobId).length ?? 0) >= MOST.places) throw new Error(`영구 저장소는 ${MOST.places}곳까지`);
      (job.stores ??= []).push({ id: at.store, name, dest: "" });
    }
    const place = at.place ? placeAt(job, at.place) : undefined, store = at.store ? job.stores?.find((s) => s.id === at.store) : undefined, from = place ?? store;
    if (!from) throw new Error("저장 위치 저장 필요");
    if (from.depot?.id) throw new Error("이미 공용 저장소를 쓰는 위치");
    const drive = place?.drive;
    const incomplete = drive && lacking({ id: "", name, dest: "", drive });
    let sub: string, made: Pick<Depot, "dest" | "drive">;
    if (from.dest && !diskThere(from.dest)) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    if (!drive && !from.dest) { sub = folderFor(job); made = { dest: "" }; }
    else if (drive && incomplete) {
      if (incomplete !== "설정 필요" && incomplete !== "연결 필요") throw new Error(incomplete);
      sub = "";
      made = { dest: "", drive: { ...drive } };
      delete made.drive!.files;
    }
    else if (store) { sub = ""; made = { dest: store.dest }; } // it has a folder for each backup already
    else if (!drive) {
      sub = path.basename(from.dest);
      made = { dest: path.dirname(from.dest) };
      if (!sub || made.dest === from.dest) throw new Error("디스크의 맨 위는 공용으로 등록 불가. 안에 있는 폴더만 가능");
    } else {
      const { s3, ...all } = drive, rest = { ...all }, parts = s3?.prefix.split("/").filter(Boolean) ?? [];
      delete rest.files;
      sub = parts.pop() ?? "";
      const prefix = parts.join("/");
      made = { dest: "", drive: s3 ? { ...rest, s3: { ...s3, prefix }, folder: signsIn(s3) ? prefix || "/" : [s3.bucket, prefix].filter(Boolean).join("/") } : rest };
    }
    const kin = (d.depots ?? []).filter((one) => !one.copy === !store);
    const same = !incomplete && (made.dest || made.drive?.folder) ? kin.find((one) => !one.drive === !made.drive && whereOf(one) === whereOf(made) && (!made.drive || (one.drive!.s3 ? one.drive!.s3.accessKey === made.drive.s3?.accessKey : one.drive!.clientId === made.drive.clientId))) : undefined;
    if (!same && store) notTop(made.dest);
    if (!same && topOf(made.dest)) throw new Error("드라이브 바로 아래 폴더는 공용으로 등록 불가. 그 안에 있는 폴더만 가능");
    const depot: Depot = same ?? { id: crypto.randomUUID().slice(0, 8), name: name.slice(0, 40), ...made, ...(store && { copy: true as const }) };
    const lack = lacking(depot);
    if (same && lack) throw new Error(lack);
    if (lack && lack !== "설정 필요" && lack !== "연결 필요") throw new Error(lack);
    if (usesOf(depot.id, [job]).length) throw new Error("한 백업에서 같은 공용 저장소는 한 번만 사용 가능");
    const twin = !same && depot.name && kin.find((one) => titled(d.depots!, one).toLowerCase() === depot.name.toLowerCase());
    if (twin) throw new Error(`같은 이름의 저장소가 이미 있음: "${titled(d.depots!, twin)}"`);
    if (!same) (d.depots ??= []).push(depot);
    if (lack) {
      depot.pending = true;
      if (place) {
        if (!job.draft) job.waitingForPlace = true;
        job.draft = true;
      }
    }
    if (store) {
      const { tail } = store;
      store.depot = { id: depot.id, sub: storeSub(job, store), ...(tail?.sub && { manual: true as const }), ...(tail?.previous && { previous: tail.previous }) };
      delete store.tail;
    }
    else putPlace(job, at.place!, { ...from, depot: { id: depot.id, sub } });
    const title = titled(d.depots!, depot);
    addAct(d, null, store ? `공용 영구 저장소 등록 ${title} (${job.name})` : `공용 백업 저장소 등록 ${title} (${job.name})`, "did", actor());
    return { id: depot.id, ...(same && { there: titled(d.depots!, same) }) };
  });
}
