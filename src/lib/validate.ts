import { MARK, noChain } from "./chain";
import { PRE } from "./pre";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { HIGHEST, limitsNow, type Limits, LOWEST, MOST, START } from "./limits";
import { asJob, freeSub, inside, key, titled, within } from "./depot-place";
import { crossing, storeFault } from "./store-fault";
import { cloudAt, drivesOf, FIRST_PLACE, OWN, folderFor, folderIn, type Place, placesOf } from "./places";
import { asksUser, EXTRAS, fromDisk, isBuilder, type Held, HELD, isHeld, viaOf } from "./held";
import { exe, fold, windows } from "./platform";
import { lockNo } from "./lock-rule";
import { CLOUDS, FIRST, needsTemp, onlyFiles, signsIn } from "./steps";
import { drillHome } from "./drill";
import { dockerDrill, type DrillWay, inDocker } from "./drill-kinds";
import { tempHome } from "./store";
import { notTop } from "./top";
import type { Depot, Drive, In, Job, JobInput, JobType, Lock, S3, Store } from "./types";

// 은 or 는, 을 or 를: goes by whether the last letter ends in a consonant.
function after(word: string, closed: string, open: string) {
  const last = word.charCodeAt(word.length - 1) - 0xac00;
  return `${word}${last >= 0 && last < 11172 && last % 28 ? closed : open}`;
}

const TYPES: JobType[] = ["folder", "perforce", "svn", "gitea", "forgejo", "gitlab", ...(Object.keys(HELD) as Held[])];
export const isRemote = (type: JobType) => type === "forgejo" || type === "gitlab";
const SOURCE: Partial<Record<JobType, string>> = { folder: "원본 폴더", perforce: "데이터 폴더", svn: "저장소 폴더", gitea: "Gitea 폴더", sqlite: "SQLite 파일 또는 폴더", jenkins: "젠킨스 홈 폴더", teamcity: "팀시티 데이터 폴더" };
// The first is the one used when nothing was chosen.
const METHODS: Partial<Record<JobType, NonNullable<JobInput["method"]>[]>> = { folder: ["copy", "sync", "zip"], perforce: ["checkpoint", "copy", "sync", "zip"], svn: ["dump", "hotcopy", "sync"], gitea: ["dump", "copy", "sync", "zip"] };
const PROGRAM = { perforce: exe("p4d"), svn: exe("svnadmin") } as const;

export function folder(value: unknown, label: string): string {
  const text = typeof value === "string" ? value.trim().replace(/^"|"$/g, "") : "";
  if (!text) throw new Error(`${label} 입력 필요`);
  if (!windows) {
    const p = path.posix.normalize(text);
    if (!p.startsWith("/") || /[\0-\x1f]/.test(p)) throw new Error(`${after(label, "은", "는")} /폴더/이름 형식의 전체 경로여야 함`);
    return p === "/" ? p : p.replace(/\/+$/, "");
  }
  const p = path.win32.normalize(text);
  if (!/^([a-z]:\\|\\\\[^\\?.][^\\]*\\[^\\]+)/i.test(p) || /[<>"|?*\0]/.test(p)) {
    throw new Error(`${after(label, "은", "는")} D:\\폴더 또는 \\\\PC이름\\폴더 형식의 전체 경로여야 함`);
  }
  return /^[a-z]:\\$/i.test(p) ? p : p.replace(/\\+$/, "");
}

function whole(value: unknown, label: string, max: number, min = 1): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").trim() || NaN);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${after(label, "은", "는")} ${min}~${max} 사이의 숫자여야 함`);
  return n;
}

export function parseLimits(b: Record<string, unknown>): Limits {
  const now = limitsNow(), of = (id: keyof Limits, name: string) => (b[id] === undefined ? now[id] : whole(b[id], name, HIGHEST[id], LOWEST[id]));
  return { keep: of("keep", "백업 파일 최대 보관 개수"), skip: of("skip", "제외할 폴더 개수"), places: of("places", "저장 위치 개수"), hours: of("hours", "백업 최대 시간"), again: of("again", "재시도 횟수") };
}

export const text = (value: unknown) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");

// A backup can be saved half filled in: an empty field is noted. A wrong value is refused, or with `loose` noted too and kept as it was typed.
// Either way the backup cannot run until it is put right.
class Gaps {
  found = false;
  wrong: string[] = [];
  constructor(private loose = false) {}
  fill<T, E>(value: unknown, empty: E, check: () => T): T | E {
    if (!text(value)) this.found = true;
    else return this.ask(check, (typeof empty === "string" ? text(value) : empty) as E);
    return empty;
  }
  // What the check says, or `typed` when it finds something wrong.
  ask<T, E>(check: () => T, typed: E): T | E {
    try {
      return check();
    } catch (e) {
      if (!this.loose) throw e;
      this.found = true;
      this.wrong.push((e as Error).message);
      return typed;
    }
  }
  bad(message: string) {
    this.ask(() => { throw new Error(message); }, undefined);
  }
}

const CLIENT_ID = /^[\w-]+\.apps\.googleusercontent\.com$/;

export function checkClientId(clientId: string) {
  if (!CLIENT_ID.test(clientId)) throw new Error("클라이언트 ID는 .apps.googleusercontent.com 으로 끝나는 값");
}

// The id in the address of a Drive folder.
export function driveFolderId(address: string): string {
  const id = folderIn(address);
  if (!id) throw new Error("구글 드라이브 저장 URL은 폴더를 열었을 때 나오는 주소");
  return id;
}

export function checkHealthUrl(url: string) {
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) throw new Error("상태 확인 주소는 http:// 또는 https:// 로 시작하는 주소");
}

export function checkAddress(address: string) {
  if (!/^[a-z0-9][\w.:-]*$/i.test(address)) throw new Error("서버 주소가 올바르지 않음. 예: 서버이름:1666");
}

function driveFields(b: Record<string, unknown>, gaps: Gaps, others: Job[], old: Drive | undefined, files: boolean): Drive {
  const clientId = text(b.clientId);
  if (!clientId) gaps.found = true;
  else gaps.ask(() => checkClientId(clientId), undefined);
  // Left empty: keep the saved one, but only for the same client, or when no client was saved yet.
  // Another backup with the same client can lend its secret and its connection: they need not be got again for each.
  const lender = clientId ? drivesOf(others).filter((d) => d.clientId === clientId && d.clientSecret).sort((a, c) => Number(!!c.refreshToken && !c.expired) - Number(!!a.refreshToken && !a.expired))[0] : undefined;
  const typed = text(b.clientSecret), odd = typed.length > 200 || /\s/.test(typed);
  if (odd) gaps.bad("클라이언트 보안 비밀이 올바르지 않음. 비밀 값만 입력 가능");
  const clientSecret = (!odd && typed) || (old && (!old.clientId || old.clientId === clientId) ? old.clientSecret : "") || lender?.clientSecret || "";
  if (!clientSecret) gaps.found = true;
  // The connection stays as long as the client stays.
  const same = old?.clientId === clientId && old.refreshToken;
  const from = same ? old : lender?.clientSecret === clientSecret ? lender : undefined;
  const kept = { clientId, clientSecret, ...(from?.refreshToken && { refreshToken: from.refreshToken, scope: from.scope, expired: from.expired, ...(from.joined && { joined: from.joined }), ...(from.ends && { ends: from.ends }) }) };
  const folder = text(b.driveFolder);
  if (!folder) gaps.found = true;
  else gaps.ask(() => driveFolderId(folder), undefined);
  return { ...kept, folder, ...splitField(b, files, gaps), ...(files && { files }) };
}

// Whether one file goes up in parts, and how big those are.
function splitField(b: Record<string, unknown>, files: boolean, gaps: Gaps) {
  const split = !files && b.upload === "split";
  const splitGb = split && text(b.splitGb) ? gaps.ask(() => whole(b.splitGb, "압축 파일 하나당 최대 용량", MOST.splitGb), undefined) : undefined;
  if (split && !splitGb) gaps.found = true;
  return { split, splitGb };
}

// How the place where a bucket is has to be written. Azure has none.
const REGION: Partial<Record<S3["kind"], [good: RegExp, example: string]>> = {
  aws: [/^[a-z]{2}(-[a-z]+)+-\d$/, "ap-northeast-2"],
  naver: [/^(kr|us|sg|jp|de)-standard$/, "kr-standard"],
  b2: [/^[a-z]{2}(-[a-z]+)+-\d{3}$/, "us-west-004"],
  wasabi: [/^[a-z]{2}(-[a-z]+)+-\d$/, "ap-northeast-1"],
};

// The bucket and the keys. Left empty, the secret key stays the saved one, or comes from another backup with the same access key.
export function bucketFields(b: Record<string, unknown>, others: Job[] = [], old?: S3, gaps = new Gaps()): S3 {
  const kind = b.storage as S3["kind"];
  const signs = signsIn({ kind });
  const region = text(b.s3Region);
  if (kind === "r2") {
    if (!region) gaps.found = true;
    else if (!/^[0-9a-f]{32}(\.[a-z]+)?$/.test(region)) gaps.bad("계정 ID는 숫자와 영어로 된 32글자");
  } else if (kind !== "azure" && !signs) {
    const [good, example] = REGION[kind]!;
    if (!region) gaps.found = true;
    else if (!good.test(region)) gaps.bad(`리전이 올바르지 않음. 예: ${example}`);
  }
  const bucket = signs ? "" : text(b.s3Bucket);
  if (signs) { /* the whole place is one */ }
  else if (!bucket) gaps.found = true;
  else if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) gaps.bad(`${kind === "azure" ? "컨테이너" : "버킷"} 이름은 영어 소문자, 숫자, 점, 빼기표로 3~63자`);
  const prefix = text(b.s3Prefix).replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  if (prefix.length > 200 || /[\x00-\x1f]/.test(prefix) || (prefix && prefix.split("/").some((part) => !part || /^\.+$/.test(part)))) gaps.bad("안에 만들 폴더가 올바르지 않음");
  const accessKey = text(b.s3AccessKey);
  if (!accessKey) gaps.found = true;
  else if (kind === "onedrive" ? !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(accessKey) : kind === "dropbox" && !/^[a-z0-9]{10,30}$/.test(accessKey)) gaps.bad(kind === "onedrive" ? "앱 ID가 올바르지 않음. 예: 12345678-90ab-cdef-1234-567890abcdef" : "앱 키가 올바르지 않음");
  else if (signs) { /* it is right */ }
  else if (!(kind === "azure" ? /^[a-z0-9]{3,24}$/ : /^[\w-]{8,128}$/).test(accessKey)) gaps.bad(kind === "azure" ? "저장소 계정 이름은 영어 소문자와 숫자로 3~24자" : "액세스 키가 올바르지 않음");
  const same = [old, ...drivesOf(others).map((d) => d.s3)].find((o) => o?.kind === kind && o.accessKey === accessKey && o.secretKey);
  // Without a connection it is still a finished one: that is made after saving, as for Google.
  if (signs) return { kind, region: "", bucket, prefix, accessKey, secretKey: same?.secretKey, ...(same?.expired && { expired: true }) };
  const typed = text(b.s3SecretKey), odd = typed.length > 200 || /\s/.test(typed);
  if (odd) gaps.bad("비밀 키가 올바르지 않음");
  const secretKey = (!odd && typed) || same?.secretKey || "";
  if (!secretKey) gaps.found = true;
  return { kind, region: kind === "azure" ? "" : region, bucket, prefix, accessKey, secretKey };
}

export function checkPrefix(prefix: string, others: Job[]) {
  if (prefix.length > 60 || /[\\/:*?"<>|\x00-\x1f]/.test(prefix)) throw new Error("백업 파일 이름은 60자까지. \\ / : * ? \" < > | 사용 불가");
  for (const mark of [MARK, PRE]) if (prefix.endsWith(mark)) throw new Error(`백업 파일 이름 끝에 "${mark}" 사용 불가`);
  // A Gitea backup saved before there was a prefix uses "gitea"; one that was only added has none yet.
  const same = others.find((o) => (o.prefix ?? (o.type !== "gitea" || o.configFile === undefined ? "" : "gitea")).normalize("NFC").toLowerCase() === prefix.normalize("NFC").toLowerCase());
  if (same) throw new Error(`"${same.name || FIRST[same.type]}" 백업이 이미 쓰는 파일 이름: "${prefix}"`);
}

// Only what is made before it goes to its place needs somewhere to be made.
function tempField(b: Record<string, unknown>, sources: string[], dests: string[], gaps: Gaps) {
  const wanted = text(b.tempDir) || tempHome;
  const tempDir = gaps.fill(wanted, "", () => folder(wanted, "중간 저장 폴더"));
  if (tempDir && [...sources, ...dests].filter(Boolean).some((p) => key(tempDir).startsWith(key(p)) || key(p).startsWith(key(tempDir)))) {
    gaps.bad("중간 저장 폴더와 원본 폴더, 저장할 위치는 서로 안에 들어 있을 수 없음");
  }
  return { tempDir };
}

// "D:\\repos", one on each line. Gitea can keep its repositories or its database outside of its folder.
function alsoField(b: Record<string, unknown>, source: string, dests: string[], gaps: Gaps) {
  const also = [...new Map(text(b.also).split("\n").map((s) => s.trim()).filter(Boolean).map((one) => gaps.ask(() => folder(one, "추가할 폴더"), one)).map((one) => [key(one), one])).values()];
  const clash = (a: string, others: string[]) => others.some((o) => o && (key(a).startsWith(key(o)) || key(o).startsWith(key(a))));
  for (const [i, one] of also.entries()) {
    if (clash(one, [source])) gaps.bad(`추가할 폴더가 Gitea 폴더와 겹침: ${one}`);
    else if (clash(one, also.filter((_, n) => n !== i))) gaps.bad(`추가할 폴더끼리 겹침: ${one}`);
    if (clash(one, dests)) gaps.bad(`추가할 폴더와 저장할 위치가 겹침: ${one}`);
  }
  return also.length ? { also } : {};
}

// The restore drill. Not sent: it stays as it is.
function drillField(b: Record<string, unknown>, sources: string[], dests: string[], old: Job | undefined, gaps: Gaps): Partial<JobInput> {
  if (b.drill === undefined) return old?.drill ? { drill: old.drill } : {};
  if (b.drill !== "yes") return {};
  const wanted = (b.drillDir === undefined ? old?.drill?.dir ?? old?.drillDir : text(b.drillDir)) || drillHome;
  const dir = gaps.ask(() => folder(wanted, "테스트 폴더"), wanted);
  if ([...sources, ...dests].filter(Boolean).some((p) => key(dir).startsWith(key(p)) || key(p).startsWith(key(dir)))) gaps.bad("테스트 폴더와 원본 폴더, 저장할 위치는 서로 안에 들어 있을 수 없음");
  const previous = old?.drill;
  const skip = b.drillSkipTested;
  if (skip !== undefined && skip !== "yes" && skip !== "no" && typeof skip !== "boolean") throw new Error("잘못된 설정");
  const skipTested = skip === undefined ? previous?.skipTested !== false : skip === true || skip === "yes";
  if (b.drillRepeat !== undefined || b.drillTime !== undefined || b.drillWeekdays !== undefined) {
    const time = text(b.drillTime);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("테스트 시작 시각이 올바르지 않음");
    if (b.drillRepeat !== "days" && b.drillRepeat !== "weekdays") throw new Error("복원 테스트 주기 필요");
    let weekdays: number[] | undefined;
    if (b.drillRepeat === "weekdays") {
      if (!Array.isArray(b.drillWeekdays) || !b.drillWeekdays.length || b.drillWeekdays.some((d) => !/^[0-6]$/.test(text(d)))) throw new Error("요일 필요");
      weekdays = [...new Set(b.drillWeekdays.map(Number))].sort();
    }
    const days = weekdays ? previous?.days || START.drillDays : whole(text(b.drillDays), "복원 테스트 주기", MOST.drillDays);
    const same = previous?.time === time && previous.days === days && String(previous.weekdays) === String(weekdays);
    const from = (same && previous?.from) || new Date().toISOString();
    return { drill: { days, dir, time, weekdays, from, skipTested } };
  }
  // An older client editing another setting cannot erase the clock or weekdays.
  if (previous?.time) return { drill: { ...previous, dir, skipTested } };
  const days = whole(text(b.drillDays ?? START.drillDays), "복원 테스트 주기", MOST.drillDays);
  return { drill: { days, dir, skipTested, time: START.drillTime, from: new Date().toISOString() } };
}

// How it is tried out, also while it is not done by itself: one by hand begins with this. Not sent: it stays as it is.
export function wayField(b: Record<string, unknown>, of: Pick<Job, "type" | "method">, old?: Job): Partial<JobInput> {
  if (!dockerDrill(of)) return {};
  if (b.drillHow === undefined) return old?.drillWay ? { drillWay: old.drillWay } : {};
  const { keep = old?.drillWay?.keep, folder = old?.drillWay?.folder, ...way } = wayOf(b.drillHow, b.drillPc, b.drillKeep, undefined, b.drillFolder); // an older page says nothing of them
  return way.how === "docker" || keep ? { drillWay: { ...way, ...(keep && { keep }), ...(folder && way.how === "docker" && inDocker(of.type) && { folder }) } } : {};
}
export function wayOf(how: unknown, pc: unknown, keep?: unknown, on?: unknown, folder?: unknown): DrillWay {
  const at = text(pc);
  if ((how !== "docker" && how !== "unzip") || (at && !/^[\w-]{1,64}$/.test(at))) throw new Error("잘못된 설정");
  for (const one of [keep, folder]) if (one !== undefined && typeof one !== "boolean" && one !== "yes" && one !== "no") throw new Error("잘못된 설정");
  return { how, ...(how === "docker" && at && { pc: at }), ...(keep !== undefined && { keep: keep === true || keep === "yes" }), ...(how === "docker" && folder !== undefined && { folder: folder === true || folder === "yes" }), ...(how === "docker" && on === true && (keep === true || keep === "yes") && { on: true }) };
}

// Switched on by itself, without the rest of the settings, which can still have blanks.
export function drillOf(b: Record<string, unknown>, job: Job) {
  if (job.method === "sync") throw new Error("동기화 백업에는 복원 테스트 없음");
  const { drill } = drillField({ ...b, drill: "yes", drillDays: b.drillDays ?? START.drillDays }, [job.source, ...(job.also ?? [])], placesOf(job).map((p) => p.dest), job, new Gaps());
  return drill!;
}

function giteaFields(b: Record<string, unknown>, source: string, dests: string[], gaps: Gaps) {
  const configFile = gaps.fill(b.configFile, "", () => folder(b.configFile, "설정 파일 위치"));
  const healthUrl = text(b.healthUrl);
  if (!healthUrl) gaps.found = true;
  else gaps.ask(() => checkHealthUrl(healthUrl), undefined);
  return { configFile, healthUrl, ...alsoField(b, source, dests, gaps) };
}

// Not sent: it stays as it is.
function prefixField(b: Record<string, unknown>, others: Job[], old: Job | undefined, gaps: Gaps) {
  if (b.prefix === undefined) return old?.prefix === undefined ? {} : { prefix: old.prefix };
  const prefix = text(b.prefix);
  if (!prefix) gaps.found = true;
  // One that another backup has is not kept: that one would be in the way of the other.
  else return { prefix: gaps.ask(() => { checkPrefix(prefix, others); return prefix; }, old?.prefix ?? "") };
  return { prefix };
}

function serviceField(b: Record<string, unknown>, gaps: Gaps) {
  const service = text(b.service);
  if (!service) gaps.found = true;
  if (service.length > 256 || /[\\/"\0]|^-/.test(service)) gaps.bad("서비스 이름이 올바르지 않음");
  return { service };
}

function svnService(b: Record<string, unknown>, gaps: Gaps) {
  return text(b.service) ? serviceField(b, gaps) : { service: "" };
}

// A whole path on another computer.
const WHOLE = "서버 안의 위치는 전체 경로. 예: /var/lib/jenkins, C:\\Jenkins";
const whole_ = (at: string, windows: boolean) => (windows ? /^(\/|[a-z]:[\\/])[^\0-\x1f]*$/i : /^\/[^\0-\x1f]*$/).test(at) && !at.split(/[\\/]/).includes("..");

// Where Forgejo or GitLab runs. What does not belong to the chosen way is left out.
export function remoteFields(b: Record<string, unknown>, gaps = new Gaps(), needsPath = true, windows = false) {
  const via = b.via === "ssh" ? "ssh" as const : "docker" as const;
  const container = text(b.container);
  if (!container && via === "docker") gaps.found = true;
  if (container && !/^[a-z0-9][\w.-]*$/i.test(container)) gaps.bad("컨테이너 이름이 올바르지 않음");
  const remotePath = text(b.remotePath);
  if (!remotePath) gaps.found ||= needsPath;
  else if (!whole_(remotePath, windows && via === "ssh" && !container)) gaps.bad(WHOLE);
  if (via === "docker") return { via, container, remotePath };
  const host = text(b.host);
  if (!host) gaps.found = true;
  else if (!/^[\p{L}_][\p{L}\w.\\ -]*@[a-z0-9][\w.:-]*$/iu.test(host)) gaps.bad("SSH 주소는 계정@서버 형식. 예: root@192.168.0.10");
  return { via, container, ...(!container && text(b.service) && serviceField(b, gaps)), remotePath, host, port: text(b.port) ? gaps.ask(() => whole(b.port, "SSH 포트", MOST.port), undefined) : undefined, keyFile: gaps.ask(() => (text(b.keyFile) ? folder(b.keyFile, "SSH 키 파일 위치") : undefined), text(b.keyFile)) };
}

const there_ = (at: string) => { if (!whole_(at, true)) throw new Error(WHOLE); return at.replace(/[\\/]+$/, ""); };
// Databases, containers and Jenkins. The password stays the saved one when it is left empty, as long as it is for the same place and account.
export function heldFields(type: Held, b: Record<string, unknown>, gaps = new Gaps(), old?: Job): Partial<JobInput> {
  const via = viaOf({ type, via: b.via as JobInput["via"] });
  const away = via !== "local" && type !== "sqlite";
  const there = away ? remoteFields({ ...b, via, ...(!isBuilder(type) && type !== "cassandra" && { remotePath: "" }), ...(!isBuilder(type) && { service: "" }) }, gaps, isBuilder(type), isBuilder(type)) : { ...(type !== "sqlite" && { via }) };
  if (type === "docker" && away && !text(b.container)) gaps.found = true;
  const extras = EXTRAS[type]?.map(({ id }) => id).filter((id) => (Array.isArray(b.extras) ? b.extras : [b.extras]).includes(id));
  const user = text(b.user), typed = typeof b.password === "string" ? b.password : "";
  if (user.length > 128 || /[\0-\x1f]|^-/.test(user)) gaps.bad("계정 이름이 올바르지 않음");
  if (typed.length > 500 || /[\0-\x1f]/.test(typed)) gaps.bad("비밀번호에 쓸 수 없는 글자가 있음");
  const same = old && (old.user ?? "") === user && viaOf(old) === via && (old.host ?? "") === (away && via === "ssh" ? text(b.host) : "") && (old.container ?? "") === (away ? text(b.container) : "");
  const password = typed || (same ? old.password : "");
  const instance = text(b.instance);
  if (instance && !/^[\w$#-]{1,16}$/.test(instance)) gaps.bad("인스턴스 이름이 올바르지 않음");
  return {
    ...there,
    ...(type === "cassandra" && !away && text(b.remotePath) && { remotePath: gaps.ask(() => folder(b.remotePath, "데이터 폴더"), text(b.remotePath)) }),
    ...(asksUser(type) && { ...(user && { user }), ...(password && { password }) }),
    ...((asksUser(type)) && text(b.dbPort) && { dbPort: gaps.ask(() => whole(b.dbPort, "데이터베이스 포트", MOST.port), undefined) }),
    ...(type === "mssql" && via !== "docker" && !text(b.container) && instance && { instance }),
    ...(isHeld(type) && type !== "sqlite" && type !== "jenkins" && type !== "docker" && (!away || (type === "teamcity" && !text(b.container))) && text(b.tools) && { tools: gaps.ask(() => (away ? there_(text(b.tools)) : folder(b.tools, "도구 폴더")), text(b.tools)) }),
    ...(extras && { extras }),
    ...(isBuilder(type) && !away && serviceField(b, gaps)),
  };
}

// "Saved, Content\\Dev": a name leaves out every folder called that, a path only that one.
function skipField(value: unknown, gaps: Gaps) {
  const skip = [...new Set(text(value).split(/[,\n]/).map((s) => s.trim().replaceAll("/", "\\").replace(/^\\+|\\+$/g, "")).filter(Boolean))];
  if (skip.length > MOST.skip) gaps.bad(`제외할 폴더는 ${MOST.skip}개까지`);
  const bad = skip.find((s) => /[<>:"|?*\x00-\x1f]/.test(s) || s.split("\\").some((part) => !part || /^\.+$/.test(part)));
  if (bad) gaps.bad(`제외할 폴더가 올바르지 않음: ${bad}`);
  return { skip };
}

// What is left over of a server can harm it when it is restored: a file of a database that no longer belongs to it.
function goneFields(b: Record<string, unknown>, gaps: Gaps, server: boolean, drive: boolean): Partial<JobInput> {
  const gone = b.gone === "delete" ? "delete" : b.gone === "keep" && !server ? "keep" : "trash";
  return { gone, ...(gone === "trash" && !drive && { goneDays: gaps.fill(b.goneDays, 0, () => whole(b.goneDays, "보관할 날수", MOST.goneDays)) }) };
}

function scheduleFields(b: Record<string, unknown>, gaps: Gaps) {
  const time = text(b.time);
  if (!time) gaps.found = true;
  else if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) gaps.bad("백업 시작 시각이 올바르지 않음");
  if (b.repeat !== "days" && b.repeat !== "weekdays") gaps.bad("백업 주기 필요");
  const weekdays = b.repeat === "weekdays" ? [...new Set(Array.isArray(b.weekdays) ? b.weekdays.map(Number) : [])].sort() : undefined;
  if (weekdays && !weekdays.length) gaps.found = true;
  const days = weekdays?.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (days?.length !== weekdays?.length) gaps.bad("요일 필요");
  return { time, weekdays: days, ...(b.miss === "wait" && { wait: true as const }), retryMinutes: gaps.fill(b.retryMinutes, 0, () => whole(b.retryMinutes, "다시 할 간격", MOST.retryMinutes)) };
}

// Only when it runs, for the phone: with the same checks, and nothing can stay empty.
export function planFields(b: Record<string, unknown>): Pick<Job, "time" | "weekdays" | "wait" | "retryMinutes" | "days"> {
  const gaps = new Gaps(), its = scheduleFields(b, gaps), days = its.weekdays ? 0 : gaps.fill(b.days, 0, () => whole(b.days, "백업 주기", MOST.days));
  if (gaps.found) throw new Error(!its.time ? "백업 시작 시각 필요" : its.weekdays && !its.weekdays.length ? "요일 필요" : "설정 필요");
  return { ...its, days };
}

// The password for what goes to a cloud. Not sent: it stays as it is. Those before are kept, for what was made with them.
// It is never saved halfway: a backup that should have one must not go up without.
function lockField(b: Record<string, unknown>, was?: Lock): { lock?: Lock } {
  if (b.lock === undefined) return was ? { lock: was } : {};
  if (b.lock !== "yes") return was ? { lock: { ...was, on: false } } : {};
  const pass = typeof b.lockPass === "string" ? b.lockPass : "", again = typeof b.lockAgain === "string" ? b.lockAgain : "", passes = was?.passes ?? [];
  if (!pass && !again) {
    if (!passes.length) throw new Error("클라우드 백업 암호 입력 필요");
    return { lock: { ...was, on: true } };
  }
  const why = lockNo(pass, again);
  if (why) throw new Error(why);
  return { lock: pass === passes[0] ? { ...was, on: true } : { on: true, id: randomUUID().slice(0, 8), passes: [pass, ...passes.filter((one) => one !== pass)] } };
}

// Another backup that already keeps its files in the same place. One that cannot run yet is asked itself when it is saved.
export const clash = (job: Pick<Job, "dest" | "drive" | "more">, others: Job[]) => {
  const mine = placesOf(job).flatMap(({ dest }) => (dest ? [key(dest)] : []));
  return others.find((o) => !o.draft && placesOf(o).some(({ dest }) => dest && mine.includes(key(dest))));
};

// The fields of one place as the page sends them. Secrets stay out: the saved ones are kept.
export function placeForm({ dest, drive, depot }: Pick<Place, "dest" | "drive" | "depot">) {
  const s3 = drive?.s3;
  return {
    share: depot ? "yes" : "no", depot: depot?.id,
    storage: s3?.kind ?? (drive ? "drive" : "folder"), dest, upload: drive?.files ? "files" : drive?.split ? "split" : "whole", splitGb: drive?.splitGb,
    clientId: drive?.clientId, driveFolder: s3 ? undefined : drive?.folder,
    s3Region: s3?.region, s3Bucket: s3?.bucket, s3Prefix: s3?.prefix, s3AccessKey: s3?.accessKey,
  };
}

// What a place can be taken from. addresses: the folders that were made for this backup in Google Drive, by the ids of the stores; gone: backups in the trash, which want their folders back; tails: the folders of this backup in clouds for copies that its card is linked to now.
export type Shared = { tails?: Map<string, In & { address?: string }>; folders?: Map<string, In>; depots: Depot[]; addresses?: Map<string, string>; gone?: Job[] };
type Choice = Shared & { job: Pick<Job, "id" | "name">; paths: string[]; jobs: Job[] };

// A place in a store that all backups can use. One that was there before stays as it is.
function sharedPlace(id: unknown, gaps: Gaps, old: Omit<Place, "id"> | undefined, files: boolean, { folders, depots, addresses, gone = [], job, paths, jobs }: Choice): Omit<Place, "id"> {
  const depot = depots.find((one) => one.id === text(id) && !one.copy);
  const none = { dest: "", depot: { id: "", sub: "" } }; // none is chosen yet
  if (!depot) { gaps.found = true; if (text(id)) gaps.bad("없는 공용 저장소"); return none; }
  const same = old?.depot?.id === depot.id, lack = same ? "" : lacking(depot); // one that is used already stays, also while its connection is lost
  if (same && depot.pending) {
    gaps.found = true;
    return { ...inside(depot, old.depot!.sub, files), depot: old.depot };
  }
  if (lack) { gaps.bad(`공용 백업 저장소 "${titled(depots, depot)}" 사용 불가. ${lack}`); return none; }
  const link = folders?.get(depot.id) ?? (same ? old.depot! : { id: depot.id, sub: freeSub(depot, job, [...jobs, ...gone], paths) });
  const sub = link.sub;
  const address = addresses?.get(depot.id) ?? (same ? old.drive?.folder : undefined);
  if (depot.drive && !depot.drive.s3 && !address) { gaps.bad("공용 저장소에 이 백업의 폴더를 만들지 못함"); return none; }
  return { ...inside(depot, sub, files, address), depot: link };
}

// One place where the backup goes. `files`: what is saved is a folder by nature.
// was: the folder it has now.
function placeFields(b: Record<string, unknown>, gaps: Gaps, others: Job[], old: Drive | undefined, files: boolean, was?: string): Omit<Place, "id"> {
  if (Object.hasOwn(CLOUDS, String(b.storage))) {
    const s3 = bucketFields(b, others, old?.s3, gaps);
    return { dest: "", drive: { s3, clientId: "", folder: signsIn(s3) ? s3.prefix || "/" : s3.bucket && [s3.bucket, s3.prefix].filter(Boolean).join("/"), ...splitField(b, files, gaps), ...(files && { files }) } };
  }
  if (b.storage === "drive") return { dest: "", drive: driveFields(b, gaps, others, old, files) };
  notTop(b.dest, was, "백업 파일 폴더"); // always refused: kept as it was typed it would stop a backup that runs
  return { dest: gaps.fill(b.dest, "", () => folder(b.dest, "백업 파일 폴더")) };
}

// The same, with nothing left blank.
export function filledPlace(b: Record<string, unknown>, others: Job[], old: Drive | undefined, files: boolean) {
  const gaps = new Gaps(), place = placeFields(b, gaps, others, old, files);
  if (gaps.found) throw new Error("저장할 곳과 키 모두 필요");
  return place;
}

function offField(b: Record<string, unknown>, old?: Place): Pick<Place, "placeOff" | "aside"> {
  if (b?.placeOff !== undefined && b.placeOff !== "yes" && b.placeOff !== "no") throw new Error("저장 위치 변경됨");
  return (b?.placeOff === undefined ? old?.placeOff : b.placeOff === "yes") ? { placeOff: true as const, ...(old?.aside && { aside: true as const }) } : {};
}

// The places after the first. Not sent: they stay as they are.
function moreFields(b: Record<string, unknown>, gaps: Gaps, others: Job[], old: Job | undefined, files: boolean, choice: Choice): Place[] {
  const sent = b.more === undefined ? (old?.more ?? []).map((p) => ({ id: p.id, ...placeForm(p) })) : Array.isArray(b.more) ? b.more as Record<string, unknown>[] : [];
  if (sent.filter((one) => !old?.more?.some((p) => p.aside && p.id === one?.id)).length >= MOST.places) throw new Error(`저장 위치는 ${MOST.places}곳까지`);
  const taken = new Set([FIRST_PLACE, String(b.placeId ?? old?.placeId ?? FIRST_PLACE)]);
  return sent.map((one) => {
    const known = old?.more?.find((p) => p.id === one?.id && !taken.has(p.id));
    const wished = String(one?.id); // of a new one: the page goes on with it
    const id = known?.id ?? (/^[a-z0-9]{8}$/.test(wished) && !taken.has(wished) ? wished : randomUUID().slice(0, 8));
    taken.add(id);
    // What another place of the same backup is connected with does for this one too.
    const placeOff = offField(one, known);
    const fields = placeOff.placeOff ? new Gaps() : gaps;
    if (one?.share === "yes") return { id, ...placeOff, ...sharedPlace(one.depot, fields, known, files, choice) };
    return { id, ...placeOff, ...placeFields(one ?? {}, fields, old ? [...others, old] : others, known?.drive, files, known?.depot ? undefined : known?.dest) };
  });
}

// One more place for a backup, with nothing left blank. others: the cards and stores that lend it their keys.
export function extraPlace(b: Record<string, unknown>, job: Job, others: Job[], shared: Shared, files: boolean, old?: Place): Omit<Place, "id"> {
  const gaps = new Gaps(), paths = [job.source, ...job.also ?? []].filter(Boolean);
  const place = b.share === "yes" ? sharedPlace(b.depot, gaps, old, files, { ...shared, job, paths, jobs: others }) : placeFields(b, gaps, others, old?.drive, files);
  if (gaps.found) throw new Error("저장할 곳과 키 모두 필요");
  apart([...placesOf(job).filter((p) => p.id !== old?.id), place], gaps);
  return place;
}

// Another folder for one place of a backup.
export function checkPlace(job: Job, id: string, wanted: unknown, others: Job[]): string {
  notTop(wanted);
  const dest = folder(wanted, "새 저장 위치"), places = placesOf(job);
  const before = places.find((p) => p.id === id)!.dest;
  if (before && within(dest, before)) throw new Error("새 저장 위치가 지금 위치와 같거나 겹침");
  if ([job.source, ...(job.also ?? [])].some((at) => at && within(dest, at))) throw new Error("원본 폴더와 저장할 위치는 서로 안에 들어 있을 수 없음");
  if ([job.tempDir, job.preTemp].some((at) => at && within(dest, at))) throw new Error("중간 저장 폴더와 원본 폴더, 저장할 위치는 서로 안에 들어 있을 수 없음");
  if (places.some((p) => p.id !== id && p.dest && within(dest, p.dest))) throw new Error("저장 위치끼리 서로 같거나 안에 들어 있을 수 없음");
  const taken = clash({ dest }, others);
  if (taken) throw new Error(`"${taken.name}" 백업이 이미 쓰는 저장 위치`);
  return dest;
}

// The copy stores of a backup, as they are entered. One without a folder is left out, and one in the folders of the backup itself is always refused.
// `lost`: everything else is kept as it is, and what cannot be kept at all is told there; see store-fault.ts for the rest. Without it a new one that must not be used is refused too.
export function storeFields(sent: unknown, job: Pick<Job, "source" | "also" | "dest" | "more" | "tempDir">, others: Job[], { folders, depots, gone = [], job: self }: Pick<Choice, "folders" | "depots" | "gone" | "job">, old: Store[] = [], lost?: string[]): Store[] {
  if (!Array.isArray(sent)) throw new Error("영구 저장소 목록 필요");
  const of = (j: Pick<Job, "source" | "also" | "dest" | "more">) => [j.source, ...(j.also ?? []), j.dest, ...(j.more ?? []).map((p) => p.dest)];
  const back = (why: string, known?: Store) => { if (!lost) throw new Error(why); lost.push(why); return known ? [known] : []; };
  const rows = (sent as Record<string, unknown>[]).filter((one) => (one?.share === "yes" ? text(one.depot) : text(one?.dest)));
  const tailOf = (one: Record<string, unknown>) => {
    const id = text(one.id), asked = folders?.get(OWN + id), known = old.find((s) => s.id === id);
    const tail = asked ? { sub: asked.manual ? asked.sub : "", ...(asked.previous && { previous: asked.previous }) } : known && !known.depot && key(known.dest) === key(text(one.dest)) ? known.tail : undefined;
    return tail && (tail.sub || tail.previous) ? tail : undefined;
  };
  // The folder that a shared one gets by itself is never one that the card has already.
  const mine = rows.flatMap((one) => (one.share !== "yes" && path.isAbsolute(text(one.dest)) ? [path.join(text(one.dest), tailOf(one)?.sub || folderFor(self))] : []));
  const all = rows.flatMap((one): Store[] => {
    const id = /^[\da-z-]{8,36}$/.test(text(one.id)) ? text(one.id) : randomUUID(), known = old.find((s) => s.id === id), name = known?.name ?? text(one.name).slice(0, 40);
    if (one.share !== "yes") {
      const tail = tailOf(one), its = tail && { tail };
      notTop(one.dest, known?.depot ? undefined : known?.dest, "영구 저장소 폴더");
      try { return [{ id, name, dest: folder(one.dest, "영구 저장소 폴더"), ...its }]; }
      catch (e) { if (!lost) throw e; return [{ id, name, dest: text(one.dest), ...its }]; }
    }
    const depot = depots.find((d) => d.id === text(one.depot) && d.copy);
    if (!depot) return back("없는 공용 저장소", known);
    const lack = depot.drive ? "클라우드는 백업 파일에서 선택" : lacking(depot); // a folder cannot get lost later
    if (!depot.drive && !depot.dest && known?.depot?.id === depot.id) return [known];
    if (lack) return back(`공용 영구 저장소 "${titled(depots, depot)}" 사용 불가. ${lack}`, known);
    // Under another entry for the same folder the card goes on with the folder that it has there.
    const there = old.find((s) => s.depot?.sub && s.depot.id !== depot.id && s.dest && key(s.dest) === key(depot.dest))?.depot;
    return [{ id, name, dest: depot.dest, depot: folders?.get(depot.id) ?? (known?.depot?.id === depot.id ? known.depot : there ? { ...there, id: depot.id } : { id: depot.id, sub: freeSub(depot, self, [...others, ...gone], [...of(job), job.tempDir ?? "", ...mine]) }) }];
  });
  if (all.length > MOST.places) throw new Error(`영구 저장소는 ${MOST.places}곳까지`);
  const card = { ...job, ...self };
  for (const store of all) {
    const isNew = !old.some((s) => s.id === store.id && s.dest === store.dest);
    const why = lost || !isNew ? lost && crossing(card, store) : storeFault(card, store, others);
    if (why) throw new Error(why);
  }
  return all;
}

// Two places of one backup must not be the same one, or lie in each other.
function apart(places: Omit<Place, "id">[], gaps: Gaps) {
  const where = places.flatMap((p) => whereIs(p) ?? []);
  if (where.some((a, i) => where.some((b, n) => i !== n && a.startsWith(b)))) gaps.bad(APART);
}
const APART = "저장 위치끼리 서로 같거나 안에 들어 있을 수 없음";
const whereIs = ({ dest, drive }: Pick<Place, "dest" | "drive">) => (dest ? key(dest) : drive && cloudAt(drive));

// The stores for all that are the same folder as this one, among those of its kind. Each can have backups of its own there.
export const sameFolder = (depots: Depot[], depot: Depot) => {
  const at = whereIs(depot);
  return at ? depots.filter((d) => d.id !== depot.id && !d.copy === !depot.copy && whereIs(d) === at) : [];
};
// After a store for all went to another folder, where others can be already: why the places of this card cannot lie there. Two places in one folder would count, and delete, the same backups.
// In Google Drive each card has a folder that is known by its id; elsewhere only the name tells them apart.
export function meets(job: Job, others: Job[]): string | undefined {
  const mine = placesOf(job).flatMap((p) => whereIs(p) ?? []);
  if (mine.some((a, i) => mine.some((b, n) => i !== n && a.startsWith(b)))) return APART;
  const its = new Set(placesOf(job).flatMap((p) => (p.drive?.s3 && cloudAt(p.drive)?.toLowerCase()) || []));
  const other = its.size ? others.find((o) => placesOf(o).some((p) => p.drive?.s3 && its.has(cloudAt(p.drive)?.toLowerCase() ?? ""))) : undefined;
  return other && `"${other.name}" 카드가 사용 중인 폴더`;
}

// `wrong` is told what is not right; without it that is refused. `lost`: what could not be kept even so. There everything stays as it was.
export function parseJob(body: unknown, others: Job[], old?: Job, wrong?: string[], shared: Shared = { depots: [] }, lost: string[] = []): JobInput & { draft?: true; waitingForPlace?: true; wrong?: string[] } {
  const b = (body ?? {}) as Record<string, unknown>;
  const type = b.type as JobType;
  if (!TYPES.includes(type)) throw new Error("백업 종류 필요");
  const gaps = new Gaps(!!wrong);
  const fill = gaps.fill.bind(gaps) as typeof gaps.fill;
  const name = (b.name === undefined && old ? old.name : text(b.name)).slice(0, 80); // the page changes it at the title of the card
  if (!name) gaps.found = true;
  const held = isHeld(type), remote = isRemote(type) || (held && !fromDisk({ type, via: b.via as JobInput["via"] }));
  const source = remote ? "" : fill(b.source, "", () => folder(b.source, SOURCE[type]!));
  const methods = METHODS[type];
  const method = methods?.find((m) => m === b.method) ?? methods?.[0];
  const cloudFiles = onlyFiles({ type, method });
  // The stores lend their keys and connections as other backups do.
  const lenders = [...others, ...shared.depots.map(asJob)], paths = [source, ...text(b.also).split("\n").map((s) => s.trim())].filter(Boolean);
  const choice: Choice = { ...shared, job: { id: old?.id ?? "", name }, paths, jobs: others };
  const location = new Gaps(!!wrong);
  const previous = old ? placesOf(old) : [];
  const placeId = String(b.placeId ?? old?.placeId ?? FIRST_PLACE);
  const primary = previous.find((p) => p.id === placeId);
  if (placeId !== (old?.placeId ?? FIRST_PLACE) && ((!primary && !/^[a-z0-9]{8}$/.test(placeId)) || !Array.isArray(b.more) || b.more.some((p) => p?.id === placeId))) throw new Error("저장 위치 변경됨");
  const off = offField(b, primary && { ...primary, aside: undefined });
  const fields = off.placeOff ? new Gaps() : location;
  const { dest, drive, depot } = b.share === "yes" ? sharedPlace(b.depot, fields, primary, cloudFiles, choice) : placeFields(b, fields, old ? [...lenders, { ...old, drive: undefined }] : lenders, primary?.drive, cloudFiles, primary?.depot ? undefined : primary?.dest);
  const more = moreFields(b, location, lenders, old, cloudFiles, choice);
  if (off.placeOff && more.every((p) => p.placeOff)) gaps.bad("켜진 저장 위치 한 곳 필요");
  const missingPlace = location.found;
  gaps.wrong.push(...location.wrong);
  let called = old?.called;
  if (!primary && text(b.placeName)) called = { ...called, [placeId]: text(b.placeName).slice(0, 40) };
  if (Array.isArray(b.more)) {
    for (const [i, place] of more.entries()) {
      const name = text(b.more[i]?.placeName).slice(0, 40);
      if (name && !old?.more?.some((p) => p.id === place.id)) called = { ...called, [place.id]: name };
    }
  }
  if (called) called = Object.fromEntries(Object.entries(called).filter(([id]) => id === placeId || more.some((p) => p.id === id)));
  const all = [{ dest, drive }, ...more], dests = all.map((p) => p.dest).filter(Boolean);
  apart(all, gaps);
  const address = type === "perforce" ? text(b.address) : "";
  if (type === "perforce" && !address) gaps.found = true;
  else if (address) gaps.ask(() => checkAddress(address), undefined);
  const wanted = type === "perforce" || type === "svn" ? PROGRAM[type] : undefined;
  const program = type === "folder" || held || remote || method === "zip" || method === "copy" || (method === "sync" && type !== "svn") ? "" : fill(b.program, "", () => folder(b.program, `${wanted ?? "실행 파일"} 위치`));
  if (windows && type === "gitea" && program && !/\.exe$/i.test(program)) gaps.bad("Gitea 실행 파일(.exe)의 전체 경로 필요");
  if (wanted && program && fold(path.basename(program)) !== wanted) gaps.bad(`${wanted} 파일의 전체 경로 필요`);
  if (source && dests.some((dest) => key(dest).startsWith(key(source)) || key(source).startsWith(key(dest)))) {
    gaps.bad("원본 폴더와 저장할 위치는 서로 안에 들어 있을 수 없음");
  }
  const taken = clash({ dest, more }, others);
  if (taken) gaps.bad(`"${taken.name}" 백업이 이미 쓰는 저장 위치`);
  const former = <T,>(check: () => T, was: T): T => {
    try { return check(); }
    catch (e) { if (!wrong) throw e; lost.push(`저장 안 됨: ${(e as Error).message}`); return was; }
  };
  const extra: Partial<JobInput> = {
    ...(type === "gitea" && giteaFields(b, source, dests, gaps)),
    ...(needsTemp({ type, method, drive, more }) && tempField(b, [source, ...(type === "gitea" ? text(b.also).split("\n").map((s) => s.trim()) : [])], dests, gaps)),
    ...(type === "folder" && { ...skipField(b.skip, gaps), ...(b.latest === "yes" && { latest: true as const }), ...((b.chain === undefined ? old?.chain : b.chain === "yes") && !noChain({ type, method }) && { chain: b.chain === undefined ? old!.chain : { fullDays: gaps.fill(b.chainDays, START.chainDays, () => whole(b.chainDays, "전체 백업 주기", MOST.chainDays)) } }) }),
    ...((type === "gitea" || type === "perforce") && serviceField(b, gaps)),
    ...(type === "svn" && svnService(b, gaps)), // empty: there is no server, only the folder
    ...(held ? heldFields(type, b, gaps, old) : remote && remoteFields(b, gaps)),
    ...(method === "sync" && goneFields(b, gaps, type === "gitea" || type === "perforce", all.every((p) => p.drive && !p.drive.s3))),
    ...(method !== "sync" && former(() => drillField(b, [source, ...text(b.also).split("\n").map((s) => s.trim())], dests, old, gaps), old?.drill ? { drill: old.drill } : {})),
    ...wayField(b, { type, method }, old),
    ...prefixField(b, others, old, gaps),
    ...lockField(b, old?.lock),
    ...scheduleFields(b, gaps),
  };
  const days = extra.weekdays ? 0 : fill(b.days, 0, () => whole(b.days, "백업 주기", MOST.days));
  const keep = method === "sync" && !(Number(b.keep) >= 1 && Number(b.keep) <= MOST.keep) ? Math.min(START.keep, MOST.keep) : fill(b.keep, 0, () => whole(b.keep, "백업 파일 최대 보관 개수", MOST.keep));
  const stores = b.stores === undefined ? old?.stores : storeFields(b.stores, { source, dest, more, also: extra.also, tempDir: extra.tempDir }, others, choice, old?.stores, wrong && lost);
  const taken_ = [depot, ...more.map((p) => p.depot)].flatMap((d) => d?.id || []);
  if (new Set(taken_).size < taken_.length) gaps.bad("한 백업에서 같은 공용 저장소는 한 번만 사용 가능");
  wrong?.push(...new Set(gaps.wrong));
  return { type, name, source, dest, ...(placeId !== FIRST_PLACE && { placeId }), ...off, address, ...(method && { method }), program, ...(drive && { drive }), ...(depot && { depot }), ...(more.length && { more }), ...(called && { called }), ...(old?.preTo && [placeId, ...more.map((p) => p.id)].includes(old.preTo.place) && { preTo: old.preTo }), ...(old?.preTemp && ![source, ...extra.also ?? [], dest, ...more.map((p) => p.dest)].some((at) => at && within(old.preTemp!, at)) && { preTemp: old.preTemp }), ...(stores?.length && { stores }), ...extra, days, keep, ...((gaps.found || missingPlace) && { draft: true as const }), ...(missingPlace && !gaps.found && !gaps.wrong.length && { waitingForPlace: true as const }), ...(gaps.wrong.length && { wrong: [...new Set(gaps.wrong)] }) };
}

// Why a store cannot be used yet. Empty: it can.
export function lacking(depot: Depot): string {
  const gaps = new Gaps(), { drive } = depot;
  try {
    placeFields(placeForm(depot), gaps, [], drive, false, depot.dest);
  } catch (e) {
    return (e as Error).message;
  }
  if (gaps.found) return "설정 필요";
  if (!drive || (drive.s3 && !signsIn(drive.s3))) return "";
  const ends = drive.s3 ? !drive.s3.secretKey || drive.s3.expired : !drive.refreshToken || drive.expired;
  return ends ? depot.pending ? "설정 필요" : "연결 필요" : "";
}

// Only a card waiting solely for these settings can become runnable here.
export function finishSetup({ depots = [], jobs, trash = [] }: import("./store").Data) {
  for (const depot of depots) {
    if (!depot.pending || lacking(depot)) continue;
    delete depot.pending;
    for (const job of [...jobs, ...trash.map((t) => t.job)]) {
      if (!job.waitingForPlace) continue;
      const all = placesOf(job);
      if (!all.some((p) => p.depot?.id === depot.id)) continue;
      if (all.filter((p) => !p.placeOff).some((p) => p.depot ? !depots.some((d) => d.id === p.depot!.id && !d.pending && !lacking(d)) : lacking({ ...p, name: "" }) === "설정 필요")) continue;
      delete job.waitingForPlace;
      delete job.draft;
    }
  }
}

// A store as it is entered. What is wrong is kept and told, for it can be filled in bit by bit until a backup uses it.
export function parseDepot(b: Record<string, unknown>, id: string, jobs: Job[], depots: Depot[], old?: Depot): { depot: Depot; wrong: string[] } {
  const gaps = new Gaps(true), others = [...jobs, ...depots.filter((d) => d.id !== id).map(asJob)];
  const copy = old ? old.copy : b.copy === true || undefined;
  const { dest, drive } = placeFields(b, gaps, others, old?.drive, false, old?.dest);
  return { depot: { id, name: old?.name ?? text(b.name).slice(0, 40), dest, ...(drive && { drive }), ...(copy && { copy }) }, wrong: [...new Set(gaps.wrong)] };
}
