import { actor, as } from "./actor";
import { log, warn } from "./log";
import { limitsNow } from "./limits";
import { kindsOf, partsOf } from "./file-kind";
import { FIXED } from "./fixed";
import fs from "node:fs/promises";
import { Cancelled, check, enter, isCancel, newRun, type Run, watch, within } from "./cancel";
import { type Done, type Mark, type Phase, ranOut, startContainers } from "./fill";
import { starts } from "./filename";
import { byItself, checkInside, checkSettings, startService } from "./gitea";
import { readDest } from "./marker";
import { tellCuts } from "./cuts";
import { tell, tellRoom } from "./notify";
import { keepKakao } from "./notify-kakao";
import { checkPerforce } from "./perforce";
import { lookAgain, roomsOf, shortOnes, together } from "./room";
import { rehearse } from "./rehearse";
import { fetchLatest } from "./latest";
import { REMOTE, startRemote } from "./remote";
import { nextDrill, nextTime, quietUntil, settled, wokeUp } from "./schedule";
import { judge, probe, QUEUED } from "./status";
import { alsoOf, placeName, stepEntry, steps, stepText } from "./steps";
import { addAct, addLog, emptyTrash, read, shared, tempOf, tidyActs, update } from "./store";
import { isMany, placesOf, spread } from "./places";
import { runDrive } from "./to-cloud";
import { runDisk } from "./to-disk";
import { runMany } from "./to-many";
import { copyView } from "./copies";
import { drillAgain, drillHome, drillView, resetAutoDrillsOnce, scheduleDrills, stopDrill, tidyDrills } from "./drill";
import { isHeld } from "./held";
import { testHeld } from "./test-held";
import { isRemote } from "./validate";
import { shown } from "./depots";
import { titled } from "./depot-place";
import { tidyFailed } from "./tidy-failed";
import { settle } from "./changed";
import { learnWays, wayOf } from "./ways";
import type { Act, Drive, During, In, Job, JobView, LogEntry, RoomView, RunState, StepId, Trial } from "./types";

// Runs the backups, one at a time and when they are due, and tells how they stand.
const TICK = Number(process.env.BACKUP_TICK_MS) || FIXED.tick;

async function checkSource(job: Job) {
  const items = await fs.readdir(job.source).catch((e: NodeJS.ErrnoException) => {
    throw new Error(`원본 폴더를 열 수 없음: ${job.source} (${e.code})`);
  });
  if (!items.length) throw new Error("원본 폴더가 비어 있어서 멈춤");
  for (const also of alsoOf(job)) await fs.readdir(also).catch((e: NodeJS.ErrnoException) => { throw new Error(`추가한 폴더를 열 수 없음: ${also} (${e.code})`); });
}

async function run(saved: Job, phase: Phase, auto: boolean): Promise<Done> {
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
  if (job.type === "folder" && job.latest) {
    await phase("latest");
    note = await fetchLatest(job.source, job.skip);
  }
  const state = (await read()).state[job.id];
  const done = await (isMany(job) ? runMany(job, phase, mark, state, auto, (change) => setState(job.id, change)) : job.drive ? runDrive(job, phase, mark, state && { same: state.same, count: state.count }) : runDisk(job, phase, mark));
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

// Told once the state is saved, so that the next time is the right one.
async function report(id: string, entry: LogEntry) {
  const { jobs, state } = await read();
  const job = jobs.find((j) => j.id === id);
  if (job) tell(job, entry, nextTime(job, state[id]));
}

// Not tried again after the retry time: the next one is at the next set time.
const setCancelled = (id: string, began: number, step?: StepId) =>
  update((d) => {
    const job = d.jobs.find((j) => j.id === id);
    if (!job) return;
    const now = new Date().toISOString();
    const { message } = new Cancelled();
    d.state[id] = { ...d.state[id], status: "cancelled", phase: undefined, step, message, noSpace: false, finishedAt: now };
    job.scheduledFrom = now;
    addLog(d, id, { ok: false, cancelled: true, at: new Date(began).toISOString(), message, durationMs: Date.now() - began });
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
    await setCancelled(id, Date.now());
  } finally {
    shared.active.delete(id);
    shared.runs.delete(id);
  }
}

let ticked = Date.now();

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

// `auto`: its time had come, nobody asked for it.
export async function start(id: string, auto = false): Promise<boolean> {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  if (shared.active.has(id)) return false;
  shared.active.add(id);
  const current = newRun();
  current.auto = auto;
  shared.runs.set(id, current);
  const startedAt = new Date().toISOString();
  try {
    await setState(id, { status: "running", phase: QUEUED, step: undefined, message: "", startedAt, finishedAt: undefined });
  } catch (e) {
    shared.active.delete(id);
    shared.runs.delete(id);
    throw e;
  }
  inTurn(current, async () => {
    current.begun = true;
    const began = Date.now(), unwatch = watch(current, limitsNow().hours);
    await stopDrill(id); // it reads the files of this very backup
    let ended: LogEntry | undefined; // not for a cancelled one: whoever did that knows
    let list: ReturnType<typeof steps> = [];
    const nameOf = (step?: StepId) => list.find((s) => s.id === step)?.name;
    const phase = (step: StepId) => {
      check();
      enter(current, step);
      const text = nameOf(step) ?? "";
      return setState(id, { phase: current.abort.signal.aborted ? `취소하는 중 (${text})` : text, step: current.progress.stopped ?? step });
    };
    try {
      // What is saved from here on is for the next one.
      const job = await update((d) => (current.job = d.jobs.find((j) => j.id === id)));
      if (!job) return;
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
      const laps = last === list.at(-1)?.id && { laps: current.laps }; // not when it ended early because nothing changed
      await setState(id, { status: "ok", phase: undefined, step: undefined, ...laps, message, finishedAt: now, lastSuccess: now, lastSuccessStart: startedAt, noSpace: false, durationMs, count, same, ...(size !== undefined && { size }) }, (ended = { ok: true, at: new Date(began).toISOString(), message, size, durationMs, names, kinds, parts }));
    } catch (e) {
      if (isCancel(e) && !current.late) log(`${current.name}: backup cancelled after ${Math.round((Date.now() - began) / 1000)} s`);
      if (isCancel(e) && !current.late) return void (await setCancelled(id, began, current.progress.stopped ?? current.progress.step).catch(console.error));
      console.error("backup failed", current.name ?? id, `at step ${current.progress.stopped ?? current.progress.step} after ${Math.round((Date.now() - began) / 1000)} s`, e);
      const message = current.late ?? (e as Error).message;
      const step = current.progress.stopped ?? current.progress.step;
      await setState(id, { status: "failed", phase: undefined, step, message, noSpace: ranOut(e), finishedAt: new Date().toISOString() }, (ended = { ok: false, at: new Date(began).toISOString(), message, ...stepEntry(list, step), durationMs: Date.now() - began })).catch(console.error);
    } finally {
      unwatch();
      shared.active.delete(id);
      shared.runs.delete(id);
      for (const key of shared.probes.keys()) if (key.startsWith(id)) shared.probes.delete(key);
      lookAgain();
      roomsTold = 0;
      shared.changed?.();
      if (ended?.ok) void learnWays((one) => one.id === id);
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
      const { jobs, state } = await read();
      job = jobs.find((j) => j.id === id);
      if (!job) return;
      const mine = job;
      current.name = `${job.name || id} (test)`;
      log(`${current.name}: test begins, asked for by ${actor() || "the program"}`);
      const message = await within(current, async () => {
        let full = false;
        const place = async () => {
          const { snapshots, synced } = await readDest(mine);
          full = mine.method === "sync" ? !!synced : mine.method !== "zip" && mine.method !== "dump" && snapshots.length >= mine.keep && !snapshots[0].endsWith(".zip");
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

function cancelView(id: string): JobView["cancel"] {
  const current = shared.runs.get(id);
  if (!current || current.final) return null;
  return current.abort.signal.aborted ? "going" : "can";
}

// While a backup runs, its own files are in the way for a moment.
const calm = (rooms: Record<string, RoomView>) => Object.fromEntries(Object.entries(rooms).map(([id, r]) => [id, { ...r, short: 0 as const }]));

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

// Only what the steps depend on, and nothing that is secret.
const duringOf = ({ type, method, drive, gone, configFile, latest, service, dest, more, via, extras, called }: Job): During => ({ type, method, gone, configFile, latest, service, dest, via, extras, called, ...(drive && { drive: shown(drive) }), ...(more && { more: more.map((p) => ({ ...p, ...(p.drive && { drive: shown(p.drive) }) })) }) });

export async function list(known?: Awaited<ReturnType<typeof read>>): Promise<JobView[]> {
  const { jobs, state, logs, trials, ways, depots = [] } = known ?? await read();
  const forPage = (drive: Drive) => shown(drive, wayOf({ ways }, drive));
  const called = (link: In): In => { const depot = depots.find((d) => d.id === link.id); return { ...link, ...(depot && { name: titled(depots, depot) }) }; };
  const names = starts(jobs);
  const looked = jobs.map((full) => {
    const s = state[full.id] as RunState | undefined;
    const each = spread(full).map((one, i) => probe(one, placesOf(full)[i].id));
    const counts = placesOf(full).map(({ id, drive }, i) => (drive ? s?.saved?.[id]?.count ?? (i ? null : s?.count ?? null) : each[i]?.count ?? null));
    return { each, counts, busy: shared.runs.has(full.id) || s?.status === "running" };
  });
  const allRooms = together(jobs.map((full, i) => ({ id: full.id, on: full.enabled && !full.draft, busy: looked[i].busy, rooms: roomsOf(full, state[full.id], looked[i].counts) })));
  return jobs.map((full, nth) => {
    const { each, counts, busy } = looked[nth];
    const job: Job = { ...full, ...(isHeld(full.type) && { password: undefined, hasPassword: !!full.password }), tempDir: tempOf(full), ...(full.drive && { drive: forPage(full.drive) }), ...(full.depot && { depot: called(full.depot) }), ...(full.stores && { stores: full.stores.map((one) => ({ ...one, ...(one.depot && { depot: called(one.depot) }) })) }), ...(full.more && { more: full.more.map((p) => ({ ...p, ...(p.drive && { drive: forPage(p.drive) }), ...(p.depot && { depot: called(p.depot) }) })) }) };
    const s = state[job.id] as RunState | undefined;
    const due = nextTime(job, s);
    const [seen] = each;
    const rooms = busy ? calm(allRooms[nth]) : allRooms[nth];
    const run = shared.runs.get(job.id);
    return {
      ...job,
      prefix: names.get(job.id),
      ...judge(job, s, due, each, rooms),
      ...(run?.trial && (run.begun ? { status: "running" as const, detail: `${steps(job).find((one) => one.id === run.progress.step)?.name ?? ""} (테스트)` } : { status: "queued" as const, detail: "" })),
      next: due === null ? null : new Date(due || Date.now()).toISOString(),
      calm: !job.draft && !run?.begun && Date.now() < quietUntil() ? new Date(quietUntil()).toISOString() : null,
      lastSuccess: s?.lastSuccess ?? null,
      count: job.drive ? s?.count ?? null : seen?.destOk ? seen.count : null,
      ...(isMany(full) && { counts: Object.fromEntries(placesOf(full).map(({ id, drive }, i) => [id, drive || each[i]?.destOk ? counts[i] : null])) }),
      size: s?.size ?? null,
      durationMs: s?.durationMs ?? null,
      progress: run?.begun && (run.trial || s?.status === "running") ? run.progress : null,
      ...(s?.status === "running" && s.ran && { during: duringOf(s.ran) }),
      trying: !!run?.trial,
      trial: trials?.[job.id] ?? null,
      stopped: s?.status === "failed" || s?.status === "cancelled" ? s.step ?? null : null,
      laps: s?.laps ?? null,
      cancel: cancelView(job.id),
      saved: isMany(job) ? s?.saved ?? {} : null,
      drillSkipTested: job.drill?.skipTested !== false,
      drillNext: nextDrill(job, s),
      drilled: s?.drill ?? null,
      drilling: drillView(job.id),
      drillHome,
      copying: copyView(job.id),
      rooms,
      log: logs?.[job.id] ?? [],
    };
  });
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

export async function startScheduler() {
  if (shared.timer) return;
  await resetAutoDrillsOnce();
  const tick = async () => {
    if (Date.now() - ticked > TICK + 3 * 60 * 1000) { // the clock stood still: the PC slept
      warn(`the PC slept, or the program stood still, for ${Math.round((Date.now() - ticked) / 60000)} min`);
      wokeUp();
    }
    ticked = Date.now();
    if (shared.updating) return;
    try {
      await emptyTrash();
      tidyActs();
      await keepKakao();
      const { jobs, state } = await read();
      for (const job of jobs) {
        const next = nextTime(job, state[job.id]);
        planned(job, state[job.id], next);
        if (next !== null && next <= Date.now()) await start(job.id, true);
      }
      scheduleDrills(jobs, state);
      await tellCuts();
      await tellRooms();
    } catch (e) {
      console.error("schedule check failed", e);
    }
  };
  shared.timer = setInterval(tick, TICK);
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
  for (const { id, at, source, by = "" } of resume?.drills ?? []) as(by, () => drillAgain(id, at, source));
  scheduleDrills(jobs, state);
  if (resume) await update((d) => { delete d.resume; });
  void tidyFailed(ran).catch((e) => console.error("unfinished backups not tidied", e));
}
