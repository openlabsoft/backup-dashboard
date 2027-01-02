import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// A file on its way between this PC and a phone of the IP way: in pieces, each sealed with the key of the phone. The name tells which transfer and which piece it is, so that none can be left out, put elsewhere or cut off at the end.
const PIECE = 1024 * 1024, MORE = 28; // 12 bytes of a nonce before each and 16 of a tag behind it
export const sealedSize = (size: number) => size + MORE * Math.max(1, Math.ceil(size / PIECE));
const nameOf = (what: string, n: number, last: boolean) => Buffer.from(`${what}:${n}:${last ? 1 : 0}`);

function lock(key: Buffer, name: Buffer, data: Buffer) {
  const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(name);
  return Buffer.concat([nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
}
function unlock(key: Buffer, name: Buffer, box: Buffer) {
  const cipher = createDecipheriv("aes-256-gcm", key, box.subarray(0, 12));
  cipher.setAAD(name);
  cipher.setAuthTag(box.subarray(-16));
  return Buffer.concat([cipher.update(box.subarray(12, -16)), cipher.final()]);
}

// Pieces of one length each, whatever they come in. The last one is told apart, and there always is one.
async function* even(from: AsyncIterable<Buffer>, length: number): AsyncGenerator<[Buffer, boolean]> {
  let held: Buffer[] = [], many = 0;
  for await (const chunk of from) {
    held.push(chunk);
    many += chunk.length;
    if (many <= length) continue;
    let all = Buffer.concat(held);
    for (; all.length > length; all = all.subarray(length)) yield [all.subarray(0, length), false];
    held = [all];
    many = all.length;
  }
  yield [Buffer.concat(held), true];
}

export async function* sealStream(from: AsyncIterable<Buffer>, key: string, what: string) {
  const bytes = Buffer.from(key, "base64url");
  let n = 0;
  for await (const [piece, last] of even(from, PIECE)) yield lock(bytes, nameOf(what, n++, last), piece);
}

export async function* unsealStream(from: AsyncIterable<Buffer>, key: string, what: string) {
  const bytes = Buffer.from(key, "base64url");
  let n = 0;
  for await (const [piece, last] of even(from, PIECE + MORE)) {
    if (piece.length < MORE) throw new Error("보내기 실패");
    let open: Buffer;
    try { open = unlock(bytes, nameOf(what, n++, last), piece); } catch { throw new Error("보내기 실패"); }
    yield open;
  }
}