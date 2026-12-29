import { createHash, type Hash } from "node:crypto";
import { createReadStream } from "node:fs";

// The checksums that OneDrive and Dropbox keep of every file. Made here as well, they tell whether a file arrived as it was.
export type Sum = { add: (part: Buffer) => void; end: () => string };

// OneDrive: every byte is xored into a ring of 160 bits, 11 bits further than the one before; then the length.
export function quickXor(): Sum {
  const ring = new Uint8Array(160); // the bytes that meet at the same place
  let length = 0;
  return {
    add(part) {
      let at = length % 160;
      for (let i = 0; i < part.length; i++) {
        ring[at] ^= part[i];
        if (++at === 160) at = 0;
      }
      length += part.length;
    },
    end() {
      const out = Buffer.alloc(20);
      ring.forEach((byte, i) => {
        const bit = (i * 11) % 160;
        const both = byte << (bit % 8);
        out[bit >> 3] ^= both & 255;
        out[((bit >> 3) + 1) % 20] ^= both >> 8;
      });
      const size = Buffer.alloc(8);
      size.writeBigUInt64LE(BigInt(length));
      size.forEach((byte, i) => { out[12 + i] ^= byte; });
      return out.toString("base64");
    },
  };
}

// Dropbox: the sha256 of every 4 MB, and of all those together.
export function dropboxSum(): Sum {
  const BLOCK = 4 * 1024 * 1024;
  const all = createHash("sha256");
  let block: Hash | undefined;
  let room = BLOCK;
  const close = () => { if (block) all.update(block.digest()); block = undefined; room = BLOCK; };
  return {
    add(part) {
      for (let at = 0; at < part.length;) {
        const some = part.subarray(at, at + room);
        (block ??= createHash("sha256")).update(some);
        at += some.length;
        room -= some.length;
        if (!room) close();
      }
    },
    end() {
      close();
      return all.digest("hex");
    },
  };
}

export const sumOfBuffer = (make: () => Sum, body: Buffer) => { const sum = make(); sum.add(body); return sum.end(); };
export async function sumOfFile(make: () => Sum, file: string) {
  const sum = make();
  for await (const part of createReadStream(file, { highWaterMark: 1024 * 1024 })) sum.add(part as Buffer);
  return sum.end();
}
