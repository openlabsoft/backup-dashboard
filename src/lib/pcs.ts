import { receiveLists } from "./list-parts";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import os from "node:os";
import { WebSocket } from "ws";
import { actor } from "./actor";
import { alarm, onSlept } from "./clock";
import { FIXED } from "./fixed";
import { limitsNow } from "./limits";
import { log, warn } from "./log";
import { isOpen, isOwn, reachView } from "./login";
import { type Bit, PARTS, withBit } from "./news";
import { tellPcs } from "./notify";
import { BEAT, type Boss, end, HEAD, type Hello, keep, linkOf, links, type Order, type Page, PATIENCE, type State, WAY } from "./pc-link";
import { system } from "./platform";
import { seal, type Sealed } from "./sealed";
import { addAct, read, shared, update } from "./store";
import { forgetTests } from "./test-hub";
import type { DepotView, JobView, Level, PcsView, PcView, System, TrashView } from "./types";

// Several PCs on one page. One PC gives out a text; a dashboard where that text is put in connects to it and stays connected, and is looked after from there.
// A PC can do both at once: only its own backups are told on. It can be looked after from several. Each goes on by itself: a PC that has lost the other one makes its backups as before.
// The text holds a key that stays the same. Without it nobody gets in, and there is nothing else to type or to wait for. It also makes the connection private: see sealed.ts.
export type Known = { key: string; list: { id: string; name: string; system: System; hash: string; away?: string; disconnectedAt?: string }[]; gone?: string[] }; // of the PC that looks after others; gone: taken out, and to be told so; away: since when, once that was told
const AWAY = Number(process.env.BACKUP_AWAY_MS) || FIXED.pcGone; // that a PC may be gone before it is told: it can be starting again, or be updated
const GLANCE = Math.min(30 * 1000, AWAY / 4); // those that come or go within this time are told in one message

const hashOf = (text: string) => createHash("sha256").update(text).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
type Line = { seen: string; from: string; socket: WebSocket; way: Sealed; alive: boolean; at?: number; asked?: boolean; waits: Map<number, { done: (answer: { status: number; body: unknown }) => void; no: (e: Error) => void }> };
// at: the number of the last thing it told, when it tells only what has changed; asked: for everything again
const lines = new Map<string, Line>();
const states = new Map<string, State>(); // what each said last, also of one that is away
export const stirred = new Set<string>(); // those that said something, came or went since the page was last told: see board.ts
export const contactOf = (id: string) => lines.get(id)?.seen;
export const stateOf = (id: string) => states.get(id);
const stir = (id: string) => { stirred.add(id); shared.changed?.(); };
const versions = new Map<string, number | null>();
const pages = new Map<string, Page>();
let phone = false;
export function watchPhone(on: boolean) {
  if (phone === on) return;
  phone = on;
  for (const { way } of lines.values()) way.say({ phone });
}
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
  const receive = receiveLists();
  way.hear((news) => {
    if (id) {
      const packet = receive(news);
      if (packet) listen(id, packet);
      return;
    }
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
  const line: Line = { seen: new Date().toISOString(), from, socket, way, alive: true, waits: new Map() };
  lines.set(id, line);
  if (old?.disconnectedAt || pending.has(id)) remember(id, null);
  if (old?.away) glanceBy(Date.now() + GLANCE);
  socket.on("pong", () => { line.alive = true; line.seen = new Date().toISOString(); });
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
      since.set(id, Date.now());
      glanceBy(Date.now() + AWAY + GLANCE);
    }
    for (const { no } of line.waits.values()) no(new Error("PC와 연결이 끊김"));
    stir(id);
  });
  log(`the PC "${name}" is connected, from ${from}`);
  way.say({ ok: os.hostname(), watch: watched, phone, parts: PARTS, lists: true });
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
    if (line) Object.assign(line, { seen: new Date().toISOString(), at: whole ? news.at : news.part, asked: false });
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
let glanceAt = Infinity;
const glances = alarm(() => { glanceAt = Infinity; void glance().catch((e) => { console.error("PCs not looked at", e); glanceBy(Date.now() + GLANCE); }); });
const glanceBy = (at: number) => { if (at < glanceAt) glances(glanceAt = at); };
async function glance() {
  const now = Date.now();
  const { pcs } = await read();
  const lost: string[] = [], back: string[] = [];
  let next = Infinity;
  for (const { id, away } of pcs?.list ?? []) {
    if (lines.has(id)) {
      since.delete(id);
      if (away) back.push(id);
    } else {
      if (!since.has(id)) since.set(id, now);
      if (away) continue;
      if (now - since.get(id)! >= AWAY) lost.push(id);
      else next = Math.min(next, since.get(id)! + AWAY + GLANCE);
    }
  }
  glanceBy(next);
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
let awake: (() => void) | undefined;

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
export function through(id: string, level: Level, method: string, url: string, body: unknown, parcel: boolean | "phone" | "admin" = false): Promise<{ status: number; body: unknown }> {
  const line = lines.get(id);
  if (!line) return Promise.reject(new Error("PC와 연결이 끊김"));
  const order: Order = { parcel: parcel === true, ...(parcel === "phone" && { phoneRead: true }), ...(parcel === "admin" && { admin: true }), do: ++orders, method, url, level, by: actor(), ...(body !== undefined && { body }) };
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

// How all of them stand, this one first.
export const hereView = (own: JobView[] | undefined): PcView => ({ id: "", name: os.hostname(), system, ships: true, online: true, version: null, limits: { ...limitsNow() }, count: own?.length ?? 0 });
export function farView({ id, name, system: kind, disconnectedAt }: Pick<Known["list"][number], "id" | "name" | "system" | "disconnectedAt">): PcView {
  const online = lines.has(id), at = pending.has(id) ? pending.get(id) : disconnectedAt;
  return { id, name, system: kind, online, ...(!online && at && { disconnectedAt: at }), ships: states.get(id)?.ships, version: versions.get(id) ?? null, limits: states.get(id)?.limits, count: states.get(id)?.jobs?.length ?? 0 };
}
export const bossesView = (bosses: Boss[] = []): PcsView["bosses"] => bosses.map(({ id, name }) => ({ id, name, online: !!links.get(id)?.line }));
export const pcsView = (known: Known | undefined, bosses: Boss[] | undefined, own: JobView[] | undefined): PcsView => ({ list: [hereView(own), ...(known?.list ?? []).map(farView)], bosses: bossesView(bosses) });
export function startPcs() {
  void read().then(({ bosses }) => {
    for (const { id } of bosses ?? []) {
      const link = linkOf();
      links.set(id, link);
      keep(id, link);
    }
  }).catch((e) => console.error("not connected to the other PCs", e));
  awake = onSlept((stood) => { if (stood < 0 || stood > 60_000) since.clear(); glances(glanceAt = Date.now() + GLANCE); }); // this PC itself was asleep: they get their time to come back
  glanceBy(Date.now() + GLANCE);
}
export function stopPcs() {
  awake?.();
  glances();
  for (const link of links.values()) end(link);
  links.clear();
  const closing = [...lines.values()];
  lines.clear(); // stopping this dashboard is not an observed loss of a remote PC
  for (const { socket } of closing) socket.terminate();
  return writing;
}
