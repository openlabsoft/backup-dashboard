import { createCipheriv, createDecipheriv, createHash, createHmac, type Hash, hkdfSync, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { check, count, signal } from "./cancel";
import type { Bit, Located } from "./download";
import { isLocked, unlocked } from "./steps";
import { read } from "./store";

// What goes to a cloud can be locked with a password first. The file is an ordinary one of age (age-encryption.org/v1, with a passphrase), so that it opens without this program too: age -d -o backup.zip backup.zip.age
// Nothing here is made up: scrypt makes a key of the password, and ChaCha20-Poly1305 locks the file piece by piece with a key of its own, as that format says. Each piece can be opened by itself, so a zip in a cloud is still read from any place in it.
const INTRO = "age-encryption.org/v1", WORK = 18, HARDEST = 20; // powers of two: how much work one try of a password is
const PIECE = 64 * 1024, TAG = 16, SEALED = PIECE + TAG, NONCE = 16;
const WRONG = "암호가 맞지 않아 열 수 없음", BROKEN = "암호를 건 파일이 깨짐";
export class NoKey extends Error { constructor() { super(WRONG); } }

const b64 = (data: Buffer) => data.toString("base64").replace(/=+$/, "");
const made = (key: Buffer, salt: Buffer | string, info: string) => Buffer.from(hkdfSync("sha256", key, salt, info, 32));
const wrapOf = (pass: string, salt: Buffer, work: number) => new Promise<Buffer>((done, failed) => scrypt(pass, Buffer.concat([Buffer.from(`${INTRO}/scrypt`), salt]), 32, { N: 2 ** work, r: 8, p: 1, maxmem: 2 ** work * 1024 + 64 * 1024 * 1024 }, (e, key) => (e ? failed(e) : done(key))));
const numbered = (n: number, last: boolean) => { const nonce = Buffer.alloc(12); nonce.writeUIntBE(n, 5, 6); nonce[11] = Number(last); return nonce; };

function seal(key: Buffer, nonce: Buffer, data: Buffer) {
  const c = createCipheriv("chacha20-poly1305", key, nonce, { authTagLength: TAG });
  return Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
}
function open(key: Buffer, nonce: Buffer, data: Buffer): Buffer | undefined {
  if (data.length < TAG) return;
  const d = createDecipheriv("chacha20-poly1305", key, nonce, { authTagLength: TAG });
  d.setAuthTag(data.subarray(-TAG));
  try { return Buffer.concat([d.update(data.subarray(0, -TAG)), d.final()]); } catch { return; }
}

// In pieces of one size; the last one is what is left, and tells that it is the last.
async function* cut(from: AsyncIterable<Buffer>, size: number): AsyncGenerator<{ piece: Buffer; last: boolean }> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const some of from) {
    rest = rest.length ? Buffer.concat([rest, some]) : some;
    let at = 0;
    for (; rest.length - at > size; at += size) yield { piece: rest.subarray(at, at + size), last: false };
    rest = rest.subarray(at);
  }
  yield { piece: rest, last: true };
}

// What one single file is locked with: its own key, and the head that gives this key to whoever has the password. So another PC can lock that file without ever being told the password.
export type Envelope = { head: string; key: string };
export async function envelope(pass: string): Promise<Envelope> {
  const key = randomBytes(16), salt = randomBytes(16);
  return { head: `${INTRO}\n-> scrypt ${b64(salt)} ${WORK}\n${b64(seal(await wrapOf(pass, salt, WORK), Buffer.alloc(12), key))}\n---`, key: b64(key) };
}
export const isEnvelope = (one: Partial<Envelope>): one is Envelope => typeof one.head === "string" && typeof one.key === "string" && /^[\w+/]{22}$/.test(one.key) && /^age-encryption\.org\/v1\n-> scrypt [\w+/]{22} 18\n[\w+/]{43}\n---$/.test(one.head);
// For a file of that card on its way into a permanent cloud. Empty: it should be locked, but the password is not here.
export async function envelopeFor(id: string): Promise<Partial<Envelope> | undefined> {
  const lock = (await read()).jobs.find((j) => j.id === id)?.lock;
  return lock?.on ? lock.passes?.[0] ? envelope(lock.passes[0]) : {} : undefined;
}
// How big a file is once it is locked, and the other way round.
const AHEAD = INTRO.length + 1 + "-> scrypt ".length + 22 + 1 + String(WORK).length + 1 + 43 + 1 + "--- ".length + 43 + 1 + NONCE;
export const lockedSize = (size: number) => AHEAD + size + TAG * Math.max(1, Math.ceil(size / PIECE));
export const plainSize = (size: number) => size - AHEAD - TAG * Math.ceil((size - AHEAD) / SEALED);

// The zip, locked, in a file of its own. It is opened again and compared before anything is done with it. sum: gets every byte of the new file.
export async function lockZip(zip: string, to: string, by: string | Envelope, sum?: Hash) {
  const { size } = await fs.stat(zip), { head, key: own } = typeof by === "string" ? await envelope(by) : by, key = Buffer.from(own, "base64"), nonce = randomBytes(NONCE), looks = createHash("sha256");
  const mark = b64(createHmac("sha256", made(key, "", "header")).update(head).digest());
  check();
  const inner = made(key, nonce, "payload"), work = `${to}.part`;
  const told = (done: number) => count(done, size * 2 || 1, "bytes"); // once to lock it, once to open it
  const out = (data: Buffer) => { sum?.update(data); return data; };
  async function* all() {
    yield out(Buffer.concat([Buffer.from(`${head} ${mark}\n`), nonce]));
    let n = 0, done = 0;
    for await (const { piece, last } of cut(createReadStream(zip, { highWaterMark: 1024 * 1024 }), PIECE)) {
      check();
      looks.update(piece);
      told(done += piece.length);
      yield out(seal(inner, numbered(n++, last), piece));
    }
  }
  await pipeline(Readable.from(all(), { objectMode: false }), createWriteStream(work), { signal: signal() });
  const again = createHash("sha256"), its = await fs.stat(work), plain = await openLocked([{ size: its.size, open: async (from = 0) => createReadStream(work, { start: from, highWaterMark: 1024 * 1024 }) }], typeof by === "string" ? [by] : key);
  let back = 0;
  for await (const some of (await plain.open()) as AsyncIterable<Buffer>) { check(); again.update(some); told(size + (back += some.length)); }
  if (plain.size !== size || back !== size || again.digest("hex") !== looks.digest("hex")) throw new Error("암호를 건 파일이 원본과 다름");
  await fs.rename(work, to);
}
// ---- Opening ----

async function* from(bits: Bit[], at: number): AsyncGenerator<Buffer> {
  for (const bit of bits) {
    if (at >= bit.size) { at -= bit.size; continue; }
    check();
    const stream = await bit.open(at);
    at = 0;
    try { yield* stream as AsyncIterable<Buffer>; } finally { stream.destroy(); }
  }
}
async function first(bits: Bit[], size: number) {
  const all: Buffer[] = [];
  let long = 0;
  for await (const some of from(bits, 0)) { all.push(some); if ((long += some.length) >= size) break; }
  return Buffer.concat(all).subarray(0, size);
}

// The key of a file, by its head: a password is not worked through twice for the same one.
const keys = new Map<string, Promise<Buffer>>();
async function keyOf(head: string, [salt, work, body, mark]: string[], passes: string[]): Promise<Buffer> {
  for (const pass of passes) {
    const key = open(await wrapOf(pass, Buffer.from(salt, "base64"), Number(work)), Buffer.alloc(12), Buffer.from(body, "base64"));
    if (!key) continue;
    if (!timingSafeEqual(createHmac("sha256", made(key, "", "header")).update(head).digest(), Buffer.from(mark, "base64"))) throw new Error(BROKEN);
    return key;
  }
  throw new NoKey();
}

// What is in a locked file, as if it lay there without a lock. by: the passwords that it can have, or its key.
export async function openLocked(bits: Bit[], by: string[] | Buffer): Promise<Bit> {
  const start = await first(bits, 1024), total = bits.reduce((n, b) => n + b.size, 0);
  const found = /^(age-encryption\.org\/v1\n-> scrypt ([\w+/]{22}) (\d{1,2})\n([\w+/]{43})\n---) ([\w+/]{43})\n/.exec(start.toString("latin1"));
  if (!found || Number(found[3]) > HARDEST) throw new Error(BROKEN);
  const [whole, head, ...its] = found, nonce = start.subarray(whole.length, whole.length + NONCE), begin = whole.length + NONCE;
  const sealed = total - begin, pieces = Math.ceil(sealed / SEALED), size = sealed - pieces * TAG;
  if (nonce.length < NONCE || sealed < TAG || (sealed - 1) % SEALED < TAG - 1) throw new Error(BROKEN);
  let known = Array.isArray(by) ? keys.get(whole) : Promise.resolve(by);
  if (!known && Array.isArray(by)) {
    if (keys.size >= 500) keys.clear();
    keys.set(whole, known = keyOf(head, its, by));
    known.catch(() => keys.delete(whole));
  }
  const inner = made((await known)!, nonce, "payload");
  async function* plain(at: number) {
    if (at >= size && size) return;
    let n = Math.floor(at / PIECE), skip = at - n * PIECE;
    for await (const { piece, last } of cut(from(bits, begin + n * SEALED), SEALED)) {
      const data = last === (n === pieces - 1) ? open(inner, numbered(n, last), piece) : undefined;
      if (!data) throw new Error(BROKEN);
      n++;
      yield skip ? data.subarray(skip) : data;
      skip = 0;
    }
  }
  return { size, open: async (at = 0) => Readable.from(plain(at), { objectMode: false }) };
}

// The passwords that are known here, those of one backup first. They never leave this PC.
export async function passesFor(id?: string) {
  const { jobs, trash = [] } = await read(), all = [...jobs, ...trash.map((t) => t.job)];
  return [...new Set([...all.filter((j) => j.id === id), ...all].flatMap((j) => j.lock?.passes ?? []))];
}

// A kept backup without its lock. One that has none stays as it is.
export async function plainOf(found: Located, id?: string): Promise<Located> {
  if (found.folder || !isLocked(found.name)) return found;
  const name = unlocked(found.name);
  return { ...found, name, files: [{ name, bit: await openLocked(found.files.flatMap(({ bit }) => bit ?? []), await passesFor(id)) }] };
}
// To be handed out: with a password that nobody here knows it is given as it is, for age can open it.
export const given = (found: Located, id?: string) => plainOf(found, id).catch((e) => { if (e instanceof NoKey) return found; throw e; });