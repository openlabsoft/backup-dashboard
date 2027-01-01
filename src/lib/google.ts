import { warn } from "./log";
import { actor } from "./actor";
import { FIXED } from "./fixed";
import { createHash, randomBytes } from "node:crypto";
import { drivesIn, placesOf } from "./places";
import { allStores, depotOf, titled } from "./depot-place";
import { addAct, read, shared, update } from "./store";
import type { Depot, Drive, Job, Way } from "./types";
import { checkClientId, driveFolderId, finishSetup, text } from "./validate";

// Google's sign-in for desktop programs: the person signs in at Google, which sends a one-time code back to the PC in front of the person.
// That can be another one, which looks after this PC: then the code is handed on from there, see pcs.ts. It is worth nothing without the verifier, which stays here.
const SIGN_IN = "https://accounts.google.com/o/oauth2/v2/auth";
const TEST = process.env.BACKUP_GOOGLE_ENDPOINT; // another server, for tests
const TOKEN = `${TEST ?? "https://oauth2.googleapis.com"}/token`;
export const DRIVE = `${TEST ?? "https://www.googleapis.com"}/drive/v3`;
const LOGIN_TIME = FIXED.signIn;

// The whole drive: with less, Google does not let a program into a folder the person made.
const SCOPE = "https://www.googleapis.com/auth/drive";

const random = () => randomBytes(32).toString("base64url");

type Tokens = { access_token: string; refresh_token?: string; expires_in: number; scope?: string; refresh_token_expires_in?: number };
const endOf = (t: Tokens) => (t.refresh_token_expires_in ? new Date(Date.now() + t.refresh_token_expires_in * 1000).toISOString() : undefined);

export class Refused extends Error {
  constructor(public code: string) {
    super(code === "invalid_client" ? "클라이언트 ID나 보안 비밀이 맞지 않음" : `구글이 연결을 거절함. (${code})`);
  }
}

// Fetch errors can contain credentials, the full URL and the account. Log only known transport codes.
export function logGoogleFailure(error: unknown) {
  const e = error as { name?: string; code?: string; cause?: { code?: string; errors?: { code?: string }[] } };
  const code = e?.cause?.code ?? e?.cause?.errors?.[0]?.code ?? e?.code;
  const safe = /^(?:E(?:NOTFOUND|CONNRESET|CONNREFUSED|CONNABORTED|AI_AGAIN|TIMEDOUT|HOSTUNREACH|NETUNREACH|PIPE|ADDRNOTAVAIL|MFILE|NOBUFS)|UND_ERR_(?:CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT|SOCKET)|CERT_HAS_EXPIRED|UNABLE_TO_VERIFY_LEAF_SIGNATURE)$/.test(code ?? "");
  warn("Google fetch", e?.name === "TimeoutError" ? "timeout" : safe ? code : "unknown");
}

const reach = (url: string, init: RequestInit) =>
  fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(20000) }).catch((e) => {
    logGoogleFailure(e);
    throw new Error("구글에 연결할 수 없음. 인터넷 문제");
  });

async function askTokens(drive: Drive, values: Record<string, string>): Promise<Tokens> {
  const r = await reach(TOKEN, { method: "POST", body: new URLSearchParams({ client_id: drive.clientId, client_secret: drive.clientSecret ?? "", ...values }) });
  const body = await r.json().catch(() => null);
  if (r.ok && body?.access_token) return body as Tokens;
  if (r.status >= 500 || r.status === 408 || r.status === 429 || !body?.error) throw new Error(`구글이 응답하지 못함. (${r.status})`);
  throw new Refused(String(body.error));
}

export function connection(drive: Drive): Drive["connection"] {
  if (drive.s3) return !drive.s3.secretKey ? "none" : drive.s3.expired ? "expired" : "ok"; // with keys there is nothing to connect: they go with every request
  return !drive.refreshToken || drive.scope !== SCOPE ? "none" : drive.expired ? "expired" : "ok";
}

// Returns the address of Google's sign-in page.
// `at`: which of its places; the job is as if it went only there.
// `fresh`: with another client than the saved one, which takes its place only when Google has said yes.
export function beginLogin(job: Job, at: string | undefined, port: string, fresh?: { clientId: string; clientSecret: string }): string {
  if (!job.drive || job.drive.s3) throw new Error("구글 드라이브 설정 저장 필요");
  if (fresh) {
    checkClientId(fresh.clientId);
    if (!fresh.clientSecret || fresh.clientSecret.length > 200 || /\s/.test(fresh.clientSecret)) throw new Error("클라이언트 보안 비밀이 올바르지 않음. 비밀 값만 입력 가능");
  } else if (!job.drive.clientId || !job.drive.clientSecret) throw new Error("클라이언트 ID와 보안 비밀 저장 필요");
  for (const [key, l] of shared.logins) if (l.jobId === job.id || Date.now() - l.at > LOGIN_TIME) shared.logins.delete(key);
  const state = random();
  const verifier = random();
  const redirect = `http://127.0.0.1:${port}`;
  const { clientId } = job.drive;
  shared.logins.set(state, { jobId: job.id, place: at, clientId, fresh, verifier, redirect, by: actor(), at: Date.now() });
  return `${SIGN_IN}?${new URLSearchParams({
    client_id: fresh?.clientId ?? clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: SCOPE,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "consent",
  })}`;
}

export async function finishLogin(query: URLSearchParams) {
  const state = query.get("state") ?? "";
  const login = shared.logins.get(state);
  shared.logins.delete(state);
  if (!login || Date.now() - login.at > LOGIN_TIME) throw new Error("로그인 시간이 지남. 대시보드에서 다시 연결 필요");
  if (query.get("error") === "access_denied") throw new Error("구글에서 허용하지 않아 연결하지 않음");
  const code = query.get("code");
  if (!code) throw new Error(`구글이 연결을 거절함. (${query.get("error") ?? "코드 없음"})`);

  const find = (data: { jobs: Job[]; depots?: Depot[] }) => {
    const { jobs } = data, depots = allStores(data);
    const depot = depotOf(depots, login.jobId), job = jobs.find((j) => j.id === login.jobId);
    const drive = depot ? depot.drive : job && (login.place ? placesOf(job).find((p) => p.id === login.place)?.drive : job.drive);
    if (!drive || drive.clientId !== login.clientId) throw new Error("로그인하는 동안 설정이 바뀜. 다시 연결 필요");
    return drive;
  };
  const drive = find(await read());
  const before = drive.refreshToken;
  const tokens = await askTokens({ ...drive, ...login.fresh }, { grant_type: "authorization_code", code, code_verifier: login.verifier, redirect_uri: login.redirect });
  if (!tokens.scope?.split(" ").includes(SCOPE)) throw new Error("구글 드라이브 권한이 빠짐. 드라이브 권한을 허용해서 다시 연결 필요");
  const refreshToken = tokens.refresh_token;
  if (!refreshToken) throw new Error("구글이 계속 쓸 수 있는 연결을 주지 않음. 다시 연결 필요");
  const about = await reach(`${DRIVE}/about?fields=kind`, { headers: { authorization: `Bearer ${tokens.access_token}` } });
  if (!about.ok) {
    const why = await about.text().catch(() => "");
    throw new Error(/accessNotConfigured|SERVICE_DISABLED/.test(why) ? "구글 프로젝트에서 Google Drive API가 꺼져 있음. 켠 뒤 다시 연결 필요" : `구글 드라이브를 열 수 없음. (${about.status})`);
  }
  const joined = new Date().toISOString();
  await update((d) => {
    const drive = find(d), { clientSecret } = drive;
    // Others that used the same connection, or have the same client and none yet, use this one too.
    for (const other of drivesIn(d)) if (other.clientId === login.clientId && other.clientSecret === clientSecret && (!other.refreshToken || other.refreshToken === before)) Object.assign(other, { ...login.fresh, refreshToken, scope: SCOPE, expired: undefined, joined, ends: endOf(tokens) });
    Object.assign(drive, { ...login.fresh, refreshToken, scope: SCOPE, expired: undefined, joined, ends: endOf(tokens) });
    finishSetup(d);
    const depot = depotOf(allStores(d), login.jobId);
    addAct(d, depot && "owner" in depot ? d.jobs.find((j) => j.id === depot.owner) ?? null : depot ? { id: "", name: `공용 백업 저장소 ${titled(d.depots!, depot)}` } : d.jobs.find((j) => j.id === login.jobId) ?? null, "구글 드라이브 API 연결 완료", "did", login.by);
  });
  remember(refreshToken, tokens);
}

const remember = (refreshToken: string, t: Tokens) => shared.access.set(refreshToken, { token: t.access_token, until: Date.now() + (t.expires_in - 300) * 1000 });

export const forget = (job: Job) => shared.access.delete(job.drive?.refreshToken ?? "");

// A pass for about an hour. Marks the connection when Google no longer accepts it.
export async function accessToken(job: Job, displayOnly = false): Promise<string> {
  const refreshToken = job.drive?.refreshToken;
  if (!job.drive || !refreshToken) throw new Error("구글 드라이브 API가 연결되어 있지 않음");
  const known = shared.access.get(refreshToken);
  if (known && known.until > Date.now()) return known.token;
  try {
    const tokens = await askTokens(job.drive, { grant_type: "refresh_token", refresh_token: refreshToken });
    remember(refreshToken, tokens);
    const ends = endOf(tokens);
    if (!displayOnly && ends && !job.drive.ends) await update((d) => { for (const drive of drivesIn(d)) if (drive.refreshToken === refreshToken) drive.ends = ends; });
    return tokens.access_token;
  } catch (e) {
    if (!displayOnly && e instanceof Refused) {
      await update((d) => {
        for (const drive of drivesIn(d)) if (drive.refreshToken === refreshToken) drive.expired = true;
      });
    }
    throw e;
  }
}

const NOT_CONNECTED = "구글 드라이브 API 연결 후 테스트 가능";

// Asks Google for a pass with what is typed now. Nothing is saved or marked.
export async function testClient(job: Job | undefined, id: unknown, secret: unknown, reuse = false): Promise<string> {
  const clientId = text(id);
  if (!clientId) throw new Error("클라이언트 ID 필요");
  checkClientId(clientId);
  const saved = job?.drive;
  if (saved?.clientId && saved.clientId !== clientId) throw new Error("저장된 것과 다른 ID. 저장과 구글 드라이브 API 연결 후 테스트 가능");
  const clientSecret = text(secret) || saved?.clientSecret;
  if (!clientSecret) throw new Error("클라이언트 보안 비밀 필요");
  if (!saved?.refreshToken || connection(saved) !== "ok") throw new Error(NOT_CONNECTED);
  const tokens = await askTokens({ ...saved, clientId, clientSecret }, { grant_type: "refresh_token", refresh_token: saved.refreshToken }).catch((e) => {
    throw e instanceof Refused && e.code === "invalid_grant" ? new Error("구글 드라이브 API 연결 끊김. 다시 연결 필요") : e;
  });
  if (reuse && clientSecret === saved.clientSecret) remember(saved.refreshToken, tokens);
  return "정상";
}

export type Folder = { id: string; name: string; parents?: string[]; driveId?: string };

// Only reads about the folder; nothing is made in the drive.
export async function testDriveFolder(job: Job | undefined, value: unknown, withParents = false, displayOnly = false): Promise<Folder> {
  const address = text(value);
  if (!address) throw new Error("구글 드라이브 저장 URL 필요");
  const id = driveFolderId(address);
  if (!job?.drive || connection(job.drive) !== "ok") throw new Error(NOT_CONNECTED);
  const token = await accessToken(job, displayOnly);
  const r = await reach(`${DRIVE}/files/${id}?supportsAllDrives=true&fields=name,mimeType,trashed,capabilities/canAddChildren${withParents ? ",id,parents,driveId" : ""}`, { headers: { authorization: `Bearer ${token}` } });
  if (r.status === 404) throw new Error("폴더를 찾을 수 없음. 주소 또는 연결한 구글 계정 문제");
  if (r.status === 408 || r.status === 429 || r.status >= 500 || (r.status === 403 && /rateLimitExceeded/i.test(await r.text().catch(() => "")))) throw new Error(`구글이 응답하지 못함. (${r.status})`);
  if (!r.ok) throw new Error(`구글 드라이브를 열 수 없음. (${r.status})`);
  const found = (await r.json().catch(() => { throw new Error("구글의 응답이 중간에 끊김"); })) as Folder & { mimeType: string; trashed?: boolean; capabilities?: { canAddChildren?: boolean } };
  if (found.mimeType !== "application/vnd.google-apps.folder") throw new Error("폴더가 아님");
  if (found.trashed) throw new Error("휴지통에 있는 폴더");
  if (!found.capabilities?.canAddChildren) throw new Error("이 폴더에 저장할 권한이 없음");
  return found;
}

const DEEP = 100; // bound the walk even for incomplete metadata

// The names of a folder and of those around it, from the outside in. Where the account may look no further up it begins there; only the folder itself has to be readable.
export async function nameFolder(job: Job, id: string, first?: Folder): Promise<Way> {
  const token = await accessToken(job, true);
  const get = async <T>(what: string): Promise<T | undefined> => {
    const r = await reach(`${DRIVE}/${what}`, { headers: { authorization: `Bearer ${token}` } });
    if (r.status === 403 || r.status === 404) return void (await r.body?.cancel());
    if (!r.ok) throw new Error(`구글 드라이브를 열 수 없음. (${r.status})`);
    return (await r.json()) as T;
  };
  const names: string[] = [], seen = new Set<string>();
  let mine = false;
  for (let at: string | undefined = id; at && !seen.has(at) && names.length < DEEP;) {
    seen.add(at);
    const one: Folder | undefined = (at === id && first) || await get<Folder>(`files/${encodeURIComponent(at)}?supportsAllDrives=true&fields=id,name,parents,driveId`).catch(() => undefined);
    if (!one?.name) break;
    // The outermost folder of a shared drive only goes by "Drive" there: the drive itself has the name.
    if (one.driveId && one.driveId === one.id) { names.unshift((await get<{ name: string }>(`drives/${encodeURIComponent(one.id)}?fields=name`).catch(() => undefined))?.name ?? one.name); break; }
    if (!one.parents?.length && !one.driveId && (await get<{ id: string }>("files/root?fields=id").catch(() => undefined))?.id === at) { mine = true; break; }
    names.unshift(one.name);
    at = one.parents?.[0];
  }
  if (!names.length && !mine) throw new Error("폴더를 찾을 수 없음");
  return { ...(mine && { mine }), names, at: new Date().toISOString() };
}
