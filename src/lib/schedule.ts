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

// Count only automatic tests. A missed slot stays due until there is a new backup.
// Taking the actual start as the last run consumes all missed slots in one go.
export function nextDrill(job: Job, state?: Pick<RunState, "lastSuccess" | "drill">, at = Date.now()): number | null {
  const plan = job.drill;
  if (!plan?.time || job.draft || job.method === "sync") return null;
  const last = state?.drill?.regular === undefined ? state?.drill : state.drill.regular;
  const next = dueTime({ ...plan, scheduledFrom: plan.from }, { lastSuccessStart: last?.at });
  if (next <= at && (!state?.lastSuccess || (last && Date.parse(state.lastSuccess) <= Date.parse(last.at)))) return null;
  return next;
}

// A forecast only. Keep legacy execution tied to successful backups and leave
// the queue's catch-up and new-file checks in nextDrill unchanged.
export function drillDate(job: Job, state: Pick<RunState, "drill" | "lastSuccess"> | undefined, backup: number | null, at = Date.now()): number | null {
  const plan = job.drill;
  if (!plan || !job.enabled || job.draft || job.method === "sync") return null;
  const last = state?.drill?.regular === undefined ? state?.drill : state.drill.regular;
  if (plan.time) {
    const due = nextDrill(job, state, at);
    if (due !== null) return due;
    // No new file at the missed slot: show the next calendar slot.
    const slot = dueTime({ ...plan, scheduledFrom: plan.from }, { lastSuccessStart: last?.at });
    return following(plan, slot, at);
  }
  if (!backup || !Number.isFinite(backup)) return null;
  const threshold = last && last.result !== "failed" ? Date.parse(last.at) + plan.days * DAY : 0;
  const start = Math.max(at, threshold);
  if (backup >= start) return backup;
  if (!job.time) return job.days > 0 ? backup + Math.ceil((start - backup) / (job.days * DAY)) * job.days * DAY : null;
  if (job.weekdays && !job.weekdays.length) return null;
  return following(job, backup, start - 1);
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
