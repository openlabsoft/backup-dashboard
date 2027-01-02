import fs from "node:fs/promises";
import { unlocked } from "./file-marks";
import { actor, as } from "./actor";
import { archiveAfter, archiveAt, archiveDue } from "./archive";
import { Cancelled, check, enter, isCancel, newRun, type Run, watch, within } from "./cancel";
import { settle } from "./changed";
import { alarm, onSlept } from "./clock";
import { cutsAt, tellCuts } from "./cuts";
import { fullAt, tellFullSoon } from "./disk-full";
import { programDrill } from "./drill-kinds";
import { makerOf } from "./drill-pack";
import { drillAgain, drillsAt, resetAutoDrillsOnce, scheduleDrills, stopDrill, tidyDrills } from "./drill";
import { kindsOf, partsOf } from "./file-kind";
import { type Done, type Mark, type Phase, ranOut, startContainers } from "./fill";
import { FIXED } from "./fixed";
import { byItself, checkInside, checkSettings, startService } from "./gitea";
import { isHeld } from "./held";
import { list } from "./job-list";
import { fetchLatest } from "./latest";
import { limitsNow } from "./limits";
import { log, warn } from "./log";
import { learnUsual } from "./odd";
import { readDest } from "./marker";
import { tell, tellOdd, tellRoom } from "./notify";
import { kakaoAt, keepKakao } from "./notify-kakao";
import { checkPerforce } from "./perforce";
import { FIRST_PLACE, isMany } from "./places";
import { preJob } from "./pre";
import { forgetOldest } from "./records-read";
import { rehearse } from "./rehearse";
import { REMOTE, startRemote } from "./remote";
import { tidyRestores } from "./restore";
import { lookAgain, shortOnes } from "./room";
import { nextTime, settled, wokeUp } from "./schedule";
import { QUEUED } from "./status";
import { alsoOf, fileOf, placeName, stepEntry, steps, stepText } from "./steps";
import { addAct, addLog, type Data, emptyTrash, read, saved, shared, tempOf, tidyActs, tidyAt, trashFull, update } from "./store";
import { testHeld } from "./test-held";
import { tidyFailed } from "./tidy-failed";
import { runDrive } from "./to-cloud";
import { runDisk } from "./to-disk";
import { runMany } from "./to-many";
import { outNow } from "./went";
import type { Act, Job, LogEntry, RunState, StepId, Trial, Out } from "./types";
import { isRemote } from "./validate";
import { learnWays } from "./ways";

// Runs the backups, one at a time and when they are due, and tells how they stand.
export const RETURNED = "되살린 카드 확인 필요"; // it could delete older backups of the PC it came from
const TICK = Number(process.env.BACKUP_TICK_MS) || FIXED.tick;

async function checkSource(job: Job) {
  const items = await fs.readdir(job.source).catch((e: NodeJS.ErrnoException) => {
    throw new Error(`원본 폴더를 열 수 없음: ${job.source} (${e.code})`);
  });
  // Nothing to back up is no fault of a folder. But one that is kept equal would lose all that was saved.
  if (!items.length && (job.type !== "folder" || job.method === "sync")) throw new Error("원본 폴더가 비어 있어서 멈춤");
  for (const also of alsoOf(job)) await fs.readdir(also).catch((e: NodeJS.ErrnoException) => { throw new Error(`추가한 폴더를 열 수 없음: ${also} (${e.code})`); });
}

export async function run(saved: Job, phase: Phase, auto: boolean): Promise<Done> {
  const job = { ...saved, tempDir: tempOf(saved) };
  await phase("look");
  if (isHeld(job.type)) await testHeld(job);
  else if (!isRemote(job.type)) await checkSource(job);
  const mark: Mark = (stoppedService) => setState(job.id, { stoppedService });
  if (job.type === "gitea") {
    checkSettings(job);
    if (!byItself(job)) await checkInside(job);
  }
  if (job.type === "perforce") await checkPerforce(job);
  let note = "";
  if (job.type === "folder" && job.latest && !job.pre) { // what is there now is to be kept as it is
    await phase("latest");
    note = await fetchLatest(job.source, job.skip);
  }
  const state = (await read()).state[job.id];
  const done = await (isMany(job) ? runMany(job, phase, mark, state, auto, (change) => (job.pre ? recount(job.id, change.saved) : setState(job.id, change))) : job.drive ? runDrive(job, phase, mark, state && { same: state.same, count: state.count }) : runDisk(job, phase, mark));
  if (!isMany(job) && (job.placeId || job.more?.length)) {
    const name = fileOf(done.message);
    if (name) done.names = { [job.placeId ?? FIRST_PLACE]: name };
  }
  return note ? { ...done, message: `${done.message}. ${note}` } : done;
}

const setState = (id: string, change: Partial<RunState>, entry?: LogEntry) =>
  update((d) => {
    if (!d.jobs.some((j) => j.id === id)) return;
    if (change.status === "running") delete d.trials?.[id]; // the real one says more
    d.state[id] = { ...d.state[id], ...change } as RunState;
    if (entry) addLog(d, id, entry);
    if (change.status && change.status !== "running") settle(d, id);
  });

// With one ordinary place the state itself tells of that. Only what lies in those for a backup before a restore is told apart.
async function asideOnly({ id, more }: Job) {
  const its = Object.entries((await read()).state[id]?.saved ?? {}).filter(([at]) => more?.some((p) => p.id === at));
  return its.length ? Object.fromEntries(its) : undefined;
}

// Of a backup before a restore a place only learns how many lie there now.
const recount = (id: string, saved: RunState["saved"]) => update((d) => {
  const state = d.state[id], all = state?.saved ?? {}, own = d.jobs.find((j) => j.id === id)?.preTo?.place;
  for (const [place, one] of Object.entries(saved ?? {})) if (one.ok && one.count !== undefined && (all[place] || place === own)) all[place] = { ...all[place] ?? one, count: one.count };
  if (state && Object.keys(all).length) state.saved = all;
});
// After it the card stands as it did before: its schedule and how its last backup went are not changed by it.
const putBack = (id: string, was: RunState | undefined, count?: number, entry?: LogEntry) => update((d) => {
  if (!d.jobs.some((j) => j.id === id)) return;
  if (was) { const { status, phase, step, message, startedAt, finishedAt } = was; d.state[id] = { ...d.state[id], status, phase, step, message, startedAt, finishedAt, ...(count !== undefined && { count }) }; } else delete d.state[id];
  if (entry) addLog(d, id, entry);
});

// Told once the state is saved, so that the next time is the right one.
async function report(id: string, entry: LogEntry) {
  const { jobs, state } = await read();
  const job = jobs.find((j) => j.id === id);
  if (job) tell(job, entry, nextTime(job, state[id]));
}

// Not tried again after the retry time: the next one is at the next set time.
const setCancelled = (id: string, began: number, step?: StepId, out?: Out) =>
  update((d) => {
    const job = d.jobs.find((j) => j.id === id);
    if (!job) return;
    const now = new Date().toISOString();
    const { message } = new Cancelled();
    d.state[id] = { ...d.state[id], status: "cancelled", phase: undefined, step, message, noSpace: false, finishedAt: now };
    job.scheduledFrom = now;
    addLog(d, id, { ok: false, cancelled: true, at: new Date(began).toISOString(), message, durationMs: Date.now() - began, ...(out && { out }) });
    settle(d, id);
  });

export async function cancel(id: string) {
  const current = shared.runs.get(id);
  if (!current) throw new Error("백업 중이 아님");
  if (current.final) throw new Error("백업이 이미 저장되어 취소할 수 없음");
  if (current.abort.signal.aborted) return;
  log(`${id}: cancel asked for by ${actor() || "nobody signed in"}, at step ${current.progress.step}`);
  current.progress.stopped ??= current.progress.step;
  current.abort.abort();
  if (current.trial) {
    if (!current.begun) {
      shared.active.delete(id);
      shared.runs.delete(id);
    }
    return shared.changed?.();
  }
  if (current.begun) return setState(id, { phase: "취소하는 중" });
  // Still waiting for its turn: nothing to stop.
  try {
    await (current.back ?? (() => setCancelled(id, Date.now())))();
  } finally {
    shared.active.delete(id);
    shared.runs.delete(id);
  }
}

// One after the other. While an update waits or is under way none begins: it steps aside, so that what is behind it can end, and gets its turn again after that.
function inTurn(current: Run, work: () => Promise<void>) {
  const turn = async () => {
    await settled(current.abort.signal);
    if (current.abort.signal.aborted) return; // cancelled while it waited
    if (shared.reserved || shared.updating) return void shared.parked.push(line);
    await work();
  };
  const by = current.by = actor();
  const line = () => as(by, () => { shared.queue = shared.queue.then(turn); });
  line();
}

// `auto`: its time had come, nobody asked for it. `pre`: it is the one before a restore, see pre.ts, and is told how it went, unless it was cancelled.
export async function start(id: string, auto = false, started?: (at: string) => void, pre?: (ended: LogEntry) => void): Promise<boolean> {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  if (shared.active.has(id)) return false;
  if ((await read()).jobs.some((j) => j.id === id && j.returned)) throw new Error(RETURNED);
  if (shared.active.has(id)) return false; // meanwhile
  shared.active.add(id);
  const current = newRun();
  current.auto = auto;
  shared.runs.set(id, current);
  const startedAt = new Date().toISOString(), was = pre && (await read()).state[id], back = (count?: number, entry?: LogEntry) => putBack(id, was, count, entry);
  if (pre) Object.assign(current, { back, pre: true });
  try {
    await setState(id, { status: "running", phase: QUEUED, step: undefined, message: "", startedAt, finishedAt: undefined });
  } catch (e) {
    shared.active.delete(id);
    shared.runs.delete(id);
    throw e;
  }
  started?.(startedAt);
  inTurn(current, async () => {
    current.begun = true;
    const began = Date.now(), unwatch = watch(current, limitsNow().hours);
    await stopDrill(id); // it reads the files of this very backup
    let ended: LogEntry | undefined; // not for a cancelled one: whoever did that knows
    let list: ReturnType<typeof steps> = [];
    const learn = (entry?: LogEntry) => learnUsual(id, current, entry).then((hold) => { if (hold && current.job) tellOdd(current.job, hold); }, (e) => console.error("not written down what is usual", e));
    const nameOf = (step?: StepId) => list.find((s) => s.id === step)?.name;
    const phase = (step: StepId) => {
      check();
      enter(current, step);
      const text = nameOf(step) ?? "";
      return setState(id, { phase: current.abort.signal.aborted ? `취소하는 중 (${text})` : text, step: current.progress.stopped ?? step });
    };
    try {
      // What is saved from here on is for the next one.
      const its = await update((d) => (current.job = d.jobs.find((j) => j.id === id)));
      if (!its) return;
      const job: Job = pre ? { ...preJob(its), pre: true, keep: Infinity, chain: undefined } : its; // all of it, and nothing older goes
      current.name = job.name || id;
      log(`${current.name}: backup begins (${job.type}, ${job.method ?? "copy"}, ${id}), ${auto ? "its time had come" : `asked for by ${actor() || "the program"}`}${began - Date.parse(startedAt) > 5000 ? `, waited ${Math.round((began - Date.parse(startedAt)) / 1000)} s` : ""}`);
      list = steps(job);
      current.progress.began = current.progress.since = began;
      current.tell = () => shared.changed?.();
      if (job.draft) throw new Error(job.wrong ? `잘못된 설정: ${job.wrong.join(". ")}` : "설정 필요"); // saved while it waited
      const { size, count, same, names, ...done } = await within(current, () => run(job, phase, auto));
      const message = [done.message, ...current.notes].join(". ");
      const saved = isMany(job) ? (await read()).state[id]?.saved : undefined, kinds = kindsOf(job, { message, names, size }, saved), parts = partsOf(job, { message, names, size }, saved);
      const now = new Date().toISOString();
      const durationMs = Date.now() - began;
      const last = current.progress.step;
      enter(current, last); // so that the last one is timed too
      log(`${current.name}: backup succeeded after ${Math.round(durationMs / 1000)} s${size !== undefined ? `, ${size} bytes` : ""}. ${message}`);
      const out = await outNow(id, current.went), maker = programDrill(job) ? await makerOf(job).catch(() => undefined) : undefined;
      const whole = size !== undefined && current.pack ? { whole: current.pack.link.whole } : {};
      const entry: LogEntry = { ok: true, ...(maker && { maker }), at: new Date(began).toISOString(), message, size, ...whole, durationMs, names, kinds, parts, ...(out && { out }) };
      if (pre) { await back(count, entry); return pre(entry); }
      await learn({ ok: true, at: new Date(began).toISOString(), message, size, ...whole, durationMs });
      const laps = last === list.at(-1)?.id && { laps: current.laps }; // not when it ended early because nothing changed
      await setState(id, { status: "ok", phase: undefined, step: undefined, ...laps, message, finishedAt: now, lastSuccess: now, lastSuccessStart: startedAt, noSpace: false, durationMs, count, same, ...(!isMany(job) && (job.placeId || job.more?.length) && { saved: await asideOnly(job) }), ...(size !== undefined && { size, whole: undefined, ...whole, ...(current.pack ? current.pack.link.full && { full: size } : { full: undefined }) }) }, (ended = entry));
    } catch (e) {
      if (pre) {
        const at = new Date(began).toISOString(), durationMs = Date.now() - began, { kept } = e as { kept?: Done };
        await back(undefined, kept && { ok: true, at, message: kept.message, size: kept.size, names: kept.names, durationMs }).catch(console.error);
        if (isCancel(e) && !current.late) return;
        console.error("backup before a restore failed", current.name ?? id, e);
        return pre({ ok: false, at, message: current.late ?? (e as Error).message, durationMs });
      }
      await learn(); // one of several places can have its backup
      if (isCancel(e) && !current.late) log(`${current.name}: backup cancelled after ${Math.round((Date.now() - began) / 1000)} s`);
      if (isCancel(e) && !current.late) return void (await setCancelled(id, began, current.progress.stopped ?? current.progress.step, await outNow(id, current.went)).catch(console.error));
      console.error("backup failed", current.name ?? id, `at step ${current.progress.stopped ?? current.progress.step} after ${Math.round((Date.now() - began) / 1000)} s`, e);
      const message = current.late ?? (e as Error).message;
      const step = current.progress.stopped ?? current.progress.step, out = await outNow(id, current.went);
      await setState(id, { status: "failed", phase: undefined, step, message, noSpace: ranOut(e), finishedAt: new Date().toISOString() }, (ended = { ok: false, at: new Date(began).toISOString(), message, ...stepEntry(list, step), durationMs: Date.now() - began, ...(out && { out }) })).catch(console.error);
    } finally {
      unwatch();
      shared.active.delete(id);
      shared.runs.delete(id);
      for (const key of shared.probes.keys()) if (key.startsWith(id)) shared.probes.delete(key);
      lookAgain();
      roomsTold = 0;
      shared.changed?.();
      if (ended?.ok) {
        void learnWays((one) => one.id === id);
        void archiveAfter(id).catch((e) => console.error("not kept", id, e));
      }
      if (ended) void report(id, ended).catch((e) => console.error("not told", e));
    }
  });
  return true;
}

// Goes through the steps to see whether a backup would work. It takes its turn like one, but leaves the state, the schedule and what is kept as they are.
export function tryOut(id: string): boolean {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  if (shared.active.has(id)) return false;
  shared.active.add(id);
  const current = newRun();
  current.trial = true;
  current.tell = () => shared.changed?.();
  shared.runs.set(id, current);
  shared.changed?.();
  inTurn(current, async () => {
    current.begun = true;
    current.progress.began = current.progress.since = Date.now();
    current.progress.skipped = [];
    const end = (trial: Trial | null, text: string, tone: Act["tone"]) => update((d) => {
      const job = d.jobs.find((j) => j.id === id);
      if (!job) return;
      if (trial && !current.stale) (d.trials ??= {})[id] = trial;
      addAct(d, job, text, tone);
    }).catch(console.error);
    let job: Job | undefined;
    try {
      const data = await read(), { jobs, state } = data;
      job = jobs.find((j) => j.id === id);
      if (!job) return;
      const mine = data.usual?.[id]?.hold ? { ...job, keep: Infinity } : job;
      current.name = `${job.name || id} (test)`;
      log(`${current.name}: test begins, asked for by ${actor() || "the program"}`);
      const message = await within(current, async () => {
        let full = false;
        const place = async () => {
          const { snapshots, synced } = await readDest(mine), free = await unlocked(mine, snapshots);
          full = mine.method === "sync" ? !!synced : mine.method !== "zip" && mine.method !== "dump" && free.length >= mine.keep && !free[0].endsWith(".zip");
        };
        const phase = async (step: StepId) => {
          check();
          enter(current, step);
          shared.changed?.();
        };
        return rehearse({ ...mine, tempDir: tempOf(mine) }, { size: state[id]?.size, get full() { return full; } }, place, phase, (step) => void (current.progress.skipped = [...current.progress.skipped!, step]));
      });
      await end({ ok: true, at: new Date().toISOString(), message }, `백업 테스트 통과 ${message}`, "ok");
      void learnWays((one) => one.id === id);
    } catch (e) {
      if (isCancel(e)) return void (await end(null, "백업 테스트를 취소함", "off"));
      console.error("trial failed", current.name ?? id, e);
      const { step, skipped } = current.progress;
      const { message } = e as Error;
      await end({ ok: false, at: new Date().toISOString(), message, step, skipped }, `백업 테스트 실패 (${job && stepText(stepEntry(steps(job), step))}에서 멈춤) ${message}`, "failed");
    } finally {
      shared.active.delete(id);
      shared.runs.delete(id);
      shared.changed?.();
    }
  });
  return true;
}

// Tells when room is getting short. Not while something runs: that needs room for a moment only.
const ROOMS = 10 * 60 * 1000;
let roomsTold = 0;
async function tellRooms() {
  if (Date.now() - roomsTold < ROOMS || shared.active.size) return;
  await list(); // looks at them all in the background
  await new Promise((done) => setTimeout(done, Math.min(10000, TICK / 2)));
  if (shared.active.size) return;
  roomsTold = Date.now();
  const jobs = (await list()).filter((j) => j.enabled && !j.draft).map((j) => ({ ...j, rooms: j.rooms ?? {} }));
  const said = new Set<string>();
  for (const { id, short, fresh } of await shortOnes(jobs)) {
    await setState(id, { short });
    const job = jobs.find((j) => j.id === id)!;
    // Of a disk that several share is told once, with the first of them, unless it is worse for this one.
    const news = fresh.filter((at) => { const { disk, short } = job.rooms[at], key = `${disk} ${short}`; if (!disk || !said.has(key)) { said.add(key); return true; } return short === 2; });
    if (news.length) tellRoom(job, news.map((at) => ({ name: placeName(job, at), ...job.rooms[at] })));
  }
}

// This program was closed while a service was off for a backup: switch it on before anything else runs.
async function switchOnAgain() {
  const { state, jobs } = await read();
  for (const [id, s] of Object.entries(state)) {
    const service = s.stoppedService, ran = s.ran;
    if (!service) continue;
    warn(`the program ended while "${service}" was off for a backup: switching it on again`);
    shared.queue = shared.queue.then(async () => {
      try {
        const job = ran ?? jobs.find((j) => j.id === id);
        const [kind, ...names] = service.split(" ");
        if (kind !== REMOTE) await startService(service);
        else if (job) await (names.length ? startContainers(job, names) : startRemote(job));
        await setState(id, { stoppedService: undefined });
        log(`"${service}" is on again`);
      } catch (e) {
        console.error("service did not start", service, e);
        const { message } = e as Error;
        await setState(id, { status: "failed", phase: undefined, step: undefined, message }).catch(console.error);
        await report(id, { ok: false, at: new Date().toISOString(), message, durationMs: 0 }).catch(console.error);
      }
    });
  }
}

// When a backup is due next, each time that changes: after a failure it is the time of the next try.
const plans = new Map<string, number | null>();
function planned(job: Job, state: RunState | undefined, next: number | null) {
  const before = plans.get(job.id);
  if (before === next || shared.active.has(job.id)) return;
  plans.set(job.id, next);
  if (before === undefined && next === null) return;
  const late = next !== null && Date.now() - next > FIXED.late;
  log(`${job.name || job.id}: next backup ${next === null ? "none (switched off or not set up)" : next ? new Date(next).toLocaleString("sv-SE") : "at once"}${late ? ", late" : ""}${state ? ` (last: ${state.status})` : ""}`);
}

// Everything here that has its time: the backups and the restore drills, and what is looked after now and then. It wakes up for the next of them, and works out which that is each time something was saved.
let ticked = Date.now(), ticking = false, on = false;
async function tick() {
  ticked = Date.now();
  if (shared.updating) return wake(ticked + TICK);
  ticking = true;
  try {
    await emptyTrash();
    tidyActs(forgetOldest);
    await keepKakao();
    const { jobs, state } = await read();
    for (const job of jobs) {
      const next = nextTime(job, state[job.id]);
      if (next !== null && next <= Date.now()) await start(job.id, true);
    }
    scheduleDrills(jobs, state);
    await archiveDue();
    await tellCuts();
    await tellRooms();
    if (!shared.active.size) await tellFullSoon();
  } catch (e) {
    console.error("schedule check failed", e);
  }
  ticking = false;
  await read().then(plan, (e) => { console.error("schedule not read", e); wake(Date.now() + TICK); });
}
const wake = alarm(() => void tick());
function plan(data: Data) {
  if (!on || ticking) return; // it is worked out at the end of that
  const { jobs, state } = data, now = Date.now();
  // What was due the last time and could not begin is tried again after a while. While something runs it can be over at any time.
  const again = Math.max(now, ticked + TICK), by = (at: number | null) => { if (at !== null) next = Math.min(next, at > ticked ? Math.max(at, now) : again); };
  let next = shared.active.size ? again : Infinity;
  for (const at of [drillsAt(jobs, state), trashFull(data) ? 0 : null, tidyAt(data), kakaoAt(data), cutsAt(data), fullAt(), archiveAt(data)]) by(at);
  if (jobs.some((j) => j.enabled && !j.draft)) by(roomsTold + ROOMS);
  for (const job of jobs) {
    const its = nextTime(job, state[job.id]);
    planned(job, state[job.id], its);
    by(its);
  }
  wake(next);
}
function slept(stood: number) {
  if (stood > 0 && stood <= 3 * 60 * 1000) return;
  warn(stood > 0 ? `the PC slept, or the program stood still, for ${Math.round(stood / 60000)} min` : `the clock was put back by ${Math.round(-stood / 60000)} min`);
  wokeUp();
  ticked = Date.now();
  if (stood < 0) roomsTold = 0;
  void read().then(plan, (e) => { console.error("schedule not read", e); wake(Date.now() + TICK); });
}

export async function startScheduler() {
  if (on) return;
  on = true;
  await resetAutoDrillsOnce();
  if (!(await read()).outSince) await update((d) => { d.outSince ??= new Date().toISOString(); });
  saved.add(plan);
  onSlept(slept);
  wake(ticked + TICK); // until everything below is done
  await tidyRestores().catch((e) => console.error("restore not tidied up", e)); // before a service is on again that it switched off
  await switchOnAgain();
  await tidyDrills();
  // A backup that was running when the program closed did not finish.
  const { jobs, state, resume, reserve } = await read(), ran = Object.values(state).flatMap((s) => (s.status === "running" && s.ran) || []);
  // What only waited for its turn when an update began, or while one was booked, goes on now.
  const waited = (id: string) => state[id]?.status === "running" && state[id].phase === QUEUED && (!!reserve || !!resume?.runs.some((r) => r.id === id));
  const again = [...(resume?.runs ?? []), ...Object.keys(state).filter((id) => waited(id) && !resume?.runs.some((r) => r.id === id)).map((id) => ({ id, auto: true, by: "", trial: false }))];
  if (Object.values(state).some((s) => s.status === "running")) {
    const cut = await update((d) => {
      const cut: [string, LogEntry][] = [];
      for (const [id, s] of Object.entries(d.state)) {
        if (s.status !== "running" || waited(id)) continue;
        const message = "프로그램이 꺼져서 중간에 멈춤";
        Object.assign(s, { status: "failed", phase: undefined, noSpace: false, message, finishedAt: new Date().toISOString() });
        const job = s.ran ?? d.jobs.find((j) => j.id === id);
        const entry = { ok: false, at: s.startedAt, message, ...(job && stepEntry(steps(job), s.step)), durationMs: 0 }; // when it stopped is not known
        addLog(d, id, entry);
        settle(d, id);
        cut.push([id, entry]);
      }
      return cut;
    });
    for (const [id, entry] of cut) await report(id, entry);
  }
  for (const { id, auto, trial, by = "" } of again) if ((await read()).jobs.some((j) => j.id === id)) await as(by, async () => { if (trial) tryOut(id); else await start(id, auto); }).catch((e) => console.error("did not go on after the update", id, e));
  for (const { id, at, source, way, by = "" } of resume?.drills ?? []) as(by, () => drillAgain(id, at, source, way));
  scheduleDrills(jobs, state);
  if (resume) await update((d) => { delete d.resume; });
  void tidyFailed(ran).catch((e) => console.error("unfinished backups not tidied", e));
  plan(await read());
}
