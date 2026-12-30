import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { actor } from "./actor";
import { type Backup, backups as inBucket, list as filesInBucket, place as placeIn, unlike } from "./bucket";
import { notCopying, storesOf } from "./copies";
import { drillHome } from "./drill";
import { readDrills } from "./drill-log";
import { ask, backups as inDrive, FILES, json, patiently, tree } from "./drive";
import { list } from "./engine";
import { FIXED } from "./fixed";
import { connection } from "./google";
import { machine } from "./machine";
import { readDest } from "./marker";
import { only, type Place, placesOf, STORE_PLACE, storeSub } from "./places";
import { diskOf, windows } from "./platform";
import { removeFile } from "./remove-file";
import { type Card, confirmPlan, digest, plan, preview, scope, verifyRemaining } from "./retention";
import { folderSize, MARKER } from "./status";
import { cloudName, fileOf, placeName, needsTemp, signsIn } from "./steps";
import { addAct, dataDir, read, readActs, readHistory, shared, tempOf, update } from "./store";
import { GONE, MIRROR } from "./sync";
import type { More } from "./records";
import type { Act, Job, JobType, LogEntry, RoomView, S3, StoreView } from "./types";
import { driveFolderId } from "./validate";

// How much room the backups take, and the deleting of old ones. Only what this program made is looked at one by one: of everything else only the sum is told, never a name.
// Nothing is deleted here itself. That is done by remove-file.ts, and only after another look at whether everything in it is as the backup left it.
const LATER = 60 * 1000; // what was changed longer than this after the end of a backup was changed by somebody else
const DAY = 24 * 60 * 60 * 1000;
export const TREND = { days: 30, least: 3 }; // how far back the change of the free room is looked at, and how much of it there has to be

export type SpotView = { id: string; name: string; cloud?: { s3?: Pick<S3, "kind"> }; about?: string; total: number | null; free: number | null; days: number | null }; // a disk, or an account in a cloud. days: until it is full
export type PlaceView = { id: string; spot: string; at: string; bytes: number | null; count: number; short: 0 | 1 | 2; more: number; problem?: string; store?: string }; // store: the name of the copy store, for what was copied there; bytes: null until all of it was looked at
export type CardView = { id: string; name: string; type: JobType; keep: number; sync: boolean; trashed: boolean; places: PlaceView[] };
export type FileView = { job: string; name: string; at: string; places: { id: string; bytes: number | null }[]; last: boolean }; // last: the newest one at some place, which stays
export type OtherView = { what: "temp" | "drill"; job: string; spot: string; at: string; bytes: number | null; short: 0 | 1 | 2; more: number };
// One backup file or folder at one place. state: ok when it is as the log says; other: something in it is not as the backup left it; unknown: that cannot be told; looks: it is being looked at. None for a folder that is kept equal.
// others: at how many other places the same backup is. no: why it cannot be deleted here.
export type KeptView = { depot?: string; spot: string; job: string; place: string; name: string; at?: string; bytes: number | null; state?: State; last: boolean; others: number; drill?: "ok" | "failed" | "skipped"; no?: string };
type State = "ok" | "other" | "unknown" | "looks";
export type DisksView = { checkedDepots?: string[]; kept?: KeptView[]; spots: SpotView[]; cards: CardView[]; files: FileView[]; others: OtherView[] };
export type Row = { job: string; name: string; place?: string; bytes: number; state: "waits" | "ok" | "not" | "gone" | "failed"; why?: string };
export type TaskView = { id: string; kind: "check" | "clean"; over: boolean; rows: Row[] };

// ---- What is there ----

type Kept = { stamp?: string; name: string; bytes: number | null; sync?: boolean; whole?: boolean; look?: () => Promise<unknown>; key?: string }; // whole: known at once; look: how to find out, once for each key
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
  if (drive!.s3) return (await inBucket(job)).filter((b) => complete(b.done)).map((b) => ({ ...(strict && { stamp: digest([b.set, b.files]) }), name: b.name, bytes: sent(b), ...(b.sync ? { sync: true } : { key: `${job.id} ${b.set}`, look: () => sentOnly(job, b) }) }));
  const kept: Kept[] = [];
  for (const b of await inDrive(job, driveFolderId(drive!.folder))) {
    if (!complete(b.done)) continue;
    const [{ id, name: first }] = b.files, name = b.files.length > 1 ? first.replace(/\.\d{3}$/, "") : first;
    const told = one ? (b.sync ? size : madeBy(log, place, name)?.size) : undefined;
    const bytes = b.folder ? told ?? [...(await tree(job, b.set, id)).found.values()].reduce((n, i) => n + Number(i.size ?? 0), 0) : b.files.reduce((n, f) => n + Number(f.size ?? 0), 0);
    kept.push({ name, bytes, ...(strict && { stamp: digest([b.set, b.files]) }), ...(b.sync ? { sync: true } : b.folder && b.whole ? { key: `${job.id} ${b.set}`, look: () => onlyOurs(job, b.set, id) } : { whole: b.whole }) });
  }
  return kept;
}

const sent = (b: Backup) => Object.values(b.files).reduce((n, [bytes]) => n + bytes, 0);

// Copies that were made by hand, in a folder that is called after the backup. There is no list of them there: only what has the name of a backup from the log is looked at, and only what was there when the copying ended is ours.
export const STORE = STORE_PLACE;
async function inStore(job: Job, dest: string, names: string[], log: LogEntry[], ends: number[], unavailable?: () => void): Promise<{ dir: string; kept: Kept[] }[]> {
  if (!(await isFolder(diskOf(dest)))) throw new Error("저장할 위치를 열 수 없음");
  const one = placesOf(job).length === 1, known = new Map(log.toReversed().flatMap((e) => (e.ok ? [fileOf(e.message), ...Object.values(e.names ?? {})].flatMap((name) => (name ? [[name, e] as const] : [])) : [])));
  return Promise.all([...new Set(names.map((name) => name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/[. ]+$/, "") || job.id))].map(async (folder) => {
    const dir = path.join(dest, folder), kept: Kept[] = [];
    for (const name of await fs.readdir(dir).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") unavailable?.(); return []; })) {
      const entry = known.get(name);
      if (!entry) continue;
      const at = path.join(dir, name), stat = await fs.lstat(at), stamp = [stat.dev, stat.ino, stat.ctimeMs, stat.size].join(" "), told = one ? entry.size : undefined, key = `${at}|${stat.birthtimeMs}`;
      const end = ends.findLast((t) => t >= stat.birthtimeMs - LATER); // the newest comes first
      if (stat.isDirectory()) kept.push({ name, stamp, bytes: told ?? measure(key, () => folderSize(at)), ...(end && { key, look: () => untouched(at, end, told) }) });
      else if (stat.isFile()) kept.push({ name, stamp, bytes: stat.size, ...(end && { whole: stat.ctimeMs <= end + LATER && (told === undefined || stat.size === told) }) });
    }
    return { dir, kept };
  }));
}
// What the activity tells of a backup: what it was called, and when copying ended.
const pastOf = (job: Job, acts: Act[]) => { const its = acts.filter((a) => a.job === job.id); return { names: [job.name, ...its.map((a) => a.name)], ends: its.filter((a) => a.text.startsWith("백업 파일 복사 ") || (a as Act & More).facts?.[0]?.[0] === "복사 저장소").map((a) => Date.parse(a.at)) }; };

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

let looked: { at: number; value: ReturnType<typeof disksHere> } | undefined;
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

export async function view(open = false): Promise<DisksView> {
  const { jobs, state, trash = [], depots = [] } = await read();
  // A failed or still pending scan cannot establish that a registered store is empty.
  const checked = new Set<string>();
  await Promise.all(depots.map(async (depot) => {
    if (depot.drive ? ready(depot) : depot.dest && await fs.opendir(depot.dest).then(async (dir) => { await dir.close(); return true; }).catch(() => false)) checked.add(depot.id);
  }));
  let actsKnown = true;
  const [drills, acts] = await Promise.all([readDrills().catch(() => []), [...jobs, ...trash.map((t) => t.job)].some((j) => j.stores?.length) ? readActs().catch(() => { actsKnown = false; return []; }) : []]);
  if (!looked || Date.now() - looked.at > FIXED.disk) looked = { at: Date.now(), value: disksHere() };
  const here = await looked.value;
  const spots = new Map<string, SpotView>(here.map(({ name, total, free }) => [name, { id: name, name, total, free, days: null }]));
  const spotOf = async (at: string, room?: RoomView) => {
    const name = windows ? letter(at).toUpperCase() : undefined;
    const known = name && spots.has(name) ? name : windows ? undefined : await devOf(at).then((dev) => here.find((d) => d.dev === dev)?.name);
    const id = known ?? letter(at);
    if (!spots.has(id)) spots.set(id, { id, name: id, total: null, free: null, days: null });
    const spot = spots.get(id)!;
    if (spot.total === null && room?.known) Object.assign(spot, { total: room.total, free: room.free });
    return id;
  };
  const views = new Map((await list()).map((j) => [j.id, j]));
  const cards: CardView[] = [], files: FileView[] = [], others: OtherView[] = [], kept: KeptView[] = [];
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
        spot = `cloud ${accountOf(drive)}`;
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
        const drill = drills.find((d) => d.job === job.id && d.file === k.name && d.place === place && d.result !== "stopped")?.result;
        const no = k.sync ? "동기화 백업은 삭제 불가" : trashed ? "휴지통에 있는 백업 카드의 파일은 삭제 불가" : state === "unknown" || !entry ? "백업 기록으로 확인할 수 없어 삭제 불가" : state === "other" ? "백업할 때와 내용이 달라 삭제 불가" : last && !elsewhere.length ? "마지막 성공 백업은 삭제 불가" : undefined;
        kept.push({ ...(depot && { depot }), spot, job: job.id, place, name: k.name, ...(entry && { at: entry.at }), bytes: k.bytes, state, last, others: elsewhere.length, ...(drill && drill !== "stopped" && { drill }), ...(no && { no }) });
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
    if (!trashed) files.push(...filesOf(job, log, found));
    if (trashed) return;
    // Only the folders this program makes for itself there. What else is in the folder that was chosen is not looked at.
    const own: [OtherView["what"], string][] = [...(needsTemp(job) ? [["temp", path.join(tempOf(job), `backup-dashboard-${job.id}`)] as [OtherView["what"], string]] : []), ...(job.drill ? [["drill", path.join(job.drill.dir || drillHome, `restore-drill-${job.id}`)] as [OtherView["what"], string]] : [])];
    for (const [what, dir] of own) others.push({ what, job: job.id, spot: await spotOf(path.dirname(dir), what === "temp" ? rooms.temp : undefined), at: path.dirname(dir), bytes: (await isFolder(dir)) ? await folderSize(dir).catch(() => null) : 0, short: what === "temp" ? rooms.temp?.short ?? 0 : 0, more: what === "temp" ? rooms.temp?.more ?? 0 : 0 });
  }));
  const order = new Map(all.map(({ job }, i) => [job.id, i]));
  cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const every = [...spots.values()];
  const past = await remember(every);
  for (const spot of every) spot.days = untilFull(past[spot.id], spot.free);
  kept.sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1));
  return { checkedDepots: [...checked], kept, spots: every, cards, files, others };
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
async function untouched(at: string, end: number, told?: number) {
  const top = await fs.lstat(at);
  if (!top.isDirectory()) { if (!top.isFile() || !same(top, end, told)) throw new Other(); return top.size; }
  let size = 0;
  const latest = end + LATER, folders = [at];
  while (folders.length) {
    const dir = folders.pop()!, names = await fs.readdir(dir);
    for (let i = 0; i < names.length; i += 32) for (const { p, s } of await Promise.all(names.slice(i, i + 32).map(async (name) => ({ p: path.join(dir, name), s: await fs.lstat(path.join(dir, name)) })))) {
      if (s.ctimeMs > latest) throw new Other();
      if (s.isDirectory()) folders.push(p); else if (s.isFile()) size += s.size;
    }
  }
  if (told !== undefined && size !== told) throw new Other();
  return size;
}

// A folder in Google Drive goes with all that is in it, so there must be nothing but what was sent.
async function onlyOurs(job: Job, set: string, root: string) {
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

async function sentOnly(job: Job, b: Backup) {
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
const KEEP = FIXED.reading / 24; // a check is good for an hour
let checkedAt = 0;
export const taskView = (id: string) => { if (task?.id !== id) throw new Error("없는 작업"); return task; };

function begin(kind: TaskView["kind"], rows: Row[], work: (row: Row) => Promise<void>) {
  if (task && !task.over) throw new Error("다른 청소 진행 중. 끝난 뒤 가능");
  const now: TaskView = { id: short(`${Date.now()} ${Math.random()}`), kind, over: false, rows };
  task = now;
  void (async () => {
    for (const row of rows) await work(row).catch((e) => { row.state = kind === "check" ? "not" : "failed"; row.why = (e as Error).message; });
    now.over = true;
    checkedAt = Date.now();
    seen.clear();
  })();
  return now;
}

export function check(files: { job: string; name: string }[]) {
  const wanted = files.filter((f, i) => files.findIndex((o) => o.job === f.job && o.name === f.name) === i);
  if (!wanted.length) throw new Error("삭제할 백업 파일 선택 필요");
  return begin("check", wanted.map(({ job, name }) => ({ job, name, bytes: 0, state: "waits" })), async (row) => {
    row.bytes = (await look(row.job, row.name)).bytes;
    row.state = "ok";
  });
}

// Only what that check found to be all right, and only when it still is.
export function clean(id: string) {
  const before = taskView(id);
  if (before.kind !== "check" || !before.over || Date.now() - checkedAt > KEEP) throw new Error("다시 확인 필요");
  const rows = before.rows.filter((r) => r.state === "ok").map((r): Row => ({ ...r, state: "waits" }));
  if (!rows.length) throw new Error("삭제할 백업 파일 선택 필요");
  return begin("clean", rows, async (row) => {
    const { entry, bytes } = await look(row.job, row.name);
    await removeFile(row.job, entry, row.name);
    row.bytes = bytes;
    row.state = "gone";
  });
}

// A retention preview never uses the display cache. The copy stores have one of their own, see below. Account for every stored
// snapshot exactly once before trusting the order, including names specific to a destination.
async function inventory(job: Job, locked = false): Promise<Card> {
  const card = { id: job.id, name: job.name, config: digest([job.type, job.source, job.method, placesOf(job)]) };
  if (job.method === "sync") return { ...card, files: [], reason: "동기화는 정리 대상에서 제외" };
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
    const remaining = found.map(({ kept }) => new Map(kept.map((k) => [k.name, k.stamp])));
    const files = filesOf(job, log, found).map(({ name, last, places: saved }) => {
      const entries = log.filter((e) => e.ok && !e.gone && fileOf(e.message) === name);
      const at = entries.at(-1)!.at;
      const stamps = places.map(({ id }, i) => {
        const called = nameAt(entries[0], id);
        if (entries.some((e) => nameAt(e, id) !== called)) throw new Error(incomplete);
        if (!called && !saved.some((s) => s.id === id)) return null;
        const stamp = called && remaining[i].get(called);
        if (!stamp || !called || !remaining[i].delete(called)) throw new Error(incomplete);
        return [id, called, stamp];
      });
      return { name, last, at, stamp: digest(stamps) };
    });
    if (remaining.some((m) => m.size)) throw new Error(incomplete);
    const result = { ...card, files };
    plan(result, 1); // reject ambiguous creation times
    return result;
  } catch {
    return { ...card, files: [], reason: incomplete };
  }
}

// The same of one copy store of a card: only what lies there, and nothing of it is counted for the places of the backup.
async function copied(job: Job, store: StoreView, locked = false): Promise<Card> {
  const depot = (await read()).depots?.find((d) => d.id === store.depot?.id); // called as it is called everywhere, when it has a name
  const card = { id: job.id, name: job.name, store: depot?.name || store.title, config: digest([store.id, store.dest, storeSub(job, store)]) };
  try {
    notCopying(job.id);
    if (!locked && shared.active.has(job.id)) throw new Error("busy");
    const log = await readHistory(job.id), past = pastOf(job, await readActs()), missed: true[] = [];
    const found = await inStore(job, store.dest, [storeSub(job, store), ...past.names], log, past.ends, () => missed.push(true));
    if (missed.length) throw new Error("not read");
    const files = found.flatMap(({ dir, kept }) => kept.map((k) => {
      if (!k.stamp || k.whole === false || (k.whole === undefined && !k.look)) throw new Error("not as it was copied");
      const at = log.findLast((e) => e.ok && [fileOf(e.message), ...Object.values(e.names ?? {})].includes(k.name))!.at;
      return { name: k.name, at, last: false, stamp: k.stamp, place: `${STORE}${store.id} ${path.basename(dir)}` };
    })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    const result = { ...card, files: files.map((f, i) => ({ ...f, last: !i })) }; // the newest one there always stays
    plan(result, 1); // reject ambiguous creation times
    return result;
  } catch {
    return { ...card, files: [], reason: "저장소나 백업 파일 확인 불가. 정리 제외" };
  }
}

// `where`: "copies" for the copy stores alone, else the places of the backups alone.
export async function retention(body: Record<string, unknown>, apply: boolean) {
  const jobs = (await read()).jobs.filter((j) => !j.draft);
  const n = scope(body.n, body.ids, jobs.map((j) => j.id));
  const cards = body.where === "copies"
    ? (await Promise.all(jobs.flatMap((job) => storesOf(job.stores).map((store) => copied(job, store))))).filter((c) => c.files.length || c.reason)
    : await Promise.all(jobs.map((job) => inventory(job)));
  if (!apply) return { ...preview(actor(), cards, n), where: body.where === "copies" ? "copies" : "main" };
  const targets = confirmPlan(actor(), cards, n, body.token, body.confirmed);
  if (!targets.length) throw new Error("삭제할 백업 파일 선택 필요");
  const stopped = new Set<Card>();
  return begin("clean", targets.map((t): Row => ({ ...t, bytes: 0, state: "waits" })), async (row) => {
    const { place } = row, card = cards.find((c) => c.id === row.job && c.files.some((f) => f.name === row.name && f.place === place))!;
    if (stopped.has(card)) throw new Error("앞선 삭제 실패로 정리 중단");
    try {
      if (place) {
        row.bytes = await dropCopy(row.job, place, row.name, async (job, store) => verifyRemaining(card, await copied(job, store, true), n, row.name));
        card.files = card.files.filter((f) => f.name !== row.name);
        row.state = "gone";
        return;
      }
      const { entry, bytes } = await look(row.job, row.name);
      await removeFile(row.job, entry, row.name, async (job) => {
        verifyRemaining(card, await inventory(job, true), n, row.name);
      });
      card.files = card.files.filter((f) => f.name !== row.name);
      row.bytes = bytes;
      row.state = "gone";
    } catch (error) {
      stopped.add(card);
      throw error;
    }
  });
}

// Deletes one backup at one place, or with `every` at all of its places. The newest one only goes where the same is somewhere else, and is all right there.
export async function drop(id: string, place: string, name: string, every: boolean) {
  if (!(await read()).jobs.some((j) => j.id === id)) throw new Error("없는 백업");
  return begin("clean", [{ job: id, name, bytes: 0, state: "waits" }], async (row) => {
    row.bytes = await (place.startsWith(STORE) ? dropCopy(id, place, name) : dropAt(id, place, name, every));
    row.state = "gone";
  });
}

async function dropAt(id: string, at: string, name: string, every: boolean): Promise<number> {
  const job = (await read()).jobs.find((j) => j.id === id), place = job && placesOf(job).find((p) => p.id === at);
  if (!place || job.method === "sync") throw new Error("없는 백업 파일");
  notCopying(id);
  if (shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  const log = await readHistory(id), found = await afresh(job, log);
  // As it is called in the log, where it goes by its name at the first place that got it.
  const entry = log.find((e) => e.ok && !e.gone && nameAt(e, at) === name && fileOf(e.message)), main = entry && fileOf(entry.message)!;
  if (!main || !found[placesOf(job).findIndex((p) => p.id === at)].kept.some((k) => !k.sync && k.name === name)) throw new Error("없는 백업 파일");
  const others = besides(job, log, found, at, name);
  if (every || !others.length) {
    if (isLast(job, log, found, at, name)) throw new Error("마지막 성공 백업은 삭제 불가");
    if (every) { const { entry: its, bytes } = await look(id, main, false); await removeFile(id, its, main); return bytes; }
  }
  const bytes = await verify(job, place, name, log);
  if (isLast(job, log, found, at, name)) {
    let good = false;
    for (const other of others) good ||= await verify(job, placesOf(job).find((p) => p.id === other.id)!, other.name, log).then((n) => n > 0, () => false);
    if (!good) throw new Error("다른 곳의 같은 백업을 확인하지 못함. 마지막 성공 백업은 삭제 불가");
  }
  // Only at this place: the entry in the log stays as long as the backup is somewhere.
  if (others.length) await removeFile(id, { ...entry, message: "", names: { [at]: name } }, `${name} · ${placeName(job, at)}`);
  else await removeFile(id, { ...entry, names: { [at]: name } }, name);
  return bytes;
}

// What was copied to a copy store. remove-file.ts knows only the places of a backup.
async function dropCopy(id: string, at: string, name: string, before?: (job: Job, store: StoreView) => Promise<void>): Promise<number> {
  const { jobs } = await read(), job = jobs.find((j) => j.id === id), store = storesOf(job?.stores).find((s) => at.startsWith(`${STORE}${s.id} `));
  if (!job || !store) throw new Error("없는 백업 파일");
  notCopying(id);
  if (shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  shared.active.add(id); // nothing is copied there meanwhile
  try {
    await before?.(job, store);
    const log = await readHistory(id), past = pastOf(job, await readActs());
    const its = (await inStore(job, store.dest, [storeSub(job, store), ...past.names], log, past.ends)).find(({ dir }) => at === `${STORE}${store.id} ${path.basename(dir)}`), one = its?.kept.find((k) => k.name === name);
    if (!one) throw new Error("없는 백업 파일");
    if (one.whole === undefined && !one.look) throw new Error("백업 기록으로 확인할 수 없어 삭제 불가");
    if (one.whole === false) throw new Other();
    const bytes = one.look ? Number(await one.look()) : one.bytes ?? 0;
    await fs.rm(path.join(its!.dir, name), { recursive: true, force: true, maxRetries: 3 });
    await update((d) => addAct(d, job, `백업 파일 삭제 · ${name} · ${store.title}`));
    return bytes;
  } finally {
    shared.active.delete(id);
    shared.changed?.();
  }
}
