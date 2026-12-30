import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { type Backup, backups as inBucket, list as filesInBucket, place as placeIn, unlike } from "./bucket";
import { drillHome } from "./drill";
import { ask, backups as inDrive, FILES, json, patiently, tree } from "./drive";
import { list } from "./engine";
import { FIXED } from "./fixed";
import { connection } from "./google";
import { machine } from "./machine";
import { readDest } from "./marker";
import { only, placesOf } from "./places";
import { diskOf, windows } from "./platform";
import { removeFile } from "./remove-file";
import { folderSize, MARKER } from "./status";
import { cloudName, fileOf, needsTemp, signsIn } from "./steps";
import { dataDir, read, readHistory, shared, tempHome } from "./store";
import { MIRROR } from "./sync";
import type { Job, JobType, LogEntry, RoomView, S3 } from "./types";
import { driveFolderId } from "./validate";

// How much room the backups take, and the deleting of old ones. Only what this program made is looked at one by one: of everything else only the sum is told, never a name.
// Nothing is deleted here itself. That is done by remove-file.ts, and only after another look at whether everything in it is as the backup left it.
const GONE = "지운 파일"; // beside the folder that is kept equal, see sync.ts
const LATER = 60 * 1000; // what was changed longer than this after the end of a backup was changed by somebody else
const DAY = 24 * 60 * 60 * 1000;
export const TREND = { days: 30, least: 3 }; // how far back the change of the free room is looked at, and how much of it there has to be

export type SpotView = { id: string; name: string; cloud?: { s3?: Pick<S3, "kind"> }; about?: string; total: number | null; free: number | null; days: number | null }; // a disk, or an account in a cloud. days: until it is full
export type PlaceView = { id: string; spot: string; at: string; bytes: number | null; count: number; short: 0 | 1 | 2; more: number; problem?: string }; // bytes: null until all of it was looked at
export type CardView = { id: string; name: string; type: JobType; keep: number; sync: boolean; trashed: boolean; places: PlaceView[] };
export type FileView = { job: string; name: string; at: string; places: { id: string; bytes: number | null }[]; last: boolean }; // last: the newest one at some place, which stays
export type OtherView = { what: "temp" | "drill"; job: string; spot: string; at: string; bytes: number | null; short: 0 | 1 | 2; more: number };
export type DisksView = { spots: SpotView[]; cards: CardView[]; files: FileView[]; others: OtherView[] };
export type Row = { job: string; name: string; bytes: number; state: "waits" | "ok" | "not" | "gone" | "failed"; why?: string };
export type TaskView = { id: string; kind: "check" | "clean"; over: boolean; rows: Row[] };

// ---- What is there ----

type Kept = { name: string; bytes: number | null; sync?: boolean };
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

async function onDisk(job: Job, place: string, one: boolean, log: LogEntry[], size?: number): Promise<Kept[]> {
  if (!(await fs.stat(path.join(job.dest, MARKER)).catch(() => null))) {
    if (!(await isFolder(diskOf(job.dest)))) throw new Error("저장할 위치를 열 수 없음");
    return [];
  }
  const marker = await readDest(job);
  const kept: Kept[] = [];
  for (const name of marker.snapshots) {
    const at = path.join(job.dest, name), stat = await fs.stat(at), entry = madeBy(log, place, name);
    const told = one ? entry?.size : undefined; // with several places the log knows only the size at one of them
    if (stat.isDirectory()) kept.push({ name, bytes: told ?? measure(`${at}|${stat.birthtimeMs}`, () => folderSize(at)) });
    else if (same(stat, entry, told)) kept.push({ name, bytes: stat.size });
  }
  if (!marker.synced) return kept;
  const mirror = path.join(job.dest, MIRROR), gone = path.join(job.dest, GONE), last = log.find((e) => e.ok)?.at;
  if (await isFolder(mirror)) kept.push({ name: MIRROR, sync: true, bytes: (one ? size : undefined) ?? measure(`${mirror}|${last}`, () => folderSize(mirror)) });
  if (await isFolder(gone)) kept.push({ name: GONE, sync: true, bytes: measure(`${gone}|${last}`, () => folderSize(gone)) });
  return kept;
}

async function inCloud(job: Job, place: string, one: boolean, log: LogEntry[], size?: number): Promise<Kept[]> {
  const { drive } = job;
  if (drive!.s3) return (await inBucket(job)).filter((b) => b.done).map((b) => ({ name: b.name, bytes: Object.values(b.files).reduce((n, [bytes]) => n + bytes, 0), ...(b.sync && { sync: true }) }));
  const kept: Kept[] = [];
  for (const b of await inDrive(job, driveFolderId(drive!.folder))) {
    if (!b.done) continue;
    const [{ id, name: first }] = b.files, name = b.files.length > 1 ? first.replace(/\.\d{3}$/, "") : first;
    const told = one ? (b.sync ? size : madeBy(log, place, name)?.size) : undefined;
    const bytes = b.folder ? told ?? [...(await tree(job, b.set, id)).found.values()].reduce((n, i) => n + Number(i.size ?? 0), 0) : b.files.reduce((n, f) => n + Number(f.size ?? 0), 0);
    kept.push({ name, bytes, ...(b.sync && { sync: true }) });
  }
  return kept;
}

const ready = ({ drive }: Job) => !drive || (drive.s3 ? !!drive.s3.secretKey && !drive.s3.expired : connection(drive) === "ok");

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

export async function view(): Promise<DisksView> {
  const { jobs, state, trash = [] } = await read();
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
  const cards: CardView[] = [], files: FileView[] = [], others: OtherView[] = [];
  const all = [...jobs.map((job) => ({ job, trashed: false })), ...trash.map(({ job }) => ({ job, trashed: true }))].filter(({ job }) => !job.draft);
  await Promise.all(all.map(async ({ job, trashed }) => {
    const log = await readHistory(job.id).catch(() => []), places = placesOf(job), one = places.length === 1;
    const rooms = views.get(job.id)?.rooms ?? {}, size = (trashed ? trash.find((t) => t.job === job)?.state : state[job.id])?.size;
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
      const whole = its?.kept.every((k) => k.bytes !== null);
      at.push({ id, spot, at: drive ? drive.folder : dest, bytes: whole ? its!.kept.reduce((n, k) => n + k.bytes!, 0) : null, count: its?.kept.filter((k) => k.name !== GONE).length ?? 0, short: room?.short ?? 0, more: room?.more ?? 0, ...(its?.problem && { problem: its.problem }) });
    }
    cards.push({ id: job.id, name: job.name, type: job.type, keep: job.keep, sync: job.method === "sync", trashed, places: at });
    if (!trashed) files.push(...filesOf(job, log, found));
    if (trashed) return;
    // Only the folders this program makes for itself there. What else is in the folder that was chosen is not looked at.
    const own: [OtherView["what"], string][] = [...(needsTemp(job) ? [["temp", path.join(job.tempDir || tempHome, `backup-dashboard-${job.id}`)] as [OtherView["what"], string]] : []), ...(job.drill ? [["drill", path.join(job.drill.dir || drillHome, `restore-drill-${job.id}`)] as [OtherView["what"], string]] : [])];
    for (const [what, dir] of own) others.push({ what, job: job.id, spot: await spotOf(path.dirname(dir), what === "temp" ? rooms.temp : undefined), at: path.dirname(dir), bytes: (await isFolder(dir)) ? await folderSize(dir).catch(() => null) : 0, short: what === "temp" ? rooms.temp?.short ?? 0 : 0, more: what === "temp" ? rooms.temp?.more ?? 0 : 0 });
  }));
  const order = new Map(all.map(({ job }, i) => [job.id, i]));
  cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const every = [...spots.values()];
  const past = await remember(every);
  for (const spot of every) spot.days = untilFull(past[spot.id], spot.free);
  return { spots: every, cards, files, others };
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

const same = (stat: { size: number; ctimeMs: number }, entry: LogEntry | undefined, told?: number) => (told !== undefined ? stat.size === told : !!entry && stat.ctimeMs <= endOf(entry) + LATER);
class Other extends Error { constructor() { super("백업할 때와 내용이 다름. 삭제 안 함"); } }

// Everything in the folder of a backup is as the backup left it: nothing was put in, changed or moved there since.
async function untouched(at: string, entry: LogEntry, told?: number) {
  const top = await fs.lstat(at);
  if (!top.isDirectory()) { if (!top.isFile() || !same(top, entry, told)) throw new Other(); return top.size; }
  let size = 0;
  const latest = endOf(entry) + LATER, folders = [at];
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
  return size;
}

// Looks at one backup at all of its places, anew each time: what it takes, or why it stays.
async function look(id: string, name: string): Promise<{ entry: LogEntry; bytes: number }> {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  const log = await readHistory(id), entry = log.find((e) => e.ok && !e.gone && fileOf(e.message) === name);
  if (!entry || job.method === "sync") throw new Error("없는 백업 파일");
  const places = placesOf(job), one = places.length === 1;
  // Not from what was seen before: which one is the newest can have changed.
  const found = await Promise.all(places.map(async (place) => ({ kept: await (place.drive ? inCloud : onDisk)(only(job, place), place.id, one, log) })));
  const file = filesOf(job, log, found).find((f) => f.name === name);
  if (!file) throw new Error("없는 백업 파일");
  if (file.last) throw new Error("마지막 성공 백업은 삭제 불가");
  let bytes = 0;
  for (const place of places) {
    const called = nameAt(entry, place.id), at = only(job, place);
    if (!called || !file.places.some((p) => p.id === place.id)) continue;
    const by = madeBy(log, place.id, called)!, told = one ? by.size : undefined;
    if (!place.drive) bytes += await untouched(path.join(place.dest, called), by, told);
    else if (place.drive.s3) for (const b of await inBucket(at)) { if (!b.sync && b.name === called) bytes += await sentOnly(at, b); }
    else for (const b of await inDrive(at, driveFolderId(place.drive.folder))) {
      if (b.sync || !b.files.every((f) => f.name === called || (f.name.startsWith(`${called}.`) && /^\d{3}$/.test(f.name.slice(called.length + 1))))) continue;
      bytes += b.folder ? await onlyOurs(at, b.set, b.files[0].id) : b.files.reduce((n, f) => n + Number(f.size ?? 0), 0);
    }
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
