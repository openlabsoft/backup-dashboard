import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { bucketsAzure, talkAzure } from "./azure";
import { always, commit, count, each, sleep } from "./cancel";
import { talkDropbox } from "./dropbox";
import { hash } from "./gitea";
import { talkOneDrive } from "./onedrive";
import { bucketsS3, Denied, Later, PATIENCE, talkS3, type Found, type Talk } from "./s3";
import { cloudName } from "./steps";
import type { Job, S3, StepId } from "./types";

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

async function patiently<T>(work: () => Promise<T>, patience = PATIENCE): Promise<T> {
  const until = Date.now() + patience;
  for (let wait = 1000; ; wait = Math.min(wait * 2, 60000)) {
    try {
      return await work();
    } catch (e) {
      if (!(e instanceof Later) || Date.now() + wait > until) throw e;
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

// Undefined when it is not there.
const missing = (e: unknown) => { if (e instanceof Denied && e.status === 404 && !/Bucket|Container/.test(e.code)) return undefined; throw e; };
export const remove = (s3: S3, key: string) => patiently(() => talk(s3).remove(key)).catch(missing);
export const readText = (s3: S3, key: string) => patiently(() => talk(s3).get(key)).catch(missing);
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
    if (!bytesRead) throw new Error("올릴 파일을 끝까지 읽지 못했습니다.");
    got += bytesRead;
  }
  return body;
}

// Sends a file, in parts when it is big. Every part is refused when it arrives other than it was sent; the whole is compared with the original by its sha256 as it was read.
export async function upload(s3: S3, file: string, size: number, key: string, sum: string, progress: (part: number) => void): Promise<string> {
  const to = talk(s3);
  const handle = await fs.open(file, "r");
  const read = createHash("sha256");
  const same = () => { if (read.digest("hex") !== sum) throw new Changed(); };
  try {
    if (size <= PART) {
      const body = await piece(handle, 0, size);
      read.update(body);
      same();
      return await patiently(() => to.put(key, body, sum));
    }
    const step = Math.ceil(size / PARTS / PART) * PART
    const id = await patiently(() => to.begin(key, sum, size));
    if (!id) throw new Error(`${cloudName({ s3 })}가 올릴 곳을 알려 주지 않았습니다.`);
    try {
      const parts: string[] = [];
      for (let at = 0; at < size; at += step) {
        const body = await piece(handle, at, Math.min(step, size - at));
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
    super("올리는 동안 파일의 내용이 바뀌었습니다.");
  }
}

// What a backup consists of. It is written before the first file, and with `done` after the last: without that it does not count.
export type Backup = { v: 1; set: string; name: string; at: string; done: boolean; sync: boolean; folder: boolean; files: Record<string, [size: number, sha256: string, etag: string]> };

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

// Whether every file of it is still there as it was sent.
export async function whole(job: Job, b: Backup) {
  if (!b.done) return false;
  const there = new Map((await list(job.drive!.s3!, place(job, b))).map((f) => [f.key, f]));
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
  else await remove(s3, place(job, b));
  await remove(s3, `${notes(job)}${b.set}.json`);
}

// The new backup is safe by now: a problem with the old ones does not make it fail.
export async function removeOldInBucket(job: Job, set: string, phase: Phase): Promise<{ note: string; count?: number }> {
  try {
    await phase("old");
    const others = (await backups(job)).filter((b) => b.done && !b.sync && b.set !== set).reverse();
    const kept: Backup[] = [], damaged: Backup[] = [], over: Backup[] = [];
    for (const b of others) (kept.length >= job.keep - 1 ? over : (await whole(job, b)) ? kept : damaged).push(b);
    // One with a missing file does not count, but goes only when there are enough others.
    for (const b of [...over, ...(kept.length >= job.keep - 1 ? damaged : [])]) await drop(job, b);
    return { note: "", count: 1 + kept.length };
  } catch (e) {
    console.error("old backups not removed", e);
    return { note: ` 오래된 백업은 지우지 못했습니다. ${(e as Error).message}` };
  }
}

export async function saveZipToBucket(job: Job, zip: string, name: string, phase: Phase): Promise<{ note: string; count?: number; set: string }> {
  const s3 = job.drive!.s3!;
  const { size } = await fs.stat(zip);
  const b: Backup = { v: 1, set: randomUUID(), name, at: new Date().toISOString(), done: false, sync: false, folder: false, files: {} };
  // What an earlier upload left behind when it could not finish.
  await phase("drive");
  for (const old of await backups(job)) if (!old.done && !old.sync) await drop(job, old);
  try {
    await phase("upload");
    count(0, size);
    const sum = await hash(zip);
    await note(job, b);
    const etag = await upload(s3, zip, size, place(job, b), sum, (share) => count(share * size, size));
    await phase("finish");
    b.files[""] = [size, sum, etag];
    b.done = true;
    if (!(await whole(job, b))) throw new Error("올린 파일이 원본과 다릅니다.");
    commit();
    await note(job, b);
  } catch (e) {
    await always(() => drop(job, b)).catch(() => {}); // or else the next backup does it
    throw e;
  }
  return { ...(await removeOldInBucket(job, b.set, phase)), set: b.set };
}

// To choose from in the settings.
export async function buckets(s3: S3): Promise<string[]> {
  const names = await patiently(() => (s3.kind === "azure" ? bucketsAzure : bucketsS3)(s3), 5000).catch((e) => {
    throw e instanceof Denied && e.status === 403 && !/Key|Signature|Authentication/.test(e.code) ? new Error("이 키로는 목록을 볼 수 없습니다. 이름을 직접 적으세요.") : e;
  });
  if (!names.length) throw new Error("아직 만든 것이 없습니다. 먼저 만드세요.");
  return names.sort();
}

// Looks into the bucket, and really puts a small file there and takes it away again.
export async function testBucket(s3: S3): Promise<string> {
  const to = talk(s3);
  await patiently(() => to.page(rootOf(s3), "", 1), 5000);
  const key = `${rootOf(s3)}.backup-dashboard-test-${randomUUID().slice(0, 8)}`;
  await patiently(() => to.put(key, Buffer.from("test")), 5000);
  await patiently(() => to.remove(key), 5000).catch(() => { throw new Error("올릴 수는 있지만 지울 권한이 없습니다. 오래된 백업을 정리하려면 지우는 권한도 있어야 합니다."); });
  return `정상입니다. "${s3.bucket || cloudName({ s3 })}"에 저장하고 지울 수 있습니다.`;
}
