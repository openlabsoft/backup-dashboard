import { createHash } from "node:crypto";
import { FIXED } from "./fixed";
import fs from "node:fs/promises";
import path from "node:path";
import { roomInBucket } from "./bucket";
import { ask } from "./drive";
import { connection, DRIVE } from "./google";
import { placesOf, spread } from "./places";
import { diskOf } from "./platform";
import { alsoOf, needsTemp, packsTwice, signsIn } from "./steps";
import { read, shared, tempOf } from "./store";
import type { Job, Room, RoomView, RunState } from "./types";
import { isAway } from "./held";
import { walk } from "./zip";

// How much room there is where a backup goes and where it is made, and whether that is enough for the next ones.
const DISK = FIXED.disk, CLOUD = FIXED.cloud, SIZE = FIXED.original; // looked at again after this long
const SPARE = 1 + FIXED.spare; // a backup can be bigger than the last one
const LITTLE = FIXED.little; // of all there is, as long as no backup tells how much is needed

type Found = Room & { on?: string }; // on: which disk or account it is, the same for all that share it
type Reading = { at: number; pending?: Promise<void>; value?: Found | null };
const rooms = new Map<string, Reading>(); // null: it cannot be known

// Answers at once with what was last seen and looks again in the background.
function known(key: string, fresh: number, look: () => Promise<Found | null>): Found | null | undefined {
  const now: Reading = rooms.get(key) ?? { at: 0 };
  rooms.set(key, now);
  if (!now.pending && Date.now() - now.at > fresh) {
    now.pending = look().then((value) => { now.value = value; }, (e) => { now.value = null; console.error("room not known", (e as Error).message); })
      .finally(() => { now.pending = undefined; now.at = Date.now(); if (rooms.get(key) === now) shared.changed?.(); });
  }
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
async function sizeOf(root: string, skip: string[]): Promise<Room> {
  let size = 0, files: string[] = [];
  const flush = async () => {
    for (const s of await Promise.all(files.map((f) => fs.stat(path.join(root, f)).catch(() => null)))) size += s?.size ?? 0;
    files = [];
  };
  for await (const { name, folder } of walk(root, skip)) if (!folder && files.push(name) === 32) await flush();
  await flush();
  return { total: size, free: null };
}

export async function storeRoom(dir: string): Promise<RoomView> {
  const { known, total, free } = view(await onDisk(dir));
  return { known, total, free, need: null, more: 0, short: 0 };
}

// The folder itself may only be made by the first backup.
async function onDisk(dir: string): Promise<Found | null> {
  for (let at = dir; ; at = path.dirname(at)) {
    const s = await fs.statfs(at).catch(() => null);
    // By its number, so that a disk is the same one under every path. Some shared folders have none: then it is the start of the path.
    if (s) { const total = s.blocks * s.bsize, dev = await fs.stat(at).then((f) => f.dev, () => 0); return { total, free: s.bavail * s.bsize, on: `${dev || diskOf(at)} ${total}` }; }
    if (path.dirname(at) === at) return null;
  }
}

async function inDrive(job: Job): Promise<Room> {
  const { storageQuota: { limit, usage } = {} } = await (await ask(job, `${DRIVE}/about?fields=storageQuota`)).json() as { storageQuota?: { limit?: string; usage?: string } };
  return limit ? { total: Number(limit), free: Math.max(0, Number(limit) - Number(usage)) } : { total: null, free: null };
}

// Never told as it is: it can hold a token.
const secretly = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 16);
const account = (key: string, look: () => Promise<Room | null>) => known(key, CLOUD, async () => { const room = await look(); return room && { ...room, on: key }; });
function roomAt(job: Job): Found | null | undefined {
  const { drive, dest } = job;
  if (!drive) return known(dest, DISK, () => onDisk(dest));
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
  return { known: !!room, total, free, need, more: free === null || need === null ? 0 : Math.max(0, need - free), short, on, its };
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
export function roomsOf(full: Job, state: RunState | undefined, counts: (number | null)[]): Rooms {
  const all: Rooms = {};
  if (full.draft) return all;
  const size = state?.size ?? null;
  const each = spread(full);
  // The original: only to be seen.
  if (!isAway(full) && full.source) {
    const { skip = [] } = full;
    [full.source, ...alsoOf(full)].forEach((at, i) => {
      const disk = known(at, DISK, () => onDisk(at)), its = known(`size ${at}|${skip.join()}`, SIZE, () => sizeOf(at, skip));
      if (disk !== undefined) all[i ? `also${i}` : "source"] = { ...view(disk), short: 0, ...(its && { size: its.total! }) };
    });
  }
  const add = (id: string, room: Found | null | undefined, next: number, stay: number, pass: number) => {
    if (room !== undefined) all[id] = view(room, size ? { next: size * next, stay: size * stay, pass: size * pass } : undefined);
  };
  // A copy store: only to be seen. What goes there is chosen by hand.
  for (const { id, dest } of full.stores ?? []) {
    const disk = known(dest, DISK, () => onDisk(dest));
    if (disk !== undefined) all[`store ${id}`] = { ...view(disk), short: 0 };
  }
  if (needsTemp(full)) {
    const dir = tempOf(full), times = (each.some(packsTwice) ? 2 : 1) * SPARE;
    add("temp", known(dir, DISK, () => onDisk(dir)), times, 0, times);
  }
  placesOf(full).forEach(({ id }, i) => {
    const job = each[i], { method, keep } = job, count = counts[i] ?? 0;
    // One that goes on with an older backup needs room only for what is new. All others are there beside the old ones, before the oldest goes.
    const inside = method === "sync" || (!job.drive && !isAway(job) && method !== "zip" && method !== "dump" && (job.type !== "gitea" || method === "copy"));
    const left = Math.max(0, (method === "sync" ? 1 : keep) - count);
    if (inside) add(id, roomAt(job), left ? SPARE : SPARE - 1, left ? left * SPARE : SPARE - 1, 0);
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
