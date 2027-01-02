import { foldersOf } from "./folder-history";
import { lockedHere, lostHere } from "./file-marks";
import { warn } from "./log";
import { FIXED } from "./fixed";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { always, Cancelled, check, commit, count, signal, sleep, slowed, wentAway } from "./cancel";
import { NoSpace } from "./exec";
import { accessToken, connection, DRIVE, forget, logGoogleFailure, Refused, testDriveFolder } from "./google";
import { hash } from "./gitea";
import { isChanged } from "./chain";
import { trim } from "./chain-trim";
import { spared } from "./odd";
import type { Job, StepId } from "./types";
import { LONG, onward } from "./s3";
import { send as sendTo } from "./upload-speed";
import { driveFolderId } from "./validate";

export const FILES = `${DRIVE}/files`;
const UPLOAD = (process.env.BACKUP_GOOGLE_ENDPOINT ?? "https://www.googleapis.com") + "/upload/drive/v3/files?supportsAllDrives=true&fields=id,sha256Checksum&uploadType=";
const SMALL = 4 * 1024 * 1024; // sent in one request, up to here
const CHUNK = 16 * 1024 * 1024; // Google wants a multiple of 256 KB
const PATIENCE = Number(process.env.BACKUP_PATIENCE_MS) || FIXED.stuck; // without any progress
export const TAG = "backupDashboard"; // marks the files of a backup with its id; only this Google project can see it
export const TREE = "backupDashboardTree"; // marks what is inside a backup that is a folder, with the id of that backup
export const FOLDER = "application/vnd.google-apps.folder";

type Phase = (step: StepId) => Promise<void>;
type Stored = { id: string; name: string; createdTime: string; size?: string; sha256Checksum?: string; appProperties?: Record<string, string> };

export class Later extends Error {} // worth trying again
class Denied extends Error {
  constructor(public status: number) {
    super(`구글 드라이브가 거절함. (${status})`);
  }
}

// Answers with success or 308 (more to come); anything else is thrown.
export async function ask(job: Job, url: string, init: RequestInit = {}, timeout = 60000): Promise<Response> {
  check();
  const token = await accessToken(job).catch((e) => {
    throw e instanceof Refused ? new Error("구글 드라이브 API 연결 끊김. 설정에서 다시 연결 필요") : new Later((e as Error).message);
  });
  const stop = signal();
  const headers = { ...(init.headers as Record<string, string>), authorization: `Bearer ${token}` };
  const r = await sendTo(url, { ...init, headers, redirect: "manual", cache: "no-store" }, timeout, stop).catch((e) => {
    if (stop?.aborted) throw new Cancelled();
    logGoogleFailure(e);
    throw new Later("구글에 연결할 수 없음. 인터넷 문제");
  });
  if (r.ok || r.status === 308) return r;
  const why = await r.text().catch(() => "");
  if (/storageQuotaExceeded/.test(why)) throw new NoSpace("구글 드라이브의 용량이 모자람");
  if (r.status === 401) forget(job);
  if (r.status === 401 || r.status === 408 || r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(why)) throw new Later(`구글이 응답하지 못함. (${r.status})`);
  throw new Denied(r.status);
}

export async function json<T>(r: Response): Promise<T> {
  return (await r.json().catch(() => {
    throw new Later("구글의 응답이 중간에 끊김");
  })) as T;
}

export async function patiently<T>(work: () => Promise<T>, patience = PATIENCE): Promise<T> {
  const until = Date.now() - slowed() + patience, left = () => until + slowed() - Date.now();
  for (let wait = 1000; ; wait = Math.min(wait * 2, 60000)) {
    try {
      return await work();
    } catch (e) {
      warn("google drive", (e as Error).message, e instanceof Later && left() >= 0 ? `trying again in ${wait / 1000} s` : "given up");
      if (!(e instanceof Later) || left() < 0) throw e;
      await sleep(wait);
    }
  }
}

// Sends `size` bytes of the file, beginning at `from`, piece by piece. After a break, Google is asked how much it has and the rest follows from there.
async function send(job: Job, file: string, from: number, size: number, session: string, progress: (part: number) => Promise<void>): Promise<string> {
  const handle = await fs.open(file, "r");
  try {
    let at = 0;
    let best = 0;
    let moved = Date.now() - slowed();
    let wait = 1000;
    let unsure = false;
    for (;;) {
      let problem: Error;
      try {
        let body = Buffer.alloc(0);
        if (!unsure) {
          body = Buffer.allocUnsafe(Math.min(CHUNK, size - at));
          for (let got = 0; got < body.length; ) {
            const { bytesRead } = await handle.read(body, got, body.length - got, from + at + got);
            if (!bytesRead) throw new Error("올릴 파일을 끝까지 읽지 못함");
            got += bytesRead;
          }
        }
        const range = unsure || !body.length ? `bytes */${size}` : `bytes ${at}-${at + body.length - 1}/${size}`;
        const r = await ask(job, session, { method: "PUT", headers: { "content-range": range }, body }, PATIENCE);
        if (r.status !== 308) return (await json<{ id: string }>(r)).id;
        unsure = false;
        at = Number(r.headers.get("range")?.match(/-(\d+)$/)?.[1] ?? -1) + 1;
        if (at > best) {
          best = at;
          moved = Date.now() - slowed();
          wait = 1000;
          await progress(at / size).catch(console.error);
          continue;
        }
        if (range.startsWith("bytes */")) continue; // only asked: send from there
        problem = new Later("구글 드라이브로 보내는 중 진행이 멈춤");
      } catch (e) {
        if (!(e instanceof Later)) throw e;
        problem = e;
        unsure = true; // the piece may have arrived in part, or completely
      }
      warn("google drive", problem.message, `sent ${at} of ${size} bytes, trying again in ${wait / 1000} s`);
      if (Date.now() - slowed() - moved > PATIENCE) throw problem;
      await sleep(wait);
      wait = Math.min(wait * 2, 60000);
    }
  } finally {
    await handle.close();
  }
}

// Past the trash. Only called for files that carry this backup's tag.
export const openFile = async (job: Job, id: string, from = 0) => onward(await patiently(() => ask(job, `${FILES}/${id}?alt=media&supportsAllDrives=true`, from ? { headers: { range: `bytes=${from}-` } } : {}, LONG)), from);
export const remove = (job: Job, id: string) =>
  patiently(() => ask(job, `${FILES}/${id}?supportsAllDrives=true`, { method: "DELETE" })).catch((e) => {
    if (!(e instanceof Denied && e.status === 404)) throw e;
  });

// Every file that fits the question.
export async function list<T>(job: Job, q: string, fields: string): Promise<T[]> {
  const files: T[] = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ q, pageSize: "1000", fields: `nextPageToken,files(${fields})`, supportsAllDrives: "true", includeItemsFromAllDrives: "true", ...(pageToken && { pageToken }) });
    const page = await patiently(async () => json<{ files: T[]; nextPageToken?: string }>(await ask(job, `${FILES}?${query}`)));
    files.push(...page.files);
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return files;
}

async function own(job: Job, folder: string): Promise<Stored[]> {
  const q = `appProperties has { key='${TAG}' and value='${job.id}' } and '${folder}' in parents and trashed = false`;
  const files = await list<Stored>(job, q, "id,name,createdTime,size,sha256Checksum,appProperties");
  // Asked for above, and checked again because what is on this list may be deleted.
  return files.filter((f) => f.appProperties?.[TAG] === job.id);
}

// Before Gitea is switched off for nothing.
export async function checkDrive(job: Job) {
  if (connection(job.drive!) !== "ok") throw new Error("구글 드라이브 API 연결 안 됨. 설정에서 연결 필요");
  await testDriveFolder(job, job.drive!.folder);
}

// One backup is one file, several that only work together, or one folder with everything in it. `done` is written once all of them were compared.
export type Backup = { set: string; folder: boolean; sync: boolean; files: Stored[]; done: boolean; whole: boolean; at: string };

export async function backups(job: Job, folder: string): Promise<Backup[]> {
  const files = await own(job, folder);
  const sets = Map.groupBy(files, (f) => f.appProperties!.set ?? f.id);
  const all = [...sets].map(([id, set]) => ({
    set: id,
    folder: !!set[0].appProperties!.folder,
    sync: !!set[0].appProperties!.sync, // the only one of its kind, which has nothing to do with the others
    files: set,
    done: set.some((f) => f.appProperties!.done),
    whole: set.length === Number(set[0].appProperties!.parts) && set.every((f) => f.sha256Checksum === f.appProperties!.sha256),
    at: set[0].appProperties!.at ?? set.map((f) => f.createdTime).sort()[0], // a folder that was brought up to date is newer than it was made
  }));
  for (const b of all) if (b.sync) b.whole = b.done;
    else if (b.folder) b.whole = b.done && (await treeSum(job, b)) === b.files[0].appProperties!.sum;
  return all;
}

export type Item = { id: string; name: string; mimeType: string; parents?: string[]; sha256Checksum?: string; size?: string };

// What is inside a backup that is a folder, by its path. `extra`: what does not belong anywhere, or is there twice.
export async function tree(job: Job, set: string, root: string) {
  const items = (await list<Item & { appProperties?: Record<string, string> }>(job, `appProperties has { key='${TREE}' and value='${set}' } and trashed = false`, "id,name,mimeType,parents,size,sha256Checksum,appProperties")).filter((i) => i.appProperties?.[TREE] === set);
  const inside = Map.groupBy(items, (i) => i.parents?.[0] ?? "");
  const found = new Map<string, Item>();
  const extra: Item[] = [];
  const folders = [{ id: root, at: "" }];
  while (folders.length) {
    const { id, at } = folders.pop()!;
    for (const i of inside.get(id) ?? []) {
      const name = at + i.name + (i.mimeType === FOLDER ? "/" : "");
      if (found.has(name)) {
        extra.push(i);
        continue;
      }
      found.set(name, i);
      if (i.mimeType === FOLDER) folders.push({ id: i.id, at: name });
    }
  }
  return { found, extra };
}

// The same for the same names with the same content.
export function sumOf(files: Iterable<[name: string, sha256: string | undefined]>) {
  const sum = createHash("sha256");
  for (const line of [...files].map(([name, sha256]) => `${name}|${name.endsWith("/") ? "" : sha256}\n`).sort()) sum.update(line);
  return sum.digest("hex");
}

// Whether that backup is still there with everything in it.
export async function intact(job: Job, set: string) {
  const files = (await own(job, driveFolderId(job.drive!.folder))).filter((f) => f.appProperties!.set === set);
  if (!files.length || !files.some((f) => f.appProperties!.done)) return false;
  if (files[0].appProperties!.folder) return (await treeSum(job, { set, files })) === files[0].appProperties!.sum;
  return files.length === Number(files[0].appProperties!.parts) && files.every((f) => f.sha256Checksum === f.appProperties!.sha256);
}

const treeSum = async (job: Job, b: Pick<Backup, "set" | "files">) => sumOf([...(await tree(job, b.set, b.files[0].id)).found].map(([name, i]) => [name, i.sha256Checksum]));

type Part = { from: number; size: number; sha256?: string; meta: { name: string; parents: string[]; mimeType: string; appProperties: Record<string, string> } };

// Uploads a file or a part of it, and compares it. `made` hears of it before that.
export async function upload(job: Job, file: string, { from, size, sha256, meta }: Part, made: (id: string) => void, progress: (part: number) => Promise<void>): Promise<string> {
  let id = "";
  let seen: { sha256Checksum?: string } = {};
  if (size <= SMALL) {
    const body = Buffer.alloc(size);
    const handle = await fs.open(file, "r");
    try {
      for (let got = 0; got < size; ) {
        const { bytesRead } = await handle.read(body, got, size - got, from + got);
        if (!bytesRead) throw new Error("올릴 파일을 끝까지 읽지 못함");
        got += bytesRead;
      }
    } finally {
      await handle.close();
    }
    sha256 ??= createHash("sha256").update(body).digest("hex");
    const edge = randomUUID();
    const whole = Buffer.concat([Buffer.from(`--${edge}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${edge}\r\ncontent-type: ${meta.mimeType}\r\n\r\n`), body, Buffer.from(`\r\n--${edge}--\r\n`)]);
    const sent = await patiently(async () => json<{ id: string; sha256Checksum?: string }>(await ask(job, `${UPLOAD}multipart`, { method: "POST", headers: { "content-type": `multipart/related; boundary=${edge}` }, body: whole }, PATIENCE)));
    id = sent.id;
    seen = sent;
  } else {
    sha256 ??= await hash(file, { start: from, end: from + size - 1 });
    const start = async () => {
      const r = await ask(job, `${UPLOAD}resumable`, {
        method: "POST",
        headers: { "content-type": "application/json; charset=UTF-8", "x-upload-content-type": "application/octet-stream", "x-upload-content-length": String(size) },
        body: JSON.stringify(meta),
      });
      const session = r.headers.get("location");
      if (!session) throw new Later("구글이 올릴 곳을 알려 주지 않음");
      return session;
    };
    for (let left = 3; !id; left--) {
      const session = await patiently(start);
      try {
        id = await send(job, file, from, size, session, progress);
      } catch (e) {
        if (!(e instanceof Denied) || left <= 1) throw e; // refused in the middle: Google wants a new start
      }
    }
  }
  made(id);
  for (let i = 0; i < 10 && !seen.sha256Checksum; i++) {
    if (i) await sleep(2000);
    seen = await patiently(async () => json<typeof seen>(await ask(job, `${FILES}/${id}?supportsAllDrives=true&fields=sha256Checksum`)));
  }
  if (seen.sha256Checksum !== sha256) throw new Error("드라이브에 올린 파일이 원본과 다름");
  return sha256;
}

// The new backup is safe by now: a problem with the old ones does not make it fail.
export async function removeOld(job: Job, folder: string, set: string, phase: Phase): Promise<{ note: string; count?: number }> {
  try {
    await phase("old");
    const all = await backups(job, folder);
    for (const at of foldersOf(job).slice(1)) all.push(...await backups(at, driveFolderId(at.drive!.folder)));
    // Locked ones stay and are not counted for that.
    const named = (b: (typeof all)[number]) => b.files[0].name.replace(b.files.length > 1 ? /\.\d{3}$/ : /$^/, ""), locked = await lockedHere(job);
    const every = all.filter((b) => b.done && !b.sync && b.set !== set), others = every.filter((b) => !locked.has(named(b))).sort((a, b) => (a.at < b.at ? 1 : -1));
    const own = all.find((b) => b.set === set);
    if ((own && isChanged(named(own))) || every.some((b) => isChanged(named(b)))) {
      const items = [...(own ? [{ name: named(own), good: true, b: own }] : []), ...every.sort((a, b) => (a.at < b.at ? 1 : -1)).map((b) => ({ name: named(b), good: b.whole, b }))];
      const left = own ? await trim(job, items, async ({ name, b }) => {
        for (const f of b.files) await remove(job, f.id);
        wentAway(name, b.files.reduce((n, f) => n + Number(f.size ?? 0), 0));
      }) : items;
      return { note: "", count: left.filter((i) => i.good).length };
    }
    const good = others.filter((b) => b.whole);
    const kept = good.slice(0, job.keep - 1);
    // One with a missing or changed file does not count, but goes only when it is older than all that are kept: the file may still be in the trash.
    const damaged = kept.length === job.keep - 1 ? others.filter((b) => !b.whole && (!kept.length || b.at < kept.at(-1)!.at)) : [];
    for (const b of [...good.slice(job.keep - 1), ...damaged]) {
      if ((await lockedHere(job)).has(named(b))) continue;
      for (const f of b.files) await remove(job, f.id);
      await lostHere(job, named(b));
      wentAway(named(b), b.folder ? undefined : b.files.reduce((n, f) => n + Number(f.size ?? 0), 0));
    }
    return { note: "", count: 1 + kept.length + every.length - others.length };
  } catch (e) {
    console.error("old backups not removed", e);
    return { note: `오래된 백업은 지우지 못함. ${(e as Error).message}` };
  }
}

// What was left of an upload when this program was closed. Not of a folder that was the only finished backup there: the next one goes on with it.
export async function dropUnfinished(job: Job) {
  const sets = [...Map.groupBy(await own(job, driveFolderId(job.drive!.folder)), (f) => f.appProperties!.set ?? f.id).values()];
  const done = (set: Stored[]) => set.some((f) => f.appProperties!.done), others = sets.some((set) => done(set) && !set[0].appProperties!.sync);
  for (const set of sets) if (!done(set) && !set[0].appProperties!.sync && (others || !set[0].appProperties!.at)) for (const f of set) await remove(job, f.id);
}

export async function saveToDrive(job: Job, zip: string, name: string, phase: Phase): Promise<{ note: string; count?: number; parts: number; set: string }> {
  const folder = driveFolderId(job.drive!.folder);
  const { size } = await fs.stat(zip);
  const { split, splitGb } = job.drive!;
  const each = (split && splitGb && Math.floor(splitGb * 1024 ** 3)) || size;
  const parts = Math.ceil(size / each);
  const set = randomUUID();

  // What an earlier upload left behind when it could not finish. Never one that was complete.
  await phase("drive");
  try {
    for (const b of await backups(job, folder)) if (!b.done && !b.sync) for (const f of b.files) await remove(job, f.id);
  } catch (e) {
    console.error("unfinished upload not removed", e);
  }

  const sent: string[] = [];
  try {
    await phase("upload");
    for (let n = 0; n < parts; n++) {
      const progress = async (bytes: number) => count(bytes, size, "bytes", parts > 1 ? { more: `파일 ${n + 1}/${parts}` } : {});
      await progress(n * each);
      const part = { from: n * each, size: Math.min(each, size - n * each) };
      const sha256 = await hash(zip, { start: part.from, end: part.from + part.size - 1 });
      const meta = { name: parts > 1 ? `${name}.${String(n + 1).padStart(3, "0")}` : name, parents: [folder], mimeType: parts > 1 || !name.endsWith(".zip") ? "application/octet-stream" : "application/zip", appProperties: { [TAG]: job.id, set, part: String(n + 1), parts: String(parts), sha256 } };
      await upload(job, zip, { ...part, sha256, meta }, (id) => sent.push(id), (share) => progress(part.from + share * part.size));
    }
    await phase("finish");
    for (const id of sent) {
      await patiently(() => ask(job, `${FILES}/${id}?supportsAllDrives=true&fields=id`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ appProperties: { done: "1" } }) }));
    }
    commit();
  } catch (e) {
    // Or else the next backup does it.
    await always(async () => {
      for (const id of sent) await ask(job, `${FILES}/${id}?supportsAllDrives=true`, { method: "DELETE" }).catch(() => {});
    });
    throw e;
  }

  return { ...(await removeOld(await spared(job, size), folder, set, phase)), parts, set };
}
