import { FIXED } from "./fixed";
import fs from "node:fs/promises";
import path from "node:path";
import { roomInBucket } from "./bucket";
import { ask } from "./drive";
import { connection, DRIVE } from "./google";
import { placesOf, spread } from "./places";
import { alsoOf, needsTemp, packsTwice, signsIn } from "./steps";
import { read, shared, tempHome } from "./store";
import type { Job, Room, RoomView, RunState } from "./types";
import { isAway } from "./held";
import { walk } from "./zip";

// How much room there is where a backup goes and where it is made, and whether that is enough for the next ones.
const DISK = FIXED.disk, CLOUD = FIXED.cloud, SIZE = FIXED.original; // looked at again after this long
const SPARE = 1 + FIXED.spare; // a backup can be bigger than the last one
const LITTLE = FIXED.little; // of all there is, as long as no backup tells how much is needed

const rooms = new Map<string, { at: number; busy: boolean; value?: Room | null }>(); // null: it cannot be known

// Answers at once with what was last seen and looks again in the background.
function known(key: string, fresh: number, look: () => Promise<Room | null>): Room | null | undefined {
  const now = rooms.get(key) ?? { at: 0, busy: false };
  rooms.set(key, now);
  if (!now.busy && Date.now() - now.at > fresh) {
    now.busy = true;
    look().then((value) => { now.value = value; }, (e) => { now.value = null; console.error("room not known", (e as Error).message); })
      .finally(() => { now.busy = false; now.at = Date.now(); shared.changed?.(); });
  }
  return now.value;
}
// After a backup there is less.
export const lookAgain = () => { for (const [key, one] of rooms) if (!key.startsWith("size ")) one.at = 0; };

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

// The folder itself may only be made by the first backup.
async function onDisk(dir: string): Promise<Room | null> {
  for (let at = dir; ; at = path.dirname(at)) {
    const s = await fs.statfs(at).catch(() => null);
    if (s) return { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
    if (path.dirname(at) === at) return null;
  }
}

async function inDrive(job: Job): Promise<Room> {
  const { storageQuota: { limit, usage } = {} } = await (await ask(job, `${DRIVE}/about?fields=storageQuota`)).json() as { storageQuota?: { limit?: string; usage?: string } };
  return limit ? { total: Number(limit), free: Math.max(0, Number(limit) - Number(usage)) } : { total: null, free: null };
}

function roomAt(job: Job): Room | null | undefined {
  const { drive, dest } = job;
  if (!drive) return known(dest, DISK, () => onDisk(dest));
  if (!drive.s3) return connection(drive) === "ok" ? known(`google ${drive.refreshToken}`, CLOUD, () => inDrive(job)) : undefined;
  if (!signsIn(drive.s3)) return null; // a bucket does not tell
  return drive.s3.secretKey && !drive.s3.expired ? known(`${drive.s3.kind} ${drive.s3.secretKey}`, CLOUD, () => roomInBucket(drive.s3!)) : undefined;
}

// `next`: what the next backup needs, `all`: what is needed until as many are kept as are wanted.
function view(room: Room | null, next: number | null, all: number | null): RoomView {
  const { total, free } = room ?? { total: null, free: null };
  const short = free === null ? 0 : next === null || all === null ? (free < total! * LITTLE ? 1 : 0) : free < next ? 2 : free < all ? 1 : 0;
  return { known: !!room, total, free, need: all, more: free === null || all === null ? 0 : Math.max(0, all - free), short };
}

// `counts`: how many backups there are, for each place. Nothing for one that was not looked at yet.
export function roomsOf(full: Job, state: RunState | undefined, counts: (number | null)[]): Record<string, RoomView> {
  const all: Record<string, RoomView> = {};
  if (full.draft) return all;
  const size = state?.size ?? null;
  const each = spread(full);
  // The original: only to be seen.
  if (!isAway(full) && full.source) {
    const { skip = [] } = full;
    [full.source, ...alsoOf(full)].forEach((at, i) => {
      const disk = known(at, DISK, () => onDisk(at)), its = known(`size ${at}|${skip.join()}`, SIZE, () => sizeOf(at, skip));
      if (disk !== undefined) all[i ? `also${i}` : "source"] = { ...view(disk, null, null), short: 0, ...(its && { size: its.total! }) };
    });
  }
  const add = (id: string, room: Room | null | undefined, next: number, whole: number) => {
    if (room !== undefined) all[id] = view(room, size && size * next, size && size * whole);
  };
  if (needsTemp(full)) {
    const dir = full.tempDir || tempHome, times = (each.some(packsTwice) ? 2 : 1) * SPARE;
    add("temp", known(dir, DISK, () => onDisk(dir)), times, times);
  }
  placesOf(full).forEach(({ id }, i) => {
    const job = each[i], { method, keep } = job, count = counts[i] ?? 0;
    // One that goes on with an older backup needs room only for what is new. All others are there beside the old ones, before the oldest goes.
    const inside = method === "sync" || (!job.drive && !isAway(job) && method !== "zip" && method !== "dump" && (job.type !== "gitea" || method === "copy"));
    const left = Math.max(0, (method === "sync" ? 1 : keep) - count);
    const next = inside && !left ? SPARE - 1 : SPARE;
    add(id, roomAt(job), next, Math.max(next, (left + (inside ? 0 : 1)) * SPARE));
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
