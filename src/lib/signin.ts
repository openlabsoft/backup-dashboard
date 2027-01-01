import { moveAccount } from "./cloud-accounts";
import { finishSetup } from "./validate";
import { FIXED } from "./fixed";
import { createHash, randomBytes } from "node:crypto";
import { allStores, asJob, depotOf, titled } from "./depot-place";
import { addAct, read, shared, update } from "./store";
import { drivesIn, drivesOf } from "./places";
import { cloudName } from "./steps";
import type { Job, S3 } from "./types";

// OneDrive and Dropbox: the person signs in there once, and this program gets a pass that it renews by itself. Neither needs a secret or an address to come back to,
// so it can be done from any device: OneDrive is given a code to type there, Dropbox shows one to type here.
type Signed = "onedrive" | "dropbox";
const MICROSOFT = process.env.BACKUP_ONEDRIVE_ENDPOINT ?? "https://login.microsoftonline.com"; // the others are servers for tests
const DROPBOX = process.env.BACKUP_DROPBOX_ENDPOINT ?? "https://api.dropboxapi.com";
const SCOPE = "Files.ReadWrite offline_access";
const TIME = FIXED.signInCode;

type Tokens = { access_token: string; refresh_token?: string; expires_in?: number };
type Begun = { jobId: string; kind: Signed; app: string; secret: string; at: number }; // secret: Microsoft's device code, or what proves to Dropbox that it was asked from here
const begun = new Map<string, Begun>();

class Refused extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

async function ask(kind: Signed, url: string, values: Record<string, string>) {
  const name = cloudName({ s3: { kind } });
  const r = await fetch(url, { method: "POST", body: new URLSearchParams(values), cache: "no-store", signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error(`${name}에 연결할 수 없음. 인터넷 문제`); });
  const body = await r.json().catch(() => null) as Record<string, unknown> | null;
  if (r.ok && body) return body;
  const code = String(body?.error ?? "");
  if (r.status >= 500 || r.status === 429 || !code) throw new Error(`${name}가 응답하지 못함. (${r.status})`);
  throw new Refused(code, code === "invalid_client" || code === "unauthorized_client" || code.startsWith("invalid_client_id") ? (kind === "onedrive" ? "앱 ID가 맞지 않거나, 앱의 인증 화면에서 \"공용 클라이언트 흐름 허용\"이 꺼져 있음" : "앱 키가 맞지 않음") : `${name}가 연결을 거절함. (${code})`);
}

const tokenOf = (kind: Signed) => (kind === "onedrive" ? `${MICROSOFT}/common/oauth2/v2.0/token` : `${DROPBOX}/oauth2/token`);

const cloudOf = (job: Job) => {
  const s3 = job.drive?.s3;
  if (s3?.kind !== "onedrive" && s3?.kind !== "dropbox") throw new Error("저장 후 연결 가능");
  if (!s3.accessKey) throw new Error(s3.kind === "onedrive" ? "앱 ID 저장 필요" : "앱 키 저장 필요");
  return s3 as S3 & { kind: Signed };
};

// Where to sign in. With a code: that one is typed there; without: the page there shows one that is typed here.
export async function beginSignIn(job: Job): Promise<{ url: string; code?: string }> {
  const { kind, accessKey: app } = cloudOf(job);
  if (kind === "onedrive") {
    const got = await ask(kind, `${MICROSOFT}/common/oauth2/v2.0/devicecode`, { client_id: app, scope: SCOPE });
    begun.set(`${job.id} ${kind}`, { jobId: job.id, kind, app, secret: String(got.device_code), at: Date.now() });
    return { url: String(got.verification_uri), code: String(got.user_code) };
  }
  const secret = randomBytes(32).toString("base64url");
  begun.set(`${job.id} ${kind}`, { jobId: job.id, kind, app, secret, at: Date.now() });
  return { url: `https://www.dropbox.com/oauth2/authorize?${new URLSearchParams({ client_id: app, response_type: "code", token_access_type: "offline", code_challenge: createHash("sha256").update(secret).digest("base64url"), code_challenge_method: "S256" })}` };
}

// Whether the person is through. For OneDrive the page asks again and again until then.
export async function finishSignIn(job: Job, code: string): Promise<{ done: boolean }> {
  const { kind, accessKey: app } = cloudOf(job);
  const login = begun.get(`${job.id} ${kind}`);
  if (!login || login.kind !== kind || login.app !== app || Date.now() - login.at > TIME) throw new Error("로그인 시간이 지남. 다시 연결 필요");
  if (kind === "dropbox" && !code) throw new Error("드롭박스 코드 필요");
  let tokens: Tokens;
  try {
    tokens = await ask(kind, tokenOf(kind), { client_id: app, ...(kind === "onedrive" ? { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: login.secret } : { grant_type: "authorization_code", code, code_verifier: login.secret }) }) as Tokens;
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    if (e.code === "authorization_pending" || e.code === "slow_down") return { done: false };
    if (e.code === "invalid_grant" && kind === "dropbox") throw new Error("코드가 맞지 않음. 드롭박스에 나온 코드 그대로 필요");
    begun.delete(`${job.id} ${kind}`);
    throw e.code === "authorization_declined" ? new Error("마이크로소프트에서 허용하지 않아 연결하지 않음") : e.code === "expired_token" ? new Error("로그인 시간이 지남. 다시 연결 필요") : e;
  }
  begun.delete(`${job.id} ${kind}`);
  const pass = tokens.refresh_token;
  if (!pass) throw new Error(`${cloudName({ s3: { kind } })}가 계속 쓸 수 있는 연결을 주지 않음. 다시 연결 필요`);
  await update((d) => {
    const depot = depotOf(allStores(d), job.id);
    const own = drivesOf(depot ? [asJob(depot)] : d.jobs.filter((j) => j.id === job.id)).find((o) => o.s3?.kind === kind && o.s3.accessKey === app)?.s3;
    if (!own) throw new Error("로그인하는 동안 설정이 바뀜. 다시 연결 필요");
    // Others that used the same connection, or have the same app and none yet, use this one too.
    const before = own.secretKey;
    for (const drive of drivesIn(d)) if (drive.s3?.kind === kind && drive.s3.accessKey === app && (!drive.s3.secretKey || drive.s3.expired || drive.s3.secretKey === before)) Object.assign(drive.s3, { secretKey: pass, expired: undefined });
    finishSetup(d);
    addAct(d, depot && "owner" in depot ? d.jobs.find((j) => j.id === depot.owner) ?? null : depot ? { id: "", name: `공용 백업 저장소 ${titled(d.depots!, depot)}` } : d.jobs.find((j) => j.id === job.id)!, `${cloudName({ s3: { kind } })} 연결 완료`);
  });
  remember(pass, tokens);
  return { done: true };
}

const remember = (pass: string, t: Tokens) => shared.access.set(pass, { token: t.access_token, until: Date.now() + ((t.expires_in ?? 3600) - 300) * 1000 });
export const forgetPass = (s3: S3) => shared.access.delete(s3.secretKey ?? "");

const change = (pass: string, to: Partial<S3>) => update((d) => { for (const drive of drivesIn(d)) if (drive.s3?.secretKey === pass) Object.assign(drive.s3, to); });
const asking = new Map<string, Promise<string>>();

// A pass for some hours. Marks the connection when it is no longer accepted.
export function passOf(s3: S3): Promise<string> {
  const pass = s3.secretKey;
  if (!pass) return Promise.reject(new Error(`${cloudName({ s3 })} 연결 안 됨`));
  const known = shared.access.get(pass);
  if (known && known.until > Date.now()) return Promise.resolve(known.token);
  // Many files at once ask only one time.
  const now = asking.get(pass) ?? renew(s3, pass).finally(() => asking.delete(pass));
  asking.set(pass, now);
  return now;
}

async function renew(s3: S3, pass: string): Promise<string> {
  const kind = s3.kind as Signed;
  try {
    const tokens = await ask(kind, tokenOf(kind), { client_id: s3.accessKey, grant_type: "refresh_token", refresh_token: pass, ...(kind === "onedrive" && { scope: SCOPE }) }) as Tokens;
    remember(pass, tokens);
    // Microsoft gives a new one every time, and an old one ends after 90 days. This backup goes on with the one it has.
    if (tokens.refresh_token && tokens.refresh_token !== pass) {
      remember(tokens.refresh_token, tokens);
      moveAccount(pass, tokens.refresh_token);
      await change(pass, { secretKey: tokens.refresh_token });
    }
    return tokens.access_token;
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    if (e.code === "invalid_grant") {
      // It may have been renewed meanwhile, by a test for example.
      if (drivesIn(await read()).some((o) => o.s3?.secretKey === pass)) await change(pass, { expired: true });
      throw new Error(`${cloudName({ s3 })} 연결 끊김. 설정에서 다시 연결 필요`);
    }
    throw e;
  }
}
