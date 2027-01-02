import { mayCarry } from "./chain-read";
import { storePath } from "./store-path";
import { isOwn, refuse } from "./store-fault";
import { permanentName } from "./words";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { actor, as } from "./actor";
import { claimCopy } from "./archive-own";
import { TransferResult } from "./transfer-result";
import { again, always, check, commit, clean, count, isCancel, newRun, type Run, signal, watch, within } from "./cancel";
import { inside, key, titled } from "./depot-place";
import { sizeIn, type StoredCopy } from "./copy-identity";
import { CHANGED, identity, markAt, swap } from "./swap";
import { type Bit, joined, saveBits, locate, type Located, onDisk as located } from "./download";
import { nameAt } from "./file-kind";
import { copyChecked } from "./gitea";
import { limitsNow } from "./limits";
import { log } from "./log";
import { openDest, readDest, saveMarker } from "./marker";
import { follow } from "./operations";
import { folderFor, isMany, only, placesOf, storeSub, storeSubs, titleOf, STORE_PLACE } from "./places";
import { KEEPS, markCopy, refuseLocked } from "./file-marks";
import { diskThere } from "./platform";
import { copy, sameFolder, STRICT } from "./robocopy";
import { lookAgain } from "./room";
import { folderSize, MARKER } from "./status";
import { cloudName, fileOf, gb } from "./steps";
import { addAct, dataDir, read, readHistory, shared, update } from "./store";
import { GONE, MIRROR } from "./sync";
import type { Copying, Depot, In, Job, LogEntry, Store, StoreView } from "./types";
import { checkPlace } from "./validate";

// Kept backups that are copied to a copy store, which is only somewhere else to have them, or that go along when a backup gets another place.
// Both take their turn with the backups, and nothing can be changed at that backup meanwhile. What is not finished has another name until it is.
export type Under = Copying & { run: Run; half: number; files: number; size: number }; // files, size: what was brought, for the records
const going = new Map<string, Under>();
export function copyView(id: string): Copying | null {
  const one = going.get(id);
  return one ? viewOf(one) : null;
}
function viewOf(one: Under): Copying {
  const { run, half, kind, to, nth, of, share, waiting, ended } = one, view: Copying = { file: one.file, from: one.from, kind, to, nth, of, share, waiting, ended }, { done, total } = run.progress;
  if (view.ended || view.waiting) return view;
  return { ...view, share: Math.min(1, (view.nth - 1 + half + (done && total ? Math.min(1, done / total) / 2 : 0)) / Math.max(1, view.of)) };
}
export function notCopying(id: string) {
  const one = going.get(id);
  if (one && !one.ended) throw new Error("백업 파일을 복사하거나 옮기는 중. 끝난 뒤 가능");
}
export const copying = () => [...going.values()].some((one) => !one.ended);

export function closeCopies() {
  for (const one of going.values()) if (!one.ended && !one.run.final) one.run.abort.abort();
}

export function stopCopy(id: string) {
  const one = going.get(id);
  if (!one || one.ended) throw new Error("복사 중이 아님");
  if (one.run.final) throw new Error("거의 끝나서 취소할 수 없음");
  one.run.abort.abort();
}

// `work` gives back what is said when it went well.
// `facts` are kept with how it went.
// `word`: what the activity calls it.
export function begin(id: string, kind: Copying["kind"], to: string, facts: [string, string][], work: (one: Under) => Promise<string>, word = kind === "copy" ? "백업 파일 복사" : "저장 위치 변경", file?: string, about: { name?: string; from?: string } = {}, place?: string) {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  notCopying(id);
  if (shared.active.has(id)) throw new Error("백업 중. 끝난 뒤 가능");
  shared.active.add(id);
  const run = newRun();
  run.tell = () => shared.changed?.();
  const one: Under = { file, from: place, kind, to, nth: 1, of: 1, share: 0, waiting: true, run, half: 0, files: 0, size: 0 }, by = actor();
  let began = Date.now();
  going.set(id, one);
  follow({ pc: "", act: kind, to, name: file, ...about }, () => { const { of, share, ended } = viewOf(one); return { count: of, share, ended }; });
  shared.queue = shared.queue.then(async () => {
    one.waiting = false;
    began = Date.now();
    let good = false, text = "취소됨";
    const unwatch = watch(run, limitsNow().hours);
    try {
      text = await within(run, async () => { check(); return work(one); });
      good = true;
    } catch (e) {
      if (!isCancel(e) || run.late) {
        text = run.late ?? ((e as NodeJS.ErrnoException).code === "ENOSPC" ? "빈 용량이 모자람" : (e as Error).message);
        console.error("backup files not copied", id, to, e);
      }
    } finally {
      unwatch();
      const ended = { good, text, at: new Date().toISOString() };
      log(`${id}: ${kind} to ${to}: ${text}`);
      const cancelled = !good && text === "취소됨";
      await update((d) => {
        const job = d.jobs.find((j) => j.id === id);
        if (job) addAct(d, job, `${word} ${good ? "완료" : cancelled ? "취소" : "실패"} ${to}${good || cancelled ? "" : ` (${text})`}`, good ? "ok" : cancelled ? "off" : "failed", by, { kind, facts: [...facts, ["백업 파일", `${one.files}개`], [good || cancelled ? "내용" : "이유", text]], size: one.size, ms: Date.now() - began });
      }).catch(console.error);
      one.ended = ended; // only now, as the next file is sent as soon as this is told
      shared.active.delete(id);
      for (const key of shared.probes.keys()) if (key.startsWith(id)) shared.probes.delete(key);
      lookAgain();
      shared.changed?.();
    }
  });
}

async function enough(dir: string, bytes: number) {
  const { bavail, bsize } = await fs.statfs(dir);
  if (bavail * bsize < bytes) throw new Error(`빈 용량이 모자람. 약 ${gb(bytes)} 필요, 남은 용량 ${gb(bavail * bsize)}`);
}

async function hashOf(at: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(at, { highWaterMark: 1024 * 1024 }), hash, { signal: signal() });
  return hash.digest("hex");
}

// A matching name and even identical contents do not establish ownership.
// Keep proof outside the destination, bound to this particular file and backup.
// over: the mark of a file there, whatever is in it, that somebody saw and chose to overwrite.
type Receipt = { made: string; replace: boolean; over?: string };
const proofOf = (id: string, made: string, target: string) => path.join(dataDir, "copy-receipts", createHash("sha256").update(JSON.stringify([id, made, path.resolve(target)])).digest("hex"));
async function prove(proof: string, target: string) {
  const temp = proof + "." + randomUUID();
  try {
    await fs.writeFile(temp, await identity(target), { flag: "wx" });
    await fs.rename(temp, proof);
  } finally { await fs.rm(temp, { force: true }).catch(console.error); }
}
// Whether the file there is still the copy of that very backup.
export const isCopyOf = async (id: string, made: string, target: string, mark: string) => await fs.readFile(proofOf(id, made, target), "utf8").catch(() => "") === mark;
async function publish(job: Job, found: Located, work: string, target: string, one: Under, receipt: Receipt) {
  const proof = proofOf(job.id, receipt.made, target);
  const previous = receipt.replace ? await fs.readFile(proof, "utf8").catch(() => "") : "";
  const saved = work + ".old";
  await fs.mkdir(path.dirname(proof), { recursive: true });
  if (receipt.over) {
    if (await markAt(target) !== receipt.over) throw new Error(CHANGED);
    if (!await sameAs(found, work, one)) throw new Error("저장한 파일이 원본과 다름");
    check();
    commit();
    return swap(work, target, receipt.over, async () => {
      if (one.kind === "move" && !await sameAs(found, target, one)) throw new Error("복사한 파일이 원본과 달라 이동 안 함. 원본 유지");
      await prove(proof, target);
    });
  }
  if (receipt.replace) {
    if (!previous || previous !== await identity(target)) throw new Error("이 프로그램이 만든 사본인지 확인 불가");
    if (!job.drive && await fs.realpath(target) === await fs.realpath(path.join(job.dest, found.name))) throw new Error("이미 그 저장소에 있음");
    if (!await alreadyThere(found, target, one) || !await sameAs(found, work, one)) throw new Error("저장한 파일이 원본과 다름");
  }
  check();
  if (receipt.replace) {
    commit();
    await fs.rename(target, saved);
  }
  let installed = false;
  try {
    if (receipt.replace && previous !== await identity(saved)) throw new Error("같은 이름의 다른 파일");
    if (await fs.lstat(target).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; })) throw new Error("같은 이름의 다른 파일");
    await fs.rename(work, target);
    installed = true;
    if (receipt.replace && one.kind === "move" && !await sameAs(found, target, one)) throw new Error("복사한 파일이 원본과 달라 이동 안 함. 원본 유지");
    await prove(proof, target);
  } catch (e) {
    if (installed) await fs.rename(target, work);
    if (receipt.replace) await fs.rename(saved, target);
    throw e;
  }
  if (receipt.replace) await fs.rm(saved, { recursive: true, force: true, maxRetries: 3 }).catch(console.error);
}

// Stage beside the target so that the old copy occupies space until verification finishes.
export async function bring(job: Job, found: Located, target: string, one: Under, receipt?: Receipt) {
  const work = receipt ? `${target}.${randomUUID()}.copying` : `${target}.copying`;
  const wipe = () => always(() => fs.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const own = !job.drive && path.join(job.dest, found.name);
  const bits = found.files.flatMap(({ bit }) => bit ?? []), whole = bits.reduce((n, b) => n + b.size, 0);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await enough(path.dirname(target), whole);
  await wipe(); // from one that was cut short
  one.half = 0;
  clean();
  try {
    if (own && found.folder) {
      await fs.mkdir(work);
      await copy(job, own, work, [], [], STRICT, true);
      if (!(await sameFolder(own, work, []))) throw new Error("저장한 파일이 원본과 다름");
    } else if (own) await copyChecked(own, work, async (step) => { check(); if (step === "compare") one.half = 0.5; });
    else {
      // From a cloud: what arrives is counted and compared with what was written.
      let done = 0;
      const save = async (some: Bit[], to: string) => {
        const hash = createHash("sha256"), size = some.reduce((n, b) => n + b.size, 0);
        const seen = new Transform({ transform(chunk: Buffer, _, go) { hash.update(chunk); done += chunk.length; count(done, whole); go(null, chunk); } });
        await saveBits(some, seen, to);
        if ((await fs.stat(to)).size !== size || (await hashOf(to)) !== hash.digest("hex")) throw new Error("저장한 파일이 원본과 다름");
      };
      if (!found.folder) await save(bits, work);
      else {
        await fs.mkdir(work);
        for (const { name, bit } of found.files) {
          const to = path.join(work, name);
          if (!to.startsWith(work + path.sep)) throw new Error(`백업 파일 안의 이름이 올바르지 않음: ${name}`);
          await fs.mkdir(bit ? path.dirname(to) : to, { recursive: true });
          if (bit) await save([bit], to);
        }
      }
    }
    check();
    if (receipt) await publish(job, found, work, target, one, receipt);
    else await fs.rename(work, target);
    one.files++;
    one.size += whole;
  } catch (e) {
    await wipe().catch(console.error);
    throw e;
  }
}

// Whether all that is in the original is in the new one as well, byte for byte, and nothing else. The original is read anew, from a cloud too.
export async function sameAs(found: Located, target: string, one: Pick<Under, "to">): Promise<boolean> {
  const flat = (name: string) => name.replace(/\\/g, "/").replace(/\/$/, "");
  const there = await located(target, found.name);
  if (there.folder !== found.folder) return false;
  if (!found.folder) return await hashOfBits(found.files.flatMap(({ bit }) => bit ?? []), one) === await hashOf(target);
  const names = new Map(there.files.map((f) => [flat(f.name), f]));
  if (found.files.filter(({ bit }) => bit).length !== there.files.filter(({ bit }) => bit).length) return false;
  for (const { name, bit } of found.files) {
    check();
    const its = names.get(flat(name));
    if (!its || !bit !== !its.bit || bit?.size !== its.bit?.size) return false;
    if (bit && await hashOfBits([bit], one) !== await hashOf(path.join(target, its.name))) return false;
  }
  return true;
}
async function hashOfBits(bits: Bit[], one: Pick<Under, "to">) {
  const hash = createHash("sha256");
  for (const bit of bits) {
    check();
    let size = 0;
    for await (const chunk of joined([bit]) as AsyncIterable<Buffer>) { check(); hash.update(chunk); size += chunk.length; }
    if (size !== bit.size) return `${one.to} short`; // broken off on the way: like nothing else
  }
  return hash.digest("hex");
}

// ---- Copy stores

export const storesOf = (stores: Store[] = []): StoreView[] => stores.map((one, i) => ({ ...one, title: permanentName(one.name) || `영구 저장소 ${i + 1}` }));
// The folder of a backup there. One that is only for this backup has it called after it, too.
export const storeDir = (job: Job, store: Store) => path.join(store.dest, storeSub(job, store));

const called = (place: { dest: string; drive?: Job["drive"] }) => (place.drive ? [cloudName(place.drive), place.drive.folder].filter(Boolean).join(" ") : place.dest);

// The copy stores of a backup, and what is there of what is kept.
export async function storesView(job: Job): Promise<StoreView[]> {
  const kept = (await readHistory(job.id)).filter((e) => e.ok && !e.gone);
  const stores = storesOf(job.stores), single = !isMany(job), unsafe = new Set<string>();
  for (const store of stores) for (const sub of storeSubs(job, store)) {
    if (isOwn(job, path.join(store.dest, sub)) || (sub.includes("/") && !await storePath(store.dest, sub).catch(() => false))) unsafe.add(path.join(store.dest, sub));
  }
  return stores.map((store) => ({ ...store, has: store.dest && diskThere(store.dest) ? kept.flatMap((e) => {
    const name = fileOf(e.message);
    return name && [name, ...Object.values(e.names ?? {})].some((one) => {
      return storeSubs(job, store).some((sub) => {
        try {
          if (unsafe.has(path.join(store.dest, sub))) return false;
          const file = statSync(path.join(store.dest, sub, one), { throwIfNoEntry: false });
          const size = sizeIn(e, single);
          return file && (file.isDirectory() || size === undefined || file.size === size);
        } catch { return false; }
      });
    }) ? [name] : [];
  }) : [] }));
}

// Whether a file there has what the original on a disk here has in it, read to the last byte. Nothing is known without such an original.
// What was found out about two files stays as long as neither of them changes.
const compared = new Map<string, boolean>();
export async function likeOriginal(job: Job, entry: LogEntry, target: string): Promise<boolean | undefined> {
  const name = path.basename(target);
  for (const place of placesOf(job)) {
    if (place.drive || nameAt(entry, place.id) !== name) continue;
    const at = only(job, place), found = await locate(at, name).catch(() => undefined);
    if (!found) continue;
    const stamp = await fingerprint(path.join(place.dest, name), target).catch(() => undefined), key = stamp && JSON.stringify([place.dest, target, stamp]), known = key && compared.get(key);
    if (typeof known === "boolean") return known;
    const same = await alreadyThere(found, target, { to: "" }).catch((e: Error) => { if (e.message !== "같은 이름의 다른 파일") throw e; return false; });
    if (key) {
      if (compared.size >= 4096) compared.clear();
      compared.set(key, same);
    }
    return same;
  }
}
// The same, but one that was proved when it was brought there is not read again.
export async function isBackup(job: Job, log: LogEntry[], target: string): Promise<boolean | undefined> {
  const name = path.basename(target), its = log.filter((e) => e.ok && [fileOf(e.message), ...Object.values(e.names ?? {})].includes(name)), mark = await markAt(target);
  for (const e of its) if (mark && await isCopyOf(job.id, e.at, target, mark)) return true;
  const entry = its.find((e) => !e.gone);
  return entry && likeOriginal(job, entry, target);
}
// Which backups one store has, for the page that is open. Comparing can take long: what is not known by then is told by its size, and goes on for the next time.
const SOON = 2000;
const looking = new Map<string, Promise<Set<string>>>();
export async function namesThere(job: Job, id: string): Promise<string[]> {
  const store = (await storesView(job)).find((one) => one.id === id);
  if (!store?.has?.length) return [];
  const key = `${job.id} ${id}`, wrong = new Set<string>(), has = [...new Set(store.has)];
  const look = async () => {
    const log = await readHistory(job.id), kept = new Map(log.filter((e) => e.ok && !e.gone).map((e) => [fileOf(e.message), e]));
    for (const main of has) for (const name of new Set([main, ...Object.values(kept.get(main)?.names ?? {})])) for (const sub of storeSubs(job, store)) {
      const target = path.join(store.dest, sub, name), file = statSync(target, { throwIfNoEntry: false });
      if (file?.isFile() && await isBackup(job, log, target) === false) wrong.add(main);
    }
    return wrong;
  };
  if (!looking.has(key)) looking.set(key, look().catch((e) => { console.error("copies not compared", (e as Error).message); return wrong; }).finally(() => looking.delete(key)));
  const other = await Promise.race([looking.get(key)!, new Promise<Set<string>>((done) => setTimeout(() => done(wrong), SOON).unref())]);
  return has.filter((name) => !other.has(name));
}

// Up to version 403 the copy stores belonged to the dashboard and were there for every backup. Now they are stores that all can use, and every backup there is has them all.
export async function moveStores() {
  const { stores, storesMoved } = await read();
  if (!stores || storesMoved) return;
  await update((d) => {
    d.storesMoved = true; // they stay where they were, for a version that is taken back
    if (!stores.length) return;
    d.depots = [...(d.depots ?? []), ...stores.filter((s) => !d.depots?.some((o) => o.id === s.id)).map(({ id, name, dest }) => ({ id, name, dest, copy: true as const }))];
    for (const job of [...d.jobs, ...(d.trash ?? []).map((t) => t.job)]) if (job.method !== "sync") job.stores = [...(job.stores ?? []), ...stores.filter((s) => !job.stores?.some((o) => o.id === s.id)).map(({ id, name, dest }) => ({ id, name, dest, depot: { id, sub: folderFor(job) } }))];
    addAct(d, null, "대시보드 설정의 영구 저장소를 공용 저장소 설정 탭으로 옮기고 모든 백업에 연결", "did", "");
  });
}

// Return true only for an identical file in this card's destination folder.
export async function alreadyThere(found: Located, target: string, one: Pick<Under, "to">) {
  const stat = await fs.lstat(target).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
    return null;
  });
  if (!stat) return false;
  if (stat.isSymbolicLink() || stat.isDirectory() !== found.folder ||
      (!found.folder && stat.size !== found.files.reduce((total, f) => total + (f.bit?.size ?? 0), 0)) ||
      !await sameAs(found, target, one)) throw new Error("같은 이름의 다른 파일");
  return true;
}

// Only the open file list asks for these checks. Avoid reading the same unchanged local
// archive again while the popup is open. Transfers themselves always verify the bytes.
const checkedCopies = new Map<string, string>();
async function fingerprint(source: string, target: string) {
  const stats = await Promise.all([source, target].map((file) => fs.lstat(file, { bigint: true })));
  if (!stats.every((s) => s.isFile())) return;
  return stats.map((s) => [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs].join(":")).join("/");
}

export async function storedCopies(id: string): Promise<StoredCopy[]> {
  const { jobs, depots = [] } = await read();
  const job = jobs.find((j) => j.id === id);
  if (!job?.stores?.length || job.method === "sync") return [];
  const records = await readHistory(id), places = placesOf(job);
  const result: StoredCopy[] = [];
  for (const store of storesOf(job.stores)) {
    if (!store.dest) continue;
    const depot = depots.find((d) => d.id === store.depot?.id);
    const title = depot ? titled(depots, depot) : store.title;
    const names = new Map<string, string>();
    for (const sub of storeSubs(job, store)) {
      if (sub.includes("/")) await storePath(store.dest, sub);
      const dir = path.join(store.dest, sub);
      if (isOwn(job, dir)) continue;
      for (const file of await fs.readdir(dir).catch(() => [] as string[])) if (!names.has(file)) names.set(file, dir);
    }
    if (!names.size) continue;
    for (const entry of records) {
      if (!entry.ok || entry.gone) continue;
      const main = fileOf(entry.message);
      if (!main) continue;
      for (const place of places) {
        const name = entry.names ? entry.names[place.id] : main;
        if (!name || !names.has(name)) continue;
        const target = path.join(names.get(name)!, name);
        try {
          const stamp = !place.drive && await fingerprint(path.join(place.dest, name), target);
          const key = JSON.stringify([id, place.id, entry.at, target]);
          if (!stamp || checkedCopies.get(key) !== stamp) {
            const found = await locate(only(job, place), name);
            if (!found || !await alreadyThere(found, target, { to: title })) continue;
            if (stamp) {
              if (checkedCopies.size >= 4096) checkedCopies.clear();
              checkedCopies.set(key, stamp);
            }
          }
          result.push({ name: main, made: entry.at, title });
          break;
        } catch { /* missing, changed or no longer readable */ }
      }
    }
  }
  return result;
}

// Each item can finish, stay in place or fail. Only cancellation ends the whole batch early.
export async function batch(one: Under, names: string[], work: (name: string) => Promise<"done" | "dropped" | "present" | "replaced">) {
  const result = new TransferResult();
  one.of = names.length;
  for (const [i, name] of names.entries()) {
    if (i) again();
    check();
    one.nth = i + 1;
    one.half = 0;
    one.run.tell?.();
    try {
      const outcome = await work(name);
      result[outcome]++;
    } catch (e) {
      if (isCancel(e)) throw e;
      result.fail(e);
    }
  }
  const text = result.text(one.kind === "move");
  if (result.failed) throw new Error(text);
  return text;
}

export async function copyFiles(id: string, names: string[], store: string, overwrite = false) {
  const { jobs } = await read();
  const job = jobs.find((j) => j.id === id), to = storesOf(job?.stores).find((s) => s.id === store);
  if (!job) throw new Error("없는 백업");
  if (!to) throw new Error("없는 영구 저장소");
  if (!to.dest) throw new Error("설정 필요");
  if (job.method === "sync") throw new Error("동기화 백업은 영구 저장소로 복사 불가");
  refuse(job, to, jobs);
  const history = await readHistory(id);
  const chosen = [...new Set(names)];
  if (!chosen.length) throw new Error("복사할 백업 파일 선택 필요");
  begin(id, "copy", to.title, [["원래 위치", placesOf(job).map(called).join(", ")], ["복사한 곳", `${to.title} ${storeDir(job, to)}`]], async (one) => {
    refuse(job, to, (await read()).jobs); // another backup can have got that folder while this one waited
    if (!diskThere(to.dest)) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    return batch(one, chosen, async (name) => {
      mayCarry(name);
      const entry = history.find((e) => e.ok && !e.gone && fileOf(e.message) === name);
      if (!entry) throw new Error("없는 백업 파일");
      let reason = "백업 파일이 저장 위치에 없음";
      for (const place of placesOf(job)) {
        const called = entry.names ? entry.names[place.id] : name;
        if (!called) continue;
        check();
        if (to.depot?.sub.includes("/")) await storePath(to.dest, to.depot.sub, true);
        const target = path.join(storeDir(job, to), called);
        try {
          const from = only(job, place), found = await locate(from, called);
          if (!found) continue;
          const replace = await alreadyThere(found, target, one), lands = { job: id, place: `${STORE_PLACE}${to.id} ${path.relative(to.dest, path.dirname(target)).split(path.sep).join("/")}`, name: called };
          if (replace) await claimCopy(id, store, called);
          if (replace && !overwrite) return "present";
          if (replace) await refuseLocked(lands, KEEPS);
          await bring(from, found, target, one, { made: entry.at, replace });
          await markCopy({ job: id, place: place.id, name: called }, lands, replace);
          return replace ? "replaced" : "done";
        } catch (e) {
          if (isCancel(e)) throw e;
          reason = (e as Error).message;
        }
      }
      throw new Error(reason);
    });
  }, undefined, undefined, { name: chosen.length === 1 ? chosen[0] : undefined, from: placesOf(job).length === 1 ? titleOf(job, placesOf(job)[0].id) : undefined });
}

// ---- Another place

type Data = Awaited<ReturnType<typeof read>>;
export function putPlace(job: Job, place: string, to: Pick<Job, "dest" | "drive" | "depot">) {
  const { dest, drive, depot } = to;
  if (job.more?.some((p) => p.id === place)) return void (job.more = job.more.map((p) => (p.id === place ? { id: p.id, ...(p.placeOff && { placeOff: true }), ...(p.aside && { aside: true }), dest, ...(drive && { drive }), ...(depot && { depot }) } : p)));
  Object.assign(job, { dest, drive, depot });
}
// Nothing is there yet: all that was known of this place goes.
export function startOver(d: Data, job: Job, place: string) {
  if (d.marks) d.marks = d.marks.filter((one) => one.job !== job.id || one.place !== place);
  const state = d.state[job.id];
  if (!state) return;
  delete state.saved?.[place];
  if (state.round) state.round.done = state.round.done.filter((one) => one !== place);
  if (!job.more?.length) { delete d.state[job.id]; job.scheduledFrom = new Date().toISOString(); }
}

// `files`: whether the backups that are kept go along (move), are copied and stay here too (copy), or stay where they are and it begins with none (leave).
// `link`: it goes along with a store that all backups can use, and belongs to it again once it is there. Without one it is a place of this backup alone from now on.
export type Files = "move" | "copy" | "leave";
const still = (depots: Depot[] | undefined, link: In | undefined, dest: string) => { const depot = link && depots?.find((d) => d.id === link.id); return depot && inside(depot, link!.sub, false).dest === dest ? link : undefined; };
export async function changePlace(id: string, place: string, wanted: unknown, files: Files, link?: In) {
  notCopying(id);
  if (shared.active.has(id)) throw new Error("백업 중에는 저장 위치 변경 불가");
  const { jobs } = await read();
  const job = jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  const at = placesOf(job).find((p) => p.id === place);
  if (!at || at.drive || !at.dest) throw new Error("폴더인 저장 위치만 변경 가능");
  const dest = checkPlace(job, place, wanted, jobs.filter((j) => j.id !== id));
  const title = titleOf(job, place);
  const from = only(job, at), into: Job = { ...from, dest, depot: link };
  await openDest(into); // it can be opened, and no other backup uses it
  const facts: [string, string][] = [["저장 위치", title], ["원래 위치", at.dest], ["새 위치", dest], ["방법", { move: "백업 파일 옮기기", copy: "백업 파일 복사하기", leave: "백업 파일 안 옮기기" }[files]]];
  // Told of by itself below, not as a change of the settings.
  const change = () => as("", () => update((d) => {
    const mine = d.jobs.find((j) => j.id === id);
    const its = mine && placesOf(mine).find((p) => p.id === place);
    if (!mine || its?.dest !== at.dest) throw new Error("그 사이에 저장 위치가 바뀜");
    putPlace(mine, place, { dest, depot: still(d.depots, link, dest) });
    delete d.trials?.[id];
    if (files === "leave") startOver(d, mine, place);
  }));
  if (files === "leave") {
    await change();
    await update((d) => addAct(d, job, `저장 위치 변경 완료 ${title} → ${dest}`, "ok", actor(), { kind: "move", facts }));
    for (const key of shared.probes.keys()) if (key.startsWith(id)) shared.probes.delete(key);
    lookAgain();
    shared.changed?.();
    return;
  }
  begin(id, "move", `${title} → ${dest}`, facts, async (one) => {
    const old = await readDest(from), marker = await openDest(into);
    const beside = [...(old.synced ? [MIRROR] : []), GONE].filter((name) => existsSync(path.join(at.dest, name)));
    one.of = Math.max(1, old.snapshots.length + beside.length);
    for (const [i, name] of old.snapshots.entries()) {
      one.nth = i + 1;
      check();
      if (marker.snapshots.includes(name)) continue; // from a try before this one
      const found = await locate(from, name);
      if (!found) throw new Error(`백업 파일이 저장 위치에 없음: ${name}`);
      await bring(from, found, path.join(dest, name), one);
      marker.snapshots.push(name);
      await saveMarker(into, marker);
    }
    for (const [i, name] of beside.entries()) {
      one.nth = old.snapshots.length + i + 1;
      one.half = 0;
      clean();
      const its = path.join(at.dest, name), here = path.join(dest, name);
      await enough(dest, existsSync(here) ? 0 : await folderSize(its));
      await saveMarker(into, marker); // so that it is known whose it is
      await fs.mkdir(here, { recursive: true });
      await copy(from, its, here, [], [], STRICT, true);
      one.size += await folderSize(here);
      if (!(await sameFolder(its, here, []))) throw new Error("저장한 파일이 원본과 다름");
    }
    check();
    one.run.final = true;
    await saveMarker(into, Object.assign(marker, { synced: old.synced, print: old.print, of: old.of }));
    await change();
    const n = `백업 파일 ${old.snapshots.length + (old.synced ? 1 : 0)}개`;
    if (files === "copy") return `${n} 복사하고 저장 위치 변경 완료`;
    try {
      for (const name of [...old.snapshots, ...beside]) await fs.rm(path.join(at.dest, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
      await fs.rm(path.join(at.dest, MARKER), { force: true });
    } catch (e) {
      console.error("old backups not removed", at.dest, e);
      return `${n} 옮김. 원래 위치의 파일 일부는 삭제하지 못함: ${(e as Error).message}`;
    }
    return `${n} 옮기고 저장 위치 변경 완료`;
  });
}

// A copy store of a backup goes along with a store that all can use. Only what has the name of a backup from the log is taken there.
export async function changeStore(id: string, store: string, root: string, files: Files, link: In, from: string) {
  notCopying(id);
  if (shared.active.has(id)) throw new Error("백업 중에는 저장 위치 변경 불가");
  const { jobs } = await read(), job = jobs.find((j) => j.id === id), now = storesOf(job?.stores).find((s) => s.id === store);
  if (!job || !now) throw new Error("없는 영구 저장소");
  const to = path.join(root, link.sub);
  refuse(job, { ...now, dest: root, depot: link }, jobs);
  const facts: [string, string][] = [["영구 저장소", now.title], ["원래 위치", from], ["새 위치", to], ["방법", { move: "백업 파일 옮기기", copy: "백업 파일 복사하기", leave: "백업 파일 안 옮기기" }[files]]];
  const change = () => as("", () => update((d) => {
    const mine = d.jobs.find((j) => j.id === id)?.stores?.find((s) => s.id === store);
    if (!mine) throw new Error("그 사이에 영구 저장소가 바뀜");
    const depot = still(d.depots, link, to);
    if (!depot) throw new Error("그 사이에 공용 저장소가 바뀜");
    Object.assign(mine, { dest: root, depot });
    // Its files are in the other folder now.
    const was = `${STORE_PLACE}${store} `, left = path.relative(now.dest, from).split(path.sep).join("/");
    if (files !== "leave") for (const one of d.marks ?? []) if (one.job === id && one.place === was + left) one.place = was + link.sub;
  }));
  if (files === "leave") {
    await change();
    return void (await update((d) => addAct(d, job, `영구 저장소 위치 변경 완료 ${now.title} → ${to}`, "ok", actor(), { kind: "move", facts })));
  }
  begin(id, "move", `${now.title} → ${to}`, facts, async (one) => {
    if (!diskThere(root)) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    const known = new Set((await readHistory(id)).flatMap((e) => (e.ok ? [fileOf(e.message), ...Object.values(e.names ?? {})] : [])));
    const names = (await fs.readdir(from).catch(() => [])).filter((name) => known.has(name));
    one.of = Math.max(1, names.length);
    const stay = new Set<string>();
    for (const [i, name] of names.entries()) {
      one.nth = i + 1;
      check();
      const found = await located(path.join(from, name), name), target = path.join(to, name);
      if (!existsSync(target)) await bring({ ...job, drive: undefined, dest: from }, found, target, one);
      // Another store can be that folder already. Only what is there to the last byte may go from here.
      else if (files === "move") await alreadyThere(found, target, one).catch((e) => { if (isCancel(e)) throw e; stay.add(name); });
    }
    check();
    one.run.final = true;
    await change();
    // The same folder under another name: there is only one of each file.
    const [was, is] = await Promise.all([from, to].map((at) => fs.realpath(at).catch(() => "")));
    // Another store of this card is the old folder too: it keeps its files.
    const now = (await read()).jobs.find((j) => j.id === id), kept = !!now && storesOf(now.stores).some((s) => s.id !== store && s.dest && key(storeDir(now, s)) === key(from));
    if (files === "move" && was !== is && !kept) for (const name of names) if (!stay.has(name)) await fs.rm(path.join(from, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch((e) => console.error("old copy not removed", name, e));
    if (stay.size) return `영구 저장소 위치 변경 완료. 같은 이름의 다른 파일 ${stay.size}개는 원래 위치에 남김`;
    return files === "move" && !kept ? `백업 파일 ${names.length}개 옮기고 영구 저장소 위치 변경 완료` : `백업 파일 ${names.length}개 복사하고 영구 저장소 위치 변경 완료`;
  });
}
