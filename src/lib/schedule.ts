import { drillTime, START } from "./limits";
import { FIXED } from "./fixed";
import type { Job, RunState } from "./types";

// When a backup is due.
const DAY = 24 * 60 * 60 * 1000;
const RETRY = 60 * 60 * 1000; // after a failure, try again an hour later
const QUIET = typeof process === "undefined" ? FIXED.quiet : Number(process.env.BACKUP_QUIET_MS ?? FIXED.quiet); // no backup this soon after the dashboard came on: the servers and the network may still be starting
let awake = Date.now(); // when the dashboard came on, or the PC woke up

// Waits until the dashboard has been on long enough: a backup asked for before that is booked.
export async function settled(stop: AbortSignal) {
  while (!stop.aborted && Date.now() < awake + QUIET) {
    await new Promise<void>((done) => {
      const end = () => { clearTimeout(timer); stop.removeEventListener("abort", end); done(); };
      const timer = setTimeout(end, awake + QUIET - Date.now());
      stop.addEventListener("abort", end);
    });
  }
}

// The set time on the day `days` after `from`.
function atTime(from: number, days: number, time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return d.setHours(hour, minute, 0, 0);
}

type Period = Pick<Job, "time" | "days" | "weekdays" | "scheduledFrom">;

// Pin the first slot once when upgrading a test that used to follow backups.
// A past first date starts at the next clock time, not immediately on upgrade.
export function timedDrill(job: Job, plan: NonNullable<Job["drill"]>, last?: string, at = Date.now()) {
  if (plan.time) return plan;
  const time = drillTime(job.time), days = plan.days || START.drillDays;
  const due = last ? atTime(Date.parse(last), days, time) : 0;
  return { ...plan, days, time, from: new Date(due > at ? due : at).toISOString() };
}

// Advance on the original calendar even when a busy PC ran a slot late.
// Manual tests leave the regular slot alone. Failed and skipped slots count.
export function nextDrill(job: Job, state?: Pick<RunState, "drill">): number | null {
  const last = state?.drill?.regular === undefined ? state?.drill : state.drill.regular;
  return drillSlot(job, last?.at);
}

export function drillSlot(job: Job, after?: string): number | null {
  const plan = job.drill;
  if (!plan?.time || job.draft || job.method === "sync") return null;
  const from = plan.from ?? plan.since ?? after;
  if (!from || (plan.weekdays && !plan.weekdays.length)) return null;
  const first = plan.weekdays
    ? following(plan, atTime(Date.parse(from), -1, plan.time), Date.parse(from) - 1)
    : dueTime({ ...plan, scheduledFrom: from });
  return after ? following(plan, first, Date.parse(after)) : first;
}

function dueTime(job: Period, state?: Partial<RunState>): number {
  if (!job.time && state?.status === "cancelled" && state.finishedAt) return Date.parse(state.finishedAt) + job.days * DAY;
  if (!job.time) return state?.lastSuccess ? Date.parse(state.lastSuccess) + job.days * DAY : 0;
  const last = state?.lastSuccessStart;
  // A set time that came while that backup was still running is passed over: the next one counts.
  const ended = Date.parse(state?.lastSuccess ?? "") || 0;
  if (job.weekdays) {
    // The first chosen weekday at the set time after the last success, or after it was switched on or changed.
    const after = Math.max(Date.parse(last ?? "") || 0, ended, Date.parse(job.scheduledFrom ?? "") || 0);
    for (let i = 0; i <= 7; i++) {
      const t = atTime(after, i, job.time);
      if (t > after && job.weekdays.includes(new Date(t).getDay())) return t;
    }
  }
  const due = last ? following(job, atTime(Date.parse(last), job.days, job.time), ended) : 0;
  // Switched on or changed after that moment: wait for the next time the clock shows the set time.
  const from = Date.parse(job.scheduledFrom ?? "") || 0;
  if (due >= from && due > 0) return due;
  const first = atTime(from, 0, job.time);
  return first >= from ? first : atTime(from, 1, job.time);
}

// The first set time after a moment, counted on from one that is known.
function following(job: Period, known: number, after: number): number {
  let t = known;
  for (let i = 1; t <= after; i++) {
    if (!job.weekdays) t = atTime(known, i * Math.max(1, job.days), job.time!);
    else do t = atTime(t, 1, job.time!); while (!job.weekdays.includes(new Date(t).getDay()));
  }
  return t;
}

export function nextTime(job: Job, state?: RunState): number | null {
  if (!job.enabled || job.draft) return null;
  if (job.wait && job.time && (!job.weekdays || job.weekdays.length)) {
    const failed = state?.status === "failed" && state.finishedAt ? Date.parse(state.finishedAt) : 0;
    const due = following(job, Math.max(dueTime(job, state), awake - 400 * DAY), Math.max(failed, awake - 1));
    return due < awake + QUIET && Date.now() < awake + QUIET ? awake + QUIET : due;
  }
  const wait = job.retryMinutes ? job.retryMinutes * 60000 : RETRY;
  const retry = state?.status === "failed" && state.finishedAt ? Date.parse(state.finishedAt) + wait : 0;
  const next = Math.max(dueTime(job, state), retry);
  return next < awake + QUIET && Date.now() < awake + QUIET ? awake + QUIET : next;
}

// Until when nothing begins, because the dashboard has only just come on.
export const quietUntil = () => awake + QUIET;
export const wokeUp = () => void (awake = Date.now());
