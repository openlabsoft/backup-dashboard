import type { IncomingMessage, ServerResponse } from "node:http";
import { FIXED } from "./fixed";
import { addresses, isOpen } from "./login";
import { beginMirror, beginSend, endSend, finishSend, listSend, phoneOf, type SendOffer, sendPiece, sendState, type SendState } from "./phone-send";
import { homeOrigins, mayCome, withOwn } from "./relay-download";
import type { Data } from "./store";
import { seal } from "./relay-cloud";
import { Unavailable, upgrade } from "./relay-pcs";
import { sealedSize, unsealStream } from "./sealed-stream";

// Files that a phone sends to a store. What it wants to send comes sealed over the relay, and is answered with a pass. The bytes come straight from the phone in the home network, as a download goes the other way, and never through Firebase.
type Body = Record<string, unknown>;
type Ask = (body: Body) => Promise<unknown>;
type Ticket = { key?: string; ask: Ask; allowed: () => boolean; sizes: number[]; until: NodeJS.Timeout; taking: Map<number, { stop: () => void; over: Promise<unknown> }> };
const tickets = new Map<string, Ticket>();
const OLD = ["처리 실패", "권한 없음"]; // what a PC says to this that does not know of it
const PIECE = 1024 * 1024; // what goes to another PC in one message

// The same on the PC that the files are for, whether that is this one or another.
export const SENDS = ["send", "mirror", "mirrorList", "sendPiece", "sendState", "sendFinish", "sendEnd"];
export async function sendStep(body: Body, owner: string, by: string): Promise<object> {
  const { act, pass, n } = body;
  if (act === "send") return beginSend({ to: body.to, files: body.files }, owner, by);
  if (act === "mirror") return beginMirror({ to: body.to, phone: body.phone }, owner, by);
  if (act === "mirrorList") return listSend(pass, owner, body.files);
  if (act === "sendPiece") return sendPiece(pass, owner, n, body.at, Buffer.isBuffer(body.data) ? body.data : Buffer.from(String(body.data), "base64"));
  if (act === "sendState") return sendState(pass, owner, n);
  if (act === "sendFinish") return finishSend(pass, owner, n, body.sum, body.overwrite === true);
  return endSend(pass, owner);
}

// act: "send" some files, or "mirror" all that is new on the phone, which is told of later with POST. ask: to the PC that the files are for. far: it is another one.
export async function phoneSend({ act, to, files, phone }: Body, ask: Ask, far: boolean, allowed: () => boolean) {
  if (!isOpen()) throw new Unavailable("대시보드의 다른 기기 접속 꺼짐");
  const origins = homeOrigins(addresses());
  if (!origins.length) throw new Unavailable("같은 와이파이에서만 가능");
  const all = act === "mirror";
  if (all) phoneOf(phone);
  const offer = await ask(all ? { act, to, phone } : { act: "send", to, files }).catch((e: Error) => { throw all && far && OLD.includes(e.message) ? new Unavailable(upgrade) : e; }) as SendOffer, { pass } = offer;
  const packed: Ask = far ? (body) => ask(Buffer.isBuffer(body.data) ? { ...body, data: body.data.toString("base64") } : body) : ask;
  if (!allowed()) { await packed({ act: "sendEnd", pass }); throw Error(); }
  tickets.set(pass, { ask: packed, allowed, sizes: all ? [] : (files as [string, number][]).map(([, size]) => size), until: setTimeout(() => tickets.delete(pass), FIXED.sendWait).unref(), taking: new Map() });
  return { state: "ok", ...offer, addresses: origins };
}

// A phone of the IP way seals its files, and what it is told of them is sealed too.
export function sealSend(data: { pass?: string; addresses?: string[]; sealed?: true }, key: string, d?: Data) {
  const ticket = data.pass && tickets.get(data.pass);
  if (!ticket) return;
  ticket.key = key;
  data.sealed = true;
  if (data.addresses) data.addresses = withOwn(d, data.addresses);
}

const WAY = /^\/api\/phone-send\/([\da-f-]{36})(?:\/(\d{1,6}|list))?$/;
const answer = (res: ServerResponse, status: number, body: object) => {
  if (res.headersSent || res.destroyed) return;
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text), "cache-control": "no-store", connection: "close" }).end(text);
};

// What was not read yet would make Windows drop the line together with the answer. Only a little is waited for.
const drained = (req: IncomingMessage) => new Promise<void>((done) => {
  if (req.complete || req.destroyed || !(Number(req.headers["content-length"]) <= PIECE)) return done();
  setTimeout(done, 2000).unref();
  req.once("close", done).once("end", done).resume();
});

// POST to list: what the phone has, in several of them when it is much. Answered with which of it is to come.
async function takeList(req: IncomingMessage, ticket: Ticket, pass: string) {
  const held: Buffer[] = [];
  let many = 0;
  for await (const chunk of ticket.key ? unsealStream(req, ticket.key, `ip-send:${pass}:list`) : req as AsyncIterable<Buffer>) {
    many += chunk.length;
    if (many > FIXED.mirrorList) throw new Error("목록이 너무 큼");
    held.push(chunk);
  }
  let files: unknown;
  try { files = (JSON.parse(Buffer.concat(held).toString("utf8")) as { files?: unknown } | null)?.files; } catch { return; }
  if (!ticket.allowed() || tickets.get(pass) !== ticket) throw new Error("폰에서 파일 관리 꺼짐");
  ticket.until.refresh();
  const its = await ticket.ask({ act: "mirrorList", pass, files }) as Awaited<ReturnType<typeof listSend>>;
  for (const [i, n] of its.need) ticket.sizes[n] = (files as [string, number][])[i][1];
  return its;
}

// GET tells how much of a file is here, PUT brings the rest of it and behind that the 32 bytes of its SHA-256, DELETE ends it all. True: it was one of these.
export function takePhoneSend(req: IncomingMessage, res: ServerResponse): boolean {
  const url = new URL(req.url ?? "", "http://x"), [, pass, raw] = WAY.exec(url.pathname) ?? [];
  if (!pass) return false;
  const ticket = tickets.get(pass), { method } = req;
  // The same answer whatever is wrong: a stranger learns nothing of it.
  if (!ticket || !isOpen() || !ticket.allowed() || !mayCome(req.socket, !!ticket.key)) return void drained(req).then(() => answer(res, 401, {})), true;
  ticket.until.refresh();
  const { key } = ticket, tell = (status: number, body: object) => answer(res, status, key ? { box: seal(key, `ip-sent:${pass}:${raw ?? ""}`, body) } : body);
  const n = raw === undefined || raw === "list" ? undefined : Number(raw);
  const work = async () => {
    if (raw === "list") return method === "POST" ? takeList(req, ticket, pass) : undefined;
    if (method === "DELETE" && n === undefined) {
      tickets.delete(pass);
      for (const one of ticket.taking.values()) one.stop();
      await Promise.all([...ticket.taking.values()].map((one) => one.over));
      return ticket.ask({ act: "sendEnd", pass });
    }
    if (n === undefined || ticket.sizes[n] === undefined) return;
    // A line that broke off may not have been noticed here yet.
    const before = ticket.taking.get(n);
    before?.stop();
    await before?.over;
    if (method === "GET") return ticket.ask({ act: "sendState", pass, n });
    if (method === "PUT") return take(req, ticket, pass, n, Number(url.searchParams.get("from")), url.searchParams.get("over") === "1", !!key && url.searchParams.get("part") === "1");
  };
  void work().then(async (body) => { if (!body) await drained(req); tell(body ? 200 : 400, body ?? {}); }, async (e) => { await drained(req); tell(409, { why: e instanceof Error && !("code" in e) ? e.message : "보내기 실패" }); });
  return true;
}

async function take(req: IncomingMessage, ticket: Ticket, pass: string, n: number, from: number, over: boolean, part: boolean): Promise<SendState | undefined> {
  const rest = ticket.sizes[n] - from, { key } = ticket;
  if (!Number.isSafeInteger(from) || from < 0 || rest < 0) return;
  // part: some of the rest without the SHA-256, as a proxy does not let much through at once. Behind one the length may not be told.
  const given = req.headers["content-length"], whole = key ? sealedSize(rest + 32) : rest + 32;
  if (given === undefined ? !key : part ? !(Number(given) <= whole) : Number(given) !== whole) return;
  const work = async () => {
    let at = from, held: Buffer[] = [], many = 0;
    const tail: Buffer[] = [];
    const flush = async () => {
      if (!many) return;
      const data = Buffer.concat(held);
      held = []; many = 0;
      if (!ticket.allowed() || tickets.get(pass) !== ticket) throw new Error("폰에서 파일 관리 꺼짐");
      ticket.until.refresh();
      await ticket.ask({ act: "sendPiece", pass, n, at, data });
      at += data.length;
    };
    try {
      for await (const chunk of key ? unsealStream(req, key, `ip-send:${pass}:${n}:${from}:${over ? 1 : 0}${part ? ":part" : ""}`) : req as AsyncIterable<Buffer>) {
        const body = chunk.subarray(0, Math.max(0, from + rest - at - many));
        if (body.length < chunk.length) tail.push(chunk.subarray(body.length));
        if (tail.reduce((all, one) => all + one.length, 0) > 32) throw new Error("보내기 실패");
        for (let i = 0; i < body.length; i += PIECE) {
          const some = body.subarray(i, i + PIECE);
          held.push(some);
          many += some.length;
          if (many >= PIECE) await flush();
        }
      }
    } catch (e) {
      // The line is gone: what came is kept, and the phone goes on from there.
      if (req.destroyed) await flush().catch(() => {});
      throw e;
    }
    await flush();
    const sum = Buffer.concat(tail);
    if (part) {
      if (sum.length) throw new Error("보내기 실패");
      return await ticket.ask({ act: "sendState", pass, n }) as SendState;
    }
    if (at !== from + rest || sum.length !== 32) throw new Error("보내기 실패");
    if (!ticket.allowed()) throw new Error("폰에서 파일 관리 꺼짐");
    return await ticket.ask({ act: "sendFinish", pass, n, sum: sum.toString("hex"), overwrite: over }) as SendState;
  };
  const taken = work(), mine = { stop: () => { req.destroy(); }, over: taken.catch(() => {}) };
  ticket.taking.set(n, mine);
  try { return await taken; } finally { if (ticket.taking.get(n) === mine) ticket.taking.delete(n); }
}
