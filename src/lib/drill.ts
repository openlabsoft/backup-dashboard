import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { actor } from "./actor";
import { always, check, count, newRun, type Run, signal, watch, within } from "./cancel";
import { type Bit, locate } from "./download";
import { addDrill, markDrill, markedDrill, readDrills } from "./drill-log";
import { FIXED } from "./fixed";
import { limitsNow } from "./limits";
import { log } from "./log";
import { tellDrill } from "./notify";
import { only, placesOf } from "./places";
import { cloudName, fileOf } from "./steps";
import { addAct, dataDir, read, readHistory, shared, update } from "./store";
import type { Drilled, DrillRecord, DrillStep, DrillStepId, Job, RunState } from "./types";
import { readZip, sizeInZip, walk } from "./zip";

// The restore drill: every so many days the newest backup is unpacked into a folder of its own, to see that it can be, and taken away again at once.
// Nothing is ever put back to where it came from. It is not a backup: it waits until none runs, and gives way to the next one of the same.
// With several places it goes to one after the other: each time to the one that was not looked at for the longest. Every drill is written down, see drill-log.ts.
const DAY = 24 * 60 * 60 * 1000;
export const drillHome = path.resolve(dataDir, "restore-drill"); // when nobody chose another folder
const homeOf = (job: Job) => job.drill?.dir || drillHome;
const ownOf = (job: Job) => path.join(homeOf(job), `restore-drill-${job.id}`); // only this one is ever taken away
const NO_ROOM = "훈련 폴더의 빈 용량이 모자라 건너뜀";

class Little extends Error {}
type Now = { id: string; run: Run; record: DrillRecord; why?: string; ended: Promise<void> };
let now: Now | undefined;
let line: Promise<unknown> = Promise.resolve();
const asked = new Map<string, string>(); // backups whose drill a person asked for and that has not begun, and who that was

export const drillView = (id: string) => {
  if (now?.id !== id) return null;
  const { progress } = now.run, { at, where, steps, packed } = now.record;
  return { share: progress.share ?? 0, at, where, steps, packed, done: progress.done, total: progress.total };
};
export const waitingDrills = () => [...asked.keys()];

// Ends the one that is under way, or only that of one backup, and waits until its files are gone.
export async function stopDrill(id?: string, why?: string) {
  if (!now || (id && now.id !== id)) return;
  now.why ??= why ?? (shared.updating ? "버전업 또는 대시보드 중지로 중단" : shared.runs.has(now.id) ? "같은 백업이 시작되어 양보" : shared.active.has(now.id) ? "백업 파일 삭제로 중단" : "훈련이 꺼졌거나 백업이 삭제되어 중단");
  now.run.abort.abort();
  await now.ended;
}

// Half a day less, so that a backup that ran a little earlier than the last time is not passed over. One that failed is tried again after the next backup.
export const drillDue = (job: Job, state: RunState | undefined, at = Date.now()) =>
  !!job.drill && !job.draft && job.method !== "sync" && (!state?.drill || state.drill.result === "failed" || at - Date.parse(state.drill.at) >= (job.drill.days - 0.5) * DAY);

// How far it is, for the case that the program is cut off. One after the other, or an older one could be written last.
let marking: Promise<unknown> = Promise.resolve();
const remember = (record: DrillRecord | null) => (marking = marking.then(() => markDrill(record)).catch((e) => console.error("restore drill not marked", e)));

// The drill goes on to its next step. What the last one took is written into it.
function enter(id: DrillStepId, result?: "none") {
  const steps = now!.record.steps;
  close("ok");
  steps.push({ id, at: new Date().toISOString(), ms: 0, result: result ?? "ok" });
  Object.assign(now!.run.progress, { done: undefined, total: undefined });
  remember(now!.record);
  now!.run.tell?.();
}
function close(result: DrillStep["result"]) {
  const last = now!.record.steps.at(-1);
  if (!last || last.result === "none" || last.ms) return;
  Object.assign(last, { ms: Math.max(1, Date.now() - Date.parse(last.at)), result });
}

async function enough(dir: string, bytes: number) {
  const disk = await fs.statfs(dir);
  const free = disk.bavail * disk.bsize, need = Math.ceil(bytes * (1 + FIXED.spare));
  Object.assign(now!.record, { need, free });
  if (free < need) throw new Little(NO_ROOM);
}

// The places of a backup, the one that was looked at the longest ago first.
async function inTurn(job: Job) {
  const places = placesOf(job);
  if (places.length < 2) return places;
  const last = new Map<string, number>();
  for (const r of await readDrills()) if (r.job === job.id && r.place && (r.result === "ok" || r.result === "failed") && !last.has(r.place)) last.set(r.place, Date.parse(r.at));
  return places.toSorted((a, b) => (last.get(a.id) ?? 0) - (last.get(b.id) ?? 0));
}

// The newest backup that is still kept, at the place whose turn it is. When it cannot be had there the drill has failed: another place would only hide that.
async function newest(job: Job) {
  for (const entry of await readHistory(job.id)) {
    const name = entry.ok && !entry.gone && fileOf(entry.message);
    if (!name && !(entry.ok && !entry.gone && entry.names)) continue;
    for (const place of await inTurn(job)) {
      const called = entry.names ? entry.names[place.id] : name;
      if (!called) continue;
      Object.assign(now!.record, { place: place.id, where: job.called?.[place.id] || (place.drive ? cloudName(place.drive) : place.dest), file: called });
      const found = await locate(only(job, place), called);
      if (!found) throw new Error("백업 파일이 저장 위치에 없음");
      return found;
    }
    break; // an older one would only hide that the newest cannot be found
  }
  throw new Error("백업 파일이 저장 위치에 없음");
}

async function unpack(job: Job) {
  const { record } = now!;
  enter("find");
  const found = await newest(job);
  const own = ownOf(job), into = path.join(own, "files");
  const whole = found.files.reduce((n, { bit }) => n + (bit?.size ?? 0), 0);
  Object.assign(record, { packed: whole, parts: found.files.filter(({ bit }) => bit).length, ...(found.folder && { folder: true }) });
  let done = 0;
  const save = async (bits: Bit[], to: string, part: number) => {
    const size = bits.reduce((n, b) => n + b.size, 0);
    const seen = new Transform({ transform(chunk: Buffer, _, go) { done += chunk.length; count(done, whole, "bytes", { share: (done / (whole || 1)) * part }); go(null, chunk); } });
    await pipeline(Readable.from((async function* () { for (const bit of bits) { check(); yield* await bit.open(); } })(), { objectMode: false }), seen, createWriteStream(to), { signal: signal() });
    if ((await fs.stat(to)).size !== size) throw new Error(`크기가 다른 파일: ${path.basename(to)}`);
  };
  if (found.folder) {
    enter("fetch", "none");
    enter("room");
    await enough(homeOf(job), whole);
    enter("unpack");
    await fs.mkdir(into, { recursive: true });
    let files = 0;
    for (const { name, bit } of found.files) {
      check();
      const to = path.join(into, name);
      if (!to.startsWith(into + path.sep)) throw new Error(`백업 파일 안의 이름이 올바르지 않음: ${name}`);
      await fs.mkdir(bit ? path.dirname(to) : to, { recursive: true });
      if (bit) { await save([bit], to, 1); files++; }
    }
    if (!files) throw new Error("백업 파일 안에 아무것도 없음");
    Object.assign(record, { files, size: whole, most: whole });
    return;
  }
  // One zip: read where it is when it is on a disk, and else fetched first.
  const bits = found.files.flatMap(({ bit }) => bit ?? []);
  const here = bits.length === 1 && bits[0].at;
  const zip = here || path.join(own, "backup.zip");
  enter("fetch", here ? "none" : undefined);
  await enough(homeOf(job), here ? 0 : whole);
  await fs.mkdir(into, { recursive: true });
  if (!here) await save(bits, zip, 0.5);
  enter("room");
  const inside = await sizeInZip(zip);
  await enough(homeOf(job), inside.size);
  if (!inside.files) throw new Error("백업 파일 안에 아무것도 없음");
  enter("unpack");
  const from = here ? 0 : 0.5;
  await readZip(zip, { count: inside.all }, into, (part) => count(part * inside.size, inside.size, "bytes", { share: from + part * (1 - from) }));
  Object.assign(record, { files: inside.files, size: inside.size, most: inside.size + (here ? 0 : whole) });
}

// What there is of one that did not get to its end.
async function measure(own: string) {
  const into = path.join(own, "files");
  let files = 0, size = 0, last = "", at = 0;
  for await (const e of walk(into, [])) {
    if (e.folder) continue;
    const s = await fs.stat(path.join(into, e.name));
    files++;
    size += s.size;
    if (s.mtimeMs >= at) [last, at] = [e.name, s.mtimeMs];
  }
  const zip = await fs.stat(path.join(own, "backup.zip")).then((s) => s.size, () => 0);
  return { files, size, most: size + zip, ...(last && { last }) };
}

// False: a backup came first, it has to wait again.
async function drill(id: string): Promise<boolean> {
  const { jobs, state } = await read();
  const job = jobs.find((j) => j.id === id), by = asked.get(id);
  if (!job || shared.updating || (by === undefined ? !drillDue(job, state[id]) : !job.drill || job.draft)) { asked.delete(id); return true; }
  if (shared.active.size) return false;
  asked.delete(id);
  const run = newRun(), began = Date.now();
  run.name = `${job.name || id} (restore drill)`;
  run.tell = () => shared.changed?.();
  const record: DrillRecord = { id: randomUUID(), job: id, name: job.name, type: job.type, result: "stopped", at: new Date(began).toISOString(), durationMs: 0, message: "", ...(by && { by }), dir: homeOf(job), steps: [] };
  let over = () => {};
  const mine: Now = { id, run, record, ended: new Promise((done) => { over = done; }) };
  now = mine;
  const unwatch = watch(run, limitsNow().hours);
  shared.changed?.();
  const own = ownOf(job);
  try {
    log(`${run.name}: begins in ${homeOf(job)}`);
    await remember(record);
    await fs.mkdir(homeOf(job), { recursive: true });
    await fs.rm(own, { recursive: true, force: true, maxRetries: 3 }); // from one that was cut short
    check();
    await within(run, () => unpack(job));
    record.result = "ok";
  } catch (e) {
    const little = e instanceof Little || (e as NodeJS.ErrnoException).code === "ENOSPC";
    if (run.abort.signal.aborted && !run.late) Object.assign(record, { result: "stopped", message: mine.why ?? "" });
    else Object.assign(record, { result: little ? "skipped" : "failed", message: run.late ? "최대 시간을 넘어서 중단" : little ? NO_ROOM : (e as Error).message });
    if (record.result === "stopped") log(`${run.name}: stopped`);
    else console.error("restore drill", record.result, run.name, e);
    close(record.result);
    Object.assign(record, await measure(own).catch(() => ({})));
  } finally {
    unwatch();
    close("ok");
    enter("clear");
    await always(() => fs.rm(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })).then(() => close("ok"), (e) => { close("failed"); console.error("restore drill not tidied up", own, e); });
    record.durationMs = Date.now() - began;
    await addDrill(record).then(() => remember(null)).catch((e) => console.error("restore drill not written down", e));
    const { result, at, message, file, files, size, durationMs } = record;
    if (result !== "stopped") await update((d) => {
      const its = d.jobs.find((j) => j.id === id);
      if (!its || !d.state[id]) return;
      d.state[id].drill = { result, at, message, durationMs, ...(result === "ok" && { file, files, size }) } satisfies Drilled;
      addAct(d, its, result === "ok" ? `복원 훈련 성공 · ${file}` : result === "skipped" ? `복원 훈련 건너뜀 · ${message}` : `복원 훈련 실패 · ${message}`, result === "ok" ? "ok" : result === "failed" ? "failed" : "off", "");
    }).catch(console.error);
    if (result === "failed") tellDrill(job, message, durationMs);
    now = undefined;
    over();
    shared.changed?.();
  }
  return true;
}

// As soon as no backup runs, one after the other.
export function drillLater(id: string, only = false) { // only: not when it was called off while it waited
  line = line.then(async () => {
    do while (shared.active.size) await new Promise((done) => setTimeout(done, 1000));
    while (!(only && !asked.has(id)) && !(await drill(id)));
  }).catch((e) => { asked.delete(id); console.error("restore drill", id, e); });
}

// Without waiting for its day. Its turn comes like that of the others.
export async function drillNow(id: string) {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  if (!job.drill || job.draft || job.method === "sync") throw new Error("복원 훈련이 켜진 백업만 가능");
  if (now?.id === id || asked.has(id)) throw new Error("이미 훈련 중이거나 차례를 기다리는 중");
  if (!(await readHistory(id)).some((e) => e.ok && !e.gone && (fileOf(e.message) || e.names))) throw new Error("훈련할 백업 파일 없음");
  if (asked.has(id)) return; // pressed twice
  asked.set(id, actor());
  await update((d) => addAct(d, job, "지금 훈련 누름"));
  drillLater(id, true);
}
export async function stopDrillNow(id: string) {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (now?.id !== id && !asked.has(id)) return;
  await update((d) => addAct(d, job, "훈련 중단 누름"));
  asked.delete(id);
  await stopDrill(id, "훈련 중단 누름");
}

// What one left behind that was cut off with the program. It is written down too, and so is the last one from before there were records.
export async function tidyDrills() {
  const { jobs, state } = await read();
  for (const job of jobs) if (job.drill) await fs.rm(ownOf(job), { recursive: true, force: true, maxRetries: 3 }).catch((e) => console.error("restore drill not tidied up", e));
  try {
    const cut = await markedDrill();
    const known = await readDrills();
    if (cut && !known.some((r) => r.id === cut.id)) await addDrill({ ...cut, result: "stopped", message: "프로그램이 꺼져서 중간에 멈춤", steps: cut.steps.map((s) => (s.ms || s.result === "none" ? s : { ...s, result: "stopped" as const })) });
    if (cut) await markDrill(null);
    for (const job of jobs) {
      const old = state[job.id]?.drill;
      if (old && !known.some((r) => r.job === job.id)) await addDrill({ id: randomUUID(), job: job.id, name: job.name, type: job.type, ...old, steps: [] });
    }
  } catch (e) {
    console.error("restore drills not written down", e);
  }
}
