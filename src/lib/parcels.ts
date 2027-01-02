import { claimGuest } from "./archive-own";
import { PAGE } from "./pages";
import { storePath } from "./store-path";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import os from "node:os";
import { dropUnfinished as unsent, list, place, saveZipToBucket } from "./bucket";
import { saveFolderToBucket } from "./bucket-folder";
import { always, check, clean, newRun, type Run, within } from "./cancel";
import { sameCopy } from "./copy-identity";
import { allStores, ownStore, titled } from "./depot-place";
import { leave as leaveHere } from "./disks";
import { pickUp } from "./disk-moves";
import { sameAs } from "./copies";
import { type Bit, itself, locate, type Located } from "./download";
import { dropUnfinished as unsentDrive, saveToDrive } from "./drive";
import { roomIn, saveFolderToDrive } from "./drive-folder";
import { arrive, KEEPS, lookAt, markMove, noteOf, refuseLocked } from "./file-marks";
import { FIXED } from "./fixed";
import { addGuest, cloudJob, dropGuest, fateOf, freeIn, GUEST, locateGuest, pathOf, removeUpload, rootOf } from "./guests";
import { type Envelope, envelopeFor, isEnvelope, lockedSize, lockZip, plainOf, plainSize } from "./lock";
import { log, mask } from "./log";
import { folderFor, placesOf } from "./places";
import { fold, windows } from "./platform";
import { lookAgain } from "./room";
import { alarm } from "./clock";
import { cloudName, gb, isLocked, isZip, plainName } from "./steps";
import { dataDir, read, shared, tempHome, update } from "./store";
import { CHANGED, identity, markAt, settleSwaps, swap } from "./swap";
import type { Depot, Guest, JobType, Look } from "./types";
import { driveFolderId, lacking } from "./validate";

// One backup file on its way out of this PC, or into a copy store of it. Who asks for the pieces and hands them over is ship.ts, on this PC or on the one that looks after it: nothing is sent from here by itself.
// All files of a backup are taken as one long row of bytes, in the order of their list. A piece is a stretch of it, and one that is lost on the way is simply asked for again.
export const PIECE = 2 * 1024 * 1024; // as text it still goes into one message between two PCs
const LEGACY = 256; // older hubs advance by this many names
export type Name = [at: string, size: number]; // size: -1 for a folder that is empty
export type Offer = { pass: string; name: string; folder: boolean; count: number; bytes: number; made?: string; mark?: string; look?: Look; lock?: Partial<Envelope>; job: { id: string; name: string; type: JobType; pc: string } }; // look: what goes along with it, see file-marks.ts; lock: into a cloud it goes locked with this. Empty: with a password that is not there
export type Accept = Omit<Offer, "pass"> & { depot: string };
// Backups come first: no piece is read or written while one runs or waits here.
export const busy = () => [...shared.runs.values()].some((run) => run.begun || !shared.reserved);
const WAIT = { wait: true as const };

// ---- Out of here

type Out = Offer & { moving: boolean; from: string; files: (Name & { length: 2 })[]; starts: number[]; bits: (Bit | undefined)[]; used: number; line: Promise<unknown>; stream?: { of: number; pos: number; it: AsyncIterator<Buffer>; from: Readable; rest: Buffer }; last?: { at: number; data: Buffer }; handle?: { of: number; file: fs.FileHandle } };
const outs = new Map<string, Out>();
const shut = async (one: Out) => {
  const { stream, handle } = one;
  one.stream = one.handle = undefined;
  if (stream) {
    stream.from.destroy();
    await finished(stream.from, { cleanup: true }).catch(() => {});
  }
  await handle?.file.close().catch(() => {});
};
const outOf = (pass: string) => { const one = outs.get(pass); if (!one) throw new Error(LOST); one.used = Date.now(); return one; };
export const LOST = "보내던 백업 파일을 찾을 수 없음"; // this PC was started again: it can be offered once more

export async function offer({ job: id, from, name, lock }: { job: string; from: string; name: string; lock?: boolean }, gone: boolean): Promise<Offer> {
  if (shared.active.has(id)) throw new Error("백업 중. 끝난 뒤 가능");
  const its = from.startsWith(GUEST) ? await locateGuest(from).then(({ one, found }) => ({ job: one.job, made: one.made, found })) : await pickUp(id, from, name, gone);
  const { found, made } = its;
  if (its.job.id !== id || !found || found.name !== name) throw new Error("백업 파일이 저장 위치에 없음");
  const locked = lock && !found.folder && isZip(name) && !isLocked(name) ? await envelopeFor(id) : undefined;
  // One file, maybe in parts: they become one again.
  const all = found.folder ? found.files.filter(({ name }) => name && name !== "/").sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : [];
  const files = found.folder ? all.map(({ name: at, bit }): Name => [at.replace(/\\/g, "/").replace(/\/$/, ""), bit ? bit.size : -1]) : found.files.flatMap(({ bit }) => (bit ? [["", bit.size] as Name] : []));
  const bits = found.folder ? all.map(({ bit }) => bit) : found.files.flatMap(({ bit }) => bit ?? []);
  const mark = await itself(found).catch(() => undefined); // without it what is there already stays unmoved
  let bytes = 0;
  const starts = files.map(([, size]) => { const at = bytes; bytes += Math.max(0, size); return at; });
  const pass = randomUUID(), marks = lookAt(await read(), { job: id, place: from, name }), look: Look = { note: marks.note, ...(gone && { lock: marks.lock }) };
  const out: Out = { moving: gone, pass, name, folder: found.folder, count: files.length, bytes, made, mark, ...((look.note || look.lock) && { look }), job: { id: its.job.id, name: its.job.name, type: its.job.type, pc: "pc" in its.job && from.startsWith(GUEST) ? String(its.job.pc) : os.hostname() }, from, files, starts, bits, used: Date.now(), line: Promise.resolve() };
  outs.set(pass, out);
  tidyLater();
  return { ...told(out), ...(locked && { lock: locked }) };
}
const told = ({ pass, name, folder, count, bytes, made, mark, look, job }: Out): Offer => ({ pass, name, folder, count, bytes, made, mark, ...(look && { look }), job });
export const namesOf = (pass: string, from: number, legacy = false) => ({ files: outOf(pass).files.slice(from, from + (legacy ? LEGACY : PAGE)) });

// Which file a byte is in.
function fileAt(starts: number[], files: Name[], at: number) {
  let low = 0, high = starts.length - 1;
  while (low < high) { const mid = (low + high + 1) >> 1; if (starts[mid] <= at) low = mid; else high = mid - 1; }
  while (low < files.length && starts[low] + Math.max(0, files[low][1]) <= at) low++;
  return low;
}

async function some(one: Out, of: number, from: number, most: number): Promise<Buffer> {
  const bit = one.bits[of]!;
  if (bit.at) {
    if (one.handle?.of !== of) { await shut(one); one.handle = { of, file: await fs.open(bit.at, "r") }; }
    const data = Buffer.allocUnsafe(most), { bytesRead } = await one.handle.file.read(data, 0, most, from);
    return data.subarray(0, bytesRead);
  }
  // From a cloud it comes one byte after the other: the same answer goes on as long as nothing is asked for twice.
  if (!one.stream || one.stream.of !== of || one.stream.pos !== from) {
    await shut(one);
    const stream = await bit.open(from);
    one.stream = { of, pos: from, from: stream, it: (stream as AsyncIterable<Buffer>)[Symbol.asyncIterator](), rest: Buffer.alloc(0) };
    stream.on("error", () => {});
    if (!outs.has(one.pass)) throw new Error(LOST);
  }
  const its = one.stream;
  if (!its.rest.length) { const { value, done } = await its.it.next(); its.rest = done ? Buffer.alloc(0) : value; }
  const data = its.rest.subarray(0, most);
  its.rest = its.rest.subarray(data.length);
  its.pos += data.length;
  return data;
}

export function readPiece(pass: string, at: number): Promise<{ data: Buffer } | typeof WAIT> {
  const one = outs.get(pass), next = one ? one.line.then(() => take(pass, at)) : take(pass, at); // one that was asked again waits for the first
  if (one) one.line = next.catch(() => {});
  return next;
}
async function take(pass: string, at: number): Promise<{ data: Buffer } | typeof WAIT> {
  const one = outOf(pass);
  if (!Number.isInteger(at) || at < 0 || at > one.bytes) throw new Error("잘못된 위치");
  if (one.last?.at === at) return { data: one.last.data }; // the answer was lost
  if (busy()) { await shut(one); return WAIT; }
  const parts: Buffer[] = [], end = Math.min(one.bytes, at + PIECE);
  try {
    for (let now = at; now < end; ) {
      const of = fileAt(one.starts, one.files, now), from = now - one.starts[of], left = Math.min(end - now, one.files[of][1] - from);
      let data = await some(one, of, from, left).catch(async (e) => { if (!outs.has(pass) || one.bits[of]!.at) throw e; await shut(one); return some(one, of, from, left); }); // a line to a cloud that broke off is taken up again
      if (!data.length && outs.has(pass) && !one.bits[of]!.at) { await shut(one); data = await some(one, of, from, left); }
      if (!data.length) throw new Error("백업 파일을 끝까지 읽지 못함");
      parts.push(data);
      now += data.length;
    }
  } catch (e) {
    await shut(one);
    throw e;
  }
  const data = Buffer.concat(parts);
  one.last = { at, data };
  return { data };
}

// The original goes, once the other side has compared all of it. By then a backup may have begun: then it is asked again.
export async function leave({ pass, job, from, name }: { pass: string; job: string; from: string; name: string }): Promise<{ bytes: number } | typeof WAIT> {
  if (busy() || shared.active.has(job)) return WAIT;
  const one = outOf(pass);
  if (!one.moving || one.job.id !== job || one.from !== from || one.name !== name) throw new Error("없는 백업 파일");
  await closeOut(pass);
  return { bytes: await markMove({ job, place: from, name }, undefined, true, () => (from.startsWith(GUEST) ? dropGuest(from) : leaveHere(job, from, name))) };
}
export async function closeOut(pass: string) {
  const one = outs.get(pass);
  outs.delete(pass);
  if (one) {
    one.stream?.from.destroy();
    await one.line; // a read ahead may still be opening its file
    await shut(one);
  }
}

// ---- Into here

type Step = { step: "takes" | "checks" | "sends" | "done" | "failed"; share: number; why?: string };
// What has to outlast a start of this program lies beside the settings, so that it can go on. same: nothing comes, only what is there already is compared.
// over: the mark of what is there and may be overwritten, whatever is in it.
// lost: the id of one that was there no more.
// lock: it is locked with this before it goes up, and is called `stored` there.
type Slip = Accept & { stored?: string; same?: true; lost?: string; previous?: string; over?: string; pass: string; root: string; sub: string; address?: string; work: string; files: Name[]; quiet?: true };
type In = Slip & { starts: number[]; used: number; now: Step; run?: Run; line: Promise<unknown>; handle?: { of: number; file: fs.FileHandle }; dirs: Set<string> };
const ins = new Map<string, In>();
export const sendingCard = (id: string) => [...outs.values()].some((out) => out.job.id === id)
  || [...ins.values()].some((one) => one.job.id === id && !["failed", "done"].includes(one.now.step));
const slips = path.join(dataDir, "parcels");
const slipOf = (pass: string) => path.join(slips, `${pass}.json`);
const PASS = /^[\da-f-]{36}$/;

const startsOf = (files: Name[]) => { let sum = 0; return files.map(([, size]) => { const at = sum; sum += Math.max(0, size); return at; }); };
const wake = (slip: Slip): In => ({ ...slip, starts: startsOf(slip.files), used: Date.now(), now: { step: "takes", share: 0 }, line: Promise.resolve(), dirs: new Set() });
async function into(pass: string): Promise<In> {
  if (!PASS.test(pass)) throw new Error("없는 전송");
  const known = ins.get(pass);
  if (known) { known.used = Date.now(); return known; }
  const slip = await fs.readFile(slipOf(pass), "utf8").then((text) => JSON.parse(text) as Slip, () => null);
  if (!slip) throw new Error("없는 전송");
  const one = ins.get(pass) ?? wake(slip);
  ins.set(pass, one);
  return one;
}
const save = async ({ look, lock, stored, same, lost, previous, over, pass, depot, name, folder, count, bytes, made, job, root, sub, address, work, files }: In) => {
  await fs.mkdir(slips, { recursive: true });
  await fs.writeFile(`${slipOf(pass)}.tmp`, JSON.stringify({ look, lock, stored, same, lost, previous, over, pass, depot, name, folder, count, bytes, made, job, root, sub, address, work, files } satisfies Slip));
  await fs.rename(`${slipOf(pass)}.tmp`, slipOf(pass));
};

const BAD = windows ? /[<>:"|?*\\\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i : /[\x00\\]/;
// Never anywhere but below the folder it is for.
function proper(at: string) {
  const parts = at.split("/");
  if (!at || at.length > 4000 || parts.some((p) => !p || p === "." || p === "..")) throw new Error(`올바르지 않은 파일 이름: ${at}`);
  if (parts.some((p) => BAD.test(p))) throw new Error(`이 PC에서 쓸 수 없는 파일 이름: ${at}`);
  return at;
}
const isText = (what: unknown, most = 300): what is string => typeof what === "string" && what.length > 0 && what.length <= most;

// The one that lies there under this name. In a cloud it can have been locked on its way.
const twins = (all: Guest[], depot: Depot, name: string) => all.filter((g) => g.name === name || (!!depot.drive && !g.folder && g.name !== name && plainName(g.name) === name));
const sizeAs = (one: Guest, name: string) => (isLocked(one.name) && !isLocked(name) ? plainSize(one.bytes) : one.bytes);
// What names the very file that lies there now, so that no other is overwritten than the one somebody saw.
const markOf = async (depot: Depot, one: Guest) => `${one.id} ${depot.drive ? one.set ?? "" : await markAt(pathOf(depot, one))}`;
// What lies in that store under this name, for the question whether it is overwritten. `itself`: which file it really is, to compare with the one that would be sent.
export type There = { there: { bytes: number; at?: string; mark: string } | null; itself?: string };
export async function there({ depot: id, job, name }: { depot: string; job: string; name: string }): Promise<There> {
  const data = await read(), depot = allStores(data).find((d) => d.id === id && d.copy && ownStore(d, job));
  if (!depot) throw new Error("없는 영구 저장소");
  await settleSwaps();
  const [one] = twins((data.guests ?? []).filter((g) => g.root === rootOf(depot) && g.job.id === job), depot, name);
  const { found } = one ? await locateGuest(GUEST + one.id).catch((e: Error) => { if (e.message === "백업 파일이 저장 위치에 없음") return { found: undefined }; throw e; }) : {};
  return one && found ? { there: { bytes: sizeAs(one, name), at: one.made ?? one.came, mark: await markOf(depot, one) }, itself: await itself(found) } : { there: null };
}

// `quiet`: asked by ship.ts here, which tells of it itself. `same`: for a move, whose original may go when what is there already is the same to the last byte.
export async function accept(body: Accept, { quiet, overwrite, same, over }: { quiet?: true; overwrite?: boolean; same?: boolean; over?: string } = {}): Promise<{ pass: string; cloud: boolean; title: string; replaced?: boolean; same?: boolean; locked?: boolean }> {
  const { depot: id, name, folder, count, bytes, made, job } = body, data = await read(), { guests = [] } = data, depots = allStores(data);
  const depot = depots.find((d) => d.id === id && d.copy && ownStore(d, job?.id));
  if (!depot) throw new Error("없는 영구 저장소");
  if (lacking(depot)) throw new Error(`"${titled(depots, depot)}" 사용 불가. ${lacking(depot)}`);
  if (!isText(name) || proper(name).includes("/") || !isText(job?.id, 60) || !/^[\w-]+$/.test(job.id) || !isText(job.name) || !isText(job.type, 30) || typeof job.pc !== "string" || !Number.isInteger(count) || count < 0 || !Number.isSafeInteger(bytes) || bytes < 0 || (made !== undefined && Number.isNaN(Date.parse(made)))) throw new Error("백업 파일 정보가 올바르지 않음");
  const look: Look = { ...(body.look?.note && { note: noteOf(body.look.note) }), ...(body.look?.lock === true && { lock: true }) };
  const root = rootOf(depot), mine = guests.filter((g) => g.root === root), pass = randomUUID();
  const lock = depot.drive && !folder && isZip(name) && !isLocked(name) ? body.lock : undefined, stored = lock ? `${name}.age` : name, goes = lock ? lockedSize(bytes) : bytes;
  const named = twins(mine.filter((g) => g.job.id === job.id), depot, name);
  const known = named.find((g) => over?.startsWith(`${g.id} `)) ?? named.find((g) => g.name === stored) ?? named[0];
  // The list alone does not tell that it is still there, and as it was brought.
  const fate = known && !over ? await fateOf(depot, known) : undefined, lost = fate === "lost" ? known!.id : undefined, existing = lost ? undefined : known;
  const compares = same || fate === "changed";
  if (existing && (over || overwrite)) await refuseLocked({ job: job.id, place: GUEST + existing.id, name: existing.name }, KEEPS);
  if (over) {
    if (!existing || await markOf(depot, existing) !== over) throw new Error(CHANGED);
    const { found } = await locateGuest(GUEST + existing.id);
    if (!found) throw new Error(CHANGED);
    if (!body.mark) throw new Error("원본과 다른 파일인지 확인할 수 없음");
    if (await itself(found) === body.mark) throw new Error("이미 그 저장소에 있음");
  } else if (existing) {
    if (existing.folder !== folder || !sameCopy({ bytes: sizeAs(existing, name), made: existing.made }, { bytes, made })) throw new Error("같은 이름의 다른 파일");
    await claimGuest(job.id, existing.id);
    if (!overwrite && (!compares || !body.mark)) throw new Error("이미 그 저장소에 있음");
    const { found } = compares && body.mark ? await locateGuest(GUEST + existing.id) : {};
    if (found && await itself(found) === body.mark) throw new Error("이미 그 저장소에 있음");
    if (overwrite && (!depot.drive || !existing.set || !made || existing.made !== made || existing.job.pc !== job.pc)) throw new Error("이 프로그램이 만든 사본인지 확인 불가");
  }
  if ([...ins.values()].some((o) => o.root === root && o.job.id === job.id && o.name === name && !["failed", "done"].includes(o.now.step))) throw new Error("이미 그 저장소로 보내는 중");
  if (existing && !overwrite && !over) {
    const one = wake({ look, same: true, previous: existing.id, pass, depot: id, name, folder, count, bytes, made, job: { id: job.id, name: job.name, type: job.type, pc: job.pc }, root, sub: existing.sub, work: path.join(tempHome, `ship-${pass}`, name), files: [], ...(quiet && { quiet }) });
    ins.set(pass, one);
    tidyLater();
    await save(one);
    return { pass, same: true, cloud: false, title: titled(depots, depot) };
  }
  if (lock && !isEnvelope(lock)) throw new Error("클라우드 백업 암호 필요");
  // A folder of its own, with the name of its PC, so that it is never mixed up with a backup of this one.
  const beside = !!over && !depot.drive; // it takes the place of the one there, with its name
  const tail = depot.drive && data.cardClouds?.find((s) => s.link === id && s.owner === job.id)?.tail;
  const last = mine.find((g) => g.job.id === job.id);
  let sub = beside ? existing!.sub : tail?.sub ?? last?.sub, address = tail ? tail.address : last?.address;
  if (!sub) {
    const base = proper(folderFor({ id: job.id, name: job.pc ? `${job.name} (${job.pc})` : job.name })), taken = new Set(mine.map((g) => fold(g.sub.split("/")[0]).toLowerCase()));
    const sameRoot = new Set(depots.filter((d) => rootOf(d) === root).map((d) => d.id));
    const links = [...data.jobs, ...data.trash?.map((t) => t.job) ?? []].flatMap((j) => [...placesOf(j), ...j.stores ?? []].map((p) => p.depot));
    for (const link of [...links, ...data.cardClouds?.map((s) => s.tail) ?? []]) {
      if (link && sameRoot.has(link.id)) for (const p of [link, ...link.previous ?? []]) taken.add(fold(p.sub.split("/")[0]).toLowerCase());
    }
    for (let n = 1; !sub; n++) {
      const next = n === 1 ? base : `${base} ${n}`;
      if (!taken.has(fold(next).toLowerCase()) && (depot.drive || !(await fs.stat(path.join(depot.dest, next)).catch(() => null)))) sub = next;
    }
  }
  const pending = [...ins.values()].filter((o) => o.now.step === "takes" && !o.same).reduce((n, o) => n + o.bytes + (o.lock ? lockedSize(o.bytes) : 0), 0);
  const enough = (free: number | null, need: number) => { if (free !== null && free < need) throw new Error(`빈 용량이 모자람. 약 ${gb(need)} 필요, 남은 용량 ${gb(free)}`); };
  const freeAt = async (dir: string) => { const { bavail, bsize } = await fs.statfs(dir); return bavail * bsize; };
  let work: string;
  if (!depot.drive) {
    if (!(await fs.stat(depot.dest).catch(() => null))?.isDirectory()) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    enough(await freeAt(depot.dest), bytes + pending);
    if (sub.includes("/")) await storePath(depot.dest, sub, true);
    const target = pathOf(depot, { sub, name });
    if (!beside && await fs.stat(target).catch(() => null)) throw new Error("같은 이름의 파일이 이미 있음");
    work = path.join(path.dirname(target), `.receiving-${pass}`);
    await fs.mkdir(path.dirname(target), { recursive: true });
    // Not out of it through a link that somebody put there.
    const [real, top] = await Promise.all([fs.realpath(path.dirname(target)), fs.realpath(depot.dest)]);
    if (real !== path.join(top, sub)) throw new Error("영구 저장소 밖의 폴더");

  } else {
    // Upload into a separate namespace. Only the verified set becomes visible.
    if (known) { sub = "copy-" + pass; address = undefined; }
    const destination = cloudJob(depot, { id: pass, sub, folder });
    enough(await freeIn(destination), goes + [...ins.values()].filter((o) => !o.same && o.root === root && !["done", "failed"].includes(o.now.step)).reduce((n, o) => n + o.bytes, 0));
    if (destination.drive?.s3) {
      const prefix = place(destination, { name: stored, folder });
      const existing = await list(destination.drive.s3, prefix);
      if (existing.some(({ key }) => folder || /^(\.\d{3})?$/.test(key.slice(prefix.length)))) throw new Error("같은 이름의 파일이 이미 있음");
    }
    work = path.join(tempHome, `ship-${pass}`, name);
    await fs.mkdir(tempHome, { recursive: true });
    enough(await freeAt(tempHome), bytes + (lock ? goes : 0) + pending);
    await fs.mkdir(path.dirname(work));
    if (!depot.drive.s3) address ??= await roomIn(cloudJob(depot, { id: "ship", sub: "", folder }), driveFolderId(depot.drive.folder), known ? pass : job.id, sub);
  }
  const one = wake({ look, previous: existing?.id, ...(lost && { lost }), ...(over && { over }), ...(lock && { lock, stored }), pass, depot: id, name, folder, count, bytes, made, job: { id: job.id, name: job.name, type: job.type, pc: job.pc }, root, sub, address, work, files: [], ...(quiet && { quiet }) });
  ins.set(pass, one);
  tidyLater();
  await save(one);
  return { pass, ...(lock && { locked: true }), replaced: !!existing, cloud: !!depot.drive, title: titled(depots, depot) };
}

// The list of its files, a page at a time. `at`: how many came before, so that a page that is sent twice counts once.
export async function takeNames(pass: string, at: number, files: Name[]) {
  const one = await into(pass);
  if (one.now.step !== "takes" || !Number.isSafeInteger(at) || at < 0 || at > one.files.length || !Array.isArray(files) || files.length > LEGACY) throw new Error("파일 목록이 어긋남");
  for (const [name, size] of files) if (!Number.isInteger(size) || size < -1 || (one.folder ? !proper(String(name)) : name !== "")) throw new Error("파일 목록이 올바르지 않음");
  one.files = [...one.files.slice(0, at), ...files.map(([name, size]): Name => [name, size])];
  if (one.files.length > one.count) throw new Error("파일 목록이 어긋남");
  if (one.files.length === one.count) {
    one.starts = startsOf(one.files);
    if (one.files.reduce((n, [, size]) => n + Math.max(0, size), 0) !== one.bytes) throw new Error("파일 목록이 어긋남");
    if (one.folder && new Set(one.files.map(([name]) => fold(name))).size !== one.count) throw new Error("이 PC에서 구분할 수 없는 같은 이름의 파일이 있음");
  }
  await save(one);
  return {};
}

const fileIn = (one: In, of: number) => (one.folder ? path.join(one.work, one.files[of][0]) : one.work);
const closeIn = async (one: In) => { const { handle } = one; one.handle = undefined; await handle?.file.close().catch(() => {}); };
async function openIn(one: In, of: number) {
  if (one.handle?.of === of) return one.handle.file;
  await closeIn(one);
  const at = fileIn(one, of), dir = path.dirname(at);
  if (!one.dirs.has(dir)) { await fs.mkdir(dir, { recursive: true }); one.dirs.add(dir); }
  const file = await fs.open(at, "r+").catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; return fs.open(at, "w+"); });
  one.handle = { of, file };
  return file;
}
// One file in parts is written as one: all of its parts lie one behind the other.
export function writePiece(pass: string, at: number, data: Buffer): Promise<{ has: number } | typeof WAIT> {
  const work = async () => {
    const one = await into(pass);
    if (one.now.step !== "takes") throw new Error("이미 끝난 전송");
    if (one.files.length !== one.count || !Number.isInteger(at) || at < 0 || at + data.length > one.bytes) throw new Error("잘못된 위치");
    if (busy()) { await closeIn(one); return WAIT; }
    for (let done = 0; done < data.length; ) {
      const now = at + done, of = one.folder ? fileAt(one.starts, one.files, now) : 0, from = one.folder ? now - one.starts[of] : now, most = one.folder ? one.files[of][1] - from : data.length;
      const { bytesWritten } = await (await openIn(one, of)).write(data, done, Math.min(most, data.length - done), from);
      if (!bytesWritten) throw new Error("빈 용량이 모자람");
      done += bytesWritten;
    }
    one.used = Date.now();
    return { has: at + data.length };
  };
  const known = ins.get(pass);
  if (!known) return into(pass).then(() => writePiece(pass, at, data));
  const next = known.line.then(work).catch(async (error) => { await closeIn(known); throw error; });
  known.line = next.catch(() => {});
  return next;
}

// All of it has come: it is read again from the disk and compared with what was sent, and only then it gets its name, or goes into the cloud.
export async function finish(pass: string, sum: string) {
  const one = await into(pass);
  if (one.now.step !== "takes") return {}; // asked twice
  if (!/^[\da-f]{64}$/.test(sum)) throw new Error("검사 값이 올바르지 않음");
  if (one.files.length !== one.count) throw new Error("파일 목록이 어긋남");
  one.now = { step: "checks", share: 0 };
  const run = newRun();
  one.run = run;
  one.line = one.line.then(() => within(run, () => complete(one, sum, run))).then(async () => { one.now = { step: "done", share: 1 }; await fs.rm(slipOf(pass), { force: true }).catch(console.error); }, async (e: Error) => {
    console.error("backup file not taken", one.name, mask(e.message));
    await tidy(one).catch(console.error);
    one.now = { step: "failed", share: 0, why: (e as NodeJS.ErrnoException).code === "ENOSPC" ? "빈 용량이 모자람" : mask(e.message) };
  }).finally(() => { one.used = Date.now(); lookAgain(); shared.changed?.(); });
  return {};
}
// Whether what lies there is the same as what was sent, to the last byte: read anew, with all parts of a split zip.
async function isSame(one: Pick<In, "folder" | "files" | "bytes" | "used">, there: Located, sum: string, tell: (share: number) => void): Promise<boolean> {
  if (there.folder !== one.folder) return false;
  const hash = createHash("sha256");
  for (const entry of one.files) hash.update(JSON.stringify(entry));
  const files = new Map(there.files.map((f) => [f.name.replace(/\\/g, "/").replace(/\/$/, ""), f.bit]));
  const parents = new Set<string>();
  for (const name of files.keys()) for (let i = name.indexOf("/"); i >= 0; i = name.indexOf("/", i + 1)) parents.add(name.slice(0, i));
  const ordered: Bit[] = one.folder ? [] : there.files.flatMap(({ bit }) => bit ?? []);
  for (const [name, size] of one.folder ? one.files : []) {
    const bit = files.get(name);
    if (size < 0) {
      if (bit || (!files.has(name) && !parents.has(name))) return false;
      continue;
    }
    if (!bit || bit.size !== size) return false;
    ordered.push(bit);
  }
  if (ordered.length !== there.files.filter((f) => f.bit).length) return false;
  let checked = 0;
  for (const bit of ordered) {
    check();
    for await (const chunk of await bit.open()) {
      check();
      hash.update(chunk);
      checked += chunk.length;
      one.used = Date.now();
      tell(checked / Math.max(1, one.bytes));
    }
  }
  return checked === one.bytes && hash.digest("hex") === sum;
}
async function complete(one: In, sum: string, run: Run) {
  const depot = allStores(await read()).find((d) => d.id === one.depot && d.copy && ownStore(d, one.job.id) && rootOf(d) === one.root);
  if (!depot) throw new Error("그 사이에 영구 저장소가 바뀜");
  if (one.same) {
    const { one: its, found } = await locateGuest(GUEST + one.previous);
    if (!found) throw new Error("백업 파일이 저장 위치에 없음");
    if (!await isSame(one, isLocked(one.name) ? found : await plainOf(found, one.job.id), sum, (share) => { one.now.share = share; })) throw new Error("같은 이름의 다른 파일");
    if (one.look?.note || one.look?.lock) await update((d) => arrive(d, one.look!, { job: one.job.id, place: GUEST + one.previous, name: its.name }, true));
    return check();
  }
  await closeIn(one);
  {
    if (one.folder) await fs.mkdir(one.work, { recursive: true });
    const hash = createHash("sha256"), buffer = Buffer.allocUnsafe(1024 * 1024);
    for (const entry of one.files) hash.update(JSON.stringify(entry));
    let done = 0;
    for (const of of one.folder ? one.files.keys() : [0]) {
      check();
      const size = one.folder ? one.files[of][1] : one.bytes, at = fileIn(one, of);
      if (size < 0) { await fs.mkdir(at, { recursive: true }); continue; }
      if (!size) { await fs.mkdir(path.dirname(at), { recursive: true }); await fs.writeFile(at, ""); continue; }
      const file = await fs.open(at, "r+");
      try {
        await file.sync();
        if ((await file.stat()).size !== size) throw new Error("받은 파일이 원본과 다름");
        for (let from = 0; from < size; ) {
          check();
          const { bytesRead } = await file.read(buffer, 0, buffer.length, from);
          if (!bytesRead) throw new Error("받은 파일이 원본과 다름");
          hash.update(buffer.subarray(0, bytesRead));
          from += bytesRead;
          done += bytesRead;
          one.now.share = done / Math.max(1, one.bytes);
          one.used = Date.now();
        }
      } finally { await file.close(); }
    }
    if (hash.digest("hex") !== sum) throw new Error("받은 파일이 원본과 다름");
  }
  check();
  const own: Guest = { id: one.pass, root: one.root, sub: one.sub, ...(one.address && { address: one.address }), job: one.job, name: one.stored ?? one.name, folder: one.folder, bytes: one.lock ? lockedSize(one.bytes) : one.bytes, ...(one.made && { made: one.made }), came: "" };
  const previous = one.previous ? (await read()).guests?.find((g) => g.id === one.previous && g.root === one.root && g.job.id === one.job.id && twins([g], depot, one.name).length > 0 && (g.set || one.over)) : undefined;
  if (one.previous) {
    if (one.over && (!previous || await markOf(depot, previous) !== one.over)) throw new Error(CHANGED);
    if (!previous || (!depot.drive && !one.over)) throw new Error("이 프로그램이 만든 사본인지 확인 불가");
    const { found } = await locateGuest(GUEST + previous.id);
    if (!found) throw new Error(one.over ? CHANGED : "같은 이름의 다른 파일");
    if (!one.over && !await sameAs(isLocked(one.name) ? found : await plainOf(found, one.job.id), one.work, { to: one.sub })) throw new Error("같은 이름의 다른 파일");
    check();
  }
  if (!depot.drive && previous) {
    run.final = true;
    const target = pathOf(depot, one);
    return swap(one.work, target, await identity(target), async () => { await addGuest({ ...own, came: new Date().toISOString() }, one.quiet, previous, undefined, one.look); });
  }
  if (!depot.drive) {
    const target = pathOf(depot, one);
    if (await fs.stat(target).catch(() => null)) throw new Error("같은 이름의 파일이 이미 있음");
    run.final = true;
    await fs.rename(one.work, target);
  } else {
    one.now = { step: "sends", share: 0 };
    // Sent by what sends the backups. It tells how far it is in the run, compares every file as it arrives, and takes back what it could not finish.
    const job = cloudJob(depot, own), { s3 } = job.drive!, phase = async () => { check(); };
    let from = one.work, its: Pick<In, "folder" | "files" | "bytes" | "used"> = one, looks = sum, begin = 0, part = 0.8;
    run.tell = () => { const { share, done = 0, total } = run.progress; one.now.share = begin + part * Math.min(1, share ?? done / (total || 1)); one.used = Date.now(); shared.changed?.(); };
    if (one.lock) {
      if (!isEnvelope(one.lock)) throw new Error("클라우드 백업 암호 필요");
      const files: Name[] = [["", own.bytes]], hash = createHash("sha256").update(JSON.stringify(files[0]));
      from = `${one.work}.age`;
      part = 0.2;
      await lockZip(one.work, from, one.lock, hash);
      its = { folder: false, files, bytes: own.bytes, used: 0 };
      looks = hash.digest("hex");
      clean();
      [begin, part] = [0.2, 0.6];
    }
    log(`${one.job.id}: ${one.name} goes to ${cloudName(depot.drive)}`);
    if (one.folder) own.set = (await (s3 ? saveFolderToBucket : saveFolderToDrive)(job, from, own.name, phase)).set;
    else { const { set, parts } = await (s3 ? saveZipToBucket : saveToDrive)(job, from, own.name, phase); own.set = set; if (parts > 1) own.parts = parts; }

    run.final = false;
    try {
      // Read back the actual objects, including all parts of a split zip, before acknowledging delivery.
      const received = await locate(job, own.name);
      if (!received || !await isSame(its, received, looks, (share) => { one.now.share = 0.8 + 0.2 * share; one.used = Date.now(); })) throw new Error("받은 파일이 원본과 다름");
      check();
      run.final = true;
    } catch (e) {
      await always(() => removeUpload(depot, own)).catch(() => {});
      throw e;
    }
  }
  try {
    await addGuest({ ...own, came: new Date().toISOString() }, one.quiet, previous, one.lost, one.look);
  } catch (e) {
    // Nobody would know of it, and its name would be in the way of every later try.
    if (depot.drive) await always(() => removeUpload(depot, own)).catch(console.error);
    else await fs.rename(pathOf(depot, one), one.work).catch(console.error);
    throw e;
  }
  if (previous) await always(() => removeUpload(depot, previous)).catch(console.error);
  await clearTemp(one)?.catch(console.error);
}
const clearTemp = (one: Slip) => (path.dirname(one.work) === path.join(tempHome, `ship-${one.pass}`) ? fs.rm(path.dirname(one.work), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) : undefined);
// Nothing of it stays.
async function tidy(one: In) {
  await closeIn(one);
  await fs.rm(one.work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await clearTemp(one);
  if (!path.resolve(one.work).startsWith(path.resolve(tempHome) + path.sep)) await fs.rmdir(path.dirname(one.work)).catch(() => {}); // the folder made for it, while it is empty
  await fs.rm(slipOf(one.pass), { force: true });
}
export async function stepOf(pass: string): Promise<Step> {
  return { ...(await into(pass)).now };
}
export async function abort(pass: string) {
  const one = await into(pass).catch(() => null);
  if (!one || one.now.step === "done" || one.now.step === "failed") return {};
  if (one.run?.final) throw new Error("거의 끝나서 취소할 수 없음");
  if (one.run) { one.run.abort.abort(); return {}; } // what runs clears up behind itself
  one.now = { step: "failed", share: 0, why: "취소됨" };
  await one.line;
  await tidy(one);
  return {};
}

export async function closeParcels() {
  await Promise.all([...outs.keys()].map(closeOut));
  await Promise.all([...ins.values()].map(async (one) => {
    if (one.run && !one.run.final) one.run.abort.abort();
    await one.line;
    await closeIn(one);
  }));
}

// What nobody asks about any more: the other PC was switched off in the middle. Looked at with the start of the program, and as long as there are some.
const HOUR = 60 * 60 * 1000;
let later = false;
const tidying = alarm(() => { later = false; void clearParcels(); });
function tidyLater() { if (!later) { later = true; tidying(Date.now() + HOUR); } }
export async function clearParcels() {
  try { if (await clear()) tidyLater(); } catch (e) { console.error("parcels not looked at", e); tidyLater(); }
}
async function clear() {
  for (const [pass, one] of outs) if (Date.now() - one.used > FIXED.shipLeft) await closeOut(pass);
  for (const file of await fs.readdir(slips).catch(() => [])) {
    const pass = file.replace(/\.json$/, ""), at = path.join(slips, file);
    if (!PASS.test(pass)) { await fs.rm(at, { force: true }); continue; }
    const known = ins.get(pass);
    if (Date.now() - (known?.used ?? (await fs.stat(at)).mtimeMs) < FIXED.shipLeft) continue; // the other one may still come back for it
    const one = known ?? (await into(pass).catch(() => null));
    if (one?.now.step !== "takes") continue;
    const depot = known ? undefined : allStores(await read()).find((d) => d.copy && ownStore(d, one.job.id) && rootOf(d) === one.root);
    if (depot?.drive && !one.same) { const job = cloudJob(depot, { ...one, id: pass }); await (depot.drive.s3 ? unsent : unsentDrive)(job).catch(console.error); }
    await abort(pass).catch(console.error);
  }
  for (const [pass, one] of ins) if (["done", "failed"].includes(one.now.step) && Date.now() - one.used > FIXED.shipLeft) ins.delete(pass);
  return outs.size > 0 || ins.size > 0 || (await fs.readdir(slips).catch(() => [])).length > 0;
}
