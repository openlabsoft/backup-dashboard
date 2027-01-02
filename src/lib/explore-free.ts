import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { key } from "./depot-place";
import { stale } from "./explore";
import { type Guard, guardOf, realNear, realOne } from "./explore-guard";
import { realOf } from "./explore-path";
import type { ExploreStep, FreeAct, FreeCheck, FreeItem, FreeTask } from "./explore-types";
import { KEEPS, LOCKED } from "./file-marks";
import { folderName } from "./folder-name";
import { TAKEN } from "./free-name";
import { followOuts, OUT } from "./outs";
import { hasBin, recycle } from "./recycle";
import { addAct, read, shared, update } from "./store";
import { markAt, settleSwaps, swap } from "./swap";

// Files and folders outside of the stores, as in the explorer of Windows: only for an administrator who turned that on in the page, see explore-free.controller.ts.
// What explore-guard.ts names is never touched. A link is never followed and never changed.
type Body = Record<string, unknown>;
export const LINK = "링크는 이동, 복사, 이름 바꾸기, 삭제 불가", OTHER = "같은 이름의 폴더나 파일이 있음";
const MANY = 1000, LINKED = "안에 링크가 있어 복사 불가", INSIDE = "자기 안으로는 이동과 복사 불가", SAME = "지금 위치와 같음", CHANGED = "그 사이에 파일이 바뀜. 다시 확인 필요";
const text = (value: unknown) => (typeof value === "string" ? value : "");
const under = (at: string, top: string) => key(at).startsWith(key(top)); // or the same
export const lie = (at: string) => fs.lstat(at).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; return null; });
const words: Record<string, string> = { ENOENT: "파일이나 폴더가 없음", ENOSPC: "용량 부족", ENAMETOOLONG: "이름이나 경로가 너무 김", EROFS: "권한 없음" };
const inUse = ["EBUSY", "EPERM", "EACCES"];
export const why = (e: unknown) => { const { code = "", message } = e as NodeJS.ErrnoException; return words[code] ?? (inUse.includes(code) ? "다른 프로그램이 사용 중이거나 권한이 없음" : code ? `처리 실패 (${code})` : message); };

// A locked backup file that was put there lies at that place or in it.
export const holdsLocked = async (at: string) => (await read()).marks?.some((one) => one.lock && one.place.startsWith(OUT) && under(one.place.slice(OUT.length), at));

export type One = { raw: string; at: string }; // raw: as it was asked for; at: where it really lies
async function oneOf(raw: string): Promise<One> {
  const its = realOf(raw);
  if (its.startsWith("cloud:") || !path.isAbsolute(its) || its.includes("\0")) throw new Error("PC의 폴더에서만 가능");
  const at = path.resolve(its);
  return { raw: at, at: await realOne(at) };
}
async function chosen({ paths }: Body): Promise<(One & { path: string })[]> {
  if (!Array.isArray(paths) || !paths.length || paths.length > MANY || !paths.every((one) => typeof one === "string" && one)) throw new Error("선택한 것 없음");
  const all = await Promise.all([...new Set(paths as string[])].map(async (one) => ({ path: one, ...await oneOf(one) })));
  return all.filter(({ at }) => !all.some((other) => other.at !== at && under(at, other.at)));
}
export async function goalOf(raw: unknown): Promise<One> {
  const { raw: at } = await oneOf(text(raw)), real = await realNear(at);
  if (!(await fs.stat(real).catch(() => null))?.isDirectory()) throw new Error("폴더가 없음");
  return { raw: at, at: real };
}
export const guard = async () => guardOf(await read());
const inFolder = (to: One, name: string): One => ({ raw: path.join(to.raw, name), at: path.join(to.at, name) });

// How much there is, as far as that can be told soon.
async function sized(top: string, until: number): Promise<{ bytes: number | null; files: number | null }> {
  const folders = [top];
  let bytes = 0, files = 0;
  while (folders.length) {
    const dir = folders.pop()!;
    for (const one of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (one.isDirectory()) { folders.push(path.join(dir, one.name)); continue; }
      files++;
      bytes += (await lie(path.join(dir, one.name)).catch(() => null))?.size ?? 0;
      if (Date.now() > until) return { bytes: null, files: null };
    }
  }
  return { bytes, files };
}

export async function checkFree(body: Body): Promise<FreeCheck> {
  const all = await chosen(body), keeps = await guard(), to = body.to === undefined ? undefined : await goalOf(body.to), until = Date.now() + 3000, items: FreeItem[] = [];
  for (const one of all) {
    const stat = await lie(one.at), name = path.basename(one.at);
    if (!stat) { items.push({ path: one.path, name, folder: false, bytes: 0, files: 0, no: words.ENOENT }); continue; }
    const folder = stat.isDirectory(), no = stat.isSymbolicLink() ? LINK : keeps.touch(one.raw, one.at) || (to && under(to.at, one.at) ? INSIDE : ""), here = to && key(path.dirname(one.at)) === key(to.at), there = to && !here ? await lie(path.join(to.at, name)) : null;
    items.push({
      path: one.path, name, folder, ...(folder ? await sized(one.at, until) : { bytes: stat.size, files: 1 }), ...(no && { no }), ...(here && { here }),
      ...(there && { there: { folder: there.isDirectory(), bytes: there.isFile() ? there.size : null, at: there.mtime.toISOString() } }),
    });
  }
  const room = to && await fs.statfs(to.at).catch(() => null);
  return { items, ...(to ? { goal: { no: keeps.into(to.raw, to.at), title: path.basename(to.at) || to.at, free: room ? room.bavail * room.bsize : null } } : { bin: (await Promise.all(all.map(({ at }) => hasBin(at)))).every(Boolean) }) };
}

// ---- What goes on ----

export type Task = FreeTask & { stop: AbortController; bytes: number; whole: number; skips: boolean; over: boolean };
const tasks = new Map<string, Task>(), KEPT = 10 * 60_000;
const viewOf = ({ id, ended, of, done, skipped, replaced, failed, whys, stopped, bytes, whole }: Task): FreeTask => ({ id, ended, of, done, skipped, replaced, failed, whys, stopped, share: ended ? 1 : Math.min(1, whole ? bytes / whole : (done + failed) / of) });
const find = (id: unknown) => { const task = tasks.get(text(id)); if (!task) throw new Error("없는 작업"); return task; };
export const freeTask = (body: Body) => viewOf(find(body.id));
export function stopFree(body: Body) { const task = find(body.id); task.stop.abort(); return viewOf(task); }

// For what is done by others in the same way, see explore-zip.ts. then: once it has ended, however it did.
export function beginTask(of: number, over: boolean, work: (task: Task) => Promise<void>, then: (task: Task) => Promise<void>): FreeTask {
  const task: Task = { id: randomUUID(), of, done: 0, skipped: 0, replaced: 0, failed: 0, whys: [], share: 0, stop: new AbortController(), bytes: 0, whole: 0, skips: false, over };
  tasks.set(task.id, task);
  void work(task).catch((e) => { if (task.stop.signal.aborted) task.stopped = true; else { task.failed++; task.whys.push(why(e)); console.error("explorer", e); } }).finally(async () => {
    await then(task);
    task.ended = true;
    shared.changed?.();
    setTimeout(() => tasks.delete(task.id), KEPT).unref();
  });
  return viewOf(task);
}

// All that is in it, so that it is known afterwards whether it was changed meanwhile.
async function printOf(at: string): Promise<string> {
  const stat = await fs.lstat(at);
  if (stat.isSymbolicLink()) throw new Error(LINKED);
  if (!stat.isDirectory()) return `${stat.size} ${stat.mtimeMs}`;
  const all: string[] = [];
  for (const name of (await fs.readdir(at)).sort()) all.push(`${name} ${await printOf(path.join(at, name))}`);
  return `[${all.join("\n")}]`;
}
async function hashOf(at: string, { stop: { signal } }: Task) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(at, { highWaterMark: 1024 * 1024 }), hash, { signal });
  return hash.digest("hex");
}
async function write(from: string, to: string, task: Task) {
  task.stop.signal.throwIfAborted();
  const stat = await fs.lstat(from);
  if (stat.isDirectory()) {
    await fs.mkdir(to);
    for (const name of await fs.readdir(from)) await write(path.join(from, name), path.join(to, name), task);
  } else {
    if (!stat.isFile()) throw new Error(LINKED);
    const hash = createHash("sha256");
    await pipeline(createReadStream(from, { highWaterMark: 1024 * 1024 }), new Transform({ transform(chunk: Buffer, _, go) { hash.update(chunk); task.bytes += chunk.length; go(null, chunk); } }), createWriteStream(to, { flags: "wx" }), { signal: task.stop.signal });
    if (await hashOf(to, task) !== hash.digest("hex")) throw new Error("저장한 파일이 원본과 다름");
  }
  await fs.utimes(to, stat.atime, stat.mtime);
}
// Written whole under another name first. Then `place` gives it its own.
async function copied(from: string, to: string, task: Task, place: (work: string) => Promise<void>) {
  const work = `${to}.${randomUUID()}.copying`, before = await printOf(from);
  try {
    await write(from, work, task);
    if (await printOf(from) !== before) throw new Error(CHANGED);
    await place(work);
  } finally { await fs.rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(console.error); }
}
export const settle = async (work: string, to: string) => { if (await lie(to)) throw new Error(OTHER); await fs.rename(work, to); };

// One file or folder to its new path. Two folders become one; a file there only gives way when that was chosen.
async function put(from: One, to: One, move: boolean, task: Task, keeps: Guard) {
  task.stop.signal.throwIfAborted();
  const stat = await fs.lstat(from.at), no = keeps.touch(from.raw, from.at) || keeps.into(path.dirname(to.raw), path.dirname(to.at));
  if (no) throw new Error(no);
  if (stat.isSymbolicLink()) throw new Error(LINK);
  if (under(to.at, from.at)) throw new Error(key(to.at) === key(from.at) ? SAME : INSIDE);
  const there = await lie(to.at);
  if (!there) {
    if (move) {
      try { await fs.rename(from.at, to.at); await followOuts(from.at, to.at); return; } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e; }
    }
    await copied(from.at, to.at, task, (work) => settle(work, to.at));
    if (move) await fs.rm(from.at, { recursive: true, maxRetries: 3 });
    return;
  }
  if (there.isSymbolicLink() || there.isDirectory() !== stat.isDirectory()) throw new Error(OTHER);
  const held = keeps.into(to.raw, to.at) || (stat.isDirectory() ? "" : keeps.touch(to.raw, to.at));
  if (held) throw new Error(held);
  if (stat.isDirectory()) {
    for (const name of await fs.readdir(from.at)) await one(() => put(inFolder(from, name), inFolder(to, name), move, task, keeps), task);
    if (move) await fs.rmdir(from.at).catch((e: NodeJS.ErrnoException) => { if (!["ENOTEMPTY", "EEXIST"].includes(e.code ?? "")) throw e; });
    return;
  }
  if (!task.over) { task.skipped++; task.skips = true; return; }
  const mark = await markAt(to.at);
  await copied(from.at, to.at, task, (work) => swap(work, to.at, mark));
  if (move) await fs.rm(from.at, { maxRetries: 3 });
  task.replaced++;
}
// What goes wrong with one leaves it where it is, and the others go on.
export async function one(work: () => Promise<unknown>, task: Task) {
  try { await work(); return true; } catch (e) {
    if (task.stop.signal.aborted) throw e;
    task.failed++;
    const said = why(e);
    if (!task.whys.includes(said) && task.whys.length < 5) task.whys.push(said);
    return false;
  }
}
// As Windows calls a copy beside its original.
async function beside(to: One, name: string, folder: boolean) {
  const { name: stem, ext } = folder ? { name, ext: "" } : path.parse(name);
  for (let n = 1; ; n++) { const next = inFolder(to, `${stem} - 복사본${n > 1 ? ` (${n})` : ""}${ext}`); if (!await lie(next.at)) return next; }
}

const ACTS: FreeAct[] = ["move", "copy", "delete"];
// over: what is there by the same name is overwritten. forever: somebody was told that it cannot be undone; only where there is no bin.
export async function beginFree(body: Body): Promise<FreeTask> {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  const act = ACTS.find((its) => its === body.act);
  if (!act) throw new Error("처리 실패");
  const all = await chosen(body), to = act === "delete" ? undefined : await goalOf(body.to), keeps = await guard(), forever = body.forever === true;
  const no = to ? keeps.into(to.raw, to.at) : all.map((its) => keeps.touch(its.raw, its.at)).find(Boolean);
  if (no) throw new Error(no);
  if (!to && forever === (await Promise.all(all.map(({ at }) => hasBin(at)))).every(Boolean)) throw new Error("휴지통 상태가 바뀜. 다시 확인 필요");
  await settleSwaps();
  const task: Task = { id: randomUUID(), of: all.length, done: 0, skipped: 0, replaced: 0, failed: 0, whys: [], share: 0, stop: new AbortController(), bytes: 0, whole: 0, skips: false, over: body.over === true };
  tasks.set(task.id, task);
  const from = path.dirname(all[0].raw);
  void (async () => {
    if (to) {
      // Without that the progress counts the files.
      for (const its of all) task.whole += (act === "move" && path.parse(its.at).root.toLowerCase() === path.parse(to.at).root.toLowerCase() ? null : (await sized(its.at, Date.now() + 5000)).bytes) ?? 0;
      for (const its of all) {
        task.skips = false;
        const name = path.basename(its.at), failed = task.failed;
        await one(async () => { if (task.over && await holdsLocked(path.join(to.at, name))) throw new Error(KEEPS); return put(its, act === "copy" && key(path.dirname(its.at)) === key(to.at) ? await beside(to, name, (await fs.lstat(its.at)).isDirectory()) : inFolder(to, name), act === "move", task, keeps); }, task);
        if (task.failed === failed && !task.skips) task.done++;
      }
      return;
    }
    const good: string[] = [];
    for (const its of all) await one(async () => {
      if ((await fs.lstat(its.at)).isSymbolicLink()) throw new Error(LINK);
      if (await holdsLocked(its.at)) throw new Error(LOCKED);
      if (!forever) return good.push(its.at);
      task.stop.signal.throwIfAborted();
      await fs.rm(its.at, { recursive: true, maxRetries: 3 });
      task.done++;
    }, task);
    for (let i = 0; i < good.length; i += 50) {
      task.stop.signal.throwIfAborted();
      const some = good.slice(i, i + 50);
      await recycle(some);
      for (const at of some) if (await one(async () => { if (await lie(at)) throw new Error("휴지통으로 보낼 수 없어 삭제 안 함"); }, task)) task.done++;
    }
  })().catch((e) => { if (task.stop.signal.aborted) task.stopped = true; else { task.failed++; task.whys.push(why(e)); console.error("explorer", act, e); } }).finally(async () => {
    const n = task.done;
    if (n) await update((d) => addAct(d, null, to ? (act === "move" ? `파일 탐색기에서 이동 ${n}개, ${from} → ${to.raw}` : `파일 탐색기에서 복사 ${n}개, ${from} → ${to.raw}`) : forever ? `파일 탐색기에서 완전히 삭제 ${n}개, ${from}` : `파일 탐색기에서 윈도우 휴지통으로 이동 ${n}개, ${from}`)).catch(console.error);
    stale();
    task.ended = true;
    shared.changed?.();
    setTimeout(() => tasks.delete(task.id), KEPT).unref();
  });
  return viewOf(task);
}

export async function renameFree(body: Body): Promise<ExploreStep> {
  const its = await oneOf(text(body.path)), name = folderName(body.name), no = (await guard()).touch(its.raw, its.at);
  if (no) throw new Error(no);
  const stat = await lie(its.at), to = path.join(path.dirname(its.at), name);
  if (!stat) throw new Error(words.ENOENT);
  if (stat.isSymbolicLink()) throw new Error(LINK);
  if (to !== its.at) {
    if (key(to) !== key(its.at) && await lie(to)) throw new Error(TAKEN); // the same name in other letters is the same file
    await fs.rename(its.at, to).catch((e) => { throw new Error(why(e)); });
    await followOuts(its.at, to);
    await update((d) => addAct(d, null, `파일 탐색기에서 이름 변경 ${its.raw} → ${name}`));
    stale();
  }
  return { path: path.join(path.dirname(its.raw), name), name };
}
