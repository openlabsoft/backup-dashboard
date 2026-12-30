import path from "node:path";
import { actor } from "./actor";
import { changePlace, changeStore, notCopying, putPlace, startOver } from "./copies";
import { asJob, freeSub, inside, titled, type Use, usesOf } from "./depot-place";
import { openFolder } from "./folder";
import { roomIn } from "./drive-folder";
import { connection } from "./google";
import { folderFor, placesOf } from "./places";
import { diskThere } from "./platform";
import { roomsOf } from "./room";
import { onlyFiles, signsIn } from "./steps";
import { addAct, read, shared, update } from "./store";
import type { Depot, DepotView, Drive, Job, Way } from "./types";
import { wayOf } from "./ways";
import { checkPlace, driveFolderId, lacking, parseDepot, type Shared, text } from "./validate";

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
  const room = roomsOf({ ...asJob(depot), draft: undefined }, undefined, [null]).first;
  if (!room) return;
  const { known, total, free, need, more, short } = room;
  return { known, total, free, need, more, short };
}

export const depotViews = ({ depots = [], jobs, ways }: Data): DepotView[] => depots.map((depot) => ({
  id: depot.id, name: depot.name, copy: !!depot.copy, dest: depot.dest, ...(depot.drive && { drive: shown(depot.drive, wayOf({ ways }, depot.drive)) }), title: titled(depots, depot), lacks: lacking(depot),
  room: depot.dest || depot.drive ? depotRoom(depot) : undefined,
  uses: usesOf(depot.id, jobs).map(({ job, place, store, sub }) => {
    const its = place && placeAt(job, place);
    return { job: job.id, name: job.name, type: job.type, copy: !!store, at: its ? its.drive ? its.drive.folder : its.dest : path.join(depot.dest, sub) };
  }),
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
    if (d.depots?.some((one) => one.copy)) addAct(d, null, "공용 저장소를 백업 저장소와 복사 저장소로 분리", "did", "");
  });
}

// The folder in a shared folder of Google Drive for a backup that has none there yet: made before anything is saved, for that asks Google.
export async function sharedFor(body: Record<string, unknown>, job: Job): Promise<Shared> {
  const d = await read(), { depots = [] } = d, addresses = new Map<string, string>();
  for (const one of [body, ...(Array.isArray(body.more) ? body.more as Record<string, unknown>[] : [])]) {
    const depot = one?.share === "yes" ? depots.find((o) => o.id === text(one.depot) && !o.copy) : undefined;
    if (!depot?.drive || depot.drive.s3 || lacking(depot) || placesOf(job).some((p) => p.depot?.id === depot.id)) continue;
    addresses.set(depot.id, await makeRoom(depot, job, freeSub(depot, job, [...d.jobs, ...trashed(d)])));
  }
  return { depots, addresses, gone: trashed(d) };
}
const makeRoom = (depot: Depot, job: Job, sub: string) => roomIn(asJob(depot), driveFolderId(depot.drive!.folder), job.id, sub);

function free(uses: Use[]) {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  for (const { job } of uses) {
    if (shared.active.has(job.id)) throw new Error(`"${job.name}" 백업 중. 끝난 뒤 가능`);
    notCopying(job.id);
  }
}

// Saved as it was entered. While no backup uses it, it can have blanks. `lacks`: what is still to be done then. `failed`: backups that could not go along, which keep the old place for themselves alone.
export async function saveDepot(id: string, body: Record<string, unknown>): Promise<{ wrong?: string[]; failed?: string[]; lacks?: string }> {
  if (!/^[a-z0-9-]{8,36}$/.test(id)) throw new Error("없는 공용 저장소");
  const d = await read(), old = d.depots?.find((one) => one.id === id), uses = usesOf(id, d.jobs);
  const { depot, wrong } = parseDepot(body, id, d.jobs, d.depots ?? [], old);
  if (old && uses.length) {
    const lack = wrong[0] ?? (lacking(depot) === "연결 필요" ? "" : lacking(depot));
    if (lack) throw new Error(`쓰는 백업이 있어 저장 불가. ${lack}`);
    if ((old.drive ? old.drive.s3?.kind ?? "google" : "") !== (depot.drive ? depot.drive.s3?.kind ?? "google" : "")) throw new Error("쓰는 백업이 있으면 종류 변경 불가");
    if (whereOf(old) !== whereOf(depot)) return relocate(depot, uses, body.files);
  }
  await update((d) => {
    const at = d.depots?.findIndex((one) => one.id === id) ?? -1, now = at < 0 ? depot : { ...depot, name: d.depots![at].name };
    if (at < 0) (d.depots ??= []).push(now);
    else d.depots![at] = now;
    // The same keys and the same way of sending for all that lie in it. In the trash too: they can come back.
    for (const { job, place, sub } of usesOf(id, [...d.jobs, ...trashed(d)])) if (place) putPlace(job, place, { ...inside(now, sub, filesOf(job), placeAt(job, place)!.drive?.folder), depot: placeAt(job, place)!.depot });
    if (at < 0 || JSON.stringify(old) !== JSON.stringify(now)) {
      const title = titled(d.depots!, now);
      addAct(d, null, now.copy ? (at < 0 ? `공용 복사 저장소 등록 ${title}` : `공용 복사 저장소 변경 ${title}`) : at < 0 ? `공용 백업 저장소 등록 ${title}` : `공용 백업 저장소 변경 ${title}`);
    }
  });
  return { ...(wrong.length ? { wrong } : lacking(depot) && { lacks: lacking(depot) }) };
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
        startOver(d, job, place!);
        delete d.trials?.[job.id];
      }
    }
    unlink(trashed(d), depot.id);
    addAct(d, null, now.copy ? `공용 복사 저장소 위치 변경 ${title}` : `공용 백업 저장소 위치 변경 ${title}`);
  });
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
  if (before !== after) addAct(d, null, depot.copy ? `공용 복사 저장소 이름 변경 ${before} → ${after}` : `공용 백업 저장소 이름 변경 ${before} → ${after}`);
});

// Only from the list: nothing in the folder or in the cloud is touched.
export const removeDepot = (id: string) => update((d) => {
  const depot = find(d, id), uses = usesOf(id, d.jobs);
  if (uses.length) throw new Error(`쓰는 백업이 있어 삭제 불가: ${uses.map((u) => u.job.name).join(", ")}`);
  const title = titled(d.depots!, depot);
  addAct(d, null, depot.copy ? `공용 복사 저장소 삭제 ${title}` : `공용 백업 저장소 삭제 ${title}`);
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
export async function shareFrom(jobId: string, at: { place?: string; store?: string }, name = ""): Promise<{ id: string; there?: string }> {
  return update((d) => {
    const job = d.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error("없는 백업");
    free([{ job, sub: "" }]);
    const place = at.place ? placeAt(job, at.place) : undefined, store = at.store ? job.stores?.find((s) => s.id === at.store) : undefined, from = place ?? store;
    if (!from || !(from.dest || place?.drive)) throw new Error("저장 위치 저장 필요");
    if (from.depot?.id) throw new Error("이미 공용 저장소를 쓰는 위치");
    const drive = place?.drive;
    let sub: string, made: Pick<Depot, "dest" | "drive">;
    if (store) { sub = ""; made = { dest: store.dest }; } // it has a folder for each backup already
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
    const same = kin.find((one) => !one.drive === !made.drive && whereOf(one) === whereOf(made) && (!made.drive || (one.drive!.s3 ? one.drive!.s3.accessKey === made.drive.s3?.accessKey : one.drive!.clientId === made.drive.clientId)));
    const depot = same ?? { id: crypto.randomUUID().slice(0, 8), name: name.slice(0, 40), ...made, ...(store && { copy: true as const }) };
    const lack = lacking(depot);
    if (lack) throw new Error(lack);
    if (usesOf(depot.id, [job]).length) throw new Error("한 백업에서 같은 공용 저장소는 한 번만 사용 가능");
    const twin = !same && depot.name && kin.find((one) => titled(d.depots!, one).toLowerCase() === depot.name.toLowerCase());
    if (twin) throw new Error(`같은 이름의 저장소가 이미 있음: "${titled(d.depots!, twin)}"`);
    if (!same) (d.depots ??= []).push(depot);
    if (store) store.depot = { id: depot.id, sub: folderFor(job) };
    else putPlace(job, at.place!, { ...from, depot: { id: depot.id, sub } });
    const title = titled(d.depots!, depot);
    addAct(d, null, store ? `공용 복사 저장소 등록 ${title} (${job.name})` : `공용 백업 저장소 등록 ${title} (${job.name})`, "did", actor());
    return { id: depot.id, ...(same && { there: titled(d.depots!, same) }) };
  });
}
