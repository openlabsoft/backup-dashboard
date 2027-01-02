import { claimCopy } from "./archive-own";
import { storePath } from "./store-path";
import { folderPath } from "./folder-name";
import { refuse } from "./store-fault";
import fs from "node:fs/promises";
import path from "node:path";
import { intactBucket } from "./bucket";
import { commit } from "./cancel";
import { alreadyThere, batch, bring, isCopyOf, sameAs, begin as start, storeDir, storesOf, type Under } from "./copies";
import { key, titled, within } from "./depot-place";
import { foldersOf } from "./folder-history";
import { openDest, readDest, saveMarker } from "./marker";
import { afresh, copyThere, isFolder, nameAt, Other, seen, STORE, untouched } from "./disk-files";
import { mayCarry, mayGo } from "./chain-read";
import { dropAt, dropCopy, verify } from "./disks";
import { copyOnDisk, itself, locate, type Located, onDisk as located } from "./download";
import { intact } from "./drive";
import { KEEPS, markCopy, markMove, refuseLocked } from "./file-marks";
import { cloudJob, dropGuest, GUEST, guest, locateGuest, pathOf } from "./guests";
import { only, type Place, placesOf, storeSub, storeSubs, titleOf } from "./places";
import { guardOf, realNear } from "./explore-guard";
import { dropOut, keepOut, OUT, outAt } from "./outs";
import { diskOf } from "./platform";
import { cloudName, fileOf, plainName } from "./steps";
import { read, readHistory, recallFile, update } from "./store";
import { CHANGED, markAt, settleSwaps } from "./swap";
import { TransferResult } from "./transfer-result";
import type { Job, LogEntry, StoreView } from "./types";
import { storeFields } from "./validate";

// Copying, moving and downloading backup files that are there. What is deleted for that goes through disks.ts.

export async function downloadCopy(id: string, from: string, name: string) {
  return recordedCopy(id, from, name).catch((error: Error) => {
    if (error instanceof Other) throw new Error("백업할 때와 내용이 다름");
    if (error.message === "백업 기록으로 확인할 수 없어 삭제 불가") throw new Error("백업 기록으로 확인할 수 없음");
    throw error;
  });
}

async function recordedCopy(id: string, from: string, name: string) {
  if (!name || /[\\/:\0]/.test(name) || name === "." || name === "..") throw new Error("없는 백업 파일");
  if (from.startsWith(GUEST)) {
    const { one, depot } = await guest(from);
    if (one.job.id !== id || one.name !== name) throw new Error("없는 백업 파일");
    if (depot.drive) {
      const at = cloudJob(depot, one);
      if (!one.set || !(await (depot.drive.s3 ? intactBucket : intact)(at, one.set))) throw new Other();
      const found = await locate(at, name, one.set);
      if (!found) throw new Error("없는 백업 파일");
      return { job: one.job, found };
    }
    const file = pathOf(depot, one);
    await untouched(file, Date.parse(one.came), one.bytes);
    return { job: one.job, found: await copyOnDisk(depot.dest, file, name) };
  }
  const job = (await read()).jobs.find((j) => j.id === id);
  const store = storesOf(job?.stores).find((s) => from.startsWith(STORE + s.id + " "));
  if (!job || !store) throw new Error("없는 백업 파일");
  const { file } = await copyThere(job, store, from, name);
  return { job, found: await copyOnDisk(store.dest, file, name) };
}

// Where one lies at a place of the backup or in a copy store.
async function lies(job: Job, from: string, name: string): Promise<{ found: Located | undefined; at: Job }> {
  if (from.startsWith(GUEST)) {
    const { depot } = await guest(from), { one, found } = await locateGuest(from);
    if (one.job.id !== job.id || one.name !== name) throw new Error("없는 백업 파일");
    return { found, at: { ...job, dest: path.dirname(pathOf(depot, one)), drive: depot.drive } };
  }
  if (from.startsWith(OUT)) { const { at: file } = await outAt(job.id, from, name); return { found: await located(file, name), at: { ...job, dest: path.dirname(file), drive: undefined } }; }
  const place = placesOf(job).find((p) => p.id === from);
  if (place) { const at = only(job, place); return { found: await locate(at, name), at }; }
  const store = storesOf(job.stores).find((s) => from.startsWith(`${STORE}${s.id} `));
  if (!store) throw new Error("없는 백업 파일");
  const { file } = await copyThere(job, store, from, name);
  return { found: await located(file, name), at: { ...job, dest: path.dirname(file), drive: undefined } };
}
// The same for ship.ts, which brings it to another PC or into a cloud. gone: the original is to go afterwards.
export async function pickUp(id: string, from: string, name: string, gone: boolean) {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (job.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
  mayCarry(name);
  const log = await readHistory(id), place = placesOf(job).find((p) => p.id === from);
  if (place && gone) await mayGo(only(job, place), name, true);
  const entry = place ? log.find((e) => e.ok && !e.gone && nameAt(e, from) === name && fileOf(e.message)) : log.findLast((e) => e.ok && [fileOf(e.message), ...Object.values(e.names ?? {})].includes(name));
  if (place && !entry) throw new Error("없는 백업 파일");
  if (place && (gone || !place.drive)) await verify(job, place, name, log);
  return { job, made: entry?.at, found: (await lies(job, from, name)).found };
}

// When the backup was made that a file with that name holds.
const madeOf = (log: LogEntry[], from: string, name: string) => (log.find((e) => e.ok && !e.gone && nameAt(e, from) === name) ?? [name, plainName(name)].map((one) => log.findLast((e) => e.ok && [fileOf(e.message), ...Object.values(e.names ?? {})].includes(one))).find(Boolean))?.at;

// over: the mark of the file there that may be overwritten, whatever is in it, see standing.
// sub: in another folder of that store than that of the card.
async function deliver(job: Job, from: string, name: string, to: StoreView, one: Under, log: LogEntry[], move: boolean, place?: Place, overwrite = false, over = "", sub?: string) {
  mayCarry(name);
  if (place && move) { await mayGo(only(job, place), name, true); await verify(job, place, name, log); }
  const { found, at } = await lies(job, from, name);
  if (!found) throw new Error("백업 파일이 저장 위치에 없음");
  const folder = sub ?? to.depot?.sub;
  if (folder && (sub !== undefined || folder.includes("/"))) await storePath(to.dest, folder, true);
  const target = path.join(sub === undefined ? storeDir(job, to) : path.join(to.dest, sub), name);
  if (over) {
    if (await markAt(target) !== over) throw new Error(CHANGED);
    if (await itself(found) === await itself(await located(target, name))) throw new Error("이미 그 저장소에 있음");
    await bring(at, found, target, one, { made: madeOf(log, from, name) ?? "", replace: false, over });
    return "replaced";
  }
  const replace = await alreadyThere(found, target, one);
  if (replace) await claimCopy(job.id, to.id, name);
  // An alias of the original is not an independent copy.
  const alias = replace && move && await itself(found) === await itself(await located(target, name));
  if (replace && !overwrite) {
    if (!move || alias) return true;
    one.files++;
    return "dropped"; // it was compared byte for byte: the original can go
  }
  if (alias) throw new Error("이미 그 저장소에 있음");
  const made = log.find((e) => e.ok && !e.gone && nameAt(e, from) === name)?.at;
  if (replace && !made) throw new Error("없는 백업 파일");
  await bring(at, found, target, one, made ? { made, replace } : undefined);
  if (replace) return "replaced";
  // An alias of the original is not an independent copy.
  if (move && !at.drive && await fs.realpath(target) === await fs.realpath(path.join(at.dest, name))) throw new Error("이미 그 저장소에 있음");
  if (move && !(await sameAs(found, target, one))) {
    await fs.rm(target, { recursive: true, force: true, maxRetries: 3 });
    throw new Error("복사한 파일이 원본과 달라 이동 안 함. 원본 유지");
  }
  return false;
}

// How the place is called of what lies in that folder of a permanent store, as the view tells it.
const placeIn = (to: Pick<StoreView, "id" | "dest">, dir: string) => `${STORE}${to.id} ${path.relative(to.dest, dir).split(path.sep).join("/")}`;
// to: where it is now; same: it was there already.
async function finishMove(id: string, from: string, name: string, place: boolean, to: string, same = false) {
  commit();
  await markMove({ job: id, place: from, name }, { job: id, place: to, name }, same, async (): Promise<unknown> => place ? dropAt(id, from, name, false, true) : from.startsWith(OUT) ? dropOut(id, from, name) : from.startsWith(GUEST) ? dropGuest(from, { id, name }) : dropCopy(id, from, name, undefined, true)).catch((e: Error) => { throw new Error(`복사 완료. 원본은 삭제 안 함: ${e.message}`); }).finally(() => seen.clear());
}

// A checked name represents one backup, even if it is kept in several places.
// Move one available original per choice, never the other replicas.
export async function moveFiles(id: string, names: string[], store: string, overwrite = false) {
  const { jobs } = await read(), job = jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (job.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
  const to = storesOf(job.stores).find((s) => s.id === store);
  if (!to) throw new Error("없는 영구 저장소");
  if (!to.dest) throw new Error("설정 필요");
  if (!names.length) throw new Error("이동할 백업 파일 선택 필요");
  refuse(job, to, jobs);
  const log = await readHistory(id);
  const selected = [...new Set(names)];
  start(id, "move", to.title, [["옮긴 곳", `${to.title} ${storeDir(job, to)}`]], async (one) => {
    refuse(job, to, (await read()).jobs);
    if (!(await isFolder(diskOf(to.dest)))) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    const places = placesOf(job), found = await afresh(job, log);
    const kept = found.map((p) => new Set(p.kept.filter((f) => !f.sync).map((f) => f.name)));
    return batch(one, selected, async (main) => {
      const entry = log.find((e) => e.ok && !e.gone && fileOf(e.message) === main);
      if (!entry) throw new Error("없는 백업 파일");
      const place = places.find((p, j) => kept[j].has(nameAt(entry, p.id) ?? ""));
      if (!place) throw new Error("백업 파일이 저장 위치에 없음");
      const name = nameAt(entry, place.id)!;
      const lands = placeIn(to, storeDir(job, to));
      if (overwrite) await refuseLocked({ job: id, place: lands, name }, KEEPS);
      const outcome = await deliver(job, place.id, name, to, one, log, true, place, overwrite);
      if (outcome === true) return "present";
      await finishMove(id, place.id, name, true, lands);
      return outcome || "done";
    });
  }, "백업 파일 이동", undefined, { name: selected.length === 1 ? selected[0] : undefined, from: placesOf(job).length === 1 ? titleOf(job, placesOf(job)[0].id) : undefined });
}

export const ONLY_CARD = "이 카드의 폴더에만 놓을 수 있음";
const sameSub = (a: string, b: string) => !path.relative(path.join(path.sep, a), path.join(path.sep, b));
// From where to where one file goes. `sub`: into this folder of the store, as the explorer asks for it. Only of a store for all the card can keep in mind that it has files there too, see storeSubs.
async function routeOf(id: string, { from = "", name = "", store: wanted = "", depot: shelf = "", over = "", sub: asked = "" }: Record<string, string>) {
  const { jobs, depots = [], trash = [] } = await read(), job = jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (job.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
  const depot = depots.find((d) => d.id === shelf);
  if (shelf && !depot) throw new Error("없는 공용 저장소");
  if (depot && !depot.copy) throw new Error("영구 저장소로만 복사와 이동 가능");
  let stores = job.stores ?? [];
  const known = stores.find((s) => (shelf ? s.depot?.id === shelf : s.id === wanted));
  if (!known) {
    if (!depot) throw new Error("없는 영구 저장소");
    stores = storeFields([...stores.map((s) => ({ id: s.id, ...(s.depot ? { share: "yes", depot: s.depot.id } : { dest: s.dest }) })), { share: "yes", depot: shelf }], job, jobs.filter((j) => j.id !== id), { depots, gone: trash.map((t) => t.job), job }, stores);
  }
  const to = storesOf(stores).find((s) => (known ? s.id === known.id : s.depot?.id === shelf))!, title = depot ? titled(depots, depot) : to.title;
  if (!to.dest) throw new Error("설정 필요");
  refuse(job, to, jobs);
  const source = storesOf(job.stores).find((s) => from.startsWith(`${STORE}${s.id} `)), place = placesOf(job).find((p) => p.id === from);
  // One that came into a store for all goes another way, see ship.ts, but for where the card itself has a file with that name.
  const visitor = !!over && from.startsWith(GUEST) ? await guest(from) : undefined;
  if (!source && !place && !visitor && !from.startsWith(OUT)) throw new Error("없는 백업 파일");
  if (from.startsWith(OUT)) await outAt(id, from, name);
  const sub = asked && !sameSub(asked, storeSub(job, to)) ? asked : undefined, dir = sub === undefined ? storeDir(job, to) : path.join(to.dest, sub);
  if (sub !== undefined) {
    if (!to.depot) throw new Error(ONLY_CARD);
    if (folderPath(sub) !== sub) throw new Error("잘못된 폴더 이름");
    if (jobs.some((j) => [j.source, ...j.also ?? [], j.tempDir, j.preTemp, ...placesOf(j).map((p) => p.dest)].some((at) => at && within(at, dir)))) throw new Error("백업 카드의 원본이나 저장 위치와 겹치는 폴더");
  }
  // Two stores can be the same folder: then the file is there already, and it is the only one.
  if (source && ((source.id === to.id && !asked) || key(path.join(source.dest, from.slice(`${STORE}${source.id} `.length))) === key(dir))) throw new Error("이미 그 저장소에 있음");
  const log = await readHistory(id);
  if (place && !log.some((e) => e.ok && !e.gone && nameAt(e, from) === name && fileOf(e.message))) throw new Error("없는 백업 파일");
  return { job, known, stores, to, title, source, place, visitor, log, sub, dir };
}

// The files of this card are looked for in that folder too.
const remember = (id: string, to: StoreView, sub: string) => update((d) => {
  const mine = d.jobs.find((j) => j.id === id), its = mine?.stores?.find((s) => s.depot?.id === to.depot!.id);
  if (!mine || !its?.depot || its.dest !== to.dest) throw new Error("그 사이에 공용 저장소가 바뀜");
  if (!storeSubs(mine, its).some((one) => sameSub(one, sub))) its.depot.previous = [...its.depot.previous ?? [], { sub }];
});

// What stands where that file would go: how big it is and of when, beside the one that would be sent. `mark`: names the very file somebody saw, and only that one is overwritten then.
// Its time is that of the backup while it is known to be a copy of one, or else when it was written.
export type Standing = { sent?: { bytes: number; at?: string }; there: { bytes: number; at?: string; mark: string } | null; same?: true };
export async function standing(id: string, wish: Record<string, string>): Promise<Standing> {
  const { from = "", name = "" } = wish, { job, to, log, sub, dir } = await routeOf(id, { ...wish, over: "look" });
  await settleSwaps();
  if (!(await isFolder(diskOf(to.dest)))) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
  const folder = sub ?? to.depot?.sub;
  if (folder?.includes("/") && !await storePath(to.dest, folder)) return { there: null };
  const { found } = await lies(job, from, name);
  if (!found) throw new Error("백업 파일이 저장 위치에 없음");
  const target = path.join(dir, name), mark = await markAt(target);
  if (!mark) return { there: null };
  const made = madeOf(log, from, name), its = await located(target, name), size = (one: Located) => one.files.reduce((n, { bit }) => n + (bit?.size ?? 0), 0), when = async (file: string) => (await fs.stat(file)).mtime.toISOString();
  const local = found.at ?? found.files[0]?.bit?.at;
  return {
    sent: { bytes: size(found), at: made ?? (local && await when(local)) },
    there: { bytes: size(its), at: made && await isCopyOf(id, made, target, mark) ? made : await when(target), mark },
    ...(await itself(found) === await itself(its) && { same: true }),
  };
}

// Copies one backup file from where it is, a place of the backup or a copy store, to a copy store, or moves it there. It takes its turn with the backups, and the page follows it as any copying.
// Moved means: copied, then compared with the original byte for byte, and only then the original is deleted, in the same way and under the same rules as by hand. Whatever goes wrong before, the original stays.
// `over`: what lies there is overwritten, whatever is in it. It stays until the new one is whole, and comes back when something goes wrong, see swap.ts.
// `sub`: into another folder there than that of the card. The card keeps in mind from then on that it has files in it.
// `depot`: a store for all that this backup did not use yet. It gets a folder of its own there, once something has arrived.
export async function carry(id: string, wish: Record<string, string>, move: boolean) {
  const { from = "", name = "", depot: shelf = "", over = "" } = wish, { job, known, stores, to, title, source, place, visitor, log, sub, dir } = await routeOf(id, wish);
  const facts: [string, string][] = [["파일", name], ["원래 위치", place ? place.drive ? `${cloudName(place.drive)} ${place.drive.folder}` : place.dest : source?.title ?? visitor?.title ?? path.dirname(from.slice(OUT.length))], [move ? "옮긴 곳" : "복사한 곳", `${title} ${dir}`]];
  start(id, move ? "move" : "copy", title, facts, async (one) => {
    refuse(job, to, (await read()).jobs);
    if (!(await isFolder(diskOf(to.dest)))) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    const lands = placeIn(to, dir);
    if (over) { await refuseLocked({ job: id, place: lands, name }, KEEPS); await settleSwaps(); }
    const there = await deliver(job, from, name, to, one, log, move, place, false, over, sub);
    if (!known) await update((d) => {
      const mine = d.jobs.find((j) => j.id === id);
      if (!mine || !d.depots?.some((one) => one.id === shelf)) throw new Error("그 사이에 공용 저장소가 바뀜");
      if (!mine.stores?.some((s) => s.depot?.id === shelf)) mine.stores = [...(mine.stores ?? []), stores.find((s) => s.depot?.id === shelf)!];
    });
    if (sub !== undefined) await remember(id, to, sub);
    if (there === true) return "이미 있음";
    if (!move) { await markCopy({ job: id, place: from, name }, { job: id, place: lands, name }); return "백업 파일 복사 완료"; }
    await finishMove(id, from, name, !!place, lands, there === "dropped");
    return there === "dropped" ? TransferResult.DROPPED : "백업 파일 이동 완료";
  }, move ? "백업 파일 이동" : "백업 파일 복사", name, { from: source?.title ?? visitor?.title ?? (from.startsWith(OUT) ? path.dirname(from.slice(OUT.length)) : titleOf(job, from)) }, from);
}

// ---- Back to the place of the backup ----

export const STANDS = "원래 자리에 같은 이름의 파일이 있음";
// Undoes the moving of a backup file away from a place that the backup saves to, where nothing else can be put. Only what the log knows to have been just there goes back, into the very folder, and never over anything.
// `back`: that place; `was`: where it was.
export async function putBack(id: string, { from = "", name = "", back = "", was = "" }: Record<string, string>) {
  const look = async () => {
    const job = (await read()).jobs.find((j) => j.id === id), place = job && placesOf(job).find((p) => p.id === back);
    if (!job || !place) throw new Error("없는 백업");
    if (job.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
    const home = place.drive ? undefined : foldersOf(only(job, place)).find((one) => key(path.join(one.dest, name)) === key(was));
    if (!home || !name || path.basename(name) !== name) throw new Error("그 사이에 저장 위치가 바뀜");
    const log = await readHistory(id);
    if (!log.some((e) => e.ok && nameAt(e, back) === name && (e.gone || e.goneAt?.includes(back)))) throw new Error("없는 백업 파일");
    if (await markAt(path.join(home.dest, name))) throw new Error(STANDS);
    return { job, home, log, title: titleOf(job, back) };
  };
  const { job, home, title } = await look(), store = storesOf(job.stores).find((s) => from.startsWith(`${STORE}${s.id} `));
  if (!store && !from.startsWith(OUT)) throw new Error("없는 백업 파일");
  const lay = store?.title ?? path.dirname(from.slice(OUT.length));
  start(id, "move", title, [["파일", name], ["원래 위치", lay], ["옮긴 곳", home.dest]], async (one) => {
    const { job, home, log } = await look(), target = path.join(home.dest, name); // it waited for its turn
    await openDest(home); // nobody else uses it
    if (await deliver(job, from, name, { id: "", name: "", title, dest: home.dest }, one, log, true, undefined, false, "", "")) throw new Error(STANDS);
    try {
      commit();
      const marker = await readDest(home);
      if (!marker.snapshots.includes(name)) marker.snapshots.push(name);
      await saveMarker(home, marker);
      await recallFile(id, back, name);
    } catch (e) { await fs.rm(target, { recursive: true, force: true, maxRetries: 3 }); throw e; }
    await finishMove(id, from, name, false, back);
    return "백업 파일 이동 완료";
  }, "백업 파일 이동", name, { from: lay }, from);
}

// ---- To a folder outside of the stores ----

// In no store it is not among the backups of its card any more. The dashboard only keeps in mind which file it is, see outs.ts.
async function outRoute(id: string, { from = "", name = "", out = "" }: Record<string, string>) {
  const data = await read(), local = data.jobs.find((j) => j.id === id), job = local ?? (from.startsWith(GUEST) ? (await guest(from)).one.job as unknown as Job : undefined);
  if (!job || job.id !== id) throw new Error("없는 백업");
  if (job.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
  if (!name || path.basename(name) !== name) throw new Error("없는 백업 파일");
  if (!path.isAbsolute(out) || out.includes("\0")) throw new Error("놓을 폴더 필요");
  const dir = path.resolve(out), no = (await guardOf(data)).into(dir, await realNear(dir));
  if (no) throw new Error(no);
  const log = local ? await readHistory(id) : [], place = local && placesOf(local).find((p) => p.id === from);
  if (place && !log.some((e) => e.ok && !e.gone && nameAt(e, from) === name && fileOf(e.message))) throw new Error("없는 백업 파일");
  if (from.startsWith(OUT) && key(path.dirname((await outAt(id, from, name)).at)) === key(dir)) throw new Error("이미 그 폴더에 있음");
  return { local, job, dir, log, place };
}
export async function outThere(id: string, wish: Record<string, string>): Promise<Standing> {
  const { from = "", name = "" } = wish, { job, dir, log } = await outRoute(id, wish);
  await settleSwaps();
  const { found } = await lies(job, from, name);
  if (!found) throw new Error("백업 파일이 저장 위치에 없음");
  const target = path.join(dir, name), mark = await markAt(target);
  if (!mark) return { there: null };
  const its = await located(target, name), size = (one: Located) => one.files.reduce((n, { bit }) => n + (bit?.size ?? 0), 0);
  return { sent: { bytes: size(found), at: madeOf(log, from, name) }, there: { bytes: size(its), at: (await fs.stat(target)).mtime.toISOString(), mark }, ...(await itself(found) === await itself(its) && { same: true }) };
}
// As carry: the original only goes once what arrived is the same byte for byte.
export async function carryOut(id: string, wish: Record<string, string>, move: boolean) {
  const { from = "", name = "", over = "" } = wish, { local, job, dir, log, place } = await outRoute(id, wish), title = path.basename(dir) || dir, lay = from.startsWith(OUT) ? path.dirname(from.slice(OUT.length)) : from.startsWith(GUEST) ? (await guest(from)).title : place ? titleOf(job, from) : storesOf(job.stores).find((s) => from.startsWith(`${STORE}${s.id} `))?.title ?? "";
  start(id, move ? "move" : "copy", title, [["파일", name], ["원래 위치", lay], [move ? "옮긴 곳" : "복사한 곳", dir]], async (one) => {
    await outRoute(id, wish); // it waited for its turn
    if (!(await isFolder(diskOf(dir)))) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    const lands = OUT + path.join(dir, name);
    if (over) { await refuseLocked({ job: id, place: lands, name }, KEEPS); await settleSwaps(); }
    await fs.mkdir(dir, { recursive: true });
    const there = await deliver(job, from, name, { id: "", name: "", title, dest: dir }, one, log, move, place, false, over, "");
    if (local) await keepOut({ at: path.join(dir, name), job: id, name, made: madeOf(log, from, name) ?? "" });
    if (there === true) return "이미 있음";
    if (!move) { await markCopy({ job: id, place: from, name }, { job: id, place: lands, name }); return "백업 파일 복사 완료"; }
    await finishMove(id, from, name, !!place, lands, there === "dropped");
    return there === "dropped" ? TransferResult.DROPPED : "백업 파일 이동 완료";
  }, move ? "백업 파일 이동" : "백업 파일 복사", name, { from: lay }, from);
}
