import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { accountMail } from "./cloud-accounts";
import { storeDir, storesOf } from "./copies";
import { allStores, key, ownStore, titled, usesOf } from "./depot-place";
import { inOrder } from "./disk-files";
import type { Bit } from "./download";
import { diskId, type SpotView, view } from "./disk-view";
import type { ExploreAbout, ExploreCard, ExploreCloud, ExploreEntry, ExploreFile, ExploreFound, ExploreLinks, ExplorePage, ExploreRole, ExploreRoots, ExploreStep, ExploreStore } from "./explore-types";
import { type Guard, guardOf, realNear } from "./explore-guard";
import { inStore, packNo, realOf, storeIn, written, zipOf } from "./explore-path";
import { makeStore } from "./explore-store";
import { hollow, SYSTEM, whyStays } from "./explore-empty";
import { formAt } from "./file-kind";
import { openLocked, passesFor } from "./lock";
import { isLocked } from "./steps";
import { makeFolder } from "./find";
import { LOCKED, looksIn } from "./file-marks";
import { GUEST } from "./guests";
import { all, byEgg, byName, compare, insideNo, type Inside, type No, NOT_OURS, ONLY_COPY, ONLY_DROP, ONLY_ZIP, OURS, OUTSIDE, pageOf, plain, RENAME, running, RUNS, soon, sortOf, type Sorted as Line, TO_PERMANENT, WITHIN } from "./explore-lines";
import { accountsTold, cloudAbout, cloudDrives, cloudPlace, cloudFind, cloudFolder, type CloudHeld, cloudHome, cloudInto, cloudLink, cloudList, cloudLook, cloudMake, cloudPack, cloudShelf, cloudSide, cloudUnder, forgetClouds, isAccount, isCloud, locOf, ONLY_SETTINGS, pathIn, roomOf, usedIn, whyNot } from "./explore-cloud";
import { linkedFolder } from "./depots";
import { disks } from "./machine";
import { isOut, OUT, type Out } from "./outs";
import { placesOf, STORE_PLACE, titleOf } from "./places";
import { fileOf } from "./steps";
import { windows } from "./platform";
import { type Card, shelve } from "./shelves";
import { MARKER } from "./status";
import { type Data, read, readHistory, saved, shared } from "./store";
import type { Drive, Job, LogEntry } from "./types";
import { folder, text } from "./validate";

// What the backup file explorer shows of this PC. whole: who asks may look at the whole PC, and not only at the stores.
// Nothing is a backup file here because of its name: only what the records of the cards, or the list of the files that were brought, know at just this place.
type Body = Record<string, unknown>;

// ---- What this PC knows of its stores and backup files ----

export type Held = { path: string; file: ExploreFile; bytes: number | null; no: No; also?: Held[] }; // also: the same file, as the record of another place in the same folder knows it
export type Root = ExploreStore & { call?: string; spot?: string; loc?: string; any: boolean; out?: Root[]; depot?: string; job?: string; store?: string; drive?: Drive }; // call: what it is called when another store has the same folder, see explore-path.ts; spot and loc: of one in a cloud, see explore-cloud.ts; out: it is no store but a whole cloud, and these are the stores in it; any: a file can be put into every folder of it, and not only into those of the cards
// clouds: the backup files of each folder in a cloud; waiting: the folders there that were not looked at yet
// scope: only the files of this store are in `files`, and those of the others in its folder are in `foreign`
export type Ground = { scope?: Root; foreign?: Map<string, Held>; stores: Root[]; files: Map<string, Held>; homes: Map<string, ExploreCard[]>; data: Data; clouds: Map<string, CloudHeld[]>; waiting: Set<string>; spots: Map<string, SpotView>; outs: Map<string, Out>; guard: Promise<Guard>; near: Map<string, Promise<string>> }; // outs, guard, near: for what lies outside of the stores, see outs.ts and explore-guard.ts
const cardOf = ({ id, name, type }: Pick<Job, "id" | "name" | "type">): ExploreCard => ({ id, name, type });
const cloudOf = (drive: Drive): ExploreCloud => { const account = accountMail(drive); return { kind: drive.s3?.kind ?? "google", ...(account && { account }) }; };

const KEEP = 5000, FRESH = 1000; // ms; FRESH: before something is moved
let ground: { at: number; value: Promise<Ground> } | undefined;
// After every change of files or stores.
export function stale() { ground = undefined; counts.clear(); hunts.clear(); forgetClouds(); }
saved.add(() => { ground = undefined; });
export function known(keep = KEEP): Promise<Ground> {
  if (ground && Date.now() - ground.at < keep) return ground.value;
  const mine = ground = { at: Date.now(), value: look() };
  mine.value.catch(() => { if (ground === mine) ground = undefined; });
  return mine.value;
}

// What cannot be done with a backup file. `why`: what the view of the disks says against deleting it.
function against(why: string | undefined, sync: boolean | undefined): No {
  if (sync) return all("동기화 백업은 복사와 이동 불가");
  return { rename: RENAME, ...(why && { delete: why, move: why.replace("삭제 불가", "이동 불가") }) };
}

async function look(): Promise<Ground> {
  const [data, seen] = await Promise.all([read(), view()]), depots = data.depots ?? [], jobs = data.jobs.filter((j) => !j.draft), byId = new Map(data.jobs.map((j) => [j.id, j]));
  const stores = new Map<string, Root>(), homes = new Map<string, ExploreCard[]>();
  const livesIn = (id: string, job: Job) => { const its = homes.get(id) ?? []; if (!its.some((c) => c.id === job.id)) homes.set(id, [...its, cardOf(job)]); }, live = (at: string, job: Job) => livesIn(key(at), job);
  const kinds = new Map(seen.spots.flatMap((s) => (s.cloud ? [[s.id, s.cloud.s3?.kind ?? "google"] as const] : []))), waiting = new Set<string>(), clouds = new Map<string, CloudHeld[]>();
  const inCloud = async (drive: Drive) => { const spot = await diskId("", drive), no = whyNot(drive); return { spot, loc: locOf(spot, drive.s3?.kind ?? "google", drive.folder), at: drive.s3 ? drive.folder : "", cloud: cloudOf(drive), drive, ...(no && { no }) }; };
  const add = (one: Omit<Root, "total" | "free" | "used">) => {
    const id = `${one.role} ${one.shared ? one.id : ""} ${one.cloud ? one.path : key(one.path)}`, was = stores.get(id);
    if (!was) stores.set(id, { ...one, total: null, free: null, used: null });
    else for (const card of one.cards) if (!was.cards.some((c) => c.id === card.id)) was.cards.push(card);
  };
  for (const depot of depots) {
    if (depot.pending || (!depot.dest && !depot.drive)) continue;
    const role = depot.copy ? "permanent" as const : "backup" as const, links = (data.cardClouds ?? []).filter((s) => s.link === depot.id).flatMap((s) => byId.get(s.owner) ?? []);
    const cards = [...new Map([...usesOf(depot.id, data.jobs).map((u) => u.job), ...links].map((job) => [job.id, cardOf(job)])).values()];
    add({ id: depot.id, depot: depot.id, name: titled(depots, depot), role, shared: true, cards, any: true, ...(depot.drive ? { path: `cloud:${depot.id}`, ...await inCloud(depot.drive) } : { path: depot.dest, at: depot.dest }) });
  }
  for (const cloud of allStores(data).slice(depots.length)) {
    const job = "owner" in cloud ? byId.get(String(cloud.owner)) : undefined;
    if (job && cloud.drive && ownStore(cloud, job.id)) add({ id: cloud.id, depot: cloud.id, job: job.id, path: `cloud:${cloud.id}`, name: titled(depots, cloud), role: "permanent", shared: false, ...await inCloud(cloud.drive), cards: [cardOf(job)], any: true });
  }
  // The folder that a card has in a cloud store for copies.
  for (const { owner, link } of data.cardClouds ?? []) {
    const job = byId.get(owner), store = [...stores.values()].find((s) => s.cloud && s.id === link), tail = job && store && linkedFolder(data, depots.find((d) => d.id === link)!, owner);
    if (tail && (tail.address || tail.sub)) livesIn(locOf(store.spot!, store.cloud!.kind, tail.address ?? `${store.drive!.folder}/${tail.sub}`), job);
  }
  for (const job of jobs) {
    for (const place of placesOf(job)) {
      if (!place.drive && place.dest) live(place.dest, job);
      if (place.drive) {
        const { loc } = await inCloud(place.drive), told = seen.cards.find((c) => c.id === job.id)?.places.find((p) => p.id === place.id);
        livesIn(loc, job);
        if (told?.bytes === null && !seen.kept?.some((k) => k.job === job.id && k.place === place.id)) waiting.add(loc);
      }
      if (place.depot && depots.some((d) => d.id === place.depot!.id)) continue;
      const its = { id: place.id, job: job.id, name: titleOf(job, place.id), role: "backup" as const, shared: false, cards: [cardOf(job)], any: false };
      if (place.drive) add({ ...its, path: `cloud:${job.id}:${place.id}`, ...await inCloud(place.drive) });
      else if (place.dest) add({ ...its, path: place.dest, at: place.dest });
    }
    for (const store of storesOf(job.stores)) {
      if (!store.dest) continue;
      live(storeDir(job, store), job);
      if (!store.depot) add({ id: store.id, job: job.id, store: store.id, path: store.dest, name: store.title, role: "permanent", shared: false, at: store.dest, cards: [cardOf(job)], any: false });
    }
  }

  // What lies where. Those of a card in the trash are told too, so that none of them is taken for something else.
  const logs = new Map<string, LogEntry[]>(await Promise.all(data.jobs.map(async (job) => [job.id, await readHistory(job.id).catch(() => [])] as const)));
  const cards = new Map<string, Card>(jobs.map((job) => [job.id, { places: placesOf(job).map((p) => p.id), sync: job.method === "sync", log: logs.get(job.id)! }]));
  const files = new Map<string, Held>(), shelf = shelve(seen, (id) => cards.get(id)).files, trashed = new Map(seen.cards.filter((c) => c.trashed).map((c) => [c.id, c]));
  for (const its of Map.groupBy([...stores.values()].filter((s) => !s.cloud), (s) => key(s.path)).values()) if (its.length > 1) for (const one of its) one.call = inStore(one.depot ?? one.role, one.path);
  const byPath = new Map([...stores.values()].map((s) => [s.path, s]));
  const keepCloud = (spot: string, folder: string, held: Omit<Held, "path">) => {
    const { file } = held, place = byId.get(file.card.id) && placesOf(byId.get(file.card.id)!).find((p) => p.id === file.place), root = byPath.get(`cloud:${file.depot ?? place?.depot?.id ?? `${file.card.id}:${file.place}`}`);
    const loc = locOf(spot, kinds.get(spot) ?? "google", folder), its = clouds.get(loc) ?? [];
    clouds.set(loc, [...its, { ...held, owner: file.place.startsWith(GUEST) ? file.place.slice(GUEST.length) : file.card.id, root: root?.path ?? "", dir: root?.drive ? pathIn(root, folder) : "" }]);
  };
  const keep = (dir: string, held: Omit<Held, "path">, spot: string) => {
    if (kinds.has(spot)) return keepCloud(spot, dir, held);
    const at = path.join(dir, held.file.name), was = files.get(key(at));
    files.set(key(at), { ...held, path: at, ...(was && { also: [was, ...was.also ?? []] }) });
  };
  const days = new Map([...Map.groupBy(shelf.filter((f) => !f.guest && f.at), (f) => f.job)].map(([id, its]) => [id, [...new Set(its.map((f) => f.at!))].sort((a, b) => Date.parse(b) - Date.parse(a))]));
  for (const file of shelf) {
    const dir = file.guest?.dir ?? file.dir, job = byId.get(file.job), sync = file.sync && !file.state;
    if (!dir || (!kinds.has(file.spot) && !path.isAbsolute(dir)) || (!job && !file.guest)) continue;
    const copy = !!file.guest || file.place.startsWith(STORE_PLACE), place = job && placesOf(job).find((p) => p.id === file.place), guest = file.guest && data.guests?.find((g) => GUEST + g.id === file.place);
    const form = guest ? { shape: guest.folder ? "folder" as const : guest.parts ? "split" as const : "whole" as const, parts: guest.parts } : sync ? { shape: "folder" as const, parts: undefined } : job && file.entry ? formAt(job, file.entry, place ?? { id: file.place }, { parts: file.parts, copy }) : { shape: "whole" as const, parts: file.parts };
    const nth = file.at && !file.guest ? days.get(file.job)!.indexOf(file.at) + 1 : 0;
    keep(dir, { bytes: file.bytes, no: { ...against(file.no, sync), ...(file.lock && !file.no && !sync && { delete: LOCKED }) }, file: {
      card: file.guest ? { id: file.job, name: file.guest.name, type: file.guest.type } : cardOf(job!), place: file.place, name: file.name, copy, shape: form.shape,
      ...(file.depot && { depot: file.depot }), ...(file.guest && { guest: file.guest.pc }), ...(file.at && { at: file.at }), ...(nth && { nth }), ...(form.parts && { parts: form.parts }), ...(file.drill && { drill: file.drill }), ...(sync && { sync }), ...(file.note && { note: file.note }), ...(file.lock && { lock: file.lock }), ...(!copy && !sync && file.entry && { main: fileOf(file.entry.message) }),
    } }, file.spot);
  }
  for (const file of seen.kept ?? []) {
    const card = !file.guest && trashed.get(file.job), dir = file.dir ?? (card ? card.places.find((p) => p.id === file.place)?.at : undefined);
    if (card && dir && (kinds.has(file.spot) || path.isAbsolute(dir))) keep(dir, { bytes: file.bytes, no: all("휴지통에 있는 백업 카드의 파일"), file: { card: cardOf(card), place: file.place, name: file.name, copy: file.place.startsWith(STORE_PLACE), shape: "whole", ...(file.parts && { parts: file.parts }), ...(file.at && { at: file.at }) } }, file.spot);
  }
  return { stores: [...stores.values()], files, homes, data, clouds, waiting, spots: new Map(seen.spots.map((s) => [s.id, s])), outs: new Map((data.outs ?? []).map((one) => [key(one.at), one])), guard: guardOf(data), near: new Map() };
}

// ---- Where something is ----

const above = (at: string) => { const up = path.dirname(at); return up === at ? null : up; };
const within = (at: string, root: string) => key(at).startsWith(key(root));
// Whether a file is known to be one of this store.
const belongs = (g: Ground, store: Root, { copy, depot, card, place }: ExploreFile) => (store.role === "permanent") === copy && store.depot === (depot ?? (copy ? undefined : g.data.jobs.filter((j) => j.id === card.id).flatMap(placesOf).find((p) => p.id === place)?.depot?.id));
// Only this store, when others have the same folder. What none of them knows stays.
function only(g: Ground, store: Root): Ground {
  if (!store.call) return g;
  const both = g.stores.filter((s) => s.call && key(s.path) === key(store.path)), files = new Map<string, Held>(), foreign = new Map<string, Held>();
  for (const [id, held] of g.files) {
    const mine = within(held.path, store.path) ? [held, ...held.also ?? []].find(({ file }) => belongs(g, store, file) || !both.some((s) => belongs(g, s, file))) : held;
    if (mine) files.set(id, mine); else foreign.set(id, held);
  }
  return { ...g, scope: store, files, foreign };
}
// What a path is called from here on: by way of the store that is looked at, but not in another store that lies in it.
const callOf = (g: Ground, at: string) => { const { scope } = g; return scope && within(at, scope.path) && !g.stores.some((s) => !s.cloud && key(s.path) !== key(scope.path) && within(s.path, scope.path) && within(at, s.path)) ? inStore(storeIn(scope.call!)!, at) : at; };
// The same for a place in the store with this id, or without one in that of a card alone.
const callIn = (g: Ground, at: string, role: ExploreRole, depot?: string) => { const store = g.stores.find((s) => s.call && s.role === role && s.depot === depot && within(at, s.path)); return store ? inStore(storeIn(store.call!)!, at) : at; };
// The folder in which a card keeps its files in this store.
const isHome = ({ scope, data }: Ground, at: string) => data.jobs.some((job) => !job.draft && (scope!.role === "backup" ? placesOf(job).some((p) => p.depot?.id === scope!.depot && !!p.dest && key(p.dest) === key(at)) : storesOf(job.stores).some((s) => s.depot?.id === scope!.depot && !!s.dest && key(storeDir(job, s)) === key(at))));
// Of the other stores alone: it is not shown in this one.
const isForeign = (g: Ground, at: string) => !!g.foreign?.size && (g.foreign.has(key(at)) || ([...g.foreign.values()].some((held) => within(held.path, at)) && ![...g.files.values()].some((held) => within(held.path, at)) && !isHome(g, at)));
// The store that a path lies in, the nearest one. Not by way of a link: that leads to somewhere else, whatever it is called.
async function storeAt(g: Ground, at: string, called = g.scope?.call && storeIn(g.scope.call)): Promise<Root | undefined> {
  const asked = (s: Root) => Number(!!called && !!s.call && storeIn(s.call) === called);
  const its = g.stores.filter((s) => !s.cloud && within(at, s.path)).sort((a, b) => key(b.path).length - key(a.path).length || asked(b) - asked(a) || Number(a.role === "permanent") - Number(b.role === "permanent"))[0];
  if (!its) return;
  const [top, real] = await Promise.all([fs.realpath(its.path), fs.realpath(at)]).catch(() => []);
  return top && real && key(path.join(top, path.relative(its.path, at))) === key(real) ? its : undefined;
}
// The backup file that a path lies in, when that is a folder.
function fileOver(g: Ground, at: string) {
  for (let p: string | null = at; p; p = above(p)) { const held = g.files.get(key(p)) ?? g.foreign?.get(key(p)); if (held) return held; }
}

// ---- What is in a folder of a store ----

const MOST = 20_000, AGAIN = 15_000; // things that are counted at most, and ms until they are counted again
type Count = { at: number; files: number; work: Promise<Inside>; value?: Inside };
const counts = new Map<string, Count>();
const busy = ({ file }: Held) => running(file.card.id);
async function countIn(g: Ground, top: string): Promise<Inside> {
  const its: Inside = { backups: 0, others: 0, bytes: 0 }, plainFiles: string[] = [], folders = [top];
  for (let n = 0; folders.length;) {
    const dir = folders.pop()!;
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const at = path.join(dir, e.name), held = g.files.get(key(at));
      if (held) { its.backups++; its.bytes = its.bytes === null || held.bytes === null ? null : its.bytes + held.bytes; its.no ??= held.no.copy ?? held.no.move; }
      else if (g.foreign?.has(key(at))) its.foreign = (its.foreign ?? 0) + 1;
      else if (e.isDirectory()) folders.push(at); // a link is none: it counts as something else, and is not followed
      else { if (e.name !== MARKER) its.others++; if (e.isFile()) plainFiles.push(at); }
      if (++n >= MOST) return { ...its, bytes: null, others: Math.max(1, its.others) };
    }
  }
  for (const size of await inOrder(plainFiles, (at) => fs.stat(at).then((s) => s.size, () => 0))) if (its.bytes !== null) its.bytes += size;
  return its;
}
function count(g: Ground, at: string, anew = false): Count {
  const id = callOf(g, key(at)), was = counts.get(id);
  if (was && !anew && was.files === g.files.size && Date.now() - was.at < AGAIN) return was;
  const mine: Count = { at: Date.now(), files: g.files.size, work: countIn(g, at) };
  mine.work.then((value) => { mine.value = value; }, () => { if (counts.get(id) === mine) counts.delete(id); });
  if (counts.size > 5000) counts.clear();
  counts.set(id, mine);
  return mine;
}

function folderNo(g: Ground, at: string, store: Root, inside: Inside | undefined): No {
  const no = insideNo(inside, () => !!shared.active.size && [...g.files.values()].some((held) => busy(held) && within(held.path, at)), () =>
    (key(at) === key(store.path) ? ONLY_COPY.store : store.role === "backup" && g.homes.has(key(at)) ? ONLY_COPY.home : g.stores.some((s) => !s.cloud && within(s.path, at)) ? ONLY_COPY.holds : ""));
  return inside?.foreign && inside.backups && !inside.others ? { move: ONLY_COPY.both, rename: ONLY_COPY.both, delete: ONLY_COPY.both, ...no } : no;
}
// Why nothing can be put into a folder. Empty: it can.
function dropNo(g: Ground, at: string, store: Root | undefined) {
  if (!store) return OUTSIDE;
  if (store.role === "backup") return TO_PERMANENT;
  if (fileOver(g, at)) return WITHIN;
  return store.any || key(at) === key(store.path) || g.homes.has(key(at)) ? "" : "이 카드의 폴더에만 놓을 수 있음";
}

// Why no file of a phone can be put into a folder, see phone-send.ts. The folders of the cards are left to their backup files.
const CARDS = "백업 카드가 저장하는 폴더라 불가";
function sendNo(g: Ground, at: string, store: Root | undefined) {
  if (!store) return OUTSIDE;
  if (store.role === "backup") return TO_PERMANENT;
  if (fileOver(g, at)) return WITHIN;
  const top = key(store.path), homes = [...g.homes.keys(), ...[...g.files.values()].filter(({ file }) => file.guest).map((held) => key(path.dirname(held.path)))];
  // A card can keep its files at the very top of a store: then only that is left out, and not all below it.
  return homes.some((home) => key(at) === home || (home !== top && within(at, home))) ? CARDS : "";
}
export const driveInto = async (raw: string) => cloudInto(await known(), raw);
export async function sendInto(raw: unknown) {
  if (isCloud(raw)) throw new Error("클라우드에는 폰 파일 보내기 불가");
  const { at, store } = await reach(raw, true, FRESH), every = await known(FRESH);
  return { no: sendNo(every, at, store), dir: at, title: store ? [store.name, ...path.relative(store.path, at).split(path.sep).filter(Boolean)].join(" / ") : "", isBackup: (one: string) => every.files.has(key(one)) };
}

// ---- Outside of the stores ----

const nearOf = (g: Ground, at: string) => { let its = g.near.get(at); if (!its) { g.near.set(at, its = realNear(at)); its.catch(() => g.near.delete(at)); } return its; };
export const takeOf = async (g: Ground, at: string) => (await g.guard).into(at, await nearOf(g, at));
const LINK = "링크는 이동, 복사, 이름 바꾸기, 삭제 불가";
async function outside(g: Ground, one: Found): Promise<Partial<ExploreEntry>> {
  const up = above(one.path), real = up ? path.join(await nearOf(g, up), path.basename(one.path)) : one.path, why = one.link ? LINK : (await g.guard).touch(one.path, real), free = why ? all(why) : {};
  const took = one.folder && { take: one.link ? LINK : await takeOf(g, one.path) }, out = one.link ? undefined : g.outs.get(key(one.path)), job = out && g.data.jobs.find((j) => j.id === out.job);
  if (!out || !job || !await isOut(out)) return { free, ...took };
  // A backup file that the dashboard put there: it can go back into a store.
  const its = looksIn(g.data)(job.id, OUT + one.path, one.name);
  return { folder: false, free: { ...free, ...(its.lock && !why && { delete: LOCKED }) }, no: { rename: OUTSIDE, delete: OUTSIDE }, drop: undefined, file: { ...its, card: cardOf(job), place: OUT + one.path, name: one.name, copy: true, shape: one.folder ? "folder" : "whole", ...(out.made && { at: out.made }) } };
}

// ---- One line ----

const PATIENT = 10_000, HOLLOW = "빈 폴더가 들어 있음. 안쪽부터 삭제 필요"; // ms that somebody waits for a big folder
type Found = { path: string; name: string; folder: boolean; link?: boolean; bytes?: number; at?: string };
async function measured(one: Found): Promise<Found> {
  if (one.at) return one;
  const s = await fs.stat(one.path).catch(() => null);
  return s ? { ...one, bytes: s.size, at: s.mtime.toISOString() } : one;
}
// wait: ms that the counting of a folder may take.
async function entryOf(g: Ground, given: Found, store: Root | undefined, inFile: boolean, wait: number): Promise<ExploreEntry> {
  const entry = await entryIn(g, given, store, inFile, wait);
  return { ...entry, ...(entry.folder && !inFile && !given.link && await ifEmpty(g, given.path, entry, wait)), path: callOf(g, given.path) };
}
// An empty folder can be deleted, also where everything else can only be looked at.
async function ifEmpty(g: Ground, at: string, { inside, no }: ExploreEntry, wait: number): Promise<Pick<ExploreEntry, "no"> | undefined> {
  if (inside === "looks" || (inside && (inside.backups || inside.others))) return;
  const its = await soon(hollow(at), wait || PATIENT);
  const why = its === "empty" ? whyStays(g.data, at) : its === "folders" ? HOLLOW : its && inside && !g.foreign?.size ? "백업 대시보드가 쓰는 파일이 들어 있음" : undefined;
  return why === undefined ? undefined : { no: why ? { ...no, delete: why } : { ...all(ONLY_DROP), delete: undefined } };
}
async function entryIn(g: Ground, given: Found, store: Root | undefined, inFile: boolean, wait: number): Promise<ExploreEntry> {
  const one = await measured(given), id = key(one.path), held = store && !inFile && !one.link ? g.files.get(id) : undefined, at = one.at ?? null;
  if (held) return { path: one.path, name: one.name, folder: false, bytes: held.bytes, at: held.file.at ?? at, file: held.file, no: busy(held) ? all(RUNS) : held.no };
  const line = { path: one.path, name: one.name, folder: one.folder, bytes: one.folder ? null : one.bytes ?? null, at };
  const its = one.folder && !one.link ? (g.scope && key(g.scope.path) === id ? g.scope : g.stores.find((s) => !s.cloud && key(s.path) === id)) : undefined, cards = one.folder && !one.link ? g.homes.get(id) : undefined;
  const more = { ...(its && { store: { role: its.role, shared: its.shared, name: its.name } }), ...(cards && { cards }) };
  if (inFile) return { ...line, no: all(WITHIN), ...(one.folder && { drop: WITHIN }) };
  const home = its ?? store;
  if (!home || one.link) return { ...line, no: all(store ? NOT_OURS : OUTSIDE), ...(one.folder && { drop: OUTSIDE }), ...(!store && await outside(g, one)) };
  if (!one.folder) return { ...line, no: all(one.name === MARKER ? OURS : NOT_OURS) };
  const counted = count(g, one.path);
  if (!counted.value) await soon(counted.work, wait);
  const inside = counted.value;
  return { ...line, bytes: inside?.bytes ?? null, ...more, inside: inside ? { backups: inside.backups, others: inside.others } : "looks", no: folderNo(g, one.path, home, inside), drop: dropNo(g, one.path, home) };
}

// ---- A folder ----

const HIDDEN = /^(\$|System Volume Information$|\.Trash|lost\+found$)/i;
const WRONG: Record<string, string> = { ENOENT: "폴더가 없음", ENOTDIR: "폴더가 아님", EACCES: "이 폴더를 볼 권한이 없음", EPERM: "이 폴더를 볼 권한이 없음" };
async function inFolder(at: string): Promise<Found[]> {
  const list = await fs.readdir(at, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => { throw new Error(WRONG[e.code ?? ""] ?? `폴더를 읽을 수 없음. (${e.code})`); });
  return inOrder(list.filter((e) => !HIDDEN.test(e.name)), async (e) => {
    const p = path.join(at, e.name), link = e.isSymbolicLink();
    return { path: p, name: e.name, folder: e.isDirectory() || (link && !!(await fs.stat(p).catch(() => null))?.isDirectory()), ...(link && { link }) };
  });
}

// Looked for in all folders below. What was found is kept for the pages that follow.
const HUNT = { ms: 8000, most: 2000, keep: 30_000 };
const hunts = new Map<string, { at: number; work: Promise<Found[]> }>();
function hunt(g: Ground, top: string, word: string) {
  const id = JSON.stringify([top, word]), was = hunts.get(id);
  if (was && Date.now() - was.at < HUNT.keep) return was.work;
  for (const [k, { at }] of hunts) if (Date.now() - at > HUNT.keep) hunts.delete(k);
  const work = (async () => {
    const found: Found[] = [], folders = [top], until = Date.now() + HUNT.ms;
    for (let i = 0; i < folders.length && found.length < HUNT.most && Date.now() < until; i++) {
      const list = i ? await inFolder(folders[i]).catch(() => []) : await inFolder(top);
      for (const one of list) {
        if (plain(one.name).includes(word)) found.push(one);
        if (one.folder && !one.link && !g.files.has(key(one.path))) folders.push(one.path);
      }
    }
    return found.slice(0, HUNT.most);
  })();
  hunts.set(id, { at: Date.now(), work });
  work.catch(() => hunts.delete(id));
  return work;
}

type Sorted = Found & Line;
function wayTo(at: string, root: string | undefined): ExploreStep[] {
  const way: ExploreStep[] = [];
  for (let p: string | null = at; p; p = root && key(p) === key(root) ? null : above(p)) way.unshift({ path: p, name: path.basename(p) || p.replace(/\\$/, "") || p });
  return way;
}
// Refuses what this member may not look at.
async function reach(raw: unknown, whole: boolean, keep?: number) {
  if (zipOf(raw)) throw new Error(ONLY_ZIP);
  const called = typeof raw === "string" ? storeIn(raw) : undefined, at = folder(typeof raw === "string" ? realOf(raw) : raw, "폴더"), every = await known(keep), store = await storeAt(every, at, called);
  const g = store?.call && storeIn(store.call) === called ? only(every, store) : every;
  if (!whole && !store) throw new Error("권한 없음. 저장소 안만 볼 수 있음");
  return { g, at, store };
}

// Every backup file here and in the folders below: card by card, the newest first. The records tell where they are, so the disk is not gone through.
async function eggsIn(g: Ground, at: string, fits: (name: string) => boolean): Promise<Found[]> {
  const its = [...g.files.values()].filter(({ path: p, file }) => within(p, at) && fits(file.name)).sort(byEgg);
  return (await inOrder(its, ({ path: p, file }) => measured({ path: p, name: file.name, folder: file.shape === "folder" }))).filter((one) => one.at); // none: it is there no more
}

// pick: only the folders, to choose one of them.
export async function listOf(body: Body, whole: boolean): Promise<ExplorePage> {
  if (isCloud(body.path)) return cloudList(await known(), body, whole);
  const { g, at, store } = await reach(body.path, whole), sort = sortOf(body.sort), down = body.down === true, word = plain(text(body.word)), deep = !!word && body.deep === true, inFile = !!store && !!fileOver(g, at);
  const eggs = body.eggs === true && !!store && !inFile, fits = (name: string) => !word || plain(name).includes(word);
  const found = (deep && !eggs ? await hunt(g, at, word) : (await inFolder(at)).filter((one) => fits(one.name) && (!eggs || (one.folder && !g.files.has(key(one.path)))))).filter((one) => !isForeign(g, one.path) && (body.pick !== true || (one.folder && !g.files.has(key(one.path)))));
  const told = eggs ? [...found.sort((a, b) => byName.compare(a.name, b.name)), ...await eggsIn(g, at, fits)] : sort === "at" || sort === "bytes" ? await inOrder(found, measured) : found;
  const lines = eggs ? told : told.map((one): Sorted => {
    const held = one.link ? undefined : g.files.get(key(one.path));
    return { ...one, ...(held?.file.at && { at: held.file.at }), line: one.folder && !held, size: (held ? held.bytes : one.folder ? null : one.bytes) ?? -1, card: held?.file.card.name ?? "" };
  }).sort(compare(sort, down));
  const { items, next } = pageOf(lines, body.after);
  const entries = await Promise.all(items.map(async (one) => {
    if (!deep && !eggs) return entryOf(g, one, store, inFile, 400);
    const dir = path.dirname(one.path), its = await storeAt(g, dir);
    return entryOf(g, one, its, !!its && !!fileOver(g, dir), 400);
  }));
  const way = wayTo(at, whole ? undefined : store?.path).map((step) => ({ ...step, path: callOf(g, step.path) }));
  return {
    path: callOf(g, at), name: way.at(-1)!.name, way, up: way.at(-2)?.path ?? null, entries, total: lines.length, ...(next && { next }),
    ...(store && { store: { path: callOf(g, store.path), name: store.name, role: store.role, shared: store.shared } }),
    make: !whole ? "권한 없음" : inFile ? WITHIN : "", drop: dropNo(g, at, store), send: sendNo(g, at, store), ...(whole && !store && { take: await takeOf(g, at) }), into: intoNo(g, at, store),
  };
}

// Why a folder cannot become a store. Empty: it can.
function intoNo(g: Ground, at: string, store: Root | undefined) {
  if (store) return key(store.path) === key(at) ? "이미 저장소" : "이미 저장소 안에 있는 폴더";
  if (!above(at)) return "드라이브 맨 위는 저장소로 설정 불가. 안에 있는 폴더만 가능";
  if (SYSTEM.test(at) || within(at, process.cwd()) || within(process.cwd(), at)) return "시스템이나 프로그램 폴더는 저장소로 설정 불가";
  if (g.stores.some((s) => !s.cloud && within(s.path, at))) return "안에 저장소가 있는 폴더";
  const job = g.data.jobs.find((j) => j.source && path.isAbsolute(j.source) && within(at, j.source));
  return job ? `백업 카드 "${job.name}"의 원본 안에 있는 폴더` : "";
}

// ---- The start ----

export async function roots(whole: boolean): Promise<ExploreRoots> {
  if (await accountsTold(await known())) ground = undefined;
  const [g, drives] = await Promise.all([known(), whole ? disks() : []]);
  const stores = await Promise.all(g.stores.map(async (store): Promise<ExploreStore> => {
    const { path: at, call, id, name, role, shared: both, at: lies, cloud, cards, no } = store;
    const one = { path: call ?? at, id, name, role, shared: both, at: lies, cards, total: null, free: null, used: null };
    if (cloud) { const its = g.stores.find((s) => s.path === at)!; return { ...one, cloud, ...cloudPlace(g, its), ...roomOf(g, its), used: usedIn(g, [its]), ...(no && { no }) }; }
    const [room, there] = await Promise.all([soon(fs.statfs(at)), soon(fs.stat(at))]), used = [...only(g, store).files].reduce((n, [its, { bytes }]) => (its.startsWith(key(at)) ? n + (bytes ?? 0) : n), 0);
    return { ...one, ...(room?.blocks && { total: room.blocks * room.bsize, free: room.bavail * room.bsize }), used, ...(!there?.isDirectory() && { no: "폴더를 찾을 수 없음" }) };
  }));
  return { whole, stores, drives: [...drives.map(({ name, total, free }) => ({ path: windows ? `${name}\\` : name, name, total, free, used: total - free })), ...cloudDrives(g)] };
}

// ---- One file or folder ----

async function lineOf(g: Ground, at: string, store: Root | undefined, wait: number) {
  const s = await fs.lstat(at).catch((e: NodeJS.ErrnoException) => { throw new Error(e.code === "ENOENT" ? "파일이나 폴더가 없음" : WRONG[e.code ?? ""] ?? `폴더를 읽을 수 없음. (${e.code})`); });
  const up = above(at), link = s.isSymbolicLink(), dir = link ? !!(await fs.stat(at).catch(() => null))?.isDirectory() : s.isDirectory();
  return entryOf(g, { path: at, name: path.basename(at) || at, folder: dir, ...(link && { link }) }, store, !!store && !!up && !!fileOver(g, up), wait);
}

// Where a backup file lies that the dashboard shows, or where a card keeps its files at a place.
export async function find(body: Body, whole: boolean): Promise<ExploreFound> {
  const g = await known(), id = text(body.job), place = text(body.place), name = text(body.name), job = g.data.jobs.find((j) => j.id === id);
  // The page calls a place by its own id, by that of the shared store it lies in, or as the eggs do: "store " and an id, with the folder behind it or without.
  const called = place.startsWith(STORE_PLACE) ? place.slice(STORE_PLACE.length) : place, spot = job && placesOf(job).find((p) => p.id === place || p.depot?.id === place), store = spot ? undefined : job?.stores?.find((s) => s.id === called || s.depot?.id === called || (called !== place && called.startsWith(`${s.id} `)));
  if (name) {
    const its = [...g.files.values()].flatMap((one) => [one, ...one.also ?? []]).filter(({ file }) => file.card.id === id && file.name === name), shelf = spot?.depot?.id ?? store?.depot?.id ?? called;
    const held = its.find(({ file }) => file.place === place) ?? its.find(({ file }) => (spot ? file.place === spot.id : (!!store && file.place.startsWith(`${STORE_PLACE}${store.id} `)) || (file.copy && file.depot === shelf)));
    const away = held ? undefined : [...g.clouds.values()].flat().filter(({ file }) => file.card.id === id && file.name === name), card = place.replace(/^(store |copy_)/, ""), link = g.data.cardClouds?.find((s) => s.owner === id && [s.key, s.id].includes(card)), depot = link ? link.link ?? link.id : shelf;
    const far = away?.find(({ file }) => file.place === place) ?? away?.find(({ file }) => file.depot === depot && file.copy === !spot) ?? away?.find(({ file }) => spot && file.place === spot.id);
    if (far) return cloudFind(g, far);
    if (!held) throw new Error("백업 파일이 저장 위치에 없음");
    const { g: near, at, store: lies } = await reach(callIn(g, path.dirname(held.path), held.file.copy ? "permanent" : "backup", held.file.depot ?? spot?.depot?.id), whole);
    return { path: callOf(near, at), entry: await lineOf(near, held.path, lies, 400) };
  }
  // A card of another PC that keeps files in a store of this one: what it brought tells its folder.
  if (!job) {
    const root = g.stores.find((s) => s.depot === called), far = root?.cloud && [...g.clouds.values()].flat().find(({ file, root: top }) => file.card.id === id && top === root.path), near = [...g.files.values()].find(({ file }) => file.card.id === id && file.depot === called);
    if (!root) throw new Error("없는 저장 위치");
    if (root.cloud) return far ? cloudFolder(g, far) : cloudHome(g, root.path, undefined);
    const its = await reach(callIn(g, near ? path.dirname(near.path) : root.path, root.role, root.depot), whole);
    return { path: callOf(its.g, its.at) };
  }
  if (spot?.drive) return cloudHome(g, `cloud:${spot.depot && g.stores.some((s) => s.path === `cloud:${spot.depot!.id}`) ? spot.depot.id : `${job.id}:${spot.id}`}`, spot.drive.folder);
  const cloud = !spot && !store && g.data.cardClouds?.find((s) => s.owner === id && [s.key, s.id, s.link].includes(called.replace(/^copy_/, "")));
  if (cloud) {
    const root = g.stores.find((s) => s.path === `cloud:${cloud.link ?? cloud.id}`), depot = root && allStores(g.data).find((d) => d.id === root.id), tail = depot && linkedFolder(g.data, depot, id);
    return cloudHome(g, root?.path ?? "", tail?.address ?? (tail?.sub && root?.drive?.s3 ? `${root.drive.folder}/${tail.sub}` : undefined));
  }
  if (!spot && !store) throw new Error("없는 저장 위치");
  const sub = store && called !== place && called.startsWith(`${store.id} `) ? called.slice(store.id.length + 1) : "";
  const dir = spot ? spot.dest : sub ? path.join(store!.dest, sub) : storeDir(job, store!), top = spot ? g.stores.find((s) => !s.cloud && within(spot.dest, s.path))?.path ?? spot.dest : store!.dest;
  const its = await reach(callIn(g, (await soon(fs.stat(dir)))?.isDirectory() ? dir : top, spot ? "backup" : "permanent", (spot ?? store)!.depot?.id), whole);
  return { path: callOf(its.g, its.at) };
}

// Where they are, to be pasted somewhere else: the path on the disk, or the address in a browser.
export async function linksOf(body: Body, whole: boolean): Promise<ExploreLinks> {
  const paths = Array.isArray(body.paths) ? body.paths.slice(0, 5000) : [], g = paths.some((raw) => isCloud(zipOf(raw)?.zip ?? raw)) ? await known() : undefined;
  // In a zip: in a cloud only the zip itself has an address.
  const one = async (raw: unknown) => { const zip = zipOf(raw)?.zip; return isCloud(zip ?? raw) ? cloudLink(g!, text(zip ?? raw), whole) : (await reach(zip ?? raw, whole)).at + (zip ? written(text(raw)).slice(realOf(zip).length) : ""); };
  return { texts: await inOrder(paths, one) };
}

export async function about(body: Body, whole: boolean): Promise<ExploreAbout> {
  if (isCloud(body.path)) return cloudAbout(await known(), body, whole);
  const { g, at, store } = await reach(body.path, whole), entry = await lineOf(g, at, store, 2000), s = await fs.stat(at), room = await soon(fs.statfs(at));
  const sum = { files: 0, folders: 0, bytes: 0 }, folders = s.isDirectory() ? [at] : [], until = Date.now() + PATIENT;
  while (folders.length && Date.now() < until) {
    const dir = folders.pop()!, list = await fs.readdir(dir, { withFileTypes: true }).catch(() => []), files = list.filter((e) => e.isFile());
    for (const e of list) if (e.isDirectory()) { sum.folders++; folders.push(path.join(dir, e.name)); }
    sum.files += files.length;
    for (const size of await inOrder(files, (e) => fs.stat(path.join(dir, e.name)).then((f) => f.size, () => 0))) sum.bytes += size;
  }
  const done = s.isDirectory() && !folders.length, root = path.parse(at).root;
  return {
    entry, files: done ? sum.files : null, folders: done ? sum.folders : null, bytes: s.isDirectory() ? (done ? sum.bytes : null) : s.size, made: s.birthtime.toISOString(),
    ...(room?.blocks && { drive: { name: root.replace(/\\$/, "") || root, total: room.blocks * room.bsize, free: room.bavail * room.bsize } }), cards: entry.cards ?? (entry.file ? [entry.file.card] : store?.cards ?? []),
  };
}

// A zip that is opened like a folder, see explore-zip.ts: where it lies, and how its bytes are read. mark: another one once the file was changed.
export type Pack = { name: string; mark: string; bits: Bit[]; way: ExploreStep[]; store?: ExplorePage["store"]; cloud?: ExploreCloud };
export async function packAt(raw: string, whole: boolean): Promise<Pack> {
  const pack = await rawPack(raw, whole);
  return isLocked(pack.name) ? { ...pack, bits: [await openLocked(pack.bits, await passesFor())] } : pack;
}
async function rawPack(raw: string, whole: boolean): Promise<Pack> {
  const sure = (name: string) => { const no = packNo(name) ?? "zip 파일이 아님"; if (no) throw new Error(no); };
  if (isCloud(raw)) { const its = await cloudPack(await known(), raw, whole); sure(its.name); return its; }
  const { g, at, store } = await reach(raw, whole), name = path.basename(at), dir = path.dirname(at), stem = name.slice(0, -4);
  sure(name);
  const names = [name];
  if (name.endsWith(".001")) { const there = new Set(await fs.readdir(dir)); for (let n = 2; there.has(`${stem}.${String(n).padStart(3, "0")}`); n++) names.push(`${stem}.${String(n).padStart(3, "0")}`); }
  const parts = await inOrder(names, async (one) => {
    const file = path.join(dir, one), s = await fs.stat(file).catch((e: NodeJS.ErrnoException) => { throw new Error(e.code === "ENOENT" ? "파일이나 폴더가 없음" : WRONG[e.code ?? ""] ?? `폴더를 읽을 수 없음. (${e.code})`); });
    if (!s.isFile()) throw new Error("폴더를 압축하지 않은 백업이라 열어 보기 불가");
    return { bit: { size: s.size, open: async (from = 0) => createReadStream(file, { start: from }), at: file } satisfies Bit, mark: `${s.size} ${s.mtimeMs}` };
  });
  return {
    name, mark: JSON.stringify([at, ...parts.map((one) => one.mark)]), bits: parts.map((one) => one.bit), way: wayTo(dir, whole ? undefined : store?.path).map((step) => ({ ...step, path: callOf(g, step.path) })),
    ...(store && { store: { path: callOf(g, store.path), name: store.name, role: store.role, shared: store.shared } }),
  };
}

// One of two backups that are compared, see explore-compare.ts: a zip, or a backup that is a folder, on a disk or in a cloud.
export type Side = { entry: ExploreEntry; pack?: Pack; folder?: string; walk?: (put: (way: string, size: number) => void, signal: AbortSignal) => Promise<void> };
export async function sideAt(raw: string, whole: boolean): Promise<Side> {
  if (isCloud(raw)) return cloudSide(await known(), raw, whole);
  const { g, at, store } = await reach(raw, whole), entry = await lineOf(g, at, store, 0);
  if (entry.file?.shape === "folder" && !entry.folder) return { entry, folder: at };
  if (entry.folder) throw new Error("백업 파일만 비교 가능");
  return { entry, pack: await packAt(raw, whole) };
}

// ---- For moving and the like, see explore-moves.ts ----

// One path as its line in the list has it, but waited for until all below it is counted. What the page says of it is never believed: this is.
export async function lookAt(raw: string, whole = true): Promise<ExploreEntry> {
  if (isCloud(raw)) return cloudLook(await known(FRESH), raw);
  const { g, at, store } = await reach(raw, whole, FRESH);
  if (store && !fileOver(g, at) && (await fs.stat(at).catch(() => null))?.isDirectory()) await count(g, at, true).work;
  return lineOf(g, at, store, 0);
}
// All backup files below a folder, and how many other things there are.
export async function backupsUnder(raw: string): Promise<{ files: ExploreEntry[]; others: number }> {
  if (isCloud(raw)) return cloudUnder(await known(FRESH), raw);
  const { g, at, store } = await reach(raw, true, FRESH);
  if (!store || fileOver(g, at)) return { files: [], others: 0 };
  const held = [...g.files.values()].filter((one) => key(one.path) !== key(at) && within(one.path, at)), { others } = await count(g, at, true).work;
  const files = await inOrder(held, async (one) => lineOf(g, one.path, await storeAt(g, path.dirname(one.path)), 0).catch(() => null));
  return { files: files.filter((one) => one !== null), others };
}
// The store that a path lies in. sub: the folder in it, empty at its top. depot: of a shared store, job and store: of one that is only for a card. address: of a folder in Google Drive, where no name is enough.
export async function shelfOf(raw: string): Promise<{ role: ExploreRole; root: string; sub: string; no: string; depot?: string; job?: string; store?: string; drive?: Drive; address?: string } | undefined> {
  if (isCloud(raw)) return cloudShelf(await known(FRESH), raw);
  const { g, at, store } = await reach(raw, true, FRESH);
  if (!store) return;
  const { role, path: root, depot, job, store: own, drive } = store;
  return { role, root, sub: path.relative(root, at).split(path.sep).join("/"), no: dropNo(g, at, store), ...(depot && { depot }), ...(job && { job }), ...(own && { store: own }), ...(drive && { drive }) };
}

export async function makeIn(body: Body): Promise<ExploreStep> {
  if (isCloud(body.path)) { const made = await cloudMake(await known(), body); stale(); return made; }
  const { g, at, store } = await reach(body.path, true);
  if (store && fileOver(g, at)) throw new Error(WITHIN);
  const made = await makeFolder(at, body.name);
  stale();
  return { path: callOf(g, made), name: path.basename(made) };
}

// This folder becomes a store, see explore-store.ts.
export async function setStore(body: Body): Promise<{ ok: true }> {
  if (isCloud(body.path)) throw new Error(isAccount(body.path) ? ONLY_SETTINGS : "이미 저장소 안에 있는 폴더");
  const { g, at, store } = await reach(body.path, true, 0), no = intoNo(g, at, store), cards = Array.isArray(body.cards) ? [...new Set(body.cards.map(text).filter(Boolean))] : [];
  if (no) throw new Error(no);
  if (body.role !== "backup" && body.role !== "permanent") throw new Error("저장소 종류 선택 필요");
  await makeStore(at, body.role, text(body.name), body.shared === true, cards);
  stale();
  return { ok: true };
}
