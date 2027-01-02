import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { log } from "./log";
import { sendInto, stale } from "./explore";
import { FIXED } from "./fixed";
import { folderName } from "./folder-name";
import { MARKER } from "./status";
import { addAct, dataDir, update } from "./store";
import { CHANGED, markAt, swap } from "./swap";

// Files of a phone on their way into a folder of a permanent store on a disk of this PC. They are no backup files: no card counts them, and nothing here ever deletes one that is whole.
// The bytes come over the home network, see relay-send.ts. Each file lies beside its place under another name until all of it was read again and compared, and only then it gets its own name.
type Wish = { name: string; size: number; at?: number };
type One = Wish & { no?: string; there?: { size: number; at: string }; mark?: string; has: number; now: "takes" | "checks" | "done" | "failed"; why?: string; same?: true; handle?: fs.FileHandle; line: Promise<unknown> }; // same: it was there already, only its time was not
type Batch = { pass: string; owner: string; by: string; to: unknown; dir: string; real: string; title: string; files: One[]; until: NodeJS.Timeout; mirror?: Mirror };
type Mirror = { phone: string; names: Map<string, { name: string; n?: number }>; listed: boolean; line: Promise<unknown> }; // names: by how a disk tells them apart; line: one after the other gets its name
export type SendOffer = { pass: string; title: string; free: number | null; files: { n: number; no?: string; there?: { size: number; at: string } }[] }; // files: only those of which there is something to say
export type SendState = { has: number; now: One["now"]; why?: string };

const batches = new Map<string, Batch>(), notes = path.join(dataDir, "phone-sends");
const LOST = "보내던 파일을 찾을 수 없음", FULL = "용량 부족";
const WORK = /^\.receiving-[\da-f-]{36}-\d+$/;
const workOf = (b: Batch, n: number) => path.join(b.dir, `.receiving-${b.pass}-${n}`);
const plain = (name: string) => name.normalize("NFC").toLowerCase();
const shut = async (one: One) => { const { handle } = one; one.handle = undefined; await handle?.close().catch(() => {}); };
const said = (e: unknown) => { const code = (e as NodeJS.ErrnoException).code; return code === "ENOSPC" ? FULL : code === "EFBIG" ? "이 드라이브에 넣을 수 없는 크기" : code ? `파일을 저장할 수 없음. (${code})` : (e as Error).message; };

function nameNo(name: string) {
  try { if (folderName(name) !== name) throw Error(); } catch { return "파일 이름으로 쓸 수 없음"; }
  return name === MARKER || /^\.(receiving-|backup-dashboard)/i.test(name) ? "백업 대시보드가 쓰는 이름" : "";
}
function wishes(raw: unknown, most = FIXED.sendFiles): Wish[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > most) throw new Error("처리 실패");
  return raw.map((one: unknown) => {
    const [name, size, at] = Array.isArray(one) ? one as unknown[] : [];
    if (typeof name !== "string" || !name || !Number.isSafeInteger(size) || (size as number) < 0 || (at !== undefined && !Number.isSafeInteger(at))) throw new Error("처리 실패");
    return { name, size: size as number, ...(at !== undefined && { at: at as number }) };
  });
}

export async function beginSend({ to, files }: { to: unknown; files: unknown }, owner: string, by: string): Promise<SendOffer> {
  const all = wishes(files), { no, dir, title, isBackup } = await sendInto(to);
  if (no) throw new Error(no);
  if (!(await fs.stat(dir).catch(() => null))?.isDirectory()) throw new Error("폴더를 찾을 수 없음");
  const real = await fs.realpath(dir), names = new Set<string>();
  const its = await Promise.all(all.map(async (wish): Promise<One> => {
    const one: One = { ...wish, has: 0, now: "takes", line: Promise.resolve() }, twice = names.has(plain(wish.name));
    names.add(plain(wish.name));
    const why = nameNo(wish.name) || (twice ? "같은 이름의 파일이 둘 이상" : wish.size > FIXED.sendFile ? `파일 하나에 ${FIXED.sendFile / 1024 ** 3}GB까지 가능` : "");
    if (why) return { ...one, no: why };
    const at = path.join(dir, wish.name), s = await fs.lstat(at).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
    if (!s) return one;
    if (!s.isFile()) return { ...one, no: "같은 이름의 폴더 있음" };
    if (isBackup(at)) return { ...one, no: "같은 이름의 백업 파일 있음" };
    return { ...one, there: { size: s.size, at: s.mtime.toISOString() }, mark: await markAt(at) };
  }));
  const pass = randomUUID(), room = await fs.statfs(dir).catch(() => undefined), free = room?.blocks ? room.bavail * room.bsize : null;
  const batch: Batch = { pass, owner, by, to, dir, real, title, files: its, until: setTimeout(() => void endSend(pass, owner), FIXED.sendWait).unref() };
  await open(batch, its.map((_, n) => workOf(batch, n)));
  return { pass, title, free, files: its.flatMap(({ no, there }, n) => (no || there ? [{ n, ...(no && { no }), ...(there && { there }) }] : [])) };
}

// Noted first, so that a start of this program in the middle of it leaves nothing behind.
async function open(batch: Batch, note: string[] | { dir: string }) {
  await fs.mkdir(notes, { recursive: true });
  await fs.writeFile(path.join(notes, `${batch.pass}.json`), JSON.stringify(note));
  batches.set(batch.pass, batch);
}

// ---- All of a phone, in the folders that it has there ----

// Each phone has a folder of its own, known by a small file in it and not by its name. Files only ever come in: what is gone on the phone stays here, and one that has become another is kept under another name.
const PHONE = ".backup-dashboard-phone.json", SLACK = 2000; // ms that disks tell the same time differently
export function phoneOf(raw: unknown) {
  const { id, name } = (raw ?? {}) as Record<string, unknown>;
  if (typeof id !== "string" || !/^[\w-]{8,100}$/.test(id) || typeof name !== "string") throw new Error("폰 이름을 알 수 없음");
  const wanted = name.replace(/[\\/:*?"<>|\0-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).replace(/[. ]+$/, "").normalize("NFC");
  return { id, name: wanted && !nameNo(wanted) ? wanted : "Phone" };
}
const isOf = async (dir: string, id: string) => {
  try { return (JSON.parse(await fs.readFile(path.join(dir, PHONE), "utf8")) as { phone?: string } | null)?.phone === id; } catch (e) {
    if (e instanceof SyntaxError || ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "")) return false;
    throw e; // a second folder is not made only because the first one could not be read
  }
};
async function folderOf(top: string, { id, name }: ReturnType<typeof phoneOf>) {
  if (await isOf(top, id)) return top;
  for (const one of (await fs.readdir(top, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) if (one.isDirectory() && await isOf(path.join(top, one.name), id)) return path.join(top, one.name);
  for (let i = 1; i < 1000; i++) {
    const dir = path.join(top, i === 1 ? name : `${name} ${i}`);
    try { await fs.mkdir(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code === "EEXIST") continue; throw e; }
    try { await fs.writeFile(path.join(dir, PHONE), JSON.stringify({ phone: id, name }), { flag: "wx" }); } catch (e) { await fs.rmdir(dir).catch(() => {}); throw e; }
    return dir;
  }
  throw new Error("폴더를 만들 수 없음");
}
let making: Promise<unknown> = Promise.resolve();
export async function beginMirror({ to, phone }: { to: unknown; phone: unknown }, owner: string, by: string): Promise<SendOffer & { path: string }> {
  const its = phoneOf(phone), { no, dir: top } = await sendInto(to);
  if (no) throw new Error(no);
  if (!(await fs.stat(top).catch(() => null))?.isDirectory()) throw new Error("폴더를 찾을 수 없음");
  // One that the phone has lost sight of. It starts anew.
  for (const old of [...batches.values()]) if (old.mirror?.phone === its.id) await endSend(old.pass, old.owner);
  const mine = making.then(() => folderOf(top, its));
  making = mine.catch(() => {});
  const dir = await mine.catch((e) => { throw new Error(said(e)); });
  stale();
  const into = await sendInto(dir);
  if (into.no) throw new Error(into.no);
  const pass = randomUUID(), room = await fs.statfs(dir).catch(() => undefined), free = room?.blocks ? room.bavail * room.bsize : null;
  await open({ pass, owner, by, to: dir, dir: into.dir, real: await fs.realpath(dir), title: into.title, files: [], until: setTimeout(() => void endSend(pass, owner), FIXED.sendWait).unref(), mirror: { phone: its.id, names: new Map(), listed: false, line: Promise.resolve() } }, { dir: into.dir });
  return { pass, title: into.title, free, files: [], path: into.dir };
}

function wayNo(name: string) {
  const parts = name.split("/");
  return name.length > 1000 || parts.length > 40 ? "경로가 너무 김" : parts.map(nameNo).find((no) => no) ?? "";
}
// The folder of a file, below that of the phone. Never through a link, which could lead anywhere.
async function laneOf(batch: Batch, name: string, make: boolean) {
  const parts = name.split("/").slice(0, -1), dir = path.join(batch.dir, ...parts);
  let at = batch.dir;
  for (const part of parts) {
    at = path.join(at, part);
    const look = () => fs.lstat(at).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
    let s = await look();
    if (!s) {
      if (!make) return { dir, isBackup: undefined };
      await fs.mkdir(at).catch((e: NodeJS.ErrnoException) => { if (e.code !== "EEXIST") throw e; });
      s = await look();
    }
    if (s?.isSymbolicLink()) throw new Error("링크인 폴더에는 저장 불가");
    if (!s?.isDirectory()) throw new Error("폴더와 같은 이름의 파일 있음");
  }
  if (plain(await fs.realpath(dir)) !== plain(path.join(batch.real, ...parts))) throw new Error(CHANGED);
  const { no, isBackup } = await sendInto(dir);
  if (no) throw new Error(no);
  return { dir, isBackup };
}
// What the phone has. Told is which of it is to be sent, by the number that it has from now on, and what cannot be taken. Of what is here already nothing is said.
export async function listSend(pass: unknown, owner: string, files: unknown): Promise<{ need: [number, number][]; no: [number, string][] }> {
  const batch = batches.get(String(pass)), mirror = batch?.mirror;
  if (!batch || !mirror || batch.owner !== owner) throw new Error(LOST);
  batch.until.refresh();
  const all = wishes(files, FIXED.mirrorFiles).map((one) => ({ ...one, name: one.name.normalize("NFC") })), lanes = new Map<string, ReturnType<typeof laneOf>>();
  const seen = await Promise.all(all.map(async (one): Promise<string | boolean> => {
    const why = wayNo(one.name) || (one.size > FIXED.sendFile ? `파일 하나에 ${FIXED.sendFile / 1024 ** 3}GB까지 가능` : "");
    if (why) return why;
    try {
      const up = path.posix.dirname(one.name), lane = lanes.get(up) ?? laneOf(batch, one.name, false);
      lanes.set(up, lane);
      const { dir, isBackup } = await lane;
      if (!isBackup) return false;
      const at = path.join(dir, path.posix.basename(one.name)), s = await fs.lstat(at).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
      if (!s) return false;
      if (!s.isFile()) return "같은 이름의 폴더 있음";
      if (isBackup(at)) return "같은 이름의 백업 파일 있음";
      return s.size === one.size && (!one.at || Math.abs(s.mtimeMs - one.at) <= SLACK);
    } catch (e) { return said(e); }
  }));
  if (!batches.has(batch.pass)) throw new Error(LOST);
  const need: [number, number][] = [], no: [number, string][] = [];
  mirror.listed = true;
  all.forEach((one, i) => {
    const here = seen[i], id = plain(one.name), was = mirror.names.get(id), before = was?.n === undefined ? undefined : batch.files[was.n];
    if (typeof here === "string") no.push([i, here]);
    else if (was && was.name !== one.name) no.push([i, "같은 이름의 파일이 둘 이상"]);
    else if (here) { if (!was) mirror.names.set(id, { name: one.name }); }
    // The phone asks again when it did not hear the answer.
    else if (before && before.size === one.size && before.at === one.at && (before.now === "takes" || before.now === "checks")) need.push([i, was!.n!]);
    else if (batch.files.length >= FIXED.mirrorAll) no.push([i, `한 번에 ${FIXED.mirrorAll}개까지 가능`]);
    else {
      const n = batch.files.push({ ...one, has: 0, now: "takes", line: Promise.resolve() }) - 1;
      mirror.names.set(id, { name: one.name, n });
      need.push([i, n]);
    }
  });
  return { need, no };
}

async function sumOf(batch: Batch, file: string) {
  const hash = createHash("sha256"), handle = await fs.open(file, "r");
  try { for await (const chunk of handle.createReadStream({ autoClose: false })) { hash.update(chunk as Buffer); batch.until.refresh(); } } finally { await handle.close(); }
  return hash.digest("hex");
}
// The name that the one before gets: with the time of its last change.
async function keptOf(target: string) {
  const at = (await fs.lstat(target)).mtime, two = (n: number) => String(n).padStart(2, "0"), { dir, name, ext } = path.parse(target);
  const when = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}${two(at.getMinutes())}`;
  for (let i = 1; i < 1000; i++) {
    const kept = path.join(dir, `${name.slice(0, 200)} (${when}${i === 1 ? "" : ` ${i}`})${ext}`);
    if (!await markAt(kept)) return kept;
  }
  throw new Error("같은 이름의 파일이 이미 있음");
}
async function settle(batch: Batch, one: One, work: string, target: string, sum: string) {
  const mark = await markAt(target);
  if (!mark) return place(work, target);
  const s = await fs.lstat(target);
  if (!s.isFile()) throw new Error("같은 이름의 폴더 있음");
  if (s.size === one.size && await sumOf(batch, target) === sum) {
    if (one.at) await fs.utimes(target, new Date(), new Date(one.at)).catch(() => {});
    await fs.rm(work, { force: true });
    one.same = true;
    return;
  }
  const kept = await keptOf(target);
  if (await markAt(target) !== mark) throw new Error(CHANGED);
  await fs.rename(target, kept);
  try { await place(work, target); } catch (e) { if (!await markAt(target)) await fs.rename(kept, target); throw e; }
}
// ---- One file ----

function pick(pass: unknown, owner: string, n?: unknown) {
  const batch = batches.get(String(pass));
  if (!batch || batch.owner !== owner) throw new Error(LOST);
  batch.until.refresh();
  const one = batch.files[n as number];
  if (!one || one.no) throw new Error(LOST);
  return { batch, one };
}
export function sendState(pass: unknown, owner: string, n: unknown): SendState {
  const { has, now, why } = pick(pass, owner, n).one;
  return { has, now, ...(why && { why }) };
}

// The next bytes. Each goes on exactly where the last one ended.
export async function sendPiece(pass: unknown, owner: string, n: unknown, at: unknown, data: Buffer): Promise<SendState> {
  const { batch, one } = pick(pass, owner, n);
  const work = async () => {
    if (!batches.has(batch.pass)) throw new Error(LOST);
    if (one.now !== "takes" || at !== one.has || one.has + data.length > one.size) throw new Error("잘못된 위치");
    try {
      one.handle ??= await fs.open(workOf(batch, Number(n)), one.has ? "r+" : "w+");
      for (let done = 0; done < data.length;) {
        const { bytesWritten } = await one.handle.write(data, done, data.length - done, one.has);
        if (!bytesWritten) throw new Error(FULL);
        done += bytesWritten;
        one.has += bytesWritten;
      }
    } catch (e) {
      await shut(one);
      await fs.rm(workOf(batch, Number(n)), { force: true }).catch(() => {});
      Object.assign(one, { now: "failed", why: said(e) });
      throw new Error(one.why);
    }
    return { has: one.has, now: one.now };
  };
  const next = one.line.then(work);
  one.line = next.catch(() => {});
  return next;
}

async function complete(batch: Batch, n: number, sum: string, over: boolean) {
  const one = batch.files[n], work = workOf(batch, n);
  one.handle ??= await fs.open(work, one.has ? "r+" : "w+");
  await one.handle.sync();
  if ((await one.handle.stat()).size !== one.size) throw new Error("받은 파일이 원본과 다름");
  const hash = createHash("sha256"), buffer = Buffer.allocUnsafe(1024 * 1024);
  for (let from = 0; from < one.size;) {
    const { bytesRead } = await one.handle.read(buffer, 0, buffer.length, from);
    if (!bytesRead) break;
    hash.update(buffer.subarray(0, bytesRead));
    from += bytesRead;
    batch.until.refresh();
    if (!batches.has(batch.pass)) throw new Error(LOST);
  }
  if (hash.digest("hex") !== sum) throw new Error("받은 파일이 원본과 다름");
  if (one.at) await one.handle.utimes(new Date(), new Date(one.at)).catch(() => {});
  await shut(one);
  // The folder may have become something else meanwhile.
  const now = await sendInto(batch.to);
  if (now.no || now.dir !== batch.dir || await fs.realpath(batch.dir) !== batch.real) throw new Error(now.no || CHANGED);
  const lane = batch.mirror ? await laneOf(batch, one.name, true) : now, target = path.join(lane.dir, path.posix.basename(one.name));
  if (lane.isBackup?.(target)) throw new Error(CHANGED);
  if (batch.mirror) {
    const mine = batch.mirror.line.then(() => settle(batch, one, work, target, sum));
    batch.mirror.line = mine.catch(() => {});
    return mine;
  }
  if (over && one.mark) return swap(work, target, one.mark);
  await place(work, target);
}
// Never over another one. Where a disk knows no second name for a file, it is looked at just before.
async function place(work: string, target: string) {
  try { await fs.link(work, target); await fs.rm(work, { force: true }).catch(() => {}); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST" || await markAt(target)) throw new Error("같은 이름의 파일이 이미 있음");
    await fs.rename(work, target);
  }
}

// All of it has come. Large ones take a while to be read again: how far it is tells sendState().
export function finishSend(pass: unknown, owner: string, n: unknown, sum: unknown, over: boolean): SendState {
  const { batch, one } = pick(pass, owner, n);
  if (one.now !== "takes") return { has: one.has, now: one.now, ...(one.why && { why: one.why }) };
  if (one.has !== one.size || typeof sum !== "string" || !/^[\da-f]{64}$/.test(sum)) throw new Error("잘못된 위치");
  one.now = "checks";
  one.line = one.line.then(() => complete(batch, Number(n), sum, over)).then(() => { one.now = "done"; if (!batch.mirror) stale(); }, async (e) => {
    await shut(one);
    await fs.rm(workOf(batch, Number(n)), { force: true }).catch(() => {});
    one.why = said(e);
    one.now = "failed";
  });
  return { has: one.has, now: one.now };
}

// The phone is ready, has stopped, or was not heard of for too long. What is whole stays, and what is not goes.
export async function endSend(pass: unknown, owner: string) {
  const batch = batches.get(String(pass));
  if (!batch || batch.owner !== owner) return {};
  batches.delete(batch.pass);
  clearTimeout(batch.until);
  await Promise.all(batch.files.map(async (one) => { await one.line; await shut(one); }));
  await clear(batch.pass);
  const { mirror } = batch, done = batch.files.filter((one) => one.now === "done" && !one.same), failed = batch.files.filter((one, n) => one.now === "failed" && (!mirror || mirror.names.get(plain(one.name))?.n === n)).length, size = done.reduce((sum, one) => sum + one.size, 0);
  if (done.length || failed || mirror?.listed) {
    stale();
    log(`files of a phone: ${done.length} taken, ${failed} failed`);
    await update((d) => addAct(d, null, `${mirror ? "폰 백업, 새 파일" : "폰 파일 받음"} ${done.length}개${failed ? `, 실패 ${failed}개` : ""}`, failed ? "failed" : "ok", batch.by, { kind: "copy", facts: [["영구 저장소", batch.title]], size })).catch(console.error);
  }
  return {};
}

async function clear(pass: string) {
  const note = path.join(notes, `${pass}.json`);
  try {
    const its = JSON.parse(await fs.readFile(note, "utf8")) as string[] | { dir: string };
    // A disk that is away is looked at the next time, here and below.
    const names = Array.isArray(its) ? [] : await fs.readdir(its.dir).catch(() => undefined);
    if (!names) return;
    for (const work of Array.isArray(its) ? its : names.filter((name) => name.startsWith(`.receiving-${pass}-`)).map((name) => path.join(its.dir, name))) {
      if (!WORK.test(path.basename(work))) continue;
      if (!(await fs.stat(path.dirname(work)).catch(() => null))) return;
      await fs.rm(work, { force: true, maxRetries: 3 });
    }
    await fs.rm(note, { force: true });
  } catch (e) { console.error("files of a phone not cleared", (e as Error).message); }
}
export async function settleSends() {
  for (const name of await fs.readdir(notes).catch(() => [])) if (name.endsWith(".json") && !batches.has(name.slice(0, -5))) await clear(name.slice(0, -5));
}
