import { useSyncExternalStore } from "react";
import type { ExploreAbout, ExploreAsk, ExploreEntry, ExplorePage } from "@/lib/explore-types";
import { PAGE } from "@/lib/pages";
import { tr } from "@/i18n";
import { ask } from "../ask";
import { ONLY_LOOK, OWN } from "../me";
import type { Spot } from "./link";

// Folders of the PC that this browser runs on. Somebody chose each of them in the window of the browser, which hands over nothing else of the disks. They are read here and only looked at:
// no name and no content goes to the program, see `at` in me.ts, and the address of the page keeps them behind the "#", see link.ts.
// path: "own:<id>", then the names below it, each after a "/".
type Dir = FileSystemDirectoryHandle & { values: () => AsyncIterable<Dir | FileSystemFileHandle> };
type Handle = Dir & Record<"queryPermission" | "requestPermission", (how: { mode: "read" | "readwrite" }) => Promise<PermissionState>>;
export type Mine = { id: string; name: string; at: number; handle: Handle; ok: boolean }; // ok: the browser lets this page read it now
type Kept = Omit<Mine, "ok">;
const picker = () => (window as { showDirectoryPicker?: (how: { id: string; mode: "read" }) => Promise<Handle> }).showDirectoryPicker;
// Why no folder can be chosen here; empty when one can. Both are needed: a browser that has it, and an address that it trusts.
export const noOwn = () => (picker() ? "" : "chrome" in window && !isSecureContext ? "https나 localhost 주소에서만 가능" : "PC의 크롬이나 엣지에서만 가능");
export const isOwn = (path: string) => path.startsWith(OWN);
export const ownRoot = (path: string) => path.slice(OWN.length).split("/")[0];
const AGAIN = "다시 열기 필요";

// ---- The list, kept in this browser ----

const TABLE = "folders", base = () => new Promise<IDBDatabase>((ok, no) => {
  const asked = indexedDB.open("explorer-own", 1);
  asked.onupgradeneeded = () => asked.result.createObjectStore(TABLE, { keyPath: "id" });
  asked.onsuccess = () => ok(asked.result);
  asked.onerror = () => no(asked.error);
});
async function table<T>(mode: IDBTransactionMode, act: (all: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const open = await base();
  try { return await new Promise<T>((ok, no) => { const asked = act(open.transaction(TABLE, mode).objectStore(TABLE)); asked.onsuccess = () => ok(asked.result); asked.onerror = () => no(asked.error); }); } finally { open.close(); }
}
let all: Mine[] | undefined; // none: still read
const pages = new Set<() => void>(), news = "BroadcastChannel" in window ? new BroadcastChannel("explorer-own") : undefined;
const show = (next: Mine[]) => { all = next; for (const page of pages) page(); };
const allowed = (handle: Handle) => handle.queryPermission({ mode: "read" }).then((its) => its === "granted", () => false);
async function load() {
  const kept = picker() ? await table<Kept[]>("readonly", (its) => its.getAll() as IDBRequest<Kept[]>).catch(() => []) : [];
  show(await Promise.all(kept.sort((a, b) => a.at - b.at).map(async (one) => ({ ...one, ok: await allowed(one.handle) }))));
}
const ready = load();
// Another window of the explorer changed it.
if (news) news.onmessage = () => void load();
export const useOwn = () => useSyncExternalStore((page) => { pages.add(page); return () => { pages.delete(page); }; }, () => all);

// Opens the window of the browser. Nothing comes back when it was closed again.
export async function choose(): Promise<Mine | undefined> {
  const no = noOwn();
  if (no) throw new Error(no);
  let handle: Handle;
  try { handle = await picker()!({ id: "explorer", mode: "read" }); } catch (e) { if ((e as Error).name === "AbortError") return; throw new Error("폴더를 읽을 수 없음", { cause: e }); }
  for (const one of all ?? []) if (await one.handle.isSameEntry(handle)) return reopen(one);
  const kept: Kept = { id: crypto.randomUUID().slice(0, 8), name: handle.name, at: Date.now(), handle }, mine = { ...kept, ok: true };
  await table("readwrite", (its) => its.put(kept)).catch(() => { /* until the page closes */ });
  show([...(all ?? []), mine]);
  news?.postMessage("");
  return mine;
}
// After the browser was closed it asks again, and only when something was pressed.
export async function reopen(one: Mine): Promise<Mine | undefined> {
  if (!one.ok && (await one.handle.requestPermission({ mode: "read" }).catch(() => "denied")) !== "granted") return;
  const mine = { ...one, ok: true };
  show((all ?? []).map((its) => (its.id === one.id ? mine : its)));
  return mine;
}
// The folder itself stays as it is.
export async function forget(id: string) {
  await table("readwrite", (its) => its.delete(id)).catch(() => { /* gone from this page at least */ });
  show((all ?? []).filter((one) => one.id !== id));
  news?.postMessage("");
}
// Whether the page with the chosen folders is shown instead of what is in this one: it is that page, or the folder has to be opened again first.
export const isShut = (spot: Spot, its: Mine[] | undefined) => spot.kind !== "home" && spot.pc === OWN && (spot.kind === "pc" || (!!its && !its.find((one) => one.id === ownRoot(spot.path))?.ok));

// ---- What is in them ----

const no = { move: ONLY_LOOK, copy: ONLY_LOOK, rename: ONLY_LOOK, delete: ONLY_LOOK };
const plain = (text: string) => text.normalize("NFC").toLowerCase(), names = new Intl.Collator("ko", { numeric: true });
type Line = ExploreEntry & { file?: undefined; of?: FileSystemFileHandle }; // of: its size was not read yet
const folderLine = (path: string, name: string): Line => ({ path, name, folder: true, bytes: null, at: null, no });

async function openAt(path: string) {
  await ready;
  const [id, ...below] = path.slice(OWN.length).split("/"), root = all?.find((one) => one.id === id);
  if (!root) throw new Error("파일이나 폴더가 없음");
  const way = [{ path: OWN + id, name: root.name }];
  let handle: Dir = root.handle;
  for (const name of below) { handle = await handle.getDirectoryHandle(name) as Dir; way.push({ path: `${way.at(-1)!.path}/${name}`, name }); }
  return { handle, way };
}
function wrong(e: unknown, path: string): Error {
  const { name } = e as Error;
  if (name === "NotAllowedError") { show((all ?? []).map((one) => (one.id === ownRoot(path) ? { ...one, ok: false } : one))); return new Error(AGAIN, { cause: e }); }
  return new Error(name === "NotFoundError" || name === "TypeMismatchError" ? "파일이나 폴더가 없음" : name === "Error" ? (e as Error).message : "폴더를 읽을 수 없음", { cause: e });
}
const AT_ONCE = 16;
async function measure(lines: Line[]) {
  const left = lines.filter((one) => one.of);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let one = left.pop(); one; one = left.pop()) {
      const { of } = one;
      one.of = undefined;
      try { const { size, lastModified } = await of!.getFile(); one.bytes = size; one.at = new Date(lastModified).toISOString(); } catch { /* not known: another program has it, or it just went */ }
    }
  }));
}
const MOST = 2000, LONG = 8000; // found in all folders below, as the program does it
async function linesIn(handle: Dir, path: string, word: string, deep: boolean) {
  const lines: Line[] = [], until = Date.now() + LONG, next: [Dir, string][] = [[handle, path]];
  for (let at = next.shift(); at && lines.length < MOST && Date.now() < until; at = deep ? next.shift() : undefined) {
    const [folder, top] = at;
    try {
      for await (const one of folder.values()) {
        const its = `${top}/${one.name}`;
        if (deep && one.kind === "directory") next.push([one, its]);
        if (word && !plain(one.name).includes(word)) continue;
        lines.push(one.kind === "directory" ? folderLine(its, one.name) : { path: its, name: one.name, folder: false, bytes: null, at: null, no, of: one });
        if (deep && lines.length >= MOST) break;
      }
    } catch (e) { if (folder === handle) throw e; /* one below that cannot be read is left out */ }
  }
  return lines;
}
// Folders first. Only what is shown is measured, unless that makes the order.
const lists = new Map<string, Line[]>();
async function read({ path, after, sort = "name", down = false, word = "", deep = false }: ExploreAsk): Promise<ExplorePage> {
  try {
    const { handle, way } = await openAt(path), look = plain(word.trim()), key = JSON.stringify([path, sort, down, look, deep]), from = Number(after) || 0;
    let lines = from ? lists.get(key) : undefined;
    if (!lines) {
      lines = await linesIn(handle, path, look, !!look && deep);
      if (sort === "at" || sort === "bytes") await measure(lines);
      const by = (a: Line, b: Line) => (sort === "at" ? Date.parse(a.at ?? "") - Date.parse(b.at ?? "") || 0 : sort === "bytes" ? (a.bytes ?? 0) - (b.bytes ?? 0) : 0) || names.compare(a.name, b.name);
      lines.sort((a, b) => Number(b.folder) - Number(a.folder) || (down ? by(b, a) : by(a, b)));
      lists.delete(key);
      lists.set(key, lines);
      if (lists.size > 8) lists.delete(lists.keys().next().value!);
    }
    const some = lines.slice(from, from + PAGE), end = from + some.length;
    await measure(some);
    return {
      path, name: way.at(-1)!.name, way, up: way.at(-2)?.path ?? null, total: lines.length, ...(end < lines.length && { next: String(end) }), make: ONLY_LOOK, drop: ONLY_LOOK, into: ONLY_LOOK,
      entries: some.map(({ path, name, folder, bytes, at }) => ({ path, name, folder, bytes, at, no })),
    };
  } catch (e) { throw wrong(e, path); }
}
const COUNTS = 15_000; // ms
async function tell(path: string): Promise<ExploreAbout> {
  try {
    const cut = path.lastIndexOf("/"), name = path.slice(cut + 1), none = { files: null, folders: null, cards: [] };
    const top = cut < 0 ? undefined : await openAt(path.slice(0, cut)), file = await top?.handle.getFileHandle(name).catch(() => undefined);
    if (file) { const line: Line = { path, name, folder: false, bytes: null, at: null, no, of: file }; await measure([line]); return { ...none, entry: { path, name, folder: false, bytes: line.bytes, at: line.at, no }, bytes: line.bytes }; }
    const { handle, way } = await openAt(path), entry = folderLine(path, way.at(-1)!.name), until = Date.now() + COUNTS;
    let files = 0, folders = 0, bytes = 0;
    const next: Dir[] = [handle];
    for (let at = next.shift(); at; at = next.shift()) {
      if (Date.now() > until) return { ...none, entry, bytes: null };
      const lines = await linesIn(at, "", "", false);
      for (const one of lines) if (one.folder) next.push(await at.getDirectoryHandle(one.name) as Dir);
      await measure(lines);
      for (const one of lines) if (one.folder) folders++; else { files++; bytes += one.bytes ?? 0; }
    }
    return { entry, files, folders, bytes, cards: [] };
  } catch (e) { throw wrong(e, path); }
}

// The two questions that can be asked of such a folder as of every other one.
export const listOf = (pc: string, body: ExploreAsk) => (pc === OWN ? read(body) : ask<ExplorePage>("/api/explore/list", "POST", body, pc).then(called));
// What stands in Google Drive beside the files of an account has no name of its own there.
const called = (page: ExplorePage): ExplorePage => {
  const say = <T extends { path: string; name: string }>(one: T): T => (/^cloud:@[^|]*\|~/.test(one.path) ? { ...one, name: tr(one.name) } : one);
  return page.cloud || page.way.some((one) => one.path.includes("|~")) ? { ...say(page), entries: page.entries.map(say), way: page.way.map(say) } : page;
};
export const aboutOf = (pc: string, path: string) => (pc === OWN ? tell(path) : ask<ExploreAbout>("/api/explore/about", "POST", { path }, pc));
