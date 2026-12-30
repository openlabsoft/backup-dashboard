import { Fragment, useEffect, useState } from "react";
import type { CheckUse, JobView } from "@/lib/types";
import { placesOf } from "@/lib/places";
import { isAway, isBuilder, isHeld, viaOf } from "@/lib/held";
import { alsoOf, cloudName, needsTemp, signsIn } from "@/lib/steps";
import { check } from "./check";
import { TYPE_NAME } from "./kinds";
import { exe } from "./me";
import styles from "./Backups.module.css";

// How the test of the saved settings of one backup went; of: the settings that were tested.
export type Checked = { of: string; problems: string[] | null }; // null: still testing

// The saved settings that can be tested. Empty ones are left out.
function settings(job: JobView): { text: string; use: CheckUse; value: string; place?: string }[] {
  const all: [text: string, use: CheckUse, value: string | undefined, place?: string][] = isHeld(job.type) ? [
    [TYPE_NAME[job.type], "remote", job.draft ? "" : JSON.stringify([job.via, job.container, job.host, job.port, job.keyFile, job.remotePath, job.source, job.user, job.hasPassword, job.dbPort, job.instance, job.tools, job.extras])],
    ["서비스 이름", "service", isBuilder(job.type) && !isAway(job) ? job.service : ""],
  ] : job.type === "forgejo" || job.type === "gitlab" ? [
    ["서버 연결", "remote", job.draft ? "" : `${job.via} ${job.container} ${job.host} ${job.port} ${job.keyFile} ${job.remotePath} ${job.service}`],
  ] : job.type === "svn" ? [
    [`${exe("svnadmin", job)} 위치`, "svnadmin", job.program],
    ["SVN 저장소 폴더", "svn", job.source],
    ["서비스 이름", "service", job.service],
  ] : job.type === "folder" ? [
    ["원본 폴더", "folder", job.source],
  ] : job.type === "perforce" ? [
    ["서버 주소", "address", job.address],
    [`${exe("p4d", job)} 위치`, "p4d", job.method === "checkpoint" ? job.program : ""],
    ["서버 데이터 폴더", "perforce", job.source],
    ["서비스 이름", "service", job.service],
  ] : [
    ["실행 파일 위치", "program", job.program],
    ["Gitea 폴더", "gitea", job.source],
    ...alsoOf(job).map((at): [string, CheckUse, string] => ["추가한 폴더", "folder", at]),
    ["설정 파일 위치", "file", job.configFile],
    ["서비스 이름", "service", job.service],
    ["상태 확인 주소", "health", job.healthUrl],
  ];
  all.push(...(needsTemp(job) ? [["중간 저장 폴더", "save", job.tempDir]] as typeof all : []));
  const places = placesOf(job);
  const many = places.length > 1;
  all.push(...places.flatMap(({ id, dest, drive }, i) => (drive?.s3
    ? [[`${cloudName(drive)} 연결`, "s3", drive.hasSecret ? JSON.stringify(drive.s3) : ""]] : drive
    ? [["클라이언트 ID와 보안 비밀", "client", drive.clientId], ["구글 드라이브 저장 폴더 주소", "drive", drive.folder]]
    : [["백업 파일 폴더", "save", dest]]).map(([text, use, value]): (typeof all)[number] => [many ? `저장 위치 ${i + 1} ${text}` : text!, use as CheckUse, value, id])));
  return all.flatMap(([text, use, value, place]) => (value ? [{ text, use, value, place }] : []));
}

// The settings of a draft that are still empty, by the names they have in the form.
function missing(job: JobView): string[] {
  const held = isHeld(job.type), remote = isAway(job), via = viaOf(job);
  const all: [string, unknown][] = [
    ...(job.type === "perforce" ? [["서버 주소", job.address]] as [string, unknown][] : []),
    ...(remote && via !== "local" ? [[via === "ssh" ? "SSH 주소" : "컨테이너 이름", via === "ssh" ? job.host : job.container], ...(job.type === "docker" && via === "ssh" ? [["컨테이너 이름", job.container]] : [])] as [string, unknown][] : []),
    ...(remote && job.via && (!held || isBuilder(job.type)) ? [["서버 안의 위치", job.remotePath]] as [string, unknown][] : []),
    ...(job.type === "svn" ? [[`${exe("svnadmin", job)} 위치`, job.program]] as [string, unknown][] : []),
    ...(job.type === "perforce" && (job.method ?? "checkpoint") === "checkpoint" ? [[`${exe("p4d", job)} 위치`, job.program]] as [string, unknown][] : []),
    ...(job.type === "gitea" && (job.method ?? "dump") === "dump" ? [["실행 파일 위치", job.program]] as [string, unknown][] : []),
    ...(remote ? [] : [[{ folder: "원본 폴더", perforce: "서버 데이터 폴더", svn: "SVN 저장소 폴더", gitea: "Gitea 폴더", sqlite: "SQLite 파일 위치", jenkins: "젠킨스 홈 폴더", teamcity: "팀시티 데이터 폴더" }[job.type as "folder"], job.source]] as [string, unknown][]),
    ...(job.type === "gitea" ? [["설정 파일 위치", job.configFile], ["상태 확인 주소", job.healthUrl]] as [string, unknown][] : []),
    ...(needsTemp(job) ? [["중간 저장 폴더", job.tempDir]] as [string, unknown][] : []),
    ...(job.time === undefined ? [] : [["백업 파일 이름", job.prefix]] as [string, unknown][]),
    ...(job.type === "gitea" || job.type === "perforce" ? [["서비스 이름", job.service]] as [string, unknown][] : []),
    ...placesOf(job).flatMap(({ dest, drive }, i, places) => ((drive?.s3
      ? [[`${cloudName(drive)}에 저장할 곳`, drive.folder && (drive.s3.region || drive.s3.kind === "azure" || signsIn(drive.s3))], [`${cloudName(drive)}의 키`, drive.s3.accessKey && (drive.hasSecret || signsIn(drive.s3))]] : drive
      ? [["클라이언트 ID", drive.clientId], ["클라이언트 보안 비밀", drive.hasSecret], ["구글 드라이브 저장 폴더 주소", drive.folder], ...(drive.split ? [["압축 파일 하나당 최대 용량", drive.splitGb]] : [])]
      : [["백업 파일 폴더", dest]]) as [string, unknown][]).map(([text, value]): [string, unknown] => [places.length > 1 ? `저장 위치 ${i + 1} ${text}` : text, value])),
    ...(job.method === "sync" && job.gone === "trash" && placesOf(job).some(({ drive }) => !drive || drive.s3) ? [["보관할 날수", job.goneDays]] as [string, unknown][] : []),
    // These start filled in, so they can only be empty once the form was saved.
    ...(job.time === undefined ? [] : [["백업 파일 최대 보관 개수", job.keep], ["백업 주기", job.weekdays ? job.weekdays.length : job.days], ["백업 시작 시각", job.time], ["다시 할 간격", job.retryMinutes]] as [string, unknown][]),
  ];
  return all.flatMap(([name, value]) => (value ? [] : [name]));
}

const AGAIN = 10_000;
const STAYS = 250; // ms a card has to be in the page: not for those that are only scrolled past
const CUT = "PC와 연결이 끊김"; // what another PC that cannot be reached is answered for

// The settings of each backup that were tested last, whether its card is in the page or not.
const asked = new Map<string, string>();
const wrongs = new Set<string>(); // those that something was wrong with: only then it has to be told that nothing is
type Tell = (checked: Record<string, Checked>) => void;
const textOf = (job: JobView) => JSON.stringify([settings(job), placesOf(job).map((p) => p.drive?.connection ?? null)]);
async function test(id: string, now: string, onChecked: Tell, onAgain?: () => void) {
  asked.set(id, now);
  const [list] = JSON.parse(now) as [ReturnType<typeof settings>];
  const had = wrongs.has(id);
  const tell = (problems: string[]) => { if (problems.length) wrongs.add(id); else wrongs.delete(id); if (had || problems.length) onChecked({ [id]: { of: now, problems } }); };
  if (!list.length) return tell([]);
  if (had) onChecked({ [id]: { of: now, problems: null } });
  const found = await Promise.all(list.map(async ({ text, use, value, place }) => {
    const { good, text: said } = await check({ value, use, job: id, place, clientId: use === "client" ? value : undefined });
    return good ? [] : [`${text}: ${said}`];
  }));
  if (asked.get(id) !== now) return;
  const wrong = found.flat(), cut = wrong.some((one) => one.endsWith(CUT));
  tell(wrong.filter((one) => !one.endsWith(CUT))); // that says nothing about the settings
  if (cut) setTimeout(() => { if (asked.get(id) === now) { asked.delete(id); onAgain?.(); } }, AGAIN);
}

// Tests the saved settings once when the card comes into the page, and again only when they change. Waits for a running backup, which keeps the server off, and for a PC that is away.
export function Checkup({ job, busy, onChecked }: { job: JobView; busy: boolean; onChecked: Tell }) {
  const now = textOf(job);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (busy || asked.get(job.id) === now) return;
    const timer = setTimeout(() => { if (asked.get(job.id) !== now) void test(job.id, now, onChecked, () => setRound((n) => n + 1)); }, STAYS);
    return () => clearTimeout(timer);
  }, [now, busy, round, job.id, onChecked]);
  return null;
}

// The same for those whose cards are not in the page, a few at a time, so that neither the page nor the program has to do all of them at once.
const TOGETHER = 4, WORK = 6, REST = 40; // tests; ms before the page gets its turn; ms between two of them
const TOLD = 500; // ms: what was found is told together
export function Checks({ jobs, online, onChecked }: { jobs: JobView[]; online: (job: JobView) => boolean; onChecked: Tell }) {
  useEffect(() => {
    let left = false, at = 0, running = 0, timer: ReturnType<typeof setTimeout> | undefined, telling: ReturnType<typeof setTimeout> | undefined;
    let found: Record<string, Checked> = {};
    const tell: Tell = (more) => {
      Object.assign(found, more);
      telling ??= setTimeout(() => { telling = undefined; const all = found; found = {}; onChecked(all); }, TOLD);
    };
    const go = () => {
      timer = undefined;
      for (const until = performance.now() + WORK; !left && running < TOGETHER && at < jobs.length; at++) {
        if (performance.now() > until) return void (timer = setTimeout(go));
        const job = jobs[at];
        if (job.status === "running" || job.status === "queued" || !online(job)) continue;
        const now = textOf(job);
        if (asked.get(job.id) === now) continue;
        running++;
        void test(job.id, now, (its) => { if (its[job.id].problems) tell(its); }).finally(() => setTimeout(() => { running--; timer ??= setTimeout(go); }, REST));
      }
    };
    timer = setTimeout(go, TOLD); // the cards in the page come first
    return () => { left = true; clearTimeout(timer); };
  }, [jobs, online, onChecked]);
  return null;
}

export function Faults({ problems, onOpen }: { problems: string[]; onOpen?: () => void }) {
  return (
    <div className={styles.faults} role="status">
      <div>
        <b>잘못된 설정 {problems.length}개</b>
        <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
      {onOpen && <button type="button" onClick={onOpen}>설정 고치기</button>}
    </div>
  );
}

// Instead of the log, while there is nothing to log yet: how many settings are still empty. Which ones they are, the form shows.
// How many settings are still empty, and which.
export function Needs({ job }: { job: JobView }) {
  const left = missing(job);
  if (job.wrong?.length) return <span className={styles.failed}>{`잘못된 설정 ${job.wrong.length}개`} <span className={styles.needs}>({job.wrong.map((one, i) => <Fragment key={one}>{i > 0 && ", "}{one}</Fragment>)})</span></span>;
  if (!left.length) return "설정 다시 저장 필요";
  return <>{`백업에 필요한 설정 ${left.length}개`} <span className={styles.needs}>({left.map((name, i) => <Fragment key={name}>{i > 0 && ", "}{name}</Fragment>)})</span></>;
}

// A press anywhere on it opens the settings.
export function Todo({ job, onOpen }: { job: JobView; onOpen?: () => void }) {
  return missing(job).length > 0 && <section className={`${styles.log} ${styles.slab} ${styles.todo}`}><h3>{onOpen ? <button type="button" title="설정 열기" onClick={onOpen}><Needs job={job} /></button> : <Needs job={job} />}</h3></section>;
}
