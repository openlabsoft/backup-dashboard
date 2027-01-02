import { randomUUID } from "node:crypto";
import { lockedHere, lostHere } from "./file-marks";
import fs from "node:fs/promises";
import path from "node:path";
import { always, commit, count as told, each, sleep, wentAway } from "./cancel";
import { ask, backups, FILES, FOLDER, json, list, patiently, remove, removeOld, sumOf, TAG, tree, TREE, upload, type Item } from "./drive";
import { hash } from "./gitea";
import { spared } from "./odd";
import type { Job, StepId } from "./types";
import { driveFolderId } from "./validate";
import { walk } from "./zip";

const BUSY = "(올리는 중) "; // before the name of a folder that is not complete

type Phase = (step: StepId) => Promise<void>;

export const make = (job: Job, body: object) =>
  patiently(async () => json<{ id: string }>(await ask(job, `${FILES}?supportsAllDrives=true&fields=id`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mimeType: FOLDER, ...body }) })));

export const change = (job: Job, id: string, body: object, parents = "") =>
  patiently(() => ask(job, `${FILES}/${id}?supportsAllDrives=true&fields=id${parents}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

// The folder of one backup in a folder that several share. One that was made for it before is used again.
export const ROOM = "backupDashboardRoom"; // marks it with the id of the backup
export async function driveParent(job: Job, parent: string, sub: string, create: boolean) {
  for (const part of sub.split("/").slice(0, -1)) {
    const children = await list<{ id: string; name: string; mimeType: string; appProperties?: Record<string, string> }>(job, "'" + parent + "' in parents and trashed = false", "id,name,mimeType,appProperties");
    const matches = children.filter((c) => c.name.normalize("NFC").toUpperCase() === part.toUpperCase());
    if (matches.length) {
      if (matches.length > 1 || matches[0].mimeType !== FOLDER || matches[0].appProperties?.[ROOM]) throw new Error("이미 사용 중인 폴더");
      parent = matches[0].id;
    } else if (create) parent = (await make(job, { name: part, parents: [parent] })).id;
    else return "";
  }
  return parent;
}

export async function roomIn(job: Job, parent: string, owner: string, name: string): Promise<string> {
  parent = await driveParent(job, parent, name, true);
  name = name.split("/").at(-1)!;
  const [found] = await list<{ id: string }>(job, `appProperties has { key='${ROOM}' and value='${owner}' } and '${parent}' in parents and trashed = false`, "id");
  const { id } = found ?? await make(job, { name, parents: [parent], appProperties: { [ROOM]: owner } });
  return `https://drive.google.com/drive/folders/${id}`;
}

// Which file it was, when one cannot be read.
export function readable(e: unknown, at: string) {
  const { code = "" } = e as NodeJS.ErrnoException;
  if (code === "ENOENT") return new Error(`백업하는 동안 없어진 파일이 있음: ${at}`);
  if (["EBUSY", "EPERM", "EACCES"].includes(code)) return new Error(`다른 프로그램이 쓰고 있거나 권한이 없어 읽지 못한 파일이 있음: ${at}`);
  return e;
}

const above = (at: string) => at.slice(0, at.replace(/\/$/, "").lastIndexOf("/") + 1);

// The folder as it is, file by file. A backup that fails leaves nothing there; what one left that was cut off is used. When there are enough backups the oldest is brought up to date.
// `skip`: folders to leave out. `live`: somebody may be working in it. `alive`: for a path that is no longer there, whether it belongs to something that is; that is not kept.
export type How = { skip?: string[]; live?: boolean; alive?: (at: string) => boolean };
export type Saved = { note: string; count?: number; size: number; changed: number; gone: number; set: string; name?: string }; // name: when it goes on with an older one
export async function saveFolderToDrive(job: Job, from: string, name: string, phase: Phase, how: How = {}): Promise<Saved> {
  const mine: { root?: string } = {};
  try {
    return await save(job, from, name, phase, how, mine);
  } catch (e) {
    const { root } = mine;
    if (root) await always(() => ask(job, `${FILES}/${root}?supportsAllDrives=true`, { method: "DELETE" })).catch((problem) => console.error("unfinished upload not removed", job.id, problem)); // or else it is done later
    throw e;
  }
}

// `mine`: the folder that goes when it fails. Not one that is kept equal, and not when it was the only finished backup there.
async function save(given: Job, from: string, name: string, phase: Phase, { skip = [], live = false, alive = () => false }: How, mine: { root?: string }): Promise<Saved> {
  const parent = driveFolderId(given.drive!.folder);
  const sync = given.method === "sync"; // always the same folder
  await phase("drive");
  const sizes = new Map<string, number>(); // folders end with /
  for await (const e of walk(from, skip)) {
    if (e.folder) sizes.set(`${e.name}/`, 0);
    else {
      const { size } = await fs.stat(path.join(from, e.name)).catch((problem) => { if (live && problem.code === "ENOENT") return { size: -1 }; throw problem; });
      if (size >= 0) sizes.set(e.name, size); // or else gone since the list was made
    }
  }
  const total = [...sizes.values()].reduce((a, b) => a + b, 0);
  const job = await spared(given, total);

  const all = (await backups(job, parent)).filter((b) => b.sync === sync).sort((a, b) => (a.at < b.at ? -1 : 1));
  const good = all.filter((b) => b.whole);
  let into = all.findLast((b) => b.folder && (sync || !b.done));
  for (const b of all) if (!b.done && b !== into) for (const f of b.files) await remove(job, f.id);
  const locked = await lockedHere(job), free = good.filter((b) => !locked.has(b.files[0].name));
  if (!sync && !into && free.length >= job.keep && free[0].folder) into = free[0];
  const older = into?.done && !sync ? into.files[0].name : undefined; // an older backup that becomes the new one
  const set = into?.set ?? randomUUID();
  if (older) await lostHere(job, older);
  let root = into?.files[0].id;
  if (root) await change(job, root, { name: BUSY + name, appProperties: { done: null } });
  else root = (await make(job, { name: BUSY + name, parents: [parent], appProperties: { [TAG]: job.id, set, folder: "1", ...(sync && { sync: "1" }) } })).id;
  if (older) wentAway(older);

  if (!sync && (!into?.files[0].appProperties!.at || good.some((b) => b !== into))) mine.root = root;

  // What is there already and still the same stays; the rest goes.
  const ids = new Map([["", root]]);
  const sums = new Map<string, string>();
  const ours = new Set<string>(); // the files that belong here
  const { found, extra } = await tree(job, set, root);
  await phase("diff");
  const stale = [...extra];
  let gone = 0;
  const kept = new Map<string, string | undefined>(); // no longer in the original, but to be left as it is
  const away: Item[] = []; // no longer in the original: a whole folder as one
  let looked = 0;
  await each([...found], async ([at, item]) => {
    told(looked++, found.size, "files");
    const here = sizes.has(at);
    if (here && at.endsWith("/")) ids.set(at, item.id);
    else if (here && sizes.get(at) === Number(item.size ?? sizes.get(at)) && (await hash(path.join(from, at)).catch((e) => { throw readable(e, at); })) === item.sha256Checksum) {
      sums.set(at, item.sha256Checksum!);
      ours.add(item.id);
    }
    else if (here || !sync || alive(at)) stale.push(item);
    else if (job.gone === "keep") {
      kept.set(at, item.sha256Checksum);
      ours.add(item.id);
    }
    else {
      if (!at.endsWith("/")) gone++;
      if (!above(at) || sizes.has(above(at))) away.push(item);
    }
  });
  await each(stale, async (item) => void (await remove(job, item.id)));
  // Google empties its trash after 30 days.
  await each(away, async (item) => void (await (job.gone === "delete" ? remove(job, item.id) : change(job, item.id, { trashed: true }))));

  const meta = (at: string) => ({ name: path.posix.basename(at), parents: [ids.get(above(at))!], appProperties: { [TREE]: set } });
  const folders = [...sizes.keys()].filter((at) => at.endsWith("/") && !ids.has(at));
  const depth = (at: string) => at.split("/").length;
  for (const level of [...new Set(folders.map(depth))].sort((a, b) => a - b)) {
    await each(folders.filter((at) => depth(at) === level), async (at) => void ids.set(at, (await make(job, meta(at))).id));
  }

  const files = [...sizes].filter(([at]) => !at.endsWith("/") && !sums.has(at));
  const bytes = files.reduce((sum, [, size]) => sum + size, 0);
  let count = 0, done = 0;
  // Many small files take long too, so both count.
  const tell = () => told(done, bytes || 1, "bytes", { share: (done / (bytes || 1) + count / (files.length || 1)) / 2, more: `파일 ${count.toLocaleString("ko-KR")}/${files.length.toLocaleString("ko-KR")}` });
  await phase("upload");
  tell();
  await each(files, async ([at, size]) => {
    let sent = 0;
    const progress = async (share: number) => {
      done += share * size - sent;
      sent = share * size;
      tell();
    };
    const file = path.join(from, at);
    for (let left = 3; ; left--) {
      let id = "";
      const before = live && (await fs.stat(file).catch((e) => { throw readable(e, at); }));
      const now = before ? before.size : size;
      const sum = await upload(job, file, { from: 0, size: now, meta: { ...meta(at), mimeType: "application/octet-stream" } }, (made) => { id = made; ours.add(made); }, progress).catch((e) => { throw readable(e, at); });
      const after = before && (await fs.stat(file).catch((e) => { throw readable(e, at); }));
      if (!before || !after || (before.size === after.size && before.mtimeMs === after.mtimeMs)) {
        sums.set(at, sum);
        break;
      }
      // Somebody saved it meanwhile: what arrived may be half old and half new.
      ours.delete(id);
      await remove(job, id);
      if (left <= 1) throw new Error(`올리는 동안 내용이 계속 바뀌는 파일이 있음: ${at}`);
      await sleep(2000);
    }
    count++;
    await progress(1);
  });

  // Every one was compared as it arrived. This finds one that arrived twice, because the answer to the first was lost. Google's list can be a little behind.
  await phase("finish");
  for (const id of ids.values()) ours.add(id);
  const sum = sumOf([...[...sizes.keys()].map((at): [string, string | undefined] => [at, sums.get(at)]), ...kept]);
  for (let tries = 0; ; tries++) {
    const now = await tree(job, set, root);
    const twice = [...now.extra, ...now.found.values()].filter((item) => !ours.has(item.id));
    if (!twice.length && sumOf([...now.found].map(([at, item]) => [at, item.sha256Checksum])) === sum) break;
    if (tries >= 10) throw new Error("드라이브에 올린 폴더가 원본과 다름");
    await each(twice, async (item) => void (await remove(job, item.id)));
    await sleep(Math.min(1000 * 2 ** tries, 15000));
  }
  commit();
  await change(job, root, { name, appProperties: { done: "1", at: new Date().toISOString(), sum } });
  return { ...(sync ? { note: "", count: 1 } : await removeOld(job, parent, set, phase)), size: total, changed: files.length, gone, set };
}
