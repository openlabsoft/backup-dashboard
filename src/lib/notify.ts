import { dictionary, compose, type Ended, speaker, type Words } from "./notify-words";
import { Final, NAME, need, type Way, WAYS } from "./notify-base";
import { isHook, readHook, sendHook } from "./notify-hooks";
import { kakaoReturn, sendKakao } from "./notify-kakao";
import { MAIL_HOST, sendMail } from "./notify-mail";
import { readTelegram, sendTelegram } from "./notify-telegram";
import { addAct, read, shared, update } from "./store";
import type { HookName, Job, KakaoWay, NotifySettings, NotifyView } from "./types";
import { text } from "./validate";

// Tells how a backup ended, by e-mail, KakaoTalk (to oneself), Slack, Discord, Telegram, Teams or any address that takes a message. Never waited for by a backup.
const DAY = 24 * 60 * 60 * 1000;
const WAITS = (process.env.BACKUP_NOTIFY_WAITS ?? "10000,60000,300000").split(",").map(Number); // before each new try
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

const send = async (way: Way, words: Words) => {
  if (way === "kakao") return sendKakao(words.short);
  const all = (await read()).notify;
  if (way === "mail" && all?.mail) return sendMail(all.mail, words.title, words.long);
  if (way === "telegram" && all?.telegram) return sendTelegram(all.telegram, words.long);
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
