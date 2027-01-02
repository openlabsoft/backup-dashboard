import { type Held, HELD, isAway, isBuilder, isHeld, viaOf } from "./held";
import { isMany, placesOf, titleOf } from "./places";
import type { During, Drive, Job, JobType, Progress, S3, StepId } from "./types";

// What the place on the internet is called.
export const CLOUDS = { aws: "아마존 S3", naver: "네이버 클라우드", b2: "백블레이즈 B2", wasabi: "와사비", r2: "클라우드플레어 R2", azure: "마이크로소프트 애저", onedrive: "원드라이브", dropbox: "드롭박스" };
// What the files and folders of a backup are called: a start of one's own, then the date. No two backups share a start.
export const FIRST: Record<JobType, string> = { folder: "my-backup-data", perforce: "perforce", svn: "svn", gitea: "gitea", forgejo: "forgejo", gitlab: "gitlab", docker: "docker", jenkins: "jenkins", teamcity: "teamcity", oracle: "oracle", postgres: "postgresql", mssql: "mssql", mongodb: "mongodb", mysql: "mysql", mariadb: "mariadb", redis: "redis", sqlite: "sqlite", elasticsearch: "elasticsearch", cassandra: "cassandra" };
// What the files of a folder are called when nobody says: after the folder. Only a name that was given by itself is replaced.
export const givenName = (prefix?: string) => /^(my-backup-data|folder)(-\d\d+)?$/.test(prefix ?? "");
export const folderName = (source: string) => (source.trim().replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "").replace(/[:*?"<>|\x00-\x1f]/g, "").trim().slice(0, 50);
// Where one signs in instead of making keys.
export const signsIn = (s3?: Pick<S3, "kind">) => s3?.kind === "onedrive" || s3?.kind === "dropbox";
// What a store without an account to sign in to is told by: its bucket.
export const bucketOf = (drive?: { s3?: Pick<S3, "kind" | "bucket">; folder?: string }) => (drive?.s3 && !signsIn(drive.s3) ? drive.s3.bucket || drive.folder?.split("/")[0] : undefined);
type Named = { s3?: Pick<S3, "kind"> };
export const cloudName = (drive?: Named) => (drive?.s3 ? CLOUDS[drive.s3.kind] : "구글 드라이브");
// The texts are written for Google Drive; for the others its name is put in instead.
const inCloud = (text: string, drive?: Named) => (drive?.s3 ? text.replace(/(?:구글 )?드라이브/g, cloudName(drive)) : text);

// What a backup does, in order: the engine goes through these, and the page shows the same ones. Nothing here may need Node.
export type Step = { id: StepId; name: string; about: string; long?: boolean; away?: boolean }; // long: what usually takes the time; away: what it works with is no folder of this PC

const ON_GONE = { trash: "\"지운 파일\" 폴더의 날짜 폴더로 옮기고, 정한 날수가 지난 것은 삭제", delete: "백업에서도 삭제", keep: "그대로 유지" };

const OLD: Step = { id: "old", name: "오래된 백업 정리", about: "보관 개수가 넘으면 가장 오래된 백업을 지움" };
const SIZE: Step = { id: "size", name: "용량 확인", about: "저장한 백업의 용량을 셈" };
const VERIFY_ZIP: Step = { id: "verify", name: "압축 파일 검사", about: "압축 파일을 끝까지 읽어 깨진 곳이 없는지 확인", long: true };
const CHECKPOINT_TEST: Step = { id: "verify", name: "체크포인트 검사", about: "체크포인트가 깨지지 않았는지 확인" };
const UPLOAD_ZIP: Step[] = [
  { id: "drive", name: "구글 드라이브 확인", about: "드라이브의 저장 폴더를 확인하고, 전에 올리다 만 파일이 있으면 지움" },
  { id: "upload", name: "드라이브에 올리기", about: "압축 파일을 구글 드라이브의 저장 폴더로 올림. 끊기면 이어서 올림", long: true },
  { id: "finish", name: "올린 파일 확인", about: "원본과 올린 파일이 같은지 확인" },
  { ...OLD, about: "보관 개수가 넘으면 드라이브에서 가장 오래된 백업을 바로 삭제. 휴지통에 남지 않음. 중간 저장 폴더의 압축 파일도 지움" },
];

const LOCK: Step = { id: "lock", name: "암호 걸기", about: "압축 파일에 암호를 건 파일을 만들고, 다시 풀어서 원본과 같은지 확인", long: true };

// A server is off only between these, and is switched on again whatever happens there.
const whileOff = (server: string, work: Step[], answers = true): Step[] => [
  { id: "off", name: `${server} 끄기`, about: `${server} 서비스 정지. 끈 채로 복사해야 기록과 파일이 서로 맞음. 다시 켤 때까지 ${server} 사용 불가` },
  ...work,
  { id: "on", name: `${server} 켜기`, about: `${server} 서비스 다시 시작. 앞 단계가 실패해도 시작` },
  ...(answers ? [{ id: "answer", name: `${server} 응답 확인`, about: `${server}가 응답하는지 확인` }] as Step[] : []),
];

const PUT = { id: "put", name: "저장할 위치로 복사", long: true } as const;
const PUT_ZIP: Step[] = [
  { ...PUT, about: "압축 파일을 저장할 위치로 복사" },
  { id: "compare", name: "원본과 비교", about: "원본과 사본이 같은지 확인한 뒤 중간 저장 폴더의 압축 파일을 지움" }, OLD];
const PUT_FOLDER: Step[] = [{ ...PUT, about: "중간 저장 폴더에 만든 백업을 저장할 위치로 복사하고, 중간 저장 폴더에서 지움" }, OLD, SIZE];

type Kind = Pick<Job, "type" | "method">;
const checkpoints = ({ type, method }: Kind) => type === "perforce" && (method ?? "checkpoint") === "checkpoint";
// In Google Drive: what is more than one file by nature stays one folder there for each backup.
export const onlyFiles = (job: Kind) => job.type === "gitlab" || isHeld(job.type) || (job.type === "svn" && job.method !== "dump") || job.method === "sync" || job.method === "copy";
// A folder that is saved as it is needs nothing made first: with several places it goes to each from where it is.
export const isStraight = (job: Kind) => job.type === "folder" && job.method !== "zip";
// Several files that go up as one: they are made first and packed then, so there is room needed for both.
export const packsTwice = (job: Kind & { drive?: { files?: boolean } }) => !!job.drive && !job.drive.files && (checkpoints(job) || (job.type === "svn" && job.method === "dump"));
// Whether what goes there gets a password first.
export const locks = (job: { lock?: Job["lock"]; drive?: { files?: boolean } }) => !!job.lock?.on && !!job.drive && !job.drive.files;
// What the program makes itself, a compressed file above all. It is made in the folder for that and only then goes to its place. Copies of a folder go there straight: the next one goes on from them.
export const isMade = (job: Kind) => job.method === "zip" || job.type === "forgejo" || job.type === "gitlab" || isHeld(job.type) || (job.type === "svn" && job.method === "dump") || (job.type === "gitea" && (job.method ?? "dump") === "dump");
// Whether it is made on this PC first. A plain folder goes up from where it is.
// With several places it is made once there, for all of them.
export const needsTemp = (job: Kind & { drive?: { files?: boolean }; more?: { aside?: true }[] }) => (isMany(job) ? !isStraight(job) : job.drive ? !(job.type === "folder" && job.drive.files) : isMade(job));

export const serverOf = (job: Pick<Job, "type">) => (job.type === "gitea" ? "Gitea" : job.type === "perforce" ? "퍼포스" : null);

// Whether something is switched off for the backup, and what it is called.
export const offOf = (job: Pick<Job, "type" | "service">) => serverOf(job) ?? (job.type === "forgejo" ? "Forgejo" : job.type === "gitlab" ? "GitLab" : job.type === "docker" ? "컨테이너" : isBuilder(job.type) ? HELD[job.type as Held] : job.type === "svn" && job.service ? "SVN" : null);

export function steps(given: During & { during?: During }): Step[] {
  const job: During = given.during ?? given; // of one that runs: those it began with
  if (isMany(job)) return stepsOfMany(job);
  const list = stepsOf(job).flatMap((s) => (s.id === "drive" && locks(job) && !onlyFiles(job) ? [LOCK, s] : [s]));
  return job.drive?.s3 ? list.map((s) => ({ ...s, name: inCloud(s.name, job.drive), about: inCloud(s.about, job.drive) })) : list;
}

// Several places: it is made once, then each has a step of its own.
function stepsOfMany(job: Parameters<typeof steps>[0]): Step[] {
  const places = placesOf({ ...job, dest: job.dest ?? "" });
  const straight = isStraight(job);
  const files = straight || (job.type !== "folder" && !places.some(({ drive, placeOff }) => !placeOff && drive && !drive.files));
  const made = stepsOf({ ...job, more: undefined, drive: { clientId: "", folder: "", files } });
  return [
    ...made.slice(0, made.findIndex((s) => s.id === "drive")).filter((s) => !straight || s.id !== "same").map((s) => (s.id === "same" ? { ...s, about: "지난 백업 뒤로 바뀐 것이 없고 모든 저장 위치의 백업도 그대로이면 여기서 종료" } : s)),
    ...places.flatMap(({ id, placeOff, drive }, i): Step[] => placeOff ? [] : [{ id: `to${i}`, ...(drive && { away: true }), name: titleOf({ ...job, dest: job.dest ?? "" }, id), about: straight ? "원본에서 바로 저장하고 오래된 백업 정리. 실패해도 다른 저장 위치에는 저장함" : "만든 백업을 저장하고 오래된 백업 정리. 실패해도 다른 저장 위치에는 저장함", long: true }]),
  ];
}

// Each database is saved with the tool that comes with it. It stays on.
const TOOL: Record<Exclude<Held, "docker" | "jenkins" | "teamcity">, [name: string, dump: string, verify: string]> = {
  oracle: ["Data Pump로 백업", "expdp로 데이터베이스 전체를 덤프로 만들고, 되살릴 수 있는지 impdp로 읽어 본 뒤 이 PC로 가져옴. 서버의 덤프는 삭제", "원본과 가져온 파일이 같은지 확인"],
  postgres: ["덤프 받아 오기", "pg_dumpall로 모든 데이터베이스와 계정을 이 PC에 바로 저장. 서버에는 남지 않음", "덤프가 끝까지 들어 있고 깨진 곳이 없는지 확인"],
  mssql: ["데이터베이스마다 백업", "BACKUP DATABASE로 데이터베이스마다 백업 파일을 만들고, RESTORE VERIFYONLY로 검사한 뒤 이 PC로 가져옴. 서버의 백업 파일은 삭제", "원본과 가져온 파일이 같은지 확인"],
  mongodb: ["덤프 받아 오기", "mongodump로 모든 데이터베이스를 이 PC에 바로 저장. 서버에는 남지 않음. 복제 세트가 아니면 덤프하는 동안 쓰기 정지", "덤프가 끝까지 들어 있고 깨진 곳이 없는지 확인"],
  mysql: ["덤프 받아 오기", "mysqldump로 모든 데이터베이스와 계정을 이 PC에 바로 저장. 서버에는 남지 않음", "덤프가 끝까지 들어 있고 깨진 곳이 없는지 확인"],
  mariadb: ["덤프 받아 오기", "mariadb-dump로 모든 데이터베이스와 계정을 이 PC에 바로 저장. 서버에는 남지 않음", "덤프가 끝까지 들어 있고 깨진 곳이 없는지 확인"],
  redis: ["RDB 파일 받아 오기", "redis-cli로 메모리의 데이터 전체를 RDB 파일로 이 PC에 바로 저장. 서버에는 남지 않음", "RDB 파일이 끝까지 들어 있고 깨진 곳이 없는지 확인"],
  sqlite: ["데이터베이스 복사", "SQLite가 지원하는 방법으로 복사. 다른 프로그램이 쓰는 중이어도 내용이 서로 맞음. 복사한 파일마다 integrity_check로 검사", "모든 파일의 검사 결과 확인"],
  elasticsearch: ["스냅샷 만들기", "Elasticsearch가 지원하는 스냅샷으로 모든 인덱스와 설정을 path.repo 폴더에 저장", "가져온 파일을 끝까지 읽어 깨진 곳이 없는지 확인"],
  cassandra: ["스냅샷 만들기", "nodetool snapshot으로 이 서버의 모든 데이터와 구조를 저장", "가져온 파일을 끝까지 읽어 깨진 곳이 없는지 확인"],
};
function heldSteps(job: { type: Held; via?: Job["via"]; extras?: Job["extras"] }): Step[] {
  const { type } = job;
  const look = (about: string): Step => ({ id: "look", away: true, name: "연결 확인", about });
  const verify = (about: string): Step => ({ ...VERIFY_ZIP, name: "백업 파일 검사", about });
  if (type === "docker") return [look("컨테이너와 볼륨을 확인. 바꾸는 것은 없음"),
    ...whileOff("컨테이너", [{ id: "dump", name: "볼륨 복사", about: "컨테이너가 쓰는 볼륨과 폴더를 하나씩 압축 파일로 저장. 이 컨테이너와 같은 볼륨에 쓰는 컨테이너만 정지. 원래 꺼져 있던 컨테이너는 켜지 않음", long: true }]),
    ...(job.extras?.includes("image") ? [{ id: "fetch", name: "이미지 저장", about: "컨테이너를 만든 이미지와 볼륨 밖에서 바뀐 파일을 압축 파일로 저장", long: true }] as Step[] : []),
    verify("압축 파일을 끝까지 읽어 깨진 곳이 없는지 확인하고, 컨테이너 설정과 복원 명령을 함께 저장")];
  if (type === "jenkins") return [look("젠킨스 홈 폴더를 확인. 바꾸는 것은 없음"),
    ...whileOff("젠킨스", [{ id: "dump", name: "홈 폴더 압축", about: "젠킨스 홈 폴더에서 고른 것을 압축 파일 하나로 만듦. 설정, 작업, 플러그인, 비밀 키는 항상 포함. 진행 중이던 빌드는 중단됨", long: true }], isAway(job)),
    verify("압축 파일을 끝까지 읽어 깨진 곳이 없는지 확인")];
  if (type === "teamcity") return [look("팀시티 데이터 폴더와 백업 도구를 확인. 바꾸는 것은 없음"),
    ...whileOff("팀시티", [{ id: "dump", name: "팀시티 백업 만들기", about: "팀시티가 지원하는 maintainDB로 설정, 프로젝트, 데이터베이스를 압축 파일 하나로 만들고, 고른 빌드 결과물도 복사", long: true }], isAway(job)),
    verify("압축 파일을 끝까지 읽어 깨진 곳이 없고, 설정과 데이터베이스가 들어 있는지 확인")];
  const [name, dump, last] = TOOL[type];
  return [look(viaOf(job) === "local" && type !== "sqlite" ? "데이터베이스에 연결하고 권한을 확인. 바꾸는 것은 없음" : type === "sqlite" ? "SQLite 파일을 열 수 있는지 확인" : "서버의 데이터베이스에 연결하고 권한을 확인. 바꾸는 것은 없음"),
    { id: "dump", name, about: dump, long: true },
    ...(type === "elasticsearch" || type === "cassandra" ? [{ id: "fetch", name: "이 PC로 가져오기", about: "스냅샷을 압축 파일로 가져오고 원본과 같은지 확인. 서버의 스냅샷은 삭제", long: true }] as Step[] : []),
    verify(last)];
}

function stepsOf(job: Parameters<typeof steps>[0]): Step[] {
  const { type, method } = job;
  const drive: Partial<Drive> | undefined = job.drive ?? (type === "gitea" && job.configFile === undefined ? { files: false } : undefined); // Drive is what a new Gitea starts with
  const sync = method === "sync";
  const server = serverOf(job);
  const look: Step = { id: "look", name: type === "forgejo" || type === "gitlab" ? "저장할 위치 확인" : "폴더 확인", about: type === "forgejo" || type === "gitlab" ? "저장할 위치를 열 수 있는지 확인. 서버에는 도커나 SSH로 연결함" : "원본 폴더와 저장할 위치를 열 수 있는지 확인" };
  const goneAbout = `원본에서 지운 것은 ${ON_GONE[job.gone ?? "trash"]}.`;
  const checkpoint: Step = { id: "checkpoint", name: "체크포인트 만들기", about: "누가 언제 무엇을 올렸는지 적힌 기록 전체를 파일 하나로 만듦", long: true };
  const same: Step = { id: "same", name: "바뀐 것 확인", about: "지난 백업 뒤로 바뀐 것이 없고 드라이브의 백업도 그대로이면 여기서 종료" };
  // To Google Drive as a folder, file by file.
  const uploadFolder: Step[] = [
    UPLOAD_ZIP[0],
    { id: "diff", name: "드라이브와 비교", about: sync ? `드라이브에 있는 폴더와 비교. 원본에서 지운 것은 ${job.gone === "delete" ? "드라이브에서도 바로 삭제" : job.gone === "keep" ? "그대로 유지" : drive?.s3 ? "\"지운 파일\" 폴더로 옮기고, 정한 날수가 지난 것은 삭제" : "드라이브 휴지통으로 이동"}` : drive?.s3 ? "올라가 있는 가장 최근 백업과 비교. 바뀌지 않은 파일은 다시 올리지 않고 저장소 안에서 복사" : "보관 개수가 차 있으면 드라이브에서 가장 오래된 백업을 새 내용으로 바꾸고, 아니면 새 폴더를 만듦" },
    { id: "upload", name: "드라이브에 올리기", about: `${type === "folder" ? "원본에서 바로, " : ""}바뀐 파일만 하나씩 올림. 압축하거나 묶지 않고 폴더 모양 그대로. 멈추면 다음 백업 때 이어서 올림`, long: true },
    { id: "finish", name: "올린 파일 확인", about: "원본과 올린 파일이 모두 같은지 확인" },
    ...(sync ? [] : [{ ...OLD, about: "보관 개수가 넘으면 드라이브에서 가장 오래된 백업을 지움" }]),
  ];
  const gone: Step = { id: "gone", name: "지운 파일 정리", about: goneAbout };

  if (server) {
    const pre = (place: string): Step => ({ id: "pre", name: "파일 미리 복사", about: `${server}를 켜 둔 채로 ${sync ? "바뀐 파일을" : "파일을"} ${place}에 미리 복사. ${server}가 꺼져 있는 시간을 줄이는 단계`, long: true });
    const rest: Step = { id: "copy", name: "바뀐 파일 복사", about: `${type === "perforce" && (method ?? "checkpoint") === "checkpoint" ? "그 사이에 바뀐 파일만" : "데이터베이스와 그 사이에 바뀐 파일을"} 다시 복사` };
    const zip: Step = { id: "zip", name: "폴더 압축", about: `${server} 폴더 전체를 ${method === "zip" ? "중간 저장 폴더에 압축 파일" : "중간 저장 폴더에 묶음 파일"} 하나로 만듦`, long: true };
    const folder = method === "copy" || sync;
    if (drive) {
      if (checkpoints(job)) return [look, pre("중간 저장 폴더"), ...whileOff(server, [checkpoint, rest]), CHECKPOINT_TEST, ...(drive.files ? uploadFolder : [{ id: "zip", name: "폴더 압축", about: "체크포인트와 서버 파일을 중간 저장 폴더에 ZIP 파일 하나로 압축", long: true }, { ...VERIFY_ZIP, id: "compare" }, ...UPLOAD_ZIP] as Step[])];
      if (folder && drive.files) return [look, pre("중간 저장 폴더"), ...whileOff(server, [rest]), ...uploadFolder];
      if (folder || method === "zip") return [look, ...whileOff(server, [zip]), VERIFY_ZIP, ...UPLOAD_ZIP];
    }
    if (folder) return [look, pre(sync ? "저장할 위치의 \"동기화\" 폴더" : "저장할 위치"), ...whileOff(server, [rest]), ...(sync ? [gone] : [OLD]), SIZE];
    if (method === "zip") return [look, ...whileOff(server, [zip]), VERIFY_ZIP, ...PUT_ZIP];
    if (type === "perforce") return [look, pre("저장할 위치"),
      ...whileOff(server, [checkpoint, rest]), CHECKPOINT_TEST, OLD, SIZE];
    return [look,
      ...whileOff(server, [{ id: "dump", name: "압축 파일 만들기", about: "gitea dump로 중간 저장 폴더에 압축 파일 하나를 만듦", long: true }]),
      { ...VERIFY_ZIP, about: "압축 파일이 깨지지 않았는지 확인" },
      ...(drive ? UPLOAD_ZIP : PUT_ZIP)];
  }

  if (type === "forgejo") return [look,
    ...whileOff("Forgejo", [{ id: "dump", name: "덤프 받아 오기", about: "Forgejo를 끈 채로 forgejo dump로 압축 파일을 만들면서 바로 이 PC로 가져옴. 서버에는 남지 않음", long: true }]),
    { ...VERIFY_ZIP, about: "압축 파일을 끝까지 읽어 깨진 곳이 없고, 설정과 데이터베이스가 들어 있는지 확인" }, ...(drive ? UPLOAD_ZIP : PUT_ZIP)];
  if (type === "gitlab") return [look,
    ...whileOff("GitLab", [{ id: "dump", name: "서버에서 백업 만들기", about: "사람들이 쓰는 부분을 끈 채로 서버에서 gitlab-backup으로 백업 파일을 만듦", long: true }]),
    { id: "fetch", name: "이 PC로 가져오기", about: "백업 파일을 이 PC로 가져옴", long: true },
    { id: "config", name: "설정과 비밀키 가져오기", about: "백업 파일에 들어가지 않는 설정과 비밀키(/etc/gitlab)도 따로 가져옴" },
    { id: "compare", name: "원본과 비교", about: "원본과 가져온 파일이 같은지 확인하고 서버의 백업 파일을 지움. 실패해도 지움" }, ...(drive ? uploadFolder : PUT_FOLDER)];

  if (isHeld(type)) return [...heldSteps({ ...job, type }), ...(drive ? uploadFolder : PUT_FOLDER)];

  const diff: Step = { id: "diff", name: "바뀐 것 확인", about: sync && type === "folder" ? "원본과 \"동기화\" 폴더를 비교. 날짜별로 만들지 않고 폴더 하나만 둠" : "지난 백업 뒤로 바뀐 것이 없으면 여기서 종료" };
  if (type === "folder" && job.latest) {
    const [first, ...rest] = stepsOf({ ...job, latest: undefined });
    return [first, { id: "latest", name: "깃, SVN 최신으로", about: "폴더 안의 깃과 SVN 작업 폴더를 최신으로 받음. 올리지 않은 작업이 있거나 받을 수 없는 곳은 건드리지 않고 있는 그대로 백업함", long: true }, ...rest];
  }
  if (type === "folder" && drive?.files) return [look, same, ...uploadFolder];
  if (type === "svn") {
    const off = (step: Step) => (job.service ? whileOff("SVN", [step], false) : [step]);
    if (method === "dump") return [look, drive ? same : diff, ...off({ id: "dump", name: "덤프 만들기", about: "svnadmin dump로 저장소마다 압축된 덤프 파일을 하나씩 만듦. 저장소 설정과 계정, 권한 파일도 옆에 복사", long: true }),
      ...(!drive ? PUT_FOLDER : drive.files ? uploadFolder : [{ id: "zip", name: "파일 하나로 묶기", about: "덤프 파일과 설정을 중간 저장 폴더에 ZIP 파일 하나로 묶음", long: true }, VERIFY_ZIP, ...UPLOAD_ZIP] as Step[])];
    return [look, drive ? same : diff,
      ...off({ id: "copy", name: "저장소 복사", about: `svnadmin hotcopy로 저장소를 하나씩 복사. 이미 있는 기록은 건너뜀. ${drive ? "중간 저장 폴더에 복사" : sync ? goneAbout : "보관 개수가 차 있으면 가장 오래된 백업을 새 내용으로 바꿈"} 계정과 권한 파일도 복사`, long: true }),
      { id: "verify", name: "저장소 검사", about: "복사한 저장소가 깨지지 않았는지 svnadmin verify로 확인", long: true },
      ...(drive ? uploadFolder : [...(sync ? [] : [OLD]), SIZE])];
  }
  if (drive) return [look, same, { id: "zip", name: method === "zip" ? "폴더 압축" : "파일 하나로 묶기", about: `폴더 전체를 중간 저장 폴더에 ${method === "zip" ? "압축 파일" : "압축하지 않은 묶음 파일"} 하나로 만듦`, long: true }, VERIFY_ZIP, ...UPLOAD_ZIP];
  if (method === "zip") return [look, diff, { id: "zip", name: "폴더 압축", about: `폴더 전체를 중간 저장 폴더에 ${"압축 파일"} 하나로 만듦`, long: true }, VERIFY_ZIP, ...PUT_ZIP];
  return [look, diff,
    { id: "copy", name: "파일 복사", about: `${sync ? "새로 생기거나 바뀐 파일만 복사" : "저장할 위치로 복사. 이미 같은 파일은 건너뜀. 보관 개수가 차 있으면 가장 오래된 백업을 새 내용으로 바꿈"} 복사하지 못한 파일이 하나라도 있으면 실패로 처리`, long: true },
    ...(sync ? [gone] : [OLD]), SIZE];
}

// What one step works with on this PC or elsewhere, for under it on the card. Empty while that is not filled in.
export function whereOf(job: Pick<Job, "type" | "method" | "drive" | "source" | "dest" | "tempDir" | "service" | "address" | "healthUrl" | "keep" | "container" | "host" | "more" | "via">, id: StepId): string[] {
  const { type, source, dest, drive } = job;
  const remote = isAway(job);
  const made = needsTemp(job) ? job.tempDir : dest; // where it is made
  const cloud = cloudName(drive);
  if (id.startsWith("to")) {
    const to = placesOf(job)[Number(id.slice(2))];
    return [to && (to.drive ? to.drive.folder : to.dest) && `→ ${to.drive ? to.drive.folder : to.dest}`, `최근 ${job.keep}개만 남김`].filter((one) => !!one) as string[];
  }
  const all = (): (string | undefined)[] => {
    switch (id) {
      case "look": return remote ? [made] : drive || isMany(job) ? [source] : [source, dest];
      case "same": return [source];
      case "diff": return [drive ? cloud : source];
      case "pre": case "copy": case "checkpoint": case "zip": case "lock": case "dump": case "fetch": case "config": return [made && `→ ${made}`];
      case "verify": return [made];
      case "off": case "on": return [remote ? job.container || job.host : job.service && `${job.service} 서비스`];
      case "answer": return [remote ? job.container || job.host : type === "gitea" ? job.healthUrl : job.address];
      case "drive": case "finish": return [cloud];
      case "upload": return [`→ ${cloud}`];
      case "put": return [dest && `→ ${dest}`];
      case "old": return [drive ? cloud : dest, `최근 ${job.keep}개만 남김`];
      default: return [dest];
    }
  };
  return all().filter((one) => !!one) as string[];
}

// "3단계 폴더 압축", or only the name.
export const stepText = ({ step, stepNo }: { step?: string; stepNo?: number }) => (step ? `${stepNo ? `${stepNo}단계 ` : ""}${step}` : "");
// The same for the log of a backup that failed.
export function stepEntry(list: Step[], id?: StepId) {
  const i = list.findIndex((s) => s.id === id);
  return i < 0 ? {} : { step: list[i].name, stepNo: i + 1, stepOf: list.length };
}

const share = (now: Progress) => (now.total ? Math.min(1, (now.share ?? (now.done ?? 0) / now.total)) : undefined);

// How far a backup is as a whole. How long each step took the last time says how much it weighs, and how much time is left; without that there is no time left to tell.
export function outlook(list: Step[], now: Progress, laps: Partial<Record<StepId, number>> | null, at: number) {
  const here = list.findIndex((s) => s.id === now.step);
  const weight = (s: Step) => Math.max(1, laps ? laps[s.id] ?? 0 : s.long ? 10 : 1);
  const sum = (some: Step[]) => some.reduce((all, s) => all + weight(s), 0);
  const spent = Math.max(0, at - now.since);
  const before = sum(list.slice(0, Math.max(0, here)));
  const after = sum(list.slice(here + 1));
  const own = here < 0 ? 1 : weight(list[here]);
  const known = share(now);
  const part = known ?? (laps ? Math.min(0.95, spent / own) : 0);
  // What this step takes now, once enough of it is done to tell, is better than what it took the last time.
  const whole = known && known > 0.03 && spent > 3000 ? spent / known : own;
  return {
    here,
    step: known === undefined ? null : Math.floor(known * 100),
    percent: Math.min(99, Math.floor(((before + part * own) / (before + own + after)) * 100)),
    left: laps ? Math.max(0, whole - spent) + after : null,
  };
}

export const gb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}GB` : `${Math.ceil(n / 1024 ** 2).toLocaleString("ko-KR")}MB`);

// The folders beside the one of Gitea that are backed up with it. Its own dump takes everything along by itself.
export const alsoOf = (job: Pick<Job, "type" | "method" | "also">): string[] => (job.type === "gitea" && (job.method ?? "dump") !== "dump" ? job.also ?? [] : []);

// The file or folder that a finished backup was saved as, from what it says.
export const fileOf = (message: string): string | undefined => /^(.*?\d{4}-?\d\d-?\d\d[-_]\d{6}(?:\.zip(?:\.age)?)?)/.exec(message)?.[1];
// One compressed file, with or without a password.
export const isZip = (name?: string) => !!name && /\.zip(\.age)?$/.test(name);
export const isLocked = (name: string) => /\.zip\.age(\.\d{3})?$/i.test(name);
export const unlocked = (name: string) => name.replace(/\.age(\.\d{3})?$/i, "");
// What a file is called without its password. One that was locked on its way into a cloud is still the same backup.
export const plainName = (name: string) => (isLocked(name) ? unlocked(name) : name);

// Where a room is, by its id: see room.ts.
export function placeName(job: Pick<Job, "dest" | "drive" | "more" | "called">, id: string) {
  if (id === "temp") return "중간 저장 폴더";
  const place = placesOf(job).find((p) => p.id === id);
  return [...(isMany(job) || place?.aside || job.called?.[id] ? [titleOf(job, id)] : []), place?.drive ? cloudName(place.drive) : place?.dest].join(" ");
}
