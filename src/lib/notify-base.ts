// What the ways of telling have in common: their names, how a message is posted, and which failures are worth another try.
export const WAYS = ["mail", "kakao", "slack", "discord", "telegram", "teams", "webhook", "phone"] as const;
export type Way = (typeof WAYS)[number];
export const NAME: Record<Way, string> = { kakao: "카카오톡", mail: "메일", slack: "슬랙", discord: "디스코드", telegram: "텔레그램", teams: "팀즈", webhook: "웹훅", phone: "백업 대시보드 앱" };

export class Final extends Error {} // trying again does not help

export const need = (what: string): never => { throw new Error(what); };

// The address is a secret, so an error never holds it.
export async function post(name: string, url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000) }).catch(() => {
    throw new Error(`${name}에 연결할 수 없음. 주소 또는 인터넷 문제`);
  });
  return { status: r.status, ok: r.ok, body: await r.text().catch(() => "") };
}
export const refused = (name: string, status: number) => {
  const Kind = status >= 400 && status < 500 && status !== 429 && status !== 408 ? Final : Error;
  return new Kind(status === 404 || status === 410 || status === 401 || status === 403 ? `${name}에서 이 주소를 받지 않음. 지워진 주소일 수 있음 (${status})` : `${name}에서 메시지를 받지 않음. (${status})`);
};
