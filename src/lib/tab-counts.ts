import { drillHome } from "./drill";
import { diskId, localDisks } from "./disk-view";
import { allStores, ownStore } from "./depot-place";
import { FIXED } from "./fixed";
import { GUEST, rootOf } from "./guests";
import { farView, through } from "./pcs";
import { placesOf } from "./places";
import { filesHere } from "./relay-counts";
import { needsTemp } from "./steps";
import { read, tempOf } from "./store";
import { STORE } from "./disk-files";
import { Far } from "./virtual/files";
import { long } from "./virtual/crowd";
import { shelves } from "./virtual/disks";
import type { World } from "./virtual/world";

// How many backup files and disks a PC has, for the tabs of the page: as many as the tabs themselves tell. Missing: not known; soon: something is still being looked at.
export type TabCount = { files?: number; disks?: number; soon?: true };

export async function countsHere(): Promise<TabCount> {
  const d = await read(), { files, from, soon } = await filesHere(d), disks = new Set((await localDisks()).map(({ name }) => name)), depots = allStores(d);
  const jobs = [...d.jobs, ...(d.trash ?? []).map(({ job }) => job)].filter((job) => !job.draft);
  // A disk that is away and every cloud stand there too, as soon as something is to be saved to them.
  const where = jobs.flatMap((job) => placesOf(job).map(({ dest, drive }) => diskId(dest, drive)));
  for (const job of d.jobs) {
    if (job.draft) continue;
    if (needsTemp(job)) where.push(diskId(tempOf(job)));
    if (job.drill) where.push(diskId(job.drill.dir || drillHome));
    for (const store of job.stores ?? []) if ([...from].some((one) => one.startsWith(`${job.id} ${STORE}${store.id} `))) where.push(diskId(store.dest));
  }
  for (const guest of d.guests ?? []) {
    const depot = from.has(`${guest.job.id} ${GUEST}${guest.id}`) && depots.find((one) => one.copy && ownStore(one, guest.job.id) && rootOf(one) === guest.root);
    if (depot) where.push(diskId(depot.dest, depot.drive));
  }
  for (const id of await Promise.all(where)) disks.add(id);
  return { files, disks: disks.size, ...(soon && { soon }) };
}

// All pages ask at once, but a PC only now and then. One that takes its time is told as it was.
const peers = new Map<string, { at: number; value: TabCount; work?: Promise<void> }>();
const number = (n: unknown) => (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined);
async function countsOn(pc: string): Promise<TabCount> {
  let its = peers.get(pc);
  if (!its) peers.set(pc, its = { at: 0, value: { soon: true } });
  const mine = its;
  if (!mine.work && Date.now() - mine.at > FIXED.relayWait) {
    mine.work = (pc ? through(pc, "view", "GET", "/api/disks/counts", undefined).then(({ status, body }) => { if (status >= 400) throw new Error(); return body as TabCount; }) : countsHere())
      .then((its) => ({ files: number(its?.files), disks: number(its?.disks), ...(its?.soon === true && { soon: true as const }) }), () => ({}))
      .then((value) => { mine.value = value; mine.at = Date.now(); mine.work = undefined; });
  }
  if (mine.work) await Promise.race([mine.work, new Promise((done) => setTimeout(done, FIXED.relayWait))]);
  return mine.value;
}
export async function tabCounts(): Promise<Record<string, TabCount>> {
  const online = ((await read()).pcs?.list ?? []).filter((p) => farView(p).online).map(({ id }) => id);
  for (const pc of peers.keys()) if (pc && !online.includes(pc)) peers.delete(pc);
  return Object.fromEntries(await Promise.all(["", ...online].map(async (pc) => [pc, await countsOn(pc)] as const)));
}

// The virtual PCs. A virtual card on a real PC counts there.
const known = new WeakMap<World["jobs"], Map<string, { mark: string; files: number }>>();
export async function virtualCounts(world: World): Promise<Record<string, TabCount>> {
  const { jobs, pcs } = world, had = known.get(jobs) ?? new Map<string, { mark: string; files: number }>();
  known.set(jobs, had);
  const far = world.run(() => new Far(world, new Set(pcs.map(({ id }) => id)))), files = await long(world, far.filesOn(had));
  return world.run(() => {
    const add = (pc: string, n: number) => files.set(pc, (files.get(pc) ?? 0) + n);
    for (const { id, online } of pcs) if (online && jobs.owned(id).size) add(id, shelves(id, true).files.length);
    for (const file of shelves("").files) add(jobs.get(file.job)?.pc ?? "", 1);
    return Object.fromEntries([...pcs.map(({ id, disks }) => [id, { files: files.get(id) ?? 0, disks: disks.length }] as const), ...(files.has("") ? [["", { files: files.get("") }] as const] : [])]);
  });
}
