import { createHash } from "node:crypto";
import { once } from "node:events";
import type { Readable } from "node:stream";
import { crc32 } from "node:zlib";
import yauzl from "yauzl";
import { check } from "./cancel";
import type { Bit, Located } from "./download";
import type { Item } from "./drill-tar";
import { BROKEN_ZIP, openZip } from "./zip-index";

// A kept backup, unpacked on its way into a container: from its disk or its cloud right to Docker. Nothing of it is ever written to a disk of this PC, neither the zip nor what is in it.
// Every file is compared with its size and its checksum as it goes by, just as when it is unpacked into a folder.
const IN = "bd/files", LONG = 255; // bytes that a name may have there: fewer than on Windows
export type Flow = { files: number; size: number; items: () => AsyncGenerator<Item>; sent: { files: number; size: number }; wrong?: Error }; // sent: what has to be there afterwards; wrong: what was the matter with the backup itself

// A name that is too long there gets a shorter one. What is in the file is the same.
function fit(way: string[]) {
  return way.map((name) => {
    if (Buffer.byteLength(name) <= LONG) return name;
    let some = name;
    while (Buffer.byteLength(some) > LONG - 12) some = [...some].slice(0, -1).join("");
    return `${some}~${createHash("sha256").update(name).digest("hex").slice(0, 10)}`;
  });
}
const partsOf = (name: string) => {
  const way = name.replaceAll("\\", "/").replace(/\/$/, "").split("/").filter((one) => one && one !== ".");
  return way.includes("..") || way.some((one) => one.includes("\0")) || /^([a-z]:|\/)/i.test(name) ? undefined : way;
};

export async function flowOf(found: Located): Promise<Flow> {
  const bits = found.files.flatMap(({ bit }) => bit ?? []), flow: Flow = { files: 0, size: 0, sent: { files: 0, size: 0 }, items };
  const all = found.folder ? folderItems : zipItems, names = new Set<string>();
  for await (const { file, size } of all()) if (file) { flow.files++; flow.size += size; }
  if (!flow.files) throw new Error("백업 파일 안에 아무것도 없음");
  return flow;

  type One = { name: string; file: boolean; size: number; open?: () => AsyncIterable<Buffer> };
  async function* folderItems(): AsyncGenerator<One> {
    for (const { name, bit } of found.files) yield { name, file: !!bit, size: bit?.size ?? 0, ...(bit && { open: () => read(bit) }) };
  }
  async function* read(bit: Bit) {
    const from = await bit.open();
    try { for await (const part of from as AsyncIterable<Buffer>) { check(); yield part; } } finally { from.destroy(); }
  }
  async function* zipItems(): AsyncGenerator<One> {
    const { zip, parts } = await openZip(bits);
    const fail = (): never => { check(); throw parts.wrong ?? new Error(BROKEN_ZIP); }; // what could not be read is not the fault of the zip
    try {
      for (;;) {
        check();
        const entry = await next(zip).catch(fail);
        if (!entry) return;
        const name = yauzl.getFileNameLowLevel(entry.generalPurposeBitFlag, entry.fileNameRaw, entry.extraFields, false);
        yield /[\\/]$/.test(name) ? { name, file: false, size: 0 } : { name, file: true, size: entry.uncompressedSize, open: () => inside(zip, entry, fail) };
      }
    } finally {
      const closed = once(zip, "close");
      zip.close();
      await Promise.race([closed, new Promise((done) => setTimeout(done, 1000).unref())]);
    }
  }

  async function* noted(from: AsyncIterable<Buffer>) { try { yield* from; } catch (e) { flow.wrong = e as Error; throw e; } }
  async function* items(): AsyncGenerator<Item> {
    try {
      yield { name: "bd", size: 0, folder: true };
      yield { name: IN, size: 0, folder: true };
      for await (const { name, file, size, open } of all()) {
        check();
        const way = partsOf(name);
        if (!way) throw new Error(`백업 파일 안의 이름이 올바르지 않음: ${name}`);
        if (!way.length) continue;
        const to = [IN, ...fit(way)].join("/");
        if (!file) { yield { name: to, size: 0, folder: true }; continue; }
        if (!names.has(to)) { names.add(to); flow.sent.files++; }
        flow.sent.size += size;
        yield { name: to, size, open: () => noted(open!()) };
      }
    } catch (e) { flow.wrong = e as Error; throw e; }
  }
}

const next = (zip: yauzl.ZipFile) => new Promise<yauzl.Entry | null>((done, no) => {
  const end = (work: () => void) => { zip.removeAllListeners("entry"); zip.removeAllListeners("end"); zip.removeAllListeners("error"); work(); };
  zip.once("entry", (entry: yauzl.Entry) => end(() => done(entry))).once("end", () => end(() => done(null))).once("error", (e: Error) => end(() => no(e)));
  zip.readEntry();
});

async function* inside(zip: yauzl.ZipFile, entry: yauzl.Entry, fail: () => never): AsyncGenerator<Buffer> {
  let sum = 0, size = 0;
  const from = await new Promise<Readable>((done, no) => zip.openReadStream(entry, (e, stream) => (e ? no(e) : done(stream)))).catch(fail);
  try {
    const parts = (from as AsyncIterable<Buffer>)[Symbol.asyncIterator]();
    for (;;) {
      const { value, done } = await parts.next().catch(fail);
      if (done) break;
      check();
      sum = crc32(value, sum);
      size += value.length;
      yield value;
    }
  } finally { from.destroy(); }
  if (size !== entry.uncompressedSize || sum !== entry.crc32) fail();
}
