import { keyOf } from "./odd";
import { KEEPS, LOCKED, NOTE_MOST } from "./mark-words";
import { FIRST_PLACE } from "./places";
import { isPre } from "./pre";
import { addAct, type Data, read, shared, update } from "./store";
import type { Job, Look } from "./types";

// What somebody put on one backup file: a note, and a lock that keeps it from being deleted. It belongs to the very file, which is told by its card, its place as in KeptView and its name there, and never by the name alone.
// It is known by the PC on which the file lies. A move takes both along, a copy only the note.
export { KEEPS, LOCKED, NOTE_MOST };
type Marks = Pick<Data, "marks">; type Locked = Pick<Set<string>, "has">;
export type At = { job: string; place: string; name: string };
const is = (one: At, { job, place, name }: At) => one.job === job && one.place === place && one.name === name;
const keyIn = ({ job, place, name }: At) => JSON.stringify([job, place, name]);
const lookOf = (one?: Look): Look => ({ ...(one?.note && { note: one.note }), ...(one?.lock && { lock: true as const }) });

export const lookAt = (d: Marks, at: At): Look => lookOf(d.marks?.find((one) => is(one, at)));
// For many files at once.
export function looksIn(d: Marks): (job: string, place: string, name: string) => Look {
  const all = new Map(d.marks?.map((one) => [keyIn(one), lookOf(one)]));
  return (job, place, name) => (all.size && all.get(keyIn({ job, place, name }))) || {};
}
// What the next backups leave alone and do not count: also the one before a restore, whether it is locked or not.
export const lockedIn = (d: Marks, job: string, place: string): Locked => { const all = new Set(d.marks?.flatMap((one) => (one.lock && one.job === job && one.place === place ? [one.name] : []))); return { has: (name) => all.has(name) || isPre(name) }; };
// Of the one place that a backup goes to now, see only() in places.ts. Read anew each time, as somebody can lock a file while a backup runs.
export const placeNow = (job: Job) => job.spot ?? job.placeId ?? FIRST_PLACE;
export const lockedHere = async (job: Job) => lockedIn(await read(), job.id, placeNow(job));
export async function unlocked(job: Job, names: string[]) { const locked = await lockedHere(job); return names.filter((name) => !locked.has(name)); }
export async function refuseLocked(at: At, why = LOCKED) { if (lookAt(await read(), at).lock) throw new Error(why); }

export function putMark(d: Data, at: At, look: Look) {
  const next = lookOf(look), rest = d.marks?.filter((one) => !is(one, at)) ?? [];
  if (next.note || next.lock) rest.push({ job: at.job, place: at.place, name: at.name, ...next });
  if (rest.length) d.marks = rest; else delete d.marks;
}
export const forgetMark = (d: Data, at: At) => { if (d.marks?.some((one) => is(one, at))) putMark(d, at, {}); };

// Of cards that are gone for good. What lies in a store for all is known there by itself.
export const forgetCards = (d: Data, ids: string[]) => { if (d.marks) d.marks = d.marks.filter((one) => !ids.includes(one.job) || one.place.startsWith("guest ")); };
export const lost = async (at: At) => { if ((await read()).marks?.some((one) => is(one, at))) await update((d) => forgetMark(d, at)); };
export const lostHere = (job: Job, name: string) => lost({ job: job.id, place: placeNow(job), name });

// Another file came there. same: it was there already, and keeps what it has.
export const arrive = (d: Data, from: Look, to: At, same = false) => {
  const had = same ? lookAt(d, to) : {};
  putMark(d, to, { note: had.note ?? from.note, lock: had.lock || from.lock });
};
// Of a copy only the note goes along: the lock is for the one file.
export const markCopy = async (from: At, to: At, same = false) => {
  const d = await read(), { note } = lookAt(d, from);
  if (note || (!same && d.marks?.some((one) => is(one, to)))) await update((d) => arrive(d, { note }, to, same));
};
// The original of a move goes with `drop`, which refuses a locked one. Its marks stand on the new file before that, and come back when the original stays.
export async function markMove<T>(from: At, to: At | undefined, same: boolean, drop: () => Promise<T>): Promise<T> {
  const d = await read(), its = lookAt(d, from), there = to ? lookAt(d, to) : {};
  if (!its.note && !its.lock && (same || !(there.note || there.lock))) return drop();
  await update((d) => { putMark(d, from, {}); if (to) arrive(d, its, to, same); });
  try { return await drop(); } catch (e) {
    await update((d) => { putMark(d, from, its); if (to) putMark(d, to, { note: lookAt(d, to).note, lock: same ? there.lock : undefined }); });
    throw e;
  }
}

// Once a file was unlocked there can be more than are kept, until the next backup took them away.
function mayTrim(d: Data, job: Job) {
  const all = d.usual ??= {};
  all[job.id] = { ...(all[job.id] ?? { key: keyOf(job), since: new Date(0).toISOString() }), over: true };
}
export const noteOf = (raw: unknown) => {
  if (typeof raw !== "string") throw new Error("메모가 올바르지 않음");
  const note = raw.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
  if ([...note].length > NOTE_MOST) throw new Error(`메모는 ${NOTE_MOST}자까지`);
  return note;
};
// By hand. What is not given stays. card: for the log of what was done.
export async function setMark(at: At, card: { id: string; name: string }, { note, lock }: { note?: unknown; lock?: unknown }): Promise<Look> {
  const text = note === undefined ? undefined : noteOf(note);
  if (lock !== undefined && typeof lock !== "boolean") throw new Error("잠금이 올바르지 않음");
  const look = await update((d) => {
    const was = lookAt(d, at);
    putMark(d, at, { note: text ?? was.note, lock: (lock ?? was.lock) ? true : undefined });
    const next = lookAt(d, at), job = d.jobs.find((j) => j.id === at.job);
    if (was.lock && !next.lock && job) mayTrim(d, job);
    if (was.lock !== next.lock) addAct(d, card, next.lock ? `잠근 백업 파일 ${at.name}` : `잠금 푼 백업 파일 ${at.name}`);
    if (was.note !== next.note) addAct(d, card, next.note ? `백업 파일 메모 ${at.name} (${next.note})` : `메모 지운 백업 파일 ${at.name}`);
    return next;
  });
  shared.changed?.();
  return look;
}