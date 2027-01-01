import { Readable } from "node:stream";
import yauzl from "yauzl";
import type { Bit } from "./download";

// What is in a zip, told by the list at its end alone: nothing is unpacked for it. One file is read from where it lies in the zip, however big that is, also in a cloud or in several parts.
export type Packed = { size: number; packed: number; at: number; crc: number; from: number; how: number; no?: string }; // packed: its size in the zip; from: where it begins there; no: why it cannot be taken out
export type Shelf = { in: Map<string, Shelf | Packed>; files: number; folders: number; size: number }; // a folder. The sums are of all below it
export type Index = { top: Shelf; left: number }; // left: how many were left out, as their names lead out of the folder they are unpacked to
export const isShelf = (one: Shelf | Packed): one is Shelf => "in" in one;

const BROKEN = "압축 파일이 깨짐", MOST = 1_500_000, DEEP = 200;
const PIECE = 2 * 1024 * 1024, PIECES = 6; // read at once, and how many of them are kept

class Parts extends yauzl.RandomAccessReader {
  wrong?: Error; // what went wrong with reading, which is not the fault of the zip
  private kept = new Map<number, Promise<Buffer>>();
  private reads = 0;
  constructor(private bits: Bit[], private size: number) { super(); }
  // As it lies there, over the ends of the parts. Only what is asked for is read.
  private async *flow(start: number, end: number) {
    let at = 0;
    for (const bit of this.bits) {
      const from = Math.max(0, start - at), to = Math.min(bit.size, end - at);
      at += bit.size;
      if (from >= to) continue;
      let left = to - from;
      const stream = await bit.open(from);
      try {
        for await (const chunk of stream as AsyncIterable<Buffer>) {
          yield chunk.length > left ? chunk.subarray(0, left) : chunk;
          if ((left -= chunk.length) <= 0) break;
        }
      } catch (e) { this.wrong = e as Error; throw e; } finally { stream.destroy(); }
      if (left > 0) throw new Error(BROKEN);
    }
  }
  private piece(nth: number) {
    const was = this.kept.get(nth);
    if (was) return was;
    const mine = (async () => { const all: Buffer[] = []; for await (const one of this.flow(nth * PIECE, Math.min(this.size, (nth + 1) * PIECE))) all.push(one); return Buffer.concat(all); })();
    mine.catch(() => this.kept.delete(nth));
    if (this.kept.size >= PIECES) this.kept.delete(this.kept.keys().next().value!);
    this.kept.set(nth, mine);
    return mine;
  }
  private async *small(start: number, end: number) {
    for (let at = start; at < end;) {
      const nth = Math.floor(at / PIECE), piece = await this.piece(nth), some = piece.subarray(at - nth * PIECE, end - nth * PIECE);
      if (!some.length) throw new Error(BROKEN);
      yield some;
      at += some.length;
    }
  }
  override _readStreamForRange(start: number, end: number) { return Readable.from(end - start > PIECE ? this.flow(start, end) : this.small(start, end), { objectMode: false }); }
  override read(into: Buffer, offset: number, length: number, position: number, done: (error: Error | null, read?: number) => void) {
    void (async () => {
      let n = 0;
      for await (const some of this.small(position, Math.min(this.size, position + length))) n += some.copy(into, offset + n);
      if (++this.reads % 2000 === 0) await new Promise((go) => setImmediate(go)); // a long list leaves time for others
      return n;
    })().then((n) => done(null, n), (e: Error) => done((this.wrong ??= e.message === BROKEN ? undefined : e) ?? e));
  }
}

export type Zip = { zip: yauzl.ZipFile; parts: Parts };
export const openZip = (bits: Bit[]) => new Promise<Zip>((done, no) => {
  const size = bits.reduce((n, one) => n + one.size, 0), parts = new Parts(bits, size);
  yauzl.fromRandomAccessReader(parts, size, { lazyEntries: true, autoClose: false, decodeStrings: false }, (e, zip) => (e ? no(parts.wrong ?? new Error(BROKEN)) : done({ zip, parts })));
});

// The names from the top down to it. None when it would lie anywhere else than in the folder that the zip is unpacked to.
function wayOf(name: string): string[] | undefined {
  const way = name.replaceAll("\\", "/").replace(/\/$/, "").split("/").filter((one) => one !== ".");
  return !way.length || way.length > DEEP || /^[a-z]:/i.test(way[0]) || way.some((one) => !one || one === ".." || one.includes("\0")) ? undefined : way;
}
const shelf = (): Shelf => ({ in: new Map(), files: 0, folders: 0, size: 0 });
function put(top: Shelf, way: string[], file?: Packed) {
  const over = [top], last = file ? way.length - 1 : way.length;
  for (const name of way.slice(0, last)) {
    const was = over.at(-1)!.in.get(name);
    if (was && !isShelf(was)) return false;
    if (!was) for (const one of over) one.folders++;
    const next = was ?? shelf();
    over.at(-1)!.in.set(name, next);
    over.push(next);
  }
  if (!file) return true;
  const at = over.at(-1)!, name = way[last], was = at.in.get(name);
  if (was && isShelf(was)) return false;
  at.in.set(name, file); // of two with one name the later one, as every program unpacks them
  for (const one of over) { if (!was) one.files++; one.size += file.size - (was?.size ?? 0); }
  return true;
}
function load(bits: Bit[]) {
  return openZip(bits).then(({ zip, parts }) => new Promise<Index>((done, no) => {
    const its: Index = { top: shelf(), left: 0 };
    if (zip.entryCount > MOST) { zip.close(); return no(new Error("zip 안의 파일이 너무 많음")); }
    zip.on("error", (e: Error) => { zip.close(); no(parts.wrong ?? new Error(/encrypt/.test(e.message) ? "암호가 걸린 zip은 열어 보기 불가" : BROKEN)); });
    zip.on("end", () => { zip.close(); done(its); });
    zip.on("entry", (entry: yauzl.Entry) => {
      const name = yauzl.getFileNameLowLevel(entry.generalPurposeBitFlag, entry.fileNameRaw, entry.extraFields, false), way = wayOf(name), link = (entry.externalFileAttributes >>> 28) === 0xa;
      const why = entry.isEncrypted() ? "암호가 걸린 파일은 꺼내기 불가" : link ? "링크는 꺼내기 불가" : entry.compressionMethod !== 0 && entry.compressionMethod !== 8 ? "지원하지 않는 압축 방식" : "";
      const file = /[\\/]$/.test(name) ? undefined : { size: entry.uncompressedSize, packed: entry.compressedSize, at: entry.getLastModDate().getTime(), crc: entry.crc32, from: entry.relativeOffsetOfLocalHeader, how: entry.compressionMethod, ...(why && { no: why }) };
      if (way ? !put(its.top, way, file) : !/^\.?\/?$/.test(name)) its.left++;
      zip.readEntry();
    });
    zip.readEntry();
  }));
}

// The lists of the zips that were opened last.
const KEEP = 10 * 60_000, ZIPS = 4, ALL = 1_000_000; // ALL: files in all of them
const lists = new Map<string, { at: number; work: Promise<Index>; files: number }>();
export function indexOf(mark: string, bits: Bit[]): Promise<Index> {
  const was = lists.get(mark), one = was ?? { at: 0, work: load(bits), files: 0 };
  lists.delete(mark);
  lists.set(mark, one);
  one.at = Date.now();
  setTimeout(tidy, KEEP + 1000).unref();
  if (!was) one.work.then(({ top }) => { one.files = top.files + top.folders; tidy(); }, () => { if (lists.get(mark) === one) lists.delete(mark); });
  return one.work;
}
function tidy() {
  let n = 0, files = 0;
  for (const [mark, one] of [...lists].reverse()) if (++n > 1 && (n > ZIPS || (files + one.files) > ALL) || Date.now() - one.at > KEEP) lists.delete(mark); else files += one.files;
}

// One file, unpacked. Whether it is whole is told by its checksum, which whoever reads it has to compare.
export function readOne({ zip }: Zip, { size, packed, from, how }: Packed): Promise<Readable> {
  const entry = Object.assign(new yauzl.Entry(), { compressionMethod: how, compressedSize: packed, uncompressedSize: size, generalPurposeBitFlag: 0, relativeOffsetOfLocalHeader: from, extraFields: [] });
  return new Promise((done, no) => zip.openReadStream(entry, (e, stream) => (e ? no(e) : done(stream))));
}
export const BROKEN_ZIP = BROKEN;
