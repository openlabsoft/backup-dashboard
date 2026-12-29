import { randomBytes } from "node:crypto";
import { Final } from "./notify-base";
import { addAct, read, shared, update } from "./store";
import type { KakaoWay } from "./types";

// KakaoTalk, to oneself: signing in, keeping the connection, sending.
const SIGN_IN = "https://kauth.kakao.com/oauth/authorize";
const TOKEN = "https://kauth.kakao.com/oauth/token";
const MEMO = "https://kapi.kakao.com/v2/api/talk/memo/default/send";
const SCOPE = "talk_message";
const LOGIN_TIME = 10 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

const home = () => `http://localhost:${process.env.PORT}`;
// Has to be registered at Kakao exactly like this.
export const kakaoReturn = () => `${home()}/api/notify/kakao`;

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

export async function sendKakao(words: string) {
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
