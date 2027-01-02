import { learn, log, mask, warn } from "./log";
import { changesOf, kindsOf, type Kept, type More, maxOf, settingsOf, type Keeping, yearsAgo } from "./records";
import { actor } from "./actor";
import { nameAt } from "./file-kind";
import { FIXED } from "./fixed";
import { type Limits, limitsNow, setLimits } from "./limits";
import type { Login } from "./login";
import type { Speed } from "./speed";
import { setSpeed } from "./upload-speed";
import { markOf, readLines } from "./lines";
import type { Boss } from "./pc-link";
import type { Known } from "./pcs";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Run } from "./cancel";
import { isCopied } from "./places";
import { markAside } from "./pre";
import { fileOf, stepText } from "./steps";
import type { Act, FileMark, FileSource, Depot, CardCloud, Guest, Job, LogEntry, NotifySettings, Probe, RunState, TrashView, Trial, VersionView, Way, Usual } from "./types";

export const dataDir = process.env.BACKUP_DATA_DIR || path.join(process.cwd(), "data");
export const tempHome = path.resolve(dataDir, "temp"); // where backups are made first when nobody chose another folder
// That of a backup. One that was set up before it needed one has none: then the usual folder, or beside the backups when the original is around that.
export function tempOf(job: Pick<Job, "tempDir" | "source" | "also" | "dest">) {
  if (job.tempDir) return job.tempDir;
  const key = (at: string) => `${path.resolve(at)}${path.sep}`.toLowerCase();
  return job.dest && [job.source, ...(job.also ?? [])].some((at) => at && key(tempHome).startsWith(key(at))) ? job.dest : tempHome;
}
const file = path.join(dataDir, "backups.json");

type Trashed = { job: Job; state?: RunState; log?: LogEntry[]; at: string };
export type Reserve = { by: string; at: string }; // an update that begins when nothing runs any more: see reserve.ts
export type Resume = { runs: { id: string; auto?: boolean; trial?: boolean; by?: string }[]; drills: { id: string; at?: string; by?: string; source?: FileSource; way?: import("./drill-kinds").DrillWay }[] }; // what was waiting for its turn when an update began, and goes on after it
export type Data = { added?: { once: string; id: string; name: string; at: string }[]; outSince?: string; relay?: import("./relay").Relay; autoDrillsReset?: true; keptDrills?: (import("./drill-kinds").DrillKept & { job: string })[]; docking?: import("./dock-settings").Kept; removedTests?: string[]; records?: Partial<Keeping> & { hidden?: string[] }; dev?: boolean; devPhoneOff?: string[]; self?: { id: string; keep?: import("./self-keep").Keep; restored?: { at: string; made: string; from: import("./self-types").Origin; lacks: import("./self-types").Lack[]; off?: true } } ; jobs: Job[]; ways?: Record<string, Way>; state: Record<string, RunState>; usual?: Record<string, Usual>; archived?: Record<string, Record<string, import("./types").Archived>>; logs?: Record<string, LogEntry[]>; acts?: Act[]; trash?: Trashed[]; trials?: Record<string, Trial>; notify?: NotifySettings; login?: Login; pcs?: Known; bosses?: Boss[]; limits?: Partial<Limits>; speed?: Speed; depots?: Depot[]; cardClouds?: CardCloud[]; guests?: Guest[]; outs?: import("./outs").Out[]; marks?: FileMark[]; stores?: { id: string; name: string; dest: string }[]; storesMoved?: true; depotsSplit?: true; reserve?: Reserve; resume?: Resume; told?: string; cuts?: Record<string, 1 | 2>; full?: string[] }; // added: backups made from a phone, by the mark of its order, see relay-add.ts; outSince: from when on the log says which older backups were deleted; ways: the names of folders in Google Drive by their ids, see ways.ts; docking: how containers that tests left are switched on here, see dock-settings.ts; depots: stores that all backups can use; stores: the copy stores up to version 403, which are among the depots since they were moved (storesMoved), and only stay for an update that is taken back; outs: backup files that were put outside of the stores, see outs.ts; marks: the notes and locks of backup files, see file-marks.ts; cuts: connections to a cloud of which it was told that they end soon (1) or are cut (2); full: disks of which it was told that they will soon be full; depotsSplit: those for places and those for copies are two lists, see depots.ts; told: the commit that was installed when a newer version was last announced

const ACTS_KEEP = 50; // sent with every change; the file below has them all
const LOG_KEEP = 3; // sent with every look at the list; the history file has them all
const historyFile = (id: string) => path.join(dataDir, "history", `${id}.jsonl`);

const actsFile = path.join(dataDir, "history", "activity.jsonl");

const lines = <T>(text: string): T[] => text.split("\n").flatMap((line) => {
  try {
    return [JSON.parse(line) as T];
  } catch {
    return []; // empty, or cut short by a power loss
  }
});

const unread = (e: NodeJS.ErrnoException) => {
  if (e.code === "ENOENT") return [];
  throw new Error(`로그를 읽을 수 없음. (${e.code})`);
};

// Newest first.
export async function readActs(): Promise<Act[]> {
  return (await readLines(actsFile, lines<Act>).catch(unread)).reverse();
}

// Only what was really saved gets here. The first time it takes over the ones there already are.
async function keepActs(before: Act[], now: Act[]) {
  const known = await fs.access(actsFile).then(() => before, () => []);
  const fresh = now.filter((a) => !known.some((b) => b.id === a.id)).reverse();
  if (!fresh.length) return;
  await fs.mkdir(path.dirname(actsFile), { recursive: true });
  await fs.appendFile(actsFile, fresh.map((a) => `${JSON.stringify(a)}\n`).join(""));
}

// Takes the records away that are older. Of what was done here they are deleted; what is not one of the kinds goes only with the years. The files of the backups are never touched, and neither
// is what the backups and the restore drills wrote down: the page "기록" does not tell of it any more, but the other pages count it, and the backup files are found by it.
export function forgetRecords(before: number, all: boolean) {
  const next = shared.lock.then(async () => {
    const data = await read();
    const known = new Set([...data.jobs, ...(data.trash ?? []).map((t) => t.job)].map((job) => job.id)), names = new Set<string>();
    // What was copied to a store is found by when that was, and by every name the backup ever had: one act of each stays. See pastOf in disks.ts.
    const needed = (act: Act) => {
      if (!known.has(act.job)) return false;
      const name = `${act.job} ${act.name}`, first = !names.has(name);
      names.add(name);
      return first || isCopied(act.text);
    };
    const stays = (act: Act) => { const need = needed(act); return need || Date.parse(act.at) >= before || (!all && !kindsOf(act).length); };
    const acts = await readActs(), kept = acts.filter(stays);
    if (kept.length < acts.length) {
      await fs.writeFile(`${actsFile}.tmp`, [...kept].reverse().map((a) => `${JSON.stringify(a)}\n`).join(""));
      await replace(`${actsFile}.tmp`, actsFile);
    }
    return new Set(kept.map((a) => a.id));
  });
  shared.lock = next.catch(() => {});
  return next.then((kept) => update((data) => {
    // An act that came in between is newer.
    data.acts = data.acts?.filter((a) => kept.has(a.id) || Date.parse(a.at) >= before);
    const was = Date.parse(data.records?.before ?? "") || 0;
    if (before > was) data.records = { ...data.records, before: new Date(before).toISOString(), done: new Date().toISOString() };
  }));
}

// Once a day, and only when the records are not kept for good. tooMany: takes away those that are more than wanted, see records-read.ts.
let tidied = 0;
const TIDY = 24 * 60 * 60 * 1000;
export const tidyAt = ({ records }: Pick<Data, "records">) => (records?.years || maxOf(records) ? tidied + TIDY : null);
export function tidyActs(tooMany: () => Promise<void>) {
  if (Date.now() - tidied < TIDY) return;
  tidied = Date.now();
  void read().then(({ records }) => (records?.years ? forgetRecords(yearsAgo(records.years), true) : undefined)).then(tooMany).catch((e) => console.error("records not tidied", e));
}

// The name is kept with it: the backup can be renamed or removed later.
export function addAct(data: Data, job: Pick<Job, "id" | "name"> | null, text: string, tone: Act["tone"] = "did", by = actor(), more?: More) {
  const act: Kept = { ...more, id: randomUUID(), job: job?.id ?? "", name: job?.name || "프로그램", text, tone, by, at: new Date().toISOString() };
  (tone === "failed" ? warn : log)(`activity: ${act.name}\u2002${text}${by ? ` (by ${by})` : ""}`);
  data.acts = [act, ...(data.acts ?? [])].slice(0, ACTS_KEEP);
}

// Keep just the latest files already seen, even when the three latest runs failed.
// The phone summary must never open a history file to fill its five slots.
const latestFiles = new Map<string, LogEntry[]>();
function rememberFiles(id: string, entries: LogEntry[]) {
  const files: LogEntry[] = [], seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.message)) continue;
    seen.add(entry.message);
    if (entry.ok && !entry.gone && fileOf(entry.message)) files.push(entry);
    if (files.length === 5) break;
  }
  if (files.length) latestFiles.set(id, files);
  else latestFiles.delete(id);
}
export const eggLog = (id: string, recent: LogEntry[]) => [...recent, ...(latestFiles.get(id) ?? [])];

export function addLog(data: Data, id: string, entry: LogEntry) {
  data.logs ??= {};
  rememberFiles(id, [entry, ...eggLog(id, data.logs[id] ?? [])]);
  data.logs[id] = [entry, ...(data.logs[id] ?? [])].slice(0, LOG_KEEP);
  addAct(data, data.jobs.find((j) => j.id === id) ?? null, entry.ok || entry.cancelled ? entry.message : `백업 실패 ${entry.step ? `${stepText(entry)}에서 멈춤 ` : ""}${entry.message}`, entry.ok ? "ok" : entry.cancelled ? "off" : "failed");
  try {
    mkdirSync(path.dirname(historyFile(id)), { recursive: true });
    appendFileSync(historyFile(id), `${JSON.stringify(entry)}\n`);
  } catch (e) {
    console.error("log not written", e); // the backup itself is fine
  }
}

// Another one as soon as one of these backups ended or its log was changed, or something else was done.
export const historyMark = async (ids: string[]) => (await Promise.all([actsFile, ...ids.map(historyFile)].map(markOf))).join("|");

// Newest first.
export async function readHistory(id: string): Promise<LogEntry[]> {
  const all = (await readLines(historyFile(id), lines<LogEntry>).catch(unread)).reverse();
  rememberFiles(id, all);
  return all;
}

// The files of one backup are gone. What was said about it stays in the log. The message has the name of the file in it, so it is the only one.
export const forgetFile = (id: string, message: string) => rewrite(id, (e) => (e.ok && e.message === message ? { ...e, gone: true } : e));
// The card gets more places than the one it had: what was kept until now lies at that one.
export const placeFiles = (id: string, place: string) => rewrite(id, (e) => { const name = e.ok && !e.gone && !e.names && fileOf(e.message); return name ? { ...e, names: { [place]: name } } : e; });
// Only its files at these places are, each by its name there: it is still somewhere else. Every run that names the file is told so.
export const forgetAt = (id: string, went: Record<string, string>) => rewrite(id, (e) => {
  const at = e.ok && !e.gone ? Object.keys(went).filter((place) => !e.goneAt?.includes(place) && nameAt(e, place) === went[place]) : [];
  return at.length ? { ...e, goneAt: [...e.goneAt ?? [], ...at] } : e;
});
// The same the other way round: its file is at this place again, and nowhere that it was not before.
export const recallFile = (id: string, place: string, name: string) => rewrite(id, (e) => {
  if (!e.ok || nameAt(e, place) !== name || !(e.gone || e.goneAt?.includes(place))) return e;
  const { gone, goneAt = [], ...rest } = e, away = (gone ? Object.keys(e.names ?? {}) : goneAt).filter((one) => one !== place);
  return { ...rest, ...(away.length && { goneAt: away }), backAt: { ...e.backAt, [place]: new Date().toISOString() } };
});
const rewrite = (id: string, change: (e: LogEntry) => LogEntry) => update(async (d) => {
  const mark = (all: LogEntry[]) => all.map(change);
  if (d.logs?.[id]) d.logs[id] = mark(d.logs[id]);
  const all = await readHistory(id);
  if (!all.length) return;
  const left = mark(all);
  await fs.writeFile(`${historyFile(id)}.tmp`, left.toReversed().map((e) => `${JSON.stringify(e)}\n`).join(""));
  await replace(`${historyFile(id)}.tmp`, historyFile(id));
  rememberFiles(id, left);
});

export const removeHistory = (id: string) => { latestFiles.delete(id); return Promise.all([fs.rm(historyFile(id), { force: true }), fs.rm(path.join(dataDir, "chains", id.replace(/[^\w-]/g, "_")), { recursive: true, force: true })]).then(() => {}); }; // with the notes of chain-log.ts

const TRASH_KEEP = FIXED.trash;
export const trashView = (trash: Trashed[] = []): TrashView[] => trash.map(({ job, at }) => ({ id: job.id, name: job.name, type: job.type, at }));

// The newest ones stay in the trash, what is more goes with its log. The files that were backed up are never touched.
export const trashFull = ({ trash }: Pick<Data, "trash">) => (trash?.length ?? 0) > TRASH_KEEP;
export async function emptyTrash() {
  if (!trashFull(await read())) return;
  const gone = await update((d) => {
    const old = [...(d.trash ?? [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(TRASH_KEEP);
    for (const { job } of old) addAct(d, job, "휴지통이 500개를 넘어 가장 오래된 것을 지움", "did", "");
    d.trash = d.trash?.filter((t) => !old.includes(t));
    for (const { job } of old) delete d.archived?.[job.id];
    return old.map((t) => t.job.id);
  });
  for (const id of gone) await removeHistory(id).catch((e) => console.error("log not removed", e));
}
type GoogleLogin = { jobId: string; place?: string; clientId: string; fresh?: { clientId: string; clientSecret: string }; verifier: string; by: string; redirect: string; at: number };
type Kakao = { looked: number; login?: { state: string; restKey: string; at: number }; access?: { token: string; until: number } };
type Shared = { reach?: (open: boolean) => Promise<void>; kakao: Kakao; started: number; changed?: () => void; updating?: boolean; versioning?: { by: string }; reserved?: boolean; parked: (() => void)[]; version?: { at: number; value: Promise<Pick<VersionView, "number" | "date" | "behind" | "commits" | "error">> }; logins: Map<string, GoogleLogin>; access: Map<string, { token: string; until: number }>; lock: Promise<unknown>; queue: Promise<unknown>; active: Set<string>; runs: Map<string, Run>; probes: Map<string, { place: string; at: number; busy: boolean; value: Probe | null }> };

// What is only known while the program runs. versioning: an update is under way; reserved: one waits, so no backup begins; parked: brings those back that had their turn meanwhile.
export const shared: Shared = { kakao: { looked: 0 }, started: Date.now(), lock: Promise.resolve(), queue: Promise.resolve(), active: new Set(), parked: [], runs: new Map(), logins: new Map(), access: new Map(), probes: new Map() };

export async function read(): Promise<Data> {
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { jobs: [], state: {} };
    throw e;
  }
  try {
    const { boss, ...data } = JSON.parse(text.replace(/^\uFEFF/, "")) as Data & { boss?: Boss }; // before version 172 there was only one
    // On until somebody switched them off: what was saved before there was such a switch does not have it.
    if (data.notify?.phone) data.notify.phone = { show: true, run: true, files: true, ...data.notify.phone };
    for (const job of [...data.jobs, ...(data.trash ?? []).map((t) => t.job)]) markAside(job);
    setLimits(data.limits);
    setSpeed(data.speed);
    learn([data.jobs, data.trash, data.depots, data.cardClouds, data.relay, data.notify, data.login, data.pcs, data.bosses]);
    return boss ? { ...data, bosses: [boss] } : data;
  } catch {
    throw new Error(`설정 파일을 읽을 수 없음: ${file}`);
  }
}

// Windows refuses to replace a file while anything has it open, even for the moment of a read: try again for a while.
// The waits are uneven: what reads the file every 50 ms would else be at it each time, and the change would be lost.
export async function replace(from: string, to: string) {
  for (let left = 100; ; left--) {
    try {
      return await fs.rename(from, to);
    } catch (e) {
      if (!left || !["EPERM", "EACCES", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      await new Promise((done) => setTimeout(done, 20 + Math.random() * 60));
    }
  }
}

// What a member changed is kept with the act that tells of it: every value before and after. Where nothing tells of it yet, it is told.
function tellChanges(data: Data, before: Act[], changes: ReturnType<typeof changesOf>) {
  for (const [id, diff] of changes) {
    const isIt = (act: Act) => act.job === id && !before.includes(act) && kindsOf(act).includes("settings");
    if (!data.acts?.some(isIt)) addAct(data, data.jobs.find((j) => j.id === id) ?? null, "설정 변경");
    data.acts = data.acts!.map((act) => (isIt(act) ? { ...act, diff } : act));
  }
}

// Told of all settings and states each time they were saved: whoever waits for a time works it out again. Only looks at them.
export const saved = new Set<(data: Data) => void>();

// One change at a time. The previous version is kept as backups.json.bak.
export function update<T>(change: (data: Data) => T): Promise<T> {
  const next = shared.lock.then(async () => {
    const data = await read();
    const before = data.acts ?? [];
    const set = actor() ? settingsOf({ ...data, limits: limitsNow() }) : null;
    // An asynchronous validation must finish under the same lock before anything is saved.
    const result = await change(data);
    if (set) tellChanges(data, before, changesOf(set, settingsOf({ ...data, limits: data.limits ?? limitsNow() }), mask));
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify(data, null, 2));
    await fs.copyFile(file, `${file}.bak`).catch(() => {});
    await replace(`${file}.tmp`, file);
    if (data.acts && data.acts !== before) await keepActs(before, data.acts).catch((e) => console.error("activity not written", e));
    for (const told of saved) try { told(data); } catch (e) { console.error("next time not known", e); }
    shared.changed?.();
    return result;
  });
  shared.lock = next.catch(() => {});
  return next;
}
