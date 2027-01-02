import { createPrivateKey, createPublicKey, createSign, diffieHellman, generateKeyPairSync, hkdfSync, type KeyObject, randomBytes, randomUUID } from "node:crypto";
import dgram from "node:dgram";
import type { IncomingMessage } from "node:http";
import os from "node:os";
import { FIXED } from "./fixed";
import { learn } from "./log";
import { addresses, isOpen, slowDown } from "./login";
import { Final, refused } from "./notify-base";
import type { Words } from "./notify-words";
import { keepNotice } from "./phone-box";
import { isFar, isHome, ownOn, type PhoneRoad, selfOn } from "./phone-way";
import { relayOf, release, type Relay } from "./relay";
import { cloud, seal, unseal } from "./relay-cloud";
import { triedBy } from "./relay-download";
import { addAct, type Data, read, update } from "./store";
import type { Phone, PhoneKey, PhoneLink, PhoneWay } from "./types";
import { text } from "./validate";

// The Android app: its messages go through Firebase Cloud Messaging. Whoever sends them needs the key file of a service account; a phone gives its token when it reads the code on the page.
// Neither the key nor a token of a phone ever leaves this PC other than to Google.
const TOKEN = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const LONGEST = 3000; // bytes of the text: a message holds 4096 with all the rest

export class Told extends Error { constructor(readonly status: number, message: string) { super(message); } } // what the app looks at first is the status

// ---- The key file

export function readPhoneKey(file: unknown): PhoneKey | undefined {
  const typed = text(file);
  if (!typed) return undefined;
  learn(typed, true);
  const wrong = () => new Error("파이어베이스 계정 키 파일이 아님");
  let its: Record<string, unknown>;
  try { its = JSON.parse(typed) as Record<string, unknown>; } catch { throw wrong(); }
  const project = text(its?.project_id), email = text(its?.client_email), keyId = text(its?.private_key_id), privateKey = text(its?.private_key);
  if (its?.type !== "service_account" || !/^[a-z0-9][a-z0-9.:-]{3,60}$/.test(project) || !/^[^\s@]+@[^\s@]+$/.test(email)) throw wrong();
  learn(privateKey, true);
  try { if (createPrivateKey(privateKey).asymmetricKeyType !== "rsa") throw wrong(); } catch { throw wrong(); }
  return { project, email, privateKey, ...(keyId && { keyId }) };
}

let pass: { of: string; token: Promise<string>; until: number } | undefined; // one for all phones, also while it is still asked for
const ask = (url: string, more: RequestInit) => fetch(url, { method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000), ...more }).catch(() => { throw new Error("구글에 연결할 수 없음. 인터넷 문제"); });
function access(key: PhoneKey): Promise<string> {
  if (pass?.of === key.privateKey && pass.until > Date.now()) return pass.token;
  const mine = { of: key.privateKey, until: Infinity, token: signIn(key).then(({ token, until }) => { mine.until = until; return token; }) };
  mine.token.catch(() => { if (pass === mine) pass = undefined; });
  pass = mine;
  return mine.token;
}
async function signIn({ email, keyId, privateKey }: PhoneKey) {
  const part = (what: object) => Buffer.from(JSON.stringify(what)).toString("base64url"), now = Math.floor(Date.now() / 1000);
  const head = `${part({ alg: "RS256", typ: "JWT", ...(keyId && { kid: keyId }) })}.${part({ iss: email, scope: SCOPE, aud: TOKEN, iat: now, exp: now + 3600 })}`;
  const assertion = `${head}.${createSign("RSA-SHA256").update(head).sign(privateKey, "base64url")}`;
  const r = await ask(TOKEN, { body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
  const answer = await r.json().catch(() => ({})) as { access_token?: string; expires_in?: number };
  if (r.status === 400 || r.status === 401) throw new Final("구글에서 파이어베이스 계정 키 파일을 받지 않음. 지워진 키이거나 PC 시각 문제");
  if (!r.ok || !answer.access_token) throw refused("구글", r.status);
  learn(answer.access_token, true);
  return { token: answer.access_token, until: Date.now() + ((answer.expires_in ?? 3600) - 60) * 1000 };
}

// Whether Google takes the key now. It only signs in: nothing goes to a phone.
export async function checkPhoneKey(of?: PhoneKey): Promise<PhoneLink> {
  const key = of ?? (await read()).notify?.phone?.key;
  if (!key) return { state: "none" };
  if (pass && pass.until !== Infinity) pass = undefined; // one from before says nothing about now
  try { await access(key); return { state: "ok" }; } catch (e) { return { state: e instanceof Final ? "bad" : "unknown", why: (e as Error).message }; }
}

// ---- Sending

const cut = (s: string, most: number) => { const all = Buffer.from(s); return all.length > most ? `${all.subarray(0, most - 3).toString().replace(/\uFFFD+$/, "")}…` : s; };
// Everything in it is text: Firebase takes nothing else.
const dataOf = ({ kind, about, title, long, card, pc, at }: Words) => ({
  kind, ...(about && { about }), title: cut(title, 300), text: cut(long.startsWith(`${title}\n`) ? long.slice(title.length + 1) : long, LONGEST), pc: cut(pc ?? os.hostname(), 100), card: cut(card ?? "", 200), at: new Date(at).toISOString(),
});

// False: nothing gets to the phone with this token any more. The app may still be there, with another one.
type Android = { priority: "HIGH" | "NORMAL"; collapse_key?: string; ttl?: string };
export async function pushTo(key: PhoneKey | undefined, phone: Phone, data: Record<string, string>, android: Android = { priority: "HIGH" }, again = true): Promise<boolean> {
  if (phone.ip) { await keepNotice(phone, data); return true; } // it comes for them
  if (!key) throw new Final(NO_KEY);
  const way = access(key), token = await way;
  if (!(await read()).notify?.phone?.list.some(p => p.id === phone.id && p.token === phone.token && p.at === phone.at && !p.mute)) return true;
  const r = await ask(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(key.project)}/messages:send`, {
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ message: { token: phone.token, data, android } }),
  });
  if (r.ok) return true;
  const { error } = await r.json().catch(() => ({})) as { error?: { details?: { errorCode?: string }[] } };
  const code = error?.details?.find((one) => one?.errorCode)?.errorCode;
  if (code === "UNREGISTERED") return false;
  if (code === "SENDER_ID_MISMATCH") throw new Final("파이어베이스 계정 키 파일이 앱과 다른 Firebase 프로젝트의 것");
  if (r.status === 401 && again) { if (pass?.token === way) pass = undefined; return pushTo(key, phone, data, android, false); }
  if (r.status === 401 || r.status === 403) throw new Final("파이어베이스 계정 키 파일에 메시지를 보낼 권한 없음");
  throw refused("구글", r.status);
}

const went = new WeakMap<Words, Set<string>>(); // a message that is tried again does not come twice to the phones that have it
export async function sendPhone({ key, ip, web, list: all1, run }: PhoneWay, words: Words) {
  const list = all1.filter((p) => !p.ip || selfOn({ ip, web }));
  if (!list.length) throw new Final(NO_PHONE);
  const has = went.get(words) ?? new Set();
  went.set(words, has);
  const data = dataOf(words), gone: Phone[] = [], pc = words.job && (await read()).relay?.pc;
  // run: the backup may be started again from the notice, over the relay.
  const more = words.job && pc && { cardId: words.job, pcId: pc, root: pc, ...(run && { run: "1" }) };
  const all = await Promise.allSettled(list.filter(({ id, mute }) => !mute && !has.has(id)).map(async (phone) => { if (await pushTo(key, phone, { ...data, ...(phone.relay && more) })) has.add(phone.id); else gone.push(phone); }));
  if (gone.length) await update((d) => {
    const its = d.notify?.phone;
    if (!its) return;
    // Only the messages stop: what the app sees and does goes another way, and stays.
    for (const { id, name, token, at } of gone) {
      const its1 = its.list.find((one) => one.id === id && one.token === token && one.at === at);
      if (!its1 || its1.mute) continue; // it has a new one already
      its1.mute = true;
      addAct(d, null, `${name} 폰 알림 안 됨`, "off", "");
    }
  });
  const bad = all.filter((one) => one.status === "rejected").map((one) => one.reason as Error);
  if (bad.length) throw bad.find((e) => !(e instanceof Final)) ?? bad[0];
  if (!has.size) throw new Final(NO_PUSH);
}
const NO_KEY = "파이어베이스 계정 키 파일 필요";
export const NO_PHONE = "연결된 폰 없음";
const NO_PUSH = "폰 알림 안 됨. 폰에서 앱 열기 또는 다시 연결 필요";

// The app tells its token when it starts and when it has another one. The same one that is dead: it has to get a new one first.
const isToken = (token: string) => /^[\w:.-]{20,4096}$/.test(token);
export function renewToken(d: Data, phone: Phone, given: unknown): { ok: boolean; why?: string } {
  const token = text(given);
  if (!isToken(token)) return { ok: false };
  learn(token, true);
  if (token === phone.token) return phone.mute ? { ok: false, why: DEAD } : { ok: true };
  phone.token = token;
  if (phone.mute) addAct(d, null, `${phone.name} 폰 알림 다시 됨`, "did", "");
  delete phone.mute;
  return { ok: true };
}
const DEAD = "새 알림 토큰 필요";

// ---- Connecting a phone

const codes = new Map<string, { until: number; key: string; way: PhoneRoad }>(); // until when each is good. Only here: a new start of the program ends them all
const live = () => { for (const [code, { until }] of codes) if (until <= Date.now()) codes.delete(code); };

// Where this PC is found at home: by the address the page was opened with, or that of the network card that leads out. Nothing is sent to find that one.
const outside = () => new Promise<string>((done) => {
  const socket = dgram.createSocket("udp4");
  const end = (address = "") => { socket.close(); done(address); };
  socket.once("error", () => end());
  socket.connect(53, "192.0.2.1", () => end(socket.address().address));
});
const hostOf = (url: string) => url.replace(/^https?:\/\/|:\w+$/g, "");
const atHome = () => addresses().filter(one => isHome(hostOf(one)));
// Those that a phone in the same network can be told, and whether each is a cable or the air.
export const phoneAddresses = () => {
  const air = new Set(Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (/wi-?fi|wlan|wireless|무선/i.test(name) ? (list ?? []).map((a) => a.address) : [])));
  return atHome().map((url) => ({ url, kind: air.has(hostOf(url)) ? "air" as const : "wire" as const }));
};
async function home(host = "", chosen = ""): Promise<string> {
  const all = atHome(), out = await outside();
  const found = all.find((one) => one === chosen) ?? all.find((one) => one === `http://${host}`) ?? all.find((one) => new URL(one).hostname === out) ?? all[0];
  if (!found) throw new Error("이 PC의 네트워크 주소를 찾지 못함");
  return found;
}

// One code for both: what the picture says, and the same to be typed or pasted.
// `again`: what was made before is no longer good.
// by: without Firebase the phone comes to this PC itself. An older app does not know that picture and says so.
export async function invitePhone(host?: string, again = false, by: PhoneRoad = "cloud") {
  if (!isOpen()) throw new Error("\"다른 기기에서 열기\"가 꺼져 있어 연결 불가. 대시보드 설정 > 로그인");
  const way = (await read()).notify?.phone;
  if (!isOn(by, way)) throw new Error({ cloud: NO_KEY, ip: "내부 IP 연결 꺼짐", own: "커스텀 IP 연결 필요", web: "도메인 연결 필요" }[by]);
  const self = by !== "cloud", far = by === "web" || by === "own" && isFar(way!.ip!.own);
  const url = by === "web" ? way!.web!.url : by === "own" ? "http://" + way!.ip!.own : await home(host, self ? way?.ip?.url : undefined);
  const bytes = randomBytes(64);
  const code = bytes.subarray(0, 32).toString("base64url"), key = bytes.subarray(32).toString("base64url");
  learn(code, true);
  learn(key, true);
  if (again) codes.clear();
  live();
  codes.set(code, { until: Date.now() + FIXED.pairCode, key, way: by });
  setTimeout(() => codes.delete(code), FIXED.pairCode).unref();
  const json = JSON.stringify({ v: self ? 3 : 2, ...(self && { way: by === "web" ? "domain" : "ip" }), ...(far && { far }), url, code, key, pc: os.hostname() });
  const typed = "bd1." + Buffer.from(json).toString("base64url");
  learn(typed, true);
  return { text: json, typed, url, left: FIXED.pairCode };
}

const isOn = (by: PhoneRoad, way?: PhoneWay) => !!{ cloud: way?.key, ip: way?.ip?.on, own: ownOn(way), web: way?.web?.on }[by];

// The app comes without a member: the code is all that lets it in.
export async function pairPhone(req: IncomingMessage, body: Record<string, unknown>) {
  const code = text(body.code);
  let good: () => void;
  try { good = slowDown(req, "phone"); } catch (e) { throw new Told(429, (e as Error).message); }
  live();
  const qr = codes.get(code);
  if (!qr || qr.way !== "cloud") throw new Told(403, "연결 코드가 맞지 않거나 시간이 지남");
  const request = unseal(qr.key, "pair-request:" + code, body.box);
  const token = text(request?.token), name = text(request?.name).replace(/\p{C}+/gu, " ").trim().slice(0, 60);
  if (!isToken(token) || !name) throw new Told(400, "폰 토큰과 이름 필요");
  codes.delete(code); // before anything that takes time
  learn(token, true);
  good();
  const way = (await read()).notify?.phone, account = way?.key;
  if (!way || !account) throw new Told(403, "백업 대시보드 앱 알림 설정 없음");
  const phone: Phone = { id: randomUUID(), name, token, at: new Date().toISOString() };
  let relay: string | undefined;
  try {
    if (way.show || way.run) {
      const pcId = await update(d => relayOf(d).pc);
      const uid = randomUUID();
      const c = await cloud(account, pcId);
      const custom = await c.auth.createCustomToken(uid, { pc: pcId });
      const key = request?.rekey === true ? randomBytes(32).toString("base64url") : undefined;
      if (key) learn(key, true);
      relay = seal(qr.key, "pair:" + code, { pcId, uid, token: custom, key });
      phone.relay = { uid, key: key ?? qr.key };
      await c.member(uid).set({ at: c.time() });
    }
    await update(d => {
      const its = d.notify?.phone;
      if (!its || its.key?.project !== account.project || its.key.privateKey !== account.privateKey || its.show !== way.show || its.run !== way.run) throw Error();
      const old = its.list.find(one => !one.ip && one.token === token);
      if (old) {
        phone.id = old.id;
        if (old.running) phone.running = true;
        release(d, old);
      }
      its.list = [phone, ...its.list.filter(one => one !== old)];
      addAct(d, null, phone.name + " 폰 연결", "did", "");
    });
  } catch {
    const uid = phone.relay?.uid;
    if (uid) await update(d => relayOf(d).leaving.push({ uid, key: account, name, at: phone.at }));
    throw new Told(503, "폰 연결 실패");
  }
  return { ok: true, pc: os.hostname(), relay };
}

// The same for a phone that comes to this PC itself. Both make half of its key, which is never sent: whoever heard all of it, and even sees the picture later, cannot read what follows.
export async function pairIp(req: IncomingMessage, body: Record<string, unknown>) {
  const code = text(body.code);
  let good: () => void;
  try { good = slowDown(req, "phone" + triedBy(req)); } catch (e) { throw new Told(429, (e as Error).message); }
  live();
  const qr = codes.get(code), request = qr && qr.way !== "cloud" ? unseal(qr.key, "ip-pair-request:" + code, body.box) : undefined;
  if (!qr || !request) throw new Told(403, "");
  const name = text(request.name).replace(/\p{C}+/gu, " ").trim().slice(0, 60);
  let theirs: KeyObject;
  try {
    theirs = createPublicKey({ key: Buffer.from(text(request.pub), "base64url"), format: "der", type: "spki" });
    if (theirs.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw Error();
  } catch { throw new Told(400, ""); }
  if (!name) throw new Told(400, "");
  codes.delete(code);
  good();
  const ours = generateKeyPairSync("ec", { namedCurve: "prime256v1" }), uid = randomUUID();
  const key = Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey: ours.privateKey, publicKey: theirs }), Buffer.from(qr.key, "base64url"), `backup-dashboard ip ${code} ${uid}`, 32)).toString("base64url");
  learn(key, true);
  const pcId = await update((d) => {
    const its = d.notify?.phone;
    if (!its || !isOn(qr.way, its)) throw new Told(403, "");
    const old = its.list.find((one) => one.ip && one.relay?.uid === request.was); // the same phone once more
    if (old) release(d, old);
    its.list = [{ id: old?.id ?? randomUUID(), name, token: "", at: new Date().toISOString(), ip: true, ...(qr.way === "web" && { web: true as const }), relay: { uid, key }, ...(old?.running && { running: true as const }) }, ...its.list.filter((one) => one !== old)];
    addAct(d, null, name + " 폰 연결", "did", "");
    return relayOf(d).pc;
  });
  return { box: seal(qr.key, "ip-pair:" + code, { v: 1, pcId, uid, pub: ours.publicKey.export({ type: "spki", format: "der" }).toString("base64url"), pc: os.hostname() }) };
}

export const forgetPhone = (id: string) => update((d) => {
  const its = d.notify?.phone, found = its?.list.find((one) => one.id === id);
  if (!found) throw new Error("없는 폰");
  release(d, found);
  its!.list = its!.list.filter((one) => one !== found);
  addAct(d, null, `${found.name} 폰 연결 끊음`, "off");
});

export const phonesView = (its?: PhoneWay, relay?: Relay) => [
  ...(its?.list ?? []).map(({ id, name, at, relay, mute, ip, web }) => ({ id, name, at, ...(ip && { ip }), ...(web && { web }), ...(mute && { mute }), paired: !!relay, pushOnly: !relay && !!(its?.show || its?.run) })),
  ...(relay?.leaving ?? []).map(({ uid, name, at }) => ({ id: uid, name, at, leaving: true })),
];
