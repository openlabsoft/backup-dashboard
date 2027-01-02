import { foldersOf } from "./folder-history";
import { lockedHere, lostHere } from "./file-marks";
import { warn } from "./log";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { bucketsAzure, talkAzure } from "./azure";
import { always, commit, count, each, sleep, slowed, wentAway } from "./cancel";
import { talkDropbox } from "./dropbox";
import { hash } from "./gitea";
import { talkOneDrive } from "./onedrive";
import { bucketsS3, Denied, Later, onward, PATIENCE, talkS3, type Found, type Talk } from "./s3";
import { cloudName } from "./steps";
import { isChanged } from "./chain";
import { trim } from "./chain-trim";
import { spared } from "./odd";
import type { Job, Room, S3, StepId } from "./types";

// Backups in a place that takes files by their name: Amazon S3 and the like, Microsoft Azure, OneDrive or Dropbox.
const PART = 20 * 1024 * 1024; // sent in one request, up to here; S3 wants 5 MB at least, Dropbox and OneDrive want something that 4 MB and 320 KB go into
const PARTS = 9000; // S3 takes 10,000 at most
export const COPY_MOST = 5 * 1024 ** 3; // bigger ones cannot be copied inside

type Phase = (step: StepId) => Promise<void>;
const TALKS: Partial<Record<S3["kind"], (s3: S3) => Talk>> = { azure: talkAzure, onedrive: talkOneDrive, dropbox: talkDropbox };
const talks = new WeakMap<S3, Talk>(); // one for each run of a backup, which has settings of its own
function talk(s3: S3): Talk {
  const now = talks.get(s3) ?? (TALKS[s3.kind] ?? talkS3)(s3);
  talks.set(s3, now);
  return now;
}

export const roomInBucket = async (s3: S3): Promise<Room | null> => (await talk(s3).room?.()) ?? null;

async function patiently<T>(work: () => Promise<T>, patience = PATIENCE): Promise<T> {
  const until = Date.now() - slowed() + patience, left = () => until + slowed() - Date.now();
  for (let wait = 1000; ; wait = Math.min(wait * 2, 60000)) {
    try {
      return await work();
    } catch (e) {
      warn("cloud", (e as Error).message, e instanceof Later && left() >= wait ? `trying again in ${wait / 1000} s` : "given up");
      if (!(e instanceof Later) || left() < wait) throw e;
      await sleep(wait);
    }
  }
}

export async function list(s3: S3, prefix: string): Promise<Found[]> {
  const all: Found[] = [];
  for (let marker = ""; ;) {
    const { found, next } = await patiently(() => talk(s3).page(prefix, marker, 1000));
    all.push(...found);
    if (!next) return all;
    marker = next;
  }
}

// What is in a folder and not below it, and a new one in it. Asked once, as somebody waits for it. Denied with 404 when there is no such folder.
export const near = (s3: S3, prefix: string, most?: number) => talk(s3).near(prefix, most);
export const newFolder = async (s3: S3, key: string) => void (await talk(s3).put(key, Buffer.alloc(0)));

// Undefined when it is not there.
const missing = (e: unknown) => { if (e instanceof Denied && e.status === 404 && !/Bucket|Container/.test(e.code)) return undefined; throw e; };
export const remove = (s3: S3, key: string) => patiently(() => talk(s3).remove(key)).catch(missing);
export const open = async (s3: S3, key: string, from = 0) => onward(await patiently(() => talk(s3).open(key, from)), from);
const readText = (s3: S3, key: string) => patiently(() => talk(s3).get(key)).catch(missing);
export const putText = (s3: S3, key: string, text: string) => patiently(() => talk(s3).put(key, Buffer.from(text)));
export const sumOf = async (s3: S3, key: string) => (await patiently(() => talk(s3).head(key)).catch(missing))?.sum;
export const markOf = (s3: S3) => talk(s3).mark;
// Whether two marks of a file differ. One that the place has not made yet says nothing.
export const unlike = (a: string, b: string) => !!a && !!b && a !== b;
export const copy = (s3: S3, from: string, to: string) => patiently(() => talk(s3).copy(from, to));

async function piece(file: fs.FileHandle, from: number, size: number) {
  const body = Buffer.allocUnsafe(size);
  for (let got = 0; got < size; ) {
    const { bytesRead } = await file.read(body, got, size - got, from + got);
    if (!bytesRead) throw new Error("올릴 파일을 끝까지 읽지 못함");
    got += bytesRead;
  }
  return body;
}

// Sends a file, in parts when it is big. Every part is refused when it arrives other than it was sent; the whole is compared with the original by its sha256 as it was read.
export async function upload(s3: S3, file: string, size: number, key: string, sum: string, progress: (part: number) => void, from = 0): Promise<string> {
  const to = talk(s3);
  const handle = await fs.open(file, "r");
  const read = createHash("sha256");
  const same = () => { if (read.digest("hex") !== sum) throw new Changed(); };
  try {
    if (size <= PART) {
      const body = await piece(handle, from, size);
      read.update(body);
      same();
      return await patiently(() => to.put(key, body, sum));
    }
    const step = Math.ceil(size / PARTS / PART) * PART
    const id = await patiently(() => to.begin(key, sum, size));
    if (!id) throw new Error(`${cloudName({ s3 })}가 올릴 곳을 알려 주지 않음`);
    try {
      const parts: string[] = [];
      for (let at = 0; at < size; at += step) {
        const body = await piece(handle, from + at, Math.min(step, size - at));
        read.update(body);
        parts.push(await patiently(() => to.part(key, id, parts.length + 1, body)));
        progress((at + body.length) / size);
      }
      same();
      return await patiently(() => to.finish(key, id, parts, sum));
    } catch (e) {
      // Or else the parts stay there unseen and cost money.
      await always(() => to.forget(key, id)).catch(() => {});
      throw e;
    }
  } finally {
    await handle.close();
  }
}
export class Changed extends Error {
  constructor() {
    super("올리는 동안 파일의 내용이 바뀜");
  }
}

// What a backup consists of. It is written before the first file, and with `done` after the last: without that it does not count.
export type Backup = { v: 1; set: string; name: string; at: string; done: boolean; sync: boolean; folder: boolean; parts?: number; files: Record<string, [size: number, sha256: string, etag: string]> }; // parts: how many files it was cut into

export const rootOf = (s3: S3) => (s3.prefix ? `${s3.prefix}/` : "");
const notes = (job: Job) => `${rootOf(job.drive!.s3!)}.backup-dashboard/${job.id}/`;
export const note = (job: Job, b: Backup) => putText(job.drive!.s3!, `${notes(job)}${b.set}.json`, JSON.stringify(b));
// Where its files are. For one file the name is the whole of it.
export const place = (job: Job, b: Pick<Backup, "name" | "folder">) => `${rootOf(job.drive!.s3!)}${b.name}${b.folder ? "/" : ""}`;

export async function backups(job: Job): Promise<Backup[]> {
  const s3 = job.drive!.s3!;
  const all: Backup[] = [];
  for (const { key } of await list(s3, notes(job))) {
    const text = await readText(s3, key);
    const b = text && (JSON.parse(text) as Backup);
    if (b && b.v === 1 && b.set && b.name) all.push(b);
  }
  return all.sort((a, b) => (a.at < b.at ? -1 : 1));
}

// The ends of the names of what is not a folder: one file, or its parts.
const ends = ({ parts = 1 }: Backup) => (parts > 1 ? Array.from({ length: parts }, (_, n) => `.${String(n + 1).padStart(3, "0")}`) : [""]);
const thereOf = async (job: Job, b: Backup) => (b.folder ? await list(job.drive!.s3!, place(job, b)) : (await Promise.all(ends(b).map((end) => list(job.drive!.s3!, place(job, b) + end)))).flat());

// Whether every file of it is still there as it was sent.
export async function whole(job: Job, b: Backup) {
  if (!b.done) return false;
  const there = new Map((await thereOf(job, b)).map((f) => [f.key, f]));
  return Object.entries(b.files).every(([at, [size, , etag]]) => { const f = there.get(place(job, b) + at); return f?.size === size && !unlike(etag, f.etag); });
}
export async function intactBucket(job: Job, set: string) {
  const b = (await backups(job)).find((one) => one.set === set);
  return !!b && whole(job, b);
}

// Only what this program sent for this backup. Its note goes last, so that nothing is forgotten when it breaks off.
export async function drop(job: Job, b: Backup) {
  const s3 = job.drive!.s3!;
  const { tree } = talk(s3);
  if (b.folder && tree) await patiently(() => tree(place(job, b))).catch(missing);
  else if (b.folder) await each(await list(s3, place(job, b)), ({ key }) => remove(s3, key).then(() => {}));
  else for (const end of ends(b)) await remove(s3, place(job, b) + end);
  await remove(s3, `${notes(job)}${b.set}.json`);
}

// What was left of an upload when this program was closed.
export async function dropUnfinished(job: Job) {
  for (const b of await backups(job)) if (!b.done && !b.sync) await drop(job, b);
}

// The new backup is safe by now: a problem with the old ones does not make it fail.
export async function removeOldInBucket(job: Job, set: string, phase: Phase): Promise<{ note: string; count?: number }> {
  try {
    await phase("old");
    const others = [];
    for (const at of foldersOf(job)) for (const b of await backups(at)) {
      if (b.done && !b.sync && b.set !== set) others.push({ at, b });
    }
    if (job.depot?.previous?.length) others.sort((x, y) => y.b.at.localeCompare(x.b.at));
    else others.reverse();
    const own = (await backups(job)).find((b) => b.set === set)!;
    if (isChanged(own.name) || others.some(({ b }) => isChanged(b.name))) {
      const items = [{ name: own.name, good: true, at: job, b: own }];
      for (const { at, b } of others) items.push({ name: b.name, good: await whole(at, b), at, b });
      const left = await trim(job, items, async ({ at, b }) => { await drop(at, b); wentAway(b.name, Object.values(b.files).reduce((n, [size]) => n + size, 0)); });
      return { note: "", count: left.filter((i) => i.good).length };
    }
    // Locked ones stay and are not counted for that.
    const locked = await lockedHere(job), free = others.filter(({ b }) => !locked.has(b.name));
    const kept: typeof others = [], damaged: typeof others = [], over: typeof others = [];
    for (const item of free) (kept.length >= job.keep - 1 ? over : (await whole(item.at, item.b)) ? kept : damaged).push(item);
    // One with a missing file does not count, but goes only when there are enough others.
    for (const { at, b } of [...over, ...(kept.length >= job.keep - 1 ? damaged : [])]) {
      if ((await lockedHere(job)).has(b.name)) continue;
      await drop(at, b);
      await lostHere(job, b.name);
      wentAway(b.name, Object.values(b.files).reduce((n, [size]) => n + size, 0));
    }
    return { note: "", count: 1 + kept.length + others.length - free.length };
  } catch (e) {
    console.error("old backups not removed", e);
    return { note: `오래된 백업은 지우지 못함. ${(e as Error).message}` };
  }
}

export async function saveZipToBucket(job: Job, zip: string, name: string, phase: Phase): Promise<{ note: string; count?: number; parts: number; set: string }> {
  const { s3, split, splitGb } = job.drive!;
  const { size } = await fs.stat(zip);
  const each = (split && splitGb && Math.floor(splitGb * 1024 ** 3)) || size;
  const parts = Math.max(1, Math.ceil(size / each));
  const b: Backup = { v: 1, set: randomUUID(), name, at: new Date().toISOString(), done: false, sync: false, folder: false, ...(parts > 1 && { parts }), files: {} };
  // What an earlier upload left behind when it could not finish.
  await phase("drive");
  for (const old of await backups(job)) if (!old.done && !old.sync) await drop(job, old);
  try {
    await phase("upload");
    await note(job, b);
    for (const [n, end] of ends(b).entries()) {
      const from = n * each, long = Math.min(each, size - from);
      const progress = (bytes: number) => count(bytes, size, "bytes", parts > 1 ? { more: `파일 ${n + 1}/${parts}` } : {});
      progress(from);
      const sum = await hash(zip, { start: from, end: from + long - 1 });
      b.files[end] = [long, sum, await upload(s3!, zip, long, place(job, b) + end, sum, (share) => progress(from + share * long), from)];
    }
    await phase("finish");
    b.done = true;
    if (!(await whole(job, b))) throw new Error("올린 파일이 원본과 다름");
    commit();
    await note(job, b);
  } catch (e) {
    await always(() => drop(job, b)).catch(() => {}); // or else the next backup does it
    throw e;
  }
  return { ...(await removeOldInBucket(await spared(job, size), b.set, phase)), parts, set: b.set };
}

// To choose from in the settings.
export async function buckets(s3: S3): Promise<string[]> {
  const names = await patiently(() => (s3.kind === "azure" ? bucketsAzure : bucketsS3)(s3), 5000).catch((e) => {
    throw e instanceof Denied && e.status === 403 && !/Key|Signature|Authentication/.test(e.code) ? new Error("이 키로는 목록을 볼 수 없음. 이름 직접 입력 필요") : e;
  });
  if (!names.length) throw new Error("만든 것이 없음");
  return names.sort();
}

// Looks into the bucket, and really puts a small file there and takes it away again.
export async function testBucket(s3: S3, preview = false): Promise<string> {
  const to = talk(s3);
  await patiently(() => to.page(rootOf(s3), "", 1), 5000);
  if (preview) return "정상";
  const key = `${rootOf(s3)}.backup-dashboard-test-${randomUUID().slice(0, 8)}`;
  await patiently(() => to.put(key, Buffer.from("test")), 5000);
  await patiently(() => to.remove(key), 5000).catch(() => { throw new Error("올릴 수는 있지만 지울 권한이 없음. 오래된 백업 정리에 지우는 권한 필요"); });
  return "정상";
}
