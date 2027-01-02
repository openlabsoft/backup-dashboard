import { near, newFolder, open } from "./bucket";
import { googleLink, webLink } from "./cloud-link";
import { asJob } from "./depot-place";
import { inOrder, ready } from "./disk-files";
import { accountsHere } from "./disk-view";
import { ask, FILES, FOLDER, json, openFile, TAG } from "./drive";
import { make } from "./drive-folder";
import { createHash } from "node:crypto";
import type { Ground, Held, Pack, Root, Side } from "./explore";
import { all, byEgg, byName, compare, insideNo, LOOKS, NOT_OURS, ONLY_COPY, OURS, OUTSIDE, pageOf, plain, running, RUNS, soon, type Inside, type Sorted, sortOf, TO_PERMANENT, WITHIN } from "./explore-lines";
import type { ExploreAbout, ExploreDrive, ExploreEntry, ExploreFile, ExplorePage, ExploreStep } from "./explore-types";
import { folderName } from "./folder-name";
import { oneLink } from "./onedrive";
import { folderIn } from "./places";
import { fold } from "./platform";
import { cloudName, signsIn } from "./steps";
import type { Drive, Job, S3 } from "./types";
import { driveFolderId, text } from "./validate";

// The same as explore.ts for the clouds: what is really there. As on a PC, what lies outside of the stores can only be looked at, and only by those who may look at the whole PC.
// Paths: "cloud:<store>", behind "|" what is below it: in Google Drive the id of the file, where several can have one name; elsewhere the way from the folder of the store.
// "cloud:@<account>": the top of a whole account, and behind "|" the same as in a store: an id, or the way from there. What lies in a store always gets the path that it has in the store.
type Body = Record<string, unknown>;
type Kind = "google" | S3["kind"];
export const isCloud = (raw: unknown) => text(raw).startsWith("cloud:");
export const isAccount = (raw: unknown) => text(raw).startsWith("cloud:@"); // outside of the stores

// What a folder of a cloud is known by, however it was told: by the address in the settings, or by what the cloud says.
const bare = (at: string) => at.replace(/^\/+|\/+$/g, "");
export function locOf(spot: string, kind: Kind, folder: string): string {
  const id = kind === "google" && folderIn(folder);
  if (id) return `google|${id}`;
  return `${spot}|${signsIn({ kind: kind as S3["kind"] }) ? plain(bare(folder)) : fold(bare(folder))}`;
}
// One that the records know. owner: what it is marked with in Google Drive. root: the path of its store; dir: of the folder it lies in.
export type CloudHeld = Omit<Held, "path"> & { owner: string; root: string; dir: string };
// The path of a folder that the settings tell, below its store.
export function pathIn(root: Pick<Root, "path" | "drive">, folder: string): string {
  const { s3, folder: top } = root.drive!;
  if (!s3) { const id = folderIn(folder); return !id || id === folderIn(top) ? root.path : `${root.path}|${id}`; }
  const at = bare(top), to = bare(folder), sub = !at ? to : to.startsWith(`${at}/`) ? to.slice(at.length + 1) : "";
  return sub ? `${root.path}|${sub}/` : root.path;
}

// ---- What a cloud says ----

export type Item = { drive?: string; ref: string; name: string; folder: boolean; size: number | null; at?: string; owner?: string; set?: string; parent?: string };
const KEEP = 30_000, KNOWN = 300_000, FRESH = 1000; // ms
const MANY = 10_000; // of one folder outside of the stores, more of it is not read
const levels = new Map<string, { at: number; work: Promise<Item[]> }>(), met = new Map<string, { at: number; item: Item }>();
const jobOf = (store: Root): Job => asJob({ id: store.id, name: store.name, dest: "", drive: store.drive! });
const gone = (e: unknown) => { const { status, code = "" } = e as { status?: number; code?: string }; return status === 404 && !/Bucket|Container/.test(code); };
// Somebody waits for it: so it is tried twice, and not for minutes as in a backup.
const twice = <T>(work: () => Promise<T>) => work().catch(async (e) => { if ((e as { status?: number }).status) throw e; await new Promise((done) => setTimeout(done, 700)); return work(); });

type Told = { driveId?: string; id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; parents?: string[]; appProperties?: Record<string, string>; trashed?: boolean };
const WHAT = "id,name,mimeType,size,modifiedTime,parents,appProperties,trashed,driveId";
const metId = ({ spot }: Root, id: string) => `${spot} ${id}`; // what lies above a file can be another thing for another account
function fromGoogle(store: Root, t: Told): Item {
  const item = { ref: t.id, name: t.name, folder: t.mimeType === FOLDER, size: t.size === undefined ? null : Number(t.size), at: t.modifiedTime, owner: t.appProperties?.[TAG], set: t.appProperties?.set, parent: t.parents?.[0], drive: t.driveId };
  if (met.size > 20_000) met.clear();
  met.set(metId(store, t.id), { at: Date.now(), item });
  return item;
}
async function googleLevel(store: Root, id: string, q = `'${id}' in parents and trashed = false`): Promise<Item[]> {
  const found: Item[] = [], job = jobOf(store);
  for (let pageToken = ""; ;) {
    const query = new URLSearchParams({ q, pageSize: "1000", fields: `nextPageToken,files(${WHAT})`, supportsAllDrives: "true", includeItemsFromAllDrives: "true", ...(pageToken && { pageToken }) });
    const page = await twice(async () => json<{ files: Told[]; nextPageToken?: string }>(await ask(job, `${FILES}?${query}`)));
    found.push(...page.files.map((t) => ({ ...fromGoogle(store, t), parent: id })));
    if (!(pageToken = page.nextPageToken ?? "") || (store.out && found.length >= MANY)) return found;
  }
}
// Beside the files of its own, an account of Google has those that others share with it, and shared drives. These two stand at its top as folders.
const SHARED = "~shared", DRIVES = "~drives", MINE = "root";
const folderItem = (ref: string, name: string): Item => ({ ref, name, folder: true, size: null });
async function googleWhole(all: Root, ref: string, keep: number): Promise<Item[]> {
  if (ref === SHARED) return googleLevel(all, ref, "sharedWithMe = true and trashed = false");
  if (ref === DRIVES) {
    const found: Item[] = [];
    for (let pageToken = ""; ;) {
      const page = await twice(async () => json<{ drives?: { id: string; name: string }[]; nextPageToken?: string }>(await ask(jobOf(all), `${FILES.replace(/files$/, "drives")}?${new URLSearchParams({ pageSize: "100", fields: "nextPageToken,drives(id,name)", ...(pageToken && { pageToken }) })}`)));
      found.push(...(page.drives ?? []).map(({ id, name }) => folderItem(id, name)));
      if (!(pageToken = page.nextPageToken ?? "") || found.length >= MANY) return found;
    }
  }
  if (ref) return googleLevel(all, ref);
  const [own, drives] = await Promise.all([googleLevel(all, MINE), level(all, DRIVES, Math.max(keep, KEEP)).catch(() => [])]);
  return [folderItem(SHARED, "공유 문서함"), ...(drives.length ? [folderItem(DRIVES, "공유 드라이브")] : []), ...own];
}
// One folder of a store, as it is there. ref: empty for the store itself.
function level(store: Root, ref: string, keep = KEEP): Promise<Item[]> {
  const id = `${store.path}|${ref}`, was = levels.get(id);
  if (was && Date.now() - was.at < keep) return was.work;
  const { s3 } = store.drive!, work = (async () => {
    if (!s3 && store.out) return googleWhole(store, ref, keep);
    if (!s3) return googleLevel(store, ref || driveFolderId(store.drive!.folder));
    const found = await twice(() => near(s3, `${s3.prefix ? `${s3.prefix}/` : ""}${ref}`, store.out && MANY)).catch((e) => { if (gone(e)) return; throw e; });
    if (!found && ref) throw Object.assign(new Error("폴더가 없음"), { status: 404 }); // the folder of a store is made by the first file
    return (found ?? []).map((one) => ({ ...one, ref: `${ref}${one.name}${one.folder ? "/" : ""}` }));
  })().catch((e) => { throw gone(e) ? Object.assign(new Error("폴더가 없음"), { status: 404 }) : e; });
  if (levels.size > 2000) levels.clear();
  levels.set(id, { at: Date.now(), work });
  work.catch(() => levels.delete(id));
  return work;
}
export function forgetClouds() { levels.clear(); met.clear(); counts.clear(); }

// Everything in a folder of a cloud, for the lines of a card. Without an end in time nothing is known of it.
// put: hears of each file whose it is by the records; loc: what the folder is known by
export async function cloudTakes(drive: Drive, id: string, spot: string, loc: string, g: Ground | undefined, put: (size: number, files: ExploreFile[] | "ours") => void): Promise<{ files: number; bytes: number } | "none"> {
  const store = { id: "takes", name: "", path: `takes ${id}`, drive, spot, cloud: { kind: drive.s3?.kind ?? "google" } } as Root, its = { files: 0, bytes: 0 }, until = Date.now() + 120_000;
  for (let wave: { ref: string; loc: string; of?: ExploreFile[] | "ours" }[] = [{ ref: "", loc }], first = true; wave.length; first = false) {
    if (Date.now() > until) throw new Error("파일이 많아 다 세지 못함");
    const now = wave.splice(0, 4);
    let found: Item[][];
    try { found = await Promise.all(now.map(({ ref }) => level(store, ref, 0).catch((e) => { if (first || (e as { status?: number }).status !== 404) throw e; return []; }))); }
    catch (e) { if (first && (e as { status?: number }).status === 404) return "none"; throw e; }
    finally { for (const { ref } of now) levels.delete(`${store.path}|${ref}`); }
    for (const [i, items] of found.entries()) for (const item of items) {
      const held = now[i].of || !g ? undefined : heldOf(g, now[i].loc, item), of = now[i].of ?? (held ? [held.file] : item.folder && item.name === NOTES ? "ours" : undefined);
      if (item.folder) { wave.push({ ref: item.ref, loc: below(store, item.ref), of }); continue; }
      its.files++;
      its.bytes += item.size ?? 0;
      put(item.size ?? 0, of ?? []);
    }
  }
  return its;
}

// ---- Where something is ----

type Dir = { ref: string; loc: string; name: string; over?: boolean }; // over: it is a backup that is a folder, or lies in one
type Here = { raw: string; store: Root; trail: Dir[]; item?: Item; inFile: boolean }; // inFile: as `over` of the last one; trail: from the folder of the store down to the one that is meant, or to the one that holds the file `item`
const googleTop = (store: Root) => driveFolderId(store.drive!.folder);
const below = (store: Root, ref: string): string => (store.drive!.s3 ? locOf(store.spot!, store.cloud!.kind, `${bare(store.drive!.folder)}/${ref}`) : `google|${ref}`);
const pathTo = (store: Root, ref: string) => (ref ? `${store.path}|${ref}` : store.path);

// ---- A whole account ----

const accountId = (s: Root) => (s.cloud!.account ? `${s.cloud!.kind} ${s.cloud!.account}${s.cloud!.kind === "dropbox" ? ` ${s.drive!.s3!.accessKey}` : ""}` : s.spot!); // an app of Dropbox can be limited to a folder of its own, so another one can have another top
const groups = (g: Ground) => [...Map.groupBy(g.stores.filter((s) => s.cloud), accountId).values()];
const topPath = (its: Root[]) => `cloud:@${its[0].spot!.slice(6)}`;
const buckets = ({ drive }: Root) => !!drive!.s3 && !signsIn(drive!.s3);
// What the folder of a store is called in its account: an id, or the way from the top. Empty: it is the top itself.
function subOf(store: Root): string {
  const { s3, folder } = store.drive!;
  if (!s3) { const id = folderIn(folder) || driveFolderId(folder); return id === MINE ? "" : id; }
  const at = bare(s3.prefix);
  return at && `${at}/`;
}
const alike = (store: Root, ref: string) => (store.drive!.s3 && !buckets(store) ? plain(subOf(store)) === plain(ref) : subOf(store) === ref);
// The stores that have this folder; one that is connected comes first.
const shopAt = (all: Root, ref: string) => all.out!.filter((s) => alike(s, ref)).sort((a, b) => Number(!!a.no) - Number(!!b.no))[0] as Root | undefined;
function wholeOf(g: Ground, raw: string): Root {
  const its = groups(g).find((some) => some.some((s) => topPath([s]) === raw));
  if (!its) throw new Error("없는 저장 위치");
  const one = its.find((s) => !s.no) ?? its[0], { s3 } = one.drive!;
  return { ...one, id: raw, path: topPath(its), name: one.cloud!.account ?? (s3 && !signsIn(s3) ? s3.bucket : cloudName(one.drive)), loc: "", drive: { ...one.drive!, folder: s3 && !signsIn(s3) ? s3.bucket : "", ...(s3 && { s3: { ...s3, prefix: "" } }) }, cards: [], depot: undefined, job: undefined, store: undefined, out: its };
}
// The store that is a whole account.
const filled = (its: Root[]) => its.find((s) => !s.no && !subOf(s));
const toldOf = async (store: Root, id: string, keep: number) => {
  const was = met.get(metId(store, id));
  return was && Date.now() - was.at < keep ? was.item : twice(async () => json<Told>(await ask(jobOf(store), `${FILES}/${id}?supportsAllDrives=true&fields=${WHAT}`))).then((t) => { if (t.trashed) throw new Error("파일이나 폴더가 없음"); return fromGoogle(store, t); }, (e) => { throw gone(e) ? Object.assign(new Error("파일이나 폴더가 없음"), { status: 404 }) : e; });
};
const tops = new Map<string, string>(); // the id of the first folder of an account
async function topId(all: Root): Promise<string> {
  let id = tops.get(all.spot!);
  if (!id) tops.set(all.spot!, id = (await toldOf(all, MINE, 0)).ref);
  return id;
}
// From the top down to one of them. What others share has nothing above it that could be seen.
async function googleWay(all: Root, ref: string, keep: number): Promise<Item[]> {
  const shared = folderItem(SHARED, "공유 문서함"), drives = folderItem(DRIVES, "공유 드라이브"), up: Item[] = [];
  if (ref === SHARED || ref === DRIVES) return [ref === SHARED ? shared : drives];
  if (!/^[\w-]+$/.test(ref)) throw new Error("파일이나 폴더가 없음");
  const top = await topId(all);
  for (let id = ref; id !== top && id !== MINE;) {
    const one = await toldOf(all, id, keep).catch((e) => { if (up.length && (e as { status?: number }).status === 404) return; throw e; });
    if (one) up.unshift(one);
    if (up.length > 50) throw new Error("파일이나 폴더가 없음");
    if (one?.parent) { id = one.parent; continue; }
    if (one?.drive !== id) return [shared, ...up];
    const name = (await level(all, DRIVES, KNOWN).catch(() => [])).find((d) => d.ref === id)?.name ?? one.name;
    return [drives, { ...one, name }, ...up.slice(1)];
  }
  return up;
}
// Where something is in the whole account. In a store it goes on there.
async function reachWhole(g: Ground, raw: string, keep: number): Promise<Here> {
  const cut = raw.indexOf("|"), all = wholeOf(g, cut < 0 ? raw : raw.slice(0, cut)), ref = cut < 0 ? "" : raw.slice(cut + 1), fill = filled(all.out!);
  if (fill) return reach(g, pathTo(fill, ref), keep);
  if (all.no) throw new Error(all.no);
  const trail: Dir[] = [{ ref: "", loc: "", name: all.name }];
  if (!ref) return { raw: all.path, store: all, trail, inFile: false };
  let item: Item | undefined;
  if (all.drive!.s3) {
    const parts = ref.replace(/\/$/, "").split("/");
    if (parts.some((p) => !p || p === "." || p === "..")) throw new Error("파일이나 폴더가 없음");
    if (!ref.endsWith("/")) item = { ref, name: parts.pop()!, folder: false, size: null };
    parts.forEach((name, i) => trail.push({ ref: `${parts.slice(0, i + 1).join("/")}/`, loc: "", name }));
  } else {
    const way = await googleWay(all, ref, keep);
    if (way.length && !way.at(-1)!.folder) item = way.pop();
    trail.push(...way.map((one) => ({ ref: one.ref, loc: "", name: one.name })));
  }
  for (const dir of trail.slice(1).toReversed()) {
    const shop = shopAt(all, dir.ref);
    if (shop && !shop.no) return reach(g, dir.ref === ref ? shop.path : `${shop.path}|${all.drive!.s3 ? ref.slice(dir.ref.length) : ref}`, keep);
  }
  return { raw: pathTo(all, ref), store: all, trail, item, inFile: false };
}
// The folders above a store, up to the top of its account. None when they are not known soon.
async function above(g: Ground, store: Root): Promise<ExploreStep[]> {
  const all = wholeOf(g, topPath([store]));
  if (filled(all.out!) || all.no) return [];
  const step = ({ ref, name }: { ref: string; name: string }): ExploreStep => ({ path: (ref && shopAt(all, ref)?.path) || pathTo(all, ref), name }), top = { ref: "", name: all.name }, sub = subOf(store);
  if (all.drive!.s3) { const parts = bare(sub).split("/"); return [top, ...parts.slice(0, -1).map((name, i) => ({ ref: `${parts.slice(0, i + 1).join("/")}/`, name }))].map(step); }
  const way = await soon(googleWay(all, sub, KNOWN), 1500);
  return way ? [top, ...way.slice(0, -1)].map(step) : [];
}
const ONLY_STORES = "권한 없음. 저장소 안만 볼 수 있음";
const mayLook = (raw: string, whole: boolean) => { if (!whole && isAccount(raw)) throw new Error(ONLY_STORES); };

// Only what is below the store: in Google Drive every folder above is asked for, so that no other id opens something else of the account.
async function reach(g: Ground, raw: string, keep = KNOWN): Promise<Here> {
  if (isAccount(raw)) return reachWhole(g, raw, keep);
  const cut = raw.indexOf("|"), at = cut < 0 ? raw : raw.slice(0, cut), ref = cut < 0 ? "" : raw.slice(cut + 1), store = g.stores.find((s) => s.cloud && s.path === at);
  if (!store) throw new Error("없는 저장 위치");
  if (store.no) throw new Error(store.no);
  const trail: Dir[] = [{ ref: "", loc: store.loc!, name: store.name }], outside = () => new Error("저장소로 연결한 폴더 밖은 볼 수 없음");
  if (!ref) return { raw, store, trail, inFile: false };
  let item: Item | undefined;
  const go = (dir: Item) => { const last = trail.at(-1)!; trail.push({ ref: dir.ref, loc: below(store, dir.ref), name: dir.name, over: last.over || !!heldOf(g, last.loc, dir) }); };
  if (store.drive!.s3) {
    const parts = ref.replace(/\/$/, "").split("/");
    if (parts.some((p) => !p || p === "." || p === "..")) throw outside();
    if (!ref.endsWith("/")) item = { ref, name: parts.pop()!, folder: false, size: null };
    parts.forEach((name, i) => go({ ref: `${parts.slice(0, i + 1).join("/")}/`, name, folder: true, size: null }));
    return { raw, store, trail, item, inFile: !!trail.at(-1)!.over };
  }
  if (!/^[\w-]+$/.test(ref)) throw outside();
  const top = googleTop(store), up: Item[] = [];
  for (let id = ref; id !== top;) {
    const one = await toldOf(store, id, keep);
    if (!one.parent || up.length > 50) throw outside();
    up.unshift(one);
    id = one.parent;
  }
  if (up.length && !up.at(-1)!.folder) item = up.pop();
  up.forEach(go);
  return { raw, store, trail, item, inFile: !!trail.at(-1)!.over };
}

// ---- Lines ----

// The backup file that something in a folder is, or is a part of.
function heldOf(g: Ground, loc: string, item: Item): CloudHeld | undefined {
  const google = loc.startsWith("google|"), same = google ? (a: string, b: string) => a === b : (a: string, b: string) => fold(a) === fold(b);
  return g.clouds.get(loc)?.find(({ file, owner }) => (!google || item.owner === owner) && (file.parts && !item.folder ? /\.\d{3}$/.test(item.name) && same(item.name.slice(0, -4), file.name) : item.folder === (file.shape === "folder") && same(item.name, file.name)));
}
type Line = Sorted & { item: Item; loc: string; held?: CloudHeld; of: Root; shop?: Root; folder: boolean; bytes: number | null; refs: string[] }; // loc: of the folder that it lies in; refs: of all its parts; of: the store, or the whole account; shop: the store that this folder is
const NOTES = ".backup-dashboard"; // the folder with the notes of the backups, see bucket.ts
function linesOf(g: Ground, store: Root, dir: Dir, items: Item[], inFile: boolean): Line[] {
  const lines: Line[] = [], cut = new Map<string, Line>();
  for (const item of items) {
    const held = inFile || store.out ? undefined : heldOf(g, dir.loc, item), split = held?.file.parts && !item.folder, id = split ? `${held.file.name} ${item.set ?? ""}` : "", was = cut.get(id);
    if (split && was) { // the parts of one backup are one line
      was.refs.push(item.ref);
      continue;
    }
    const shop = store.out && item.folder ? shopAt(store, item.ref) : undefined;
    const line: Line = { of: store, shop, path: shop && !shop.no ? shop.path : pathTo(store, split && store.drive!.s3 ? item.ref.slice(0, -4) : item.ref), name: held?.file.name ?? item.name, at: held?.file.at ?? item.at, item, loc: dir.loc, held, folder: item.folder && !held, bytes: held ? held.bytes : item.folder ? null : item.size, refs: [item.ref], line: item.folder && !held, size: (held ? held.bytes : item.folder ? null : item.size) ?? -1, card: held?.file.card.name ?? "" };
    if (split) cut.set(id, line);
    lines.push(line);
  }
  return lines;
}

// Everything below a folder, as far as there is time for it. What a backup that is a folder holds is not gone through.
type At = Dir & { of?: Root }; // of: the store that it lies in, where a whole account is gone through
type Walk = { lines: { line: Line; dir: At }[]; folders: At[]; done: boolean };
async function walk(g: Ground, store: Root, top: Dir, { ms = 30_000, most = 3000, into = false, keep = KEEP }: { ms?: number; most?: number; into?: boolean; keep?: number } = {}): Promise<Walk> {
  const its: Walk = { lines: [], folders: [], done: false }, until = Date.now() + ms;
  for (let wave: At[] = [top]; wave.length;) {
    if (its.lines.length >= most || Date.now() > until) return its;
    const now = wave.splice(0, 4), found = await Promise.all(now.map(async (dir) => linesOf(g, dir.of ?? store, dir, await level(dir.of ?? store, dir.ref, keep), into)));
    found.forEach((lines, i) => {
      for (const line of lines) {
        its.lines.push({ line, dir: now[i] });
        if (!line.item.folder || (line.held && !into) || (now[i].ref === "" && !line.of.out && line.name === NOTES)) continue;
        const { shop } = line, dir: At = shop && !shop.no ? { ref: "", loc: shop.loc!, name: line.name, of: shop } : { ref: line.item.ref, loc: line.of.out ? "" : below(line.of, line.item.ref), name: line.name, of: now[i].of };
        its.folders.push(dir);
        wave.push(dir);
      }
    });
  }
  its.done = true;
  return its;
}
const ours = (dir: Dir, line: Line) => dir.ref === "" && !line.of.out && line.name === NOTES;

type Counted = Inside & { cards: Set<string>; locs: Set<string> };
type Count = { at: number; files: number; work: Promise<Counted>; value?: Counted };
const counts = new Map<string, Count>(), AGAIN = 60_000;
let free = 3; // folders that are counted at the same time
const waiting: (() => void)[] = [];
async function counted(g: Ground, store: Root, dir: Dir, keep: number): Promise<Counted> {
  if (!free) await new Promise<void>((go) => { waiting.push(go); }); else free--;
  try {
    const { lines, folders, done } = await walk(g, store, dir, { keep }), its: Counted = { backups: 0, others: 0, bytes: 0, cards: new Set(), locs: new Set(folders.map((f) => f.loc)) };
    for (const { line, dir: at } of lines) {
      if (!line.folder) its.bytes = its.bytes === null || line.bytes === null ? null : its.bytes + line.bytes;
      if (line.held) { its.backups++; its.cards.add(line.held.file.card.id); its.no ??= line.held.no.copy ?? line.held.no.move; }
      else if (!line.folder && !ours(at, line)) { if (g.waiting.has(line.loc)) throw new Error(LOOKS); its.others++; }
    }
    return done ? its : { ...its, bytes: null, others: Math.max(1, its.others) };
  } finally { const next = waiting.shift(); if (next) next(); else free++; }
}
function count(g: Ground, store: Root, dir: Dir, anew = false): Count {
  const id = pathTo(store, dir.ref), files = [...g.clouds.values()].reduce((n, its) => n + its.length, 0), was = counts.get(id);
  if (was && !anew && was.files === files && Date.now() - was.at < AGAIN) return was;
  const mine: Count = { at: Date.now(), files, work: counted(g, store, dir, anew ? FRESH : KEEP) };
  mine.work.then((value) => { mine.value = value; }, () => { if (counts.get(id) === mine) counts.delete(id); });
  if (counts.size > 2000) counts.clear();
  counts.set(id, mine);
  return mine;
}

const dropNo = (store: Root, inFile: boolean) => (store.role === "backup" ? TO_PERMANENT : inFile ? WITHIN : "");
const outLine = (path: string, name: string, more: Partial<ExploreEntry> = {}): ExploreEntry => ({ path, name, folder: true, bytes: null, at: null, no: all(OUTSIDE), drop: OUTSIDE, ...more });
const badge = ({ role, shared, name }: Root) => ({ store: { role, shared, name } });
async function folderLine(g: Ground, store: Root, dir: Dir, at: string | undefined, wait: number): Promise<ExploreEntry> {
  if (store.out) return outLine(pathTo(store, dir.ref), dir.name);
  const its = dir.ref ? g.stores.find((s) => s.cloud && s.loc === dir.loc) : store, home = its ?? store, cards = g.homes.get(dir.loc), line = { path: pathTo(store, dir.ref), name: dir.name, folder: true, bytes: null, at: at ?? null };
  const number = count(g, store, dir);
  if (!number.value) await soon(number.work, wait);
  const inside = number.value;
  const no = insideNo(inside, () => [...inside!.cards].some(running), () => (its ? ONLY_COPY.store : store.role === "backup" && cards ? ONLY_COPY.home : g.stores.some((s) => s.cloud && s.loc !== dir.loc && inside!.locs.has(s.loc!)) ? ONLY_COPY.holds : ""));
  // No cloud deletes a folder only while it is empty: what came in meanwhile would go with it.
  if (inside && !inside.backups && !inside.others) no.delete = "클라우드의 빈 폴더는 삭제 불가";
  return { ...line, bytes: inside?.bytes ?? null, ...(its && { store: { role: its.role, shared: its.shared, name: its.name } }), ...(cards && { cards }), inside: inside ? { backups: inside.backups, others: inside.others } : "looks", no, drop: dropNo(home, false) };
}
async function entryOf(g: Ground, line: Line, top: boolean, inFile: boolean, wait: number): Promise<ExploreEntry> {
  const { path, name, folder, bytes, held, of: store, shop } = line, its = { path, name, folder, bytes, at: line.at ?? null };
  if (shop && !shop.no) return folderLine(g, shop, { ref: "", loc: shop.loc!, name }, line.at, wait);
  if (store.out) return folder ? outLine(path, name, { at: its.at, ...(shop && badge(shop)) }) : { ...its, no: all(OUTSIDE) };
  if (held) return { ...its, folder: false, file: held.file, no: running(held.file.card.id) ? all(RUNS) : held.no };
  if (inFile) return { ...its, no: all(WITHIN), ...(folder && { drop: WITHIN }) };
  if (top && name === NOTES) return { ...its, no: all(OURS), ...(folder && { drop: OURS }) };
  if (!folder) return { ...its, no: all(g.waiting.has(line.loc) ? LOOKS : NOT_OURS) };
  return folderLine(g, store, { ref: line.item.ref, loc: below(store, line.item.ref), name }, line.at, wait);
}

// ---- The start ----

let asked = 0;
// Whose they are is not known right after a start. Whether it was asked for now.
export async function accountsTold(g: Ground): Promise<boolean> {
  if (Date.now() - asked <= 60_000 || !g.stores.some((s) => s.cloud && !s.cloud.account && !s.no && !buckets(s))) return false;
  asked = Date.now();
  await soon(accountsHere(), 1500);
  return true;
}
// The same on every PC that is connected with this account. Nothing when it is not known whose it is.
function sameOf(one: Root): string | undefined {
  const { kind, account } = one.cloud!;
  if (buckets(one)) return one.spot;
  return account && [kind, account.toLowerCase(), kind === "dropbox" && createHash("sha256").update(one.drive!.s3!.accessKey).digest("base64url").slice(0, 12)].filter(Boolean).join(" ");
}
export function cloudPlace(g: Ground, store: Root): { top: string; sub: string } {
  const its = groups(g).find((some) => some.includes(store)) ?? [store];
  return { top: filled(its)?.path ?? topPath(its), sub: subOf(store) };
}
export function cloudDrives(g: Ground): ExploreDrive[] {
  return groups(g).map((its) => {
    const one = its.find((s) => !s.no) ?? its[0], { total, free: left } = roomOf(g, one), s3 = one.drive!.s3, same = sameOf(one);
    return { path: filled(its)?.path ?? topPath(its), ...(same && { same }), name: cloudName(one.drive), ...(s3 && !signsIn(s3) && { label: s3.bucket }), cloud: one.cloud!, total, free: left, used: total !== null && left !== null ? total - left : usedIn(g, its), ...(its.every((s) => s.no) && { no: one.no }) };
  });
}
export const roomOf = (g: Ground, { spot }: Root) => { const its = g.spots.get(spot!); return { total: its?.total ?? null, free: its?.total ? its.free : null }; };
export const usedIn = (g: Ground, stores: Root[]) => { const roots = new Set(stores.map((s) => s.path)); return [...g.clouds.values()].flat().reduce((n, held) => (roots.has(held.root) ? n + (held.bytes ?? 0) : n), 0); };
export const whyNot = (drive: Drive) => (ready({ drive }) ? undefined : `${cloudName(drive)} 연결 안 됨`);

// ---- What the explorer asks ----

export const ONLY_SETTINGS = "클라우드 폴더는 설정에서만 저장소로 연결 가능";
// Who may look only at the stores gets those of the account.
async function onlyStores(g: Ground, raw: string): Promise<ExplorePage> {
  const { out: its, path, name, cloud } = wholeOf(g, raw), stores = [...new Map(its!.map((s) => [`${s.role} ${s.loc}`, s])).values()].sort((a, b) => byName.compare(a.name, b.name));
  const entries = await inOrder(stores, async (store): Promise<ExploreEntry> => (store.no
    ? { path: store.path, name: store.name, folder: true, bytes: null, at: null, ...badge(store), no: all(store.no), drop: store.no }
    : folderLine(g, store, { ref: "", loc: store.loc!, name: store.name }, undefined, 400)));
  return { path, name, way: [{ path, name }], up: null, entries, total: entries.length, cloud, make: ONLY_STORES, drop: ONLY_STORES, into: ONLY_STORES };
}

export async function cloudList(g: Ground, body: Body, whole: boolean): Promise<ExplorePage> {
  const raw = text(body.path);
  if (!whole && isAccount(raw) && !raw.includes("|")) return onlyStores(g, raw);
  mayLook(raw, whole);
  const { store, trail, item, inFile } = await reach(g, raw), dir = trail.at(-1)!, top = trail.length === 1, { out } = store;
  if (item) throw new Error("폴더가 아님");
  const word = plain(text(body.word)), eggs = body.eggs === true && !inFile && !out, deep = !eggs && !!word && body.deep === true, fits = ({ name }: Line) => !word || plain(name).includes(word);
  const before = out || !whole ? [] : above(g, store), told = await level(store, dir.ref, body.after ? KEEP : FRESH), here = linesOf(g, store, dir, told, inFile); // the first page is always as it is now
  const inner = eggs || deep ? await walk(g, store, dir, { ms: 8000, most: 2000, into: inFile }) : undefined, tops = new Map(inner?.lines.map(({ line, dir: at }) => [line, at.ref === ""]));
  const lines = eggs ? [...here.filter((one) => one.folder && !(top && one.name === NOTES) && fits(one)).sort(compare("name", false)), ...inner!.lines.flatMap(({ line }) => (line.held && fits(line) ? [{ line, file: line.held.file }] : [])).sort(byEgg).map(({ line }) => line)]
    : (inner ? inner.lines.map(({ line }) => line) : here).filter(fits).sort(compare(sortOf(body.sort), body.down === true));
  const { items, next } = pageOf(lines, body.after), way = [...await before, ...trail.map(({ ref, name }): ExploreStep => ({ path: pathTo(store, ref), name }))];
  return {
    path: way.at(-1)!.path, name: dir.name, way, up: way.at(-2)?.path ?? null, total: lines.length, ...(next && { next }),
    entries: await Promise.all(items.map((line) => entryOf(g, line, tops.get(line) ?? top, inFile, 400))),
    ...(out ? { cloud: store.cloud, ...((note) => note && { note })(noteOf(store, top, told.length)), make: OUTSIDE, drop: OUTSIDE, into: ONLY_SETTINGS } : {
    store: { path: store.path, name: store.name, role: store.role, shared: store.shared, cloud: store.cloud },
    make: !whole ? "권한 없음" : inFile ? WITHIN : "", drop: dropNo(store, inFile), into: top ? "이미 저장소" : "이미 저장소 안에 있는 폴더" }),
  };
}

// Why there can be more than what is seen.
function noteOf({ cloud }: Root, top: boolean, many: number): string {
  const { kind } = cloud!;
  if (many >= MANY) return `항목이 많아 ${MANY}개까지만 표시`;
  return !top || kind === "google" || kind === "onedrive" ? "" : kind === "dropbox" ? "드롭박스 앱 권한이 앱 폴더면 그 폴더부터 표시" : kind === "azure" ? "연결한 컨테이너부터 표시" : "연결한 버킷부터 표시";
}

// One line by its path, looked at anew.
async function lineAt(g: Ground, { raw, store, trail, item }: Here, wait: number): Promise<{ entry: ExploreEntry; line?: Line; dir?: Dir }> {
  const dir = trail.at(-1)!, parent = item ? dir : trail.at(-2);
  if (!parent) return { entry: await folderLine(g, store, dir, undefined, wait), dir };
  const into = !!parent.over, ref = raw.slice(raw.indexOf("|") + 1);
  const line = linesOf(g, store, parent, await level(store, parent.ref, FRESH), into).find((one) => one.path === raw || one.refs.includes(ref));
  if (!line) throw new Error("파일이나 폴더가 없음");
  return { entry: await entryOf(g, line, parent.ref === "", into, wait), line, ...(!item && { dir }) };
}
export async function cloudLook(g: Ground, raw: string, wait = 0, anew = true): Promise<ExploreEntry> {
  const here = await reach(g, raw, anew ? FRESH : KNOWN);
  if (anew && !here.item && !here.inFile && !here.store.out) await count(g, here.store, here.trail.at(-1)!, true).work;
  return (await lineAt(g, here, wait)).entry;
}
export async function cloudUnder(g: Ground, raw: string): Promise<{ files: ExploreEntry[]; others: number }> {
  const { store, trail, item, inFile } = await reach(g, raw, FRESH);
  if (item || inFile || store.out) return { files: [], others: 0 };
  const { lines } = await walk(g, store, trail.at(-1)!, { keep: FRESH }), { others } = await count(g, store, trail.at(-1)!, true).work;
  return { files: await Promise.all(lines.filter(({ line }) => line.held).map(({ line }) => entryOf(g, line, false, false, 0))), others };
}
export async function cloudShelf(g: Ground, raw: string) {
  const { store, trail, inFile } = await reach(g, raw, FRESH), { role, path: root, depot, job, drive } = store, at = trail.at(-1)!;
  if (store.out) return;
  return { role, root, sub: trail.slice(1).map((d) => d.name).join("/"), no: dropNo(store, inFile), ...(depot && { depot }), ...(job && { job }), drive, ...(!drive!.s3 && at.ref && { address: `https://drive.google.com/drive/folders/${at.ref}` }) };
}
export async function cloudFind(g: Ground, held: CloudHeld): Promise<{ path: string; entry?: ExploreEntry }> {
  const lost = new Error("백업 파일이 저장 위치에 없음"), { store, trail, inFile } = await reach(g, held.dir).catch(() => { throw lost; }), dir = trail.at(-1)!;
  const line = linesOf(g, store, dir, await level(store, dir.ref, FRESH), inFile).find((one) => one.held === held || (one.held?.file.place === held.file.place && one.held.file.name === held.file.name));
  if (!line) throw lost;
  return { path: pathTo(store, dir.ref), entry: await entryOf(g, line, trail.length === 1, inFile, 400) };
}
export const cloudFolder = async (g: Ground, held: CloudHeld) => ({ path: (await reach(g, held.dir).then(() => held.dir, () => held.root)) });
// The folder of a card, or its store when nothing was saved in it yet.
export async function cloudHome(g: Ground, root: string, folder: string | undefined): Promise<{ path: string }> {
  const store = g.stores.find((s) => s.cloud && s.path === root);
  if (!store) throw new Error("없는 저장 위치");
  if (store.no) throw new Error(store.no);
  const at = folder ? pathIn(store, folder) : root;
  if (at === root) return { path: root };
  const there = await reach(g, at).then(async ({ trail }) => { if (store.drive!.s3) await level(store, trail.at(-1)!.ref); }).then(() => true, () => false);
  return { path: there ? at : root };
}
export async function cloudAbout(g: Ground, body: Body, whole: boolean): Promise<ExploreAbout> {
  const raw = text(body.path);
  mayLook(raw, whole);
  const here = await reach(g, raw), { store } = here, { entry, line, dir } = await lineAt(g, here, 2000), { total, free: left } = roomOf(g, store);
  const inner = dir && await walk(g, store, dir, { ms: 10_000, most: 20_000, into: here.inFile }), files = inner?.lines.filter(({ line: one, dir: at }) => !one.item.folder && !ours(at, one)) ?? [];
  const parts = files.reduce((n, { line: one }) => n + one.refs.length, 0), sum = files.reduce((n, { line: one }) => n + (one.bytes ?? 0), 0);
  return {
    entry, files: inner?.done ? parts : null, folders: inner?.done ? inner.folders.length : null, bytes: inner ? (inner.done ? sum : null) : line?.bytes ?? null,
    drive: { name: cloudName(store.drive), total, free: left }, cards: entry.cards ?? (entry.file ? [entry.file.card] : store.cards),
  };
}
// The address of one of them in a browser. Nothing is asked of the cloud that would share it.
export async function cloudLink(g: Ground, raw: string, whole: boolean): Promise<string> {
  mayLook(raw, whole);
  const here = await reach(g, raw), { store, trail, item } = here, { s3 } = store.drive!, { ref } = trail.at(-1)!;
  if (!s3 && store.out && !item && /^(~|$)/.test(ref)) return `https://drive.google.com/drive/${ref === SHARED ? "shared-with-me" : ref === DRIVES ? "shared-drives" : "my-drive"}`;
  if (!s3) return googleLink(item?.ref ?? (ref || googleTop(store)), !!item);
  const own = item ? (await lineAt(g, here, 0)).line!.item.ref : ref, key = [s3.prefix, own].filter(Boolean).join("/"); // of a backup in parts: the first
  const url = s3.kind === "onedrive" ? await twice(() => oneLink(s3, key)) : webLink(s3, key, !!item);
  if (!url) throw new Error("URL을 알 수 없음");
  return url;
}
export async function cloudMake(g: Ground, body: Body): Promise<ExploreStep> {
  const raw = text(body.path), name = folderName(body.name);
  const { store, trail, item, inFile } = await reach(g, raw, FRESH), dir = trail.at(-1)!, { s3 } = store.drive!;
  if (store.out) throw new Error(OUTSIDE);
  if (item) throw new Error("폴더가 아님");
  if (inFile) throw new Error(WITHIN);
  if ((await level(store, dir.ref, 0)).some((one) => plain(one.name) === plain(name))) throw new Error("같은 이름이 이미 있음");
  if (!s3) return { path: pathTo(store, (await make(jobOf(store), { name, parents: [dir.ref || googleTop(store)] })).id), name };
  await newFolder(s3, [s3.prefix, `${dir.ref}${name}/`].filter(Boolean).join("/"));
  return { path: pathTo(store, `${dir.ref}${name}/`), name };
}
// A folder of Google Drive outside of the stores, for files that are dropped into it, see explore-put.ts. No folder of a store or a backup in it is ever given.
const ONLY_BACKUPS = "저장소에는 백업 파일만 넣을 수 있음";
export async function cloudInto(g: Ground, raw: string) {
  const { store, trail, item } = await reach(g, raw, FRESH), dir = trail.at(-1)!, job = jobOf(store);
  if (item) throw new Error("폴더가 아님");
  if (!store.out) throw new Error(ONLY_BACKUPS);
  if (store.drive!.s3) throw new Error("PC 폴더와 구글 드라이브에만 가능");
  if (dir.ref === SHARED || dir.ref === DRIVES) throw new Error("안의 폴더를 연 뒤 가능");
  const top = dir.ref || await topId(store), whole = { ...store, out: undefined }, shops = new Set(g.stores.filter((s) => s.cloud && !s.drive!.s3).map(subOf));
  const block = ({ ref, owner }: { ref: string; owner?: string }) => (shops.has(ref) ? ONLY_BACKUPS : owner ? "백업 파일이라 불가" : "");
  const no = store.out.some((s) => !subOf(s)) ? ONLY_BACKUPS : [{ ref: top }, ...trail.slice(1).map(({ ref }) => met.get(metId(store, ref))?.item ?? { ref })].map(block).find(Boolean);
  if (no) throw new Error(no);
  const { capabilities } = await twice(async () => json<{ capabilities?: { canAddChildren?: boolean } }>(await ask(job, `${FILES}/${top}?supportsAllDrives=true&fields=capabilities(canAddChildren)`)));
  if (capabilities?.canAddChildren === false) throw new Error("이 폴더에 넣을 권한 없음");
  return { job, top, block, title: dir.name, where: trail.map((one) => one.name).join(" > "), free: roomOf(g, store).free, inside: (ref: string) => googleLevel(whole, ref) };
}
// A zip there, or the parts of one, to be read from any place in it: see explore-zip.ts.
export async function cloudPack(g: Ground, raw: string, whole: boolean): Promise<Pack> {
  mayLook(raw, whole);
  const here = await reach(g, raw), { store, trail } = here, { line } = await lineAt(g, here, 0), { s3 } = store.drive!, job = jobOf(store), dir = trail.at(-1)!;
  if (!line || !here.item || line.item.folder) throw new Error("폴더를 압축하지 않은 백업이라 열어 보기 불가");
  const stem = line.name.slice(0, -4), its = await level(store, dir.ref), refs = new Set(line.refs);
  const parts = its.filter((one) => !one.folder && (refs.has(one.ref) || (!line.held && line.name.endsWith(".001") && one.name.slice(0, -4) === stem && /\.\d{3}$/.test(one.name)))).sort((a, b) => (a.name < b.name ? -1 : 1));
  return {
    name: line.name, mark: JSON.stringify([store.path, ...parts.map(({ ref, size, at }) => [ref, size, at])]), way: [...store.out || !whole ? [] : await above(g, store), ...trail.map(({ ref, name }) => ({ path: pathTo(store, ref), name }))],
    bits: parts.map(({ ref, size }) => ({ size: size ?? 0, open: (from?: number) => (s3 ? open(s3, [s3.prefix, ref].filter(Boolean).join("/"), from) : openFile(job, ref, from)) })),
    ...(store.out ? { cloud: store.cloud } : { store: { path: store.path, name: store.name, role: store.role, shared: store.shared, cloud: store.cloud } }),
  };
}

// One of two backups that are compared. A folder is gone through by its lists alone: no file in it is read.
export async function cloudSide(g: Ground, raw: string, whole: boolean): Promise<Side> {
  mayLook(raw, whole);
  const here = await reach(g, raw), { entry, line, dir } = await lineAt(g, here, 0);
  if (entry.file?.shape !== "folder" || !dir || !line) {
    if (entry.folder) throw new Error("백업 파일만 비교 가능");
    return { entry, pack: await cloudPack(g, raw, whole) };
  }
  return { entry, walk: async (put, signal) => {
    for (let wave = [{ ref: dir.ref, way: "" }]; wave.length;) {
      signal.throwIfAborted();
      const now = wave.splice(0, 4), found = await Promise.all(now.map(({ ref }) => level(here.store, ref)));
      found.forEach((items, i) => { for (const one of items) if (one.folder) wave.push({ ref: one.ref, way: `${now[i].way}${one.name}/` }); else put(now[i].way + one.name, one.size ?? 0); });
    }
  } };
}
