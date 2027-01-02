import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32 } from "node:zlib";
import { key } from "./depot-place";
import type { Bit, Located } from "./download";
import { packAt, sideAt, stale } from "./explore";
import { beginTask, goalOf, guard, lie, type One, one, settle, type Task } from "./explore-free";
import { all, compare, NOT_OURS, ONLY_ZIP, pageOf, plain, sortOf, type Sorted } from "./explore-lines";
import { inZip, written, zipOf } from "./explore-path";
import type { ExploreAbout, ExploreEntry, ExplorePage, FreeCheck, FreeTask } from "./explore-types";
import { windows } from "./platform";
import { addAct, shared, update } from "./store";
import { markAt, settleSwaps, swap } from "./swap";
import { text } from "./validate";
import { BROKEN_ZIP, type Index, indexOf, isShelf, openZip, type Packed, readOne, type Shelf, type Zip } from "./zip-index";

// A zip that is opened like a folder: it is looked at, and files are taken out of it into a folder outside of the stores. The zip itself is never changed.
type Body = Record<string, unknown>;
const NONE = "파일이나 폴더가 없음", OTHER = "같은 이름의 폴더나 파일이 있음", MOST = 2000; // found at most

async function opened(raw: unknown, whole: boolean) {
  const its = zipOf(raw);
  if (!its) throw new Error(NONE);
  const pack = await packAt(its.zip, whole);
  return { ...its, pack, index: await indexOf(pack.mark, pack.bits) };
}
function at({ top }: Index, way: string): Shelf | Packed {
  let now: Shelf | Packed | undefined = top;
  for (const name of way ? way.split("/") : []) now = now && isShelf(now) ? now.in.get(name) : undefined;
  if (!now) throw new Error(NONE);
  return now;
}
const under = (way: string, name: string) => (way ? `${way}/${name}` : name);
// The two answers to "why not": without and with the check at the top of the page, see ExploreEntry.
function entryOf(zip: string, way: string, name: string, its: Shelf | Packed): ExploreEntry {
  const folder = isShelf(its), no = { ...all(ONLY_ZIP), ...(!folder && its.no && { copy: its.no }) }, free = { move: ONLY_ZIP, rename: ONLY_ZIP, delete: ONLY_ZIP, ...(!folder && its.no && { copy: its.no }) };
  return { path: inZip(zip, way), name, folder, bytes: its.size, at: folder ? null : new Date(its.at).toISOString(), no, free, ...(folder && { files: its.files, drop: ONLY_ZIP }) };
}

export async function zipList(body: Body, whole: boolean): Promise<ExplorePage> {
  const { zip, way, pack, index } = await opened(body.path, whole), here = at(index, way), word = plain(text(body.word)), deep = !!word && body.deep === true;
  if (!isShelf(here)) throw new Error("폴더가 아님");
  const lines: (Sorted & { its: Shelf | Packed; way: string })[] = [];
  for (const wave = [{ from: here, way }]; wave.length && lines.length < (deep ? MOST : Infinity);) {
    const { from, way: top } = wave.shift()!;
    for (const [name, its] of from.in) {
      const own = under(top, name);
      if (deep && isShelf(its)) wave.push({ from: its, way: own });
      if (!word || plain(name).includes(word)) lines.push({ path: inZip(zip, own), name, line: isShelf(its), size: its.size, card: "", its, way: own, ...(!isShelf(its) && { at: new Date(its.at).toISOString() }) });
    }
  }
  const { items, next } = pageOf(lines.slice(0, deep ? MOST : undefined).sort(compare(sortOf(body.sort), body.down === true)), body.after), names = way ? way.split("/") : [];
  const steps = [...pack.way, { path: inZip(zip), name: pack.name }, ...names.map((name, i) => ({ path: inZip(zip, names.slice(0, i + 1).join("/")), name }))], { files, folders, size } = index.top;
  return {
    path: inZip(zip, way), name: steps.at(-1)!.name, way: steps, up: steps.at(-2)?.path ?? null, total: lines.length, ...(next && { next }), entries: items.map((one) => entryOf(zip, one.way, one.name, one.its)),
    ...(pack.store && { store: pack.store }), ...(pack.cloud && { cloud: pack.cloud }), make: ONLY_ZIP, drop: ONLY_ZIP, into: ONLY_ZIP, zip: { path: inZip(zip), name: pack.name, files, folders, bytes: size, left: index.left },
  };
}
export async function zipAbout(body: Body, whole: boolean): Promise<ExploreAbout> {
  const { zip, way, pack, index } = await opened(body.path, whole), its = at(index, way);
  return { entry: entryOf(zip, way, way.split("/").at(-1) || pack.name, its), files: isShelf(its) ? its.files : null, folders: isShelf(its) ? its.folders : null, bytes: its.size, cards: [] };
}

// ---- Taking out ----

// The chosen ones, all of one zip. What lies in another one that was chosen goes with that.
async function chosen({ paths }: Body) {
  const its = Array.isArray(paths) ? paths.map(zipOf) : [], [first] = its;
  if (!first || its.length > 1000 || its.some((one) => one?.zip !== first.zip)) throw new Error("선택한 것 없음");
  const { zip, pack, index } = await opened(inZip(first.zip), true), ways = [...new Set(its.map((one) => one!.way))];
  return { zip, pack, all: ways.filter((way) => way && !ways.some((top) => way.startsWith(`${top}/`))).map((way) => ({ way, name: way.split("/").at(-1)!, its: at(index, way) })) };
}
// A name that the disk would take for something else, as "a:b" on Windows.
const strange = (name: string) => /[/\0]/.test(name) || (windows && (/[\\<>:"|?*\x01-\x1f]|[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)));
const STRANGE = "이 PC에서 쓸 수 없는 이름";

export async function checkZip(body: Body): Promise<FreeCheck> {
  const { zip, all: some } = await chosen(body), to = await goalOf(body.to), keeps = await guard(), room = await fs.statfs(to.at).catch(() => null);
  const items = await Promise.all(some.map(async ({ way, name, its }) => {
    const folder = isShelf(its), no = strange(name) ? STRANGE : folder ? "" : its.no, there = no ? null : await lie(path.join(to.at, name));
    return { path: inZip(zip, way), name, folder, bytes: its.size, files: folder ? its.files : 1, ...(no && { no }), ...(there && { there: { folder: there.isDirectory(), bytes: there.isFile() ? there.size : null, at: there.mtime.toISOString() } }) };
  }));
  return { items, goal: { no: keeps.into(to.raw, to.at), title: path.basename(to.at) || to.at, free: room ? room.bavail * room.bsize : null } };
}

type Files = { names: string[]; its: Packed; nth: number }[];
function gather(name: string, its: Shelf | Packed, nth: number, files: Files, folders: { names: string[]; nth: number }[]) {
  const wave: { names: string[]; its: Shelf | Packed }[] = [{ names: [name], its }];
  for (let now = wave.pop(); now; now = wave.pop()) {
    if (!isShelf(now.its)) { files.push({ names: now.names, its: now.its, nth }); continue; }
    folders.push({ names: now.names, nth });
    for (const [inner, one] of now.its.in) wave.push({ names: [...now.names, inner], its: one });
  }
}

export async function beginZip(body: Body): Promise<FreeTask> {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  if (body.act !== "copy") throw new Error(ONLY_ZIP);
  const { zip, pack, all: some } = await chosen(body), to = await goalOf(body.to), keeps = await guard(), no = keeps.into(to.raw, to.at);
  if (no) throw new Error(no);
  await settleSwaps();
  const files: Files = [], folders: { names: string[]; nth: number }[] = [];
  some.forEach(({ name, its }, nth) => gather(name, its, nth, files, folders));
  files.sort((a, b) => a.its.from - b.its.from); // as they lie in the zip, so that a cloud is asked as seldom as possible
  return beginTask(some.length, body.over === true, async (task) => {
    const stays = new Set<number>(), made = new Map<string, Promise<void>>(); // stays: of the chosen ones, those that did not come out whole
    for (const { its } of files) task.whole += its.size;
    // Each folder on the way is looked at once: nothing is ever written by way of a link, nor into a folder that is kept.
    const folder = (names: string[]): Promise<void> => {
      if (!names.length) return Promise.resolve();
      const id = names.join("/"), was = made.get(id);
      if (was) return was;
      const mine = (async () => {
        await folder(names.slice(0, -1));
        if (strange(names.at(-1)!)) throw new Error(STRANGE);
        const spot = inside(to, names), held = keeps.into(spot.raw, spot.at);
        if (held) throw new Error(held);
        const there = await lie(spot.at);
        if (!there) await fs.mkdir(spot.at); else if (!there.isDirectory()) throw new Error(OTHER);
        if (key(await fs.realpath(spot.at)) !== key(spot.at)) throw new Error(OTHER);
      })();
      mine.catch(() => {});
      made.set(id, mine);
      return mine;
    };
    const does = async (nth: number, work: () => Promise<boolean>) => { const its = { whole: false }; await one(async () => { its.whole = await work(); }, task); if (!its.whole) stays.add(nth); };
    for (const { names, nth } of folders.sort((a, b) => a.names.length - b.names.length)) await does(nth, () => folder(names).then(() => true));
    if (files.length) {
      const from = await openZip(pack.bits);
      try { for (const { names, its, nth } of files) await does(nth, async () => { await folder(names.slice(0, -1)); return out(from, its, inside(to, names), task); }); } finally { from.zip.close(); }
    }
    task.done = some.length - stays.size;
  }, async (task) => {
    if (task.done) await update((d) => addAct(d, null, `파일 탐색기에서 zip 안의 파일 꺼내기 ${task.done}개, ${written(zip)} → ${to.raw}`)).catch(console.error);
    stale();
  });
}
const inside = (to: One, names: string[]): One => ({ raw: path.join(to.raw, ...names), at: path.join(to.at, ...names) });

// One file to its place. Written whole under another name first, and only then called by its own. False: one with its name stays.
async function out(from: Zip, its: Packed, to: One, task: Task): Promise<boolean> {
  task.stop.signal.throwIfAborted();
  if (its.no) throw new Error(its.no);
  if (strange(path.basename(to.at))) throw new Error(STRANGE);
  const there = await lie(to.at);
  if (there && !there.isFile()) throw new Error(OTHER);
  const held = there && (await guard()).touch(to.raw, to.at);
  if (held) throw new Error(held);
  if (there && !task.over) { task.skipped++; return false; }
  const mark = there ? await markAt(to.at) : "", work = `${to.at}.${randomUUID()}.copying`;
  let sum = 0, size = 0;
  try {
    try {
      await pipeline(await readOne(from, its), new Transform({ transform(chunk: Buffer, _, go) { sum = crc32(chunk, sum); size += chunk.length; task.bytes += chunk.length; go(null, chunk); } }), createWriteStream(work, { flags: "wx" }), { signal: task.stop.signal });
    } catch (e) {
      task.stop.signal.throwIfAborted();
      throw from.parts.wrong ?? (/^E[A-Z]+$/.test((e as NodeJS.ErrnoException).code ?? "") ? e : new Error(BROKEN_ZIP)); // the disk or the cloud, and not the zip
    }
    if (sum !== its.crc || size !== its.size) throw new Error(BROKEN_ZIP);
    await fs.utimes(work, new Date(), new Date(its.at));
    if (there) { await swap(work, to.at, mark); task.replaced++; } else await settle(work, to.at);
    return true;
  } finally { await fs.rm(work, { force: true, maxRetries: 3 }).catch(console.error); }
}

// ---- For the phone, see relay-explore.ts and relay-download.ts ----

// The phone opens only the zips that are backups, and gets one file at a time.
export async function sureBackup(zip: string, whole: boolean) { if (!(await sideAt(zip, whole)).entry.file) throw new Error(NOT_OURS); }
export async function zipFile(raw: unknown): Promise<Located> {
  const { zip, way, pack, index } = await opened(raw, true), its = at(index, way);
  await sureBackup(zip, true);
  if (isShelf(its)) throw new Error(NONE);
  if (its.no) throw new Error(its.no);
  return { name: way.split("/").at(-1)!.replace(/[\x00-\x1f\x7f-\x9f:\\]/g, "_"), folder: false, files: [{ name: pack.name, bit: { size: its.size, open: async () => Readable.from(whole(pack.bits, its), { objectMode: false }) } }] };
}
// Its last piece is held back until all of it is known to be right: of a broken one the phone never gets everything, and so keeps nothing.
async function* whole(bits: Bit[], its: Packed) {
  const from = await openZip(bits);
  let sum = 0, size = 0, last: Buffer | undefined;
  try {
    for await (const chunk of (await readOne(from, its)) as AsyncIterable<Buffer>) {
      sum = crc32(chunk, sum);
      size += chunk.length;
      if (last) yield last;
      last = chunk;
    }
    if (sum !== its.crc || size !== its.size) throw new Error(BROKEN_ZIP);
    if (last) yield last;
  } finally { from.zip.close(); }
}
export const isZip = ({ paths }: Body) => Array.isArray(paths) && paths.some((one) => zipOf(one));
