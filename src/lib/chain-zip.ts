import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { crc32 } from "node:zlib";
import { backups as inBucket, whole as wholeInBucket } from "./bucket";
import { check, remark, thisRun } from "./cancel";
import { chained, INSIDE, type Item, type Link, LIST, MARK, needsAt, NOTE, readList, write } from "./chain";
import { forget, linksOf, named, readLines } from "./chain-log";
import { toolsNow } from "./chain-tools";
import { backups as inDrive } from "./drive";
import { onDiskNames } from "./marker";
import { placesOf } from "./places";
import { PRE } from "./pre";
import type { Job } from "./types";
import { driveFolderId } from "./validate";
import { type Hook, walk, zipFolder } from "./zip";

// Makes the zip of a card that keeps only what changed. When anything is not sure it is a full one.
export type Pack = { link: Link; list: string };
const DAY = 86_400_000, HOUR = 3_600_000;
const FRESH = 3000; // ms: what was written just before can be written again without another time
const MOST = 0.5; // more than this share of all changed: a full one

// With other settings the older ones do not fit.
const keyOf = ({ source, skip, lock }: Job) => JSON.stringify([source, skip ?? [], !!lock?.on, lock?.on ? lock.id : ""]);

// What lies there whole, of this card. One place.
export async function namesAt(job: Job): Promise<string[]> {
  if (!job.drive) return onDiskNames(job);
  if (job.drive.s3) {
    const names: string[] = [];
    for (const b of await inBucket(job)) if (!b.sync && await wholeInBucket(job, b)) names.push(b.name);
    return names;
  }
  return (await inDrive(job, driveFolderId(job.drive.folder))).filter((b) => b.done && b.whole && !b.sync).map((b) => b.files[0].name.replace(b.files.length > 1 ? /\.\d{3}$/ : /$^/, ""));
}

// Without those on a disk that are not as long as they were.
export async function soundOf(spot: Job, names: string[], links: Link[]): Promise<Set<string>> {
  const sound = new Set(names);
  if (!spot.drive) for (const l of links) for (const n of l.names) if (sound.has(n) && (await fs.stat(path.join(spot.dest, n)).catch(() => null))?.size !== l.size) sound.delete(n);
  return sound;
}

async function sumOf(file: string) {
  const handle = await fs.open(file, "r");
  let sum = 0;
  for await (const part of handle.createReadStream()) { check(); sum = crc32(part as Buffer, sum); }
  return sum;
}

type Base = { link: Link; items: Map<string, Item>; ats: Map<string, string> };
// The newest one that can be built upon: at every place where the new one goes, with all that it needs.
async function baseFor(job: Job, spots: Job[], links: Link[]): Promise<Base | undefined> {
  const key = keyOf(job);
  const fits = (l: Link) => l.key === key && Date.now() - Date.parse(l.rootAt) < job.chain!.fullDays * DAY - HOUR;
  if (!links.some(fits) || links.some((l) => Date.parse(l.at) > Date.now())) return; // the clock was put back: the order of the names is not sure
  const there: Set<string>[] = [], all: string[] = [];
  for (const spot of spots) {
    const names = await namesAt(spot);
    all.push(...names);
    there.push(await soundOf(spot, names, links));
  }
  if (spots.length === placesOf(thisRun()?.job ?? job).length && !spots.some((s) => s.depot?.previous?.length)) await forget(job.id, new Set(all));
  for (const link of links.toReversed()) {
    if (!fits(link)) continue;
    if (!there.every((names) => link.names.some((n) => { const needs = names.has(n) && needsAt(n, names, links); return needs && !needs.lost.length; }))) continue;
    const text = await readLines(job.id, link.id);
    if (!text) continue;
    const ats = new Map(links.map((l) => [l.id, l.at]));
    return { link, items: new Map(readList(text).items.map((i) => [i.path, i])), ats };
  }
}

// What did not change since, by its name, and how much there is.
async function compare(job: Job, base: Base) {
  const same = new Map<string, Item>(), now = Date.now();
  let whole = 0, fresh = 0, files: string[] = [];
  const flush = async () => {
    await Promise.all(files.map(async (name) => {
      const at = path.join(job.source, name), s = await fs.stat(at).catch(() => null), was = base.items.get(name);
      if (!s) return;
      whole += s.size;
      const seen = { mtime: s.mtimeMs > now - FRESH ? -1 : s.mtimeMs, ctime: s.ctimeMs };
      const alike = was && !was.folder && was.size === s.size && (was.mtime === -1 || was.mtime === s.mtimeMs);
      if (alike && ((was.mtime !== -1 && was.ctime === s.ctimeMs) || await sumOf(at).catch(() => NaN) === was.crc)) same.set(name, { ...was, ...seen });
      else fresh += s.size;
    }));
    files = [];
  };
  for await (const { name, folder } of walk(job.source, job.skip ?? [])) if (!folder && files.push(name) === 32) await flush();
  await flush();
  return { same, whole, fresh };
}

const taken = async (job: Job) => !!(await fs.stat(path.join(job.source, INSIDE)).catch(() => null)); // the original has such a folder itself

// spots: each place that gets it. Gives back how many files and folders are in the zip.
export async function zipChanged(job: Job, zip: string, spots: Job[]): Promise<number> {
  const run = thisRun(), links = await linksOf(job.id);
  let base: Base | undefined;
  try {
    base = links.length && !(await taken(job)) ? await baseFor(job, spots, links) : undefined;
  } catch (e) {
    check();
    console.error("not known what the last backup holds: a full one is made", job.id, e);
  }
  const found = base && await compare(job, base);
  if (found && found.fresh > found.whole * MOST) base = undefined;
  const same = base ? found!.same : new Map<string, Item>();
  const id = randomBytes(8).toString("hex"), at = new Date().toISOString(), items: Item[] = [], began = Date.now();
  let list = "", needs: string[] = [];
  const finish = () => {
    if (list) return list;
    needs = [...new Set(items.flatMap((i) => (i.folder || i.need === id ? [] : i.need)))];
    return (list = write(id, at, needs.map((one) => ({ id: one, at: base!.ats.get(one) ?? "" })), items));
  };
  const hook: Hook = {
    comment: NOTE + id,
    folders: !base,
    folder: (name) => void items.push({ path: name, folder: true, need: "", size: 0, mtime: 0, ctime: 0, crc: 0 }),
    skip: (name) => { const one = same.get(name); if (one) items.push(one); return !!one; },
    file: (name, { size, mtimeMs, ctimeMs }, crc) => void items.push({ path: name, need: id, size, mtime: mtimeMs > began - FRESH ? -1 : mtimeMs, ctime: ctimeMs, crc }),
    tail: base ? [[LIST, () => Buffer.from(finish())], ...toolsNow().map(([name, data]): [string, () => Buffer] => [`${INSIDE}/${name}`, () => data])] : [],
  };
  const count = await zipFolder(job.source, zip, job.skip, true, hook);
  finish();
  const files = items.filter((i) => !i.folder), changed = files.filter((i) => i.need === id).length, names = new Set(files.map((i) => i.path));
  const gone = base ? [...base.items.values()].filter((i) => !i.folder && !names.has(i.path)).length : 0;
  const link: Link = { id, at, key: keyOf(job), full: !base, rootAt: base ? base.link.rootAt : at, needs, names: [], files: files.length, changed, gone, whole: files.reduce((n, i) => n + i.size, 0), size: (await fs.stat(zip)).size };
  if (run) run.pack = { link, list };
  const n = (count: number) => count.toLocaleString("ko-KR");
  remark(base ? `바뀐 파일 ${n(changed)}개만 저장${gone ? `, 지운 파일 ${n(gone)}개` : ""}` : "전체 백업");
  return count;
}

const mine = (job: Job) => { const run = thisRun(); return chained(job) && run?.job?.id === job.id ? run.pack : undefined; };
// What stands in the name of the file before its time.
export const markOf = (job: Job) => { if (job.pre) return PRE; const pack = mine(job); return pack && !pack.link.full ? MARK : ""; };
// Written down before the file gets its name: of one that nobody knows nothing older could be deleted.
export async function nameIt(job: Job, name: string) {
  const pack = mine(job);
  if (pack) await named(job.id, pack.link, name, pack.list);
}
// How big the original is, for what has to be compared with other backups.
export const wholeSize = (job: Job) => mine(job)?.link.whole;
