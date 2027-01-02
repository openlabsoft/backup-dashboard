import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { always, check, newRun, type Run, within } from "./cancel";
import { beginPart, sendPart, sendSmall, sumAt, undoPart } from "./drive-put";
import { make } from "./drive-folder";
import { remove } from "./drive";
import { driveInto, stale } from "./explore";
import { isCloud, type Item as Place } from "./explore-cloud";
import { goalOf, guard, holdsLocked, lie, LINK, type One as Spot, OTHER, settle, why } from "./explore-free";
import { plain, soon } from "./explore-lines";
import type { PutCheck, PutEnd, PutState } from "./explore-types";
import { KEEPS } from "./file-marks";
import { hash as hashOf } from "./gitea";
import { windows } from "./platform";
import { addAct, dataDir, shared, update } from "./store";
import { markAt, settleSwaps, swap } from "./swap";

// Files and folders that were dropped on the page from outside of the browser go into the folder that is open there: one on a disk of this PC, or one in Google Drive, never inside of a store.
// Only for an administrator who turned the editing of other folders on, see explore-free.controller.ts. The bytes come in parts, and no more than a few of them are in the memory.
// On a disk a file lies beside its place under another name until it is whole. In Google Drive it is not there at all before its last byte.
type Body = Record<string, unknown>;
type There = { folder: boolean };
type Sink = { write: (data: Buffer) => Promise<void>; end: () => Promise<"done" | "replaced" | "skipped">; drop: () => Promise<void> };
type File = { dir: number; name: string; size: number; at?: number };
// D: what a folder is known by there. child: undefined when it is not there and is not to be made.
type Goal<D> = { no: string; title: string; where: string; free: number | null; top: D; bad: (name: string) => string; child: (dir: D, name: string, make: boolean) => Promise<D | undefined>; there: (dir: D, name: string) => Promise<There | undefined>; open: (dir: D, file: File, over: boolean, nth: number) => Promise<Sink | undefined> };

const MANY = 10_000, BIG = 8 * 1024 * 1024, TAKES = 4 * 1024 * 1024, WAIT = 8000, IDLE = Number(process.env.BACKUP_PUT_IDLE_MS) || 3 * 60_000;
const GONE = "없는 작업", DIFFERS = "저장한 파일이 원본과 다름", NAME = "파일 이름으로 쓸 수 없음", FOLDER_THERE = "같은 이름의 폴더 있음";
const notes = path.join(dataDir, "explorer-puts"), WORK = /^\.receiving-[\da-f-]{36}-\d+$/;

function wishOf(body: Body): { dirs: string[][]; files: File[] } {
  const { dirs, files } = body, bad = () => new Error("처리 실패");
  if (!Array.isArray(dirs) || !Array.isArray(files) || dirs[0] !== "" || !dirs.every((one) => typeof one === "string") || (dirs.length < 2 && !files.length)) throw bad();
  if (files.length > MANY || dirs.length > MANY) throw new Error(`한 번에 ${MANY}개까지 가능`);
  const known = new Set<string>();
  for (const one of dirs as string[]) { // each after the one that it lies in
    if (one && !known.has(one.slice(0, Math.max(0, one.lastIndexOf("/"))))) throw bad();
    known.add(one);
  }
  return {
    dirs: (dirs as string[]).map((one) => (one ? one.normalize("NFC").split("/") : [])),
    files: (files as unknown[]).map((raw) => {
      const [dir, name, size, at] = Array.isArray(raw) ? raw as unknown[] : [];
      if (!Number.isSafeInteger(dir) || (dirs as string[])[dir as number] === undefined || typeof name !== "string" || !Number.isSafeInteger(size) || (size as number) < 0) throw bad();
      return { dir: dir as number, name: name.normalize("NFC"), size: size as number, ...(Number.isSafeInteger(at) && Math.abs(at as number) < 8e15 && { at: at as number }) };
    }),
  };
}

// ---- On a disk ----

function badName(name: string) {
  if (!name || name.length > 255 || /[\\/\0]/.test(name) || /^\.{1,2}$/.test(name)) return NAME;
  return windows && (/[:*?"<>|\x01-\x1f]|[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) ? NAME : "";
}
async function onDisk(raw: string, id: string): Promise<Goal<Spot>> {
  const top = await goalOf(raw), room = await fs.statfs(top.at).catch(() => null);
  // The settings can change while it goes on.
  let known = { at: 0, its: guard() };
  const keeps = () => { if (Date.now() - known.at > 5000) known = { at: Date.now(), its: guard() }; return known.its; };
  const inside = ({ raw: a, at: b }: Spot, name: string): Spot => ({ raw: path.join(a, name), at: path.join(b, name) });
  return {
    no: (await keeps()).into(top.raw, top.at), title: path.basename(top.at) || top.at, where: top.raw, free: room ? room.bavail * room.bsize : null, top, bad: badName,
    child: async (dir, name, makes) => {
      const its = inside(dir, name), no = (await keeps()).into(its.raw, its.at), stat = await lie(its.at);
      if (no) throw new Error(no);
      if (stat?.isSymbolicLink()) throw new Error(LINK);
      if (stat && !stat.isDirectory()) throw new Error(OTHER);
      if (!stat && !makes) return;
      if (!stat) await fs.mkdir(its.at);
      return its;
    },
    there: async (dir, name) => { const stat = await lie(inside(dir, name).at); return stat ? { folder: !stat.isFile() } : undefined; },
    open: async (dir, { name, size, at }, over, nth) => {
      const its = inside(dir, name), may = async () => {
        const all = await keeps(), stat = await lie(its.at), no = all.into(dir.raw, dir.at) || (stat ? all.touch(its.raw, its.at) : "");
        if (no) throw new Error(no);
        if (stat && !stat.isFile()) throw new Error(stat.isDirectory() ? FOLDER_THERE : OTHER);
        if (stat && over && await holdsLocked(its.at)) throw new Error(KEEPS);
        return !!stat;
      };
      if (await may() && !over) return;
      const work = path.join(dir.at, `.receiving-${id}-${nth}`), sum = createHash("sha256");
      await note(id, work);
      const handle = await fs.open(work, "wx");
      let shut = false, has = 0;
      const close = async () => { if (!shut) { shut = true; await handle.close(); } };
      return {
        write: async (data) => { sum.update(data); for (let done = 0; done < data.length;) { const { bytesWritten } = await handle.write(data, done, data.length - done, has); if (!bytesWritten) throw Object.assign(new Error(), { code: "ENOSPC" }); done += bytesWritten; has += bytesWritten; } },
        end: async () => {
          await handle.sync();
          if (at !== undefined) await handle.utimes(new Date(), new Date(at)).catch(() => {});
          await close();
          if ((await fs.stat(work)).size !== size || await hashOf(work) !== sum.digest("hex")) throw new Error(DIFFERS);
          check();
          if (!await may()) { await settle(work, its.at); return "done"; }
          if (!over) { await fs.rm(work, { force: true }); return "skipped"; }
          await swap(work, its.at, await markAt(its.at));
          return "replaced";
        },
        drop: async () => { await close().catch(() => {}); await fs.rm(work, { force: true, maxRetries: 3 }); },
      };
    },
  };
}
// So that a stop of this program in the middle of it leaves nothing behind.
const note = async (id: string, work: string) => { await fs.mkdir(notes, { recursive: true }); await fs.appendFile(path.join(notes, `${id}.txt`), `${work}\n`); };
async function clear(id: string) {
  const file = path.join(notes, `${id}.txt`);
  try {
    for (const work of (await fs.readFile(file, "utf8").catch(() => "")).split("\n")) {
      if (!WORK.test(path.basename(work)) || !path.isAbsolute(work)) continue;
      if (!await soon(fs.stat(path.parse(work).root))) return; // a disk that is away is looked at the next time
      await fs.rm(work, { force: true, maxRetries: 3 });
    }
    await fs.rm(file, { force: true });
  } catch (e) { console.error("dropped files not cleared", (e as Error).message); }
}
export async function settlePuts() {
  for (const name of await fs.readdir(notes).catch(() => [])) if (name.endsWith(".txt") && !tasks.has(name.slice(0, -4))) await clear(name.slice(0, -4));
}

// ---- In Google Drive ----

async function inDrive(raw: string): Promise<Goal<string>> {
  const { job, title, where, free, top, inside, block } = await driveInto(raw), levels = new Map<string, Promise<Place[]>>();
  const level = (dir: string) => { let its = levels.get(dir); if (!its) { levels.set(dir, its = inside(dir)); its.catch(() => levels.delete(dir)); } return its; };
  const named = async (dir: string, name: string) => (await level(dir)).filter((one) => plain(one.name) === plain(name));
  return {
    no: "", title, where, free, top, bad: (name) => (name ? "" : NAME),
    child: async (dir, name, makes) => {
      const all = await named(dir, name), its = all.find((one) => one.folder);
      if (its) { const why = block(its); if (why) throw new Error(why); return its.ref; }
      if (!makes) return;
      const { id } = await make(job, { name, parents: [dir] });
      levels.set(id, Promise.resolve([]));
      return id;
    },
    there: async (dir, name) => { const all = await named(dir, name), one = all.find((its) => !its.folder); return one ? { folder: false } : undefined; }, // there a file can lie beside a folder of its name
    open: async (dir, { name, size, at }, over) => {
      const old = (await named(dir, name)).filter((one) => !one.folder);
      if (old.length && !over) return;
      if (old.length > 1) throw new Error("같은 이름의 파일이 여러 개라 덮어쓰기 불가");
      if (old[0] && (block(old[0]) || old[0].size === null)) throw new Error(block(old[0]) || "구글 문서는 덮어쓰기 불가");
      const id = old[0]?.ref, sum = createHash("sha256"), meta = { ...(!id && { name, parents: [dir] }), ...(at !== undefined && { modifiedTime: new Date(at).toISOString() }) };
      let session = "", held: Buffer[] = [], many = 0, sent = 0, going: Promise<{ id: string; sha256Checksum?: string } | undefined> = Promise.resolve(undefined);
      // The next one is taken while the one before it is on its way.
      const flush = async () => {
        await going;
        const body = Buffer.concat(held), from = sent;
        held = []; many = 0; sent += body.length;
        session ||= await beginPart(job, meta, size, id);
        going = sendPart(job, session, from, size, body);
        going.catch(() => {});
      };
      return {
        write: async (data) => { sum.update(data); held.push(data); many += data.length; if (many >= BIG) await flush(); },
        end: async () => {
          if (size && many) await flush();
          const made = size ? await going : await sendSmall(job, meta, id);
          if (!made) throw new Error(DIFFERS);
          session = "";
          if (await sumAt(job, made) !== sum.digest("hex")) { if (!id) await remove(job, made.id); throw new Error("드라이브에 올린 파일이 원본과 다름"); }
          return id ? "replaced" : "done";
        },
        drop: async () => { await going.catch(() => {}); if (session) await undoPart(job, session); },
      };
    },
  };
}

// ---- What goes on ----

type One = File & { has: number; now?: PutState["now"]; why?: string; sink?: Sink; work?: Promise<void> };
type Task = { id: string; run: Run; over: boolean; goal: Goal<unknown>; dirs: string[][]; files: One[]; made: Map<string, Promise<unknown>>; until: NodeJS.Timeout };
const tasks = new Map<string, Task>();
const goalAt = (to: unknown, id = ""): Promise<Goal<unknown>> => { const raw = typeof to === "string" ? to : ""; return (isCloud(raw) ? inDrive(raw) : onDisk(raw, id)) as Promise<Goal<unknown>>; };
const word = (e: unknown) => why(e).replace(/\s+/g, " ").trim() || "처리 실패";

// The folder that something goes into. Each is looked for, or made, only once.
function folder({ goal, made }: Pick<Task, "goal" | "made">, parts: string[], makes: boolean): Promise<unknown> {
  if (!parts.length) return Promise.resolve(goal.top);
  const key = parts.join("/"), was = made.get(key);
  if (was) return was;
  const work = (async () => {
    const up = await folder({ goal, made }, parts.slice(0, -1), makes), name = parts.at(-1)!, bad = goal.bad(name);
    if (bad) throw new Error("폴더 이름으로 쓸 수 없음");
    return up === undefined ? undefined : goal.child(up, name, makes);
  })();
  made.set(key, work);
  work.catch(() => {});
  return work;
}

// What is there by the same name, and what cannot go there at all.
export async function checkPut(body: Body): Promise<PutCheck> {
  const { dirs, files } = wishOf(body), goal = await goalAt(body.to), its: PutCheck = { goal: { no: goal.no, title: goal.title, free: goal.free }, there: [], no: [] };
  if (goal.no) return its;
  const at = { goal, made: new Map<string, Promise<unknown>>() }, left = files.entries();
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (const [n, { dir, name }] of left) {
      try {
        const bad = goal.bad(name), into = bad ? undefined : await folder(at, dirs[dir], false), there = into === undefined ? undefined : await goal.there(into, name);
        if (bad || there?.folder) its.no.push([n, bad || FOLDER_THERE]); else if (there) its.there.push(n);
      } catch (e) { its.no.push([n, word(e)]); }
    }
  }));
  return its;
}

export async function beginPut(body: Body): Promise<{ id: string }> {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  const { dirs, files } = wishOf(body), id = randomUUID(), goal = await goalAt(body.to, id);
  if (goal.no) throw new Error(goal.no);
  await settleSwaps();
  tasks.set(id, { id, run: newRun(), over: body.over === true, goal, dirs, files: files.map((one) => ({ ...one, has: 0 })), made: new Map(), until: setTimeout(() => void endPut({ id, stop: true }).catch(console.error), IDLE).unref() });
  return { id };
}

const find = (id: unknown) => { const task = tasks.get(typeof id === "string" ? id : ""); if (!task) throw new Error(GONE); task.until.refresh(); return task; };
// The next part of a file. It goes on exactly where the last one ended; without data it only tells how far it is. busy: what came before is still being written, ask again.
// drop: the page could not read the file any more.
export async function partPut(body: Body): Promise<PutState> {
  const task = find(body.id), one = task.files[body.n as number];
  if (!one) throw new Error(GONE);
  const state = (): PutState => ({ has: one.has, ...(one.now && { now: one.now }), ...(one.why && { why: one.why }), ...(one.work && { busy: true }) });
  const rest = async () => { if (one.work) await Promise.race([one.work, new Promise((done) => { setTimeout(done, WAIT).unref(); })]); return state(); };
  await rest();
  if (one.work || one.now) return state();
  if (body.drop === true) { one.work = finish(task, one, async () => { throw new Error("파일을 읽을 수 없음"); }); return rest(); }
  const data = typeof body.data === "string" ? Buffer.from(body.data, "base64") : undefined;
  if (!data || body.at !== one.has) return state();
  if (data.length > TAKES || one.has + data.length > one.size || (!data.length && one.size)) throw new Error("처리 실패");
  one.has += data.length;
  one.work = finish(task, one, async () => {
    if (!one.sink) {
      const bad = task.goal.bad(one.name);
      if (bad) throw new Error(bad);
      one.sink = await task.goal.open(await folder(task, task.dirs[one.dir], true), one, task.over, body.n as number);
      if (!one.sink) { one.now = "skipped"; return; }
    }
    await one.sink.write(data);
    if (one.has === one.size) { one.now = await one.sink.end(); one.sink = undefined; }
  });
  return rest();
}
// Also after a stop, which ends everything else.
const dropped = async (one: One) => { const { sink } = one; one.sink = undefined; if (sink) await always(() => sink.drop()).catch((e) => console.error("dropped file not cleared", (e as Error).message)); };
const finish = ({ run }: Task, one: One, work: () => Promise<void>) => within(run, async () => {
  await null; // it is under way before it can end
  try { check(); await work(); } catch (e) {
    await dropped(one);
    one.why = word(e);
    one.now = "failed";
    if (!run.abort.signal.aborted) console.error("dropped file not taken", one.why);
  } finally { one.work = undefined; }
});

// The page is ready, has stopped, or was not heard of for too long. What is whole stays, and what is not goes.
export async function endPut(body: Body): Promise<PutEnd> {
  const task = find(body.id), { id, goal, run, files, dirs, until } = task;
  tasks.delete(id);
  clearTimeout(until);
  if (body.stop === true) run.abort.abort();
  await Promise.all(files.map((one) => one.work));
  const whys: string[] = [];
  // Folders with nothing in them too.
  let folders = 0;
  if (body.stop !== true) for (const parts of dirs.slice(1)) await within(run, () => folder(task, parts, true)).then(() => { folders++; }, (e) => { if (!whys.includes(word(e))) whys.push(word(e)); });
  run.abort.abort();
  for (const one of files) await dropped(one);
  await clear(id);
  const count = (now: PutState["now"]) => files.filter((one) => one.now === now).length, its: PutEnd = { done: count("done"), replaced: count("replaced"), skipped: count("skipped"), folders, whys };
  if (its.done || its.replaced || folders) await update((d) => addAct(d, null, its.done || its.replaced ? `파일 탐색기에 끌어다 넣기 ${its.done + its.replaced}개 → ${goal.where}` : `파일 탐색기에 끌어다 넣기 폴더 ${folders}개 → ${goal.where}`)).catch(console.error);
  stale();
  shared.changed?.();
  return its;
}
