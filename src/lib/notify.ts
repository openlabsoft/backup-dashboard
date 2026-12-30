import { DAILY, partsOf } from "./daily";
import { warn } from "./log";
import { FIXED } from "./fixed";
import { dictionary, compose, composeCut, composeDrill, composePcs, composeRoom, type Ended, type Short, speaker, type Words } from "./notify-words";
import { Final, NAME, need, type Way, WAYS } from "./notify-base";
import { isHook, readHook, sendHook } from "./notify-hooks";
import { kakaoReturn, sendKakao } from "./notify-kakao";
import { MAIL_HOST, sendMail } from "./notify-mail";
import { readTelegram, sendTelegram } from "./notify-telegram";
import { osLanguage, setOsLanguage } from "./languages";
import { readOsLanguage } from "./os-language";
import { addAct, read, shared, update } from "./store";
import type { HookName, Job, KakaoWay, NotifySettings, NotifyView } from "./types";
import { text } from "./validate";

// Tells how a backup ended, by e-mail, KakaoTalk (to oneself), Slack, Discord, Telegram, Teams or any address that takes a message. Never waited for by a backup.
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
    setOsLanguage(sure ? id : notify?.os ?? id);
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
export function notifyView(notify: NotifySettings = {}): NotifyView {
  const { kakao, mail, telegram, daily, ...hooks } = notify;
  void lookOsLanguage();
  const hook = (name: HookName) => ({ on: !!hooks[name]?.on, hasUrl: !!hooks[name]?.url });
  return {
    language: noticeLanguage(notify), os: osLanguage(), chosen: !follows(notify), daily: { ...DAILY, ...daily, parts: partsOf(daily), last: undefined, seen: undefined } as NotifyView["daily"], // the last two are of no use there
    slack: hook("slack"), discord: hook("discord"), teams: hook("teams"), webhook: hook("webhook"),
    telegram: { on: !!telegram?.on, hasToken: !!telegram?.token, chat: telegram?.chat ?? "" },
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

// The settings of one way, or only { on } to switch it.
export async function saveNotify(way: Way, body: Record<string, unknown>) {
  const telegram = way === "telegram" && typeof body.on !== "boolean" ? await readTelegram(body) : undefined;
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
    else if (isHook(way)) all[way] = { on, url: readHook(way, text(body.url)) || all[way]?.url || need("주소 필요") };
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
}

export const forgetNotify = (way: Way) =>
  update((d) => {
    if (d.notify?.[way]) addAct(d, null, `${NAME[way]} 알림 설정 삭제`);
    delete d.notify?.[way];
    if (way === "kakao") shared.kakao.access = undefined;
  });

const send = async (way: Way, words: Words) => {
  if (way === "kakao") return sendKakao(words.short);
  const all = (await read()).notify;
  if (way === "mail" && all?.mail) return sendMail(all.mail, words.title, words.long);
  if (way === "telegram" && all?.telegram) return sendTelegram(all.telegram, words.long);
  if (isHook(way) && all?.[way]) return sendHook(way, all[way].url, words);
  throw new Final(`${NAME[way]} 설정 없음`);
};

async function persist(way: Way, words: Words, job: Pick<Job, "id" | "name">) {
  for (let i = 0; ; i++) {
    try {
      await send(way, words);
      return true;
    } catch (e) {
      if (!(e instanceof Final) && i < WAITS.length) {
        warn("notice by", way, "not sent, trying again:", (e as Error).message);
        await new Promise((done) => setTimeout(done, WAITS[i]));
        continue;
      }
      console.error("not told", way, (e as Error).message);
      await update((d) => addAct(d, job, `${NAME[way]} 알림 전송 실패. ${(e as Error).message}`, "failed"));
      return false;
    }
  }
}

// The daily report goes to the ways chosen for it, also to one that is off for the single backups. None chosen yet: to those that are on.
export function dailyWays(notify: NotifySettings = {}): Way[] {
  return WAYS.filter((way) => notify[way] && (way !== "kakao" || notify.kakao?.refreshToken) && (notify.daily?.ways?.includes(way) ?? notify[way].on));
}
// Tried again for a while where that can help. Gives back the ways that took it.
export async function deliver(ways: Way[], words: Words): Promise<Way[]> {
  const went = await Promise.all(ways.map((way) => persist(way, words, { id: "", name: "" })));
  return ways.filter((_, i) => went[i]);
}
// Once, for somebody who waits for the answer.
export async function deliverNow(ways: Way[], words: Words) {
  const went = await Promise.allSettled(ways.map((way) => send(way, words)));
  return ways.map((way, i) => ({ way, error: went[i].status === "rejected" ? ((went[i] as PromiseRejectedResult).reason as Error).message : null }));
}

// Returns at once. Nothing that goes wrong here reaches the backup.
function spread(about: Pick<Job, "id" | "name">, make: (language: string) => Promise<Words>) {
  void (async () => {
    await lookOsLanguage();
    const { notify } = await read();
    const words = await make(noticeLanguage(notify));
    await Promise.all(WAYS.filter((way) => notify?.[way]?.on && (way !== "kakao" || notify.kakao?.refreshToken)).map((way) => persist(way, words, about)));
  })().catch((e) => console.error("not told", (e as Error).message));
}
export const tell = (job: Pick<Job, "id" | "name">, entry: Ended, next: number | null) =>
  spread(job, async (language) => compose(job.name || (await speaker(language))("이름 없는 백업"), entry, next, language));
export const tellRoom = (job: Pick<Job, "id" | "name">, places: Short[]) =>
  spread(job, async (language) => composeRoom(job.name || (await speaker(language))("이름 없는 백업"), places, language));
export const tellDrill = (job: Pick<Job, "id" | "name">, why: string, durationMs: number, next: number | null) =>
  spread(job, async (language) => composeDrill(job.name || (await speaker(language))("이름 없는 백업"), why, durationMs, language, next));
export const tellCut = (cloud: string, ends: string | undefined, names: string[]) => spread({ id: "", name: "" }, (language) => composeCut(cloud, ends, names, language));
export const tellPcs = (names: string[], back: boolean, since: number) => spread({ id: "", name: "" }, (language) => composePcs(names, back, since, language));

export async function testNotify(way: Way): Promise<string> {
  const { notify } = await read();
  if (!notify?.[way]) throw new Error("저장 후 사용 가능");
  await lookOsLanguage();
  const language = noticeLanguage(notify);
  const example = await compose((await speaker(language))("시험"), { ok: true, message: "알림 시험 전송. 실제 백업 아님", size: 1.5 * 1024 ** 3, durationMs: 95000 }, Date.now() + DAY, language);
  await send(way, example);
  return way === "kakao" ? "전송 완료. 카카오톡의 나와의 채팅에 있음" : way === "mail" ? "전송 완료. 받은 편지함 또는 스팸함에 있음" : `전송 완료. ${NAME[way]}에서 확인 가능`;
}
