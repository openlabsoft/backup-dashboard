import { listMessages } from "./list-parts";
import { randomBytes, randomUUID } from "node:crypto";
import os from "node:os";
import { WebSocket } from "ws";
import { type Limits, limitsNow } from "./limits";
import { log, warn } from "./log";
import { INSIDE, isOpen } from "./login";
import { bitOf, PARTS } from "./news";
import { system } from "./platform";
import { seal, type Sealed } from "./sealed";
import { addAct, read, shared, update } from "./store";
import type { DepotView, JobView, Level, System, TrashView } from "./types";
import { version } from "./version";

// The side of a PC that is looked after by others, see pcs.ts: it connects to them, tells how it stands and does what it is asked for.

export type Boss = { name: string; addresses: string[]; key: string; id: string; secret: string }; // of a PC that is looked after; secret: that it is the same one again
export type State = { noticeFailures?: { name: string; reason: string; since: number; began?: number }[]; phone?: { id: string; counts?: import("./relay-counts").Counts; transfers?: import("./operations").Operation[]; eggs?: Record<string, import("./relay-eggs").EggState>; safety?: Record<string, import("./relay-safety").Told>; lodgers?: import("./lodgers").Lodger[]; disks: { name: string; free: number; size: number; full?: import("./relay-pcs").Full }[]; filling?: Record<string, import("./disk-trend").Trend> }; ships?: boolean; jobs?: JobView[]; trash?: TrashView[]; limits?: Limits; depots?: DepotView[] };
export type Hello = { v: number; id: string; secret: string; name: string; system: System };
export type Order = { admin?: boolean; phoneRead?: boolean; parcel?: boolean; do: number; method: string; url: string; level: Level; by?: string; body?: unknown };

export const WAY = 2; // how the two talk; another number does not understand this one
export const HEAD = "backup-dashboard-pc:";
export const BEAT = 20 * 1000; // ms between two signs of life
export const PATIENCE = 60 * 1000; // for an answer
const RARELY = 10 * 1000; // how often a PC tells how it stands while nobody looks

// ---- The PC that looks after others ----

export type Page = { port: number; open: boolean }; // of a dashboard, and whether other devices get to it

// ---- A PC that is looked after ----

// One for each PC that looks after this one, by the id this one has there. line: once that has said yes; eager: somebody looks there; open: what was told of how this one is opened.
const pagedLines = new WeakSet<Sealed>();
function say(line: Sealed, answer: unknown) {
  if (!pagedLines.has(line)) return line.say(answer);
  for (const text of listMessages(answer)) line.say(JSON.parse(text));
}

type Link = { phone?: boolean; why?: string; open?: boolean; line: Sealed | null; eager: boolean; told: number; before: string; parts?: boolean; sent?: Sent; at: number; tries: number; again?: NodeJS.Timeout; over: boolean }; // why: the last problem, logged once; parts: it takes only what has changed; sent: what it has, at: the number of that
type Sent = { noticeFailures: string; phone?: string; jobs: JobView[]; trash: string; depots: string; limits: string; version: string; page: string };
export const links = new Map<string, Link>();
export const linkOf = (): Link => ({ line: null, eager: false, told: 0, before: "", at: 0, tries: 0, over: false });

// There, but it does not have the same key, or is too old for a private connection.
class Sealless extends Error {
  constructor() { super("본부 PC가 이 연결 정보를 받지 않음. 새로 복사한 연결 정보와 두 PC 모두 최신 버전 필요"); }
}
class Refused extends Error {
  constructor(message: string, public gone: boolean) { super(message); }
}

// Whether another PC should hear now how this one stands.
const due = (link: Link) => !!link.line && (link.eager || link.open !== isOpen() || Date.now() - link.told > RARELY);
export const wanted = () => [...links.values()].some(due);
// Whether somebody looks there, and when another PC that nobody looks at may hear the next time.
export const eager = () => [...links.values()].some((link) => !!link.line && link.eager);
export const reportAt = () => Math.min(...[...links.values()].map((link) => (link.line ? link.told + RARELY + 1 : Infinity)));
export const wantsPhone = () => [...links.values()].some(link => link.line && link.phone);
export async function report({ jobs, trash, depots, phone, noticeFailures = [] }: State) {
  if (!jobs) return;
  const number = await version(false).then((v) => v.number, () => null);
  const base = { state: { ships: true, jobs, trash, depots, noticeFailures, limits: limitsNow() }, version: number, page: { port: Number(process.env.PORT), open: isOpen() } satisfies Page };
  const packet = (extra?: State["phone"]) => {
    const news = { ...base, state: { ...base.state, phone: extra } };
    const text = JSON.stringify(news);
    const kept = JSON.parse(text) as typeof news & { state: { jobs: JobView[] } };
    const now = (): Sent => ({ noticeFailures: JSON.stringify(noticeFailures), phone: JSON.stringify(extra), jobs: [...kept.state.jobs], trash: JSON.stringify(trash), depots: JSON.stringify(depots), limits: JSON.stringify(kept.state.limits), version: JSON.stringify(number), page: JSON.stringify(kept.page) });
    return { news, text, kept, now };
  };
  let plain: ReturnType<typeof packet> | undefined, full: ReturnType<typeof packet> | undefined;
  for (const link of links.values()) {
    if (!due(link)) continue;
    const { news, text, kept, now } = link.phone ? full ??= packet(phone) : plain ??= packet();
    link.told = Date.now();
    link.open = isOpen();
    if (text === link.before) continue;
    link.before = text;
    if (!link.parts) { say(link.line!, news); continue; }
    const { sent } = link, next = now();
    link.sent = next;
    if (!sent) { say(link.line!, { ...news, at: ++link.at }); continue; }
    const changed = (key: Exclude<keyof Sent, "jobs">) => sent[key] !== next[key];
    const bit = bitOf(sent.jobs, next.jobs);
    say(link.line!, {
      part: ++link.at,
      state: { ...(changed("noticeFailures") && { noticeFailures }), ...(changed("phone") && { phone: news.state.phone }), ...(bit && { jobs: bit }), ...(changed("trash") && { trash }), ...(changed("depots") && { depots }), ...(changed("limits") && { limits: kept.state.limits }) },
      ...(changed("version") && { version: number }),
      ...(changed("page") && { page: kept.page }),
    });
  }
}

// What may be asked from there: what belongs to the backups, the room they take their restore drills and the records of what was done. Not the log, the members, the keys, where notices go or how the dashboard is reached.
const MAY = /^\/api\/(jobs|check|disks|drills|explore|logs|depots|ship)(\/|$)/;
async function obey(line: Sealed, { do: did, method, url, level, by, body, parcel, phoneRead, admin }: Order) {
  const answer = (status: number, body: unknown) => say(line, { did, status, body });
  try {
    const base = `http://127.0.0.1:${process.env.PORT}`;
    const to = new URL(url, base); // as it will really be asked for
    const path = decodeURIComponent(to.pathname).toLowerCase().replace(/\/+$/, "");
    if (to.origin !== base || !MAY.test(path) || path.includes("..") || path.includes("//")) return answer(403, { error: "다른 PC에서는 사용 불가" });
    // Only the hub's transfer loop may exchange pieces. A forwarded browser request cannot start a second hop.
    if (path.startsWith("/api/ship") && (!parcel || method !== "POST" || !/^\/api\/ship\/(offer|names|read|close|leave|accept|list|write|finish|step|abort)$/.test(path))) return answer(403, { error: "권한 없음" });
    // The same for the containers of restore drills.
    if (path.startsWith("/api/drills/box") && (!parcel || method !== "POST" || !/^\/api\/drills\/box\/(look|open|do|write|end|step|see|close|drop|live|turn|setup)$/.test(path))) return answer(403, { error: "권한 없음" });
    const look = method === "GET" || method === "HEAD";
    // Through the same door as everybody else: the level is looked at there.
    const r = await fetch(to, { method, headers: { ...INSIDE, ...(phoneRead && { "x-backup-phone": "read" }), ...(admin && { "x-backup-admin": "yes" }), "x-backup-level": level, "x-backup-by": encodeURIComponent(String(by ?? "")), "content-type": "application/json" }, ...(!look && { body: JSON.stringify(body ?? {}) }), signal: AbortSignal.timeout(PATIENCE) });
    answer(r.status, await r.json().catch(() => null));
  } catch (e) {
    console.error("order from the other PC", e);
    answer(500, { error: "처리 실패" });
  }
}

// Connects to one address and is done once the other side has said yes.
function dial(address: string, { key, id, secret }: Pick<Boss, "key" | "id" | "secret">, link: Link): Promise<string> {
  return new Promise((done, no) => {
    const socket = new WebSocket(`${address.replace(/^http/, "ws")}/api/link`, { handshakeTimeout: 6000 });
    let quiet: NodeJS.Timeout | undefined;
    const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => socket.terminate(), BEAT * 3); };
    alive();
    let problem: Error = new Error("본부 PC에 연결할 수 없음");
    let own: Sealed | null = null;
    socket.on("ping", alive);
    socket.on("error", (e) => { problem = Object.assign(new Error("본부 PC에 연결할 수 없음"), { cause: e }); });
    socket.on("open", () => {
      const sealing = seal(socket, "asks", key);
      sealing.then((way) => {
        own = way;
        way.hear((news) => {
          alive();
          if (news.no) {
            problem = new Refused(String(news.no), !!news.gone);
            if (news.gone && link.line === way) void leave(id, false).catch(console.error);
            return;
          }
          if (typeof news.ok === "string") {
            if (link.over) return way.end();
            log(`connected to the main PC "${news.ok}" at ${address}`);
            Object.assign(link, { line: way, tries: 0, before: "", told: 0, why: "", parts: news.parts === PARTS, sent: undefined, at: 0 });
            if (news.lists === true) pagedLines.add(way);
            done(news.ok);
          }
          if (typeof news.phone === "boolean") { link.phone = news.phone; shared.changed?.(); }
          if (typeof news.watch === "boolean") link.eager = news.watch;
          if (news.whole && link.line === way) { Object.assign(link, { sent: undefined, before: "", told: 0 }); return shared.changed?.(); }
          if (news.ok || news.watch) return shared.changed?.();
          if (link.line === way && typeof news.do === "number") void obey(way, news as unknown as Order);
        });
        way.say({ v: WAY, id, secret, name: os.hostname(), system } satisfies Hello);
      }, () => { problem = new Sealless(); });
    });
    socket.on("close", (code) => {
      if (own && link.line === own) log(`the line to the main PC at ${address} is gone (code ${code})${link.over ? "" : ", connecting again"}`);
      clearTimeout(quiet);
      setImmediate(() => no(problem)); // nothing, when it had been connected
      if (!own || link.line !== own) return;
      link.line = null;
      shared.changed?.();
      if (!link.over) keep(id, link);
    });
  });
}

async function reach(boss: Pick<Boss, "addresses" | "key" | "id" | "secret">, link: Link) {
  let problem: unknown = new Error("본부 PC에 연결할 수 없음");
  for (const address of boss.addresses) {
    try {
      return await dial(address, boss, link);
    } catch (e) {
      problem = e;
      if (e instanceof Refused) break;
    }
  }
  throw problem;
}

// Stays connected: tries again, at first soon and then once a minute.
export function keep(id: string, link: Link) {
  clearTimeout(link.again);
  link.again = setTimeout(async () => {
    const boss = (await read().catch(() => null))?.bosses?.find((b) => b.id === id);
    if (link.over || link.line) return;
    await (boss ? reach(boss, link) : Promise.reject(new Error("settings not read"))).catch((e) => {
      if (link.over) return;
      if (e instanceof Refused && e.gone) return leave(id, false).catch(console.error);
      const why = `${(e as Error).message}${(e as Error).cause ? ` (${((e as Error).cause as Error).message})` : ""}`;
      if (why !== link.why) warn(`main PC "${boss?.name ?? id}" not reached, trying again until it is: ${why}`);
      link.why = why;
      link.tries++;
      keep(id, link);
    });
  }, Math.min(60000, 1000 * 2 ** Math.min(link.tries, 6)));
}
export function end(link: Link, last?: unknown) {
  link.over = true;
  clearTimeout(link.again);
  const { line } = link;
  link.line = null;
  line?.end(last);
}

function parse(text: unknown): Pick<Boss, "addresses" | "key"> {
  const bad = new Error("연결 정보가 올바르지 않음. 본부 PC의 \"연결 정보 복사\"로 복사한 내용 필요");
  const [, code] = /backup-dashboard-pc:([\w-]+)/.exec(typeof text === "string" ? text.slice(0, 5000) : "") ?? [];
  if (!code) throw bad;
  try {
    const { a, k } = JSON.parse(Buffer.from(code, "base64url").toString()) as { a: string[]; k: string };
    if (!/^[\w-]{20,100}$/.test(k) || !a.length || a.length > 20 || !a.every((one) => /^http:\/\/[\w.-]+(:\d+)?$/.test(one))) throw bad;
    return { addresses: a, key: k };
  } catch {
    throw bad;
  }
}

// The text was put in here: from now on this PC is looked after from there too.
export async function join(text: unknown) {
  const to = parse(text);
  const { pcs, bosses } = await read();
  if (bosses?.some((b) => b.key === to.key)) throw new Error("이미 연결된 본부 PC");
  if (pcs?.key === to.key) throw new Error("이 PC에서 복사한 연결 정보. 다른 PC에 붙여 넣기 필요");
  const link = linkOf();
  const next = { ...to, id: randomUUID(), secret: randomBytes(24).toString("base64url") };
  const name = await reach(next, link).catch((e) => {
    throw e instanceof Refused || e instanceof Sealless ? e : new Error(`본부 PC에 연결할 수 없음 (${to.addresses.map((a) => a.replace("http://", "")).join(", ")}). 전원, 네트워크, 방화벽 문제`);
  });
  links.set(next.id, link);
  await update((d) => { (d.bosses ??= []).push({ ...next, name }); addAct(d, null, `본부 PC에 연결 (${name})`); });
}

// No longer looked after from there.
export async function leave(id: string, tell = true) {
  const link = links.get(id);
  links.delete(id);
  if (link) end(link, tell ? { bye: true } : undefined);
  await update((d) => {
    const boss = d.bosses?.find((b) => b.id === id);
    if (!boss) return;
    addAct(d, null, `본부 PC와 연결 끊음 (${boss.name})`, "off");
    d.bosses = d.bosses!.filter((b) => b !== boss);
  });
}
