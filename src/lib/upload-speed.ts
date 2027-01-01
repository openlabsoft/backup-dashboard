import http from "node:http";
import https from "node:https";
import { setTimeout as pause } from "node:timers/promises";
import { slowly } from "./cancel";
import { SPEED, speedAt, type Speed } from "./speed";

// The one place through which everything is sent to a cloud: Google Drive, Amazon S3 and the like, Azure, OneDrive and Dropbox. All that is under way at the same time shares the speed.
let now: Speed = SPEED;
export const setSpeed = (speed?: Speed) => { now = speed ?? SPEED; };
export const speedNow = () => now;
// Bytes a second at this moment; null: no limit. Asked again for every bit, so that what is under way follows the clock and the settings.
const rate = () => { const d = new Date(), mb = speedAt(now, d.getHours() * 60 + d.getMinutes()); return mb === null ? null : mb * 1024 ** 2; };

const BIT = 256 * 1024, LEAST = 16 * 1024; // written at once
const CREDIT = 100; // ms: a timer that came late is made up for, but what was not used before is not saved up
let free = 0; // when the next bit may go

// Waits until that many bytes may go. First come, first served, so that several get the same share.
async function turn(bytes: number, stop?: AbortSignal) {
  const most = rate();
  if (most === null) return;
  const at = Date.now(), mine = Math.max(free, at - CREDIT);
  free = mine + (bytes / most) * 1000;
  if (mine > at) await slowly(() => pause(mine - at, undefined, { signal: stop }));
}
const bitNow = () => { const most = rate(); return most === null ? BIT : Math.min(BIT, Math.max(LEAST, Math.round(most / 50))); };

type Init = Omit<RequestInit, "headers" | "signal" | "body"> & { headers: Record<string, string>; body?: BodyInit | Buffer | null };
// Like fetch. `patience`: ms for the whole of it, or with a limit, ms without any progress; waiting for its turn does not count.
export async function send(url: string, init: Init, patience: number, stop?: AbortSignal): Promise<Response> {
  const { body } = init;
  if (now.on && Buffer.isBuffer(body) && body.length) {
    if (body.length > LEAST) return paced(url, init, body, patience, stop);
    await turn(body.length, stop);
  }
  const limit = AbortSignal.timeout(patience);
  return fetch(url, { ...init, body: body as BodyInit | undefined, signal: stop ? AbortSignal.any([limit, stop]) : limit });
}

// fetch cannot be slowed down without losing the length of what is sent, which Amazon wants to know first. No cloud sends an upload on to another address, so that is not followed.
async function paced(url: string, init: Init, body: Buffer, patience: number, stop?: AbortSignal): Promise<Response> {
  stop?.throwIfAborted();
  const over = new AbortController(), ends = stop ? AbortSignal.any([over.signal, stop]) : over.signal;
  let timer: NodeJS.Timeout | undefined;
  const rest = () => clearTimeout(timer);
  const wait = () => { rest(); timer = setTimeout(() => over.abort(new Error("no progress")), patience); };
  const req = (url.startsWith("https:") ? https : http).request(url, { method: init.method, headers: { ...init.headers, "content-length": body.length }, signal: ends });
  try {
    let answered = false;
    const answer = new Promise<Response>((done, no) => {
      req.once("error", no).once("response", (res) => {
        answered = true;
        const parts: Buffer[] = [];
        res.on("data", (part: Buffer) => { wait(); parts.push(part); }).once("error", no).once("end", () => {
          const headers = new Headers();
          for (let i = 0; i < res.rawHeaders.length; i += 2) headers.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
          const status = res.statusCode!;
          done(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(parts), { status, headers }));
        });
      });
    });
    const sent = (async () => {
      for (let at = 0; at < body.length && !answered;) { // an answer before the end is a refusal
        const bit = body.subarray(at, at + bitNow());
        rest();
        await turn(bit.length, ends);
        wait();
        await new Promise<void>((done, no) => req.write(bit, (e) => (e ? no(e) : done())));
        at += bit.length;
      }
      wait();
      if (!answered) req.end();
    })();
    sent.catch(() => {}); // the answer tells of it, or the error of the request
    return await Promise.race([answer, sent.then(() => answer)]);
  } finally {
    rest();
    if (!req.writableFinished) req.destroy();
  }
}
