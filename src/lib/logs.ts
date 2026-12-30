import fs from "node:fs/promises";
import path from "node:path";
import { logDir, today } from "./log";
import { dayOf, inOrder, LOG_NAME, type LogFile } from "./logs-files";

// Reads the log files for the page, a piece at a time, up or down from any place: however many years there are, only what is looked at is read.
// An entry begins with its time at the start of a line; the lines after it that do not are a part of it.
export type Place = { file: string; at: number }; // at: byte in the file, where an entry begins
export type Entry = Place & { text: string };
export type Wanted = { errors: boolean; find: string };
export type Piece = { entries: Entry[]; up: Place | null; down: Place | null; end: boolean; size: number }; // up: goes on from there, or null at the very first; end: nothing newer for now; size: of the whole log

const CHUNK = 256 * 1024; // bytes read at once
const MOST = { entries: 1000, letters: 1024 * 1024, bytes: 16 * 1024 * 1024 }; // of one answer, and how far one request looks for what is wanted
const BEGIN = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} /gm;

export async function files(): Promise<LogFile[]> {
  const names = await fs.readdir(logDir).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return []; throw new Error(`로그 폴더를 읽을 수 없음. (${e.code})`); });
  const all = await Promise.all(names.filter((name) => LOG_NAME.test(name)).map(async (name) => ({ name, size: await fs.stat(path.join(logDir, name)).then((s) => s.size, () => -1) })));
  return all.filter((f) => f.size >= 0).sort((a, b) => inOrder(a.name, b.name));
}

async function bytes(name: string, from: number, to: number) {
  const file = await fs.open(path.join(logDir, name)).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return null; throw new Error(`로그를 읽을 수 없음. (${e.code})`); });
  if (!file) return Buffer.alloc(0); // deleted meanwhile
  try {
    const all = Buffer.alloc(Math.max(0, to - from));
    let read = 0;
    while (read < all.length) { const { bytesRead } = await file.read(all, read, all.length - read, from + read); if (!bytesRead) break; read += bytesRead; }
    return all.subarray(0, read);
  } finally {
    await file.close();
  }
}

// One letter for each byte, so that the places are those in the file.
const begins = (all: Buffer) => [...all.toString("latin1").matchAll(BEGIN)].map((m) => m.index);
function entries(file: string, all: Buffer, from: number): Entry[] {
  const at = begins(all);
  if (at[0] !== 0 && all.length) at.unshift(0);
  return at.map((begin, i) => ({ file, at: from + begin, text: all.subarray(begin, at[i + 1]).toString("utf8").replace(/\r?\n$/, "") }));
}
const isWanted = ({ errors, find }: Wanted) => {
  const word = find.toLowerCase();
  return ({ text }: Entry) => (!errors || text.slice(24, 29) === "error") && (!word || text.toLowerCase().includes(word));
};

const sum = (list: LogFile[]) => list.reduce((all, f) => all + f.size, 0);

// What was written last can still be without its end.
async function whole(file: LogFile) {
  for (let from = Math.max(0, file.size - CHUNK); ; from = Math.max(0, from - CHUNK)) {
    const last = (await bytes(file.name, from, file.size)).lastIndexOf(10);
    if (last >= 0 || !from) return from + last + 1;
  }
}

// The entries before a place, or the last ones there are.
export async function above(place: Place | null, wanted: Wanted): Promise<Piece> {
  const list = await files(), fits = isWanted(wanted), found: Entry[] = [];
  let i = place ? list.findLastIndex((f) => inOrder(f.name, place.file) <= 0) : list.length - 1;
  let at = i < 0 ? 0 : place?.file === list[i].name ? Math.min(place.at, list[i].size) : i === list.length - 1 ? await whole(list[i]) : list[i].size;
  const down = place ?? (i < 0 ? null : { file: list[i].name, at });
  let letters = 0, looked = 0;
  while (i >= 0 && found.length < MOST.entries && letters < MOST.letters && looked < MOST.bytes) {
    if (at <= 0) { if (--i >= 0) at = list[i].size; continue; }
    let from = at, all: Buffer, cut: number;
    do {
      from = Math.max(0, from - CHUNK);
      all = await bytes(list[i].name, from, at);
      cut = from ? begins(all).find((n) => n > 0) ?? -1 : 0;
    } while (cut < 0);
    looked += all.length;
    const these = entries(list[i].name, all.subarray(cut), from + cut);
    at = from + cut;
    for (const one of these.reverse()) {
      if (!fits(one)) continue;
      found.push(one);
      letters += one.text.length;
      if (found.length >= MOST.entries || letters >= MOST.letters) { at = one.at; break; }
    }
  }
  while (i > 0 && at <= 0) at = list[--i].size;
  return { entries: found.reverse(), up: i < 0 || at <= 0 ? null : { file: list[i].name, at }, down, end: !place, size: sum(list) };
}

// The entries from a place on.
export async function below(place: Place, wanted: Wanted): Promise<Piece> {
  const list = await files(), fits = isWanted(wanted), found: Entry[] = [];
  let i = list.findIndex((f) => inOrder(f.name, place.file) >= 0), end = i < 0, down = place, letters = 0, looked = 0;
  let at = i >= 0 && list[i].name === place.file ? place.at : 0;
  while (!end && found.length < MOST.entries && letters < MOST.letters && looked < MOST.bytes) {
    const { name, size } = list[i], last = i === list.length - 1;
    if (at >= size) {
      if (last) { end = true; break; }
      i++; at = 0; down = { file: list[i].name, at };
      continue;
    }
    let to = at, all: Buffer, cut: number;
    do {
      to = Math.min(size, to + CHUNK);
      all = await bytes(name, at, to);
      cut = to < size ? begins(all).findLast((n) => n > 0) ?? 0 : last ? all.lastIndexOf(10) + 1 : all.length;
    } while (!cut && to < size);
    if (!cut) { if (last) { end = true; break; } at = size; continue; }
    looked += cut;
    const next = at + cut;
    let full = false;
    for (const one of entries(name, all.subarray(0, cut), at)) {
      if (full) { at = one.at; break; }
      if (fits(one)) { found.push(one); letters += one.text.length; full = found.length >= MOST.entries || letters >= MOST.letters; }
      at = next;
    }
    down = { file: name, at };
  }
  return { entries: found, up: place, down, end, size: sum(list) };
}

// Deletes the oldest ones, up to a file and with it. Nothing but the files of the log, and none of today.
export async function clear(upTo: string) {
  if (!LOG_NAME.test(upTo) || dayOf(upTo) >= today()) throw new Error("오늘 로그는 지울 수 없음");
  const gone: LogFile[] = [];
  let left = 0;
  for (const file of await files()) {
    if (inOrder(file.name, upTo) > 0) break;
    await fs.rm(path.join(logDir, file.name)).then(() => { gone.push(file); }, (e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") { left++; console.error("log file not deleted", e); } });
  }
  return { gone, left };
}
