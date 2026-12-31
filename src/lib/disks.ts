import { permanentName } from "./words";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { actor } from "./actor";
import { type Backup, backups as inBucket, intactBucket, list as filesInBucket, place as placeIn, unlike } from "./bucket";
import { commit } from "./cancel";
import { type Under, alreadyThere, batch, begin as start, bring, notCopying, sameAs, storeDir, storesOf } from "./copies";
import { titled } from "./depot-place";
import { depotViews } from "./depots";
import { copyOnDisk, itself, type Located, locate, onDisk as located } from "./download";
import { drillHome } from "./drill";
import { ALREADY_TESTED, readDrills } from "./drill-log";
import { ask, backups as inDrive, intact, FILES, json, patiently, tree } from "./drive";
import { list } from "./engine";
import { FIXED } from "./fixed";
import { connection } from "./google";
import { daysOf, whereOf } from "./keep";
import { GUEST, checkCopyPath, cloudJob, dropGuest, guest, guestsNow, guestAt, pathOf } from "./guests";
import { machine } from "./machine";
import { readDest } from "./marker";
import { FIRST_PLACE, isCopied, only, type Place, placesOf, STORE_PLACE, storeSub, titleOf } from "./places";
import { diskOf, windows } from "./platform";
import { removeFile } from "./remove-file";
import { lookAgain, roomRevision, settlingRooms } from "./room";
import { type Card, type Listed, confirmPlan, digest, plan, preview, ruleOf, scope, verifyRemaining, listedIn, narrow, onlyListed } from "./retention";
import { folderSize, MARKER } from "./status";
import { cloudName, fileOf, placeName, needsTemp, signsIn } from "./steps";
import { addAct, dataDir, read, readActs, readHistory, shared, tempOf, update } from "./store";
import { GONE, MIRROR } from "./sync";
import type { More } from "./records";
import type { Act, Drive, Job, JobType, LogEntry, RoomView, S3, StoreView } from "./types";
import { driveFolderId, storeFields } from "./validate";

// How much room the backups take, and the deleting of old ones. Only what this program made is looked at one by one: of everything else only the sum is told, never a name.
// Nothing is deleted here itself. That is done by remove-file.ts, and only after another look at whether everything in it is as the backup left it.
const LATER = 60 * 1000; // what was changed longer than this after the end of a backup was changed by somebody else
const DAY = 24 * 60 * 60 * 1000;
export const TREND = { days: 30, least: 3 }; // how far back the change of the free room is looked at, and how much of it there has to be

export type SpotView = { id: string; name: string; cloud?: { s3?: Pick<S3, "kind"> }; about?: string; total: number | null; free: number | null; days: number | null }; // a disk, or an account in a cloud. days: until it is full
export type PlaceView = { id: string; spot: string; at: string; bytes: number | null; count: number; short: 0 | 1 | 2; more: number; problem?: string; store?: string }; // store: the name of the copy store, for what was copied there; bytes: null until all of it was looked at
export type CardView = { id: string; name: string; type: JobType; keep: number; sync: boolean; trashed: boolean; places: PlaceView[] };
type FileView = { job: string; name: string; at: string; places: { id: string; bytes: number | null }[]; last: boolean }; // last: the newest one at some place, which stays
export type OtherView = { what: "temp" | "drill"; job: string; spot: string; at: string; bytes: number | null; short: 0 | 1 | 2; more: number };
// One backup file or folder at one place. state: ok when it is as the log says; other: something in it is not as the backup left it; unknown: that cannot be told; looks: it is being looked at. None for a folder that is kept equal.
// last: the newest one of its card. parts: in how many files it lies there, when it is more than one. others: at how many other places the same backup is. no: why it cannot be deleted here.
// guest: it came from another PC or lies in a cloud, see guests.ts: whose it is and where, for the PC of its backup can be another one.
export type KeptView = { guest?: { name: string; type: JobType; pc: string; title: string; dir: string; drive?: Pick<Drive, "folder"> & { s3?: Pick<S3, "kind"> } }; depot?: string; spot: string; job: string; place: string; name: string; at?: string; bytes: number | null; state?: State; last: boolean; others: number; parts?: number; drill?: "ok" | "failed" | "skipped"; no?: string };
type State = "ok" | "other" | "unknown" | "looks";
export type DisksView = { ships?: true; checkedDepots?: string[]; kept?: KeptView[]; spots: SpotView[]; cards: CardView[]; files: never[]; others: OtherView[] }; // files: nothing any more, but a page of an older version on another PC still goes through it
export type Row = { job: string; name: string; place?: string; bytes: number; state: "waits" | "gone" | "failed"; why?: string };
export type TaskView = { id: string; over: boolean; rows: Row[] };

// ---- What is there ----

type Kept = { stamp?: string; parts?: number; name: string; bytes: number | null; sync?: boolean; whole?: boolean; look?: () => Promise<unknown>; key?: string }; // whole: known at once; look: how to find out, once for each key
type Seen = { kept: Kept[]; problem?: string };
const seen = new Map<string, { key: string; at: number; busy: boolean; value?: Seen }>();
const sizes = new Map<string, number | null>(); // of what was measured. null: it is being measured, or waits for it
let line: Promise<unknown> = Promise.resolve();

// One folder after the other, in the background: a big one takes a while. A finished backup does not change, so once is enough.
function measure(key: string, look: () => Promise<number>): number | null {
  const now = sizes.get(key);
  if (now !== undefined) return now;
  sizes.set(key, null);
  line = line.then(look).then((n) => { sizes.set(key, n as number); }, (e) => { sizes.delete(key); console.error("size not known", (e as Error).message); });
  return null;
}

const nameAt = (entry: LogEntry, place: string) => (entry.names ? entry.names[place] : fileOf(entry.message));
// The one that made it: a later one can name it again when nothing had changed.
const madeBy = (log: LogEntry[], place: string, name: string) => log.findLast((e) => e.ok && !e.gone && nameAt(e, place) === name);
const endOf = (e: LogEntry) => Date.parse(e.at) + e.durationMs;

const isFolder = async (at: string) => (await fs.stat(at).catch(() => null))?.isDirectory() ?? false;

async function onDisk(job: Job, place: string, one: boolean, log: LogEntry[], size?: number, strict = false): Promise<Kept[]> {
  if (strict) await fs.stat(path.join(job.dest, MARKER));
  else if (!(await fs.stat(path.join(job.dest, MARKER)).catch((e: NodeJS.ErrnoException) => { if (job.depot && e.code !== "ENOENT") throw e; return null; }))) {
    if (!(await isFolder(diskOf(job.dest)))) throw new Error("저장할 위치를 열 수 없음");
    return [];
  }
  const marker = await readDest(job, strict);
  const kept: Kept[] = [];
  for (const name of marker.snapshots) {
    const at = path.join(job.dest, name), stat = await fs.stat(at), entry = madeBy(log, place, name);
    const told = one ? entry?.size : undefined; // with several places the log knows only the size at one of them
    if (stat.isDirectory()) kept.push({ name, bytes: told ?? measure(`${at}|${stat.birthtimeMs}`, () => folderSize(at)), ...(entry && { key: `${at}|${stat.birthtimeMs}`, look: () => untouched(at, endOf(entry), told) }) });
    else kept.push({ name, bytes: stat.size, ...(entry && { whole: same(stat, endOf(entry), told) }) });
    if (strict) kept[kept.length - 1].stamp = digest([stat.dev, stat.ino, stat.ctimeMs, stat.size]);
  }
  if (!marker.synced) return kept;
  const mirror = path.join(job.dest, MIRROR), gone = path.join(job.dest, GONE), last = log.find((e) => e.ok)?.at;
  if (await isFolder(mirror)) kept.push({ name: MIRROR, sync: true, bytes: (one ? size : undefined) ?? measure(`${mirror}|${last}`, () => folderSize(mirror)) });
  if (await isFolder(gone)) kept.push({ name: GONE, sync: true, bytes: measure(`${gone}|${last}`, () => folderSize(gone)) });
  return kept;
}

async function inCloud(job: Job, place: string, one: boolean, log: LogEntry[], size?: number, strict = false): Promise<Kept[]> {
  const { drive } = job;
  const complete = (done: boolean) => {
    if (strict && !done) throw new Error("백업 파일 확인 불가");
    return done;
  };
  if (drive!.s3) return (await inBucket(job)).filter((b) => complete(b.done)).map((b) => ({ ...(strict && { stamp: digest([b.set, b.files]) }), name: b.name, bytes: sent(b), ...(b.parts && { parts: b.parts }), ...(b.sync ? { sync: true } : { key: `${job.id} ${b.set}`, look: () => sentOnly(job, b) }) }));
  const kept: Kept[] = [];
  for (const b of await inDrive(job, driveFolderId(drive!.folder))) {
    if (!complete(b.done)) continue;
    const [{ id, name: first }] = b.files, name = b.files.length > 1 ? first.replace(/\.\d{3}$/, "") : first;
    const told = one ? (b.sync ? size : madeBy(log, place, name)?.size) : undefined;
    const bytes = b.folder ? told ?? [...(await tree(job, b.set, id)).found.values()].reduce((n, i) => n + Number(i.size ?? 0), 0) : b.files.reduce((n, f) => n + Number(f.size ?? 0), 0);
    kept.push({ name, bytes, ...(!b.folder && b.files.length > 1 && { parts: b.files.length }), ...(strict && { stamp: digest([b.set, b.files]) }), ...(b.sync ? { sync: true } : b.folder && b.whole ? { key: `${job.id} ${b.set}`, look: () => onlyOurs(job, b.set, id) } : { whole: b.whole }) });
  }
  return kept;
}

const sent = (b: Backup) => Object.values(b.files).reduce((n, [bytes]) => n + bytes, 0);

// Copies that were made by hand, in a folder that is called after the backup. There is no list of them there: only what has the name of a backup from the log is looked at, and only what was there when the copying ended is ours.
export const STORE = STORE_PLACE;
async function inStore(job: Job, dest: string, names: string[], log: LogEntry[], ends: number[], unavailable?: () => void, single = false): Promise<{ dir: string; kept: Kept[] }[]> {
  if (!(await isFolder(diskOf(dest)))) throw new Error("저장할 위치를 열 수 없음");
  const one = placesOf(job).length === 1, known = new Map(log.toReversed().flatMap((e) => (e.ok ? [fileOf(e.message), ...Object.values(e.names ?? {})].flatMap((name) => (name ? [[name, e] as const] : [])) : [])));
  return Promise.all([...new Set(names.map((name) => name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/[. ]+$/, "") || job.id))].map(async (folder) => {
    const dir = path.join(dest, folder), kept: Kept[] = [];
    for (const name of await fs.readdir(dir).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") unavailable?.(); return []; })) {
      const entry = known.get(name);
      if (!entry) continue;
      const at = path.join(dir, name), stat = await fs.lstat(at), stamp = [stat.dev, stat.ino, stat.ctimeMs, stat.size].join(" "), told = one ? entry.size : undefined, key = `${at}|${stat.birthtimeMs}`;
      const end = ends.findLast((t) => t >= (single ? Math.floor(stat.birthtimeMs) : stat.birthtimeMs - LATER)); // the newest comes first
      if (stat.isDirectory()) kept.push({ name, stamp, bytes: told ?? measure(key, () => folderSize(at)), ...(end && { key, look: () => untouched(at, end, told, single) }) });
      else if (stat.isFile()) kept.push({ name, stamp, bytes: stat.size, ...(end && { whole: (single ? Math.floor(stat.ctimeMs) <= end : stat.ctimeMs <= end + LATER) && (told === undefined || stat.size === told) }) });
    }
    return { dir, kept };
  }));
}
// What the activity tells of a backup: what it was called, and when copying ended.
const pastOf = (job: Job, acts: Act[]) => { const its = acts.filter((a) => a.job === job.id); return { names: [job.name, ...its.map((a) => a.name)], ends: its.filter((a) => isCopied(a.text) || /^(?:복사|영구) 저장소$/.test((a as Act & More).facts?.[0]?.[0] ?? "")).map((a) => Date.parse(a.at)) }; };

const ready = ({ drive }: Pick<Job, "drive">) => !drive || (drive.s3 ? !!drive.s3.secretKey && !drive.s3.expired : connection(drive) === "ok");

// Answers with what was last seen, and looks again in the background. The first time it is waited for a little.
async function keptAt(job: Job, place: string, one: boolean, log: LogEntry[], size?: number): Promise<Seen | undefined> {
  const id = `${job.id} ${place}`, key = `${job.dest}|${job.drive?.folder}|${log[0]?.at}|${log.filter((e) => e.gone).length}`;
  if (!ready(job)) return { kept: [], problem: `${cloudName(job.drive)} 연결 안 됨` };
  const now = seen.get(id) ?? { key: "", at: 0, busy: false };
  seen.set(id, now);
  if (!now.busy && (now.key !== key || Date.now() - now.at > (job.drive ? FIXED.cloud : FIXED.disk) || now.value?.kept.some((k) => k.bytes === null))) {
    now.busy = true;
    now.key = key;
    const work = (job.drive ? inCloud : onDisk)(job, place, one, log, size).then((kept) => { now.value = { kept }; }, (e) => { now.value = { kept: now.value?.kept ?? [], problem: (e as Error).message }; }).finally(() => { now.busy = false; now.at = Date.now(); });
    await Promise.race([work, new Promise((done) => setTimeout(done, now.value ? 300 : 1500))]);
  }
  return now.value;
}

// Whether a backup is as it was left. Looked at one after the other in the background, and again after some hours; only while somebody has the files open, for it reads the name of every file in it.
const states = new Map<string, { at: number; value: State }>();
let looks: Promise<unknown> = Promise.resolve();
function stateOf({ whole, look, key }: Kept, wanted: boolean): State {
  if (whole !== undefined) return whole ? "ok" : "other";
  if (!look || !key) return "unknown";
  const now = states.get(key);
  if (now && Date.now() - now.at < FIXED.original) return now.value;
  if (!wanted) return now?.value ?? "looks";
  states.set(key, { at: Date.now(), value: now?.value ?? "looks" });
  const end = (value: State) => { states.set(key, { at: Date.now(), value }); };
  looks = looks.then(look).then(() => end("ok"), (e) => { if (e instanceof Other) end("other"); else { end("unknown"); console.error("backup not looked at", (e as Error).message); } });
  return now?.value ?? "looks";
}

// ---- The whole view ----

const short = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 12);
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

async function localDisks(forDisplay = false) {
  if (!looked || (forDisplay && looked.revision !== roomRevision()) || Date.now() - looked.at > FIXED.disk) looked = { at: Date.now(), revision: roomRevision(), value: disksHere() };
  return looked.value;
}

async function diskId(dest: string, drive?: Drive) {
  if (drive) return `cloud ${accountOf(drive)}`;
  const here = await localDisks();
  const name = letter(dest);
  if (windows) return here.find((d) => d.name === name.toUpperCase())?.name ?? name;
  const dev = await devOf(dest);
  return here.find((d) => d.dev === dev)?.name ?? name;
}

export async function view(open = false): Promise<DisksView> {
  const { jobs, state, trash = [], depots = [] } = await read();
  // A failed or still pending scan cannot establish that a registered store is empty.
  const checked = new Set<string>();
  await Promise.all(depots.map(async (depot) => {
    if (depot.drive ? ready(depot) : depot.dest && await fs.opendir(depot.dest).then(async (dir) => { await dir.close(); return true; }).catch(() => false)) checked.add(depot.id);
  }));
  let actsKnown = true;
  const [drills, acts] = await Promise.all([readDrills().catch(() => []), [...jobs, ...trash.map((t) => t.job)].some((j) => j.stores?.length) ? readActs().catch(() => { actsKnown = false; return []; }) : []]);
  const here = await localDisks(true);
  const spots = new Map<string, SpotView>(here.map(({ name, total, free }) => [name, { id: name, name, total, free, days: null }]));
  const spotOf = async (at: string, room?: RoomView) => {
    const id = await diskId(at);
    if (!spots.has(id)) spots.set(id, { id, name: id, total: null, free: null, days: null });
    const spot = spots.get(id)!;
    if (spot.total === null && room?.known) Object.assign(spot, { total: room.total, free: room.free });
    return id;
  };
  const views = new Map((await list()).map((j) => [j.id, j]));
  const cards: CardView[] = [], others: OtherView[] = [], kept: KeptView[] = [];
  const all = [...jobs.map((job) => ({ job, trashed: false })), ...trash.map(({ job }) => ({ job, trashed: true }))].filter(({ job }) => !job.draft);
  await Promise.all(all.map(async ({ job, trashed }) => {
    let historyKnown = true;
    const log = await readHistory(job.id).catch(() => { historyKnown = false; return []; }), places = placesOf(job), one = places.length === 1;
    const rooms = views.get(job.id)?.rooms ?? {}, past = trashed ? trash.find((t) => t.job === job)?.state : state[job.id], size = past?.size;
    const found = await Promise.all(places.map((place) => keptAt(only(job, place), place.id, one, log, size)));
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
      at.push({ id, spot, at: drive ? drive.folder : dest, bytes: whole ? its!.kept.reduce((n, k) => n + k.bytes!, 0) : null, count: lost ? past?.saved?.[id]?.count ?? (i ? 0 : past?.count ?? 0) : its?.kept.filter((k) => k.name !== GONE).length ?? 0, short: room?.short ?? 0, more: room?.more ?? 0, ...(its?.problem && { problem: its.problem }) });
    }
    const tell = (its: Kept[], place: string, spot: string, depot?: string) => {
      for (const k of its) {
        const entry = k.sync ? undefined : madeBy(log, place, k.name) ?? (place.startsWith(STORE) ? log.findLast((e) => e.ok && (fileOf(e.message) === k.name || Object.values(e.names ?? {}).includes(k.name))) : undefined);
        const state = k.sync ? undefined : stateOf(k, open), elsewhere = place.startsWith(STORE) ? [] : besides(job, log, found, place, k.name), last = !place.startsWith(STORE) && isLast(job, log, found, place, k.name);
        const drill = drills.find((d) => d.job === job.id && d.file === k.name && d.place === place && d.result !== "stopped" && d.message !== ALREADY_TESTED)?.result;
        const no = k.sync ? "동기화 백업은 삭제 불가" : trashed ? "휴지통에 있는 백업 카드의 파일은 삭제 불가" : state === "unknown" || !entry ? "백업 기록으로 확인할 수 없어 삭제 불가" : state === "other" ? "백업할 때와 내용이 달라 삭제 불가" : undefined;
        kept.push({ ...(depot && { depot }), spot, job: job.id, place, name: k.name, ...(entry && { at: entry.at }), bytes: k.bytes, state, last, others: elsewhere.length, ...(k.parts && { parts: k.parts }), ...(drill && drill !== "stopped" && { drill }), ...(no && { no }) });
      }
    };
    places.forEach(({ id, depot }, i) => {
      if (!trashed && depot && (!found[i] || found[i].problem)) checked.delete(depot.id);
      tell(found[i]?.kept ?? [], id, at[i].spot, depot?.id);
    });
    const told = job.stores?.length ? pastOf(job, acts) : undefined;
    for (const store of storesOf(job.stores)) {
      const unavailable = () => { if (!trashed && store.depot) checked.delete(store.depot.id); };
      if (!historyKnown || !actsKnown) unavailable();
      const its = await inStore(job, store.dest, [storeSub(job, store), ...told!.names], log, told!.ends, unavailable).catch(() => { unavailable(); return []; });
      for (const { dir, kept: mine } of its) {
        if (!mine.length) continue;
        const id = `${STORE}${store.id} ${path.basename(dir)}`, spot = await spotOf(store.dest);
        at.push({ id, spot, at: dir, bytes: mine.every((k) => k.bytes !== null) ? mine.reduce((n, k) => n + k.bytes!, 0) : null, count: mine.length, short: 0, more: 0, store: store.title });
        tell(mine, id, spot, store.depot?.id);
      }
    }
    cards.push({ id: job.id, name: job.name, type: job.type, keep: job.keep, sync: job.method === "sync", trashed, places: at });
    if (trashed) return;
    // Only the folders this program makes for itself there. What else is in the folder that was chosen is not looked at.
    const own: [OtherView["what"], string][] = [...(needsTemp(job) ? [["temp", path.join(tempOf(job), `backup-dashboard-${job.id}`)] as [OtherView["what"], string]] : []), ...(job.drill ? [["drill", path.join(job.drill.dir || drillHome, `restore-drill-${job.id}`)] as [OtherView["what"], string]] : [])];
    for (const [what, dir] of own) others.push({ what, job: job.id, spot: await spotOf(path.dirname(dir), what === "temp" ? rooms.temp : undefined), at: path.dirname(dir), bytes: (await isFolder(dir)) ? await folderSize(dir).catch(() => null) : 0, short: what === "temp" ? rooms.temp?.short ?? 0 : 0, more: what === "temp" ? rooms.temp?.more ?? 0 : 0 });
  }));
  for (const { one, depot, title, ...how } of await guestsNow().catch((e) => { console.error("guests not looked at", e); return []; })) {
    let spot: string;
    if (!depot.drive) spot = await spotOf(depot.dest);
    else {
      const { s3 } = depot.drive;
      spot = await diskId(depot.dest, depot.drive);
      if (!spots.has(spot)) spots.set(spot, { id: spot, name: cloudName(depot.drive), cloud: s3 ? { s3: { kind: s3.kind } } : {}, ...(s3 && !signsIn(s3) && { about: s3.bucket }), total: null, free: null, days: null });
    }
    const state = stateOf({ name: one.name, bytes: one.bytes, ...how }, open);
    kept.push({ guest: { name: one.job.name, type: one.job.type, pc: one.job.pc, title, dir: guestAt(depot, one), ...(depot.drive && { drive: { folder: guestAt(depot, one), ...(depot.drive.s3 && { s3: { kind: depot.drive.s3.kind } }) } }) }, depot: depot.id, spot, job: one.job.id, place: how.key, name: one.name, ...(one.made && { at: one.made }), bytes: one.bytes, state, last: false, others: 0, ...(one.parts && { parts: one.parts }), ...(state === "other" && { no: "백업할 때와 내용이 달라 삭제 불가" }) });
  }
  const order = new Map(all.map(({ job }, i) => [job.id, i]));
  cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const every = [...spots.values()];
  const past = await remember(every);
  for (const spot of every) spot.days = untilFull(past[spot.id], spot.free);
  kept.sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1));
  return { ships: true, checkedDepots: [...checked], kept, spots: every, cards, files: [], others };
}

// At which other places the same backup is as well.
function besides(job: Job, log: LogEntry[], found: ({ kept: Kept[] } | undefined)[], place: string, name: string): { id: string; name: string }[] {
  const both = log.filter((e) => e.ok && !e.gone && nameAt(e, place) === name);
  return placesOf(job).flatMap(({ id }, i) => {
    if (id === place) return [];
    const there = both.map((e) => nameAt(e, id)).find((called) => called && found[i]?.kept.some((k) => !k.sync && k.name === called));
    return there ? [{ id, name: there }] : [];
  });
}
// The newest backup of all that is still somewhere.
function isLast(job: Job, log: LogEntry[], found: ({ kept: Kept[] } | undefined)[], place: string, name: string) {
  const there = placesOf(job).map(({ id }, i) => ({ id, names: new Set(found[i]?.kept.filter((k) => !k.sync).map((k) => k.name)) }));
  const newest = log.find((e) => e.ok && !e.gone && there.some(({ id, names }) => names.has(nameAt(e, id) ?? "")));
  return !!newest && nameAt(newest, place) === name;
}

// What can be named one by one: what is in the log and still there.
function filesOf(job: Job, log: LogEntry[], found: (Seen | undefined)[]): FileView[] {
  if (job.method === "sync") return [];
  const places = placesOf(job), there = found.map((s) => s?.kept.filter((k) => !k.sync) ?? []);
  const newest = places.map(({ id }, i) => log.flatMap((e) => (e.ok && !e.gone ? nameAt(e, id) ?? [] : [])).find((name) => there[i].some((k) => k.name === name)));
  const done = new Set<string>();
  const all: FileView[] = [];
  for (const e of log) {
    const name = e.ok && !e.gone && fileOf(e.message);
    if (!name || done.has(name)) continue;
    done.add(name);
    const its = places.flatMap(({ id }, i) => { const called = nameAt(e, id), k = there[i].find((one) => one.name === called); return k ? [{ id, bytes: k.bytes, last: newest[i] === called }] : []; });
    if (its.length) all.push({ job: job.id, name, at: e.at, places: its.map(({ id, bytes }) => ({ id, bytes })), last: its.some((one) => one.last) });
  }
  // The newest of all stays as well, wherever it is.
  if (all[0]) all[0].last = true;
  return all;
}

// ---- How long the room will do ----

type Past = Record<string, [day: string, free: number][]>;
const pastFile = path.join(dataDir, "disks.json");
let writing: Promise<unknown> = Promise.resolve();

// The free room of every place, once a day.
function remember(spots: SpotView[]): Promise<Past> {
  const next = writing.then(async () => {
    const past = await fs.readFile(pastFile, "utf8").then((text) => JSON.parse(text) as Past, () => ({}) as Past);
    const today = new Date().toLocaleDateString("sv-SE"), first = new Date(Date.now() - TREND.days * DAY).toLocaleDateString("sv-SE");
    let fresh = false;
    for (const { id, free, total } of spots) if (free !== null && total && past[id]?.at(-1)?.[0] !== today) { past[id] = [...(past[id] ?? []), [today, free]]; fresh = true; }
    for (const id of Object.keys(past)) {
      const kept = past[id].filter(([day]) => day >= first);
      if (kept.length !== past[id].length) fresh = true;
      if (kept.length) past[id] = kept; else delete past[id];
    }
    if (fresh) {
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(`${pastFile}.tmp`, JSON.stringify(past));
      await fs.rename(`${pastFile}.tmp`, pastFile);
    }
    return past;
  }).catch((e) => { console.error("free room not remembered", e); return {} as Past; });
  writing = next;
  return next;
}
function untilFull(past: Past[string] | undefined, free: number | null) {
  if (!past?.length || free === null) return null;
  const [day, before] = past[0], days = (Date.now() - Date.parse(`${day}T12:00:00`)) / DAY;
  const less = (before - free) / days;
  return days >= TREND.least && less > 0 ? Math.floor(free / less) : null;
}

// ---- Deleting ----

const same = (stat: { size: number; ctimeMs: number }, end: number, told?: number) => (told !== undefined ? stat.size === told : stat.ctimeMs <= end + LATER);
class Other extends Error { constructor() { super("백업할 때와 내용이 다름. 삭제 안 함"); } }

// Everything in the folder of a backup is as the backup left it: nothing was put in, changed or moved there since.
export async function untouched(at: string, end: number, told?: number, single = false) {
  const top = await fs.lstat(at);
  if (single && !(Math.floor(top.ctimeMs) <= end)) throw new Other();
  if (!top.isDirectory()) { if (!top.isFile() || !same(top, end, told)) throw new Other(); return top.size; }
  let size = 0;
  const latest = end + LATER, folders = [at];
  while (folders.length) {
    const dir = folders.pop()!, names = await fs.readdir(dir);
    for (let i = 0; i < names.length; i += 32) for (const { p, s } of await Promise.all(names.slice(i, i + 32).map(async (name) => ({ p: path.join(dir, name), s: await fs.lstat(path.join(dir, name)) })))) {
      if (single ? Math.floor(s.ctimeMs) > end : s.ctimeMs > latest) throw new Other();
      if (s.isDirectory()) folders.push(p); else if (s.isFile()) size += s.size;
    }
  }
  if (told !== undefined && size !== told) throw new Other();
  return size;
}

// A folder in Google Drive goes with all that is in it, so there must be nothing but what was sent.
export async function onlyOurs(job: Job, set: string, root: string) {
  const { found, extra } = await tree(job, set, root);
  const items = [...found].map(([name, i]) => ({ id: i.id, folder: name.endsWith("/"), size: Number(i.size ?? 0) }));
  const known = new Set([...items, ...extra].map((i) => i.id)), folders = [root, ...items.filter((i) => i.folder).map((i) => i.id)];
  for (let i = 0; i < folders.length; i += 40) for (let pageToken = ""; ;) {
    const query = new URLSearchParams({ q: `(${folders.slice(i, i + 40).map((id) => `'${id}' in parents`).join(" or ")}) and trashed = false`, pageSize: "1000", fields: "nextPageToken,files(id)", supportsAllDrives: "true", includeItemsFromAllDrives: "true", ...(pageToken && { pageToken }) });
    const page = await patiently(async () => json<{ files: { id: string }[]; nextPageToken?: string }>(await ask(job, `${FILES}?${query}`)));
    if (page.files.some((f) => !known.has(f.id))) throw new Other();
    if (!(pageToken = page.nextPageToken ?? "")) break;
  }
  return items.reduce((n, i) => n + i.size, 0);
}

export async function sentOnly(job: Job, b: Backup) {
  const root = placeIn(job, b);
  let size = 0;
  for (const f of await filesInBucket(job.drive!.s3!, root)) {
    const at = f.key.slice(root.length), its = b.files[at];
    if (!b.folder && !its && !/^(\.\d{3})?$/.test(at)) continue; // another one whose name only begins the same
    if (at.endsWith("/") && !f.size) continue;
    if (!its || its[0] !== f.size || unlike(its[2], f.etag)) throw new Other();
    size += f.size;
  }
  if (size !== sent(b)) throw new Other(); // one is missing
  return size;
}

// Not from what was seen before: which one is the newest can have changed.
const afresh = (job: Job, log: LogEntry[]) => Promise.all(placesOf(job).map(async (place, _, all) => ({ kept: await (place.drive ? inCloud : onDisk)(only(job, place), place.id, all.length === 1, log) })));

// What one backup takes at one place. Wrong when it is not as the backup left it.
async function verify(job: Job, place: Place, called: string, log: LogEntry[]): Promise<number> {
  const at = only(job, place), by = madeBy(log, place.id, called);
  if (!by) throw new Error("없는 백업 파일");
  if (!place.drive) return untouched(path.join(place.dest, called), endOf(by), placesOf(job).length === 1 ? by.size : undefined);
  let bytes = 0;
  if (place.drive.s3) for (const b of await inBucket(at)) { if (!b.sync && b.name === called) bytes += await sentOnly(at, b); }
  else for (const b of await inDrive(at, driveFolderId(place.drive.folder))) {
    if (b.sync || !b.files.every((f) => f.name === called || (f.name.startsWith(`${called}.`) && /^\d{3}$/.test(f.name.slice(called.length + 1))))) continue;
    if (!b.whole) throw new Other();
    bytes += b.folder ? await onlyOurs(at, b.set, b.files[0].id) : b.files.reduce((n, f) => n + Number(f.size ?? 0), 0);
  }
  return bytes;
}

// `strict`: also not when it is the newest at only one of its places.
// Looks at one backup at all of its places, anew each time: what it takes, or why it stays.
async function look(id: string, name: string, strict = true): Promise<{ entry: LogEntry; bytes: number }> {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  const log = await readHistory(id), entry = log.find((e) => e.ok && !e.gone && fileOf(e.message) === name);
  if (!entry || job.method === "sync") throw new Error("없는 백업 파일");
  const places = placesOf(job), found = await afresh(job, log);
  const file = filesOf(job, log, found).find((f) => f.name === name);
  if (!file) throw new Error("없는 백업 파일");
  if (strict && file.last) throw new Error("마지막 성공 백업은 삭제 불가");
  let bytes = 0;
  for (const place of places) {
    const called = nameAt(entry, place.id);
    if (called && file.places.some((p) => p.id === place.id)) bytes += await verify(job, place, called, log);
  }
  return { entry, bytes };
}

// One at a time. It goes on by itself, and the page asks how far it is: a big folder takes longer than an answer may.
let task: TaskView | undefined;
export const taskView = (id: string) => { if (task?.id !== id) throw new Error("없는 작업"); return task; };

export const deleting = () => !!task && !task.over;
function begin(rows: Row[], work: (row: Row) => Promise<void>) {
  if (task && !task.over) throw new Error("다른 백업 파일 삭제 중. 끝난 뒤 가능");
  const now: TaskView = { id: short(`${Date.now()} ${Math.random()}`), over: false, rows };
  task = now;
  void (async () => {
    for (const row of rows) await work(row).catch((e) => { row.state = "failed"; row.why = (e as Error).message; });
    try {
      if (rows.some((row) => row.state === "gone")) {
        // Start both readings before reporting completion, also when only copies were removed.
        lookAgain();
        const data = await read();
        await list(data);
        depotViews(data);
        await settlingRooms();
      }
    } catch (e) {
      console.error("disk refresh failed", e);
    } finally {
      seen.clear();
      now.over = true;
      shared.changed?.();
    }
  })();
  return now;
}

// A retention preview never uses the display cache. The copy stores have one of their own, see below. Account for every stored
// snapshot exactly once before trusting the order, including names specific to a destination.
// `apart`: each of several places of a backup is a card of its own, so that each is counted by itself, and none is spared for being the last.
async function inventory(job: Job, locked = false, apart = false): Promise<Card[]> {
  const card = { id: job.id, name: job.name, config: digest([job.type, job.source, job.method, placesOf(job)]) };
  if (job.method === "sync") return [{ ...card, files: [], reason: "동기화는 정리 대상에서 제외" }];
  const incomplete = "저장 위치나 백업 파일 확인 불가. 정리 제외";
  try {
    notCopying(job.id);
    if (job.draft || (!locked && shared.active.has(job.id))) throw new Error(incomplete);
    const log = await readHistory(job.id), places = placesOf(job);
    const found = await Promise.all(places.map(async (p) => {
      const one = only(job, p);
      if (!ready(one)) throw new Error(incomplete);
      const kept = await (p.drive ? inCloud : onDisk)(one, p.id, places.length === 1, log, undefined, true);
      if (kept.some((k) => k.sync || k.whole === false) || new Set(kept.map((k) => k.name)).size !== kept.length) throw new Error(incomplete);
      return { kept };
    }));
    const remaining = found.map(({ kept }) => new Map(kept.map((k) => [k.name, k])));
    const files = filesOf(job, log, found).map(({ name, last }) => {
      const entries = log.filter((e) => e.ok && !e.gone && fileOf(e.message) === name);
      const at = entries.at(-1)!.at;
      const stamps = places.map(({ id }, i) => {
        const called = nameAt(entries[0], id);
        if (entries.some((e) => nameAt(e, id) !== called)) throw new Error(incomplete);
        const one = called && remaining[i].get(called);
        if (!called || !one) return null; // taken away there, or never brought: the list of the place is whole, so it is known
        if (!one.stamp) throw new Error(incomplete);
        remaining[i].delete(called);
        return { name: called, stamp: one.stamp, place: id, bytes: one.bytes };
      });
      return { name, last, at, stamps };
    });
    if (remaining.some((m) => m.size)) throw new Error(incomplete);
    const result: Card[] = apart && places.length > 1
      ? places.map((p, i) => ({ ...card, store: titleOf(job, p.id), config: digest([card.config, p.id]), files: files.flatMap(({ at, stamps }) => (stamps[i] ? [{ ...stamps[i], at, last: false }] : [])) }))
      : [{ ...card, files: files.map(({ name, last, at, stamps }) => ({ name, last: last && !apart, at, stamp: digest(stamps.map((s) => s && [s.place, s.name, s.stamp])), bytes: stamps.some((s) => s?.bytes === null) ? null : stamps.reduce((n, s) => n + (s?.bytes ?? 0), 0) })) }];
    for (const one of result) plan(one, 1); // reject ambiguous creation times
    return result;
  } catch {
    return [{ ...card, files: [], reason: incomplete }];
  }
}

// The same of one copy store of a card: only what lies there, and nothing of it is counted for the places of the backup.
async function copied(job: Job, store: StoreView, locked = false, apart = false): Promise<Card> {
  const depot = (await read()).depots?.find((d) => d.id === store.depot?.id); // called as it is called everywhere, when it has a name
  const card = { id: job.id, name: job.name, store: depot?.name ? permanentName(depot.name) : store.title, config: digest([store.id, store.dest, storeSub(job, store)]) };
  try {
    notCopying(job.id);
    if (!locked && shared.active.has(job.id)) throw new Error("busy");
    const log = await readHistory(job.id), past = pastOf(job, await readActs()), missed: true[] = [];
    const found = await inStore(job, store.dest, [storeSub(job, store), ...past.names], log, past.ends, () => missed.push(true));
    if (missed.length) throw new Error("not read");
    const files = found.flatMap(({ dir, kept }) => kept.map((k) => {
      if (!k.stamp || k.whole === false || (k.whole === undefined && !k.look)) throw new Error("not as it was copied");
      const at = log.findLast((e) => e.ok && [fileOf(e.message), ...Object.values(e.names ?? {})].includes(k.name))!.at;
      return { name: k.name, at, last: false, stamp: k.stamp, bytes: k.bytes, place: `${STORE}${store.id} ${path.basename(dir)}` };
    })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    const result = { ...card, files: files.map((f, i) => ({ ...f, last: !i && !apart })) }; // the newest one there stays
    plan(result, 1); // reject ambiguous creation times
    return result;
  } catch {
    return { ...card, files: [], reason: "저장소나 백업 파일 확인 불가. 정리 제외" };
  }
}

// The browser supplies file names, never the path or the account to delete from.
async function checkDisk(spot: string, job: Job, id: string) {
  const store = id.startsWith(STORE) ? storesOf(job.stores).find((s) => id.startsWith(`${STORE}${s.id} `)) : undefined;
  const place = store ? undefined : placesOf(job).find((p) => p.id === id);
  const dest = store?.dest ?? place?.dest;
  if (dest === undefined || await diskId(dest, place?.drive) !== spot) throw new Error("디스크 확인 불가");
  return store;
}

async function diskCards(jobs: Job[], spot: string, listed: Listed[]) {
  if (!listed?.length) throw new Error("디스크 확인 불가");
  const main = new Set<Job>(), copies = new Map<string, { store: StoreView; job: Job }>();
  for (const { job: id, place } of listed) {
    const job = jobs.find((one) => one.id === id);
    if (!job) throw new Error("디스크 확인 불가");
    const store = await checkDisk(spot, job, place);
    if (store) copies.set(`${id} ${store.id}`, { store, job });
    else main.add(job);
  }
  const cards = await Promise.all([...main].map((job) => inventory(job, false, true)));
  const stores = await Promise.all([...copies.values()].map(({ store, job }) => copied(job, store, false, true)));
  return [...cards.flat(), ...stores];
}

// `where` is mandatory, even for a preview. `free`: by a rule of the page for the disks, which spares nothing.
export async function retention(body: Record<string, unknown>, apply: boolean) {
  const where = whereOf(body?.where);
  if (body.free !== true) daysOf(body);
  const jobs = (await read()).jobs.filter((j) => !j.draft);
  const ids = jobs.map((j) => j.id), free = body.free === true, listed = listedIn(body.listed), n = free ? ruleOf(body, ids, apply) : scope(body.n, body.ids, ids);
  const spot = typeof body.spot === "string" ? body.spot : undefined;
  if (where === "spot" ? !spot || !free : body.spot !== undefined) throw new Error("디스크 확인 불가");
  const cards = onlyListed(where === "spot" ? await diskCards(jobs, spot!, body.listed as Listed[]) : where === "copies"
    ? (await Promise.all(jobs.flatMap((job) => storesOf(job.stores).map((store) => copied(job, store, false, free))))).filter((c) => c.files.length || c.reason)
    : (await Promise.all(jobs.map((job) => inventory(job, false, free)))).flat(), listed);
  if (!apply) return { ...preview(actor(), cards, n, where, spot), where, ...(spot && { spot }), ...(free && { free }), ...(listed && { listed: true }) };
  const targets = confirmPlan(actor(), cards, n, body.token, body.confirmed, where, spot);
  if (!spot && targets.some(({ place }) => !!place?.startsWith(STORE) !== (where === "copies"))) throw new Error("저장소 선택 필요");
  if (free) targets.reverse(); // the oldest first
  if (!targets.length) throw new Error("삭제할 백업 파일 선택 필요");
  const stopped = new Set<Card>();
  return begin(targets.map((t): Row => ({ ...t, bytes: 0, state: "waits" })), async (row) => {
    const { place } = row, card = cards.find((c) => c.id === row.job && c.files.some((f) => f.name === row.name && f.place === place))!;
    if (stopped.has(card)) throw new Error("앞선 삭제 실패로 정리 중단");
    try {
      if (place?.startsWith(STORE)) {
        row.bytes = await dropCopy(row.job, place, row.name, async (job, store) => {
          if (spot) await checkDisk(spot, job, place);
          verifyRemaining(card, narrow(await copied(job, store, true, free), listed), n, row.name);
        });
        card.files = card.files.filter((f) => f.name !== row.name);
        row.state = "gone";
        return;
      }
      const before = async (job: Job) => {
        if (spot) await checkDisk(spot, job, place ?? FIRST_PLACE);
        const now = (await inventory(job, true, free)).find((one) => one.config === card.config);
        verifyRemaining(card, now ? narrow(now, listed) : { ...card, files: [] }, n, row.name);
      };
      let bytes: number;
      if (place || spot) bytes = await dropAt(row.job, place ?? FIRST_PLACE, row.name, false, false, before);
      else {
        const it = await look(row.job, row.name, !free);
        await removeFile(row.job, it.entry, row.name, before);
        bytes = it.bytes;
      }
      card.files = card.files.filter((f) => f.name !== row.name);
      row.bytes = bytes;
      row.state = "gone";
    } catch (error) {
      stopped.add(card);
      throw error;
    }
  });
}

// Deletes one backup at one place, or with `every` at all of its places. Also the newest one: what stays is for the user to say.
export async function drop(id: string, place: string, name: string, every: boolean, single = false) {
  if (place.startsWith(GUEST)) return begin([{ job: id, name, bytes: 0, state: "waits" }], async (row) => { row.bytes = await dropGuest(place, single ? { id, name } : undefined); row.state = "gone"; });
  if (!(await read()).jobs.some((j) => j.id === id)) throw new Error("없는 백업");
  return begin([{ job: id, name, bytes: 0, state: "waits" }], async (row) => {
    row.bytes = await (place.startsWith(STORE) ? dropCopy(id, place, name, undefined, false, single) : dropAt(id, place, name, single ? false : every, false, undefined, single));
    row.state = "gone";
  });
}

// `held`: by a move, which has the backup for itself already.
async function dropAt(id: string, at: string, name: string, every: boolean, held = false, before?: (job: Job) => Promise<void>, protectLast = false): Promise<number> {
  const job = (await read()).jobs.find((j) => j.id === id), place = job && placesOf(job).find((p) => p.id === at);
  if (!place || job.method === "sync") throw new Error("없는 백업 파일");
  if (!held) notCopying(id);
  if (!held && shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  const log = await readHistory(id), found = await afresh(job, log);
  // As it is called in the log, where it goes by its name at the first place that got it.
  const entry = log.find((e) => e.ok && !e.gone && nameAt(e, at) === name && fileOf(e.message)), main = entry && fileOf(entry.message)!;
  if (!main || !found[placesOf(job).findIndex((p) => p.id === at)].kept.some((k) => !k.sync && k.name === name)) throw new Error("없는 백업 파일");
  if (protectLast && isLast(job, log, found, at, name)) throw new Error("마지막 성공 백업은 삭제 불가");
  const others = besides(job, log, found, at, name);
  if (every) { const { entry: its, bytes } = await look(id, main, false); await removeFile(id, its, main); return bytes; }
  const bytes = await verify(job, place, name, log);
  // Only at this place: the entry in the log stays as long as the backup is somewhere.
  if (others.length) await removeFile(id, { ...entry, message: "", names: { [at]: name } }, `${name} (${placeName(job, at)})`, before, held);
  else await removeFile(id, { ...entry, names: { [at]: name } }, name, before, held);
  return bytes;
}

// A file in a copy store, when it is one of ours and as it was copied.
async function copyThere(job: Job, store: StoreView, at: string, name: string, single = false) {
  const past = pastOf(job, await readActs());
  const its = (await inStore(job, store.dest, [storeSub(job, store), ...past.names], await readHistory(job.id), past.ends, undefined, single)).find(({ dir }) => at === `${STORE}${store.id} ${path.basename(dir)}`), one = its?.kept.find((k) => k.name === name);
  if (!one) throw new Error("없는 백업 파일");
  if (one.whole === undefined && !one.look) throw new Error("백업 기록으로 확인할 수 없어 삭제 불가");
  if (one.whole === false) throw new Other();
  return { file: path.join(its!.dir, name), bytes: one.look ? Number(await one.look()) : one.bytes ?? 0 };
}

export async function downloadCopy(id: string, from: string, name: string) {
  return recordedCopy(id, from, name).catch((error: Error) => {
    if (error instanceof Other) throw new Error("백업할 때와 내용이 다름");
    if (error.message === "백업 기록으로 확인할 수 없어 삭제 불가") throw new Error("백업 기록으로 확인할 수 없음");
    throw error;
  });
}

async function recordedCopy(id: string, from: string, name: string) {
  if (!name || /[\\/:\0]/.test(name) || name === "." || name === "..") throw new Error("없는 백업 파일");
  if (from.startsWith(GUEST)) {
    const { one, depot } = await guest(from);
    if (one.job.id !== id || one.name !== name) throw new Error("없는 백업 파일");
    if (depot.drive) {
      const at = cloudJob(depot, one);
      if (!one.set || !(await (depot.drive.s3 ? intactBucket : intact)(at, one.set))) throw new Other();
      const found = await locate(at, name, one.set);
      if (!found) throw new Error("없는 백업 파일");
      return { job: one.job, found };
    }
    const file = pathOf(depot, one);
    await untouched(file, Date.parse(one.came), one.bytes);
    return { job: one.job, found: await copyOnDisk(depot.dest, file, name) };
  }
  const job = (await read()).jobs.find((j) => j.id === id);
  const store = storesOf(job?.stores).find((s) => from.startsWith(STORE + s.id + " "));
  if (!job || !store) throw new Error("없는 백업 파일");
  const { file } = await copyThere(job, store, from, name);
  return { job, found: await copyOnDisk(store.dest, file, name) };
}

// What was copied to a copy store. remove-file.ts knows only the places of a backup.
async function dropCopy(id: string, at: string, name: string, before?: (job: Job, store: StoreView) => Promise<void>, held = false, single = false): Promise<number> {
  const { jobs } = await read(), job = jobs.find((j) => j.id === id), store = storesOf(job?.stores).find((s) => at.startsWith(`${STORE}${s.id} `));
  if (!job || !store) throw new Error("없는 백업 파일");
  if (!held) notCopying(id);
  if (!held && shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  shared.active.add(id); // nothing is copied there meanwhile
  try {
    await before?.(job, store);
    const { file, bytes } = await copyThere(job, store, at, name, single);
    if (single) await checkCopyPath(store.dest, file);
    await fs.rm(file, { recursive: true, force: true, maxRetries: 3 });
    await update((d) => addAct(d, job, `백업 파일 삭제 ${name} (${store.title})`));
    return bytes;
  } finally {
    if (!held) shared.active.delete(id);
    shared.changed?.();
  }
}

// Where one lies at a place of the backup or in a copy store.
async function lies(job: Job, from: string, name: string): Promise<{ found: Located | undefined; at: Job }> {
  const place = placesOf(job).find((p) => p.id === from);
  if (place) { const at = only(job, place); return { found: await locate(at, name), at }; }
  const store = storesOf(job.stores).find((s) => from.startsWith(`${STORE}${s.id} `));
  if (!store) throw new Error("없는 백업 파일");
  const { file } = await copyThere(job, store, from, name);
  return { found: await located(file, name), at: { ...job, dest: path.dirname(file), drive: undefined } };
}
// The same for ship.ts, which brings it to another PC or into a cloud. gone: the original is to go afterwards.
export async function pickUp(id: string, from: string, name: string, gone: boolean) {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (job.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
  const log = await readHistory(id), place = placesOf(job).find((p) => p.id === from);
  const entry = place ? log.find((e) => e.ok && !e.gone && nameAt(e, from) === name && fileOf(e.message)) : log.findLast((e) => e.ok && [fileOf(e.message), ...Object.values(e.names ?? {})].includes(name));
  if (place && !entry) throw new Error("없는 백업 파일");
  if (place && (gone || !place.drive)) await verify(job, place, name, log);
  return { job, made: entry?.at, found: (await lies(job, from, name)).found };
}
// Deletes it there, once it has arrived.
export const leave = (id: string, from: string, name: string) => (from.startsWith(STORE) ? dropCopy(id, from, name) : dropAt(id, from, name, false)).finally(() => seen.clear());

async function deliver(job: Job, from: string, name: string, to: StoreView, one: Under, log: LogEntry[], move: boolean, place?: Place, overwrite = false) {
  if (place && move) await verify(job, place, name, log);
  const { found, at } = await lies(job, from, name);
  if (!found) throw new Error("백업 파일이 저장 위치에 없음");
  const target = path.join(storeDir(job, to), name);
  const replace = await alreadyThere(found, target, one);
  // An alias of the original is not an independent copy.
  const alias = replace && move && await itself(found) === await itself(await located(target, name));
  if (replace && !overwrite) {
    if (!move || alias) return true;
    one.files++;
    return false; // it was compared byte for byte: the original can go
  }
  if (alias) throw new Error("이미 그 저장소에 있음");
  const made = log.find((e) => e.ok && !e.gone && nameAt(e, from) === name)?.at;
  if (replace && !made) throw new Error("없는 백업 파일");
  await bring(at, found, target, one, made ? { made, replace } : undefined);
  if (replace) return "replaced";
  // An alias of the original is not an independent copy.
  if (move && !at.drive && await fs.realpath(target) === await fs.realpath(path.join(at.dest, name))) throw new Error("이미 그 저장소에 있음");
  if (move && !(await sameAs(found, target, one))) {
    await fs.rm(target, { recursive: true, force: true, maxRetries: 3 });
    throw new Error("복사한 파일이 원본과 달라 이동 안 함. 원본 유지");
  }
  return false;
}

async function finishMove(id: string, from: string, name: string, place: boolean) {
  commit();
  await (place ? dropAt(id, from, name, false, true) : dropCopy(id, from, name, undefined, true)).catch((e: Error) => { throw new Error(`복사 완료. 원본은 삭제 안 함: ${e.message}`); }).finally(() => seen.clear());
}

// A checked name represents one backup, even if it is kept in several places.
// Move one available original per choice, never the other replicas.
export async function moveFiles(id: string, names: string[], store: string, overwrite = false) {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (job.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
  const to = storesOf(job.stores).find((s) => s.id === store);
  if (!to) throw new Error("없는 영구 저장소");
  if (!names.length) throw new Error("이동할 백업 파일 선택 필요");
  const log = await readHistory(id);
  const selected = [...new Set(names)];
  start(id, "move", to.title, [["옮긴 곳", `${to.title} ${storeDir(job, to)}`]], async (one) => {
    if (!(await isFolder(diskOf(to.dest)))) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    const places = placesOf(job), found = await afresh(job, log);
    const kept = found.map((p) => new Set(p.kept.filter((f) => !f.sync).map((f) => f.name)));
    return batch(one, selected, async (main) => {
      const entry = log.find((e) => e.ok && !e.gone && fileOf(e.message) === main);
      if (!entry) throw new Error("없는 백업 파일");
      const place = places.find((p, j) => kept[j].has(nameAt(entry, p.id) ?? ""));
      if (!place) throw new Error("백업 파일이 저장 위치에 없음");
      const name = nameAt(entry, place.id)!;
      const outcome = await deliver(job, place.id, name, to, one, log, true, place, overwrite);
      if (outcome === true) return "present";
      await finishMove(id, place.id, name, true);
      return outcome || "done";
    });
  }, "백업 파일 이동");
}

// Copies one backup file from where it is, a place of the backup or a copy store, to a copy store, or moves it there. It takes its turn with the backups, and the page follows it as any copying.
// Moved means: copied, then compared with the original byte for byte, and only then the original is deleted, in the same way and under the same rules as by hand. Whatever goes wrong before, the original stays.
// `depot`: a store for all that this backup did not use yet. It gets a folder of its own there, once something has arrived.
export async function carry(id: string, { from = "", name = "", store: wanted = "", depot: shelf = "" }: Record<string, string>, move: boolean) {
  const { jobs, depots = [], trash = [] } = await read(), job = jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (job.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
  const depot = depots.find((d) => d.id === shelf);
  if (shelf && !depot) throw new Error("없는 공용 저장소");
  if (depot && !depot.copy) throw new Error("영구 저장소로만 복사와 이동 가능");
  let stores = job.stores ?? [];
  const known = stores.find((s) => (shelf ? s.depot?.id === shelf : s.id === wanted));
  if (!known) {
    if (!depot) throw new Error("없는 영구 저장소");
    stores = storeFields([...stores.map((s) => ({ id: s.id, ...(s.depot ? { share: "yes", depot: s.depot.id } : { dest: s.dest }) })), { share: "yes", depot: shelf }], job, jobs.filter((j) => j.id !== id), { depots, gone: trash.map((t) => t.job), job }, stores);
  }
  const to = storesOf(stores).find((s) => (known ? s.id === known.id : s.depot?.id === shelf))!, title = depot ? titled(depots, depot) : to.title;
  const source = storesOf(job.stores).find((s) => from.startsWith(`${STORE}${s.id} `)), place = placesOf(job).find((p) => p.id === from);
  if (!source && !place) throw new Error("없는 백업 파일");
  if (source?.id === to.id) throw new Error("이미 그 저장소에 있음");
  const log = await readHistory(id);
  if (place && !log.some((e) => e.ok && !e.gone && nameAt(e, from) === name && fileOf(e.message))) throw new Error("없는 백업 파일");
  const facts: [string, string][] = [["파일", name], ["원래 위치", place ? place.drive ? `${cloudName(place.drive)} ${place.drive.folder}` : place.dest : source!.title], [move ? "옮긴 곳" : "복사한 곳", `${title} ${storeDir(job, to)}`]];
  start(id, move ? "move" : "copy", title, facts, async (one) => {
    if (!(await isFolder(diskOf(to.dest)))) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
    const there = await deliver(job, from, name, to, one, log, move, place);
    if (!known) await update((d) => {
      const mine = d.jobs.find((j) => j.id === id);
      if (!mine || !d.depots?.some((one) => one.id === shelf)) throw new Error("그 사이에 공용 저장소가 바뀜");
      if (!mine.stores?.some((s) => s.depot?.id === shelf)) mine.stores = [...(mine.stores ?? []), stores.find((s) => s.depot?.id === shelf)!];
    });
    if (there) return "이미 있음";
    if (!move) return "백업 파일 복사 완료";
    await finishMove(id, from, name, !!place);
    return "백업 파일 이동 완료";
  }, move ? "백업 파일 이동" : "백업 파일 복사", name);
}
