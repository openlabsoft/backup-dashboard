import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import { addAct, read, shared, update } from "./store";
import { stepText } from "./steps";
import type { HookName, Job, KakaoWay, LogEntry, MailWay, NotifySettings, NotifyView, TelegramWay } from "./types";
import { text } from "./validate";
import { type Texts, translator } from "./words";

// Tells how a backup ended, by e-mail, KakaoTalk (to oneself), Slack, Discord, Telegram, Teams or any address that takes a message. Never waited for by a backup.
const SIGN_IN = "https://kauth.kakao.com/oauth/authorize";
const TOKEN = "https://kauth.kakao.com/oauth/token";
const MEMO = "https://kapi.kakao.com/v2/api/talk/memo/default/send";
const SCOPE = "talk_message";
const LOGIN_TIME = 10 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const LONGEST = 200; // letters, all that Kakao takes
const WAITS = (process.env.BACKUP_NOTIFY_WAITS ?? "10000,60000,300000").split(",").map(Number); // before each new try

export const WAYS = ["mail", "kakao", "slack", "discord", "telegram", "teams", "webhook"] as const;
export type Way = (typeof WAYS)[number];
const NAME: Record<Way, string> = { kakao: "카카오톡", mail: "메일", slack: "슬랙", discord: "디스코드", telegram: "텔레그램", teams: "팀즈", webhook: "웹훅" };

class Final extends Error {} // trying again does not help

const home = () => `http://localhost:${process.env.PORT}`;
// Has to be registered at Kakao exactly like this.
export const kakaoReturn = () => `${home()}/api/notify/kakao`;

const MAIL_HOST = "smtp.gmail.com";
const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

const connection = (k?: KakaoWay): NotifyView["kakao"]["connection"] => (!k?.refreshToken ? "none" : k.expired ? "expired" : "ok");

// What the page gets: never a secret.
export function notifyView({ language = "ko", kakao, mail, telegram, ...hooks }: NotifySettings = {}): NotifyView {
  const hook = (name: HookName) => ({ on: !!hooks[name]?.on, hasUrl: !!hooks[name]?.url });
  return {
    language,
    slack: hook("slack"), discord: hook("discord"), teams: hook("teams"), webhook: hook("webhook"),
    telegram: { on: !!telegram?.on, hasToken: !!telegram?.token, chat: telegram?.chat ?? "" },
    kakao: { on: !!kakao?.on, restKey: kakao?.restKey ?? "", hasSecret: !!kakao?.clientSecret, connection: connection(kakao), redirect: kakaoReturn() },
    mail: { on: !!mail?.on, user: mail?.user ?? "", hasPassword: !!mail?.password, to: mail?.to ?? "", host: mail?.host ?? MAIL_HOST },
  };
}

export async function saveNotifyLanguage(value: unknown) {
  const language = text(value);
  if (!/^[a-zA-Z-]{2,8}$/.test(language) || (language !== "ko" && !Object.keys(await dictionary(language)).length)) throw new Error("없는 언어입니다.");
  await update((d) => { (d.notify ??= {}).language = language; });
}

// The settings of one way, or only { on } to switch it.
export async function saveNotify(way: Way, body: Record<string, unknown>) {
  const telegram = way === "telegram" && typeof body.on !== "boolean" ? await readTelegram(body) : undefined;
  await update((d) => {
    const all = (d.notify ??= {});
    if (typeof body.on === "boolean") {
      const now = all[way];
      if (!now) throw new Error("먼저 저장하세요.");
      if (now.on !== body.on) addAct(d, null, `${NAME[way]} 알림을 ${body.on ? "켰습니다" : "껐습니다"}.`);
      now.on = body.on;
      return;
    }
    const on = all[way]?.on ?? true; // filled in for the first time: that is what for
    if (telegram) all.telegram = { on, ...telegram };
    else if (isHook(way)) all[way] = { on, url: readHook(way, text(body.url)) || all[way]?.url || need("주소를 입력하세요.") };
    else if (way === "kakao") {
      const old = all.kakao;
      const restKey = text(body.restKey);
      if (!restKey) throw new Error("REST API 키를 입력하세요.");
      if (!/^[\w-]{10,200}$/.test(restKey)) throw new Error("REST API 키가 올바르지 않습니다. 키 값만 넣으세요.");
      const same = old?.restKey === restKey;
      const clientSecret = text(body.clientSecret) || (same ? old?.clientSecret : undefined);
      if (clientSecret && (clientSecret.length > 200 || /\s/.test(clientSecret))) throw new Error("클라이언트 시크릿이 올바르지 않습니다. 비밀 값만 넣으세요.");
      // The connection belongs to the key.
      all.kakao = { on, restKey, clientSecret, ...(same && { refreshToken: old.refreshToken, until: old.until, expired: old.expired }) };
    } else if (way === "mail") {
      const old = all.mail;
      const user = text(body.user);
      const to = text(body.to) || user;
      const host = (text(body.host) || MAIL_HOST).toLowerCase();
      if (!ADDRESS.test(user)) throw new Error("보내는 메일 주소가 올바르지 않습니다. 예: 이름@gmail.com");
      if (!to.split(/\s*,\s*/).every((one) => ADDRESS.test(one))) throw new Error("받는 메일 주소가 올바르지 않습니다. 여러 개면 쉼표로 나누세요.");
      if (!/^[a-z0-9][a-z0-9.-]*(:\d{1,5})?$/.test(host)) throw new Error("메일 서버가 올바르지 않습니다. 예: smtp.gmail.com");
      const typed = typeof body.password === "string" ? body.password.trim() : "";
      // Google shows its app passwords in four groups with spaces that do not belong to them.
      const password = (host === MAIL_HOST ? typed.replace(/\s/g, "") : typed) || (old?.user === user && old.host === host ? old.password : "");
      if (!password) throw new Error("앱 비밀번호를 입력하세요.");
      all.mail = { on, user, password, to, host };
    }
    addAct(d, null, `${NAME[way]} 알림 설정을 저장했습니다.`);
  });
  if (way === "kakao") shared.kakao.access = undefined;
}

export const forgetNotify = (way: Way) =>
  update((d) => {
    if (d.notify?.[way]) addAct(d, null, `${NAME[way]} 알림 설정을 지웠습니다.`);
    delete d.notify?.[way];
    if (way === "kakao") shared.kakao.access = undefined;
  });

// Kakao

type Tokens = { access_token: string; expires_in: number; refresh_token?: string; refresh_token_expires_in?: number; scope?: string };

const reach = (url: string, init: RequestInit) =>
  fetch(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000) }).catch(() => {
    throw new Error("카카오에 연결할 수 없습니다. 인터넷을 확인하세요.");
  });

async function askTokens(k: KakaoWay, values: Record<string, string>): Promise<Tokens> {
  const r = await reach(TOKEN, { method: "POST", body: new URLSearchParams({ client_id: k.restKey, ...(k.clientSecret && { client_secret: k.clientSecret }), ...values }) });
  const body = (await r.json().catch(() => null)) as (Tokens & { error?: string; error_code?: string }) | null;
  if (r.ok && body?.access_token) return body;
  if (r.status >= 500 || r.status === 429 || !body?.error) throw new Error(`카카오가 응답하지 못했습니다. (${r.status})`);
  if (body.error_code === "KOE010" || body.error === "invalid_client") throw new Final("REST API 키나 클라이언트 시크릿이 맞지 않습니다.");
  throw Object.assign(new Final(`카카오가 연결을 거절했습니다. (${body.error_code ?? body.error})`), { ended: body.error === "invalid_grant" });
}

const remember = (t: Tokens) => { shared.kakao.access = { token: t.access_token, until: Date.now() + (t.expires_in - 300) * 1000 }; };
const lasts = (t: Tokens) => (t.refresh_token_expires_in ? new Date(Date.now() + t.refresh_token_expires_in * 1000).toISOString() : undefined);

export async function beginKakao(): Promise<string> {
  const k = (await read()).notify?.kakao;
  if (!k) throw new Error("먼저 REST API 키를 저장하세요.");
  const state = randomBytes(32).toString("base64url");
  shared.kakao.login = { state, restKey: k.restKey, at: Date.now() };
  return `${SIGN_IN}?${new URLSearchParams({ client_id: k.restKey, redirect_uri: kakaoReturn(), response_type: "code", scope: SCOPE, state })}`;
}

export async function finishKakao(query: URLSearchParams) {
  const { login } = shared.kakao;
  if (!login || query.get("state") !== login.state || Date.now() - login.at > LOGIN_TIME) throw new Error("로그인 시간이 지났습니다. 대시보드에서 카카오 연결을 다시 누르세요.");
  shared.kakao.login = undefined;
  if (query.get("error") === "access_denied") throw new Error("카카오에서 허용하지 않아 연결하지 않았습니다.");
  const code = query.get("code");
  if (!code) throw new Error(`카카오가 연결을 거절했습니다. (${query.get("error") ?? "코드 없음"})`);
  const k = (await read()).notify?.kakao;
  if (k?.restKey !== login.restKey) throw new Error("로그인하는 동안 설정이 바뀌었습니다. 카카오 연결을 다시 누르세요.");
  const t = await askTokens(k, { grant_type: "authorization_code", code, redirect_uri: kakaoReturn() });
  if (!t.scope?.split(" ").includes(SCOPE)) throw new Error("카카오톡 메시지 보내기 권한이 빠졌습니다. 카카오 개발자 사이트의 동의항목에서 '카카오톡 메시지 전송'을 켜고, 다시 연결하면서 허용하세요.");
  if (!t.refresh_token) throw new Error("카카오가 계속 쓸 수 있는 연결을 주지 않았습니다. 다시 연결하세요.");
  await update((d) => {
    const now = d.notify?.kakao;
    if (now?.restKey !== login.restKey) throw new Error("로그인하는 동안 설정이 바뀌었습니다. 카카오 연결을 다시 누르세요.");
    Object.assign(now, { refreshToken: t.refresh_token, until: lasts(t), expired: undefined });
    addAct(d, null, "카카오톡에 연결했습니다.");
  });
  remember(t);
}

// A pass for some hours. Kakao gives a new connection by itself when the old one has less than a month left.
async function renew(): Promise<string> {
  const k = (await read()).notify?.kakao;
  if (!k?.refreshToken) throw new Final("카카오톡이 연결되지 않았습니다. 알림 설정에서 카카오 연결을 누르세요.");
  const { refreshToken } = k;
  const keep = (change: Partial<KakaoWay>) => update((d) => {
    const now = d.notify?.kakao;
    if (now?.refreshToken === refreshToken) Object.assign(now, change);
  });
  try {
    const t = await askTokens(k, { grant_type: "refresh_token", refresh_token: refreshToken });
    if (t.refresh_token) await keep({ refreshToken: t.refresh_token, until: lasts(t) });
    if (k.expired) await keep({ expired: undefined });
    remember(t);
    return t.access_token;
  } catch (e) {
    if (!(e as { ended?: boolean }).ended) throw e;
    await keep({ expired: true });
    throw new Final("카카오톡 연결이 끊겼습니다. 알림 설정에서 카카오 연결을 다시 누르세요.");
  }
}

// Without a message for two months the connection would run out. Looked at with the schedule, once a day.
export async function keepKakao() {
  if (Date.now() - shared.kakao.looked < DAY) return;
  shared.kakao.looked = Date.now();
  const k = (await read()).notify?.kakao;
  if (k?.refreshToken && !k.expired && k.until && Date.parse(k.until) - Date.now() < 29 * DAY) await renew().catch((e) => console.error("kakao not renewed", (e as Error).message));
}

async function sendKakao(words: string) {
  const known = shared.kakao.access;
  const send = async (token: string) => {
    const template = { object_type: "text", text: words, link: { web_url: home(), mobile_web_url: home() } };
    const r = await reach(MEMO, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: new URLSearchParams({ template_object: JSON.stringify(template) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as { result_code?: number; code?: number } | null };
  };
  let { status, body } = await send(known && known.until > Date.now() ? known.token : await renew());
  if (status === 401) ({ status, body } = await send(await renew()));
  if (status === 200 && body?.result_code === 0) return;
  if (body?.code === -3 || body?.code === -402) throw new Final("카카오톡 메시지 보내기 권한이 없습니다. 카카오 개발자 사이트의 동의항목에서 '카카오톡 메시지 전송'을 켠 뒤 다시 연결하세요.");
  const Kind = status >= 400 && status < 500 && status !== 429 ? Final : Error;
  throw new Kind(`카카오가 메시지를 받지 않았습니다. (${body?.code ?? status})`);
}

// E-mail

async function sendMail(m: MailWay, title: string, words: string) {
  const [host, port = "465"] = m.host.split(":");
  const way = nodemailer.createTransport({ host, port: Number(port), secure: port !== "587" && port !== "25", requireTLS: true, auth: { user: m.user, pass: m.password }, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000 });
  try {
    await way.sendMail({ from: { name: "백업 대시보드", address: m.user }, to: m.to.split(/\s*,\s*/), subject: title, text: words });
  } catch (e) {
    const { code, responseCode = 0 } = e as { code?: string; responseCode?: number };
    // The answer of the server can hold the address, never the password; still only what helps is told.
    if (code === "EAUTH" && (responseCode < 400 || responseCode >= 500)) throw new Final(host === MAIL_HOST ? "구글이 로그인을 받아 주지 않았습니다. 메일 주소와 앱 비밀번호를 확인하세요. 구글 비밀번호를 바꾸면 앱 비밀번호도 새로 만들어야 합니다." : "메일 서버가 로그인을 받아 주지 않았습니다. 주소와 비밀번호를 확인하세요.");
    if (responseCode >= 500) throw new Final(`메일 서버가 메일을 받지 않았습니다. (${responseCode})`);
    throw new Error(`메일 서버에 연결할 수 없습니다. (${code ?? (responseCode || "응답 없음")})`);
  } finally {
    way.close();
  }
}

// Slack, Discord, Teams and others: a message goes to a secret address

const need = (what: string): never => { throw new Error(what); };
const isHook = (way: Way): way is HookName => way === "slack" || way === "discord" || way === "teams" || way === "webhook";
const PLACES: Partial<Record<HookName, RegExp>> = {
  slack: /^https:\/\/hooks\.slack(-gov)?\.com\/\S+$/,
  discord: /^https:\/\/((ptb|canary)\.)?discord(app)?\.com\/api\/(v\d+\/)?webhooks\/\S+$/,
  teams: /^https:\/\/\S+$/,
};
function readHook(way: HookName, url: string) {
  if (!url) return "";
  if (url.length > 2000 || !URL.canParse(url) || !(PLACES[way] ?? /^https?:\/\/\S+$/).test(url)) throw new Error(`${NAME[way]} 주소가 올바르지 않습니다. 받아 온 주소를 그대로 붙여 넣으세요.`);
  return url;
}

// The address is a secret, so an error never holds it.
async function post(name: string, url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000) }).catch(() => {
    throw new Error(`${name}에 연결할 수 없습니다. 주소와 인터넷을 확인하세요.`);
  });
  return { status: r.status, ok: r.ok, body: await r.text().catch(() => "") };
}
const refused = (name: string, status: number) => {
  const Kind = status >= 400 && status < 500 && status !== 429 && status !== 408 ? Final : Error;
  return new Kind(status === 404 || status === 410 || status === 401 || status === 403 ? `${name}에서 이 주소를 받아 주지 않습니다. 지워졌는지 확인하고 새 주소를 넣으세요. (${status})` : `${name}에서 메시지를 받지 않았습니다. (${status})`);
};

const PAYLOAD: Record<HookName, (w: Words) => unknown> = {
  slack: (w) => ({ text: w.long.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").slice(0, 3500) }),
  discord: (w) => ({ content: w.long.slice(0, 1900), allowed_mentions: { parse: [] } }),
  // Only cards come through at Teams.
  teams: (w) => ({ type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", contentUrl: null, content: {
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.2",
    body: w.long.split("\n").map((line, i) => ({ type: "TextBlock", text: line.slice(0, 2000), wrap: true, ...(i ? { spacing: "Small" } : { weight: "Bolder", size: "Medium" }) })),
  } }] }),
  webhook: (w) => ({ title: w.title, text: w.long, ok: w.ok, backup: w.name }),
};

async function sendHook(way: HookName, url: string, words: Words) {
  const r = await post(NAME[way], url, PAYLOAD[way](words));
  if (!r.ok) throw refused(NAME[way], r.status);
}

// Telegram

const BOT = /^\d{5,15}:[\w-]{30,60}$/;
const bot = async (token: string, what: string, body: unknown) => {
  const r = await post("텔레그램", `https://api.telegram.org/bot${token}/${what}`, body);
  let answer: { ok?: boolean; description?: string; result?: unknown } = {};
  try { answer = JSON.parse(r.body); } catch { /* told by the status */ }
  if (r.ok && answer.ok) return answer.result;
  if (r.status === 401 || r.status === 404) throw new Final("텔레그램 봇 토큰이 맞지 않습니다.");
  if (r.status === 403) throw new Final("텔레그램 봇이 대화방에 보낼 수 없습니다. 봇에게 먼저 말을 걸거나 봇을 대화방에 넣으세요.");
  if (r.status === 400 && /chat not found/i.test(answer.description ?? "")) throw new Final("텔레그램 대화방을 찾을 수 없습니다. 대화방 번호를 확인하세요.");
  throw refused("텔레그램", r.status);
};

// Without the number of a chat, the one that wrote to the bot last is taken.
async function readTelegram(body: Record<string, unknown>): Promise<Omit<TelegramWay, "on">> {
  const old = (await read()).notify?.telegram;
  const token = text(body.token) || old?.token || need("봇 토큰을 입력하세요.");
  if (!BOT.test(token)) throw new Error("봇 토큰이 올바르지 않습니다. 예: 123456789:글자");
  const typed = text(body.chat);
  if (typed) {
    if (!/^(-?\d{1,20}|@\w{4,40})$/.test(typed)) throw new Error("대화방 번호가 올바르지 않습니다. 비워 두면 저절로 찾습니다.");
    return { token, chat: typed };
  }
  const news = (await bot(token, "getUpdates", { limit: 100 })) as { message?: { chat?: { id: number } }; channel_post?: { chat?: { id: number } }; my_chat_member?: { chat?: { id: number } } }[];
  const chat = news.map((n) => (n.message ?? n.channel_post ?? n.my_chat_member)?.chat?.id).findLast((id) => id !== undefined);
  if (chat === undefined) throw new Error("텔레그램에서 봇에게 아무 말이나 먼저 보낸 뒤 다시 저장하세요.");
  return { token, chat: String(chat) };
}

// What is told

const dictionary = async (id: string): Promise<Texts> => JSON.parse(await fs.readFile(path.join(process.cwd(), "src", "i18n", `${id}.json`), "utf8").catch(() => "{}"));
export async function speaker(language = "ko") {
  if (language === "ko") return (s: string) => s;
  return translator(...await Promise.all([dictionary("en"), language === "en" ? {} : dictionary(language)]));
}

const when = (at: number, language: string) => {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(language === "ko" ? "ko-KR" : language, options).format(at);
  if (language !== "ko") return part({ weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${part({ month: "long", day: "numeric" })}(${part({ weekday: "short" })}) ${part({ hour: "numeric", minute: "2-digit" })}`;
};

function size(n: number, language: string) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  for (; n >= 1024 && i < units.length - 1; i++) n /= 1024;
  return `${n.toLocaleString(language, { maximumFractionDigits: n < 10 && i > 0 ? 1 : 0 })}${language === "ko" ? "" : " "}${units[i]}`;
}

function took(ms: number, language: string) {
  const s = Math.max(1, Math.round(ms / 1000)), m = Math.floor(s / 60);
  if (language === "ko") return s < 60 ? `${s}초` : m < 60 ? `${m}분 ${s % 60}초` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
  const part = (n: number, unit: string) => new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "short" }).format(n);
  return s < 60 ? part(s, "second") : m < 60 ? `${part(m, "minute")} ${part(s % 60, "second")}` : `${part(Math.floor(m / 60), "hour")} ${part(m % 60, "minute")}`;
}

type Ended = Pick<LogEntry, "ok" | "message" | "size" | "step" | "stepNo" | "stepOf"> & { durationMs?: number };

type Words = { name: string; ok: boolean; title: string; long: string; short: string };

// `next`: null when it is not going to run by itself.
export async function compose(name: string, entry: Ended, next: number | null, language = "ko"): Promise<Words> {
  const tr = await speaker(language);
  const title = `${entry.ok ? `✅ ${tr("백업 성공")}` : `🔴 ${tr("백업 실패")}`}: ${name}`;
  const soon = next !== null && next <= Date.now() + 60000;
  const rest = [
    ...(entry.ok && entry.size !== undefined ? [`${tr("용량")}: ${size(entry.size, language)}`] : []),
    ...(entry.durationMs ? [`${tr("걸린 시간")}: ${took(entry.durationMs, language)}`] : []),
    `${tr(entry.ok ? "다음 백업" : "다시 백업")}: ${next === null ? tr("없음 (자동 백업 꺼짐)") : soon ? tr("곧 시작") : when(next, language)}`,
  ];
  const where = entry.step ? [tr(`${stepText(entry)}에서 멈춤${entry.stepOf ? ` (모두 ${entry.stepOf}단계)` : ""}`)] : [];
  const why = tr(entry.message);
  const all = (head: string, why: string) => [head, ...where, why, ...rest].join("\n");
  // The time of the next one is never what is cut off.
  const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, Math.max(0, most - 1))}…` : s);
  const head = cut(title, 60);
  return { name, ok: entry.ok, title, long: all(title, why), short: all(head, cut(why, LONGEST - all(head, "").length)) };
}

const send = async (way: Way, words: Words) => {
  if (way === "kakao") return sendKakao(words.short);
  const all = (await read()).notify;
  if (way === "mail" && all?.mail) return sendMail(all.mail, words.title, words.long);
  if (way === "telegram" && all?.telegram) return void (await bot(all.telegram.token, "sendMessage", { chat_id: all.telegram.chat, text: words.long.slice(0, 4000), link_preview_options: { is_disabled: true } }));
  if (isHook(way) && all?.[way]) return sendHook(way, all[way].url, words);
  throw new Final(`${NAME[way]} 설정이 없습니다.`);
};

async function persist(way: Way, words: Words, job: Pick<Job, "id" | "name">) {
  for (let i = 0; ; i++) {
    try {
      return await send(way, words);
    } catch (e) {
      if (!(e instanceof Final) && i < WAITS.length) {
        await new Promise((done) => setTimeout(done, WAITS[i]));
        continue;
      }
      console.error("not told", way, (e as Error).message);
      return update((d) => addAct(d, job, `${NAME[way]} 알림을 보내지 못했습니다. ${(e as Error).message}`, "failed"));
    }
  }
}

// Returns at once. Nothing that goes wrong here reaches the backup.
export function tell(job: Pick<Job, "id" | "name">, entry: Ended, next: number | null) {
  void (async () => {
    const { notify } = await read();
    const language = notify?.language;
    const words = await compose(job.name || (await speaker(language))("이름 없는 백업"), entry, next, language);
    await Promise.all(WAYS.filter((way) => notify?.[way]?.on && (way !== "kakao" || notify.kakao?.refreshToken)).map((way) => persist(way, words, job)));
  })().catch((e) => console.error("not told", (e as Error).message));
}

export async function testNotify(way: Way): Promise<string> {
  const { notify } = await read();
  if (!notify?.[way]) throw new Error("먼저 저장하세요.");
  const example = await compose((await speaker(notify.language))("시험"), { ok: true, message: "알림이 잘 가는지 보는 시험입니다. 진짜 백업이 아닙니다.", size: 1.5 * 1024 ** 3, durationMs: 95000 }, Date.now() + DAY, notify.language);
  await send(way, example);
  return way === "kakao" ? "보냈습니다. 카카오톡의 나와의 채팅을 보세요." : way === "mail" ? "보냈습니다. 받은 편지함을 보세요. 없으면 스팸함도 확인하세요." : `보냈습니다. ${NAME[way]}에서 확인하세요.`;
}
