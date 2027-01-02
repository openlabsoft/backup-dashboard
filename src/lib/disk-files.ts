import { storePath } from "./store-path";
import { isOwn } from "./store-fault";
import { sizeIn } from "./copy-identity";
import { foldersOf } from "./folder-history";
import fs from "node:fs/promises";
import path from "node:path";
import { type Backup, list as filesInBucket, backups as inBucket, place as placeIn, unlike } from "./bucket";
import { ask, FILES, backups as inDrive, json, patiently, tree } from "./drive";
import { FIXED } from "./fixed";
import { connection } from "./google";
import { readDest } from "./marker";
import { isCopied, only, placesOf, STORE_PLACE, storeSubs } from "./places";
import { diskOf } from "./platform";
import type { More } from "./records";
import { digest } from "./retention";
import { folderSize, MARKER } from "./status";
import { cloudName, fileOf } from "./steps";
import { readActs, readHistory, shared } from "./store";
import { GONE, MIRROR } from "./sync";
import type { Act, Job, LogEntry, StoreView } from "./types";
import { driveFolderId } from "./validate";

// What is there of the backups at every place, and whether it is as the backup left it.
const LATER = 60 * 1000; // what was changed longer than this after the end of a backup was changed by somebody else
export type State = "ok" | "other" | "unknown" | "looks";

// ---- What is there ----

export type Kept = { folder?: true; dir?: string; stamp?: string; parts?: number; name: string; bytes: number | null; sync?: boolean; whole?: boolean; look?: () => Promise<unknown>; key?: string; other?: true }; // other: in a copy store, and as big as no backup with that name; whole: known at once; look: how to find out, once for each key
export type Seen = { kept: Kept[]; problem?: string };
export const seen = new Map<string, { key: string; at: number; busy: boolean; took?: number; value?: Seen; work?: Promise<void> }>(); // took: ms, the last time
const sizes = new Map<string, number | null>(); // of what was measured. null: it is being measured, or waits for it
let line: Promise<unknown> = Promise.resolve();

// One folder after the other, in the background: a big one takes a while. A finished backup does not change, so once is enough.
function measure(key: string, look: () => Promise<number>): number | null {
  const now = sizes.get(key);
  if (now !== undefined) return now;
  sizes.set(key, null);
  line = line.then(look).then((n) => { sizes.set(key, n as number); }, (e) => { sizes.delete(key); console.error("size not known", (e as Error).message); });
  return null;
}

// What the message of a run says is worked out once: the whole log is gone through for each file.
const said = new WeakMap<LogEntry, { name?: string }>();
export function fileIn(entry: LogEntry) {
  let its = said.get(entry);
  if (!its) said.set(entry, its = { name: fileOf(entry.message) });
  return its.name;
}
export const nameAt = (entry: LogEntry, place: string) => (entry.names ? entry.names[place] : fileIn(entry));
// The one that made it: a later one can name it again when nothing had changed.
// All names of a log are gone through once, not for each file. A log that was read is never changed.
const makes = new WeakMap<LogEntry[], Map<string, Map<string, LogEntry>>>();
function namesIn(log: LogEntry[], key: string, namesOf: (e: LogEntry) => (string | undefined)[]) {
  let all = makes.get(log);
  if (!all) makes.set(log, all = new Map());
  let its = all.get(key);
  if (!its) {
    all.set(key, its = new Map());
    for (const e of log) if (e.ok) for (const name of namesOf(e)) if (name !== undefined) its.set(name, e); // the last one in the list stays
  }
  return its;
}
export const madeBy = (log: LogEntry[], place: string, name: string) => namesIn(log, `at ${place}`, (e) => (e.gone ? [] : [nameAt(e, place)])).get(name);
// The same wherever it was saved, also when that is gone: for a copy.
export const copiedFrom = (log: LogEntry[], name: string) => namesIn(log, "any", (e) => [fileIn(e), ...Object.values(e.names ?? {})]).get(name);
export const endOf = (e: LogEntry, place = "") => Math.max(Date.parse(e.at) + e.durationMs, Date.parse(e.backAt?.[place] ?? "") || 0); // place: one that came back there was written anew then

// Some at a time and in their order: on a disk in the network each look takes its time.
export async function inOrder<T, R>(all: T[], look: (one: T) => Promise<R>): Promise<R[]> {
  const done: R[] = [];
  for (let i = 0; i < all.length; i += 32) done.push(...await Promise.all(all.slice(i, i + 32).map(look)));
  return done;
}
export const isFolder = async (at: string) => (await fs.stat(at).catch(() => null))?.isDirectory() ?? false;

// names: only what is there, no folder is measured for it.
export async function onDisk(job: Job, place: string, one: boolean, log: LogEntry[], size?: number, strict = false, names = false): Promise<Kept[]> {
  const big = names ? () => null : measure;
  if (job.depot?.previous?.length) {
    const all: Kept[] = [];
    for (const [i, at] of foldersOf(job).entries()) {
      if (strict && !i && !await fs.stat(at.dest).catch((e) => { if (e.code !== "ENOENT") throw e; })) continue;
      for (const file of await onDisk(at, place, one, log, size, strict, names)) all.push({ ...file, dir: at.dest });
    }
    return all;
  }
  if (strict) await fs.stat(path.join(job.dest, MARKER));
  else if (!(await fs.stat(path.join(job.dest, MARKER)).catch((e: NodeJS.ErrnoException) => { if (job.depot && e.code !== "ENOENT") throw e; return null; }))) {
    if (!(await isFolder(diskOf(job.dest)))) throw new Error("저장할 위치를 열 수 없음");
    return [];
  }
  const marker = await readDest(job, strict);
  const kept: Kept[] = [];
  const stats = await inOrder(marker.snapshots, (name) => fs.stat(path.join(job.dest, name)));
  for (const [i, name] of marker.snapshots.entries()) {
    const at = path.join(job.dest, name), stat = stats[i], entry = madeBy(log, place, name);
    const told = one ? entry?.size : undefined; // with several places the log knows only the size at one of them
    if (stat.isDirectory()) kept.push({ folder: true, name, bytes: told ?? big(`${at}|${stat.birthtimeMs}`, () => folderSize(at)), ...(entry && { key: `${at}|${stat.birthtimeMs}`, look: () => untouched(at, endOf(entry, place), told) }) });
    else kept.push({ name, bytes: stat.size, ...(entry && { whole: same(stat, endOf(entry, place), told) }) });
    if (strict) kept[kept.length - 1].stamp = digest([stat.dev, stat.ino, stat.ctimeMs, stat.size]);
  }
  if (!marker.synced) return kept;
  const mirror = path.join(job.dest, MIRROR), gone = path.join(job.dest, GONE), last = log.find((e) => e.ok)?.at;
  if (await isFolder(mirror)) kept.push({ folder: true, name: MIRROR, sync: true, bytes: (one ? size : undefined) ?? big(`${mirror}|${last}`, () => folderSize(mirror)) });
  if (await isFolder(gone)) kept.push({ folder: true, name: GONE, sync: true, bytes: big(`${gone}|${last}`, () => folderSize(gone)) });
  return kept;
}

export async function inCloud(job: Job, place: string, one: boolean, log: LogEntry[], size?: number, strict = false): Promise<Kept[]> {
  const { drive } = job;
  if (job.depot?.previous?.length) {
    const all: Kept[] = [];
    for (const at of foldersOf(job)) for (const file of await inCloud(at, place, one, log, size, strict)) all.push({ ...file, dir: at.drive!.folder });
    return all;
  }
  const complete = (done: boolean) => {
    if (strict && !done) throw new Error("백업 파일 확인 불가");
    return done;
  };
  if (drive!.s3) return (await inBucket(job)).filter((b) => complete(b.done)).map((b) => ({ ...(strict && { stamp: digest([b.set, b.files]) }), name: b.name, bytes: sent(b), ...(b.parts && { parts: b.parts }), ...(b.sync ? { sync: true } : { key: `${job.id} ${b.set}`, look: () => sentOnly(job, b) }) }));
  const kept: Kept[] = [];
  for (const b of await inDrive(job, driveFolderId(drive!.folder))) {
    if (!complete(b.done)) continue;
    const [{ id, name: first }] = b.files, name = b.files.length > 1 ? first.replace(/\.\d{3}$/, "") : first;
    const told = one ? (b.sync ? size : madeBy(log, place, name)?.size) : undefined;
    const bytes = b.folder ? told ?? [...(await tree(job, b.set, id)).found.values()].reduce((n, i) => n + Number(i.size ?? 0), 0) : b.files.reduce((n, f) => n + Number(f.size ?? 0), 0);
    kept.push({ name, bytes, ...(!b.folder && b.files.length > 1 && { parts: b.files.length }), ...(strict && { stamp: digest([b.set, b.files]) }), ...(b.sync ? { sync: true } : b.folder && b.whole ? { key: `${job.id} ${b.set}`, look: () => onlyOurs(job, b.set, id) } : { whole: b.whole }) });
  }
  return kept;
}

const sent = (b: Backup) => Object.values(b.files).reduce((n, [bytes]) => n + bytes, 0);

// Copies that were made by hand, in a folder that is called after the backup. There is no list of them there: only what has the name of a backup from the log is looked at, and only what was there when the copying ended is ours.
export const STORE = STORE_PLACE;
export async function inStore(job: Job, dest: string, names: string[], log: LogEntry[], ends: number[], unavailable?: () => void, single = false, only = false): Promise<{ dir: string; kept: Kept[] }[]> {
  if (!dest || !(await isFolder(diskOf(dest)))) throw new Error("저장할 위치를 열 수 없음");
  const one = placesOf(job).length === 1, known = new Map(log.toReversed().flatMap((e) => (e.ok ? [fileIn(e), ...Object.values(e.names ?? {})].flatMap((name) => (name ? [[name, e] as const] : [])) : [])));
  const declared = new Set(job.stores?.filter((s) => s.dest === dest).flatMap((s) => storeSubs(job, s)));
  return Promise.all([...new Set(names.map((name) => name.includes("/") && declared.has(name) ? name : name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/[. ]+$/, "") || job.id))].map(async (folder) => {
    if (folder.includes("/")) await storePath(dest, folder);
    const dir = path.join(dest, folder), kept: Kept[] = [];
    if (isOwn(job, dir)) return { dir, kept }; // what lies there are the backups themselves
    const ours = (await fs.readdir(dir).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") unavailable?.(); return []; })).filter((name) => known.has(name));
    const stats = await inOrder(ours, (name) => fs.lstat(path.join(dir, name)));
    for (const [i, name] of ours.entries()) {
      const entry = known.get(name)!, at = path.join(dir, name), stat = stats[i], stamp = [stat.dev, stat.ino, stat.ctimeMs, stat.size].join(" "), told = one ? entry.size : undefined, key = `${at}|${stat.birthtimeMs}`;
      const size = told ?? sizeIn(copiedFrom(log, name), one), other = stat.isFile() && size !== undefined && stat.size !== size;
      const end = ends.findLast((t) => t >= (single ? Math.floor(stat.birthtimeMs) : stat.birthtimeMs - LATER)); // the newest comes first
      if (stat.isDirectory()) kept.push({ folder: true, name, stamp, bytes: told ?? (only ? () => null : measure)(key, () => folderSize(at)), ...(end && { key, look: () => untouched(at, end, told, single) }) });
      else if (stat.isFile()) kept.push({ name, stamp, bytes: stat.size, ...(end && { whole: (single ? Math.floor(stat.ctimeMs) <= end : stat.ctimeMs <= end + LATER) && !other }), ...(other && { other }) });
    }
    return { dir, kept };
  }));
}
// What the activity tells of a backup: what it was called, and when copying ended.
export const pastOf = (job: Job, acts: Act[]) => { const its = acts.filter((a) => a.job === job.id); return { names: [job.name, ...its.map((a) => a.name)], ends: its.filter((a) => isCopied(a.text) || /^(?:복사|영구) 저장소$/.test((a as Act & More).facts?.[0]?.[0] ?? "")).map((a) => Date.parse(a.at)) }; };

export const ready = ({ drive }: Pick<Job, "drive">) => !drive || (drive.s3 ? !!drive.s3.secretKey && !drive.s3.expired : connection(drive) === "ok");

// Answers with what was last seen, and looks again in the background. The first time it is waited for a little.
// A disk that answers at once is looked at anew almost each time. eager: somebody has the files open, so a cloud is asked sooner, too.
const staleAfter = (cloud: boolean, took = Infinity, eager = false) => (cloud ? (eager ? FIXED.cloudOpen : FIXED.cloud) : Math.min(FIXED.disk, Math.max(FIXED.diskLeast, 50 * took)));
export const stillLooks = (job: string, place: string) => !!seen.get(`${job} ${place}`)?.busy;
export async function keptAt(job: Job, place: string, one: boolean, log: LogEntry[], size?: number, eager = false): Promise<Seen | undefined> {
  const id = `${job.id} ${place}`, key = `${job.dest}|${job.drive?.folder}|${log[0]?.at}|${log.filter((e) => e.gone).length}`;
  if (!ready(job)) return { kept: [], problem: `${cloudName(job.drive)} 연결 안 됨` };
  const now = seen.get(id) ?? { key: "", at: 0, busy: false };
  seen.set(id, now);
  if (!now.busy && (now.key !== key || Date.now() - now.at > staleAfter(!!job.drive, now.took, eager) || now.value?.kept.some((k) => k.bytes === null))) {
    now.busy = true;
    now.key = key;
    const before = now.value?.problem, began = Date.now();
    now.work = (job.drive ? inCloud : onDisk)(job, place, one, log, size).then((kept) => { now.value = { kept }; }, (e) => { now.value = { kept: now.value?.kept ?? [], problem: (e as Error).message }; }).finally(() => { now.busy = false; now.at = Date.now(); now.took = now.at - began; if (before !== now.value?.problem) shared.changed?.(); });
    await Promise.race([now.work, new Promise((done) => setTimeout(done, now.value ? 300 : 1500))]);
  } else if (!now.value && now.busy) await Promise.race([now.work, new Promise((done) => setTimeout(done, 1500))]); // somebody else looks for the first time: nothing known yet is not the same as no files
  return now.value;
}

// Whether a backup is as it was left. Looked at one after the other in the background, and again after some hours; only while somebody has the files open, for it reads the name of every file in it.
const states = new Map<string, { at: number; value: State }>();
let looks: Promise<unknown> = Promise.resolve();
export function stateOf({ whole, look, key }: Kept, wanted: boolean): State {
  if (whole !== undefined) return whole ? "ok" : "other";
  if (!look || !key) return "unknown";
  const now = states.get(key);
  if (now && Date.now() - now.at < FIXED.original) return now.value;
  if (!wanted) return now?.value ?? "looks";
  states.set(key, { at: Date.now(), value: now?.value ?? "looks" });
  const end = (value: State) => { states.set(key, { at: Date.now(), value }); };
  looks = looks.then(look).then(() => end("ok"), (e) => { if (e instanceof Other) end("other"); else { end("unknown"); console.error("backup not looked at", (e as Error).message); } });
  return now?.value ?? "looks";
}

// ---- Deleting ----

const same = (stat: { size: number; ctimeMs: number }, end: number, told?: number) => (told !== undefined ? stat.size === told : stat.ctimeMs <= end + LATER);
export class Other extends Error { constructor() { super("백업할 때와 내용이 다름. 삭제 안 함"); } }

// Everything in the folder of a backup is as the backup left it: nothing was put in, changed or moved there since.
export async function untouched(at: string, end: number, told?: number, single = false) {
  const top = await fs.lstat(at);
  if (single && !(Math.floor(top.ctimeMs) <= end)) throw new Other();
  if (!top.isDirectory()) { if (!top.isFile() || !same(top, end, told)) throw new Other(); return top.size; }
  let size = 0;
  const latest = end + LATER, folders = [at];
  while (folders.length) {
    const dir = folders.pop()!, names = await fs.readdir(dir);
    for (let i = 0; i < names.length; i += 32) for (const { p, s } of await Promise.all(names.slice(i, i + 32).map(async (name) => ({ p: path.join(dir, name), s: await fs.lstat(path.join(dir, name)) })))) {
      if (single ? Math.floor(s.ctimeMs) > end : s.ctimeMs > latest) throw new Other();
      if (s.isDirectory()) folders.push(p); else if (s.isFile()) size += s.size;
    }
  }
  if (told !== undefined && size !== told) throw new Other();
  return size;
}

// A folder in Google Drive goes with all that is in it, so there must be nothing but what was sent.
export async function onlyOurs(job: Job, set: string, root: string) {
  const { found, extra } = await tree(job, set, root);
  const items = [...found].map(([name, i]) => ({ id: i.id, folder: name.endsWith("/"), size: Number(i.size ?? 0) }));
  const known = new Set([...items, ...extra].map((i) => i.id)), folders = [root, ...items.filter((i) => i.folder).map((i) => i.id)];
  for (let i = 0; i < folders.length; i += 40) for (let pageToken = ""; ;) {
    const query = new URLSearchParams({ q: `(${folders.slice(i, i + 40).map((id) => `'${id}' in parents`).join(" or ")}) and trashed = false`, pageSize: "1000", fields: "nextPageToken,files(id)", supportsAllDrives: "true", includeItemsFromAllDrives: "true", ...(pageToken && { pageToken }) });
    const page = await patiently(async () => json<{ files: { id: string }[]; nextPageToken?: string }>(await ask(job, `${FILES}?${query}`)));
    if (page.files.some((f) => !known.has(f.id))) throw new Other();
    if (!(pageToken = page.nextPageToken ?? "")) break;
  }
  return items.reduce((n, i) => n + i.size, 0);
}

export async function sentOnly(job: Job, b: Backup) {
  const root = placeIn(job, b);
  let size = 0;
  for (const f of await filesInBucket(job.drive!.s3!, root)) {
    const at = f.key.slice(root.length), its = b.files[at];
    if (!b.folder && !its && !/^(\.\d{3})?$/.test(at)) continue; // another one whose name only begins the same
    if (at.endsWith("/") && !f.size) continue;
    if (!its || its[0] !== f.size || unlike(its[2], f.etag)) throw new Other();
    size += f.size;
  }
  if (size !== sent(b)) throw new Other(); // one is missing
  return size;
}

// Not from what was seen before: which one is the newest can have changed.
export const afresh = (job: Job, log: LogEntry[], cleaning = false) => Promise.all(placesOf(job).map(async (place, _, all) => ({ kept: cleaning && place.placeOff ? [] : await (place.drive ? inCloud : onDisk)(only(job, place), place.id, all.length === 1, log) })));

// A file in a copy store, when it is one of ours and as it was copied.
export async function copyThere(job: Job, store: StoreView, at: string, name: string, single = false) {
  const past = pastOf(job, await readActs());
  const its = (await inStore(job, store.dest, [...storeSubs(job, store), ...past.names], await readHistory(job.id), past.ends, undefined, single)).find(({ dir }) => at === `${STORE}${store.id} ${path.relative(store.dest, dir).split(path.sep).join("/")}`), one = its?.kept.find((k) => k.name === name);
  if (!one) throw new Error("없는 백업 파일");
  if (one.whole === undefined && !one.look) throw new Error("백업 기록으로 확인할 수 없어 삭제 불가");
  if (one.whole === false) throw new Other();
  return { file: path.join(its!.dir, name), bytes: one.look ? Number(await one.look()) : one.bytes ?? 0 };
}
