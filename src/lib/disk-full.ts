import path from "node:path";
import { accountMail } from "./cloud-accounts";
import { storesOf } from "./copies";
import { allStores } from "./depot-place";
import { diskId, localDisks } from "./disk-view";
import { dayOf, remember, soonFull, type Trend, trendOf } from "./disk-trend";
import { list } from "./job-list";
import { tellFull } from "./notify";
import { placesOf } from "./places";
import { knownCapacity } from "./room";
import { cloudName, needsTemp } from "./steps";
import { type Data, read, tempOf, update } from "./store";
import type { Depot, Drive, Job } from "./types";

// Once a day it is told, once for each, which of the disks and clouds with backups will soon be full. Their free room is written down elsewhere, see disks.controller.ts.
type Spot = { id: string; total: number | null; free: number | null; name: string; account?: string; names: string[] };

const AGAIN = 10 * 60 * 1000, TRIES = 6; // for a cloud that has not answered yet
let day = "", last = 0, tries = 0, waiting = false;
const midnight = () => { const at = new Date(); return at.setHours(24, 0, 0, 0); };
export const fullAt = () => (day !== dayOf(Date.now()) ? 0 : waiting ? last + AGAIN : midnight());

async function look() {
  const spots = new Map<string, Spot>((await localDisks()).map(({ name, total, free }) => [name, { id: name, name, total, free, names: [] }]));
  let waits = false;
  for (const job of await list()) {
    if (job.draft) continue;
    const on = new Set<string>();
    for (const { id: place, dest, drive } of placesOf(job).filter((p) => !p.placeOff)) {
      const id = await diskId(dest, drive), room = job.rooms?.[place];
      on.add(id);
      if (!drive) continue;
      if (!room) waits = true;
      if (!spots.has(id)) spots.set(id, { id, name: cloudName(drive), account: accountMail(drive) ?? (drive.s3?.bucket || undefined), total: null, free: null, names: [] });
      if (room?.total) Object.assign(spots.get(id)!, { total: room.total, free: room.free });
    }
    for (const { dest } of storesOf(job.stores)) if (path.isAbsolute(dest)) on.add(await diskId(dest));
    if (needsTemp(job)) on.add(await diskId(tempOf(job)));
    for (const id of on) spots.get(id)?.names.push(job.name);
  }
  return { spots: [...spots.values()], waits };
}

export async function tellFullSoon() {
  const now = Date.now(), today = dayOf(now);
  if (fullAt() > now) return;
  tries = day === today ? tries + 1 : 1;
  const { spots, waits } = await look();
  const past = await remember([]);
  day = today; last = now; waiting = waits && tries < TRIES;
  const trends = new Map<string, Trend>(spots.filter((s) => s.names.length && s.free !== null && s.total).map((s) => [s.id, trendOf(past[s.id], s.free)]));
  const before = (await read()).full ?? [], { fresh, told } = soonFull(before, trends);
  if (told.join("\n") !== before.join("\n")) await update((d) => { if (told.length) d.full = told; else delete d.full; });
  for (const { id, name, account, names, free, total } of spots) if (fresh.includes(id)) tellFull({ name, account, names, free: free!, total: total!, days: trends.get(id)!.days! });
}

// The same for the phone: by the names of the disks, and of the clouds by the key of a card's place or a store. Only now and then, for each other number is sent to it.
export type Fills = { disks: Record<string, Trend>; clouds: Record<string, Trend> };
const HOUR = 60 * 60 * 1000;
let known: { at: number; places: string; value: Promise<Fills> } | undefined;
async function fillsNow({ jobs, depots }: { jobs: Job[]; depots: Depot[] }): Promise<Fills> {
  const past = await remember([]), all: Fills = { disks: {}, clouds: {} };
  const told = (trend: Trend) => trend.days !== null || !!trend.trend;
  for (const { name, free, total } of await localDisks()) { const trend = trendOf(past[name], total ? free : null); if (told(trend)) all.disks[name] = trend; }
  const add = async (key: string, dest: string, drive?: Drive) => {
    const room = drive && knownCapacity(drive);
    if (!room?.total) return;
    const trend = trendOf(past[await diskId(dest, drive)], room.free);
    if (told(trend)) all.clouds[key] = trend;
  };
  for (const { id, dest, drive } of depots) await add(id, dest, drive);
  for (const job of jobs) for (const { id, depot, dest, drive } of placesOf(job)) if (!depot) await add(`${job.id}:${id}`, dest, drive);
  return all;
}
export function fills(data: Data): Promise<Fills> {
  const depots = allStores(data), its = { jobs: data.jobs, depots }, places = JSON.stringify([depots.map((d) => [d.id, d.drive && !!knownCapacity(d.drive)?.total]), data.jobs.map((j) => [j.id, placesOf(j).map((p) => [p.id, p.drive && !!knownCapacity(p.drive)?.total])])]);
  if (!known || known.places !== places || Date.now() - known.at > HOUR) known = { at: Date.now(), places, value: fillsNow(its).catch((e) => { console.error("forecast of the disks not made", e); return { disks: {}, clouds: {} }; }) };
  return known.value;
}
