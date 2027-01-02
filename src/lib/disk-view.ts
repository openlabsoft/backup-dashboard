import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { isPre } from "./pre";
import { accountMail, knowsAccount } from "./cloud-accounts";
import { allStores, asJob } from "./depot-place";
import { storesOf } from "./copies";
import { copiedFrom, inStore, isFolder, type Kept, keptAt, madeBy, nameAt, onDisk, pastOf, ready, type State, stateOf, stillLooks, STORE } from "./disk-files";
import { remember, type Trend, trendOf } from "./disk-trend";
import { noteStored } from "./stored-log";
import { isChanged, NEEDED, neededBy, needsAt } from "./chain";
import { linksOf } from "./chain-log";
import { drillHome } from "./drill";
import { ALREADY_TESTED, readDrills } from "./drill-log";
import { list } from "./job-list";
import { looksIn } from "./file-marks";
import { FIXED } from "./fixed";
import { connection } from "./google";
import { cloudJob, guest, GUEST, guestAt, guestsNow, shelfOf } from "./guests";
import { machine } from "./machine";
import { drivesIn, only, placesOf } from "./places";
import { ownSubs } from "./store-fault";
import { diskOf, windows } from "./platform";
import { checkedDriveRoom, roomRevision } from "./room";
import { folderSize } from "./status";
import { cloudName, needsTemp, signsIn } from "./steps";
import { read, readActs, readHistory, tempOf } from "./store";
import { GONE } from "./sync";
import type { DrillRecord, Drive, Job, JobType, JobView, LogEntry, Look, RoomView, S3 } from "./types";

// How much room the backups take, for the page: every disk and account, every card and every file that is there.

export type SpotView = { id: string; name: string; cloud?: { s3?: Pick<S3, "kind"> }; about?: string; total: number | null; free: number | null } & Trend; // a disk, or an account in a cloud
export type PlaceView = { id: string; spot: string; at: string; bytes: number | null; count: number; pre?: number; short: 0 | 1 | 2; more: number; problem?: string; store?: string }; // pre: how many of them are from before a restore; store: the name of the copy store, for what was copied there; bytes: null until all of it was looked at
export type CardView = { id: string; name: string; type: JobType; keep: number; sync: boolean; trashed: boolean; places: PlaceView[] };
export type OtherView = { what: "temp" | "drill"; job: string; spot: string; at: string; bytes: number | null; short: 0 | 1 | 2; more: number };
// One backup file or folder at one place. state: ok when it is as the log says; other: something in it is not as the backup left it; unknown: that cannot be told; looks: it is being looked at. None for a folder that is kept equal.
// last: the newest one of its card. parts: in how many files it lies there, when it is more than one. others: at how many other places the same backup is. no: why it cannot be deleted here.
// guest: it came from another PC or lies in a cloud, see guests.ts: whose it is and where, for the PC of its backup can be another one.
export type KeptView = { dir?: string; guest?: { name: string; type: JobType; pc: string; title: string; dir: string; drive?: Pick<Drive, "folder"> & { s3?: Pick<S3, "kind"> } }; depot?: string; spot: string; job: string; place: string; name: string; at?: string; bytes: number | null; state?: State; last: boolean; others: number; parts?: number; drill?: "ok" | "failed" | "skipped"; lost?: true; no?: string } & Look; // lost: it holds only what changed, and an earlier one that it needs is not there
export type DisksView = { ships?: true; soon?: true; checkedDepots?: string[]; kept?: KeptView[]; spots: SpotView[]; cards: CardView[]; files: never[]; others: OtherView[] }; // soon: something is being looked at again just now; files: nothing any more, but a page of an older version on another PC still goes through it

// ---- The whole view ----

export const short = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 12);
const accountOf = ({ s3, refreshToken }: NonNullable<Job["drive"]>) => short(s3 ? [s3.kind, s3.accessKey, signsIn(s3) ? s3.secretKey : [s3.region, s3.bucket]].join("|") : `google|${refreshToken}`);
const letter = (at: string) => diskOf(at).replace(/[\\/]+$/, "") || "/";

let looked: { at: number; revision: number; value: ReturnType<typeof disksHere> } | undefined;
async function disksHere() {
  const { disks } = await machine();
  return Promise.all(disks.map(async (d) => ({ ...d, dev: (await fs.stat(windows ? `${d.name}\\` : d.name).catch(() => null))?.dev })));
}
// The nearest folder that is there tells the disk.
async function devOf(at: string): Promise<number | undefined> {
  for (let p = at; ; p = path.dirname(p)) {
    const s = await fs.stat(p).catch(() => null);
    if (s || path.dirname(p) === p) return s?.dev;
  }
}

export async function localDisks(forDisplay = false) {
  if (!looked || (forDisplay && looked.revision !== roomRevision()) || Date.now() - looked.at > FIXED.disk) looked = { at: Date.now(), revision: roomRevision(), value: disksHere() };
  return looked.value;
}

export async function diskId(dest: string, drive?: Drive) {
  if (drive) return `cloud ${accountOf(drive)}`;
  const here = await localDisks();
  const name = letter(dest);
  if (windows) return here.find((d) => d.name === name.toUpperCase())?.name ?? name;
  const dev = await devOf(dest);
  return here.find((d) => d.dev === dev)?.name ?? name;
}

// recent: only these cards. asking: also a file in a cloud that was not looked for yet counts, and is looked for then.
export async function view(open = false, recent?: Map<string, JobView>, asking = false): Promise<DisksView> {
  const data = await read(), { state } = data, depots = recent ? [] : allStores(data), look = looksIn(data);
  const jobs = recent ? data.jobs.filter(j => recent.has(j.id)) : data.jobs, trash = recent ? [] : data.trash ?? [];
  // A failed or still pending scan cannot establish that a registered store is empty.
  const checked = new Set<string>(), blind = new Set<string>(); // blind: cards with a permanent store that could not be looked at
  await Promise.all(depots.map(async (depot) => {
    if (depot.drive ? ready(depot) : depot.dest && await fs.opendir(depot.dest).then(async (dir) => { await dir.close(); return true; }).catch(() => false)) checked.add(depot.id);
  }));
  let actsKnown = true;
  const [drills, acts] = await Promise.all([readDrills().catch(() => []), [...jobs, ...trash.map((t) => t.job)].some((j) => j.stores?.length) ? readActs().catch(() => { actsKnown = false; return []; }) : []]);
  const drilled = new Map<string, DrillRecord["result"]>(); // the newest of each file at each place
  for (const { job, file, place, result, message } of drills) {
    const key = JSON.stringify([job, file, place]);
    if (result !== "stopped" && message !== ALREADY_TESTED && !drilled.has(key)) drilled.set(key, result);
  }
  const here = recent ? [] : await localDisks(true);
  const spots = new Map<string, SpotView>(here.map(({ name, total, free }) => [name, { id: name, name, total, free, days: null }]));
  const spotOf = async (at: string, room?: RoomView) => {
    const id = recent ? letter(at) : await diskId(at);
    if (!spots.has(id)) spots.set(id, { id, name: id, total: null, free: null, days: null });
    const spot = spots.get(id)!;
    if (spot.total === null && room?.known) Object.assign(spot, { total: room.total, free: room.free });
    return id;
  };
  const views = recent ?? new Map((await list()).map((j) => [j.id, j]));
  let soon = false as boolean;
  const cards: CardView[] = [], others: OtherView[] = [], kept: KeptView[] = [];
  const all = [...jobs.map((job) => ({ job, trashed: false })), ...trash.map(({ job }) => ({ job, trashed: true }))].filter(({ job }) => !job.draft);
  await Promise.all(all.map(async ({ job, trashed }) => {
    let historyKnown = true;
    const log = await readHistory(job.id).catch(() => { historyKnown = false; return []; }), places = placesOf(job), one = places.length === 1;
    const rooms = views.get(job.id)?.rooms ?? {}, past = trashed ? trash.find((t) => t.job === job)?.state : state[job.id], size = past?.size;
    const found = await Promise.all(places.map(place => recent && !place.drive
      ? onDisk(only(job, place), place.id, one, log, size).then(kept => ({ kept, problem: undefined }), () => undefined)
      : keptAt(only(job, place), place.id, one, log, size, open)));
    if (places.some((place) => stillLooks(job.id, place.id))) soon = true;
    const at: PlaceView[] = [];
    for (const [i, { id, dest, drive }] of places.entries()) {
      const its = found[i], room = rooms[id];
      let spot: string;
      if (!drive) spot = await spotOf(dest, room);
      else {
        spot = await diskId(dest, drive);
        const { s3 } = drive;
        if (!spots.has(spot)) spots.set(spot, { id: spot, name: cloudName(drive), cloud: s3 ? { s3: { kind: s3.kind } } : {}, ...(s3 && !signsIn(s3) && { about: s3.bucket }), total: null, free: null, days: null });
        if (room?.total) Object.assign(spots.get(spot)!, { total: room.total, free: room.free });
      }
      const lost = !!its?.problem && !its.kept.length; // nothing was ever seen there since the program began: then it is what the last backup said
      const whole = !lost && its?.kept.every((k) => k.bytes !== null);
      const pre = lost ? 0 : its?.kept.filter((k) => isPre(k.name)).length;
      at.push({ id, spot, ...(pre && { pre }), at: drive ? drive.folder : dest, bytes: whole ? its!.kept.reduce((n, k) => n + k.bytes!, 0) : null, count: lost ? past?.saved?.[id]?.count ?? (i ? 0 : past?.count ?? 0) : its?.kept.filter((k) => k.name !== GONE).length ?? 0, short: room?.short ?? 0, more: room?.more ?? 0, ...(its?.problem && { problem: its.problem }) });
    }
    const same = alike(job, log, found);
    const links = await linksOf(job.id);
    const tell = (its: Kept[], place: string, spot: string, depot?: string) => {
      const there = place.startsWith(STORE) ? [] : its.filter((k) => !k.sync && k.whole !== false).map((k) => k.name), changed = there.filter(isChanged); // only these need others
      for (const k of its) {
        const entry = k.sync ? undefined : madeBy(log, place, k.name) ?? (place.startsWith(STORE) ? copiedFrom(log, k.name) : undefined);
        const state = k.sync ? undefined : stateOf(k, open), elsewhere = place.startsWith(STORE) ? [] : same.besides(place, k.name), last = !place.startsWith(STORE) && same.isLast(place, k.name);
        const drill = drilled.get(JSON.stringify([job.id, k.name, place]));
        const later = changed.length ? neededBy(k.name, changed, links).length : 0;
        const no = k.sync ? "동기화 백업은 삭제 불가" : trashed ? "휴지통에 있는 백업 카드의 파일은 삭제 불가" : state === "unknown" || !entry ? "백업 기록으로 확인할 수 없어 삭제 불가" : state === "other" ? "백업할 때와 내용이 달라 삭제 불가" : later ? NEEDED(later) : undefined;
        const needs = there.length && isChanged(k.name) ? needsAt(k.name, there, links) : undefined, lost = there.length > 0 && isChanged(k.name) && (!needs || needs.lost.length > 0);
        kept.push({ ...(k.dir && { dir: k.dir }), ...(depot && { depot }), spot, job: job.id, place, name: k.name, ...(entry && { at: entry.at }), bytes: k.bytes, state, last, others: elsewhere.length, ...(k.parts && { parts: k.parts }), ...(drill && drill !== "stopped" && { drill }), ...(lost && { lost }), ...(no && { no }), ...look(job.id, place, k.name) });
      }
    };
    places.forEach(({ id, depot }, i) => {
      if (!trashed && depot && (!found[i] || found[i].problem)) checked.delete(depot.id);
      tell(found[i]?.kept ?? [], id, at[i].spot, depot?.id);
    });
    const told = job.stores?.length ? pastOf(job, acts) : undefined;
    for (const store of storesOf(job.stores)) {
      const unavailable = () => { blind.add(job.id); if (!trashed && store.depot) checked.delete(store.depot.id); };
      if (!historyKnown || !actsKnown) unavailable();
      const its = await inStore(job, store.dest, ownSubs(job, store, told!.names), log, told!.ends, unavailable).catch(() => { unavailable(); return []; });
      for (const { dir, kept: mine } of its) {
        if (!mine.length) continue;
        const id = `${STORE}${store.id} ${path.relative(store.dest, dir).split(path.sep).join("/")}`, spot = await spotOf(store.dest);
        at.push({ id, spot, at: dir, bytes: mine.every((k) => k.bytes !== null) ? mine.reduce((n, k) => n + k.bytes!, 0) : null, count: mine.length, short: 0, more: 0, store: store.title });
        tell(mine, id, spot, store.depot?.id);
      }
    }
    cards.push({ id: job.id, name: job.name, type: job.type, keep: job.keep, sync: job.method === "sync", trashed, places: at });
    if (trashed || recent) return;
    // Only the folders this program makes for itself there. What else is in the folder that was chosen is not looked at.
    const own: [OtherView["what"], string][] = [...(needsTemp(job) ? [["temp", path.join(tempOf(job), `backup-dashboard-${job.id}`)] as [OtherView["what"], string]] : []), ...(job.drill ? [["drill", path.join(job.drill.dir || drillHome, `restore-drill-${job.id}`)] as [OtherView["what"], string]] : [])];
    for (const [what, dir] of own) others.push({ what, job: job.id, spot: await spotOf(path.dirname(dir), what === "temp" ? rooms.temp : undefined), at: path.dirname(dir), bytes: (await isFolder(dir)) ? await folderSize(dir).catch(() => null) : 0, short: what === "temp" ? rooms.temp?.short ?? 0 : 0, more: what === "temp" ? rooms.temp?.more ?? 0 : 0 });
  }));
  for (const { one, depot, title, ...how } of await guestsNow(undefined, !!recent && !asking).catch((e) => { console.error("guests not looked at", e); for (const { job } of data.guests ?? []) blind.add(job.id); return []; })) {
    if (recent && !recent.has(one.job.id)) continue;
    let spot: string;
    if (!depot.drive) spot = await spotOf(depot.dest);
    else {
      const { s3 } = depot.drive;
      spot = await diskId(depot.dest, depot.drive);
      if (!spots.has(spot)) spots.set(spot, { id: spot, name: cloudName(depot.drive), cloud: s3 ? { s3: { kind: s3.kind } } : {}, ...(s3 && !signsIn(s3) && { about: s3.bucket }), total: null, free: null, days: null });
    }
    const state = stateOf({ name: one.name, bytes: one.bytes, ...how }, open);
    kept.push({ guest: { name: one.job.name, type: one.job.type, pc: one.job.pc, title, dir: guestAt(depot, one), ...(depot.drive && { drive: { folder: guestAt(depot, one), ...(depot.drive.s3 && { s3: { kind: depot.drive.s3.kind } }) } }) }, depot: depot.id, spot, job: one.job.id, place: how.key, name: one.name, ...(one.made && { at: one.made }), bytes: one.bytes, state, last: false, others: 0, ...(one.parts && { parts: one.parts }), ...(state === "other" && { no: "백업할 때와 내용이 달라 삭제 불가" }), ...look(one.job.id, how.key, one.name) });
  }
  const order = new Map(all.map(({ job }, i) => [job.id, i]));
  cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const every = [...spots.values()];
  if (recent) return { kept, spots: every, cards, files: [], others };
  // A drive or a shared folder that is away has lost nothing.
  for (const one of data.guests ?? []) { const depot = shelfOf(data, one); if (depot && !depot.drive && !(await isFolder(diskOf(depot.dest)))) blind.add(one.job.id); }
  const lie = new Map<string, { n: number; bytes: number | null }>();
  for (const { job, place, guest, bytes } of kept) {
    if (!guest && !place.startsWith(STORE)) continue;
    const sum = lie.get(job) ?? { n: 0, bytes: 0 };
    lie.set(job, { n: sum.n + 1, bytes: sum.bytes === null || bytes === null ? null : sum.bytes + bytes });
  }
  await noteStored(lie, blind);
  const past = await remember(every);
  for (const spot of every) if (spot.total) Object.assign(spot, trendOf(past[spot.id], spot.free));
  kept.sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1));
  return { ships: true, ...(soon && { soon: true as const }), checkedDepots: [...checked], kept, spots: every, cards, files: [], others };
}

// What is the same for all files of a card is worked out once.
type Found = ({ kept: Kept[] } | undefined)[];
function alike(job: Job, log: LogEntry[], found: Found) {
  const done = log.filter((e) => e.ok && !e.gone), there = placesOf(job).map(({ id }, i) => ({ id, names: new Set(found[i]?.kept.filter((k) => !k.sync).map((k) => k.name)) }));
  const newest = done.find((e) => there.some(({ id, names }) => { const name = nameAt(e, id); return !!name && !isPre(name) && names.has(name); })), runs = new Map<string, Map<string | undefined, LogEntry[]>>();
  return {
    besides(place: string, name: string): { id: string; name: string }[] {
      let at = runs.get(place);
      if (!at) runs.set(place, at = Map.groupBy(done, (e) => nameAt(e, place)));
      const both = at.get(name) ?? [];
      return there.flatMap(({ id, names }) => {
        if (id === place) return [];
        const called = both.map((e) => nameAt(e, id)).find((one) => one && names.has(one));
        return called ? [{ id, name: called }] : [];
      });
    },
    isLast: (place: string, name: string) => !!newest && nameAt(newest, place) === name,
  };
}
// At which other places the same backup is as well.
export const besides = (job: Job, log: LogEntry[], found: Found, place: string, name: string) => alike(job, log, found).besides(place, name);
// The newest backup of all that is still somewhere.
export const isLast = (job: Job, log: LogEntry[], found: Found, place: string, name: string) => alike(job, log, found).isLast(place, name);

// Whose account each cloud is, where that is known. Only for the page of the disks itself: what the view gives goes to other places too.
export async function accountsOf(spots: SpotView[]): Promise<Map<string, string>> {
  const all = new Map<string, string>();
  if (!spots.some((s) => s.cloud && !s.about)) return all;
  const data = await read();
  for (const drive of [...drivesIn(data), ...(data.trash ?? []).flatMap(({ job }) => placesOf(job).flatMap((place) => place.drive ?? []))]) {
    const mail = accountMail(drive);
    if (mail) all.set(`cloud ${accountOf(drive)}`, mail);
  }
  return all;
}

// The same for the cloud that a backup file is in. Right after a start it is not known yet: then it is read as for that page.
export async function accountAt(id: string, place: string): Promise<string | undefined> {
  let job: Job | undefined;
  if (place.startsWith(GUEST)) {
    const { one, depot } = await guest(place);
    job = cloudJob(depot, one);
  } else {
    const card = (await read()).jobs.find((j) => j.id === id), at = card && placesOf(card).find((p) => p.id === place);
    job = at && only(card, at);
  }
  return job?.drive && mailOf(job);
}
async function mailOf(job: Job) {
  const drive = job.drive!, { s3, refreshToken } = drive;
  if (!knowsAccount(s3 ? s3.secretKey : refreshToken) && (s3 ? signsIn(s3) && s3.secretKey && !s3.expired : connection(drive) === "ok")) await checkedDriveRoom(job).catch(() => { /* it is not known then */ });
  return accountMail(drive);
}

// The same for all places and stores of this PC at once, by what the page calls them: see accounts.ts there. Each account is only asked for once.
const SLOW = 8000; // ms that one cloud may keep the others waiting
export async function accountsHere(): Promise<Record<string, string>> {
  const data = await read(), asked = new Map<string, Promise<string | undefined>>(), all: Record<string, string> = {};
  const stores: [string, Job][] = [
    ...data.jobs.flatMap((job) => placesOf(job).map((place): [string, Job] => [`place ${job.id} ${place.id}`, only(job, place)])),
    ...allStores(data).map((depot): [string, Job] => [`store ${depot.id}`, asJob(depot)]),
  ];
  await Promise.all(stores.map(async ([key, job]) => {
    if (!job.drive || (job.drive.s3 && !signsIn(job.drive.s3))) return;
    const id = accountOf(job.drive);
    if (!asked.has(id)) asked.set(id, Promise.race([mailOf(job), new Promise<undefined>((done) => { setTimeout(() => done(undefined), SLOW).unref(); })]));
    const mail = await asked.get(id);
    if (mail) all[key] = all[`cloud ${id}`] = mail;
  }));
  return all;
}
