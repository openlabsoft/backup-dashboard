import { createHash } from "node:crypto";
import { chained } from "./chain";
import { FIXED } from "./fixed";
import fs from "node:fs/promises";
import path from "node:path";
import { roomInBucket } from "./bucket";
import { keepAccount } from "./cloud-accounts";
import { lookAt } from "./clock";
import { ask, json } from "./drive";
import { connection, DRIVE } from "./google";
import { placesOf, spread } from "./places";
import { diskOf } from "./platform";
import { preJob } from "./pre";
import { alsoOf, locks, needsTemp, packsTwice, signsIn } from "./steps";
import { read, shared, tempOf } from "./store";
import type { Hold, Job, Room, RoomView, RunState } from "./types";
import { isAway } from "./held";
import { walk } from "./zip";

// How much room there is where a backup goes and where it is made, and whether that is enough for the next ones.
const DISK = FIXED.disk, CLOUD = FIXED.cloud, SIZE = FIXED.original, FAILED = FIXED.originalFailed; // looked at again after this long
const SPARE = 1 + FIXED.spare; // a backup can be bigger than the last one
const HELD = 3; // while nothing older is deleted: it is told that room is getting short before there is none for so many
const LITTLE = FIXED.little; // of all there is, as long as no backup tells how much is needed

type Found = Room & { files?: number; on?: string; unavailable?: boolean; pathFault?: RoomView["pathFault"] }; // on: which disk or account it is, the same for all that share it
type Reading = { at: number; pending?: Promise<void>; error?: unknown; value?: Found | null };
const rooms = new Map<string, Reading>(); // null: it cannot be known

// Answers at once with what was last seen and looks again in the background.
function known(key: string, fresh: number, look: () => Promise<Found | null>, force = false): Found | null | undefined {
  const now: Reading = rooms.get(key) ?? { at: 0 };
  rooms.set(key, now);
  if (!now.pending && (force || Date.now() - now.at > fresh)) {
    const before = JSON.stringify(now.value);
    now.pending = look().then((value) => { now.value = value; now.error = undefined; }, (e) => { now.value = null; now.error = e; console.error("room not known", (e as Error).message); })
      .finally(() => { now.pending = undefined; now.at = Date.now(); if (rooms.get(key) === now && JSON.stringify(now.value) !== before) shared.changed?.(); });
  }
  lookAt((now.pending ? Date.now() : now.at) + fresh + 1);
  return now.value;
}
// A reading started before a write or deletion must not mark the old free space as fresh.
let revision = 0;
export const roomRevision = () => revision;
export function lookAgain() {
  revision++;
  for (const [key, one] of rooms) if (!key.startsWith("size ")) {
    if (one.pending) rooms.set(key, { at: 0, value: one.value });
    else one.at = 0;
  }
  shared.changed?.();
}

// Let the disk inventory use the same readings as the cards. A slow share must not block the page.
export async function settlingRooms() {
  const pending: Promise<void>[] = [];
  for (const [key, one] of rooms) if (one.pending && !key.startsWith("size ")) pending.push(one.pending);
  if (!pending.length) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.all(pending), new Promise((done) => { timer = setTimeout(done, 350); })]);
  clearTimeout(timer);
}

// How big the original is, without what is left out. Only looks at the files, one folder after the other, which takes a while for a big one.
async function sizeOf(root: string, skip: string[]): Promise<Found> {
  let size = 0, count = 0, files: string[] = [];
  const flush = async () => {
    for (const s of await Promise.all(files.map((f) => fs.stat(path.join(root, f)).catch(() => null)))) if (s) { size += s.size; count++; }
    files = [];
  };
  for await (const { name, folder } of walk(root, skip)) if (!folder && files.push(name) === 32) await flush();
  await flush();
  return { total: size, free: null, files: count };
}

export async function storeRoom(dir: string): Promise<RoomView> {
  const { known, total, free } = view(await onDisk(dir));
  return { known, total, free, need: null, more: 0, short: 0 };
}

// The folder itself may only be made by the first backup.
export async function onDisk(dir: string): Promise<Found | null> {
  for (let at = dir; ; at = path.dirname(at)) {
    const s = await fs.statfs(at).catch(() => null);
    // By its number, so that a disk is the same one under every path. Some shared folders have none: then it is the start of the path.
    if (s) { const total = s.blocks * s.bsize, dev = await fs.stat(at).then((f) => f.dev, () => 0); return { total, free: s.bavail * s.bsize, on: `${dev || diskOf(at)} ${total}` }; }
    if (path.dirname(at) === at) return null;
  }
}

// Use the free-space cache and its next refresh to confirm a missing volume.
function diskRoom(dir: string, active: boolean) {
  if (!active) return known(`off ${dir}`, DISK, () => onDisk(dir));
  return known(dir, DISK, async () => {
    const previous = rooms.get(dir)?.value?.pathFault;
    const room = await onDisk(dir);
    if (!dir || !path.isAbsolute(dir)) return room;
    try {
      if ((await fs.stat(dir)).isDirectory()) {
        const folder = await fs.opendir(dir, { bufferSize: 1 });
        try { await folder.read(); } finally { await folder.close(); }
      } else await fs.access(dir, fs.constants.R_OK);
      return room;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const missing = code === "ENOENT" || code === "ENOTDIR";
      const root = diskOf(dir);
      const gone = missing && await fs.stat(root).then(() => false, (e) => e.code === "ENOENT");
      const drive = gone ? root.replace(/^([a-z]):\\$/i, (_, letter: string) => letter.toUpperCase() + ":") : undefined;
      const reason = gone ? previous?.drive === drive ? "drive" : "checking" : missing ? "missing" : "read";
      const since = previous && previous.drive === drive && (gone || previous.reason === reason) ? previous.since : Date.now();
      return { ...room ?? { total: null, free: null, unavailable: true }, pathFault: { reason, drive, since } };
    }
  });
}

async function inDrive(job: Job): Promise<Room> {
  const { storageQuota: { limit, usage } = {}, user } = await json<{ storageQuota?: { limit?: string; usage?: string }; user?: { emailAddress?: string } }>(await ask(job, `${DRIVE}/about?fields=storageQuota,user(emailAddress)`));
  keepAccount(job.drive!.refreshToken, user?.emailAddress);
  return limit ? { total: Number(limit), free: Math.max(0, Number(limit) - Number(usage)) } : { total: null, free: null };
}

// Never told as it is: it can hold a token.
const secretly = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 16);
const account = (key: string, look: () => Promise<Room | null>, force = false) => known(key, CLOUD, async () => { const room = await look(); return room && { ...room, on: key }; }, force);
// Phone status may reuse a capacity reading, never start one.
export function knownCapacity(drive: NonNullable<Job["drive"]>): Room | undefined {
  const secret = drive.s3 ? drive.s3.secretKey : drive.refreshToken;
  if (!secret) return;
  const room = rooms.get((drive.s3?.kind ?? "google") + " " + secret)?.value;
  if (room) return { free: room.free, total: room.total };
}

// Join any reading already in progress and refresh the same cache used by the store.
export async function checkedDriveRoom(job: Job): Promise<RoomView> {
  const { s3, refreshToken } = job.drive!;
  const key = s3 ? s3.kind + " " + s3.secretKey : "google " + refreshToken;
  account(key, () => s3 ? roomInBucket(s3) : inDrive(job), true);
  const reading = rooms.get(key)!;
  await reading.pending;
  if (reading.error) throw reading.error;
  const { known, total, free, need, more, short } = view(reading.value ?? null);
  return { known, total, free, need, more, short };
}

function roomAt(job: Job): Found | null | undefined {
  const { drive, dest } = job;
  if (!drive) return diskRoom(dest, job.enabled && !job.placeOff);
  if (!drive.s3) return connection(drive) === "ok" ? account(`google ${drive.refreshToken}`, () => inDrive(job)) : undefined;
  if (!signsIn(drive.s3)) return null; // a bucket does not tell
  return drive.s3.secretKey && !drive.s3.expired ? account(`${drive.s3.kind} ${drive.s3.secretKey}`, () => roomInBucket(drive.s3!)) : undefined;
}

// What a backup needs at one place. next: for the next one; stay: what is added until as many are kept as are wanted; pass: what is only there while it runs.
type Need = { next: number; stay: number; pass: number };
export type Rooms = Record<string, RoomView & { on?: string; its?: Need }>;

// `need`: what is needed there until as many are kept as are wanted.
function view(room: Found | null, its?: Need): Rooms[string] {
  const { total, free, on } = room ?? { total: null, free: null };
  const need = its ? its.stay + its.pass : null;
  const short = free === null ? 0 : !its ? (free < total! * LITTLE ? 1 : 0) : free < its.next ? 2 : free < need! ? 1 : 0;
  return { known: !!room && !room.unavailable, ...(room?.pathFault && { pathFault: room.pathFault }), total, free, need, more: free === null || need === null ? 0 : Math.max(0, need - free), short, on, its };
}

// Backups on the same disk, or in the same account, need room together. What stays adds up. What is only there while one runs is needed once: they run one after the other.
// A backup that is switched off counts for its own card only. One that will not fit by itself is told as before; that they do not fit together is told as getting short.
export function together(list: { id: string; on: boolean; busy: boolean; rooms: Rooms }[]): Record<string, RoomView>[] {
  const disks = new Map<string, { id: string; on: boolean; busy: boolean; stay: number; pass: number }[]>();
  for (const { id, on: enabled, busy, rooms } of list) {
    for (const { on, its } of Object.values(rooms)) {
      if (!on || !its) continue;
      if (!disks.has(on)) disks.set(on, []);
      const all = disks.get(on)!, mine = all.find((one) => one.id === id);
      if (mine) { mine.stay += its.stay; mine.pass += its.pass; } else all.push({ id, on: enabled, busy, stay: its.stay, pass: its.pass });
    }
  }
  return list.map(({ id, rooms }) => Object.fromEntries(Object.entries(rooms).map(([at, { on, its, ...room }]) => {
    if (!on || !its || room.free === null) return [at, room];
    const all = disks.get(on)!.filter((one) => one.on || one.id === id);
    const need = all.reduce((sum, one) => sum + one.stay, 0) + Math.max(...all.map((one) => one.pass));
    // While one of them runs, its files are in the way for a moment.
    const short = room.short || (room.free < need && !all.some((one) => one.busy) ? 1 : 0);
    return [at, { ...room, need, more: Math.max(0, need - room.free), short, cards: all.length, disk: secretly(on) }];
  })));
}

// `counts`: how many backups there are, for each place. Nothing for one that was not looked at yet.
export function roomsOf(full: Job, state: RunState | undefined, counts: (number | null)[], hold?: Hold): Rooms {
  const all: Rooms = {};
  if (full.draft) return all;
  // While nothing older is deleted the next ones can be as big as they used to be, and each needs room of its own.
  const last = chained(full) ? Math.max(state?.full ?? 0, state?.size ?? 0) || null : state?.size ?? null; // the next one can be a full one
  const size = hold ? Math.max(hold.usual, last ?? 0) : last;
  const each = spread(full);
  // The original: only to be seen.
  if (!isAway(full) && full.source) {
    const { skip = [] } = full;
    [full.source, ...alsoOf(full)].forEach((at, i) => {
      const disk = diskRoom(at, full.enabled), id = `size ${at}|${skip.join()}`, its = known(id, rooms.get(id)?.value === null ? FAILED : SIZE, () => sizeOf(at, skip));
      if (disk !== undefined) all[i ? `also${i}` : "source"] = { ...view(disk), short: 0, ...(its ? { size: its.total!, files: its.files } : its === null && { unsized: true as const }) };
    });
  }
  const add = (id: string, room: Found | null | undefined, next: number, stay: number, pass: number) => {
    if (room !== undefined) all[id] = view(room, size ? { next: size * next, stay: size * stay, pass: size * pass } : undefined);
  };
  // A copy store: only to be seen. What goes there is chosen by hand.
  for (const { id, dest } of full.stores ?? []) {
    if (!dest) continue;
    const disk = diskRoom(dest, full.enabled);
    if (disk !== undefined) all[`store ${id}`] = { ...view(disk), short: 0 };
  }
  if (needsTemp(full)) {
    const dir = tempOf(full), has = (of: (p: Job) => boolean) => Number(each.some((p) => !p.placeOff && of(p))), times = (1 + Math.max(has(packsTwice), has(locks))) * SPARE; // the folder is gone before the zip gets its password
    add("temp", diskRoom(dir, full.enabled), times, 0, times);
  }
  // Where the backup before a restore is made, when that is another folder: only to be seen.
  if (needsTemp(preJob(full)) && (full.preTemp || !needsTemp(full))) { const disk = diskRoom(tempOf(preJob(full)), full.enabled); if (disk !== undefined) all.preTemp = { ...view(disk), short: 0 }; }
  placesOf(full).forEach(({ id }, i) => {
    const job = each[i], { method, keep } = job, count = counts[i] ?? 0;
    if (job.placeOff) {
      const room = roomAt(job);
      if (room !== undefined) all[id] = { ...view(room), short: 0 };
      return;
    }
    // One that goes on with an older backup needs room only for what is new. All others are there beside the old ones, before the oldest goes.
    const inside = method === "sync" || (!job.drive && !isAway(job) && method !== "zip" && method !== "dump" && (job.type !== "gitea" || method === "copy"));
    const left = hold ? HELD : Math.max(0, (method === "sync" ? 1 : keep) - count);
    if (inside && (method === "sync" || !hold)) add(id, roomAt(job), left ? SPARE : SPARE - 1, left ? left * SPARE : SPARE - 1, 0);
    else add(id, roomAt(job), SPARE, left * SPARE, SPARE);
  });
  return all;
}

// What is getting short and was not told yet. Told again only when there was enough in the meantime, or when it gets worse.
export async function shortOnes(list: { id: string; rooms: Record<string, RoomView> }[]) {
  const { state } = await read();
  return list.flatMap(({ id, rooms }) => {
    const told = state[id]?.short ?? {};
    const now: Record<string, 1 | 2> = {};
    const fresh: string[] = [];
    for (const [at, one] of Object.entries(rooms)) {
      const before = told[at];
      const enough = one.short === 0 && (one.need === null || one.free === null || one.free > one.need * 1.1);
      if (one.short > (before ?? 0)) { now[at] = one.short as 1 | 2; fresh.push(at); } else if (before && !enough) now[at] = before;
    }
    // Not known just now: as it was.
    for (const [at, level] of Object.entries(told)) if (!rooms[at]?.known) now[at] ??= level;
    return JSON.stringify(now) === JSON.stringify(told) ? [] : [{ id, short: now, fresh }];
  });
}
