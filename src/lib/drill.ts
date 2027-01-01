import { drillSlot, nextDrill } from "./schedule";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { actor } from "./actor";
import { always, check, count, newRun, type Run, watch, within } from "./cancel";
import { type Bit, saveBits, locate } from "./download";
import { ALREADY_TESTED, addDrill, markDrill, markedDrill, readDrills } from "./drill-log";
import { FIXED } from "./fixed";
import { limitsNow } from "./limits";
import { plainOf } from "./lock";
import { log } from "./log";
import { tellDrill } from "./notify";
import { counting } from "./odd";
import { FIRST_PLACE, only, placesOf } from "./places";
import { cloudName, fileOf } from "./steps";
import { addAct, dataDir, read, readHistory, shared, update } from "./store";
import type { FileSource, Drilled, DrillReady, DrillRecord, DrillStep, DrillStepId, Job, RunState } from "./types";
import { drillOf } from "./validate";
import { readZip, sizeInZip, walk } from "./zip";

// The restore drill: every so many days the newest backup is unpacked into a folder of its own, to see that it can be, and taken away again at once.
// Nothing is ever put back to where it came from. It is not a backup: it waits until none runs, and gives way to the next one of the same.
// With several places it goes to one after the other: each time to the one that was not looked at for the longest. Every drill is written down, see drill-log.ts.
export const drillHome = path.resolve(dataDir, "restore-drill"); // when nobody chose another folder
const homeOf = (job: Job) => job.drill?.dir || job.drillDir || drillHome;
const ownOf = (job: Job) => path.join(homeOf(job), `restore-drill-${job.id}`); // only this one is ever taken away
const GROWS = 4; // how much bigger a backup is reckoned to get when it is unpacked and nothing is known about it
const NO_ROOM = "훈련 폴더의 빈 용량이 모자라 건너뜀";

class Little extends Error {}
class SkipTest extends Error {}
type Now = { id: string; run: Run; record: DrillRecord; asked: boolean; why?: string; ended: Promise<void> };
let now: Now | undefined;
let line: Promise<unknown> = Promise.resolve();
type Pick = { at?: string; source?: FileSource }; // which kept backup, by when it was made; else the newest one
const removing = new Set<string>();
const starting = new Map<string, Promise<void>>();
export function checkDrillRemoval(id: string) {
  if (removing.has(id)) throw new Error("진행 중");
}
const asked = new Map<string, Pick & { by: string }>(); // backups whose drill a person asked for and that has not begun, and who that was

export const drillView = (id: string) => {
  if (now?.id !== id) return null;
  const { progress } = now.run, { at, where, dir, steps, packed } = now.record;
  return { share: progress.share ?? 0, at, where, dir, steps, packed, done: progress.done, total: progress.total };
};
export const waitingDrills = () => [...asked.keys()];
export const drilling = () => !!now;
// Those that wait, to go on after an update: what a person asked for, and those whose day had come.
const lined = new Set<string>();
export const drillsLeft = () => [...lined].map((id) => ({ id, ...(asked.has(id) && { at: asked.get(id)!.at ?? "", by: asked.get(id)!.by, source: asked.get(id)!.source }) }));
export function drillAgain(id: string, at?: string, source?: FileSource) {
  if (at !== undefined) asked.set(id, { ...(at && { at }), source, by: actor() });
  drillLater(id, at !== undefined);
}

// Ends the one that is under way, or only that of one backup, and waits until its files are gone.
export async function stopDrill(id?: string, why?: string) {
  if (!now || (id && now.id !== id)) return;
  // One that a person asked for has nothing to do with the regular ones: it goes on when those are off or the settings are saved.
  if (id && !why && now.asked && !shared.updating && !shared.active.has(id) && (await read()).jobs.some((j) => j.id === id)) return;
  if (!now) return;
  now.why ??= why ?? (shared.updating ? "버전업 또는 대시보드 중지로 중단" : shared.runs.has(now.id) ? "같은 백업이 시작되어 양보" : shared.active.has(now.id) ? "백업 파일 삭제로 중단" : "훈련이 꺼졌거나 백업이 삭제되어 중단");
  now.run.abort.abort();
  await now.ended;
}

export function disableDrill(job: Job) {
  if (!job.drill) return;
  job.drillDir = job.drill.dir;
  delete job.drill;
}

// Keep the folder for manual tests. Never touch files, history or backup state.
export async function resetAutoDrillsOnce() {
  if ((await read()).autoDrillsReset) return;
  await update((d) => {
    if (d.autoDrillsReset) return;
    const active = d.jobs.filter((job) => job.drill);
    for (const job of active) disableDrill(job);
    d.autoDrillsReset = true;
    addAct(d, null, `자동 복원 테스트 초기화 (백업 카드 ${active.length}개)`, "did", "", { kind: "drill" });
  });
}

export const drillDue = (job: Job, state: RunState | undefined, at = Date.now()) =>
  (nextDrill(job, state) ?? Infinity) <= at;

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
async function inTurn(job: Job, records?: DrillRecord[]) {
  const places = placesOf(job);
  if (places.length < 2) return places;
  const last = new Map<string, number>();
  for (const r of records ?? await readDrills()) if (r.job === job.id && r.place && (r.result === "ok" || r.result === "failed") && !last.has(r.place)) last.set(r.place, Date.parse(r.at));
  return places.toSorted((a, b) => (last.get(a.id) ?? 0) - (last.get(b.id) ?? 0));
}

// Scheduled tests use the newest remaining backup. A manual selection must never be substituted.
async function newest(job: Job, pick: Pick) {
  const records = now!.asked || job.drill?.skipTested === false ? undefined : await readDrills();
  const places = await inTurn(job, records);
  for (const entry of await readHistory(job.id)) {
    if (pick.at && entry.at !== pick.at) continue;
    const name = entry.ok && !entry.gone && fileOf(entry.message);
    if (!name && !(entry.ok && !entry.gone && entry.names)) continue;
    for (const place of places) {
      const called = entry.names ? entry.names[place.id] : job.placeId ? undefined : name;
      if (!called || (pick.source && (place.id !== pick.source.place || called !== pick.source.name))) continue;
      check();
      const found = await locate(only(job, place), called);
      if (!found && (!now!.asked || (!pick.source && places.some((p) => p.placeOff)))) continue;
      Object.assign(now!.record, { place: place.id, where: job.called?.[place.id] || (place.drive ? cloudName(place.drive) : place.dest), file: called });
      if (!found) throw new Error("백업 파일이 저장 위치에 없음");
      // A skip is not a new verdict. A later failure or interruption needs another try.
      const previous = records?.find((r) => r.job === job.id && (r.place ?? FIRST_PLACE) === place.id && r.file === called && r.result !== "skipped");
      if (previous?.result === "ok") throw new SkipTest(ALREADY_TESTED);
      return found;
    }
    if (now!.asked) break;
  }
  throw new SkipTest("테스트할 백업 파일 없음");
}

async function unpack(job: Job, pick: Pick) {
  const { record } = now!;
  enter("find");
  const found = await plainOf(await newest(job, pick), job.id);
  const own = ownOf(job), into = path.join(own, "files");
  const whole = found.files.reduce((n, { bit }) => n + (bit?.size ?? 0), 0);
  Object.assign(record, { packed: whole, parts: found.files.filter(({ bit }) => bit).length, ...(found.folder && { folder: true }) });
  let done = 0;
  const save = async (bits: Bit[], to: string, part: number) => {
    const size = bits.reduce((n, b) => n + b.size, 0);
    const seen = new Transform({ transform(chunk: Buffer, _, go) { done += chunk.length; count(done, whole, "bytes", { share: (done / (whole || 1)) * part }); go(null, chunk); } });
    await saveBits(bits, seen, to);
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

// A stopped automatic test consumes its slot without replacing the last result.
async function consumeStopped(record: DrillRecord) {
  if (record.by !== undefined) return;
  await update((d) => {
    const job = d.jobs.find((j) => j.id === record.job);
    if (!job?.drill || (job.drill.from && Date.parse(job.drill.from) > Date.parse(record.at))) return;
    const next = drillSlot(job, record.at);
    if (next) job.drill.from = new Date(next).toISOString();
  }).catch((e) => console.error("stopped restore test not rescheduled", e));
}

// False: a backup came first, it has to wait again.
async function drill(id: string): Promise<boolean> {
  if (removing.has(id)) return true;
  // A scheduled turn waits for a manual request to finish saving before it takes that request.
  const pending = starting.get(id);
  if (pending) await pending.catch(() => {});
  const { jobs, state } = await read();
  if (starting.has(id)) return false;
  const job = jobs.find((j) => j.id === id), wish = asked.get(id), by = wish?.by;
  if (!job || removing.has(id) || shared.updating || (wish ? job.draft || job.method === "sync" : !drillDue(job, state[id]))) { asked.delete(id); return true; }
  if (shared.active.size || shared.reserved) return false;
  asked.delete(id);
  lined.delete(id);
  const run = newRun(), began = Date.now();
  run.name = `${job.name || id} (restore drill)`;
  run.tell = () => shared.changed?.();
  const record: DrillRecord = { id: randomUUID(), job: id, name: job.name, type: job.type, result: "stopped", at: new Date(began).toISOString(), durationMs: 0, message: "", ...(wish && { by }), dir: homeOf(job), steps: [] };
  let over = () => {};
  const mine: Now = { id, run, record, asked: !!wish, ended: new Promise((done) => { over = done; }) };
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
    await within(run, () => unpack(job, wish ?? {}));
    record.result = "ok";
  } catch (e) {
    const skip = !wish && e instanceof SkipTest;
    const little = e instanceof Little || (e as NodeJS.ErrnoException).code === "ENOSPC";
    if (run.abort.signal.aborted && !run.late) Object.assign(record, { result: "stopped", message: mine.why ?? "" });
    else Object.assign(record, { result: little || skip ? "skipped" : "failed", message: run.late ? "최대 시간을 넘어서 중단" : little ? NO_ROOM : (e as Error).message });
    if (record.result === "stopped") log(`${run.name}: stopped`);
    else if (!skip) console.error("restore drill", record.result, run.name, e);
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
    let next: number | null = null;
    if (result === "stopped") await consumeStopped(record);
    else await update((d) => {
      const its = d.jobs.find((j) => j.id === id);
      if (!its) return;
      const before = d.state[id]?.drill;
      const tested = { result, at, message, durationMs, ...(wish && { regular: before ? (before.regular === undefined ? { at: before.at, result: before.result } : before.regular) : null }), ...(result === "ok" && { file, files, size }) } satisfies Drilled;
      if (d.state[id]) d.state[id].drill = tested;
      next = nextDrill(its, { drill: tested });
      // A card without its first backup has no run state. Consume the empty slot
      // without inventing a backup result or overwriting a schedule just edited.
      if (!d.state[id] && !wish && its.drill && its.drill.from === job.drill?.from && next) its.drill.from = new Date(next).toISOString();
      addAct(d, its, result === "ok" ? `복원 훈련 성공 ${file}` : result === "skipped" ? `복원 훈련 건너뜀 ${message}` : `복원 훈련 실패 ${message}`, result === "ok" ? "ok" : result === "failed" ? "failed" : "off", "");
    }).catch(console.error);
    if (result === "failed") tellDrill(job, message, durationMs, next);
    now = undefined;
    over();
    sizes.delete(own);
    await sweep().catch((e) => console.error("restore drills not tidied up", e)); // a file that was held is let go of soon after
    shared.changed?.();
  }
  return true;
}

export function scheduleDrills(jobs: Job[], state: Record<string, RunState>, at = Date.now()) {
  for (const job of jobs) {
    if (job.drill?.time && now?.id !== job.id && !lined.has(job.id) && drillDue(job, state[job.id], at)) drillLater(job.id);
  }
}

// When the next one is due. One that runs or waits for its turn is asked again once its state is saved.
export const drillsAt = (jobs: Job[], state: Record<string, RunState>) => Math.min(...jobs.map((job) => (job.drill?.time ? nextDrill(job, state[job.id]) ?? Infinity : Infinity)));

// As soon as no backup runs, one after the other.
function drillLater(id: string, only = false) { // only: not when it was called off while it waited
  lined.add(id);
  line = line.then(async () => {
    do while (shared.active.size || shared.reserved) await new Promise((done) => setTimeout(done, 1000));
    while (!(only && !asked.has(id)) && !(await drill(id)));
    lined.delete(id);
  }).catch((e) => { lined.delete(id); asked.delete(id); console.error("restore drill", id, e); });
}

// What a drill could be held with, newest first. A kept backup is in the log until it is deleted; how many are kept at each place is known from the list.
async function kept(job: Job, pick: Pick) {
  if (job.draft) throw new Error("설정 필요");
  if (job.method === "sync") throw new Error("동기화 백업에는 복원 테스트 없음");
  const places = placesOf(job), many = new Map(places.map((p) => [p.id, 0]));
  const files: DrillReady["files"] = [], { keep } = counting(await read(), job);
  const seen = new Set<string>();
  for (const e of await readHistory(job.id)) {
    const name = e.ok && !e.gone && (fileOf(e.message) ?? Object.values(e.names ?? {})[0]);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const at = places.filter((p) => (e.names ? e.names[p.id] : !job.placeId) && many.get(p.id)! < keep).map((p) => p.id);
    for (const id of at) many.set(id, many.get(id)! + 1);
    if (pick.source) {
      const { place, name: stored } = pick.source;
      if (pick.at === e.at && at.includes(place) && (e.names ? e.names[place] : name) === stored) {
        files.push({ at: e.at, name: stored, size: e.size, places: [place] });
      }
    } else if (at.length) files.push({ at: e.at, name, size: e.size, places: at });
  }
  return { files };
}

// The room it takes and the room there is, before it begins. A zip on a disk tells how big it is inside; of one in a cloud that is reckoned.
export async function drillReady(id: string, pick: Pick): Promise<DrillReady> {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  const dir = homeOf(job), { files } = await kept(job, pick);
  const file = files.find((f) => f.at === pick.at) ?? files[0];
  if (!file) return { files, dir, problem: "테스트할 백업 파일 없음" };
  const choices = (await inTurn(job)).filter((p) => file.places.includes(p.id));
  const [place] = choices;
  const ready: DrillReady = { files, file: file.at, place: place?.id, dir, ...(pick.source && { scoped: true }) };
  try { drillOf({ drillDir: dir }, job); } catch (e) { return { ...ready, problem: (e as Error).message }; }
  if (!place) return { ...ready, problem: "백업 파일이 저장 위치에 없음" };
  let up = dir;
  while (!(await fs.stat(up).then((s) => s.isDirectory(), () => false)) && path.dirname(up) !== up) up = path.dirname(up);
  const disk = await fs.statfs(up).catch(() => null);
  if (disk) ready.free = disk.bavail * disk.bsize;
  try {
    const entry = (await readHistory(id)).find((e) => e.at === file.at);
    let found = await locate(only(job, place), entry?.names?.[place.id] ?? file.name);
    if (!found && !pick.source && choices.some((p) => p.placeOff)) {
      for (const other of choices.slice(1)) {
        found = await locate(only(job, other), entry?.names?.[other.id] ?? file.name);
        if (found) { ready.place = other.id; break; }
      }
    }
    if (!found) return { ...ready, problem: "백업 파일이 저장 위치에 없음" };
    const bits = found.files.flatMap(({ bit }) => bit ?? []), packed = bits.reduce((n, b) => n + b.size, 0);
    const spare = (n: number) => Math.ceil(n * (1 + FIXED.spare));
    if (found.folder) return { ...ready, packed, need: spare(packed), exact: true };
    if (bits.length === 1 && bits[0].at) return { ...ready, packed, need: spare((await sizeInZip(bits[0].at)).size), exact: true };
    const last = (await readDrills()).find((r) => r.job === id && r.result === "ok" && r.size && r.packed);
    return { ...ready, packed, need: packed + spare(packed * (last ? last.size! / last.packed! : GROWS)) };
  } catch (e) {
    return { ...ready, problem: (e as Error).message };
  }
}

// Without waiting for its day. Its turn comes like that of the others.
export async function drillNow(id: string, pick: Pick = {}) {
  checkDrillRemoval(id);
  if (starting.has(id)) throw new Error("이미 테스트 중이거나 차례를 기다리는 중");
  const request = requestDrill(id, pick);
  starting.set(id, request);
  try { await request; } finally { starting.delete(id); }
}
async function requestDrill(id: string, pick: Pick) {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  if (now?.id === id || asked.has(id)) throw new Error("이미 테스트 중이거나 차례를 기다리는 중");
  drillOf({ drillDir: homeOf(job) }, job); // the usual folder too must not lie around the original or the backups
  const { files } = await kept(job, pick), file = pick.at ? files.find((f) => f.at === pick.at) : files[0];
  if (!file) throw new Error("테스트할 백업 파일 없음");
  await update((d) => {
    const mine = d.jobs.find((j) => j.id === id);
    if (!mine) throw new Error("없는 백업");
    if (now?.id === id || asked.has(id)) throw new Error("이미 테스트 중이거나 차례를 기다리는 중");
    delete mine.drillRemoved;
    addAct(d, mine, "지금 훈련 누름");
  });
  asked.set(id, { ...pick, by: actor() });
  drillLater(id, true);
}
export async function stopDrillNow(id: string) {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (now?.id !== id && !asked.has(id)) return;
  await update((d) => addAct(d, job, "복원 훈련 직접 중단"));
  asked.delete(id);
  await stopDrill(id, "직접 중단");
}

// Where drills of a backup were ever held, also before another folder was chosen, or of one that is gone: only a folder named after that backup is ever looked at there.
type Rest = { job: string; at: string };
async function restsOf(id?: string): Promise<Rest[]> {
  const { jobs, trash } = await read();
  const places = new Map<string, Rest>();
  const add = (job: string, dir: string) => { if ((!id || job === id) && /^[\w-]+$/.test(job) && path.isAbsolute(dir)) { const at = path.join(dir, `restore-drill-${job}`); places.set(at, { job, at }); } };
  for (const job of [...jobs, ...(trash ?? []).map((t) => t.job)]) { add(job.id, drillHome); add(job.id, homeOf(job)); }
  for (const r of [...(await readDrills()), ...[await markedDrill()].flatMap((r) => r ?? [])]) add(r.job, r.dir ?? drillHome);
  const there = await Promise.all([...places.values()].map(async (rest) => (await fs.lstat(rest.at).then((s) => s.isDirectory(), () => false)) ? [rest] : []));
  return there.flat().filter(({ job }) => job !== now?.id); // that of the one that runs is no rest
}

// Takes the rests away. False: some could not be, they are tried again later.
const AGAIN = 10 * 60 * 1000;
let later: NodeJS.Timeout | undefined;
async function sweep(id?: string) {
  let all = true;
  for (const { at } of await restsOf(id)) {
    sizes.delete(at);
    await fs.rm(at, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).then(() => log(`restore drill: deleted what was left in ${at}`), (e) => { all = false; console.error("restore drill not tidied up", at, e); });
  }
  if (!all) {
    clearTimeout(later);
    later = setTimeout(() => void (line = line.then(() => sweep()).then(() => shared.changed?.(), console.error)), AGAIN);
    later.unref();
  }
  return all;
}

// How much is left of each backup. A rest does not change by itself, so it is measured once.
const sizes = new Map<string, number>();
export async function leftDrills() {
  const left = new Map<string, number>();
  for (const { job, at } of await restsOf()) {
    if (!sizes.has(at)) {
      let sum = 0;
      try { for await (const e of walk(at, [])) if (!e.folder) sum += await fs.stat(path.join(at, e.name)).then((s) => s.size, () => 0); } catch { /* it is being taken away */ }
      sizes.set(at, sum);
    }
    left.set(job, (left.get(job) ?? 0) + sizes.get(at)!);
  }
  return [...left].map(([job, bytes]) => ({ job, bytes }));
}

// No more regular drills of this backup, and nothing left of those there were. Its backup files and the records stay.
export async function removeDrill(id: string) {
  checkDrillRemoval(id);
  if (starting.has(id)) throw new Error("진행 중");
  removing.add(id);
  try { await clearDrill(id); } finally { removing.delete(id); }
}
async function clearDrill(id: string) {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (job.drillRemoved && !job.drill && !asked.has(id) && now?.id !== id) return;
  const own = ownOf(job);
  asked.delete(id);
  await stopDrill(id, "복원 훈련 제거로 중단");
  sizes.delete(own);
  // A custom folder might not occur in any drill record.
  const folder = await fs.lstat(own).then((s) => s.isDirectory(), (e) => {
    if (e.code !== "ENOENT") throw new Error("지우지 못한 파일이 있음");
    return false;
  });
  if (folder) await fs.rm(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => { throw new Error("지우지 못한 파일이 있음"); });
  if (!await sweep(id)) throw new Error("지우지 못한 파일이 있음");
  await update((d) => {
    const mine = d.jobs.find((j) => j.id === id);
    if (!mine) throw new Error("없는 백업");
    addAct(d, mine, "복원 훈련 제거");
    disableDrill(mine);
    mine.drillRemoved = true;
  });
}

// What one left behind that was cut off with the program. It is written down too, and so is the last one from before there were records.
export async function tidyDrills() {
  const { jobs, state } = await read();
  try {
    const cut = await markedDrill();
    const known = await readDrills();
    if (cut && !known.some((r) => r.id === cut.id)) await addDrill({ ...cut, result: "stopped", message: "프로그램이 꺼져서 중간에 멈춤", steps: cut.steps.map((s) => (s.ms || s.result === "none" ? s : { ...s, result: "stopped" as const })) });
    if (cut && !known.some((r) => r.id === cut.id && r.result !== "stopped")) await consumeStopped(cut);
    if (cut) await markDrill(null);
    for (const job of jobs) {
      const old = state[job.id]?.drill;
      if (old && !known.some((r) => r.job === job.id)) await addDrill({ id: randomUUID(), job: job.id, name: job.name, type: job.type, ...old, steps: [] });
    }
  } catch (e) {
    console.error("restore drills not written down", e);
  }
  await sweep().catch((e) => console.error("restore drills not tidied up", e));
}
