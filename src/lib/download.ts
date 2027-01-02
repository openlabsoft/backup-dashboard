import { foldersOf } from "./folder-history";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, type Transform } from "node:stream";
import { finished, pipeline } from "node:stream/promises";
import { check, signal } from "./cancel";
import yazl from "yazl";
import { backups as inBucket, open as openInBucket, place as placeIn } from "./bucket";
import { handed } from "./chain-read";
import { backups as inDrive, openFile, tree } from "./drive";
import { readDest } from "./marker";
import { only, placesOf } from "./places";
import { cloudName } from "./steps";
import type { Job, LogEntry } from "./types";
import { driveFolderId } from "./validate";
import { walk, zipInputs } from "./zip";

// A kept backup, handed to the browser as one file, from wherever it was saved: the zip as it is, one in parts put together again, and a folder as a zip that is made on the way.
export type Bit = { size: number; sha256?: string; open: (from?: number) => Promise<Readable>; at?: string; made?: number }; // from: the byte to begin with; made: when the file was changed last, where that is known; at: the file itself, when it is on a disk
export type Located = { at?: string; id?: string; name: string; folder: boolean; files: { name: string; bit?: Bit }[] }; // at: the folder itself, when it is on a disk; id: the thing itself, when it is in a cloud; no folder: one file, maybe in several parts
type Ready = { name: string; size?: number; open: () => Readable };
const SOON = 10 * 60 * 1000; // between asking for it and fetching it
const IDLE = 5 * 60 * 1000; // between two pieces for another PC
const PIECE = 4 * 1024 * 1024;

// Returning from an async iterator can precede the close of its file.
export async function* joined(bits: Bit[]) {
  for (const bit of bits) {
    check();
    const from = await bit.open();
    const closed = finished(from, { cleanup: true }).catch(() => {});
    try {
      check();
      yield* from;
    } finally {
      from.destroy();
      await closed;
    }
  }
}

export async function saveBits(bits: Bit[], seen: Transform, to: string) {
  const from = Readable.from(joined(bits), { objectMode: false });
  const out = createWriteStream(to);
  const closed = Promise.allSettled([finished(from, { cleanup: true }), finished(out, { cleanup: true })]);
  try {
    await pipeline(from, seen, out, { signal: signal() });
  } finally {
    await closed;
  }
}

const downloads = new Map<Readable, Promise<void>>();
function track(from: Readable, close?: () => Promise<void>) {
  const done = finished(from, { cleanup: true }).catch(() => {}).then(close).finally(() => downloads.delete(from));
  downloads.set(from, done);
  return from;
}

export async function closeDownloads() {
  for (const from of downloads.keys()) from.destroy();
  await Promise.all(downloads.values());
}

// Not packed any smaller: mostly it is packed already, and so it goes as fast as it can be read. An empty folder has a name that ends with "/".
function zipped(files: Located["files"], measure?: (size?: number) => void): Readable {
  const zip = new yazl.ZipFile();
  const { out, feed, close } = zipInputs(zip);
  track(out, close);
  try {
    for (const { name, bit } of files) {
      if (!bit) zip.addEmptyDirectory(name);
      else zip.addReadStreamLazy(name, { size: bit.size, compress: false, ...(bit.made && { mtime: new Date(bit.made) }) }, (go) => { if (!measure) feed(() => bit.open(), go); });
    }
    zip.end(undefined, measure);
    return out;
  } catch (error) {
    out.destroy();
    throw error;
  }
}

const asFile = (name: string, bits: Bit[]): Ready => ({ name, size: bits.reduce((n, b) => n + b.size, 0), open: () => track(Readable.from(joined(bits), { objectMode: false })) });
const asZip = (name: string, files: { name: string; bit?: Bit }[]): Ready => ({ name: `${name}.zip`, open: () => zipped(files) });

// Only what this program made for this very backup is ever found here. Undefined when it is not there.
// One that lies in a folder of this PC.
export async function onDisk(at: string, name: string): Promise<Located> {
  const own = async (file: string): Promise<Bit> => ({ size: (await fs.stat(file)).size, open: async (from = 0) => createReadStream(file, { start: from }), at: file });
  if (!(await fs.stat(at)).isDirectory()) return { name, folder: false, files: [{ name, bit: await own(at) }] };
  const files: { name: string; bit?: Bit }[] = [];
  for await (const e of walk(at, [])) files.push({ name: e.name, bit: e.folder ? undefined : await own(path.join(at, e.name)) });
  return { at, name, folder: true, files };
}
// Which file or folder it really is, however it was reached: a link or a shared folder leads to the same one. Two that say the same are never a backup and its copy.
export async function itself(found: Located): Promise<string> {
  if (found.id) return found.id;
  const { ino, birthtimeNs } = await fs.stat(found.at ?? found.files[0].bit!.at!, { bigint: true });
  if (!ino) throw new Error("원본과 다른 파일인지 확인할 수 없음");
  return `disk ${ino} ${birthtimeNs}`;
}
export async function locate(job: Job, name: string, set?: string): Promise<Located | undefined> {
  if (job.depot?.previous?.length) {
    for (const at of foldersOf(job)) {
      const file = await locate(at, name, set);
      if (file) return file;
    }
    return;
  }
  const { drive } = job;
  if (!drive) {
    if (!(await readDest(job)).snapshots.includes(name)) return;
    return onDisk(path.join(job.dest, name), name);
  }
  if (drive.s3) {
    const { s3 } = drive;
    const b = (await inBucket(job)).find((one) => one.done && !one.sync && (!set || one.set === set) && one.name === name);
    if (!b) return;
    const bits = Object.entries(b.files).sort(([a], [c]) => (a < c ? -1 : 1)).map(([end, [size, sha256]]) => ({ name: end, bit: end.endsWith("/") ? undefined : { size, sha256, open: (from?: number) => openInBucket(s3, placeIn(job, b) + end, from) } }));
    return { id: ["cloud", s3.kind, s3.bucket, placeIn(job, b)].join(" "), name, folder: b.folder, files: bits };
  }
  const part = (file: string) => file === name || (file.startsWith(`${name}.`) && /^\d{3}$/.test(file.slice(name.length + 1)));
  const b = (await inDrive(job, driveFolderId(drive.folder))).find((one) => one.done && !one.sync && (!set || one.set === set) && one.files.every((f) => part(f.name)));
  if (!b) return;
  const bit = (f: { id: string; size?: string | number; sha256Checksum?: string }): Bit => ({ sha256: f.sha256Checksum, size: Number(f.size ?? 0), open: (from) => openFile(job, f.id, from) });
  const id = `cloud google ${b.files.map((f) => f.id).sort()[0]}`;
  if (!b.folder) return { id, name, folder: false, files: b.files.toSorted((x, y) => (x.name < y.name ? -1 : 1)).map((f) => ({ name: f.name, bit: bit(f) })) };
  return { id, name, folder: true, files: [...(await tree(job, b.set, b.files[0].id)).found].map(([at, item]) => ({ name: at, bit: at.endsWith("/") ? undefined : bit(item) })) };
}
export async function copyOnDisk(dest: string, file: string, name: string): Promise<Located> {
  const root = await fs.realpath(dest);
  const checked = async (at: string) => {
    const real = await fs.realpath(at), relative = path.relative(root, real);
    if (!relative || path.isAbsolute(relative) || relative.split(path.sep)[0] === "..") throw new Error("영구 저장소 밖의 폴더");
    return fs.stat(real, { bigint: true });
  };
  await checked(file);
  const found = await onDisk(file, name);
  for (const { bit } of found.files) {
    if (!bit) continue;
    const at = bit.at!, expected = await checked(at);
    bit.open = async (from = 0) => {
      const handle = await fs.open(at, "r");
      try {
        const actual = await handle.stat({ bigint: true });
        await checked(at);
        if (actual.dev !== expected.dev || actual.ino !== expected.ino || actual.ctimeNs !== expected.ctimeNs) throw new Error("없는 백업 파일");
        return handle.createReadStream({ start: from });
      } catch (e) { await handle.close(); throw e; }
    };
  }
  return found;
}

const ready = new Map<string, Ready & { at: number; taken?: { from: Readable; pieces: AsyncIterator<Buffer>; at: number } }>();
// Only while there are some.
let tidying: NodeJS.Timeout | undefined;
function tidyLater() {
  tidying ??= setTimeout(() => {
    tidying = undefined;
    for (const [key, one] of ready) if (one.taken ? Date.now() - one.taken.at > IDLE : Date.now() - one.at > SOON) { one.taken?.from.destroy(); ready.delete(key); }
    if (ready.size) tidyLater();
  }, 60 * 1000).unref();
}

// The phone needs the exact length before fetching. Stored ZIP entries have
// known lengths, so yazl can count their headers without opening any input.
export function grantPhone(found: Located) {
  let size: number | undefined;
  if (found.folder) zipped(found.files, n => { size = n; }).destroy();
  else size = found.files.reduce((n, f) => n + (f.bit?.size ?? 0), 0);
  if (size === undefined || !Number.isSafeInteger(size) || size < 0) throw Error();
  const sum = !found.folder && found.files.length === 1 && found.files[0].bit?.sha256;
  return { ...grant(found), size, ...(sum && /^[a-f0-9]{64}$/i.test(sum) && { sha256: sum.toLowerCase() }) };
}

export function grant(found: Located) {
  const file = found.folder ? asZip(found.name, found.files) : asFile(found.name, found.files.flatMap(({ bit }) => bit ?? []));
  const pass = randomUUID();
  ready.set(pass, { ...file, at: Date.now() });
  tidyLater();
  return { pass, name: file.name, size: file.size };
}

// Looks for it at one place after the other, and gives a pass to fetch it with, once.
export async function prepare(job: Job, entry: LogEntry, name: string, selected?: string): Promise<{ pass: string; name: string; size?: number }> {
  const failed: string[] = [];
  for (const place of placesOf(job)) {
    if (selected !== undefined && place.id !== selected) continue;
    const called = entry.names ? entry.names[place.id] : job.placeId ? undefined : name;
    if (!called) continue;
    try {
      const found = await locate(only(job, place), called);
      if (found) return grant(await handed(only(job, place), found));
    } catch (e) {
      failed.push(`${place.drive ? cloudName(place.drive) : place.dest}: ${(e as Error).message}`);
    }
  }
  throw new Error(failed.join(". ") || "백업 파일이 저장 위치에 없음");
}

export function fetchIt(pass: string): { name: string; size?: number; from: Readable } {
  const one = ready.get(pass);
  if (!one || one.taken) throw new Error("내려받기 시간이 지남. 다시 내려받기 필요");
  ready.delete(pass);
  return { name: one.name, size: one.size, from: one.open() };
}

// The same for another PC, which asks for one piece after the other.
async function* pieces(from: Readable) {
  let some: Buffer[] = [], long = 0;
  for await (const chunk of from as AsyncIterable<Buffer>) {
    some.push(chunk);
    if ((long += chunk.length) < PIECE) continue;
    yield Buffer.concat(some);
    some = [];
    long = 0;
  }
  if (long) yield Buffer.concat(some);
}
export async function nextPiece(pass: string): Promise<{ data?: string }> {
  const one = ready.get(pass);
  if (!one) throw new Error("내려받기 시간이 지남. 다시 내려받기 필요");
  if (!one.taken) {
    const from = one.open();
    one.taken = { from, pieces: pieces(from), at: Date.now() };
  }
  one.taken.at = Date.now();
  try {
    const { value, done } = await one.taken.pieces.next();
    if (done) ready.delete(pass);
    return done ? {} : { data: (value as Buffer).toString("base64") };
  } catch (e) {
    ready.delete(pass);
    throw e;
  }
}
export function stopPieces(pass: string) {
  ready.get(pass)?.taken?.from.destroy();
  ready.delete(pass);
}
