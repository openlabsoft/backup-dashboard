import { randomUUID } from "node:crypto";
import path from "node:path";
import { actor, as } from "./actor";
import { always, isCancel, newRun, sleep, within } from "./cancel";
import { judged } from "./chain-log";
import { notCopying } from "./copies";
import { cancel, start } from "./engine";
import { setMark } from "./file-marks";
import { answers as giteaAnswers, isUp, serviceState, startService, stopService } from "./gitea";
import { waitingDrills } from "./drill";
import { inDocker } from "./drill-kinds";
import { ALREADY_TESTED, readDrills } from "./drill-log";
import { log } from "./log";
import { answers, waitForAnswer } from "./perforce";
import { PRE_NAME } from "./pre";
import { addRestore, markedRestore, type Put, readRestores, type Under } from "./restore-log";
import { clearWork, exchange, InUse, isPut, nameOld, putBack, sizeIn, there, whyNotPut, workFor } from "./restore-place";
import { heldWhy, holdersOf } from "./restore-hold";
import { intoFor } from "./restore-servers";
import type { RestoreInto, RestoreLive, RestoreRecord, RestoreStep, RestoreView } from "./restore-types";
import { type Chosen, close, type Doing, enter, filesOf, jobById, namesOf, NO_FILE, NO_ROOM, NO_ROOM_THERE, otherPlace, pickOf, remember, unpack, whereTo } from "./restore-unpack";
import { addAct, shared, update } from "./store";
import type { DrillRecord, Job, LogEntry } from "./types";
import { BROKEN_ZIP } from "./zip-index";

// Puts a kept backup back to where its card takes it from, in three parts.
// 1. What is there now is backed up, unless that was switched off. When that fails, nothing is restored.
// 2. The kept one is tried out in the folder for restore tests, as any other backup is, see drill.ts. Nothing stays of it but its record.
// 3. It is unpacked beside the original folder and checked once more. Then the original folder gets another name and the new one takes its place. The old one is never deleted, and comes back when anything fails.
// Each part is started by somebody. The first two can come in any order, and the third one needs both.
const WAITS = 24 * 60 * 60 * 1000; // for the next part, and as long a test counts; what was unpacked goes away after that

export type Part = "save" | "unpack";
// asks: nothing runs, it rests between two parts; ready: it is unpacked and only has to be put in place; dropped: somebody gave it up while it rested.
type Now = Doing & { file?: Chosen; from?: string; asks?: boolean; ready?: boolean; dropped?: boolean; saving?: boolean; said?: string; why?: string; doing?: RestoreLive["doing"]; into?: (work?: string) => RestoreInto[] | undefined; timer?: NodeJS.Timeout; ended: Promise<void>; end: () => void };
let now: Now | undefined;
// A backup of what is there that was made, while a later part failed or was stopped: it counts for the next try with the same file.
let before: { job: string; file: string; step: RestoreStep; saved: string } | undefined;

const live = (): RestoreLive | null => {
  if (!now) return null;
  const { run: { progress, abort, final }, record: { job, name, type, at, where, steps, packed, file, how, dock, puts, saved, to: into }, asks, said, doing, part: [from, to] = [0, 1] } = now;
  return { job, name, type, at, where, steps, packed, file: file ?? now.file?.name, how, dock, puts, saved, ...(into && { to: into, dir: now.dir }), ...(now.file && { pick: { at: now.file.at, ...(now.from && { place: now.from }) } }), share: from + (progress.share ?? 0) * (to - from), done: progress.done, total: progress.total, ...(said && { said }), ...(doing && { doing }), into: !now.puts ? now.into?.(now.work) : now.puts.length > 1 ? now.puts.map(({ at, from }) => ({ at, path: from })) : undefined, ...(now.work && { works: [now.work, ...(now.more ?? [])] }), ...(asks && (now.ready ? { asks } : { rests: true as const })), ...(final && { final }), ...(abort.signal.aborted && { stopping: true }) };
};
// While it rests a backup may run.
export const restoring = (id: string) => !!now && !now.asks && now.record.job === id;
// The last test of each file at each place. One that was only passed over, for it was tested before, says nothing new.
async function testsNow() {
  const all = new Map<string, DrillRecord>();
  for (const r of await readDrills()) {
    if (Date.now() - Date.parse(r.at) - r.durationMs > WAITS) continue;
    const key = JSON.stringify([r.job, r.place, r.file]);
    if (r.file && r.message !== ALREADY_TESTED && !all.has(key)) all.set(key, r);
  }
  return [...all.values()];
}
async function testOf(job: Job, file: Chosen, from?: string) {
  const names = (await namesOf(job, file)).filter(({ place }) => !from || place.id === from);
  return (await testsNow()).find((r) => r.job === job.id && r.result === "ok" && names.some(({ place, name }) => r.place === place.id && r.file === name));
}
export const restoreView = async (): Promise<RestoreView> => ({ records: await readRestores(), now: live(), tests: await testsNow(), waits: waitingDrills() });

const hold = (mine: Now) => shared.active.add(mine.record.job), letGo = (mine: Now) => shared.active.delete(mine.record.job);
const NOT_NOW = "백업 중. 끝난 뒤 가능";
function mayBegin(id: string) {
  if (shared.updating || shared.reserved) throw new Error("버전업 중. 끝난 뒤 가능");
  if (shared.active.has(id)) throw new Error(NOT_NOW);
  notCopying(id);
}

// The first part, when it is done. Skipped is not done.
const savedIn = ({ steps }: RestoreRecord) => steps.find((s) => s.id === "save" && s.result === "ok" && s.ms);

// e: it did not get to its end. What it made itself goes away, and the backup that was locked meanwhile is as it was.
async function finish(mine: Now, e?: unknown) {
  const { record, run } = mine;
  clearTimeout(mine.timer);
  const step = savedIn(record), { saved } = record;
  before = (e !== undefined || record.to) && !mine.dropped && step && saved && mine.file ? { job: record.job, file: mine.file.at, step, saved } : undefined;
  record.file ??= mine.file?.name;
  if (e !== undefined) {
    const stopped = isCancel(e) || (run.abort.signal.aborted && !run.final);
    Object.assign(record, { result: stopped ? "stopped" : "failed", message: stopped ? mine.why ?? "" : (e as NodeJS.ErrnoException).code === "ENOSPC" ? (record.to ? NO_ROOM_THERE : NO_ROOM) : (e as Error).message });
    if (stopped) log(`${run.name}: stopped`); else console.error("restore failed", run.name, e);
    if (record.file && (e as Error).message === BROKEN_ZIP) await judged(record.job, record.file, true).catch(console.error);
    close(mine, stopped ? "stopped" : "failed");
    const left = []; // it could not be given its name back: then it is told where it is
    for (const one of mine.puts ?? []) if (one.old && (await there(one.old).catch(() => true))) left.push({ at: one.at, old: one.old });
    record.puts = left;
  }
  await always(async () => {
    await unlock(mine);
    await clearWork(mine);
    await written(record);
  }).catch((e) => console.error("restore not tidied up", e));
  letGo(mine);
  now = undefined;
  mine.end();
  shared.changed?.();
}
async function written(record: RestoreRecord) {
  record.durationMs = Date.now() - Date.parse(record.at);
  await addRestore(record).then(() => remember(null)).catch((e) => console.error("restore not written down", e));
  const { result, message, file, by, job: id, name } = record;
  await update((d) => addAct(d, { id, name }, result === "ok" ? `복원 완료 ${file}` : result === "failed" ? `복원 실패 ${message}` : "복원 중단", result === "ok" ? "ok" : result === "failed" ? "failed" : "off", by, { kind: "drill" })).catch(console.error);
}

// ---- 1. and 2.

const freshRun = (name = "") => Object.assign(newRun(), { name, tell: () => shared.changed?.() });
// part: only this one, and it goes on with what rests for the same file. Without it both are done, save: the first one as well.
// test: the one that went well, and then it is put in place too once it is unpacked. to: it goes to another folder, and what is there now stays as it is.
type To = { dir: string; at: string }; // dir: what was chosen; at: the new folder in it
export async function restoreNow(id: string, at?: string, from?: string, save = true, part?: Part, test?: DrillRecord, to?: To) {
  if (part && now?.asks) {
    if (now.record.job === id && (!at || (at === now.file?.at && from === now.from))) return again(now, part, test, to);
    mayBegin(id);
    await stopRestore(now.record.job, "다른 복원을 시작해 중단");
  }
  if (now) throw new Error(now.record.job === id ? "이미 복원 중" : "다른 백업 복원 중. 끝난 뒤 가능");
  mayBegin(id);
  const record: RestoreRecord = { id: randomUUID(), job: id, name: "", type: "folder", result: "stopped", at: new Date().toISOString(), durationMs: 0, message: "", by: actor(), puts: [], steps: [] };
  let end = () => {};
  const ended = new Promise<void>((done) => { end = done; }), mine: Now = { run: freshRun(), record, from, ended, end: () => end() };
  now = mine;
  hold(mine); // no backup of it begins, and none of its files is deleted or moved meanwhile
  try {
    const job = await jobById(id), file = pickOf(await filesOf(job), at, from);
    if (!file) throw new Error(NO_FILE);
    Object.assign(record, { name: job.name, type: job.type });
    await aim(mine, job, to);
    mine.run.name = `${job.name || id} (restore)`;
    mine.file = file;
    const kept = part === "unpack" && savedFor(id, file);
    if (kept) Object.assign(record, { steps: [kept.step], saved: kept.saved });
    if (test || to) tried(record, test);
    await update((d) => addAct(d, job, `복원 시작 ${file.name}`, "did", undefined, { kind: "drill" }));
    void work(mine, job, part ? [part] : ["save", "unpack"], save || !!part, !!test || !!to);
  } catch (e) {
    letGo(mine);
    now = undefined;
    end();
    throw e;
  }
  shared.changed?.();
}

// Where it goes: to the original folders, or to the new one.
async function aim(mine: Now, job: Job, to?: To) {
  const { puts, spots, why } = to ? { puts: [to.at], spots: [], why: "" } : await whereTo(job);
  if (why) throw new Error(why);
  Object.assign(mine.record, { puts: puts.map((at) => ({ at })), to: to?.at });
  mine.dir = to?.dir;
  const first = to ? "" : await workFor(path.resolve(job.source));
  mine.into = to ? undefined : (work = first) => intoFor(spots, work);
}
const savedFor = (id: string, file: Chosen) => (before?.job === id && before.file === file.at && Date.now() - Date.parse(before.step.at) < WAITS ? before : undefined);
// What the record says of its test. Without a backup of what is there now that part was left out.
function tried(record: RestoreRecord, test?: DrillRecord) {
  if (!record.steps.some((s) => s.id === "save")) record.steps.unshift({ id: "save", at: new Date().toISOString(), ms: 0, result: "none" });
  if (!test) { record.steps.push({ id: "tried", at: new Date().toISOString(), ms: 0, result: "none" }); return; }
  const { at, durationMs, how, dock, maker, made, facts, box } = test;
  record.steps.push({ id: "tried", at, ms: Math.max(1, durationMs), result: "ok" });
  Object.assign(record, { how: inDocker(record.type) && how !== "docker" ? "unzip" : undefined, dock, maker, made, facts, box });
}

const AFTER = ["save", "put"];
// The next part of one that rests, or the same one once more: then what it made the last time goes first.
async function again(mine: Now, part: Part, test?: DrillRecord, to?: To) {
  const { record } = mine, { job: id } = record;
  mayBegin(id);
  clearTimeout(mine.timer);
  hold(mine);
  Object.assign(mine, { asks: false, said: undefined, run: freshRun(mine.run.name) });
  shared.changed?.();
  try {
    const job = await jobById(id);
    record.steps = record.steps.filter((s) => s.id !== "put" && AFTER.includes(s.id) !== (part === "save"));
    if (part === "save") record.saved = undefined;
    else {
      const old = { work: mine.work, more: mine.more, ids: mine.ids, puts: mine.puts };
      mine.ready = false;
      await clearWork(old);
      Object.assign(mine, { work: undefined, more: undefined, ids: undefined, puts: undefined });
      if (to || record.to) await aim(mine, job, to);
      record.puts = record.puts.map(({ at }) => ({ at }));
      Object.assign(record, { how: undefined, dock: undefined, maker: undefined, made: undefined, facts: undefined, box: undefined });
      if (test || to) tried(record, test);
    }
    void work(mine, job, [part], true, !!test || !!to);
  } catch (e) { await finish(mine, e); throw e; }
}

async function work(mine: Now, job: Job, parts: Part[], save = true, go = false) {
  let part = parts[0];
  try {
    for (part of parts) {
      if (part === "unpack") {
        await within(mine.run, () => unpack(mine, job, mine.file!));
        await judged(job.id, mine.record.file!, false).catch(console.error);
      } else if (save && (await there(job.source))) await backUp(mine, job);
      else await within(mine.run, async () => enter(mine, "save", "none"));
    }
    if (!go) await rest(mine);
  } catch (e) {
    // What was unpacked and found sound is not lost with a backup that failed or was stopped: that one can be tried again.
    if (part !== "save" || !mine.ready || mine.dropped) return finish(mine, e);
    const stopped = isCancel(e) || mine.run.abort.signal.aborted;
    if (!stopped) console.error("backup before a restore failed", mine.run.name, e);
    close(mine, stopped ? "stopped" : "failed");
    mine.run = freshRun(mine.run.name);
    await rest(mine, stopped ? undefined : (e as Error).message).catch((e) => finish(mine, e));
    return;
  }
  if (go) await take(mine, job);
}

// The part is over. said: why it did nothing.
async function rest(mine: Now, said?: string) {
  if (mine.puts) await nameOld(mine.puts);
  if (mine.run.abort.signal.aborted) throw new Error(mine.why);
  close(mine, said ? "failed" : "ok");
  mine.ready = !!mine.puts;
  if (mine.puts) mine.record.puts = mine.puts.map(({ at, old }) => ({ at, old }));
  mine.run.final = false;
  mine.said = said;
  mine.asks = true;
  letGo(mine);
  clearTimeout(mine.timer);
  mine.timer = setTimeout(() => void stopRestore(mine.record.job, "24시간 동안 이어서 하지 않아 중단"), WAITS).unref();
  await remember(mine);
  shared.changed?.();
}
// ---- 3. The exchange

// save: what is there now has to be backed up, when it is not yet. at, from: the file and its place, when none rests.
// dir: a folder to restore into instead. Then what is there now needs no backup, and the file no test, for it is checked while it is unpacked and nothing is exchanged.
export async function restoreGo(id: string, save = true, at?: string, from?: string, dir?: string) {
  const mine = now, same = !!mine && mine.record.job === id && (!at || (at === mine.file?.at && from === mine.from));
  if (mine && !mine.asks) throw new Error(mine.record.job === id ? "이미 복원 중" : "다른 백업 복원 중. 끝난 뒤 가능");
  if (!same && !at) throw new Error("확인할 복원 없음");
  mayBegin(id);
  if (same && mine.ready && (dir ?? "") === (mine.dir ?? "")) {
    if (!dir && isBare(mine.record.steps, mine.record.puts.some(({ old }) => old), save)) mine.record.steps = [{ id: "save", at: new Date().toISOString(), ms: 0, result: "none" }, ...mine.record.steps.filter((s) => s.id !== "save")];
    mine.asks = false;
    mine.said = undefined;
    clearTimeout(mine.timer);
    hold(mine);
    mine.record.steps = mine.record.steps.filter((s) => s.id !== "put"); // of a try before
    shared.changed?.();
    void as(mine.record.by, async () => jobById(id).then((job) => take(mine, job), (e) => finish(mine, e)));
    return;
  }
  const job = await jobById(id), file = same ? mine.file : pickOf(await filesOf(job), at, from);
  if (!file) throw new Error(NO_FILE);
  const test = await testOf(job, file, from);
  if (dir) {
    const { at: to, why } = await otherPlace(job, dir);
    if (why) throw new Error(why);
    return restoreNow(id, at, from, true, "unpack", test, { dir, at: to });
  }
  if (!test) throw new Error("복원 테스트 먼저");
  const { puts, why } = await whereTo(job), kept = savedFor(id, file);
  if (why) throw new Error(why);
  isBare(same ? mine.record.steps : kept ? [kept.step] : [], (await Promise.all(puts.map(there))).some(Boolean), save);
  const held = heldWhy(await holdersOf(puts, job.service)); // before hours of unpacking
  if (held) throw new Error(held);
  await restoreNow(id, at, from, true, "unpack", test);
}
// Whether it goes on without a backup of what is there now. Not when one is wanted, or when it was tried and failed.
function isBare(steps: RestoreStep[], something: boolean, save: boolean) {
  const its = steps.find((s) => s.id === "save");
  if (its && ((its.result === "ok" && its.ms) || its.result === "none")) return false;
  if (something && (save || its?.result === "failed")) throw new Error("현재 데이터 백업 먼저");
  return true;
}
async function take(mine: Now, job: Job) {
  try {
    await within(mine.run, () => put(mine, job));
    await finish(mine);
  } catch (e) {
    // Nothing was changed: it can be tried again once what kept it from it is out of the way.
    if (!mine.run.abort.signal.aborted && e instanceof InUse) await rest(mine, (e as Error).message).catch((e) => finish(mine, e));
    else await finish(mine, e);
  }
}

const notSaved = (why: string) => new Error(`현재 데이터 백업 실패. 복원하지 않음: ${why}`);
// In the way and to the places that the card has, as a file of its own beside the ordinary backups, see pre.ts. Nothing older goes for it. It is locked, so that nobody deletes it by accident.
async function backUp(mine: Now, job: Job) {
  await within(mine.run, async () => enter(mine, "save"));
  await remember(mine);
  let ended: LogEntry | undefined;
  letGo(mine);
  mine.saving = true;
  try {
    if (!(await start(job.id, false, undefined, (entry) => { ended = entry; }))) throw new Error(NOT_NOW);
    while (shared.active.has(job.id)) await new Promise((done) => setTimeout(done, 200));
  } catch (e) { throw notSaved((e as Error).message); } finally { mine.saving = false; hold(mine); }
  if (mine.run.abort.signal.aborted) throw new Error(mine.why);
  const { ok, at, message } = ended ?? {}, file = ok && (await filesOf(job)).find((f) => f.at === at);
  if (!file) throw notSaved(ok ? "백업 파일 없음" : message ?? "결과 모름");
  for (const { place, name } of await namesOf(job, file)) {
    await setMark({ job: job.id, place: place.id, name }, job, { lock: true, note: PRE_NAME });
    mine.record.saved ??= name;
  }
}
async function unlock(mine: Under) {
  const { job: id, name } = mine.record;
  for (const at of mine.locked ?? []) await setMark(at, { id, name }, { lock: false }).catch((e) => console.error("backup not unlocked", e));
  mine.locked = undefined;
}

// Whether the server itself answers, whatever is said of its service.
const answering = async ({ type, address, healthUrl }: Job) => (type === "perforce" ? answers(address) : type === "gitea" && healthUrl ? isUp(healthUrl) : false);
const answersAgain = async ({ type, address, healthUrl }: Job) => { if (type === "perforce") await waitForAnswer(address); else if (type === "gitea" && healthUrl) await giteaAnswers(healthUrl); };
async function surelyOff(job: Job) {
  if (job.service && (await serviceState(job.service)) === "RUNNING") throw new Error(`"${job.service}" 서비스가 꺼지지 않음`);
  for (let n = 0; await answering(job); n++) { if (n === 5) throw new Error("서비스를 껐는데도 서버가 응답함. 서비스 이름 또는 서버 주소 문제"); await sleep(1000); }
}

// It only gets its name. Nothing was there.
async function putNew(mine: Now) {
  const { record, run } = mine, puts = mine.puts!;
  if (await there(record.to!)) throw new Error(`같은 이름의 폴더가 이미 있음: ${record.to}`);
  run.final = true;
  await always(async () => {
    mine.putting = true; // stays so when all went well: cut off from here on, it is there
    await remember(mine);
    try { await exchange(puts); } catch (e) { mine.putting = false; throw e; }
    record.result = "ok";
    close(mine, "ok");
  });
}
async function put(mine: Now, job: Job) {
  const { record, run } = mine, puts = mine.puts!;
  if (record.to) return putNew(mine);
  enter(mine, "put");
  for (const { at } of puts) { const why = await whyNotPut(job, at, job.type === "gitea"); if (why) throw new Error(why); }
  const held = heldWhy(await holdersOf(puts.map(({ at }) => at), job.service));
  if (held) throw new InUse(held);
  run.final = true; // from here on it is not stopped any more
  await always(async () => {
    const service = job.service, ran = !!service && (await serviceState(service)) !== "STOPPED";
    const mark = (stoppedService?: string) => update((d) => { d.state[job.id] = { ...d.state[job.id], stoppedService }; }); // it is switched on again also when the program is cut off
    await nameOld(puts);
    mine.putting = true;
    await remember(mine);
    if (ran) { await mark(service); log(`switching off "${service}" for a restore`); }
    let problem: unknown, on = false;
    const now = (doing: Now["doing"]) => { mine.doing = doing; shared.changed?.(); };
    try {
      if (ran) { now("off"); await stopService(service); }
      await surelyOff(job);
      now("swap");
      await exchange(puts);
      if (ran) now("on");
      if (ran) await startService(service).then(() => answersAgain(job)).then(() => { on = true; }, async (e) => { await stopService(service).catch(console.error); await putBack(puts); throw e; });
    } catch (e) { problem = e; }
    if (on) await mark(undefined);
    else if (ran) await startService(service).then(() => mark(undefined), (e) => { problem ??= e; });
    mine.putting = false;
    mine.doing = undefined;
    await remember(mine);
    if (problem) throw problem;
    record.result = "ok"; // whatever comes now, the data is back
    now("size");
    await settled(record, puts);
    close(mine, "ok");
  });
}
async function settled(record: RestoreRecord, puts: Put[]) {
  record.puts = puts.map(({ at, old }) => ({ at, old }));
  for (const one of record.puts) if (one.old) one.bytes = await sizeIn(one.old).catch(() => undefined);
}

// ----

export async function stopRestore(id?: string, why = "버전업 또는 대시보드 중지로 중단") {
  const mine = now;
  if (!mine || (id && mine.record.job !== id)) return;
  if (mine.asks) {
    mine.asks = false;
    mine.dropped = true;
    mine.why = why;
    if (!mine.said) mine.run.abort.abort();
    await finish(mine, new Error(mine.said ?? why));
  } else if (!mine.run.final && !mine.run.abort.signal.aborted) {
    mine.why = why;
    if (!id) mine.dropped = true; // the program ends: it does not rest
    mine.run.abort.abort();
    if (mine.saving) await cancel(mine.record.job).catch(() => {});
    shared.changed?.();
  }
  if (!id) await mine.ended;
}

// One that was cut off with the program. What was exchanged completely stays, else all is as it was before.
export async function tidyRestores() {
  const under = await markedRestore();
  if (!under) return;
  const { record, puts = [] } = under;
  if ((await readRestores()).some((r) => r.id === record.id)) return void await remember(null);
  const whole = !!under.putting && puts.length > 0 && (await isPut(puts));
  if (under.putting && !whole) await putBack(puts);
  if (whole) await settled(record, puts); else record.puts = [];
  Object.assign(record, { result: whole ? "ok" : "stopped", message: whole ? "" : "프로그램이 꺼져서 중간에 멈춤", steps: record.steps.map((s) => (s.ms || s.result === "none" ? s : { ...s, result: whole ? "ok" : "stopped" })) });
  await unlock(under);
  await clearWork(under);
  await written(record);
}