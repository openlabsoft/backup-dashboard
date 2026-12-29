import { createHash, randomBytes } from "node:crypto";
import { addAct, read, shared, update } from "./store";
import type { Drive, Job } from "./types";
import { checkClientId, driveFolderId, text } from "./validate";

// Google's sign-in for desktop programs: the person signs in at Google, which sends a one-time code back to this PC.
const SIGN_IN = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const ABOUT = "https://www.googleapis.com/drive/v3/about?fields=kind";
const LOGIN_TIME = 10 * 60 * 1000;

// The whole drive: with less, Google does not let a program into a folder the person made.
const SCOPE = "https://www.googleapis.com/auth/drive";

const random = () => randomBytes(32).toString("base64url");

type Tokens = { access_token: string; refresh_token?: string; expires_in: number; scope?: string };

export class Refused extends Error {
  constructor(public code: string) {
    super(code === "invalid_client" ? "클라이언트 ID나 보안 비밀이 맞지 않습니다." : `구글이 연결을 거절했습니다. (${code})`);
  }
}

const reach = (url: string, init: RequestInit) =>
  fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(20000) }).catch(() => {
    throw new Error("구글에 연결할 수 없습니다. 인터넷을 확인하세요.");
  });

async function askTokens(drive: Drive, values: Record<string, string>): Promise<Tokens> {
  const r = await reach(TOKEN, { method: "POST", body: new URLSearchParams({ client_id: drive.clientId, client_secret: drive.clientSecret ?? "", ...values }) });
  const body = await r.json().catch(() => null);
  if (r.ok && body?.access_token) return body as Tokens;
  if (r.status >= 500 || r.status === 429 || !body?.error) throw new Error(`구글이 응답하지 못했습니다. (${r.status})`);
  throw new Refused(String(body.error));
}

export function connection(drive: Drive): Drive["connection"] {
  if (drive.s3) return !drive.s3.secretKey ? "none" : drive.s3.expired ? "expired" : "ok"; // with keys there is nothing to connect: they go with every request
  return !drive.refreshToken || drive.scope !== SCOPE ? "none" : drive.expired ? "expired" : "ok";
}

// Returns the address of Google's sign-in page.
export function beginLogin(job: Job, port: string): string {
  if (!job.drive || job.drive.s3) throw new Error("먼저 구글 드라이브 설정을 저장하세요.");
  if (!job.drive.clientId || !job.drive.clientSecret) throw new Error("클라이언트 ID와 보안 비밀을 먼저 저장하세요.");
  for (const [key, l] of shared.logins) if (l.jobId === job.id || Date.now() - l.at > LOGIN_TIME) shared.logins.delete(key);
  const state = random();
  const verifier = random();
  const redirect = `http://127.0.0.1:${port}`;
  const { clientId } = job.drive;
  shared.logins.set(state, { jobId: job.id, clientId, verifier, redirect, at: Date.now() });
  return `${SIGN_IN}?${new URLSearchParams({
    client_id: clientId,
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
  if (!login || Date.now() - login.at > LOGIN_TIME) throw new Error("로그인 시간이 지났습니다. 대시보드에서 구글 연결을 다시 누르세요.");
  if (query.get("error") === "access_denied") throw new Error("구글에서 허용하지 않아 연결하지 않았습니다.");
  const code = query.get("code");
  if (!code) throw new Error(`구글이 연결을 거절했습니다. (${query.get("error") ?? "코드 없음"})`);

  const find = (jobs: Job[]) => {
    const drive = jobs.find((j) => j.id === login.jobId)?.drive;
    if (!drive || drive.clientId !== login.clientId) throw new Error("로그인하는 동안 설정이 바뀌었습니다. 구글 연결을 다시 누르세요.");
    return drive;
  };
  const drive = find((await read()).jobs);
  const before = drive.refreshToken;
  const tokens = await askTokens(drive, { grant_type: "authorization_code", code, code_verifier: login.verifier, redirect_uri: login.redirect });
  if (!tokens.scope?.split(" ").includes(SCOPE)) throw new Error("구글 드라이브 권한이 빠졌습니다. 다시 연결하면서 드라이브 권한을 허용하세요.");
  const refreshToken = tokens.refresh_token;
  if (!refreshToken) throw new Error("구글이 계속 쓸 수 있는 연결을 주지 않았습니다. 다시 연결하세요.");
  const about = await reach(ABOUT, { headers: { authorization: `Bearer ${tokens.access_token}` } });
  if (!about.ok) {
    const why = await about.text().catch(() => "");
    throw new Error(/accessNotConfigured|SERVICE_DISABLED/.test(why) ? "구글 프로젝트에서 Google Drive API가 켜져 있지 않습니다. 켠 뒤 다시 연결하세요." : `구글 드라이브를 열 수 없습니다. (${about.status})`);
  }
  await update((d) => {
    const drive = find(d.jobs);
    // Others that used the same connection, or have the same client and none yet, use this one too.
    for (const { drive: other } of d.jobs) if (other?.clientId === login.clientId && other.clientSecret === drive.clientSecret && (!other.refreshToken || other.refreshToken === before)) Object.assign(other, { refreshToken, scope: SCOPE, expired: undefined });
    Object.assign(drive, { refreshToken, scope: SCOPE, expired: undefined });
    addAct(d, d.jobs.find((j) => j.id === login.jobId) ?? null, "구글 드라이브에 연결했습니다.");
  });
  remember(refreshToken, tokens);
}

const remember = (refreshToken: string, t: Tokens) => shared.access.set(refreshToken, { token: t.access_token, until: Date.now() + (t.expires_in - 300) * 1000 });

export const forget = (job: Job) => shared.access.delete(job.drive?.refreshToken ?? "");

// A pass for about an hour. Marks the connection when Google no longer accepts it.
export async function accessToken(job: Job): Promise<string> {
  const refreshToken = job.drive?.refreshToken;
  if (!job.drive || !refreshToken) throw new Error("구글 드라이브가 연결되어 있지 않습니다.");
  const known = shared.access.get(refreshToken);
  if (known && known.until > Date.now()) return known.token;
  try {
    const tokens = await askTokens(job.drive, { grant_type: "refresh_token", refresh_token: refreshToken });
    remember(refreshToken, tokens);
    return tokens.access_token;
  } catch (e) {
    if (e instanceof Refused) {
      await update((d) => {
        for (const { drive } of d.jobs) if (drive?.refreshToken === refreshToken) drive.expired = true;
      });
    }
    throw e;
  }
}

const NOT_CONNECTED = "구글 연결을 한 뒤 테스트할 수 있습니다.";

// Asks Google for a pass with what is typed now. Nothing is saved or marked.
export async function testClient(job: Job | undefined, id: unknown, secret: unknown): Promise<string> {
  const clientId = text(id);
  if (!clientId) throw new Error("클라이언트 ID를 입력하세요.");
  checkClientId(clientId);
  const saved = job?.drive;
  if (saved?.clientId && saved.clientId !== clientId) throw new Error("저장된 것과 다른 ID입니다. 저장하고 구글 연결을 한 뒤 테스트하세요.");
  const clientSecret = text(secret) || saved?.clientSecret;
  if (!clientSecret) throw new Error("클라이언트 보안 비밀을 입력하세요.");
  if (!saved?.refreshToken || connection(saved) !== "ok") throw new Error(NOT_CONNECTED);
  await askTokens({ ...saved, clientId, clientSecret }, { grant_type: "refresh_token", refresh_token: saved.refreshToken }).catch((e) => {
    throw e instanceof Refused && e.code === "invalid_grant" ? new Error("구글 연결이 끊겼습니다. 구글 연결을 다시 누르세요.") : e;
  });
  return "정상입니다. 구글이 ID와 보안 비밀을 받아들였습니다.";
}

// The folders at the top of the drive and those shared with it, to choose from in the settings. The newest first.
export async function driveFolders(job: Job | undefined): Promise<{ value: string; text: string }[]> {
  if (!job?.drive || connection(job.drive) !== "ok") throw new Error("구글 연결을 한 뒤 고를 수 있습니다.");
  const token = await accessToken(job);
  const ask = async (where: string) => {
    const r = await reach(`https://www.googleapis.com/drive/v3/files?${new URLSearchParams({ q: `mimeType='application/vnd.google-apps.folder' and trashed=false and ${where}`, fields: "files(id,name)", orderBy: "modifiedTime desc", pageSize: "100", supportsAllDrives: "true", includeItemsFromAllDrives: "true" })}`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`구글 드라이브를 열 수 없습니다. (${r.status})`);
    return ((await r.json()) as { files: { id: string; name: string }[] }).files;
  };
  const found = [...(await ask("'root' in parents")), ...(await ask("sharedWithMe=true"))];
  if (!found.length) throw new Error("구글 드라이브에 폴더가 없습니다. 먼저 만드세요.");
  return found.map(({ id, name }) => ({ value: `https://drive.google.com/drive/folders/${id}`, text: name }));
}

// Only reads about the folder; nothing is made in the drive.
export async function testDriveFolder(job: Job | undefined, value: unknown): Promise<string> {
  const address = text(value);
  if (!address) throw new Error("저장 폴더 주소를 입력하세요.");
  const id = driveFolderId(address);
  if (!job?.drive || connection(job.drive) !== "ok") throw new Error(NOT_CONNECTED);
  const token = await accessToken(job);
  const r = await reach(`https://www.googleapis.com/drive/v3/files/${id}?supportsAllDrives=true&fields=name,mimeType,trashed,capabilities/canAddChildren`, { headers: { authorization: `Bearer ${token}` } });
  if (r.status === 404) throw new Error("폴더를 찾을 수 없습니다. 주소와 연결한 구글 계정을 확인하세요.");
  if (!r.ok) throw new Error(`구글 드라이브를 열 수 없습니다. (${r.status})`);
  const found = (await r.json()) as { name: string; mimeType: string; trashed?: boolean; capabilities?: { canAddChildren?: boolean } };
  if (found.mimeType !== "application/vnd.google-apps.folder") throw new Error("폴더가 아닙니다.");
  if (found.trashed) throw new Error("휴지통에 있는 폴더입니다.");
  if (!found.capabilities?.canAddChildren) throw new Error("이 폴더에 저장할 권한이 없습니다.");
  return `정상입니다. "${found.name}" 폴더에 저장할 수 있습니다.`;
}
