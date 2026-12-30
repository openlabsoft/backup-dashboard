import { log, warn } from "./log";
import { forgetTests, syncTests } from "./test-hub";
import { actor } from "./actor";
import { FIXED } from "./fixed";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import os from "node:os";
import { WebSocket } from "ws";
import { type Limits, limitsNow } from "./limits";
import { INSIDE, isOpen, isOwn, reachView } from "./login";
import { tellPcs } from "./notify";
import { system } from "./platform";
import { bitOf, type Bit, PARTS, withBit } from "./news";
import { addAct, read, shared, update } from "./store";
import type { DepotView, JobView, Level, PcView, PcsView, System, TrashView } from "./types";
import { seal, type Sealed } from "./sealed";
import { version } from "./version";

// Several PCs on one page. One PC gives out a text; a dashboard where that text is put in connects to it and stays connected, and is looked after from there.
// A PC can do both at once: only its own backups are told on. It can be looked after from several. Each goes on by itself: a PC that has lost the other one makes its backups as before.
// The text holds a key that stays the same. Without it nobody gets in, and there is nothing else to type or to wait for. It also makes the connection private: see sealed.ts.
export type Known = { key: string; list: { id: string; name: string; system: System; hash: string; away?: string; disconnectedAt?: string }[]; gone?: string[] }; // of the PC that looks after others; gone: taken out, and to be told so; away: since when, once that was told
export type Boss = { name: string; addresses: string[]; key: string; id: string; secret: string }; // of a PC that is looked after; secret: that it is the same one again
type State = { ships?: boolean; jobs?: JobView[]; trash?: TrashView[]; limits?: Limits; depots?: DepotView[] };
type Hello = { v: number; id: string; secret: string; name: string; system: System };
type Order = { parcel?: boolean; do: number; method: string; url: string; level: Level; by?: string; body?: unknown };

const WAY = 2; // how the two talk; another number does not understand this one
const HEAD = "backup-dashboard-pc:";
const BEAT = 20 * 1000; // ms between two signs of life
const PATIENCE = 60 * 1000; // for an answer
const AWAY = Number(process.env.BACKUP_AWAY_MS) || FIXED.pcGone; // that a PC may be gone before it is told: it can be starting again, or be updated
const GLANCE = Math.min(30 * 1000, AWAY / 4);
const RARELY = 10 * 1000; // how often a PC tells how it stands while nobody looks

const hashOf = (text: string) => createHash("sha256").update(text).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ---- The PC that looks after others ----

type Page = { port: number; open: boolean }; // of a dashboard, and whether other devices get to it
type Line = { from: string; socket: WebSocket; way: Sealed; alive: boolean; at?: number; asked?: boolean; waits: Map<number, { done: (answer: { status: number; body: unknown }) => void; no: (e: Error) => void }> };
// at: the number of the last thing it told, when it tells only what has changed; asked: for everything again
const lines = new Map<string, Line>();
const states = new Map<string, State>(); // what each said last, also of one that is away
export const stirred = new Set<string>(); // those that said something, came or went since the page was last told: see board.ts
export const stateOf = (id: string) => states.get(id);
const stir = (id: string) => { stirred.add(id); shared.changed?.(); };
const versions = new Map<string, number | null>();
const pages = new Map<string, Page>();
let watched = false;
let orders = 0;

// Only an observed socket close has a time. The delayed notification (away) has its own clock.
// Keep changes visible during a write, and batch bursts of disconnects under the settings lock.
const pending = new Map<string, string | null>();
let writing: Promise<void> | undefined;
function remember(id: string, at: string | null) {
  pending.set(id, at);
  writing ??= saveTimes().catch((e) => console.error("PC connection times not saved", e)).finally(() => { writing = undefined; });
}
async function saveTimes() {
  while (pending.size) {
    const saved = await update((d) => {
      const batch = new Map(pending);
      for (const pc of d.pcs?.list ?? []) {
        const at = batch.get(pc.id);
        if (at === null) delete pc.disconnectedAt;
        else if (at) pc.disconnectedAt = at;
      }
      return batch;
    });
    for (const [id, at] of saved) if (pending.get(id) === at) pending.delete(id);
  }
}

// A dashboard knocks. Only one that has the text gets through, and never a web page: that says where it comes from.
export async function admit(socket: WebSocket, req: IncomingMessage) {
  socket.on("error", console.error);
  socket.pause(); // until the settings are read
  const { pcs } = await read();
  if (req.headers.origin || !isOwn(req) || !isOpen() || !pcs) { warn(`a PC from ${req.socket.remoteAddress} was not let in: ${req.headers.origin ? "a web page" : !isOpen() ? "other devices may not open this dashboard" : !pcs ? "nothing was copied here yet" : "another address"}`); socket.resume(); return socket.close(1008); }
  const sealing = seal(socket, "answers", pcs.key);
  socket.resume();
  const way = await sealing.catch(() => null); // another key, or no dashboard at all
  if (!way) return warn(`a PC from ${req.socket.remoteAddress} was not let in: it has another key, or an old version`);
  let id = "";
  way.hear((news) => {
    if (id) return listen(id, news);
    void welcome(socket, way, news as unknown as Hello, req.socket.remoteAddress ?? "").then((known) => { id = known; }, (e) => { console.error("PC not taken", e); socket.terminate(); });
  });
}

async function welcome(socket: WebSocket, way: Sealed, hello: Hello, from: string): Promise<string> {
  const { id, secret } = hello;
  const refuse = (why: string, gone = false) => { warn(`the PC "${hello.name}" from ${from} was refused: ${why}`); way.end({ no: why, gone }); return ""; };
  if (hello.v !== WAY) return refuse("두 PC의 프로그램 버전이 맞지 않음. 둘 다 최신 버전 필요");
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id) || typeof secret !== "string" || secret.length < 20) return refuse("연결 정보가 올바르지 않음");
  const name = String(hello.name ?? "").trim().slice(0, 60) || "PC";
  const kind = (["windows", "mac", "linux"] as const).find((one) => one === hello.system) ?? "linux";
  // One that is known and as before needs no new settings file: after a restart here thousands come back at once.
  const before = (await read()).pcs, old = before?.list.find((p) => p.id === id);
  const asBefore = !!old && !before!.gone?.includes(id) && old.name === name && old.system === kind && same(old.hash, hashOf(secret));
  const why = asBefore ? undefined : await update((d) => {
    const { pcs } = d;
    if (!pcs) return "연결 정보가 올바르지 않음";
    if (pcs.gone?.includes(id)) return "gone";
    const known = pcs.list.find((p) => p.id === id);
    if (known && !same(known.hash, hashOf(secret))) return "연결 정보가 올바르지 않음";
    if (known) return void Object.assign(known, { name, system: kind });
    pcs.list.push({ id, name, system: kind, hash: hashOf(secret) });
    addAct(d, null, `${name} PC 연결`);
  });
  if (why === "gone") return refuse("본부 PC에서 연결을 끊음", true);
  if (why) return refuse(why);
  lines.get(id)?.socket.terminate(); // the same one, come back before the old line was seen to be dead
  const line: Line = { from, socket, way, alive: true, waits: new Map() };
  lines.set(id, line);
  if (old?.disconnectedAt || pending.has(id)) remember(id, null);
  socket.on("pong", () => { line.alive = true; });
  const connected = Date.now();
  let silent = "";
  const beat = setInterval(() => {
    if (!line.alive) { silent = "no sign of life"; return socket.terminate(); }
    line.alive = false;
    socket.ping();
  }, BEAT);
  socket.on("close", (code) => {
    log(`the PC "${name}" is no longer connected (${silent || `code ${code}`}), after ${Math.round((Date.now() - connected) / 60000)} min`);
    clearInterval(beat);
    if (lines.get(id) === line) {
      lines.delete(id);
      remember(id, new Date().toISOString());
    }
    for (const { no } of line.waits.values()) no(new Error("PC와 연결이 끊김"));
    stir(id);
  });
  log(`the PC "${name}" is connected, from ${from}`);
  way.say({ ok: os.hostname(), watch: watched, parts: PARTS });
  void syncTests(id, through);
  stir(id);
  return id;
}

type StatePart = Omit<State, "jobs"> & { jobs?: Bit<JobView> };
function withPart(before: State | undefined, { jobs: bit, ...rest }: StatePart): State | null {
  if (!before) return null;
  const jobs = bit ? withBit(before.jobs ?? [], bit) : before.jobs;
  return jobs === null ? null : { ...before, ...rest, jobs };
}

function listen(id: string, news: Record<string, unknown>) {
  if (news.state) {
    const line = lines.get(id), whole = typeof news.part !== "number";
    const state = whole ? news.state as State : line?.at !== undefined && news.part === line.at + 1 ? withPart(states.get(id), news.state as StatePart) : null;
    // Something is missing in between. What comes until it told everything again is of no use.
    if (!state) {
      if (line && !line.asked) { line.asked = true; line.way.say({ whole: true }); }
      if (line) line.at = undefined;
      return;
    }
    if (line) Object.assign(line, { at: whole ? news.at : news.part, asked: false });
    states.set(id, state);
    if (whole || news.version !== undefined) versions.set(id, (news.version as number | null) ?? null);
    if (news.page) pages.set(id, news.page as Page);
    return stir(id);
  }
  if (news.bye) return void forget(id, false).catch(console.error);
  const line = lines.get(id);
  const wait = line?.waits.get(news.did as number);
  if (!wait) return;
  line!.waits.delete(news.did as number);
  wait.done({ status: Number(news.status) || 500, body: news.body });
}

// Tells when a PC has been away for long, and when it is back after that. All that are found at once go into one message.
const since = new Map<string, number>(); // when each was last here
let glanced = Date.now();
async function glance() {
  const now = Date.now();
  if (now - glanced > GLANCE * 3 + 5000) since.clear(); // this PC itself was asleep: they get their time to come back
  glanced = now;
  const { pcs } = await read();
  const lost: string[] = [], back: string[] = [];
  for (const { id, away } of pcs?.list ?? []) {
    if (lines.has(id)) {
      since.delete(id);
      if (away) back.push(id);
    } else {
      if (!since.has(id)) since.set(id, now);
      if (!away && now - since.get(id)! >= AWAY) lost.push(id);
    }
  }
  for (const [ids, here] of [[lost, false], [back, true]] as const) {
    if (!ids.length) continue;
    const told = await update((d) => (d.pcs?.list ?? []).filter((p) => ids.includes(p.id)).map((p) => {
      const at = here ? Date.parse(p.away!) : since.get(p.id) ?? now;
      if (here) delete p.away;
      else p.away = new Date(at).toISOString();
      addAct(d, null, here ? `${p.name} PC 다시 연결됨` : `${p.name} PC 연결 끊김`, here ? "ok" : "failed");
      return { name: p.name, at };
    }));
    if (told.length) tellPcs(told.map((p) => p.name), here, Math.min(...told.map((p) => p.at)));
  }
}
let glances: NodeJS.Timeout | undefined;

// Tells the others whether anybody looks: only then do they send every change at once.
export function watch(on: boolean) {
  if (on === watched) return;
  watched = on;
  for (const { way } of lines.values()) way.say({ watch: on });
}

// The backups and the trash of all PCs, each with the id of its PC. An id counts only once: this PC first.
export function together(known: Known | undefined, own: { jobs: JobView[]; trash: TrashView[]; depots: DepotView[] }) {
  const all = { jobs: [...own.jobs], trash: [...own.trash], depots: { "": own.depots } as Record<string, DepotView[]> }; // depots: by the id of the PC; none for one with an older version
  const taken = new Set([...own.jobs, ...own.trash].map((one) => one.id));
  const fresh = <T extends { id: string }>(list: T[] | undefined, pc: string) => (Array.isArray(list) ? list : []).filter((one) => typeof one?.id === "string" && !taken.has(one.id) && taken.add(one.id)).map((one) => ({ ...one, pc }));
  for (const { id } of known?.list ?? []) {
    all.jobs.push(...fresh(states.get(id)?.jobs, id));
    all.trash.push(...fresh(states.get(id)?.trash, id));
    const { depots } = states.get(id) ?? {};
    if (Array.isArray(depots)) all.depots[id] = depots.map((one) => ({ ...one, pc: id }));
  }
  return all;
}

// Does something on another PC in the name of a member here, who may do as much there as here.
export function through(id: string, level: Level, method: string, url: string, body: unknown, parcel = false): Promise<{ status: number; body: unknown }> {
  const line = lines.get(id);
  if (!line) return Promise.reject(new Error("PC와 연결이 끊김"));
  const order: Order = { parcel, do: ++orders, method, url, level, by: actor(), ...(body !== undefined && { body }) };
  return new Promise<{ status: number; body: unknown }>((done, no) => {
    const timer = setTimeout(() => { line.waits.delete(order.do); no(new Error("PC가 응답하지 않음")); }, PATIENCE);
    line.waits.set(order.do, { done: (answer) => { clearTimeout(timer); done(answer); }, no: (e) => { clearTimeout(timer); no(e); } });
    line.way.say(order);
  });
}

// Google's sign-in for a backup on another PC, done in the browser here. It comes back to this PC, by the state in its address.
const HELD = 10 * 60 * 1000;
const signing = new Map<string, { pc: string; level: Level; at: number }>();
export function handOn(pc: string, level: Level, url: unknown) {
  const state = typeof url === "string" && URL.canParse(url) ? new URL(url).searchParams.get("state") : null;
  for (const [key, one] of signing) if (Date.now() - one.at > HELD) signing.delete(key);
  if (state) signing.set(state, { pc, level, at: Date.now() });
}
// Hands what Google said to the PC it is for. False: it is for this one.
export async function handed(query: URLSearchParams): Promise<boolean> {
  const state = query.get("state") ?? "", one = signing.get(state);
  if (!one) return false;
  signing.delete(state);
  const { status, body } = await through(one.pc, one.level, "POST", "/api/jobs/connected", { query: query.toString() });
  if (status >= 400) throw new Error((body as { error?: string } | null)?.error ?? "연결 실패");
  return true;
}

// The address of the dashboard on another PC, once it was seen to answer.
export async function pageOf(id: string): Promise<string> {
  const line = lines.get(id), page = pages.get(id);
  if (!line) throw new Error("PC와 연결이 끊김");
  if (!page) throw new Error("그 PC의 프로그램 버전업 필요");
  if (!page.open) throw new Error("그 PC에서 \"다른 PC나 폰에서도 열기\"가 꺼져 있음. 위치는 그 PC의 대시보드 설정 > 로그인");
  const from = line.from.replace(/^::ffff:/, "");
  const url = `http://${from.includes(":") ? `[${from}]` : from}:${page.port}`;
  await fetch(url, { signal: AbortSignal.timeout(4000) }).catch(() => { throw new Error(`그 PC의 방화벽에서 포트 ${page.port}번 닫힘 (${url})`); });
  return url;
}

// The text for the other PCs. It stays the same, for as many as there are.
export async function invite(host?: string): Promise<string> {
  if (!isOpen()) throw new Error("\"다른 기기에서 열기\"가 꺼져 있어 연결 불가. 대시보드 설정 > 로그인");
  const key = await update((d) => (d.pcs ??= { key: randomBytes(24).toString("base64url"), list: [] }).key);
  // The address it was opened with comes first: that one works from somewhere else already.
  const own = host && !/^(localhost|127\.|\[)/.test(host) ? [`http://${host}`] : [];
  const addresses = [...new Set([...own, ...reachView().addresses])];
  if (!addresses.length) throw new Error("이 PC의 네트워크 주소를 찾지 못함");
  return HEAD + Buffer.from(JSON.stringify({ a: addresses, k: key })).toString("base64url");
}

// Takes a PC out. One that is away hears of it when it comes back.
export async function forget(id: string, tell = true) {
  await update((d) => {
    const found = d.pcs?.list.find((p) => p.id === id);
    if (!found) throw new Error("없는 PC");
    d.pcs!.list = d.pcs!.list.filter((p) => p !== found);
    if (d.testCuts) d.testCuts = d.testCuts.filter((c) => c.pc !== id);
    if (tell && !lines.has(id)) d.pcs!.gone = [...(d.pcs!.gone ?? []), id].slice(-200);
    addAct(d, null, `${found.name} PC 연결 끊음`, "off");
  });
  const line = lines.get(id);
  lines.delete(id);
  pending.delete(id);
  line?.way.end(tell ? { no: "본부 PC에서 연결을 끊음", gone: true } : undefined);
  states.delete(id);
  forgetTests(id);
  versions.delete(id);
  pages.delete(id);
  stir(id);
}

const BAD = ["failed", "retry", "late", "disconnected", "space"];
function sum(jobs: JobView[] = []) {
  const count = (of: string[]) => jobs.filter((j) => of.includes(j.status)).length;
  const next = jobs.flatMap((j) => (j.enabled && j.next ? [j.next] : [])).sort()[0] ?? null;
  return { count: jobs.length, ok: count(["ok"]), bad: count(BAD), busy: count(["running", "queued"]), next };
}

// How all of them stand, this one first.
export const hereView = (own: JobView[] | undefined): PcView => ({ id: "", name: os.hostname(), system, ships: true, online: true, version: null, limits: { ...limitsNow() }, ...sum(own) });
export function farView({ id, name, system: kind, disconnectedAt }: Pick<Known["list"][number], "id" | "name" | "system" | "disconnectedAt">): PcView {
  const online = lines.has(id), at = pending.has(id) ? pending.get(id) : disconnectedAt;
  return { id, name, system: kind, online, ...(!online && at && { disconnectedAt: at }), ships: states.get(id)?.ships, version: versions.get(id) ?? null, limits: states.get(id)?.limits, ...sum(states.get(id)?.jobs) };
}
export const bossesView = (bosses: Boss[] = []): PcsView["bosses"] => bosses.map(({ id, name }) => ({ id, name, online: !!links.get(id)?.line }));
export const pcsView = (known: Known | undefined, bosses: Boss[] | undefined, own: JobView[] | undefined): PcsView => ({ list: [hereView(own), ...(known?.list ?? []).map(farView)], bosses: bossesView(bosses) });

// ---- A PC that is looked after ----

// One for each PC that looks after this one, by the id this one has there. line: once that has said yes; eager: somebody looks there; open: what was told of how this one is opened.
type Link = { why?: string; open?: boolean; line: Sealed | null; eager: boolean; told: number; before: string; parts?: boolean; sent?: Sent; at: number; tries: number; again?: NodeJS.Timeout; over: boolean }; // why: the last problem, logged once; parts: it takes only what has changed; sent: what it has, at: the number of that
type Sent = { jobs: JobView[]; trash: string; depots: string; limits: string; version: string; page: string };
const links = new Map<string, Link>();
const linkOf = (): Link => ({ line: null, eager: false, told: 0, before: "", at: 0, tries: 0, over: false });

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
export async function report({ jobs, trash, depots }: State) {
  if (!jobs) return;
  const number = await version(false).then((v) => v.number, () => null);
  const news = { state: { ships: true, jobs, trash, depots, limits: limitsNow() }, version: number, page: { port: Number(process.env.PORT), open: isOpen() } satisfies Page };
  const text = JSON.stringify(news);
  // As it is now, once and for all: some of it goes on changing while a backup runs.
  const kept = JSON.parse(text) as typeof news & { state: { jobs: JobView[] } };
  const now = (): Sent => ({ jobs: [...kept.state.jobs], trash: JSON.stringify(trash), depots: JSON.stringify(depots), limits: JSON.stringify(kept.state.limits), version: JSON.stringify(number), page: JSON.stringify(kept.page) });
  for (const link of links.values()) {
    if (!due(link)) continue;
    link.told = Date.now();
    link.open = isOpen();
    if (text === link.before) continue;
    link.before = text;
    if (!link.parts) { link.line!.say(news); continue; }
    const { sent } = link, next = now();
    link.sent = next;
    if (!sent) { link.line!.say({ ...news, at: ++link.at }); continue; }
    const changed = (key: Exclude<keyof Sent, "jobs">) => sent[key] !== next[key];
    const bit = bitOf(sent.jobs, next.jobs);
    link.line!.say({
      part: ++link.at,
      state: { ...(bit && { jobs: bit }), ...(changed("trash") && { trash }), ...(changed("depots") && { depots }), ...(changed("limits") && { limits: kept.state.limits }) },
      ...(changed("version") && { version: number }),
      ...(changed("page") && { page: kept.page }),
    });
  }
}

// What may be asked from there: what belongs to the backups, the room they take their restore drills and the records of what was done. Not the log, the members, the keys, where notices go or how the dashboard is reached.
const MAY = /^\/api\/(jobs|check|disks|drills|logs|depots|ship)(\/|$)/;
async function obey(line: Sealed, { do: did, method, url, level, by, body, parcel }: Order) {
  const answer = (status: number, body: unknown) => line.say({ did, status, body });
  try {
    const base = `http://127.0.0.1:${process.env.PORT}`;
    const to = new URL(url, base); // as it will really be asked for
    const path = decodeURIComponent(to.pathname).toLowerCase().replace(/\/+$/, "");
    if (to.origin !== base || !MAY.test(path) || path.includes("..") || path.includes("//")) return answer(403, { error: "다른 PC에서는 사용 불가" });
    // Only the hub's transfer loop may exchange pieces. A forwarded browser request cannot start a second hop.
    if (path.startsWith("/api/ship") && (!parcel || method !== "POST" || !/^\/api\/ship\/(offer|names|read|close|leave|accept|list|write|finish|step|abort)$/.test(path))) return answer(403, { error: "권한 없음" });
    const look = method === "GET" || method === "HEAD";
    // Through the same door as everybody else: the level is looked at there.
    const r = await fetch(to, { method, headers: { ...INSIDE, "x-backup-level": level, "x-backup-by": encodeURIComponent(String(by ?? "")), "content-type": "application/json" }, ...(!look && { body: JSON.stringify(body ?? {}) }), signal: AbortSignal.timeout(PATIENCE) });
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
            done(news.ok);
          }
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
function keep(id: string, link: Link) {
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
function end(link: Link, last?: unknown) {
  link.over = true;
  clearTimeout(link.again);
  const { line } = link;
  link.line = null;
  line?.end(last);
}
export function startPcs() {
  void read().then(({ bosses }) => {
    for (const { id } of bosses ?? []) {
      const link = linkOf();
      links.set(id, link);
      keep(id, link);
    }
  }).catch((e) => console.error("not connected to the other PCs", e));
  glances = setInterval(() => void glance().catch((e) => console.error("PCs not looked at", e)), GLANCE);
}
export function stopPcs() {
  clearInterval(glances);
  for (const link of links.values()) end(link);
  links.clear();
  const closing = [...lines.values()];
  lines.clear(); // stopping this dashboard is not an observed loss of a remote PC
  for (const { socket } of closing) socket.terminate();
  return writing;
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
