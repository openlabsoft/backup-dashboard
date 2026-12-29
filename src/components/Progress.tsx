import { useEffect, useState } from "react";
import { cloudName, needsTemp, outlook, offOf, serverOf, steps, whereOf } from "@/lib/steps";
import type { JobView, Progress as Now } from "@/lib/types";
import styles from "./Backups.module.css";
import { language } from "@/i18n";
import { bytes, clock, time, took } from "./format";
import Fold from "./Fold";
import { useShow } from "./show";
import Steps from "./Steps";

const amount = ({ done, total, unit, more }: Now) => {
  const n = (v: number) => (unit === "bytes" ? bytes(v) : `${v.toLocaleString(language)}${unit === "repos" ? "개 저장소" : "개"}`);
  return [done !== undefined && (total === undefined ? done > 0 && n(done) : unit === "bytes" ? `${n(done)} / ${n(total)}` : `${done.toLocaleString(language)} / ${n(total)}`), more].filter(Boolean).join(", ");
};

// About how long is left: exact seconds would only jump about.
const about = (ms: number) => (ms < 60000 ? "1분 안에 끝남" : ms < 3600000 ? `약 ${Math.ceil(ms / 60000)}분 남음` : `약 ${Math.floor(ms / 3600000)}시간 ${Math.floor((ms % 3600000) / 600000) * 10}분 남음`);

// Switches for what the card shows of its steps. They stand with the other switches at the top of the card.
function Views({ id }: { id: string }) {
  const [show, change] = useShow(id);
  return (
    <div className={styles.views}>
      <label className={styles.view}><input type="checkbox" checked={show.steps} onChange={(e) => change({ steps: e.target.checked })} />단계 보기</label>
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
      <p><b>{percent}%</b> {job.detail}{job.trying && <span className={styles.trial}>시험 백업 · 저장하지 않음</span>}</p>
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
export function Brief({ job }: { job: JobView }) {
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
  if (job.draft) return <div className={styles.brief}><p className={styles.soft}>백업하려면 설정을 채워 주세요</p></div>;
  const trouble = ["failed", "retry", "late", "disconnected", "space"].includes(job.status) && (job.log[0] && !job.log[0].ok ? job.log[0].message : job.detail);
  if (trouble) return <div className={styles.brief}><p className={styles.failed} title={trouble}>{trouble}</p></div>;
  return (
    <dl className={styles.brief}>
      <div><dt>마지막 성공</dt><dd>{job.lastSuccess ? time(job.lastSuccess) : "아직 없음"}</dd></div>
      <div><dt>다음 백업</dt><dd>{job.next ? time(job.next) : "아직 없음"}</dd></div>
      <div><dt>마지막 백업할 용량</dt><dd>{job.size === null ? "아직 없음" : bytes(job.size)}</dd></div>
    </dl>
  );
}

const DAYS = "일월화수목금토";

// What will happen, in plain words. Every line comes from the settings.
function plan(job: JobView): [string, React.ReactNode][] {
  const { method, type } = job;
  const server = serverOf(job);
  const at = job.time ? ` ${clock(job.time)}` : "";
  const every = job.weekdays?.length ? (job.weekdays.length === 7 ? `매일${at}` : `매주 ${[...job.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]).join("·")}요일${at}`) : job.days === 1 ? `매일${at}` : `${job.days}일마다${at}`;
  const first = !job.lastSuccess;
  const when = job.enabled && job.next
    ? `${first ? "첫" : "다음"} 백업은 ${Date.parse(job.next) <= Date.now() ? "곧" : `${time(job.next)}에`} 시작합니다. 그 뒤로는 ${every}에 저절로 합니다. 이 PC와 이 프로그램이 켜져 있어야 합니다. 이 프로그램이 켜지고 1분 동안은 서버가 다 켜지기를 기다리느라 시작하지 않습니다.`
    : `자동 백업이 꺼져 있어 저절로 시작하지 않습니다. 켜면 ${every}에 저절로 합니다.`;
  const from = type === "forgejo" || type === "gitlab" ? `${type === "forgejo" ? "Forgejo" : "GitLab"} 서버 (${job.via === "ssh" ? job.host : `도커 컨테이너 ${job.container}`})` : job.source;
  const how = method === "sync" ? "원본과 똑같은 폴더 하나로 맞춥니다. 바뀐 파일만 복사합니다."
    : type === "svn" ? (method === "dump" ? "저장소마다 덤프 파일 하나로 저장합니다." : "저장소를 그대로 복사합니다. 새로 생긴 기록만 복사해서 빠릅니다.")
    : type === "forgejo" ? "압축 파일 하나로 받아 옵니다."
    : type === "gitlab" ? "GitLab이 만든 백업 파일과 설정, 비밀키를 받아 옵니다."
    : type === "gitea" && (method ?? "dump") === "dump" ? "Gitea가 만드는 압축 파일 하나로 저장합니다."
    : method === "zip" ? "폴더 전체를 압축 파일 하나로 저장합니다."
    : type === "perforce" && (method ?? "checkpoint") === "checkpoint" ? "기록 전체(체크포인트)와 파일을 함께 저장합니다."
    : job.drive && !job.drive.files ? "폴더 전체를 압축하지 않은 묶음 파일 하나로 올립니다."
    : job.drive ? "폴더 모양 그대로 올립니다. 바뀐 파일만 올려서 두 번째부터는 빠릅니다."
    : "압축하지 않고 폴더 모양 그대로 복사합니다.";
  const long = server && (method === "zip" || (type === "gitea" && (method ?? "dump") === "dump") || (method === "copy" && job.drive && !job.drive.files));
  return [
    ["언제", when],
    ["무엇을", from],
    ["어디로", job.drive ? <>{job.drive.s3 ? `${cloudName(job.drive)} (${job.drive.folder})` : "구글 드라이브의 저장 폴더"}{needsTemp(job) && <> <span>{`(중간 저장 폴더 ${job.tempDir}에 먼저 만들고, 올린 뒤 지웁니다)`}</span></>}</> : job.dest],
    ["방법", how],
    ["보관", method === "sync" ? (job.gone === "delete" ? "하나만 둡니다. 원본에서 지운 파일은 백업에서도 지웁니다." : job.gone === "keep" ? "하나만 둡니다. 원본에서 지운 파일도 백업에는 남겨 둡니다." : `하나만 둡니다. 원본에서 지운 파일은 ${job.drive && !job.drive.s3 ? "드라이브 휴지통에 30일" : `따로 ${job.goneDays}일`} 동안 둡니다.`) : `최근 ${job.keep}개를 둡니다. 넘으면 가장 오래된 것부터 지웁니다.`],
    ["서버", server ? (long ? `백업 파일을 만드는 동안 ${server}를 껐다가 다시 켭니다. 그동안 쓸 수 없습니다.` : `켜 둔 채로 대부분 복사하고, 마지막에만 ${server}를 잠깐 껐다가 다시 켭니다.`) : offOf(job) ? `백업 파일을 만드는 동안 ${offOf(job)}를 껐다가 다시 켭니다. 그동안 쓸 수 없습니다.` : type === "folder" ? "" : "서비스 이름이 비어 있어서 끄지 않습니다."],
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
  let tone = "", text: React.ReactNode = null, at: string | undefined;
  if (hint) {
    tone = styles.advice;
    text = hint;
  } else if (job.progress) {
    // The box of the running backup says it all.
  } else if (left > 0 && (job.status === "queued" || job.next === job.calm)) { // only when one really begins then
    const booked = job.status === "queued", what = job.trying ? "시험 백업" : "백업";
    tone = styles.running;
    text = <><b>{booked ? `${left}초 뒤에 ${what}을 시작합니다` : `${left}초 뒤에 백업을 시작합니다`}</b> <span className={styles.soft}>{booked ? "예약해 두었습니다. 그만두려면 \"취소\"를 누르세요."
      : "꺼져 있는 동안 놓친 백업입니다. 그냥 두면 됩니다."}</span></>;
  } else if (job.status === "queued") {
    // It says so at the name.
  } else if (trial?.ok) {
    text = <><b className={styles.ok}>✓ 시험 백업 통과</b> {trial.message}</>;
    at = trial.at;
  } else if (stopped >= 0) {
    const list = steps(job);
    tone = styles.failed;
    text = <><b>{trial && "시험 백업: "}{list.length}단계 중 <b>{stopped + 1}단계</b> "{list[stopped].name}"에서 멈췄습니다</b> · {trial?.message ?? last?.message ?? job.detail}</>;
    at = trial?.at ?? last?.at;
  } else if (trial) { // before its first step
    tone = styles.failed;
    text = <><b>시험 백업 실패</b> · {trial.message}</>;
    at = trial.at;
  } else if (isFirst(job) && !job.detail) {
    text = <b>{`설정이 끝났습니다. ${job.next ? `첫 백업은 ${time(job.next)}에 합니다` : "자동 백업은 꺼져 있습니다"}`}</b>;
  } else if (!hidden && job.detail && job.status !== "cancelled") {
    tone = ["failed", "retry", "late", "disconnected", "space"].includes(job.status) ? styles.failed : "";
    text = job.detail;
    at = last?.message === job.detail ? last.at : undefined;
  }
  return (
    <div className={`${styles.row} ${styles.result}`} data-keep>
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
      <div className={styles.head}><h3>{show.steps || !show.detail ? "백업 순서" : "백업 내용"}</h3></div>
      <Fold open={show.steps}><Steps list={steps(job)} where={(id) => whereOf(job, id)} detail={show.detail} before={job.laps} at={stopped} stopped={stopped >= 0} trial={!!trial} skipped={trial?.skipped} /></Fold>
      {!job.draft && <Fold open={show.detail}><div className={styles.more}><Lines job={job} />{isFirst(job) && stopped < 0 && <p className={styles.press}>{job.enabled ? "그냥 두면 됩니다. 바로 한 번 해 보려면 위의 \"지금 백업\"을 누르세요." : "저절로 하게 하려면 위의 \"자동 백업\"을 켜고, 바로 하려면 \"지금 백업\"을 누르세요."} 저장하지 않고 잘 되는지만 보려면 "시험 백업"을 누르세요.</p>}</div></Fold>}
    </section></Fold>
  );
}
