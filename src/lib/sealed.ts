import { createHash } from "node:crypto";
import tls from "node:tls";
import { createWebSocketStream, type WebSocket } from "ws";

// Makes a connection between two dashboards private. It is TLS, as for every web page with https, inside the one connection that is there anyway.
// Instead of certificates both sides prove that they have the key of the copied text, which itself is never sent. Each connection has secrets of its own:
// whoever records it cannot read it later, not even with the key.
const HOW = { minVersion: "TLSv1.2", maxVersion: "TLSv1.2", ciphers: "ECDHE-PSK-CHACHA20-POLY1305" } as const;
const NAME = "backup-dashboard";
const HANDSHAKE = 10 * 1000; // ms
const LONGEST = 16 * 1024 * 1024; // letters of one message

export type Sealed = { say: (what: unknown) => void; hear: (heard: (news: Record<string, unknown>) => void) => void; end: (last?: unknown) => void };

export function seal(socket: WebSocket, side: "asks" | "answers", key: string): Promise<Sealed> {
  const psk = createHash("sha256").update(key).digest();
  const wire = createWebSocketStream(socket);
  wire.on("error", () => socket.terminate());
  return new Promise((done, no) => {
    const late = setTimeout(() => fail(new Error("no handshake")), HANDSHAKE);
    const fail = (e: Error) => { clearTimeout(late); socket.terminate(); no(e); };
    socket.once("close", () => fail(new Error("closed")));
    const ready = (line: tls.TLSSocket) => {
      clearTimeout(late);
      line.on("error", () => socket.terminate());
      const waiting: Record<string, unknown>[] = []; // until somebody listens
      let heard = (news: Record<string, unknown>): void => { waiting.push(news); };
      let rest: string[] = [], long = 0; // what has come of a message so far. A long one comes in hundreds of parts: put together once, not with every part
      line.setEncoding("utf8");
      // One message on each line: JSON has no line breaks of its own.
      line.on("data", (part: string) => {
        long += part.length;
        if (!part.includes("\n")) { rest.push(part); return long > LONGEST ? void socket.terminate() : undefined; }
        const all = (rest.join("") + part).split("\n"), last = all.pop()!;
        rest = [last];
        long = last.length;
        if (long > LONGEST) return void socket.terminate();
        for (const one of all) {
          try { heard(JSON.parse(one) as Record<string, unknown>); } catch (e) { console.error("message between PCs", e); }
        }
      });
      const say = (what: unknown) => { if (line.writable) line.write(`${JSON.stringify(what)}\n`); };
      done({
        say,
        hear: (next) => { heard = next; waiting.splice(0).forEach(next); },
        end: (last) => { if (last) say(last); line.end(); setTimeout(() => socket.close(), 300); },
      });
    };
    if (side === "asks") {
      const line = tls.connect({ ...HOW, socket: wire, pskCallback: () => ({ psk, identity: NAME }), checkServerIdentity: () => undefined }, () => ready(line));
      line.on("error", fail);
    } else {
      const door = tls.createServer({ ...HOW, pskCallback: (_, name) => (name === NAME ? psk : null) }, ready);
      door.on("tlsClientError", fail);
      door.emit("connection", wire);
    }
  });
}
