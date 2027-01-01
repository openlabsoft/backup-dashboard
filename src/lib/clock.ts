import { FIXED } from "./fixed";

// Everything that waits for a time of day waits here, with one timer for all. Nothing looks again and again whether its time has come: the timer is set to the next moment.
// No program is told that the PC slept or that its clock was put right, and a timer knows nothing of either. So it never sleeps longer than BEAT, and then only compares the clock: no file is read for that.
const BEAT = Number(process.env.BACKUP_TICK_MS) || FIXED.tick;

type Alarm = { at: number; ring: () => unknown };
const alarms = new Set<Alarm>();
const sleepers = new Set<(stood: number) => void>();
let timer: NodeJS.Timeout | undefined;
let set = Date.now(), until = Infinity; // when the timer was set, and when it was to ring

const safely = (work: () => unknown) => { try { work(); } catch (e) { console.error("alarm", e); } };

// How long nothing went on, or by how much the clock was put back (less than 0). Each is told before anything else is done with the new time.
const SLIP = 1000;
function look() {
  const now = Date.now(), stood = now < set - SLIP ? now - set : Math.max(0, now - until);
  set = now;
  until = Infinity;
  if (stood < 0 || stood > SLIP) for (const told of [...sleepers]) safely(() => told(stood));
}

function wind() {
  look();
  clearTimeout(timer);
  if (!alarms.size && !sleepers.size) return;
  const now = Date.now();
  let next = now + BEAT;
  for (const { at } of alarms) next = Math.min(next, at);
  until = Math.max(now, next);
  timer = setTimeout(ring, until - now);
  timer.unref();
}
function ring() {
  look();
  const now = Date.now();
  for (const one of [...alarms]) if (one.at <= now) { alarms.delete(one); safely(one.ring); }
  wind();
}

// Rings once at the time it is set to. Set again it forgets the time before; without a time it is off.
export function alarm(work: () => unknown) {
  const one: Alarm = { at: Infinity, ring: work };
  return (at?: number | null) => {
    alarms.delete(one);
    if (at !== undefined && at !== null && Number.isFinite(at)) { one.at = at; alarms.add(one); }
    wind();
  };
}
// Told in ms how long the PC slept or the program stood still, or by how much the clock was put back (less than 0).
export function onSlept(told: (stood: number) => void) {
  sleepers.add(told);
  wind();
  return () => { sleepers.delete(told); };
}

// What an open page shows can change by itself, as time goes by. Whoever works it out says here when it has to be looked at again; the soonest counts, see live.gateway.ts.
let soonest = Infinity;
export const lookAt = (at: number) => { if (at < soonest) soonest = at; };
export function nextLook() {
  const at = soonest;
  soonest = Infinity;
  return at;
}
