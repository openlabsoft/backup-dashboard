import { createHmac, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import { addresses, isOpen, slowDown } from "./login";
import { warn } from "./log";
import { pairIp, Told } from "./notify-phone";
import { gotNotices, noticesOf } from "./phone-box";
import { ipCommand, ipData, ipNumbers, ipPhone } from "./relay";
import { seal, unseal } from "./relay-cloud";
import { homeOn, outOn } from "./phone-way";
import { cameByDoor, homeOrigins, mayCome, triedBy, withOwn } from "./relay-download";
import { news, run, since } from "./relay-local";

// The IP way: a phone in the same network asks this PC itself, without Firebase. Everything is sealed with the key that only this phone and this PC have, see docs/phone-ip.md.
// A phone opens a session with a number of its own, and gets one of this PC. Each question then has a number that is taken once, so that nothing heard on the way can be said again.
const S = 1000, M = 60 * S;
const LONGEST = 16 * 1024; // of a question
const WAIT = 25 * S; // a phone is answered after this, also when nothing is new
const IDLE = 30 * M, UNUSED = M, MOST = 4, WINDOW = 512;
type Session = { uid: string; key: string; at: number; used: boolean; top: number; seen: Set<number>; stop?: AbortController };
const sessions = new Map<string, Session>();

const answer = (res: ServerResponse, status: number, body: object = {}) => {
  if (res.headersSent || res.destroyed) return;
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text), "cache-control": "no-store" }).end(text);
};

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  const all: Buffer[] = [];
  let many = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    many += chunk.length;
    if (many > LONGEST) throw new Told(413, "");
    all.push(chunk);
  }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(all).toString()); } catch { throw new Told(400, ""); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Told(400, "");
  return body as Record<string, unknown>;
}

const wrong = (req: IncomingMessage) => { try { return slowDown(req, "phone-ip" + triedBy(req)); } catch { throw new Told(429, ""); } };

function tidy() {
  const now = Date.now();
  for (const [id, { uid, key, at, used, stop }] of sessions) if (now - at > (used ? IDLE : UNUSED) || ipPhone(uid)?.key !== key) { stop?.abort(); sessions.delete(id); }
}

function open(req: IncomingMessage, { uid, box }: Record<string, unknown>) {
  const good = wrong(req), phone = ipPhone(String(uid)), asked = phone && unseal(phone.key, `ip-open:${phone.uid}`, box);
  if (!phone || !asked || typeof asked.n !== "string" || !/^[\w-]{22,64}$/.test(asked.n)) throw new Told(401, "");
  good();
  tidy();
  // An opening that was heard can be said again, but nobody gets further with it: it must not end a session that is in use.
  const mine = [...sessions].filter(([, s]) => s.uid === phone.uid), spare = (used: boolean) => mine.filter(([, s]) => s.used === used).slice(0, -MOST + 1);
  for (const [id, s] of [...spare(false), ...spare(true)]) { s.stop?.abort(); sessions.delete(id); }
  const s = randomBytes(24).toString("base64url");
  sessions.set(s, { uid: phone.uid, key: phone.key, at: Date.now(), used: false, top: 0, seen: new Set() });
  return { box: seal(phone.key, `ip-opened:${phone.uid}:${asked.n}`, { v: 1, s, run, at: Date.now(), pc: os.hostname(), urls: withOwn(ipData(), homeOrigins(addresses())), ...(outOn(ipData()?.notify?.phone) && { far: true }) }) };
}

const ID = /^[\w-]{16,64}$/;
async function ask(req: IncomingMessage, res: ServerResponse, body: Record<string, unknown>) {
  tidy();
  const { s, n } = body, its = sessions.get(String(s));
  if (!its) throw new Told(401, ""); // as after a new start of this program: the phone opens another one
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1) throw new Told(400, "");
  const good = wrong(req), asked = unseal(its.key, `ip-ask:${s}:${n}`, body.box);
  if (!asked) throw new Told(401, "");
  good();
  if (n <= its.top - WINDOW || its.seen.has(n)) throw new Told(409, "");
  its.seen.add(n);
  its.top = Math.max(its.top, n);
  for (const old of its.seen) if (old <= its.top - WINDOW) its.seen.delete(old);
  its.at = Date.now();
  its.used = true;
  const { uid, key } = its, say = (what: object) => ({ box: seal(key, `ip-reply:${s}:${n}`, { v: 1, ...what }) });
  if (asked.do === "command") {
    const { id, box, at } = asked, late = (ipData()?.notify?.phone?.minutes ?? 10) * M;
    if (typeof id !== "string" || !ID.test(id) || typeof box !== "string") throw new Told(400, "");
    if (typeof at !== "number" || Math.abs(Date.now() - at) > late) return say({ state: "late", at: Date.now() });
    return say({ state: ipCommand(uid, id, box) ? "ok" : "known" });
  }
  if (asked.do !== "wait") throw new Told(400, "");
  await gotNotices(ipData(), uid, asked.got);
  const after = asked.run === run && typeof asked.after === "number" ? asked.after : 0, only = asked.only === "notices";
  const look = () => ({ ...(only ? { rev: after, docs: [] } : since(uid, after)), notices: noticesOf(ipData(), uid) });
  its.stop?.abort();
  const mine = its.stop = new AbortController(), most = Math.min(WAIT, Math.max(0, Number(asked.most) || 0)), until = Date.now() + most;
  const gone = () => mine.abort();
  res.once("close", gone);
  let found = look();
  while (!found.docs.length && !found.notices.length && Date.now() < until && !mine.signal.aborted) {
    await news(uid, until - Date.now(), mine.signal);
    found = look();
  }
  res.off("close", gone);
  if (its.stop === mine) its.stop = undefined;
  if (ipPhone(uid)?.key !== key) throw new Told(401, "");
  return say({ run, at: Date.now(), ...found, sum: ipNumbers() });
}

// Whether an https address leads to this PC, and only to the port for phones: this program asks itself on that way.
const asking = new Set<string>(), secret = randomBytes(32), sumOf = (one: string) => createHmac("sha256", secret).update(one).digest("base64url");
export async function lookFrom(url: string): Promise<"ok" | "screen" | "away" | "unsafe"> {
  const one = randomBytes(32).toString("base64url");
  asking.add(one);
  try {
    const r = await fetch(`${url}/api/phone-ip/here/${one}`, { redirect: "manual", signal: AbortSignal.timeout(10 * S) }), its = r.ok ? await r.json() as { door?: boolean; sum?: string } : undefined;
    return its?.sum !== sumOf(one) ? "away" : its.door ? "ok" : "screen";
  } catch (e) {
    const code = String(((e as Error).cause as { code?: string } | undefined)?.code);
    return /CERT|SELF_SIGNED|ERR_TLS|ERR_SSL|EPROTO/.test(code) ? "unsafe" : "away";
  } finally { asking.delete(one); }
}

// True: it was one of these. The real line counts, never a forwarded address.
export function takePhoneIp(req: IncomingMessage, res: ServerResponse): boolean {
  const path = (req.url ?? "").split("?")[0], looked = /^\/api\/phone-ip\/here\/([\w-]{43})$/.exec(path)?.[1];
  if (looked && asking.has(looked)) return answer(res, 200, { door: cameByDoor(req.socket), sum: sumOf(looked) }), true;
  const what = /^\/api\/phone-ip\/(pair|open|ask)$/.exec(path)?.[1];
  if (!what) return false;
  const work = async () => {
    if (req.method !== "POST") throw new Told(405, "");
    if (!isOpen() || !(cameByDoor(req.socket) ? outOn : homeOn)(ipData()?.notify?.phone) || !mayCome(req.socket, true)) throw new Told(403, "");
    const body = await bodyOf(req);
    return what === "pair" ? pairIp(req, body) : what === "open" ? open(req, body) : ask(req, res, body);
  };
  void work().then((body) => answer(res, 200, body), (e: Error) => {
    if (!(e instanceof Told)) warn("phone over ip:", e.message);
    if (!req.complete) res.setHeader("connection", "close");
    answer(res, e instanceof Told ? e.status : 500);
  });
  return true;
}