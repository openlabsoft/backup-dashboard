import { createReadStream } from "node:fs";

// Files as one stream that Docker takes. Names are bytes: what is put back can have been named in an old code page.
export type Item = { name: Buffer | string; size: number; from?: string; data?: Buffer; open?: () => AsyncIterable<Buffer>; folder?: true; run?: true }; // from: a file here; open: where it comes from, when it is neither; run: a program

const BLOCK = 512;
const pad = (size: number) => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK);

function number(at: Buffer, from: number, length: number, value: number) {
  if (value < 8 ** (length - 1)) return void at.write(value.toString(8).padStart(length - 1, "0"), from, "latin1");
  at[from] = 0x80; // too big for the old way
  for (let i = from + length - 1, rest = value; i > from; i--, rest = Math.floor(rest / 256)) at[i] = rest % 256;
}

function head(name: Buffer, size: number, type: string, mode: number) {
  const at = Buffer.alloc(BLOCK);
  name.copy(at, 0, 0, 100);
  number(at, 100, 8, mode);
  number(at, 108, 8, 0);
  number(at, 116, 8, 0);
  number(at, 124, 12, size);
  number(at, 136, 12, Math.floor(Date.now() / 1000));
  at.write("        ", 148, "latin1");
  at.write(type, 156, "latin1");
  at.write("ustar  \0", 257, "latin1");
  const sum = at.reduce((n, byte) => n + byte, 0);
  at.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "latin1");
  return at;
}

export async function* tarOf(items: AsyncIterable<Item> | Iterable<Item>) {
  for await (const { name: called, size, from, data, open, folder, run } of items) {
    const plain = Buffer.isBuffer(called) ? called : Buffer.from(called);
    const name = folder ? Buffer.concat([plain, Buffer.from("/")]) : plain;
    if (name.length > 100) {
      const long = Buffer.concat([name, Buffer.alloc(1)]);
      yield Buffer.concat([head(Buffer.from("././@LongLink"), long.length, "L", 0o644), long, pad(long.length)]);
    }
    yield head(name, folder ? 0 : size, folder ? "5" : "0", folder || run ? 0o755 : 0o644);
    if (folder) continue;
    let sent = 0;
    if (data) { yield data; sent = data.length; }
    else for await (const part of open ? open() : createReadStream(from!, { highWaterMark: 1024 * 1024 }) as AsyncIterable<Buffer>) { sent += part.length; yield part; }
    if (sent !== size) throw new Error("읽는 동안 크기가 바뀐 파일이 있음");
    yield pad(size);
  }
  yield Buffer.alloc(BLOCK * 2);
}
