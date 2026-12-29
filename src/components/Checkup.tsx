import { useEffect, useRef } from "react";
import type { CheckUse, JobView } from "@/lib/types";
import { cloudName, needsTemp } from "@/lib/steps";
import { check } from "./check";
import { exe } from "./me";
import styles from "./Backups.module.css";

// How the test of the saved settings of one backup went; of: the settings that were tested.
export type Checked = { of: string; problems: string[] | null }; // null: still testing

// The saved settings that can be tested. Empty ones are left out.
function settings(job: JobView): { text: string; use: CheckUse; value: string }[] {
  const all: [string, CheckUse, string | undefined][] = job.type === "forgejo" || job.type === "gitlab" ? [
    ["서버 연결", "remote", job.draft ? "" : `${job.via} ${job.container} ${job.host} ${job.port} ${job.keyFile} ${job.remotePath} ${job.service}`],
  ] : job.type === "svn" ? [
    [`${exe("svnadmin")} 위치`, "svnadmin", job.program],
    ["SVN 저장소 폴더", "svn", job.source],
    ["서비스 이름", "service", job.service],
  ] : job.type === "folder" ? [
    ["원본 폴더", "folder", job.source],
  ] : job.type === "perforce" ? [
    ["서버 주소", "address", job.address],
    [`${exe("p4d")} 위치`, "p4d", job.method === "checkpoint" ? job.program : ""],
    ["서버 데이터 폴더", "perforce", job.source],
    ["서비스 이름", "service", job.service],
  ] : [
    ["실행 파일 위치", "program", job.program],
    ["Gitea 폴더", "gitea", job.source],
    ["설정 파일 위치", "file", job.configFile],
    ["서비스 이름", "service", job.service],
    ["상태 확인 주소", "health", job.healthUrl],
  ];
  all.push(...(needsTemp(job) ? [["중간 저장 폴더", "save", job.tempDir]] as typeof all : []), ...(job.drive?.s3
    ? [[`${cloudName(job.drive)} 연결`, "s3", job.drive.hasSecret ? JSON.stringify(job.drive.s3) : ""]] : job.drive
    ? [["클라이언트 ID와 보안 비밀", "client", job.drive.clientId], ["구글 드라이브 저장 폴더 주소", "drive", job.drive.folder]]
    : [["백업 파일 폴더", "save", job.dest]]) as typeof all);
  return all.flatMap(([text, use, value]) => (value ? [{ text, use, value }] : []));
}

// The settings of a draft that are still empty, by the names they have in the form.
export function missing(job: JobView): string[] {
  const remote = job.type === "forgejo" || job.type === "gitlab";
  const all: [string, unknown][] = [
    ...(job.type === "perforce" ? [["서버 주소", job.address]] as [string, unknown][] : []),
    ...(remote ? [[job.via === "ssh" ? "SSH 주소" : "컨테이너 이름", job.via === "ssh" ? job.host : job.container]] as [string, unknown][] : []),
    ...(remote && job.via ? [["서버 안의 위치", job.remotePath]] as [string, unknown][] : []),
    ...(job.type === "svn" ? [[`${exe("svnadmin")} 위치`, job.program]] as [string, unknown][] : []),
    ...(job.type === "perforce" && (job.method ?? "checkpoint") === "checkpoint" ? [[`${exe("p4d")} 위치`, job.program]] as [string, unknown][] : []),
    ...(job.type === "gitea" && (job.method ?? "dump") === "dump" ? [["실행 파일 위치", job.program]] as [string, unknown][] : []),
    ...(remote ? [] : [[{ folder: "원본 폴더", perforce: "서버 데이터 폴더", svn: "SVN 저장소 폴더", gitea: "Gitea 폴더" }[job.type as "folder"], job.source]] as [string, unknown][]),
    ...(job.type === "gitea" ? [["설정 파일 위치", job.configFile], ["상태 확인 주소", job.healthUrl]] as [string, unknown][] : []),
    ...(needsTemp(job) ? [["중간 저장 폴더", job.tempDir]] as [string, unknown][] : []),
    ...(job.time === undefined ? [] : [["백업 파일 이름", job.prefix]] as [string, unknown][]),
    ...(job.type === "gitea" || job.type === "perforce" ? [["서비스 이름", job.service]] as [string, unknown][] : []),
    ...(job.drive?.s3
      ? [[`${cloudName(job.drive)}에 저장할 곳`, job.drive.s3.bucket && (job.drive.s3.region || job.drive.s3.kind === "azure")], [`${cloudName(job.drive)}의 키`, job.drive.s3.accessKey && job.drive.hasSecret]] as [string, unknown][] : job.drive
      ? [["클라이언트 ID", job.drive.clientId], ["클라이언트 보안 비밀", job.drive.hasSecret], ["구글 드라이브 저장 폴더 주소", job.drive.folder], ...(job.drive.split ? [["압축 파일 하나당 최대 용량", job.drive.splitGb]] : [])] as [string, unknown][]
      : [["백업 파일 폴더", job.dest]] as [string, unknown][]),
    ...(job.method === "sync" && job.gone === "trash" && (!job.drive || job.drive.s3) ? [["보관할 날수", job.goneDays]] as [string, unknown][] : []),
    // These start filled in, so they can only be empty once the form was saved.
    ...(job.time === undefined ? [] : [["백업 파일 최대 보관 개수", job.keep], ["백업 주기", job.weekdays ? job.weekdays.length : job.days], ["백업 시작 시각", job.time], ["다시 할 간격", job.retryMinutes]] as [string, unknown][]),
  ];
  return all.flatMap(([name, value]) => (value ? [] : [name]));
}

// Tests the saved settings once when the page opens, and again only when they change. Waits for a running backup, which keeps the server off.
export function Checkup({ job, busy, onChecked }: { job: JobView; busy: boolean; onChecked: (id: string, checked: Checked) => void }) {
  const now = JSON.stringify([settings(job), job.drive?.connection]);
  const asked = useRef("");
  useEffect(() => {
    if (busy || asked.current === now) return;
    asked.current = now;
    const [list] = JSON.parse(now) as [ReturnType<typeof settings>];
    if (!list.length) return onChecked(job.id, { of: "", problems: [] });
    onChecked(job.id, { of: now, problems: null });
    Promise.all(list.map(async ({ text, use, value }) => {
      const { good, text: said } = await check({ value, use, job: job.id, clientId: use === "client" ? value : undefined });
      return good ? [] : [`${text}: ${said}`];
    })).then((found) => { if (asked.current === now) onChecked(job.id, { of: now, problems: found.flat() }); });
  }, [now, busy, job.id, onChecked]);
  return null;
}

// Next to the name: only that they are being tested, or that all is well. What is wrong gets a box of its own.
export function CheckMark({ checked }: { checked?: Checked }) {
  if (!checked?.of || checked.problems?.length) return null;
  return checked.problems ? <p className={`${styles.checkup} ${styles.ok}`} role="status">✓ 설정 정상</p> : <p className={`${styles.checkup} ${styles.off}`} role="status">설정 점검 중</p>;
}

export function Faults({ problems, onOpen }: { problems: string[]; onOpen?: () => void }) {
  return (
    <div className={styles.faults} role="status">
      <div>
        <b>설정에 잘못된 곳이 {problems.length}개 있어요. 설정을 확인하고 다시 저장해 주세요.</b>
        <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
      {onOpen && <button type="button" onClick={onOpen}>설정 고치기</button>}
    </div>
  );
}

// Instead of the log, while there is nothing to log yet: what still has to be filled in.
export function Todo({ job }: { job: JobView }) {
  const left = missing(job);
  return (
    <section className={`${styles.log} ${styles.slab}`}>
      <div className={styles.head}>
        <h3>백업하려면 설정을 채워 주세요{left.length > 0 && ` (남은 것 ${left.length}개)`}</h3>
      </div>
      {left.length > 0 && <ul className={styles.todo}>{left.map((name, i) => <li key={name}><i aria-hidden="true">{i + 1}</i>{name}</li>)}</ul>}
    </section>
  );
}
