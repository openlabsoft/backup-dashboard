import { FIXED } from "./fixed";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32 } from "node:zlib";
import yauzl from "yauzl";
import yazl from "yazl";
import { check, count as tell, signal, sleep } from "./cancel";
import { type Part, TOLD, toldOf } from "./extra";

const LOCKED = ["EBUSY", "EPERM", "EACCES"];
const HELD = Number(process.env.BACKUP_HELD_MS) || FIXED.held;

// robocopy's /XD does the same for a copy.
export type Skip = string[] | ((name: string) => boolean);
export const left = (skip: Skip, name: string) => {
  if (typeof skip === "function") return skip(name);
  const inside = name.toLowerCase().replaceAll("/", "\\");
  return skip.some((s) => s.toLowerCase() === (s.includes("\\") ? inside : inside.split("\\").at(-1)));
};

// Everything in the folder, with / between the names. Links to other places are left out.
export async function* walk(root: string, skip: Skip) {
  const folders = [""];
  while (folders.length) {
    check();
    const folder = folders.pop()!;
    for (const e of await fs.readdir(path.join(root, folder), { withFileTypes: true })) {
      const name = folder + e.name;
      if (e.isDirectory()) {
        if (left(skip, name)) continue;
        folders.push(`${name}/`);
        yield { name, folder: true };
      } else if (e.isFile() && !(typeof skip === "function" && skip(name))) yield { name, folder: false };
    }
  }
}

// The same as long as no file was added, removed or changed.
export async function fingerprint(root: string, skip: string[]): Promise<string> {
  const names: string[] = [];
  for await (const e of walk(root, skip)) names.push(e.folder ? `${e.name}/` : e.name);
  names.sort();
  const sum = createHash("sha256");
  for (let i = 0; i < names.length; i += 32) {
    check();
    const lines = await Promise.all(names.slice(i, i + 32).map(async (name) => {
      if (name.endsWith("/")) return name;
      const s = await fs.stat(path.join(root, name)).catch(() => null); // gone meanwhile: different next time
      return `${name}|${s?.size}|${s?.mtimeMs}`;
    }));
    sum.update(lines.join("\n") + "\n");
  }
  return sum.digest("hex");
}

// Windows' own tar cannot store every file name, Korean ones included, so the zip is made here.
// Gives back how many files and folders are in it.
export async function zipFolder(from: string | Part[], target: string, skip: Skip = [], compress = true): Promise<number> {
  const parts = typeof from === "string" ? [{ from, as: "" }] : from;
  const zip = new yazl.ZipFile();
  const out = zip.outputStream as Readable;
  zip.on("error", (e: Error) => out.destroy(e));
  const stop = signal();
  const written = pipeline(out, createWriteStream(target), { signal: stop });
  written.catch(() => {}); // looked at below, after the folders were read
  let count = 0, total = 0, done = 0, all = false;
  const seen = (part: Buffer) => {
    done += part.length;
    tell(done, all ? total : undefined);
  };
  // A server that was just switched off can hold its files for some seconds more. All files together are waited for only so long.
  let until = 0;
  const free = async (file: string): Promise<Readable> => {
    for (;;) {
      try {
        return (await fs.open(file, "r")).createReadStream();
      } catch (e) {
        if (!LOCKED.includes((e as NodeJS.ErrnoException).code ?? "") || Date.now() > (until ||= Date.now() + HELD)) throw e;
        await sleep(500);
      }
    }
  };
  const add = async ({ file, name }: { file: string; name: string }) => {
    const { size, mtime, mode } = await fs.stat(file);
    total += size;
    // Fast rather than small: what takes the most room is mostly compressed already. The size makes sure that a file that changes meanwhile is noticed.
    zip.addReadStreamLazy(name, { size, mtime, mode, compressionLevel: compress ? 1 : 0 }, (go) => void free(file).then((from) => {
      from.on("error", (e) => zip.emit("error", e)).on("data", (part) => seen(part as Buffer));
      go(null as never, from);
    }, (e) => zip.emit("error", e)));
  };
  try {
    let files: { file: string; name: string }[] = [];
    const flush = async () => {
      await Promise.all(files.map(add));
      files = [];
    };
    for (const { from: root, as } of parts) {
      const top = as && `${as}/`;
      if (as) { zip.addEmptyDirectory(as); count++; }
      for await (const { name, folder } of walk(root, skip)) {
        if (folder) zip.addEmptyDirectory(top + name);
        else if (files.push({ file: path.join(root, name), name: top + name }) === 32) await flush();
        count++;
      }
    }
    const told = toldOf(parts);
    if (told) { zip.addBuffer(Buffer.from(told), TOLD); count++; }
    await flush();
    all = true;
    zip.end();
    await written;
  } catch (e) {
    out.destroy();
    await written.catch(() => {}); // the file is closed only now
    check();
    const { code = "", path: at, message } = e as NodeJS.ErrnoException;
    if (/unexpected number of bytes/i.test(message)) throw new Error("압축하는 동안 내용이 바뀐 파일이 있음");
    if (at !== target && code === "ENOENT") throw new Error(`압축하는 동안 없어진 파일이 있음: ${at}`);
    if (at !== target && LOCKED.includes(code)) throw new Error(`다른 프로그램이 쓰고 있거나 권한이 없어 읽지 못한 파일이 있음: ${at ?? ""}`);
    throw e;
  }
  return count;
}

const open = (file: string) =>
  new Promise<yauzl.ZipFile>((done, no) => yauzl.open(file, { lazyEntries: true, autoClose: false }, (e, zip) => (e ? no(e) : done(zip))));

const content = (zip: yauzl.ZipFile, entry: yauzl.Entry) =>
  new Promise<Readable>((done, no) => zip.openReadStream(entry, (e, stream) => (e ? no(e) : done(stream))));

// The entries, one after the other.
const broken = () => new Error("압축 파일이 깨짐");
const nextIn = (zip: yauzl.ZipFile) =>
  new Promise<yauzl.Entry | null>((done, no) => {
    const end = (work: () => void) => () => {
      zip.removeAllListeners();
      work();
    };
    zip.once("entry", (entry: yauzl.Entry) => end(() => done(entry))()).once("end", end(() => done(null))).once("error", end(() => no(broken())));
    zip.readEntry();
  });

// How much there is in it, unpacked. all: with the folders.
export async function sizeInZip(file: string) {
  const zip = await open(file).catch(() => { throw broken(); });
  const sum = { size: 0, files: 0, all: 0 };
  try {
    for (let entry = await nextIn(zip); entry; entry = await nextIn(zip)) {
      check();
      sum.all++;
      if (entry.fileName.endsWith("/")) continue;
      sum.files++;
      sum.size += entry.uncompressedSize;
    }
  } finally {
    zip.close();
  }
  return sum;
}

// Unpacks everything to nowhere, or `into` a folder, and compares every file with its checksum. seen: told how much of it is done, from 0 to 1.
// `right`: how many files and folders have to be in it, or which ones.
export async function readZip(file: string, right: { count: number } | { needs: string[] }, into?: string, seen?: (part: number) => void) {
  const zip = await open(file).catch(() => { throw broken(); });
  try {
    let all = 0, done = 0; // done: bytes of the zip
    const { size: total } = await fs.stat(file);
    const missing = new Set("needs" in right ? right.needs : []);
    for (let entry = await nextIn(zip); entry; entry = await nextIn(zip)) {
      check();
      all++;
      missing.delete(entry.fileName);
      const to = into && path.join(into, entry.fileName);
      if (to && !to.startsWith(into + path.sep)) throw broken();
      if (to) await fs.mkdir(entry.fileName.endsWith("/") ? to : path.dirname(to), { recursive: true });
      if (entry.fileName.endsWith("/")) continue;
      let sum = 0, inside = 0;
      const read = async function* () {
        for await (const part of await content(zip, entry)) {
          check();
          sum = crc32(part, sum);
          inside += part.length;
          const now = done + (inside / entry.uncompressedSize) * entry.compressedSize;
          if (seen) seen(now / (total || 1));
          else tell(now, total);
          yield part as Buffer;
        }
      };
      try {
        if (to) await pipeline(read, createWriteStream(to));
        else for await (const part of read()) void part;
        done += entry.compressedSize;
      } catch (e) {
        check();
        if (to && (e as NodeJS.ErrnoException).code) throw e; // the disk, not the zip
        throw broken();
      }
      if (to && (await fs.stat(to)).size !== entry.uncompressedSize) throw broken();
      if (sum !== entry.crc32) throw broken();
    }
    if ("count" in right && all !== right.count) throw broken();
    if (missing.size) throw new Error(`압축 파일에 있어야 할 것이 없음: ${[...missing].join(", ")}`);
  } finally {
    zip.close();
  }
}
