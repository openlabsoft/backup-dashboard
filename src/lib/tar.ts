import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import { Transform, type TransformCallback, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { count as tell, signal } from "./cancel";

const BLOCK = 512;
const broken = () => new Error("묶음 파일이 깨짐");
const text = (b: Buffer, from: number, length: number) => { const part = b.subarray(from, from + length), end = part.indexOf(0); return part.subarray(0, end < 0 ? length : end).toString("utf8"); };
function sizeOf(b: Buffer) {
  if (!(b[124] & 0x80)) return parseInt(text(b, 124, 12).trim() || "0", 8);
  let n = b[124] & 0x7f; // too big for eight digits
  for (let i = 125; i < 136; i++) n = n * 256 + b[i];
  return n;
}
function isRight(b: Buffer) {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : b[i];
  return sum === parseInt(text(b, 148, 8).trim(), 8);
}

// Follows a tar that passes through: every header is checked, and it has to have an end. `leave`: which names do not get through.
export class Tar extends Transform {
  files = 0;
  bytes = 0;
  first = ""; // what kind the first one is: "5" is a folder
  readonly top = new Set<string>(); // the names of what is at the top, or in the only folder there
  private rest = Buffer.alloc(0);
  private body = 0; // of the current entry, with what fills up its last block
  private out = false;
  private ended = false;
  private meta: { kind: string; parts: Buffer[] } | null = null;
  private held: Buffer[] = []; // headers that belong to the next entry
  private name = "";
  private size: number | undefined;

  constructor(private leave?: (name: string) => boolean) { super(); }

  _transform(part: Buffer, _: BufferEncoding, done: TransformCallback) {
    try { this.follow(part); done(); } catch (e) { done(e as Error); }
  }
  _flush(done: TransformCallback) {
    done(this.ended ? null : broken());
  }

  private follow(part: Buffer) {
    let b = this.rest.length ? Buffer.concat([this.rest, part]) : part;
    this.rest = Buffer.alloc(0);
    while (b.length) {
      if (this.ended) return void this.push(b);
      if (this.body) {
        const some = b.subarray(0, this.body);
        this.body -= some.length;
        if (this.meta) this.meta.parts.push(some); else if (!this.out) this.push(some);
        b = b.subarray(some.length);
        if (!this.body && this.meta) this.note();
        continue;
      }
      if (b.length < BLOCK) { this.rest = Buffer.from(b); return; }
      const head = b.subarray(0, BLOCK);
      b = b.subarray(BLOCK);
      if (head.every((one) => !one)) { this.ended = true; this.push(head); continue; }
      if (!isRight(head)) throw broken();
      const kind = String.fromCharCode(head[156]);
      if ("xgLK".includes(kind)) {
        const size = sizeOf(head);
        this.meta = { kind, parts: [] };
        this.held.push(Buffer.from(head));
        this.body = Math.ceil(size / BLOCK) * BLOCK;
        if (!this.body) this.meta = null;
        continue;
      }
      this.first ||= kind;
      const prefix = text(head, 257, 5) === "ustar" && head[262] === 0 ? text(head, 345, 155) : "";
      const name = (this.name || (prefix ? `${prefix}/` : "") + text(head, 0, 100)).replace(/^(\.\/)+/, "");
      const size = kind === "1" || kind === "2" || kind === "5" ? 0 : this.size ?? sizeOf(head);
      this.out = !!name && !!this.leave?.(name);
      if (!this.out) {
        for (const one of this.held) this.push(one);
        this.push(head);
        this.files++;
        this.bytes += size;
        if (this.top.size < 200_000) this.top.add(name.split("/").slice(0, 2).join("/"));
      }
      this.held = [];
      this.name = "";
      this.size = undefined;
      this.body = Math.ceil(size / BLOCK) * BLOCK;
    }
  }

  // A long name, or a size, that is told before the entry it belongs to.
  private note() {
    const { kind, parts } = this.meta!;
    this.meta = null;
    const all = Buffer.concat(parts);
    this.held.push(all);
    if (kind === "L") this.name = text(all, 0, all.length);
    if (kind !== "x") return;
    for (let at = 0; at < all.length && all[at];) {
      const space = all.indexOf(32, at), length = Number(all.subarray(at, space).toString());
      if (!length) break;
      const [key, ...value] = all.subarray(space + 1, at + length - 1).toString("utf8").split("=");
      if (key === "path") this.name = value.join("=");
      if (key === "size") this.size = Number(value.join("="));
      at += length;
    }
  }
}

// Reads the whole file again, unpacked to nowhere. `through`: what looks at the content.
export async function readGz(file: string, through?: Transform): Promise<{ first: Buffer; last: Buffer; size: number }> {
  const { size: total } = await fs.stat(file);
  const stop = signal();
  let first = Buffer.alloc(0), last = Buffer.alloc(0), size = 0, done = 0;
  const end = new Writable({ write(part: Buffer, _, next) {
    if (!size) first = Buffer.from(part.subarray(0, 512));
    size += part.length;
    last = Buffer.from(part.length >= 4096 ? part.subarray(-4096) : Buffer.concat([last, part]).subarray(-4096));
    next();
  } });
  const from = createReadStream(file, { highWaterMark: 1024 * 1024 }).on("data", (part) => tell((done += part.length), total));
  const unpack = createGunzip();
  const options = stop ? { signal: stop } : {};
  try {
    await (through ? pipeline(from, unpack, through, end, options) : pipeline(from, unpack, end, options));
  } catch (e) {
    if (/^Z_|unexpected end|incorrect|invalid/i.test(`${(e as NodeJS.ErrnoException).code} ${(e as Error).message}`)) throw new Error("압축 파일이 깨짐");
    throw e;
  }
  return { first, last, size };
}
export async function readTar(file: string, right: Tar) {
  const again = new Tar();
  await readGz(file, again);
  if (again.files !== right.files || again.bytes !== right.bytes) throw broken();
}
