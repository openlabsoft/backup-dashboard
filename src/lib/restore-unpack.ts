import fs from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { check, count, isCancel, type Run } from "./cancel";
import { wholeOf } from "./chain-read";
import { type Bit, type Located, locate, saveBits } from "./download";
import { kept } from "./drill";
import { inDocker } from "./drill-kinds";
import { unfit } from "./drill-pack";
import { FIXED } from "./fixed";
import { only, type Place, placesOf } from "./places";
import { isPre } from "./pre";
import { markRestore, type Put, readRestores, type Under } from "./restore-log";
import { makeWork, newIn, putsOf, sameRights, sizeIn, whyNotPut, workFor } from "./restore-place";
import { beside, intoFor, readyServer, type Spot, spotsFor } from "./restore-servers";
import { cannotPut, type RestoreReady, type RestoreStep, type RestoreStepId } from "./restore-types";
import { cloudName } from "./steps";
import { read, readHistory } from "./store";
import type { Job, KeptFile } from "./types";
import { folder } from "./validate";
import { readZip, sizeInZip } from "./zip";

// The first half of the last part of a restore: the backup is found, unpacked beside the original folder and checked. What is there now is only looked at.
const GROWS = 4; // how much bigger a backup is reckoned to get when it is unpacked and nothing is known about it
export const NO_ROOM = "원래 위치의 드라이브에 빈 용량이 모자람", NO_FILE = "복원할 백업 파일 없음", NO_ROOM_THERE = "고른 폴더의 드라이브에 빈 용량이 모자람";
const NOTHING = "백업 파일 안에 아무것도 없음";

export type Doing = Under & { run: Run; dir?: string; part?: [number, number] }; // part: from where to where the step that runs is of all the unpacking; dir: the folder that was chosen to restore into, a new one is made in it
export type Chosen = KeptFile & { from?: string }; // from: the one place that it is taken from, when that was chosen too
const spare = (bytes: number) => Math.ceil(bytes * (1 + FIXED.spare));
const sizeOf = (found: Located) => found.files.reduce((n, { bit }) => n + (bit?.size ?? 0), 0);

export const remember = (under: Under | null) => markRestore(under).catch((e) => console.error("restore not marked", e));
export function close({ record }: Under, result: RestoreStep["result"]) {
  const last = record.steps.at(-1);
  if (last && last.result !== "none" && !last.ms) Object.assign(last, { ms: Math.max(1, Date.now() - Date.parse(last.at)), result });
}
export function enter(mine: Doing, id: RestoreStepId, result: "ok" | "none" = "ok") {
  check();
  close(mine, "ok");
  mine.record.steps.push({ id, at: new Date().toISOString(), ms: 0, result });
  Object.assign(mine.run.progress, { done: undefined, total: undefined, ...(id !== "test" && { share: 0 }) });
  mine.part = !inDocker(mine.record.type) || mine.record.to ? undefined : id === "make" ? [0.9, 1] : [0, 0.9];
  void remember(mine);
  mine.run.tell?.();
}

export async function jobById(id: string) { const job = (await read()).jobs.find((j) => j.id === id); if (!job) throw new Error("없는 백업"); return job; }
export async function filesOf(job: Job): Promise<Chosen[]> {
  if (job.draft) throw new Error("설정 필요");
  const why = cannotPut(job);
  if (why) throw new Error(why);
  return (await kept(job, {})).files;
}
// The newest one when none is asked for.
export const pickOf = (files: Chosen[], at?: string, from?: string): Chosen | undefined => { const file = at ? files.find((f) => f.at === at) : files.find((f) => !isPre(f.name)); return !file || (from && !file.places.includes(from)) ? undefined : { ...file, ...(from && { from }) }; };
export async function namesOf(job: Job, file: Chosen) {
  const entry = (await readHistory(job.id)).find((e) => e.at === file.at);
  return placesOf(job).filter((p) => file.places.includes(p.id)).map((place) => ({ place, name: entry?.names?.[place.id] ?? file.name }));
}
// The place that it is read from: one on a disk before one in a cloud, and the next one when it is not there. Without its password, and with the earlier ones that it needs.
async function findIt(job: Job, file: Chosen): Promise<{ place: Place; called: string; found: Located }> {
  let problem: unknown;
  for (const { place, name: called } of (await namesOf(job, file)).filter(({ place }) => !file.from || place.id === file.from).sort((a, b) => Number(!!a.place.drive) - Number(!!b.place.drive))) {
    const its = only(job, place);
    try {
      check();
      const found = await locate(its, called);
      if (found) return { place, called, found: await wholeOf(its, found) };
    } catch (e) { if (isCancel(e)) throw e; problem ??= e; }
  }
  throw problem ?? new Error("백업 파일이 저장 위치에 없음");
}

async function roomAt(dir: string) {
  let up = dir;
  while (!(await fs.stat(up).then((s) => s.isDirectory(), () => false)) && path.dirname(up) !== up) up = path.dirname(up);
  const disk = await fs.statfs(up);
  return disk.bavail * disk.bsize;
}
async function enough({ record }: Under, dir: string, bytes: number) {
  const need = spare(bytes), free = await roomAt(dir);
  Object.assign(record, { need, free });
  if (free < need) throw new Error(record.to ? NO_ROOM_THERE : NO_ROOM);
}

// Every folder that is exchanged, and why one of them cannot be.
export async function whereTo(job: Job): Promise<{ puts: string[]; spots: Spot[]; why: string }> {
  const spots = await spotsFor(job), puts = spots.map(({ at }) => at);
  if (inDocker(job.type) && !job.service) return { puts, spots, why: "카드에 서비스 이름 필요" };
  for (const at of puts) { const why = await whyNotPut(job, at, job.type === "gitea"); if (why) return { puts, spots, why }; }
  return { puts, spots, why: "" };
}

// The new folder in one that somebody chose instead.
const originals = async (job: Job) => [...new Set([job.source, ...(await spotsFor(job).catch(() => [])).map(({ at }) => at)])];
export const otherPlace = async (job: Job, dir: string) => newIn(job, folder(dir, "복원할 폴더"), await originals(job));

// What can be restored, where it goes, and the room it takes. Nothing is changed.
export async function restoreReady(id: string, at?: string, from?: string, dir?: string): Promise<RestoreReady> {
  const job = await jobById(id), there = (one: string) => fs.stat(one).then(() => true, () => false);
  const ready: RestoreReady = { files: [], puts: job.source ? [job.source] : [], there: false, ...(job.service && { service: job.service }) };
  try {
    ready.files = await filesOf(job);
    const file = pickOf(ready.files, at, from);
    if (!file) return { ...ready, problem: NO_FILE };
    ready.file = file.at;
    ready.there = await there(job.source);
    if (dir) {
      const { at: to, why } = await otherPlace(job, dir).catch((e: Error) => ({ at: undefined, why: e.message }));
      ready.puts = await originals(job);
      if (why) ready.problem = ready.no = why; // all else is told too, so that nothing else goes from the screen
      if (to) Object.assign(ready, { to, work: await workFor(to), free: await roomAt(path.dirname(to)) });
    } else {
      const { puts, spots, why } = await whereTo(job);
      const work = await workFor(path.resolve(job.source));
      Object.assign(ready, { puts, work, into: intoFor(spots, work) });
      if (why) ready.problem = why;
      ready.free = await roomAt(path.dirname(job.source));
    }
    const { place, found } = await findIt(job, file), packed = sizeOf(found), bits = found.files.flatMap(({ bit }) => bit ?? []);
    Object.assign(ready, { place: place.id, packed });
    if (found.folder) return { ...ready, need: spare(packed), exact: true };
    if (bits.length === 1 && bits[0].at) return { ...ready, need: spare((await sizeInZip(bits[0].at)).size), exact: true };
    const last = (await readRestores()).find((r) => r.job === id && r.size && r.packed);
    return { ...ready, need: packed + spare(packed * (last ? last.size! / last.packed! : GROWS)) };
  } catch (e) {
    return { ...ready, problem: ready.problem ?? (e as Error).message };
  }
}

// It was tried out before, see drill.ts. Here it is unpacked and checked once more, now where it is needed. Of a server the database is made and looked at too.
export async function unpack(mine: Doing, job: Job, file: Chosen) {
  // Somewhere else its files are just what was backed up: no server is going to run on them by itself.
  if (mine.record.to) {
    await open(mine, job, file);
    mine.puts = [{ at: mine.record.to, from: (await putsOf(job, intoOf(mine)))[0].from }];
    return;
  }
  const server = inDocker(job.type), no = server && (await unfit(job));
  if (no) throw new Error(no);
  await open(mine, job, file);
  if (!server) return lay(mine, await putsOf(job, intoOf(mine)));
  enter(mine, "make");
  const puts = await readyServer(job, intoOf(mine));
  for (const { at } of puts) { const why = await whyNotPut(job, at, true); if (why) throw new Error(why); }
  await lay(mine, puts);
}
const intoOf = ({ work }: Doing) => path.join(work!, "files");
async function lay(mine: Doing, puts: Put[]) {
  await beside(puts, async (at) => { const { work, ids } = await makeWork(at, mine); (mine.more ??= []).push(work); mine.ids = ids; await remember(mine); return work; }, async (dir, from) => enough(mine, dir, await sizeIn(from)));
  check();
  for (const put of puts) await sameRights(put);
  mine.puts = puts;
}

// All of it into a folder of its own beside the original one, so that it only has to be renamed later.
async function open(mine: Doing, job: Job, file: Chosen) {
  const { record } = mine, source = record.to ?? path.resolve(job.source), up = path.dirname(source);
  enter(mine, "find");
  const { place, called, found } = await findIt(job, file), whole = sizeOf(found), bits = found.files.flatMap(({ bit }) => bit ?? []);
  Object.assign(record, { place: place.id, where: job.called?.[place.id] || (place.drive ? cloudName(place.drive) : place.dest), file: called, packed: whole, ...(found.folder && { folder: true }) });
  if (!bits.length) throw new Error(NOTHING);
  let done = 0;
  const save = async (bits: Bit[], to: string, part: number) => {
    const size = bits.reduce((n, b) => n + b.size, 0);
    const seen = new Transform({ transform(chunk: Buffer, _, go) { done += chunk.length; count(done, whole, "bytes", { share: (done / (whole || 1)) * part }); go(null, chunk); } });
    await saveBits(bits, seen, to);
    if ((await fs.stat(to)).size !== size) throw new Error(`크기가 다른 파일: ${path.basename(to)}`);
    const made = bits.length > 1 ? undefined : bits[0].made ?? (bits[0].at && (await fs.stat(bits[0].at)).mtime);
    if (made) await fs.utimes(to, new Date(), new Date(made));
  };
  // One zip is read where it is when it is on a disk, and else fetched first.
  const here = !found.folder && bits.length === 1 && bits[0].at, from = here ? 0 : 0.5;
  enter(mine, "fetch", here || found.folder ? "none" : "ok");
  await enough(mine, up, here ? 0 : whole);
  const made = await makeWork(source), { work } = made, into = path.join(work, "files"), zip = here || path.join(work, "backup.zip");
  Object.assign(mine, made);
  await remember(mine);
  await fs.mkdir(into);
  if (found.folder) {
    enter(mine, "test");
    for (const { name, bit } of found.files) {
      check();
      const to = path.join(into, name);
      if (!to.startsWith(into + path.sep)) throw new Error(`백업 파일 안의 이름이 올바르지 않음: ${name}`);
      await fs.mkdir(bit ? path.dirname(to) : to, { recursive: true });
      if (bit) { record.last = name; await save([bit], to, 1); }
    }
    Object.assign(record, { files: bits.length, size: whole });
  } else {
    if (!here) await save(bits, zip, from);
    enter(mine, "test");
    const inside = await sizeInZip(zip);
    if (!inside.files) throw new Error(NOTHING);
    await enough(mine, up, inside.size);
    await readZip(zip, { count: inside.all }, into, (part) => count(part * inside.size, inside.size, "bytes", { share: from + part * (1 - from) }), true);
    Object.assign(record, { files: inside.files, size: inside.size });
    if (!here) await fs.rm(zip, { force: true, maxRetries: 5 });
  }
  delete record.last;
}