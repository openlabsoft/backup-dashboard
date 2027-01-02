import { release, type Relay } from "./relay";
import { DAILY, partsOf } from "./daily";
import { WEEKLY } from "./weekly";
import { lookAt } from "./clock";
import { warn } from "./log";
import { FIXED } from "./fixed";
import { dictionary, compose, composeCut, composeDrill, composeFull, composeOdd, composePcs, composeRoom, type Ended, type Filling, type Short, speaker, type Words } from "./notify-words";
import { Final, NAME, need, type Way, WAYS } from "./notify-base";
import { isHook, readHook, sendHook } from "./notify-hooks";
import { kakaoReturn, sendKakao } from "./notify-kakao";
import { MAIL_HOST, sendMail } from "./notify-mail";
import { isIP } from "node:net";
import { isOpen } from "./login";
import { doorState, firstPort, settleDoor, tryDoor } from "./phone-door";
import { isFar, outOn, ownOn } from "./phone-way";
import { lookFrom } from "./relay-ip";
import { readOwn } from "./relay-download";
import { checkPhoneKey, phoneAddresses, phonesView, readPhoneKey, sendPhone } from "./notify-phone";
import { readTelegram, sendTelegram } from "./notify-telegram";
import { osLanguage, setOsLanguage } from "./languages";
import { readOsLanguage } from "./os-language";
import { addAct, read, shared, update } from "./store";
import type { DomainLink, Hold, HookName, Job, KakaoWay, NotifySettings, NotifyView, PhoneLink, PhoneWay } from "./types";
import { text } from "./validate";

// Tells how a backup ended, by e-mail, KakaoTalk (to oneself), Slack, Discord, Telegram, Teams, the app on a phone or any address that takes a message. Never waited for by a backup.
const DAY = 24 * 60 * 60 * 1000;
const WAITS = process.env.BACKUP_NOTIFY_WAITS?.split(",").map(Number) ?? FIXED.notifyAgain; // before each new try
const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

const connection = (k?: KakaoWay): NotifyView["kakao"]["connection"] => (!k?.refreshToken ? "none" : k.expired ? "expired" : "ok");

// The language of the notices. One that was saved before there was a choice, and is that of the operating system, follows it.
const follows = ({ language, chosen }: NotifySettings = {}) => !language || (!chosen && language === osLanguage());
export const noticeLanguage = (notify?: NotifySettings) => notify?.language ?? osLanguage();

// Looks again now and then: the program can run for months. While nobody is signed in, what was found last counts.
const LOOKS = 10 * 60 * 1000;
let looked: { at: number; done: Promise<void> } | undefined;
export function lookOsLanguage(): Promise<void> {
  if (looked && Date.now() - looked.at < LOOKS) return looked.done;
  const done = (async () => {
    const { id, sure } = await readOsLanguage(), { notify } = await read();
    const before = osLanguage();
    setOsLanguage(sure ? id : notify?.os ?? id);
    if (osLanguage() !== before) shared.changed?.();
    if (!sure || (notify?.os === id && !(notify.language && follows(notify)))) return;
    await update((d) => {
      const all = (d.notify ??= {});
      all.os = id;
      if (follows(all)) delete all.language;
    });
  })().catch((e) => warn("language of the operating system not found:", (e as Error).message));
  looked = { at: Date.now(), done };
  return done;
}

// What the page gets: never a secret.
export function notifyView(notify: NotifySettings = {}, relay?: Relay): NotifyView {
  const { kakao, mail, telegram, phone, daily, weekly, ...hooks } = notify;
  void lookOsLanguage();
  lookAt(looked!.at + LOOKS);
  const hook = (name: HookName) => ({ on: !!hooks[name]?.on, hasUrl: !!hooks[name]?.url });
  return {
    language: noticeLanguage(notify), os: osLanguage(), chosen: !follows(notify), daily: { ...DAILY, ...daily, parts: partsOf(daily), last: undefined, seen: undefined } as NotifyView["daily"], // the last two are of no use there
    weekly: { ...WEEKLY, ...weekly, last: undefined } as NotifyView["weekly"],
    slack: hook("slack"), discord: hook("discord"), teams: hook("teams"), webhook: hook("webhook"),
    telegram: { on: !!telegram?.on, hasToken: !!telegram?.token, chat: telegram?.chat ?? "" },
    phone: { on: !!phone?.on, hasKey: !!phone?.key, file: phone?.file ?? "", ip: { on: !!phone?.ip?.on, url: phone?.ip?.url ?? "", own: phone?.ip?.own ?? "", ownOn: ownOn(phone), out: isFar(phone?.ip?.own), addresses: phoneAddresses() }, web: { on: !!phone?.web?.on, url: phone?.web?.url ?? "" }, port: phone?.port ?? firstPort(), door: doorState(), show: phone?.show ?? true, run: phone?.run ?? true, files: phone?.files ?? true, add: !!phone?.add, drill: !!phone?.drill, stores: !!phone?.stores, plan: !!phone?.plan, unlink: !!phone?.unlink, minutes: phone?.minutes ?? 10, list: phonesView(phone, relay) },
    kakao: { on: !!kakao?.on, restKey: kakao?.restKey ?? "", hasSecret: !!kakao?.clientSecret, connection: connection(kakao), redirect: kakaoReturn() },
    mail: { on: !!mail?.on, user: mail?.user ?? "", hasPassword: !!mail?.password, to: mail?.to ?? "", host: mail?.host ?? MAIL_HOST },
  };
}

// None: that of the operating system.
export async function saveNotifyLanguage(value: unknown) {
  if (value === null) return update((d) => { delete d.notify?.language; delete d.notify?.chosen; });
  const language = text(value);
  if (!/^[a-zA-Z-]{2,8}$/.test(language) || (language !== "ko" && !Object.keys(await dictionary(language)).length)) throw new Error("없는 언어");
  await update((d) => { Object.assign(d.notify ??= {}, { language, chosen: true }); });
}

// The port for phones from outside. One that cannot be opened is not taken.
async function readDoor(body: Record<string, unknown>, domain?: string) {
  if (!domain && [body.ip, body.own, body.ownOn, body.web, body.port].every((one) => one === undefined)) return undefined;
  const old = (await read()).notify?.phone, given = body.port === undefined ? undefined : Number(body.port);
  if (given !== undefined && (!Number.isInteger(given) || given < 1 || given > 65535)) throw new Error("포트는 1에서 65535 사이");
  if (given === Number(process.env.PORT)) throw new Error("대시보드 화면의 포트. 다른 번호 필요");
  const next = { ip: ipOf(body, old), web: { url: "", on: !!domain || !!old?.web && (body.web === undefined ? old.web.on : body.web === true) } };
  if (!outOn(next) || !isOpen()) return given;
  // The one from before that another program has now: it is said there, and another one can be chosen.
  return given === undefined && old?.port ? tryDoor(old.port).catch(() => old.port) : tryDoor(given);
}
// The ways without Firebase: that by an address of this PC, and that by one that is written down, which is on with it.
function ipOf(body: Record<string, unknown>, old?: PhoneWay): PhoneWay["ip"] {
  if ([body.ip, body.url, body.own, body.ownOn].every((one) => one === undefined)) return old?.ip;
  const own = body.own === undefined ? old?.ip?.own : body.own ? readOwn(body.own) ?? need("IP 주소나 포트가 올바르지 않음") : undefined;
  return { on: body.ip === undefined ? !!old?.ip?.on : body.ip === true, url: body.url === undefined ? old?.ip?.url : phoneAddresses().find(({ url }) => url === body.url)?.url,
    ...(own && { own, ownOn: body.ownOn === undefined ? !!body.own || ownOn(old) : body.ownOn === true }) };
}

const OTHER = "프로젝트 변경 전 폰 연결 해제 필요";
// The settings of one way, or only { on } to switch it.
// domain: one that linkDomain looked at.
export async function saveNotify(way: Way, body: Record<string, unknown>, domain?: string) {
  const telegram = way === "telegram" && typeof body.on !== "boolean" ? await readTelegram(body) : undefined;
  const port = way === "phone" ? await readDoor(body, domain) : undefined;
  await update((d) => {
    const all = (d.notify ??= {});
    if (typeof body.on === "boolean") {
      const now = all[way];
      if (!now) throw new Error("저장 후 사용 가능");
      if (now.on !== body.on) addAct(d, null, `${NAME[way]} 알림을 ${body.on ? "켜짐" : "꺼짐"}.`);
      now.on = body.on;
      return;
    }
    const on = all[way]?.on ?? true; // filled in for the first time: that is what for
    if (telegram) all.telegram = { on, ...telegram };
    else if (way === "phone") {
      const old = all.phone;
      const fresh = readPhoneKey(body.key), key = fresh ?? old?.key;
      const ip = ipOf(body, old);
      const web = domain ? { on: true, url: domain } : body.web === undefined || !old?.web ? old?.web : { ...old.web, on: body.web === true };
      if (!key && !ip && !web) need("파이어베이스 계정 키 파일 필요");
      const file = fresh ? text(body.file).replace(/^.*[\\/]/, "").replace(/\p{C}+/gu, "").slice(0, 120) || undefined : old?.file;
      const minutes = Number(body.minutes ?? old?.minutes ?? 10);
      if (!Number.isSafeInteger(minutes * 60000) || !Number.isInteger(minutes) || minutes < 1) throw new Error("신호 유효 시간은 1분 이상");
      if (old?.key && key && old.list.some((p) => !p.ip) && key.project !== old.key.project) throw new Error(OTHER);
      // The page saves each on its own, as it is changed: what does not come along stays.
      const may = (what: "show" | "run" | "files" | "add" | "drill" | "stores" | "plan" | "unlink", first = true) => (body[what] === undefined ? old?.[what] ?? first : body[what] === true || body[what] === "on");
      all.phone = { on, ...(key && { key }), file, ...(ip && { ip }), ...(web && { web }), port: port ?? old?.port, list: old?.list ?? [], minutes,
        show: may("show"), files: may("files"), run: may("run"), add: may("add", false), drill: may("drill", false), stores: may("stores", false), plan: may("plan", false), unlink: may("unlink", false) };
    } else if (isHook(way)) all[way] = { on, url: readHook(way, text(body.url)) || all[way]?.url || need("주소 필요") };
    else if (way === "kakao") {
      const old = all.kakao;
      const restKey = text(body.restKey);
      if (!restKey) throw new Error("REST API 키 필요");
      if (!/^[\w-]{10,200}$/.test(restKey)) throw new Error("REST API 키가 올바르지 않음. 키 값만 입력 가능");
      const same = old?.restKey === restKey;
      const clientSecret = text(body.clientSecret) || (same ? old?.clientSecret : undefined);
      if (clientSecret && (clientSecret.length > 200 || /\s/.test(clientSecret))) throw new Error("클라이언트 시크릿이 올바르지 않음. 비밀 값만 입력 가능");
      // The connection belongs to the key.
      all.kakao = { on, restKey, clientSecret, ...(same && { refreshToken: old.refreshToken, until: old.until, expired: old.expired }) };
    } else if (way === "mail") {
      const old = all.mail;
      const user = text(body.user);
      const to = text(body.to) || user;
      const host = (text(body.host) || MAIL_HOST).toLowerCase();
      if (!ADDRESS.test(user)) throw new Error("보내는 메일 주소가 올바르지 않음. 예: 이름@gmail.com");
      if (!to.split(/\s*,\s*/).every((one) => ADDRESS.test(one))) throw new Error("받는 메일 주소가 올바르지 않음. 여러 개는 쉼표로 구분");
      if (!/^[a-z0-9][a-z0-9.-]*(:\d{1,5})?$/.test(host)) throw new Error("메일 서버가 올바르지 않음. 예: smtp.gmail.com");
      const typed = typeof body.password === "string" ? body.password.trim() : "";
      // Google shows its app passwords in four groups with spaces that do not belong to them.
      const password = (host === MAIL_HOST ? typed.replace(/\s/g, "") : typed) || (old?.user === user && old.host === host ? old.password : "");
      if (!password) throw new Error("앱 비밀번호 필요");
      all.mail = { on, user, password, to, host };
    }
    addAct(d, null, `${NAME[way]} 알림 설정 저장`);
  });
  if (way === "kakao") shared.kakao.access = undefined;
  if (way === "phone") await settleDoor();
}

// The key file alone, and only once Google takes it: nothing else changes, and the phones stay connected. One that is refused leaves the old key as it is.
// sure: also when Google could not be asked.
export async function linkPhone(body: Record<string, unknown>): Promise<PhoneLink> {
  const key = readPhoneKey(body.key) ?? need("파이어베이스 계정 키 파일 필요"), old = (await read()).notify?.phone;
  if (old?.key && old.list.some((p) => !p.ip) && key.project !== old.key.project) throw new Error(OTHER);
  const link = await checkPhoneKey(key);
  if (link.state === "bad") throw new Error(link.why);
  if (link.state === "ok" || body.sure === true) await saveNotify("phone", { key: body.key, file: body.file });
  return link;
}

// The https address that leads to the port for phones, by a tunnel or a proxy. It is looked at from here before it is taken.
export async function linkDomain(body: Record<string, unknown>): Promise<DomainLink> {
  if (!isOpen()) throw new Error("\"다른 기기에서 열기\"가 꺼져 있어 연결 불가. 대시보드 설정 > 로그인");
  const typed = text(body.url), full = /^[a-z]+:\/\//i.test(typed) ? typed : "https://" + typed, url = URL.canParse(full) ? new URL(full) : undefined;
  if (!url || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(url.hostname) || isIP(url.hostname) || url.username || url.pathname !== "/" || url.search || url.hash) throw new Error("도메인이 올바르지 않음. 예: https://backup.example.com");
  if (url.protocol !== "https:") throw new Error("https 주소만 가능");
  const port = await tryDoor((await read()).notify?.phone?.port), is = await lookFrom(url.origin);
  if (is === "ok" || is !== "screen" && body.sure === true) {
    await saveNotify("phone", { port }, url.origin);
    return { state: "ok" };
  }
  await settleDoor(); // as it was
  if (is === "screen") throw new Error(`대시보드 화면까지 열려 있음. 도메인을 이어 줄 주소는 http://localhost:${port}`);
  return { state: "unsure", why: is === "unsafe" ? "https 인증서 확인 필요" : `이 PC에 닿지 않음. 도메인을 이어 줄 주소는 http://localhost:${port}` };
}

export const forgetNotify = (way: Way) =>
  update((d) => {
    if (d.notify?.[way]) addAct(d, null, `${NAME[way]} 알림 설정 삭제`);
    const phone = way === "phone" ? d.notify?.phone : undefined;
    phone?.list.filter(p => !p.ip).forEach(p => release(d, p));
    // Only what belongs to Firebase goes: the phones of the other way stay.
    if (phone?.ip || phone?.web) { delete phone.key; delete phone.file; phone.list = phone.list.filter(p => p.ip); } else delete d.notify?.[way];
    outcome(way);
    if (way === "kakao") shared.kakao.access = undefined;
  });

const failures = new Map<Way, { name: string; reason: string; since: number; began: number }>(); // began: when it began to fail, whatever the reasons were since
export const noticeFailures = () => [...failures.values()];

function outcome(way: Way, error?: unknown) {
  if (error) {
    const reason = (error as Error).message;
    const before = failures.get(way), now = Date.now();
    if (before?.reason === reason) return;
    failures.set(way, { name: NAME[way], reason, since: now, began: before?.began ?? now });
  } else if (!failures.delete(way)) return;
  shared.changed?.();
}

const send = async (way: Way, words: Words) => {
  if (way === "kakao") return sendKakao(words.short);
  const all = (await read()).notify;
  if (way === "mail" && all?.mail) return sendMail(all.mail, words.title, words.long);
  if (way === "telegram" && all?.telegram) return sendTelegram(all.telegram, words.long);
  if (way === "phone" && all?.phone) return sendPhone(all.phone, words);
  if (isHook(way) && all?.[way]) return sendHook(way, all[way].url, words);
  throw new Final(`${NAME[way]} 설정 없음`);
};

async function persist(way: Way, words: Words, job: Pick<Job, "id" | "name">) {
  for (let i = 0; ; i++) {
    try {
      await send(way, words);
      outcome(way);
      return true;
    } catch (e) {
      if (!(e instanceof Final) && i < WAITS.length) {
        warn("notice by", way, "not sent, trying again:", (e as Error).message);
        await new Promise((done) => setTimeout(done, WAITS[i]));
        continue;
      }
      outcome(way, e);
      console.error("not told", way, (e as Error).message);
      await update((d) => addAct(d, job, `${NAME[way]} 알림 전송 실패. ${(e as Error).message}`, "failed"));
      return false;
    }
  }
}

// Set up so far that a message can get anywhere.
const reaches = (way: Way, notify?: NotifySettings) => !!notify?.[way] && (way !== "kakao" || !!notify.kakao?.refreshToken) && (way !== "phone" || !!notify.phone?.list.length);

// A report goes to the ways chosen for it, also to one that is off for the single backups. None chosen yet: to those that are on.
export function reportWays(which: "daily" | "weekly", notify: NotifySettings = {}): Way[] {
  return WAYS.filter((way) => reaches(way, notify) && (notify[which]?.ways?.includes(way) ?? notify[way]!.on));
}
// Tried again for a while where that can help. Gives back the ways that took it.
export async function deliver(ways: Way[], words: Words): Promise<Way[]> {
  const went = await Promise.all(ways.map((way) => persist(way, words, { id: "", name: "" })));
  return ways.filter((_, i) => went[i]);
}
// Once, for somebody who waits for the answer.
export async function deliverNow(ways: Way[], words: Words) {
  const went = await Promise.allSettled(ways.map((way) => send(way, words)));
  went.forEach((result, i) => outcome(ways[i], result.status === "rejected" ? result.reason : undefined));
  return ways.map((way, i) => ({ way, error: went[i].status === "rejected" ? ((went[i] as PromiseRejectedResult).reason as Error).message : null }));
}

// Returns at once. Nothing that goes wrong here reaches the backup.
function spread(about: Pick<Job, "id" | "name">, make: (language: string) => Promise<Words>) {
  void (async () => {
    await lookOsLanguage();
    const { notify } = await read();
    const words = await make(noticeLanguage(notify));
    await Promise.all(WAYS.filter((way) => notify?.[way]?.on && reaches(way, notify)).map((way) => persist(way, words, about)));
  })().catch((e) => console.error("not told", (e as Error).message));
}
export const tell = (job: Pick<Job, "id" | "name">, entry: Ended, next: number | null) =>
  spread(job, async (language) => ({ ...await compose(job.name || (await speaker(language))("이름 없는 백업"), entry, next, language), ...(!entry.ok && { job: job.id }) }));
export const tellOdd = (job: Pick<Job, "id" | "name" | "method">, hold: Hold) =>
  spread(job, async (language) => composeOdd(job.name || (await speaker(language))("이름 없는 백업"), hold, job.method === "sync", language));
export const tellRoom = (job: Pick<Job, "id" | "name">, places: Short[]) =>
  spread(job, async (language) => composeRoom(job.name || (await speaker(language))("이름 없는 백업"), places, language));
export const tellDrill = (job: Pick<Job, "id" | "name">, why: string, durationMs: number, next: number | null, held = false) =>
  spread(job, async (language) => composeDrill(job.name || (await speaker(language))("이름 없는 백업"), why, durationMs, language, next, held));
export const tellCut = (cloud: string, ends: string | undefined, names: string[]) => spread({ id: "", name: "" }, (language) => composeCut(cloud, ends, names, language));
export const tellFull = (disk: Filling) => spread({ id: "", name: "" }, (language) => composeFull(disk, language));
export const tellPcs = (names: string[], back: boolean, since: number) => spread({ id: "", name: "" }, (language) => composePcs(names, back, since, language));

export async function testNotify(way: Way): Promise<string> {
  const { notify } = await read();
  if (!notify?.[way]) throw new Error("저장 후 사용 가능");
  await lookOsLanguage();
  const language = noticeLanguage(notify);
  const example = await compose((await speaker(language))("시험"), { ok: true, message: "알림 시험 전송. 실제 백업 아님", size: 1.5 * 1024 ** 3, durationMs: 95000 }, Date.now() + DAY, language);
  try { await send(way, way === "phone" ? { ...example, kind: "test" } : example); }
  catch (e) { outcome(way, e); throw e; }
  outcome(way);
  if (way === "phone") return `폰 ${(await read()).notify?.phone?.list.filter((p) => !p.mute).length ?? 0}대에 보냄`;
  return way === "kakao" ? "전송 완료. 카카오톡의 나와의 채팅에 있음" : way === "mail" ? "전송 완료. 받은 편지함 또는 스팸함에 있음" : `전송 완료. ${NAME[way]}에서 확인 가능`;
}
