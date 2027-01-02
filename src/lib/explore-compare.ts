import { createReadStream, type Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { crc32 } from "node:zlib";
import { isChanged } from "./chain";
import { dayIn } from "./chain-read";
import { inOrder } from "./disk-files";
import { type Side, sideAt } from "./explore";
import { plain } from "./explore-lines";
import type { Compared, CompareKind, CompareLine, CompareSum } from "./explore-types";
import { TOLD } from "./extra";
import { isDatabase } from "./held";
import { text } from "./validate";
import { type Index, indexOf, isShelf, type Shelf } from "./zip-index";

// What is different in two backups: which files came, changed and went. They are only looked at. Of a zip its list is enough, which has a checksum of every file; of a folder the sizes and dates, and the files themselves only where those leave it open.
type Body = Record<string, unknown>;
// at: none in a cloud, where the date tells when it was sent. crc: of a zip; file: where it can be read.
type One = { size: number; at?: number; crc?: number; file?: string };
type All = { files: Map<string, One>; shut: string[]; left: number }; // shut: folders that could not be read; left: names that are not shown, see zip-index.ts
type Row = { way: string; kind: CompareKind; before?: One; after?: One; by?: "date" };
type Work = { asked: number; at: number; seen: number; stop: AbortController; done?: { rows: Row[]; told: Omit<Compared, "lines" | "total" | "next">; orders: Map<string, Row[]> }; wrong?: Error; end: Promise<void> };

const PAGE = 200, WAIT = 2500, LEFT = 30_000, KEEP = 10 * 60_000, WORKS = 3, MOST = 1_500_000;
const READ = 256 * 1024 * 1024, SLACK = 2000; // bytes that are read in files of one comparing; ms that the dates of a zip are off
const DUMP = "데이터베이스 백업은 통째로 한 파일이라 비교 불가", MANY = "파일이 너무 많아 비교 불가";
const breathe = () => new Promise((go) => setImmediate(go));

async function ofZip({ top, left }: Index, work: Work): Promise<All> {
  const files: All["files"] = new Map(), wave: [string, Shelf][] = [["", top]];
  for (let now = wave.pop(); now; now = wave.pop()) for (const [name, its] of now[1].in) {
    const way = now[0] + name;
    if (isShelf(its)) { wave.push([`${way}/`, its]); continue; }
    files.set(way, { size: its.size, at: its.at, ...((its.crc || !its.no) && { crc: its.crc }) }); // some ways to lock a zip leave the checksum out
    if (++work.seen % 20_000 === 0) { await breathe(); work.stop.signal.throwIfAborted(); }
  }
  return { files, shut: [], left };
}
// One that holds only what changed: as the whole folder that it stands for.
async function ofDay(name: string, { mark, bits }: NonNullable<Side["pack"]>, work: Work): Promise<All> {
  const files: All["files"] = new Map();
  for (const { path, folder, size, mtime, crc } of await dayIn(name, mark, bits)) if (!folder) files.set(path, { size, crc, ...(mtime > 0 && { at: mtime }) });
  work.seen += files.size;
  return { files, shut: [], left: 0 };
}
async function ofFolder(top: string, work: Work): Promise<All> {
  const its: All = { files: new Map(), shut: [], left: 0 }, wave = [""];
  while (wave.length) {
    await inOrder(wave.splice(0, 16), async (dir) => {
      let all: Dirent[];
      try { all = await fs.readdir(path.join(top, dir), { withFileTypes: true }); } catch (e) { if (!dir) throw e; its.shut.push(dir); return; }
      for (let i = 0; i < all.length; i += 32) await Promise.all(all.slice(i, i + 32).map(async (one) => {
        const way = dir + one.name, file = path.join(top, way);
        if (one.isDirectory()) { wave.push(`${way}/`); return; }
        const s = await fs.lstat(file).catch(() => null);
        if (s) its.files.set(way, { size: s.size, at: s.mtimeMs, ...(s.isFile() && { file }) }); else its.shut.push(way);
      }));
    });
    work.seen = its.files.size;
    work.stop.signal.throwIfAborted();
    if (its.files.size > MOST) throw new Error(MANY);
  }
  return its;
}
async function ofCloud(side: Side & { walk: NonNullable<Side["walk"]> }, work: Work): Promise<All> {
  const files: All["files"] = new Map(), from = work.seen;
  await side.walk((way, size) => { files.set(way, { size }); work.seen = from + files.size; if (files.size > MOST) throw new Error(MANY); }, work.stop.signal);
  return { files, shut: [], left: 0 };
}
async function allOf(side: Side, work: Work): Promise<All> {
  const all = side.pack && isChanged(side.entry.name) ? await ofDay(side.entry.name, side.pack, work) : side.pack ? await ofZip(await indexOf(side.pack.mark, side.pack.bits), work) : side.folder ? await ofFolder(side.folder, work) : await ofCloud(side as Parameters<typeof ofCloud>[0], work);
  all.files.delete(TOLD); // it is written by the dashboard
  return all;
}

// The same checksum as in a zip. None when it cannot be read.
async function sumOf(one: One, room: { left: number }, signal: AbortSignal) {
  if (one.crc !== undefined) return one.crc;
  if (!one.file || one.size > room.left) return;
  room.left -= one.size;
  let sum = 0;
  try { for await (const some of createReadStream(one.file, { signal })) sum = crc32(some as Buffer, sum); } catch { signal.throwIfAborted(); return; }
  return sum;
}
async function differ(a: One, b: One, room: { left: number }, signal: AbortSignal): Promise<"" | "yes" | "date"> {
  if (a.size !== b.size) return "yes";
  if (a.crc !== undefined && b.crc !== undefined) return a.crc === b.crc ? "" : "yes";
  if (a.at === undefined || b.at === undefined || Math.abs(a.at - b.at) <= SLACK) return "";
  const one = await sumOf(a, room, signal), two = one === undefined ? undefined : await sumOf(b, room, signal);
  return two === undefined ? "date" : one === two ? "" : "yes";
}

const sum = (): CompareSum => ({ files: 0, bytes: 0 });
async function compare(body: Body, whole: boolean, work: Work) {
  const [old, now] = await Promise.all([sideAt(text(body.old), whole), sideAt(text(body.now), whole)]);
  for (const { entry: { file } } of [old, now]) if (file && isDatabase(file.card.type)) throw new Error(DUMP);
  // One after the other: both can be big.
  const which = (word: string) => (e: Error) => { work.stop.signal.throwIfAborted(); throw new Error(`${word}: ${e.message}`); };
  const before = await allOf(old, work).catch(which("이전 백업")), after = await allOf(now, work).catch(which("새 백업")), { signal } = work.stop, room = { left: READ };
  const shut = [...new Set([...before.shut, ...after.shut])], hidden = (way: string) => shut.some((one) => (one.endsWith("/") ? way.startsWith(one) : way === one));
  const rows: Row[] = [], sums = { added: sum(), changed: sum(), gone: sum(), same: sum() };
  const put = (row: Row) => { rows.push(row); const its = sums[row.kind]; its.files++; its.bytes += (row.after?.size ?? 0) - (row.before?.size ?? 0); };
  let n = 0;
  for (const [way, one] of after.files) {
    if (++n % 20_000 === 0) { await breathe(); signal.throwIfAborted(); }
    if (shut.length && hidden(way)) continue;
    const was = before.files.get(way), how = was && await differ(was, one, room, signal);
    if (!was) put({ way, kind: "added", after: one });
    else if (how) put({ way, kind: "changed", before: was, after: one, ...(how === "date" && { by: "date" }) });
    else { sums.same.files++; sums.same.bytes += one.size; }
  }
  for (const [way, one] of before.files) {
    if (++n % 20_000 === 0) { await breathe(); signal.throwIfAborted(); }
    if (!after.files.has(way) && !(shut.length && hidden(way))) put({ way, kind: "gone", before: one });
  }
  const told = ({ entry }: Side, { files }: All) => ({ entry, files: files.size, bytes: [...files.values()].reduce((all, one) => all + one.size, 0) });
  return { rows, orders: new Map<string, Row[]>(), told: { old: told(old, before), now: told(now, after), sums, ...(shut.length && { shut: shut.length }), ...((old.walk || now.walk) && { sizes: true as const }) } };
}

// It can take longer than somebody waits for one answer: what is asked again goes on with the same work.
const works = new Map<string, Work>();
function tidy() {
  for (const [id, one] of works) if (!one.done && !one.wrong ? Date.now() - one.asked > LEFT : Date.now() - one.asked > KEEP) { one.stop.abort(); works.delete(id); }
  for (const [id, one] of [...works].filter((it) => it[1].done).slice(0, -WORKS)) { one.stop.abort(); works.delete(id); }
}
function workOf(body: Body, whole: boolean) {
  const id = JSON.stringify([body.old, body.now, whole]), was = works.get(id);
  if (was) return { id, work: was };
  const work: Work = { asked: Date.now(), at: Date.now(), seen: 0, stop: new AbortController(), end: Promise.resolve() };
  work.end = compare(body, whole, work).then((done) => { work.done = done; }, (e: Error) => { work.wrong = e; });
  works.set(id, work);
  const timer = setInterval(() => { tidy(); if (!works.has(id)) clearInterval(timer); }, 5000);
  timer.unref();
  return { id, work };
}

const KINDS: readonly unknown[] = ["added", "changed", "gone"] satisfies CompareKind[];
const grown = ({ before, after }: Row) => Math.abs((after?.size ?? 0) - (before?.size ?? 0)), byWay = (a: Row, b: Row) => (a.way < b.way ? -1 : 1);
export async function compareTwo(body: Body, whole: boolean): Promise<Compared | { seen: number }> {
  if (typeof body.old !== "string" || typeof body.now !== "string" || !body.old || !body.now) throw new Error("백업 파일 두 개 선택 필요");
  if (body.old === body.now) throw new Error("서로 다른 백업 파일 선택 필요");
  const { id, work } = workOf(body, whole);
  work.asked = Date.now();
  await Promise.race([work.end, new Promise((done) => { setTimeout(done, WAIT).unref(); })]);
  work.asked = Date.now();
  if (work.wrong) { works.delete(id); throw work.wrong; }
  if (!work.done) return { seen: work.seen };
  works.delete(id); // the last one asked for is the last one to go
  works.set(id, work);
  tidy();
  const { rows, orders, told } = work.done, kind = KINDS.includes(body.kind) ? body.kind as CompareKind : undefined, size = body.sort === "size", word = plain(text(body.word)), order = `${kind ?? ""} ${size} ${word}`;
  let all = orders.get(order);
  if (!all) {
    all = rows.filter((one) => (!kind || one.kind === kind) && (!word || plain(one.way).includes(word))).sort(size ? (a, b) => grown(b) - grown(a) || byWay(a, b) : byWay);
    if (orders.size >= 6) orders.delete(orders.keys().next().value!);
    orders.set(order, all);
  }
  const from = Number.isSafeInteger(body.after) && (body.after as number) > 0 ? body.after as number : 0, to = from + PAGE;
  const date = (one?: One) => (one?.at === undefined ? undefined : new Date(one.at).toISOString());
  const lines = all.slice(from, to).map(({ way, kind, before, after, by }): CompareLine => ({ way, kind, ...(before && { before: { bytes: before.size, at: date(before) } }), ...(after && { after: { bytes: after.size, at: date(after) } }), ...(by && { by }) }));
  return { ...told, lines, total: all.length, ...(to < all.length && { next: to }) };
}
