import { log } from "./log";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Pack } from "./chain-zip";
import type { Hold, Job, Progress, StepId } from "./types";

// An older backup that was deleted, as there were more than are kept. bytes: how big it was there, where that is known.
export type Went = { name: string; bytes?: number };

// The backup that is running, known to everything it calls.
export type Run = { abort: AbortController; begun: boolean; final: boolean; progress: Progress; laps: Partial<Record<StepId, number>>; told: number; notes: string[]; went: Went[]; trial?: boolean; back?: () => Promise<unknown>; pre?: boolean; job?: Job; stale?: boolean; auto?: boolean; by?: string; late?: string; tell?: () => void; name?: string; stored?: boolean; usual?: number | null; held?: boolean; hold?: Hold; pack?: Pack; slow?: { now: number; since: number; ms: number } }; // pre: it is a backup before a restore; back: how the card is put back as it was after that; name: of the backup, for the log; stored: a new backup is at one place at least; usual, held, hold: see odd.ts; pack: see chain-zip.ts; job: the settings it began with, once it did; stale: they were changed while it was only tried out; auto, by: its time had come, or who asked for it

const current = new AsyncLocalStorage<Run | undefined>();

export class Cancelled extends Error {
  constructor() {
    super("백업 취소");
  }
}

// Waiting because uploads are not to go faster. That time counts against nothing: for how long a run did it so far, in ms, whatever it sends at once.
export async function slowly<T>(work: () => Promise<T>): Promise<T> {
  const run = current.getStore();
  if (!run) return work();
  const slow = (run.slow ??= { now: 0, since: 0, ms: 0 });
  if (!slow.now++) slow.since = Date.now();
  try {
    return await work();
  } finally {
    if (!--slow.now) slow.ms += Date.now() - slow.since;
  }
}
const slowOf = ({ slow }: Run) => (slow ? slow.ms + (slow.now ? Date.now() - slow.since : 0) : 0);
export const slowed = () => { const run = current.getStore(); return run ? slowOf(run) : 0; };

// Stops a backup that takes longer than it may. Not while it is being finished: that has to end well. Gives back what ends the watch.
export function watch(run: Run, hours: number) {
  const until = Date.now() + hours * 3_600_000;
  const timer = setInterval(() => {
    if (Date.now() < until + slowOf(run) || run.final) return;
    run.late ??= `백업 최대 시간(${hours}시간)을 넘어서 중단`;
    run.abort.abort();
  }, 1000);
  return () => clearInterval(timer);
}

export const newRun = (): Run => ({ abort: new AbortController(), begun: false, final: false, progress: { step: "look", began: Date.now(), since: Date.now() }, laps: {}, told: 0, notes: [], went: [] });
export const within = <T>(run: Run, work: () => Promise<T>) => current.run(run, work);

// For what has to be done even after a cancel: switching a service on again, tidying up.
export const always = <T>(work: () => Promise<T>) => current.run(undefined, work);

export const thisRun = () => current.getStore();
export const runName = () => current.getStore()?.name;
export const signal = () => current.getStore()?.abort.signal;

export function check() {
  if (signal()?.aborted) throw new Cancelled();
}

// What is worth knowing about a backup that went well: it is said behind its message.
export function remark(text: string | void) {
  if (text) current.getStore()?.notes.push(text);
}

// One of the older backups is no longer there.
export const wentAway = (name: string, bytes?: number) => void current.getStore()?.went.push({ name, bytes });

// The new backup is complete: from here on it can no longer be cancelled.
export function commit() {
  check();
  const run = current.getStore();
  if (run) run.final = run.stored = true;
}

// One of several places has its backup: the next one can be cancelled again, and begins with nothing done.
export function again() {
  const run = current.getStore();
  if (!run) return;
  run.final = false;
  clean();
}
// What was told of how much is done no longer counts.
export function clean() {
  const run = current.getStore();
  if (run) Object.assign(run.progress, { done: undefined, total: undefined, unit: undefined, share: undefined, more: undefined });
}

const PACE = 1000; // ms: progress is told no more often

// The running backup is at another step.
export function enter(run: Run, step: StepId) {
  const now = Date.now();
  const { step: before, began, since, stopped, skipped } = run.progress;
  log(`${run.name ?? ""}: step ${before === step ? step : `${before} → ${step}`} (${before} took ${((now - since) / 1000).toFixed(1)} s)`);
  run.laps[before] = (run.laps[before] ?? 0) + now - since;
  run.progress = { step, began, since: now, laps: run.laps, stopped, skipped };
  run.told = now;
}

// How much of the step is done. For the page only, so it is kept in memory.
export function count(done: number, total?: number, unit: Progress["unit"] = "bytes", also: Pick<Progress, "share" | "more"> = {}) {
  const run = current.getStore();
  if (!run) return;
  Object.assign(run.progress, { done: total === undefined ? done : Math.min(done, total), total, unit, ...also });
  if (Date.now() - run.told < PACE) return;
  run.told = Date.now();
  run.tell?.();
}

// It failed here, whatever is still done after that.
export function stopped(step?: StepId) {
  const run = current.getStore();
  if (run) run.progress.stopped = step ?? run.progress.stopped ?? run.progress.step;
}

export const isCancel = (e: unknown) => e instanceof Cancelled || (e as Error)?.name === "AbortError";

export function sleep(ms: number) {
  const stop = signal();
  return new Promise<void>((done, no) => {
    if (stop?.aborted) return no(new Cancelled());
    const end = () => {
      clearTimeout(timer);
      no(new Cancelled());
    };
    const timer = setTimeout(() => {
      stop?.removeEventListener("abort", end);
      done();
    }, ms);
    stop?.addEventListener("abort", end, { once: true });
  });
}

const AT_ONCE = 8;
// Several at once. After a problem nothing new is begun, and what is under way is waited for.
export async function each<T>(items: T[], work: (item: T) => Promise<void>) {
  const left = items[Symbol.iterator]();
  let problem: unknown;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const item of left) {
      if (problem) return;
      try {
        check();
        await work(item);
      } catch (e) {
        problem ??= e;
        return;
      }
    }
  }));
  if (problem) throw problem;
}
