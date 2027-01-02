import { useClock } from "./visible-clock";
import { estimates, percentOf, progressText } from "./Going";
import Tip from "./Tip";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import Bubble from "./Bubble";
import { cloudName, needsTemp, outlook, offOf, serverOf, steps, whereOf } from "@/lib/steps";
import { EXTRAS, isAway, isHeld, viaOf } from "@/lib/held";
import { type Place, placesOf, titleOf } from "@/lib/places";
import type { Drive, JobView, Progress as Now } from "@/lib/types";
import { Needs } from "./Checkup";
import styles from "./Backups.module.css";
import { language, stepNumber } from "@/i18n";
import { about, bytes, clock, time, took } from "./format";
import Band from "./Band";
import band from "./Band.module.css";
import Fold from "./Fold";
import { useFold } from "./folds";
import { useShow } from "./show";
import CloudAccount from "./CloudAccount";
import { placeAccount } from "./accounts";
import { filledOf, pathOf, useWay, wholeOf } from "./folder-names";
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
function Running({ job, now, open, onOpen }: { job: JobView; now: Now; open: boolean; onOpen: (open: boolean) => void }) {
  const [show] = useShow(job.id);
  const box = useRef<HTMLDivElement>(null);
  const at = useClock(box, true, (t) => progressText(job, t), now.began + 500);
  const list = steps(job);
  const { here, step, percent: whole, left } = outlook(list, now, job.laps ?? null, at);
  const percent = job.trying ? Math.floor((Math.max(0, here) / list.length) * 100) : whole; // the steps of a trial are all short
  const stopped = now.stopped ? list.findIndex((s) => s.id === now.stopped) : -1;
  const says = <p><b>{percent}%</b> {job.detail}{job.trying && <span className={styles.trial}>백업 테스트</span>}</p>;
  return (
    <div ref={box} className={styles.now} data-bar data-keep>
      {show.steps ? <Band plain name="백업 순서" open={open} onOpen={onOpen}>{says}</Band> : says}
      <div className={styles.whole} role="progressbar" aria-label="백업 진행" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${percent}%` }} /></div>
      <p className={styles.times}><span>{took(Math.max(0, at - now.began))}째 하는 중</span>{!job.trying && stopped < 0 && left !== null && <span>{about(left)}</span>}</p>
      <Fold open={show.steps && open}>
        <Steps list={list} where={(id) => whereOf(job, id)} detail={show.detail} before={job.laps} at={stopped >= 0 ? stopped : here} stopped={stopped >= 0} running part={step} laps={now.laps} skipped={now.skipped} />
        {here >= 0 && (step !== null || amount(now)) && (
          <div className={styles.own}>
            <p><b>{here + 1}단계{"\u2002"}{list[here].name}{step !== null && <bdi> {step}%</bdi>}</b><span>{amount(now)}</span></p>
            {step !== null && <div className={styles.whole}><span style={{ width: `${step}%` }} /></div>}
          </div>
        )}
      </Fold>
    </div>
  );
}

const DAYS = "일월화수목금토";
// How often it is backed up, and when.
function rhythm({ weekdays, days, time: set }: JobView, numeric = false) {
  const at = set ? ` ${clock(set, numeric).replace(" ", "\u00a0")}` : "";
  return weekdays?.length ? (weekdays.length === 7 ? `매일${at}` : `매주 ${[...weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]).join(", ")}요일${at}`) : days === 1 ? `매일${at}` : `${days}일마다${at}`;
}

// The same card in one line: what runs now or went wrong, or else when it was last and is next.
export function Brief({ job, wrong }: { job: JobView; wrong: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const at = useClock(box, estimates(job), (t) => percentOf(job, t));
  if (job.progress) {
    const list = steps(job);
    const { here, percent: whole } = outlook(list, job.progress, job.laps ?? null, at);
    const percent = job.trying ? Math.floor((Math.max(0, here) / list.length) * 100) : whole;
    return <div ref={box} className={styles.brief}><p className={styles.going} data-bar><b>{percent}%</b> {job.detail}<span className={styles.whole}><span style={{ width: `${percent}%` }} /></span></p></div>;
  }
  if (wrong.length) return <div className={styles.brief}><Tip as="p" className={styles.failed} head={wrong.join("\n")}>{wrong[0]}{wrong.length > 1 && ` 외 ${wrong.length - 1}개`}</Tip></div>;
  if (job.draft) return <div className={styles.brief}><p className={styles.soft}><Needs job={job} /></p></div>;
  const trouble = ["failed", "retry", "late", "disconnected", "space"].includes(job.status) && (job.log[0] && !job.log[0].ok ? job.log[0].message : job.detail);
  if (trouble) return <div className={styles.brief}><p className={styles.failed} title={trouble}>{trouble}</p></div>;
  return (
    <dl className={styles.brief}>
      <div><dt>백업 주기</dt><dd className={styles.rhythm}>{job.enabled ? rhythm(job, true) : "자동 백업 꺼짐"}</dd></div>
      <div><dt>최근 백업</dt><dd>{job.lastSuccess ? time(job.lastSuccess) : "\u00a0"}</dd></div>
      <div><dt>다음 백업</dt><dd>{job.next ? time(job.next) : "\u00a0"}</dd></div>
    </dl>
  );
}

// What a database, a container or Jenkins is saved as.
function wayOf({ type, extras }: Pick<JobView, "type" | "extras">) {
  if (type === "docker" || type === "jenkins") return [type === "docker" ? "볼륨" : "설정", ...EXTRAS[type]!.filter(({ id }) => extras?.includes(id)).map(({ name }) => name)].join(", ");
  return { oracle: "Data Pump 덤프", postgres: "pg_dumpall 덤프", mssql: "데이터베이스마다 백업 파일 하나", mongodb: "mongodump 덤프", mysql: "mysqldump 덤프", mariadb: "mariadb-dump 덤프", redis: "RDB 파일", sqlite: "데이터베이스 파일", teamcity: ["maintainDB 백업", ...EXTRAS.teamcity!.filter(({ id }) => extras?.includes(id)).map(({ name }) => name)].join(", "), elasticsearch: "스냅샷", cassandra: "스냅샷" }[type as string] ?? "";
}

// A cloud, whose it is, and below them the whole way to the folder there. Of a folder in Google Drive only once its names are known.
function SavedIn({ job, place, drive }: { job: JobView; place: Place; drive: Drive }) {
  const way = useWay(job.id, drive.folder, drive), path = drive.s3 || (way && drive.connection === "ok") ? pathOf(filledOf(place), way) : undefined;
  return <><span className={styles.cloud}>{drive.s3 ? cloudName(drive) : "구글 드라이브 API"}</span><wbr /><CloudAccount pc={job.pc} drive={drive} of={placeAccount(job.id, place.id)} />{path && <bdi className={styles.way} data-keep>{wholeOf(path)}</bdi>}</>;
}

// What is set for this backup: a name and a value on every line, no sentences.
function plan(job: JobView): [string, React.ReactNode][] {
  const { method, type } = job;
  const server = serverOf(job);
  const every = rhythm(job);
  const remote = isAway(job);
  const how = method === "sync" ? "동기화"
    : type === "svn" ? (method === "dump" ? "덤프" : "저장소 복사")
    : type === "forgejo" ? "Forgejo 덤프"
    : type === "gitlab" ? "GitLab 백업 파일, 설정, 비밀 키"
    : isHeld(type) ? wayOf(job)
    : type === "gitea" && (method ?? "dump") === "dump" ? "Gitea 덤프"
    : method === "zip" ? "폴더 압축"
    : type === "perforce" && (method ?? "checkpoint") === "checkpoint" ? "퍼포스 체크포인트와 파일"
    : job.drive && !job.drive.files ? "폴더 묶음"
    : "폴더 그대로";
  const long = server && (method === "zip" || (type === "gitea" && (method ?? "dump") === "dump") || (method === "copy" && job.drive && !job.drive.files));
  const off = server ?? offOf(job);
  return [
    ["다음 백업", job.enabled && job.next ? (Date.parse(job.next) <= Date.now() ? "곧 시작" : time(job.next)) : "자동 백업 꺼짐"],
    ["백업 주기", every],
    [remote ? "백업할 서버" : "원본 폴더", remote ? (viaOf(job) === "ssh" ? [job.host, job.container].filter(Boolean).join(" ") : viaOf(job) === "docker" ? `도커 컨테이너 ${job.container}` : "이 PC") : job.source],
    ["중간 저장 폴더", needsTemp(job) && job.tempDir ? job.tempDir : ""],
    ...placesOf(job).map((place): [string, React.ReactNode] => [titleOf(job, place.id) + (place.placeOff && !place.aside ? " (꺼짐)" : ""), place.drive ? <SavedIn job={job} place={place} drive={place.drive} /> : place.dest]),
    ["백업 방식", how],
    ["보관 개수", method === "sync" ? "1개" : `최대 ${job.keep}개`],
    ["삭제된 원본 파일", method !== "sync" ? "" : job.gone === "delete" ? "백업에서도 삭제" : job.gone === "keep" ? "백업에는 유지" : job.drive && !job.drive.s3 ? "드라이브 휴지통에 30일 보관" : `${job.goneDays}일 보관`],
    ["백업 중 서버 정지", off ? (server && !long ? `${off} (마지막 단계)` : off) : type === "folder" ? "" : isHeld(type) ? "없음" : "서비스 이름 미설정"],
  ].filter(([, text]) => text) as [string, React.ReactNode][];
}

function Lines({ job }: { job: JobView }) {
  return <dl className={styles.plan}>{plan(job).map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>;
}

const place = (list: { id: string }[], id?: string | null) => list.findIndex((s) => s.id === id);
const stoppedAt = (job: JobView) => { const list = steps(job); return job.trial ? (job.trial.ok ? -1 : place(list, job.trial.step)) : job.status === "cancelled" ? -1 : place(list, job.stopped); }; // where somebody cancelled is only in the log
const isFirst = (job: JobView) => !job.draft && !job.lastSuccess && !job.stopped && job.status !== "queued";

// What is told and the checkboxes stand in one line: what is told gives way, the text before the time. Only where the checkboxes alone do not fit there are two.
const LEAST = 80; // px that what is told keeps
function useOneLine(row: RefObject<HTMLDivElement | null>) {
  const [cut, setCut] = useState(false), [open, setOpen] = useState(false);
  const look = useRef(() => {
    const { current } = row, views = current?.querySelector<HTMLElement>(`:scope > .${styles.views}`);
    if (!current || !views || !current.clientWidth) return;
    const { paddingLeft, paddingRight, columnGap } = getComputedStyle(current), told = [...current.querySelectorAll<HTMLElement>(":scope > p > span, :scope > time")];
    const boxes = [...views.children].map((one) => one.getBoundingClientRect().width), between = parseFloat(getComputedStyle(views).columnGap);
    const need = boxes.reduce((sum, width) => sum + width, between * (boxes.length - 1)) + (told.length ? LEAST + parseFloat(columnGap) : 0);
    current.toggleAttribute("data-split", need > current.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
    setCut(told.some((one) => one.scrollWidth > one.clientWidth && getComputedStyle(one).overflow === "hidden"));
  });
  useLayoutEffect(() => look.current());
  useEffect(() => {
    const sizes = new ResizeObserver(() => look.current());
    sizes.observe(row.current!);
    return () => sizes.disconnect();
  }, [row]);
  const shown = cut && open;
  return { shown, close: () => setOpen(false), press: cut ? {
    role: "button", "aria-expanded": shown, onClick: () => setOpen(!shown),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!e.repeat) setOpen(!shown); } },
  } : undefined };
}

// The one line of a card where everything is told that there is to tell: only the most important thing at a time.
export function News({ job, hint, hidden }: { job: JobView; hint?: string; hidden: boolean }) {
  const { trial } = job;
  const last = job.log[0];
  const stopped = stoppedAt(job);
  // When a backup or a test begins, what was told goes away; its room stays until that ends, so that the buttons below do not move.
  const row = useRef<HTMLDivElement>(null), tall = useRef(0);
  const { shown, close, press } = useOneLine(row);
  const until = !hint && !job.progress && job.calm && (job.status === "queued" || job.next === job.calm) ? Date.parse(job.calm) : 0;
  const seconds = (t: number) => Math.max(0, Math.ceil((until - t) / 1000));
  // eslint-disable-next-line react-hooks/purity -- stop the countdown at its deadline
  const left = seconds(useClock(row, until > Date.now(), seconds, until));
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
    text = <><b>{booked ? `${left}초 뒤 ${what} 시작` : `${left}초 뒤 백업 시작`}</b> <span className={styles.soft}>{booked ? "예약됨"
      : "누락 백업 자동 실행"}</span></>;
  } else if (job.status === "queued") {
    // It says so at the name.
  } else if (trial?.ok) {
    text = <><b className={styles.ok}>✓ 백업 테스트 통과</b> {trial.message}</>;
    at = trial.at;
  } else if (stopped >= 0) {
    const list = steps(job);
    tone = styles.failed;
    text = <><b>{trial && "백업 테스트: "}{list.length}단계 중 <b>{stepNumber(stopped + 1)}</b> &quot;{list[stopped].name}&quot;에서 멈춤</b> {trial?.message ?? last?.message ?? job.detail}</>;
    at = trial?.at ?? last?.at;
  } else if (trial) { // before its first step
    tone = styles.failed;
    text = <><b>백업 테스트 실패</b> {trial.message}</>;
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
      {text && <p className={tone} role="status"><span {...press} tabIndex={press && 0}>{text}</span></p>}
      {at && <time dateTime={at} {...press}>{time(at)}</time>}
      <Views id={job.id} />
      {shown && <Bubble info frame={row} onClose={close}><p className={tone === styles.failed ? tone : undefined}>{text}</p>{at && <small>{time(at)}</small>}</Bubble>}
    </div>
  );
}

// The steps of this backup, and with "자세히 보기" also what happens, in words.
export default function Progress({ job }: { job: JobView }) {
  const [show] = useShow(job.id);
  const [open, setOpen] = useFold(`order ${job.id}`, true); // the same while it runs: it stays folded then
  if (job.progress) return <Running job={job} now={job.progress} open={open} onOpen={setOpen} />;
  const { trial } = job;
  const stopped = stoppedAt(job);
  const title = show.steps || !show.detail ? "백업 순서" : "자세히";
  return (
    <Fold open={show.steps || (show.detail && !job.draft)}><section data-tour="steps" className={`${styles.order} ${styles.slab} ${band.box}`}>
      <Band name={title} open={open} onOpen={setOpen}><h3>{title}</h3></Band>
      <Fold open={open}><div className={band.steps}>
        <Fold open={show.steps}><Steps list={steps(job)} where={(id) => whereOf(job, id)} detail={show.detail} before={job.laps} at={stopped} stopped={stopped >= 0} trial={!!trial} skipped={trial?.skipped} /></Fold>
        {!job.draft && <Fold open={show.detail}><div className={styles.more}><Lines job={job} /></div></Fold>}
      </div></Fold>
    </section></Fold>
  );
}
