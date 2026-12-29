import { createHash, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import os from "node:os";
import path from "node:path";
import { addAct, dataDir, read, shared, update } from "./store";
import type { KeyView, Level, MemberView, ReachView } from "./types";

// Everyone signs in. The first one to come, on the PC the dashboard runs on, becomes the administrator. Whoever signs up after that sees nothing
// until the administrator lets them in and says how much they may do. Other devices can open the dashboard unless that was switched off.
type Member = { id: string; name: string; salt: string; hash: string; level: Level; waits?: boolean; at: string };
type Key = KeyView & { member: string; hash: string };
export type Login = { open: boolean; key: string; members: Member[]; keys?: Key[] }; // key: signs the cookies
type Older = { open: boolean; name: string; salt: string; hash: string; key: string }; // up to version 21 there was only one name

const COOKIE = "backup_dashboard";
const STAY = 30 * 24 * 60 * 60 * 1000;
const TRIES = 5; // wrong ones, or new names, from one device
const REST = 60 * 1000; // that it then has to wait
const SHORTEST = 8;
const MOST = 50; // members, with those who wait
const MOST_KEYS = 20; // of one member
const ORDER: Level[] = ["view", "edit", "delete", "admin"];

let login: Login | undefined; // as in the settings file: looked at for every request
export async function loadLogin() {
  const saved = (await read()).login as Login | Older | undefined;
  login = !saved ? undefined : "members" in saved ? saved : { open: saved.open, key: saved.key, members: [{ id: randomUUID(), name: saved.name, salt: saved.salt, hash: saved.hash, level: "admin", at: new Date().toISOString() }] };
  if (login && login !== saved) await update((d) => { d.login = login; });
  return isOpen();
}
async function change(work: (l: Login) => void, act?: string, tone: "did" | "off" = "did") {
  const next: Login = structuredClone(login ?? { open: true, key: randomBytes(32).toString("base64"), members: [] });
  work(next);
  await update((d) => {
    if (act) addAct(d, null, act, tone);
    d.login = next;
  });
  login = next;
  shared.changed?.();
}

const hashOf = (password: string, salt: string) => new Promise<Buffer>((done, no) => scrypt(password.normalize("NFC"), salt, 32, (e, key) => (e ? no(e) : done(key))));
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
// With the password in it: a new one signs that member out everywhere.
const sign = (m: Member, until: string) => createHmac("sha256", login!.key).update(`${until} ${m.id} ${m.hash}`).digest("base64url");

// The browser of this PC itself, by its own address: a website cannot make another name point here.
const at = (req: IncomingMessage) => req.socket.remoteAddress ?? "";
export const isHere = (req: IncomingMessage) => /^(::ffff:)?127\.|^::1$/.test(at(req)) && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "");
// Never another website's request.
export const isOwn = ({ headers: { host, origin } }: IncomingMessage) => !origin || origin === `http://${host}`;
export const isOpen = () => login?.open ?? true; // on from the start: nobody sees anything without signing in
// There is no administrator yet: whoever is at the PC itself becomes one.
export const isFirst = (req: IncomingMessage) => isOwn(req) && isHere(req) && !login?.members.some((m) => m.level === "admin");

// Who asks, once let in.
export function member(req: IncomingMessage): Member | undefined {
  if (!login || !isOwn(req) || !(isHere(req) || login.open)) return undefined;
  const [, until, id, mark] = /(?:^|;\s*)backup_dashboard=(\d+)\.([\w-]+)\.([\w-]+)/.exec(req.headers.cookie ?? "") ?? [];
  const who = login.members.find((m) => m.id === id && !m.waits);
  return who && Number(until) > Date.now() && same(Buffer.from(mark), Buffer.from(sign(who, until))) ? who : undefined;
}
export const atLeast = (who: Member | undefined, level: Level) => !!who && ORDER.indexOf(who.level) >= ORDER.indexOf(level);

// How much a request takes. What is not named here is for the administrator.
export function needs(method: string, url: string): Level {
  const look = method === "GET" || method === "HEAD";
  if (/^\/api\/jobs(\/|$)/.test(url)) return look ? "view" : method === "DELETE" ? "delete" : "edit";
  if (/^\/api\/check(\/|$)/.test(url)) return "edit";
  if (url === "/api/password" || url === "/api/activity" || /^\/api\/keys(\/|$)/.test(url) || (url === "/api/version" && look)) return "view";
  return "admin";
}

const tries = new Map<string, { count: number; at: number }>();
function slowDown(req: IncomingMessage, what: string) {
  const now = Date.now();
  for (const [who, t] of tries) if (now - t.at > REST) tries.delete(who);
  const who = `${what} ${at(req)}`;
  const before = tries.get(who);
  if (before && before.count >= TRIES) throw new Error(`여러 번 하셨습니다. ${Math.ceil((before.at + REST - now) / 1000)}초 뒤에 다시 하세요.`);
  tries.set(who, { count: (before?.count ?? 0) + 1, at: now }); // counted before the slow part, or many at once would get through
  return () => tries.delete(who);
}

const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
export const noCookie = () => cookie("", 0);
function cookieFor(id: string) {
  const who = login!.members.find((m) => m.id === id)!;
  const until = String(Date.now() + STAY);
  return cookie(`${until}.${id}.${sign(who, until)}`, STAY / 1000);
}

const NOBODY = { salt: randomBytes(16).toString("base64"), hash: randomBytes(32).toString("base64") }; // takes as long as a name that is there
const alike = (a: string, b: string) => a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();

// The cookie for who knows a name and its password.
export async function signIn(req: IncomingMessage, name: unknown, password: unknown) {
  const good = slowDown(req, "in");
  const who = login?.members.find((m) => alike(m.name, String(name ?? "").trim()));
  const { salt, hash } = who ?? NOBODY;
  if (!same(await hashOf(String(password ?? "").slice(0, 200), salt), Buffer.from(hash, "base64")) || !who) throw new Error("아이디나 비밀번호가 맞지 않습니다.");
  good();
  if (who.waits) throw new Error("관리자가 아직 수락하지 않았습니다. 수락하면 들어올 수 있습니다.");
  return cookieFor(who.id);
}

async function secret(password: unknown, again: unknown) {
  const text = String(password ?? "");
  if (text.length < SHORTEST || text.length > 200) throw new Error(`비밀번호를 ${SHORTEST}자 이상으로 적으세요.`);
  if (text !== again) throw new Error("비밀번호 두 칸이 서로 다릅니다.");
  const salt = randomBytes(16).toString("base64");
  return { salt, hash: (await hashOf(text, salt)).toString("base64") };
}

// The first one is let in at once and gets a cookie; everyone else has to wait.
export async function signUp(req: IncomingMessage, body: Record<string, unknown>): Promise<string | null> {
  slowDown(req, "up");
  const name = String(body.name ?? "").trim();
  if (!name || name.length > 40) throw new Error("아이디를 1자에서 40자로 적으세요.");
  const made = await secret(body.password, body.again);
  const first = isFirst(req); // asked again after the slow part
  if (login?.members.some((m) => alike(m.name, name))) throw new Error("이미 있는 아이디입니다. 다른 아이디로 하세요.");
  if ((login?.members.length ?? 0) >= MOST) throw new Error("더 가입할 수 없습니다. 관리자에게 말하세요.");
  const id = randomUUID();
  await change((l) => l.members.push({ id, name, ...made, level: first ? "admin" : "view", ...(!first && { waits: true }), at: new Date().toISOString() }), first ? "관리자를 정했습니다." : `${name} 님이 가입을 신청했습니다.`);
  // Notices start in the language the dashboard was set up in.
  const { language } = body;
  if (first && typeof language === "string" && /^[a-zA-Z-]{2,8}$/.test(language)) await update((d) => { (d.notify ??= {}).language ??= language; });
  return first ? cookieFor(id) : null;
}

export async function changePassword(req: IncomingMessage, body: Record<string, unknown>) {
  const who = member(req)!;
  const good = slowDown(req, "in");
  if (!same(await hashOf(String(body.now ?? "").slice(0, 200), who.salt), Buffer.from(who.hash, "base64"))) throw new Error("지금 비밀번호가 맞지 않습니다.");
  good();
  const made = await secret(body.password, body.again);
  await change((l) => Object.assign(l.members.find((m) => m.id === who.id)!, made));
  return cookieFor(who.id);
}

export const members = (): MemberView[] => (login?.members ?? []).map(({ id, name, level, waits, at }) => ({ id, name, level, waits: !!waits, at }));
export const waiting = () => (login?.members ?? []).filter((m) => m.waits).length;

const find = (id: string) => {
  const who = login?.members.find((m) => m.id === id);
  if (!who) throw new Error("없는 회원입니다.");
  if (who.level === "admin") throw new Error("관리자는 바꿀 수 없습니다.");
  return who;
};
// Lets someone in, or changes how much they may do.
export async function setLevel(id: string, level: unknown) {
  const who = find(id);
  if (level !== "view" && level !== "edit" && level !== "delete") throw new Error("권한을 고르세요.");
  await change((l) => {
    const m = l.members.find((one) => one.id === id)!;
    m.level = level;
    delete m.waits;
  }, who.waits ? `${who.name} 님의 가입을 수락했습니다.` : `${who.name} 님의 권한을 바꿨습니다.`);
}
export async function removeMember(id: string) {
  const who = find(id);
  await change((l) => { l.members = l.members.filter((m) => m.id !== id); l.keys = l.keys?.filter((k) => k.member !== id); }, who.waits ? `${who.name} 님의 가입을 거절했습니다.` : `${who.name} 님을 회원에서 뺐습니다.`, "off");
}

// Keys for MCP. The key itself is shown once and not kept: 32 random bytes need no slow hash.
const keyHash = (key: string) => createHash("sha256").update(key).digest("base64url");
export const keysOf = (req: IncomingMessage): KeyView[] => {
  const who = member(req)!;
  return (login!.keys ?? []).filter((k) => k.member === who.id).map(({ id, name, level, at }) => ({ id, name, level, at }));
};
export async function addKey(req: IncomingMessage, body: Record<string, unknown>) {
  const who = member(req)!;
  const name = String(body.name ?? "").trim();
  if (!name || name.length > 40) throw new Error("이름을 1자에서 40자로 적으세요.");
  if (body.level !== "view" && body.level !== "edit") throw new Error("권한을 고르세요.");
  if (body.level === "edit" && !atLeast(who, "edit")) throw new Error("내 권한보다 높은 열쇠는 만들 수 없습니다.");
  if (keysOf(req).length >= MOST_KEYS) throw new Error("열쇠가 너무 많습니다. 안 쓰는 것을 지우세요.");
  const key = `bd_${randomBytes(32).toString("base64url")}`;
  const made: Key = { id: randomUUID(), member: who.id, name, level: body.level, hash: keyHash(key), at: new Date().toISOString() };
  await change((l) => (l.keys ??= []).push(made), `${who.name} 님이 MCP 열쇠를 만들었습니다. (${name})`);
  return key;
}
export async function removeKey(req: IncomingMessage, id: string) {
  const who = member(req)!;
  const found = login!.keys?.find((k) => k.id === id && k.member === who.id);
  if (!found) throw new Error("없는 열쇠입니다.");
  await change((l) => { l.keys = l.keys?.filter((k) => k.id !== id); }, `${who.name} 님이 MCP 열쇠를 지웠습니다. (${found.name})`, "off");
}
// What the key in a request may do: undefined when there is no such key, or its member was taken out.
export function keyLevel(req: IncomingMessage): "view" | "edit" | undefined {
  const [, key] = /^Bearer\s+(bd_[\w-]{20,100})$/i.exec(req.headers.authorization ?? "") ?? [];
  if (!key || !login || !isOwn(req) || !(isHere(req) || login.open)) return undefined;
  const hash = Buffer.from(keyHash(key));
  const found = login.keys?.find((k) => same(Buffer.from(k.hash), hash));
  const who = found && login.members.find((m) => m.id === found.member && !m.waits);
  return who && (found.level === "edit" && atLeast(who, "edit") ? "edit" : "view");
}

// reset-login.cmd leaves this file for an administrator who forgot the password: only someone at this PC can.
const FORGOTTEN = path.join(dataDir, "reset-login");
export async function lookForgotten() {
  if (!login || !(await fs.rm(FORGOTTEN).then(() => true, () => false))) return;
  await change((l) => { l.members = l.members.filter((m) => m.level !== "admin"); l.keys = l.keys?.filter((k) => l.members.some((m) => m.id === k.member)); }, "관리자를 초기화했습니다.", "off");
}

// Where other devices find it. Networks inside this PC are left out.
const addresses = () => Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (/vethernet|wsl|docker|virtual|vmware|loopback/i.test(name) ? [] : list ?? []))
  .filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")).map((a) => `http://${a.address}:${process.env.PORT}`);
export const reachView = (): ReachView => ({ open: isOpen(), addresses: addresses() });
export async function setReach(open: boolean) {
  await shared.reach?.(open); // first, so that nothing is said to be open that is not
  if (open !== isOpen()) await change((l) => { l.open = open; }, `다른 기기에서 열기를 ${open ? "켰습니다" : "껐습니다"}.`, open ? "did" : "off");
}
