import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cloudName, needsTemp, outlook, offOf, serverOf, steps, whereOf } from "@/lib/steps";
import { EXTRAS, isAway, isHeld, viaOf } from "@/lib/held";
import { placesOf, titleOf } from "@/lib/places";
import type { JobView, Progress as Now } from "@/lib/types";
import { Needs } from "./Checkup";
import styles from "./Backups.module.css";
import { language, stepNumber } from "@/i18n";
import { about, bytes, clock, time, took } from "./format";
import Fold from "./Fold";
import { useShow } from "./show";
import Steps from "./Steps";

const amount = ({ done, total, unit, more }: Now) => {
  const n = (v: number) => (unit === "bytes" ? bytes(v) : `${v.toLocaleString(language)}${unit === "repos" ? "개 저장소" : "개"}`);
  return [done !== undefined && (total === undefined ? done > 0 && n(done) : unit === "bytes" ? `${n(done)} / ${n(total)}` : `${done.toLocaleString(language)} / ${n(total)}`), more].filter(Boolean).join(", ");
};

// About how long is left: exact seconds would only jump about.

// Switches for the parts of the card. They stand with the other switches at the top of the card.
function Views({ id }: { id: string }) {
  const [show, change] = useShow(id);
  return (
    <div className={styles.views}>
      <label className={styles.view}><input type="checkbox" checked={show.steps} onChange={(e) => change({ steps: e.target.checked })} />{language === "ko" ? "백업 순서 보기" : "단계 보기"}</label>
      <label className={styles.view}><input type="checkbox" checked={show.folders} onChange={(e) => change({ folders: e.target.checked })} />폴더 보기</label>
      <label className={styles.view}><input type="checkbox" checked={show.log} onChange={(e) => change({ log: e.target.checked })} />백업 기록 보기</label>
      <label className={styles.view}><input type="checkbox" checked={show.detail} onChange={(e) => change({ detail: e.target.checked })} />자세히 보기</label>
    </div>
  );
}

// While a backup runs: how far it is as a whole, and which step it is at.
function Running({ job, now }: { job: JobView; now: Now }) {
  const [show] = useShow(job.id);
  const [at, setAt] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setAt(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const list = steps(job);
  const { here, step, percent: whole, left } = outlook(list, now, job.laps ?? null, at);
  const percent = job.trying ? Math.floor((Math.max(0, here) / list.length) * 100) : whole; // the steps of a trial are all short
  const stopped = now.stopped ? list.findIndex((s) => s.id === now.stopped) : -1;
  return (
    <div className={styles.now} data-now data-keep>
      <p><b>{percent}%</b> {job.detail}{job.trying && <span className={styles.trial}>백업 테스트 · 저장하지 않음</span>}</p>
      <div className={styles.whole} role="progressbar" aria-label="백업 진행" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${percent}%` }} /></div>
      <p className={styles.times}><span>{took(Math.max(0, at - now.began))}째 하는 중</span>{!job.trying && stopped < 0 && left !== null && <span>{about(left)} (지난 백업 기준)</span>}</p>
      <Fold open={show.steps}><Steps list={list} where={(id) => whereOf(job, id)} detail={show.detail} before={job.laps} at={stopped >= 0 ? stopped : here} stopped={stopped >= 0} running part={step} laps={now.laps} skipped={now.skipped} /></Fold>
      {here >= 0 && (step !== null || amount(now)) && (
        <div className={styles.own}>
          <p><b>{here + 1}단계 · {list[here].name}{step !== null && <bdi> {step}%</bdi>}</b><span>{amount(now)}</span></p>
          {step !== null && <div className={styles.whole}><span style={{ width: `${step}%` }} /></div>}
        </div>
      )}
    </div>
  );
}

// The same card in one line: what runs now or went wrong, or else when it was last and is next.
export function Brief({ job, wrong }: { job: JobView; wrong: string[] }) {
  const [at, setAt] = useState(Date.now);
  const runs = !!job.progress;
  useEffect(() => {
    if (!runs) return;
    const timer = setInterval(() => setAt(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [runs]);
  if (job.progress) {
    const list = steps(job);
    const { here, percent: whole } = outlook(list, job.progress, job.laps ?? null, at);
    const percent = job.trying ? Math.floor((Math.max(0, here) / list.length) * 100) : whole;
    return <div className={styles.brief}><p className={styles.going}><b>{percent}%</b> {job.detail}<span className={styles.whole}><span style={{ width: `${percent}%` }} /></span></p></div>;
  }
  if (wrong.length) return <div className={styles.brief}><p className={styles.failed} title={wrong.join("\n")}>{wrong[0]}{wrong.length > 1 && ` 외 ${wrong.length - 1}개`}</p></div>;
  if (job.draft) return <div className={styles.brief}><p className={styles.soft}><Needs job={job} /></p></div>;
  const trouble = ["failed", "retry", "late", "disconnected", "space"].includes(job.status) && (job.log[0] && !job.log[0].ok ? job.log[0].message : job.detail);
  if (trouble) return <div className={styles.brief}><p className={styles.failed} title={trouble}>{trouble}</p></div>;
  return (
    <dl className={styles.brief}>
      <div><dt>마지막 성공</dt><dd>{job.lastSuccess ? time(job.lastSuccess) : "\u00a0"}</dd></div>
      <div><dt>다음 백업</dt><dd>{job.next ? time(job.next) : "\u00a0"}</dd></div>
      <div><dt title={language === "de" ? "마지막 백업 용량" : undefined}>{language === "de" ? "용량" : "마지막 백업 용량"}</dt><dd>{job.size === null ? "\u00a0" : bytes(job.size)}</dd></div>
    </dl>
  );
}

const DAYS = "일월화수목금토";

// What a database, a container or Jenkins is saved as.
function wayOf({ type, extras }: Pick<JobView, "type" | "extras">) {
  if (type === "docker" || type === "jenkins") return [type === "docker" ? "볼륨" : "설정", ...EXTRAS[type]!.filter(({ id }) => extras?.includes(id)).map(({ name }) => name)].join(", ");
  return { oracle: "Data Pump 덤프", postgres: "pg_dumpall 덤프 (압축 파일 하나)", mssql: "데이터베이스마다 백업 파일 하나", mongodb: "mongodump 덤프 (압축 파일 하나)", mysql: "mysqldump 덤프 (압축 파일 하나)", mariadb: "mariadb-dump 덤프 (압축 파일 하나)", redis: "RDB 파일", sqlite: "데이터베이스 파일", teamcity: ["maintainDB 백업", ...EXTRAS.teamcity!.filter(({ id }) => extras?.includes(id)).map(({ name }) => name)].join(", "), elasticsearch: "스냅샷", cassandra: "스냅샷" }[type as string] ?? "";
}

// What is set for this backup: a name and a value on every line, no sentences.
function plan(job: JobView): [string, React.ReactNode][] {
  const { method, type } = job;
  const server = serverOf(job);
  const at = job.time ? ` ${clock(job.time)}` : "";
  const every = job.weekdays?.length ? (job.weekdays.length === 7 ? `매일${at}` : `매주 ${[...job.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]).join("·")}요일${at}`) : job.days === 1 ? `매일${at}` : `${job.days}일마다${at}`;
  const remote = isAway(job);
  const how = method === "sync" ? "동기화 (원본과 같은 폴더 하나, 바뀐 파일만 복사)"
    : type === "svn" ? (method === "dump" ? "덤프 (저장소마다 파일 하나)" : "저장소 복사 (바뀐 기록만 복사)")
    : type === "forgejo" ? "Forgejo 덤프 (압축 파일 하나)"
    : type === "gitlab" ? "GitLab 백업 파일, 설정, 비밀 키"
    : isHeld(type) ? wayOf(job)
    : type === "gitea" && (method ?? "dump") === "dump" ? "Gitea 덤프 (압축 파일 하나)"
    : method === "zip" ? "폴더 압축 (압축 파일 하나)"
    : type === "perforce" && (method ?? "checkpoint") === "checkpoint" ? "퍼포스 체크포인트와 파일"
    : job.drive && !job.drive.files ? "폴더 묶음 (압축하지 않은 파일 하나)"
    : "폴더 그대로 (바뀐 파일만 복사)";
  const long = server && (method === "zip" || (type === "gitea" && (method ?? "dump") === "dump") || (method === "copy" && job.drive && !job.drive.files));
  const off = server ?? offOf(job);
  return [
    ["다음 백업", job.enabled && job.next ? (Date.parse(job.next) <= Date.now() ? "곧 시작" : time(job.next)) : "자동 백업 꺼짐"],
    ["백업 주기", every],
    ["실행 조건", "PC와 백업 대시보드가 켜져 있을 때"],
    [remote ? "백업할 서버" : "원본 폴더", remote ? (viaOf(job) === "ssh" ? [job.host, job.container].filter(Boolean).join(" ") : viaOf(job) === "docker" ? `도커 컨테이너 ${job.container}` : "이 PC") : job.source],
    ...placesOf(job).map(({ id, dest, drive }, _, places): [string, React.ReactNode] => [places.length > 1 || job.called?.[id] ? titleOf(job, id) : "저장 위치", drive ? (drive.s3 ? `${cloudName(drive)} (${drive.folder})` : "구글 드라이브 API") : dest]),
    ["중간 저장 폴더", needsTemp(job) && job.tempDir ? `${job.tempDir} (백업 후 자동 삭제)` : ""],
    ["백업 방식", how],
    ["보관 개수", method === "sync" ? "1개" : `최대 ${job.keep}개 (초과 시 오래된 백업부터 삭제)`],
    ["삭제된 원본 파일", method !== "sync" ? "" : job.gone === "delete" ? "백업에서도 삭제" : job.gone === "keep" ? "백업에는 유지" : job.drive && !job.drive.s3 ? "드라이브 휴지통에 30일 보관" : `${job.goneDays}일 보관`],
    ["서버 정지", off ? (server && !long ? `${off}, 마지막 단계에서 잠시 정지 후 자동 시작` : `${off}, 백업 파일 생성 중 정지 후 자동 시작`) : type === "folder" ? "" : isHeld(type) ? "없음" : "없음 (서비스 이름 미설정)"],
  ].filter(([, text]) => text) as [string, React.ReactNode][];
}

function Lines({ job }: { job: JobView }) {
  return <dl className={styles.plan}>{plan(job).map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>;
}

const place = (list: { id: string }[], id?: string | null) => list.findIndex((s) => s.id === id);
const stoppedAt = (job: JobView) => { const list = steps(job); return job.trial ? (job.trial.ok ? -1 : place(list, job.trial.step)) : job.status === "cancelled" ? -1 : place(list, job.stopped); }; // where somebody cancelled is only in the log
const isFirst = (job: JobView) => !job.draft && !job.lastSuccess && !job.stopped && job.status !== "queued";

// The seconds left of the first minute after the dashboard came on.
function useLeft(until: string | null) {
  const [at, setAt] = useState(Date.now);
  const left = until ? Math.max(0, Math.ceil((Date.parse(until) - at) / 1000)) : 0;
  const waits = left > 0;
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(() => setAt(Date.now()), 250);
    return () => clearInterval(timer);
  }, [waits]);
  return left;
}

// The one line of a card where everything is told that there is to tell: only the most important thing at a time.
export function News({ job, hint, hidden }: { job: JobView; hint?: string; hidden: boolean }) {
  const left = useLeft(job.calm);
  const { trial } = job;
  const last = job.log[0];
  const stopped = stoppedAt(job);
  // When a backup or a test begins, what was told goes away; its room stays until that ends, so that the buttons below do not move.
  const row = useRef<HTMLDivElement>(null), tall = useRef(0);
  const busy = job.status === "running" || job.status === "queued";
  useLayoutEffect(() => {
    const { current } = row;
    if (!current) return;
    current.style.minHeight = busy ? `${tall.current}px` : "";
    if (!busy) tall.current = current.getBoundingClientRect().height;
  });
  let tone = "", text: React.ReactNode = null, at: string | undefined;
  if (hint) {
    tone = styles.advice;
    text = hint;
  } else if (job.progress) {
    // The box of the running backup says it all.
  } else if (left > 0 && (job.status === "queued" || job.next === job.calm)) { // only when one really begins then
    const booked = job.status === "queued", what = job.trying ? "백업 테스트" : "백업";
    tone = styles.running;
    text = <><b>{booked ? `${left}초 뒤 ${what} 시작` : `${left}초 뒤 백업 시작`}</b> <span className={styles.soft}>{booked ? "예약됨. \"취소\"로 중지 가능"
      : "꺼져 있는 동안 놓친 백업. 자동 실행"}</span></>;
  } else if (job.status === "queued") {
    // It says so at the name.
  } else if (trial?.ok) {
    text = <><b className={styles.ok}>✓ 백업 테스트 통과</b> {trial.message}</>;
    at = trial.at;
  } else if (stopped >= 0) {
    const list = steps(job);
    tone = styles.failed;
    text = <><b>{trial && "백업 테스트: "}{list.length}단계 중 <b>{stepNumber(stopped + 1)}</b> &quot;{list[stopped].name}&quot;에서 멈춤</b> · {trial?.message ?? last?.message ?? job.detail}</>;
    at = trial?.at ?? last?.at;
  } else if (trial) { // before its first step
    tone = styles.failed;
    text = <><b>백업 테스트 실패</b> · {trial.message}</>;
    at = trial.at;
  } else if (isFirst(job) && !job.detail) {
    text = <b>{`설정 완료. ${job.next ? `첫 백업 ${time(job.next)}` : "자동 백업 꺼짐"}`}</b>;
  } else if (!hidden && job.detail && job.status !== "cancelled") {
    tone = ["failed", "retry", "late", "disconnected", "space"].includes(job.status) ? styles.failed : "";
    text = job.detail;
    at = last?.message === job.detail ? last.at : undefined;
  }
  return (
    <div ref={row} className={`${styles.row} ${styles.result}`} data-keep>
      {text && <p className={tone} role="status">{text}</p>}
      {at && <time dateTime={at}>{time(at)}</time>}
      <Views id={job.id} />
    </div>
  );
}

// The steps of this backup, and with "자세히 보기" also what happens, in words.
export default function Progress({ job }: { job: JobView }) {
  const [show] = useShow(job.id);
  if (job.progress) return <Running job={job} now={job.progress} />;
  const { trial } = job;
  const stopped = stoppedAt(job);
  return (
    <Fold open={show.steps || (show.detail && !job.draft)}><section data-tour="steps" className={`${styles.order} ${styles.slab}`}>
      <div className={styles.head}><h3>{show.steps || !show.detail ? "백업 순서" : "백업 정보"}</h3></div>
      <Fold open={show.steps}><Steps list={steps(job)} where={(id) => whereOf(job, id)} detail={show.detail} before={job.laps} at={stopped} stopped={stopped >= 0} trial={!!trial} skipped={trial?.skipped} /></Fold>
      {!job.draft && <Fold open={show.detail}><div className={styles.more}><Lines job={job} /></div></Fold>}
    </section></Fold>
  );
}
