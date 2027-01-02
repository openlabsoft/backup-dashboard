import { Readable } from "node:stream";
import { crc32 } from "node:zlib";
import { check } from "./cancel";
import { isChanged, type Link, LIST, NEEDED, neededBy, needsAt, NO_MOVE, NOTE, readList } from "./chain";
import { judged, linksOf } from "./chain-log";
import { namesAt, soundOf } from "./chain-zip";
import { type Bit, type Located, locate } from "./download";
import { foldersOf } from "./folder-history";
import { given, NoKey, plainOf } from "./lock";
import { only, placesOf } from "./places";
import type { Job } from "./types";
import { BROKEN_ZIP, indexOf, isShelf, openZip, type Packed, readOne, type Shelf, type Zip } from "./zip-index";

// Reads a backup that holds only what changed together with the earlier ones that it needs, as the folder that it stands for.
export const plainName = (name: string) => name.replace(/\.changed(?=-\d{8}-\d{6})/, "").replace(/\.zip(\.age)?$/, "");
const bitsOf = (found: Located) => found.files.flatMap(({ bit }) => bit ?? []);

// What the program wrote at the end of the zip. bits: without a password.
async function idOf(bits: Bit[]): Promise<string> {
  const parts: Buffer[] = [];
  let long = NOTE.length + 16;
  for (const bit of bits.toReversed()) { // it can lie over the end of a part
    if (!long) break;
    const some = Math.min(long, bit.size), mine: Buffer[] = [];
    for await (const part of await bit.open(bit.size - some)) mine.push(part as Buffer);
    parts.unshift(...mine);
    long -= some;
  }
  const text = Buffer.concat(parts).toString("latin1");
  return text.startsWith(NOTE) ? text.slice(NOTE.length) : "";
}

type Source = { name: string; zip: Zip; files: Map<string, Packed> };
// mark: another one for every file.
const markOf = (found: Located) => { const bits = bitsOf(found); return `${found.id ?? bits[0]?.at} ${found.name} ${bits.reduce((n, b) => n + b.size, 0)}`; };
async function open(name: string, mark: string, bits: Bit[]): Promise<Source> {
  const { top } = await indexOf(mark, bits), files = new Map<string, Packed>();
  const into = (shelf: Shelf, at: string) => { for (const [name, one] of shelf.in) if (isShelf(one)) into(one, `${at}${name}/`); else files.set(at + name, one); };
  into(top, "");
  return { name, zip: await openZip(bits), files };
}

// Checked while it is read: a file is never given out as whole when it is not.
async function* checked(source: Source, file: Packed, from: number, broken: () => void) {
  let sum = 0, done = 0;
  const fail = (e?: unknown): never => {
    const why = source.zip.parts.wrong;
    if (why) throw why; // it could not be read, which is not the fault of the zip
    if (e && (e as NodeJS.ErrnoException).code && !/^Z_/.test((e as NodeJS.ErrnoException).code!)) throw e;
    broken();
    throw new Error(`${BROKEN_ZIP}: ${source.name}`);
  };
  const stream = await readOne(source.zip, file).catch(fail);
  try {
    for await (const part of stream as AsyncIterable<Buffer>) {
      check();
      sum = crc32(part, sum);
      const left = from - done;
      done += part.length;
      if (left < part.length) yield left > 0 ? part.subarray(left) : part;
    }
  } catch (e) { fail(e); } finally { stream.destroy(); }
  if (done !== file.size || sum !== file.crc) fail();
}

async function listOf(own: Source, broken: () => void) {
  const list = own.files.get(LIST), text: Buffer[] = [];
  if (!list) throw new Error(`${BROKEN_ZIP}: ${own.name}`);
  for await (const part of checked(own, list, 0, broken)) text.push(part);
  return readList(Buffer.concat(text).toString());
}
// All files of that day, of a zip that holds only what changed. Nothing else has to be there for it.
export const dayIn = async (name: string, mark: string, bits: Bit[]) => (await listOf(await open(name, mark, bits), () => {})).items;

// job: of one place. Any other backup is given back as it is, without its password.
export async function wholeOf(job: Job, found: Located): Promise<Located> {
  if (found.folder || !isChanged(found.name)) return plainOf(found, job.id);
  const bad = (name: string) => () => void judged(job.id, name, true); // by the name that it has there
  const own = await open(found.name, markOf(found), bitsOf(await plainOf(found, job.id))), { id, needs, items } = await listOf(own, bad(found.name));
  const sources = new Map([[id, own]]), links = await linksOf(job.id);
  let there: string[] | undefined;
  for (const need of needs) {
    check();
    // By its id. What it is called only says where to look first.
    const known = links.find((l) => l.id === need.id)?.names ?? [];
    there ??= (await Promise.all((job.depot?.previous?.length ? foldersOf(job) : [job]).map(namesAt))).flat();
    for (const name of [...there.filter((n) => known.includes(n)), ...known.length ? [] : there]) {
      const one = await locate(job, name);
      if (!one || one.folder) continue;
      const bits = bitsOf(await plainOf(one, job.id));
      if (await idOf(bits) !== need.id) continue;
      sources.set(need.id, await open(one.name, markOf(one), bits));
      break;
    }
    if (!sources.has(need.id)) throw new Error(`앞의 백업 파일이 없어 복원 불가: ${known[0] ?? need.at}`);
  }
  const order = new Map([...sources.keys()].map((one, i) => [one, i])), files: { name: string; bit?: Bit; way: [number, number] }[] = [];
  for (const { path, folder, need, size, mtime, crc } of items) {
    if (folder) { files.push({ name: `${path}/`, way: [-1, 0] }); continue; }
    const source = sources.get(need)!, file = source.files.get(path);
    if (!file || file.size !== size || file.crc !== crc) { bad(source.name)(); throw new Error(`${BROKEN_ZIP}: ${source.name}`); }
    files.push({ name: path, way: [order.get(need)!, file.from], bit: { size, ...(mtime > 0 && { made: mtime }), open: async (from = 0) => Readable.from(checked(source, file, from, bad(source.name)), { objectMode: false }) } });
  }
  files.sort((a, b) => a.way[0] - b.way[0] || a.way[1] - b.way[1]); // as they lie there: read from the front to the end
  return { id: found.id, name: plainName(found.name), folder: true, files: files.map(({ name, bit }) => ({ name, bit })) };
}

// To be handed out. With a password that nobody here knows it goes as it is, for it can be opened elsewhere.
export const handed = (job: Job, found: Located) => (isChanged(found.name) ? wholeOf(job, found).catch((e) => { if (e instanceof NoKey) return found; throw e; }) : given(found, job.id));

// Before one is taken away or carried somewhere else. job: of one place.
export async function mayGo(job: Job, name: string, move = false) {
  const links = await linksOf(job.id);
  if (!links.length) return;
  const n = neededBy(name, (await Promise.all((job.depot?.previous?.length ? foldersOf(job) : [job]).map(namesAt))).flat(), links).length;
  if (n) throw new Error(NEEDED(n, move));
}
export const mayCarry = (name: string) => { if (isChanged(name)) throw new Error(NO_MOVE); };

// For the card: which days cannot be restored at a place, as something they need is gone or broken. last: the newest one that can be.
export type ChainView = { places: { id: string; lost: { name: string; at: string }[]; missing: string[]; last?: string }[] };
const dayOf = (name: string, links: Link[]) => links.find((l) => l.names.includes(name))?.at ?? madeIn(name);
const madeIn = (name: string) => { const [, y, m, d, h, n, s] = /(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(?=\D*$)/.exec(name) ?? []; return y ? new Date(+y, +m - 1, +d, +h, +n, +s).toISOString() : ""; };
export async function chainView(job: Job): Promise<ChainView> {
  const links = await linksOf(job.id), places: ChainView["places"] = [];
  for (const place of links.length ? placesOf(job).filter((p) => !p.placeOff) : []) {
    const mine = only(job, place), all = await Promise.all((mine.depot?.previous?.length ? foldersOf(mine) : [mine]).map(async (at) => { const names = await namesAt(at); return { names, sound: await soundOf(at, names, links) }; }));
    const sound = new Set(all.flatMap((one) => [...one.sound])), lost: { name: string; at: string }[] = [], missing = new Set<string>();
    let last = "";
    for (const name of all.flatMap((one) => one.names)) {
      const needs = sound.has(name) ? needsAt(name, sound, links) : { lost: [name] }, at = dayOf(name, links);
      if (needs?.lost.length) { lost.push({ name, at }); for (const one of needs.lost) missing.add(one); } else if (needs && at > last) last = at;
    }
    places.push({ id: place.id, lost: lost.sort((a, b) => (a.at < b.at ? 1 : -1)), missing: [...missing].sort(), ...(last && { last }) });
  }
  return { places };
}
