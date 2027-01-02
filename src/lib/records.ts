import { dockerDrill, inDocker } from "./drill-kinds";
import { osLanguage } from "./languages";
import { ASIDE, ordinaryOf, placesOf } from "./places";
import type { Act, Depot, Drive, DrillRecord, Job, JobType, NotifySettings, PhoneKey } from "./types";

// What the page "기록" lists: what was done, not what the program had to say. For the page too, so nothing here may need Node.
export const KINDS = [["backup", "백업"], ["drill", "복원 테스트"], ["move", "위치 변경"], ["copy", "복사"], ["pc", "PC 연결"], ["job", "백업 추가와 삭제"], ["settings", "대시보드 설정"], ["trash", "휴지통"], ["version", "버전업"]] as const;
export type Kind = (typeof KINDS)[number][0];
export type Diff = [what: string, before: string | null, after: string | null]; // null, null: a password or key, of which only is said that it was changed
// What an act can have besides its words.
export type More = { clearedHistory?: boolean; kind?: Kind; diff?: Diff[]; facts?: [string, string][]; size?: number; ms?: number };
export type Kept = Act & More;
export type End = "ok" | "failed" | "off" | "skipped" | "stopped"; // the last two: only a restore drill
export type Rec = More & { id: string; kinds: Kind[]; at: string; end?: End; name: string; type?: JobType; text: string; by?: string; step?: string; card?: boolean }; // card: it is about a backup card, whose name it has

// ---- How long they are kept

// years: only so many are kept, 0 for good. max: at most so many of them, 0 for any number; none from a version that does not know of it. before: what is older was taken away by a person, or by the years; done: when that was, for what was still under way then.
export type Keeping = { years: number; max?: number; before?: string; done?: string; hiddenDrills?: string[] };
export type RecordKey = Pick<Rec, "id" | "at">;
export type Selection = { entries: RecordKey[]; revision: string };

// The global order restricted to one PC must always equal that PC's local order.
const byId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export const newest = (a: RecordKey, b: RecordKey, pcA = "", pcB = "") =>
  Date.parse(b.at) - Date.parse(a.at) || byId(pcA, pcB) || byId(a.id, b.id);

export function visibleDrills<T extends Pick<Rec, "id" | "at" | "ms" | "kinds">>(drills: T[], keep?: Keeping) {
  const { before, done, hiddenDrills } = keep ?? {};
  const hidden = new Set(hiddenDrills);
  return drills.filter((r) => !hidden.has(r.id) && (!before || !done || !isGone(r, Date.parse(before), Date.parse(done))));
}
export const YEARS = 100; // the most that can be entered
export const MAXES = [100_000, 1_000_000, 10_000_000, 0]; // what can be chosen
export const maxOf = (records?: Partial<Keeping>) => records?.max ?? 1_000_000;
export const yearsAgo = (years: number, now = Date.now()) => { const d = new Date(now); d.setFullYear(d.getFullYear() - years); return d.getTime(); };
// A backup and a drill are told with when they began: one that was not over yet stays.
export const isGone = ({ at, ms = 0, kinds }: Pick<Rec, "at" | "ms" | "kinds">, before: number, done: number) => Date.parse(at) < before && (!["backup", "drill"].includes(kinds[0]) || Date.parse(at) + ms <= done);

// ---- Which kind an act is

const PATTERNS: [RegExp, Kind[]][] = [
  [/^저장 위치 변경 /, ["move"]],
  [/^백업 파일 (복사|이동) /, ["copy"]],
  [/ PC 연결( 끊음)?$|^본부 PC(에 연결|와 연결 끊음) \(/, ["pc"]],
  [/^새로 추가$/, ["job"]],
  [/^삭제해서 휴지통으로 이동$/, ["job", "trash"]],
  [/^휴지통(에서 (완전히 삭제|복구)$| 비움 |이 500개)/, ["trash"]],
  [/^버전업 (누름|예약|예약 취소)$/, ["version"]],
  // Done by hand, but none of the kinds; and a member who only asks to come in.
  [/^(지금 백업 누름|취소 누름|지금 훈련 누름|훈련 중단 누름|복원 훈련 직접 중단|백업 파일 내려받기 |백업 파일 삭제 |백업 파일이 저장 위치에 없어|최신 버전 있음$|오래된 로그 삭제 |복원 훈련 (성공|실패|건너뜀) )| 가입 신청$/, []],
  [/ (가입 거절|회원 삭제)$| MCP API 키 삭제 \(|^관리자 초기화$|^다른 기기에서 열기를 /, ["settings"]],
];
// What a member changed belongs to the settings, unless it is something else. What the program did by itself is told only when it is one of the kinds.
export function kindsOf(act: Kept): Kind[] {
  if (act.clearedHistory) return []; // The audit stays in Activity without adding a row back to History.
  if (act.kind) return [act.kind];
  const known = PATTERNS.find(([way]) => way.test(act.text));
  return known ? known[1] : act.tone === "did" && act.by !== "" ? ["settings"] : [];
}

// A restore drill has a log of its own, see drill-log.ts. Its steps are told on the page of the drills.
export function drillRec({ id, name, type, result, at, durationMs, message, by, where, dir, file, packed, files, size }: DrillRecord, bytes: (n: number) => string): Rec {
  const facts: [string, string | undefined][] = [["저장 위치", where], ["백업 파일", file], ["백업 파일 용량", packed === undefined ? undefined : bytes(packed)], ["테스트 폴더", dir], ["푼 파일", files === undefined ? undefined : `${files.toLocaleString("ko")}개`]];
  return { id: `drill ${id}`, kinds: ["drill"], at, end: result, name, card: true, type, text: message, ms: durationMs || undefined, size, by: by ?? "", facts: facts.flatMap(([what, value]): [string, string][] => (value ? [[what, value]] : [])) };
}

// "…을 켜짐." says both what it was and what it is.
export function diffOf(act: Kept): Diff[] | undefined {
  if (act.diff) return act.diff;
  const [, what, is] = /^(.+?)[을를] (켜짐|꺼짐)\.$/.exec(act.text) ?? [];
  return what ? [[what, is === "켜짐" ? "꺼짐" : "켜짐", is]] : undefined;
}

// ---- What was set before and after

const WEEKDAYS = "일월화수목금토";
const YES = (on: unknown) => (on ? "켜짐" : "꺼짐");
const WORDS: Record<string, Record<string, string>> = {
  method: { checkpoint: "체크포인트", copy: "폴더 그대로", sync: "동기화", zip: "압축 파일", hotcopy: "hotcopy", dump: "dump" },
  gone: { trash: "따로 보관하기", delete: "함께 지우기", keep: "그대로 남겨 두기" },
  via: { local: "이 PC", docker: "도커", ssh: "SSH" },
};
const FIELDS: [keyof Job, string][] = [
  ["name", "이름"], ["source", "백업할 곳"], ["address", "서버 주소"], ["method", "백업 파일 양식"], ["gone", "원본에서 지운 파일"], ["goneDays", "지운 파일을 보관할 날수"], ["skip", "제외할 폴더"], ["also", "추가할 폴더"], ["extras", "함께 백업할 것"],
  ["via", "연결 방법"], ["container", "컨테이너"], ["host", "서버"], ["port", "포트"], ["keyFile", "키 파일 위치"], ["remotePath", "서버의 위치"], ["user", "계정"], ["dbPort", "데이터베이스 포트"], ["instance", "인스턴스"],
  ["program", "서버 프로그램 위치"], ["tools", "도구 폴더"], ["service", "서비스 이름"], ["configFile", "설정 파일 위치"], ["healthUrl", "상태 확인 주소"], ["prefix", "백업 파일 이름 앞부분"], ["tempDir", "중간 저장 폴더"],
  ["time", "백업 시작 시각"], ["days", "백업 주기 (일)"], ["retryMinutes", "다시 할 간격 (분)"], ["keep", "백업 파일 최대 보관 개수"],
];
type Known = Map<string, { job: string; what: string; value: string; secret?: boolean }>;
type Settings = { records?: { years?: number; max?: number }; dev?: boolean; jobs: Job[]; notify?: NotifySettings; limits?: object; depots?: Depot[]; login?: { open: boolean; members?: { id: string; name: string; hash: string; level: string; waits?: boolean }[] } };
const LIMITS: Record<string, string> = { keep: "백업 파일 최대 보관 개수 제한", skip: "제외할 폴더 개수 제한", places: "저장 위치 개수 제한", hours: "백업 최대 시간", again: "새 버전 확인 재시도 횟수" };
const WAYS: Record<string, string> = { kakao: "카카오톡", mail: "메일", telegram: "텔레그램", slack: "슬랙", discord: "디스코드", teams: "팀즈", webhook: "웹훅", phone: "백업 대시보드 앱" };
const LEVELS: Record<string, string> = { view: "보기만", edit: "설정까지", delete: "삭제까지", admin: "관리자" };
const cloud = (d: Drive) => (d.s3 ? [d.s3.kind, d.s3.region, d.s3.bucket, d.s3.prefix].filter(Boolean).join(" ") : `구글 드라이브 ${d.folder}`);

// Everything that a person sets, one by one. A password or key is there only to see that it is another one: its value never leaves this list.
export function settingsOf(d: Settings): Known {
  const all: Known = new Map();
  const put = (job: string, id: string, what: string, value: unknown, secret?: boolean) => void all.set(`${job} ${id}`, { job, what, value: value === undefined || value === null ? "" : Array.isArray(value) ? value.join(", ") : String(value), secret });
  for (const job of d.jobs) {
    for (const [key, what] of FIELDS) { const value = job[key]; put(job.id, key, what, WORDS[key]?.[value as string] ?? value); }
    put(job.id, "enabled", "자동 백업", YES(job.enabled));
    put(job.id, "password", "비밀번호", job.password, true);
    put(job.id, "lock", "클라우드 백업 암호", YES(job.lock?.on));
    put(job.id, "lock pass", "클라우드 백업 암호 값", job.lock?.passes?.[0], true);
    put(job.id, "latest", "깃, SVN 최신으로", YES(job.latest));
    put(job.id, "chain", "바뀐 파일만 백업", job.chain ? `전체 백업 ${job.chain.fullDays}일마다` : YES(undefined));
    put(job.id, "wait", "실패하거나 못 했을 때", job.wait ? "다음 백업까지 기다림" : "다시 함");
    put(job.id, "weekdays", "요일", job.weekdays?.map((n) => WEEKDAYS[n]));
    put(job.id, "drill", "복원 훈련", YES(job.drill));
    put(job.id, "drillTime", "테스트 시작 시각", job.drill?.time);
    put(job.id, "drillWeekdays", "요일", job.drill?.weekdays?.map((n) => WEEKDAYS[n]));
    if (!job.drill?.weekdays) put(job.id, "drillDays", "복원 훈련 주기 (일)", job.drill?.days);
    if (job.drill) put(job.id, "drillSkipTested", "이미 테스트한 파일이면 건너뛰기", YES(job.drill.skipTested !== false));
    if (dockerDrill(job)) put(job.id, "drillWay", "테스트 방식", job.drillWay?.how !== "docker" ? "압축만 풀기" : inDocker(job.type) ? "도커에 설치하고 직접 복원" : "도커 안에서 풀기");
    if (dockerDrill(job)) { const { how, keep, folder } = job.drillWay ?? {}, docked = how === "docker"; put(job.id, "drillFolder", "테스트 폴더 삭제", YES(!(docked ? folder : keep))); put(job.id, "drillKeep", "도커 삭제", YES(!(docked && keep))); }
    put(job.id, "drillDir", "복원 훈련 폴더", job.drill?.dir ?? job.drillDir);
    (job.stores ?? []).forEach(({ id, name, dest }, i) => { put(job.id, `store ${id} name`, `영구 저장소 ${i + 1} 이름`, name); put(job.id, `store ${id}`, `영구 저장소 ${i + 1} 위치`, dest); });
    const ordinary = ordinaryOf(job);
    placesOf(job).forEach(({ id, dest, drive, placeOff, aside }) => {
      const at = aside ? ASIDE : `저장 위치 ${ordinary.findIndex((p) => p.id === id) + 1}`;
      put(job.id, `place ${id}`, at, drive ? cloud(drive) : dest);
      put(job.id, `power ${id}`, `${at} 사용`, YES(!placeOff));
      put(job.id, `called ${id}`, `${at} 이름`, job.called?.[id]);
      if (!drive) return;
      put(job.id, `keys ${id}`, `${at} 키`, [drive.clientId, drive.clientSecret, drive.s3?.accessKey, drive.s3 && !["onedrive", "dropbox"].includes(drive.s3.kind) ? drive.s3.secretKey : ""], true);
      put(job.id, `split ${id}`, `${at} 나눠서 올리기 (GB)`, drive.split ? drive.splitGb : "");
      put(job.id, `files ${id}`, `${at} 파일 하나씩 올리기`, YES(drive.files));
    });
  }
  put("", "dev", "개발 모드", YES(d.dev));
  put("", "records", "기록 보관", d.records?.years ? `최근 ${d.records.years}년` : "삭제 안 함");
  put("", "records max", "기록 최대 개수", maxOf(d.records) ? `${maxOf(d.records).toLocaleString("ko")}개` : "제한 없음");
  for (const [key, value] of Object.entries(d.limits ?? {})) if (LIMITS[key]) put("", `limit ${key}`, LIMITS[key], value);
  for (const copy of [false, true]) (d.depots ?? []).filter((one) => !one.copy === !copy).forEach(({ id, name, dest, drive }, i) => {
    put("", `depot ${id} name`, copy ? `공용 영구 저장소 ${i + 1} 이름` : `공용 백업 저장소 ${i + 1} 이름`, name);
    put("", `depot ${id}`, copy ? `공용 영구 저장소 ${i + 1} 위치` : `공용 백업 저장소 ${i + 1} 위치`, drive ? cloud(drive) : dest);
    if (drive) put("", `depot ${id} keys`, `공용 백업 저장소 ${i + 1} 키`, [drive.clientId, drive.clientSecret, drive.s3?.accessKey, drive.s3 && !["onedrive", "dropbox"].includes(drive.s3.kind) ? drive.s3.secretKey : ""].filter(Boolean), true);
  });
  const { language, chosen } = d.notify ?? {};
  put("", "language", "알림 언어", !language || (!chosen && language === osLanguage()) ? "현재 OS 언어" : language);
  for (const [way, name] of Object.entries(WAYS)) {
    const its = (d.notify as Record<string, Record<string, unknown> | undefined> | undefined)?.[way];
    put("", `notify ${way}`, `${name} 알림`, YES(its?.on));
    put("", `notify ${way} host`, `${name} 알림 서버`, its?.host);
    put("", `notify ${way} keys`, `${name} 알림 연결 정보`, [its?.user, its?.to, its?.password, its?.restKey, its?.clientSecret, its?.url, its?.token, its?.chat, (its?.key as PhoneKey | undefined)?.privateKey].filter(Boolean), true);
  }
  put("", "open", "다른 기기에서 열기", YES(d.login?.open ?? true));
  for (const { id, name, hash, level, waits } of d.login?.members ?? []) {
    put("", `member ${id}`, `회원 ${name} 권한`, waits ? "수락 대기" : LEVELS[level] ?? level);
    put("", `member ${id} password`, `회원 ${name} 비밀번호`, hash, true);
  }
  return all;
}

// By backup, and under "" what belongs to the dashboard. A backup that is new or gone is not a change of its settings.
export function changesOf(before: Known, after: Known, mask: (text: string) => string): Map<string, Diff[]> {
  const found = new Map<string, Diff[]>(), jobs = (all: Known) => new Set([...all.values()].map((one) => one.job));
  const was = jobs(before), is = jobs(after);
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(id), now = after.get(id), one = (now ?? old)!;
    if ((old?.value ?? "") === (now?.value ?? "") || !was.has(one.job) || !is.has(one.job)) continue;
    if (one.secret && id.includes(" member ") && !(old && now)) continue; // came with the member
    const diff: Diff = one.secret ? [one.what, null, null] : [one.what, old?.value ?? "", now?.value ?? ""].map((text, i) => (i && !/ (name|called \S+)$/.test(id) ? mask(text) : text)) as Diff;
    found.set(one.job, [...(found.get(one.job) ?? []), diff]);
  }
  return found;
}
