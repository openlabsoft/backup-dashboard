import { useEffect, useRef, useState } from "react";
import { outlook, steps } from "@/lib/steps";
import { FIXED } from "@/lib/fixed";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import Bubble from "./Bubble";
import { about, took } from "./format";
import styles from "./Going.module.css";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { may } from "./me";
import Ring from "./Ring";

const MOST = FIXED.going; // of those that run or wait, before the rest are only three dots

// How far one is, in percent. A trial goes by its steps alone.
function percentOf(job: JobView, at: number) {
  if (job.status !== "running" || !job.progress) return 0;
  const list = steps(job), seen = outlook(list, job.progress, job.laps ?? null, at);
  return job.trying ? Math.floor((Math.max(0, seen.here) / list.length) * 100) : seen.percent;
}
function useClock(runs: boolean) {
  const [at, setAt] = useState(Date.now);
  useEffect(() => {
    if (!runs) return;
    const timer = setInterval(() => setAt(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [runs]);
  return at;
}

// What is told of one of them, and what can be done with it from here.
export function About({ job, pc, onShow }: { job: JobView; pc?: string; onShow: () => void }) {
  const at = useClock(true);
  const [said, setSaid] = useState("");
  const list = steps(job);
  const now = job.status === "running" ? job.progress : null;
  const seen = now && outlook(list, now, job.laps ?? null, at);
  const percent = percentOf(job, at);
  return (
    <div className={styles.about} data-kind={job.type} data-keep>
      <header><span><Icon type={job.type} /></span><b>{nameOf(job)}</b>{pc && <small>{pc}</small>}<strong>{seen ? `${percent}%` : ""}</strong></header>
      <div className={styles.whole}><i style={{ width: `${percent}%` }} /></div>
      <dl>
        <dt>지금 단계</dt><dd>{!seen ? "차례 기다림" : <>{seen.here >= 0 && `${seen.here + 1}/${list.length} `}{job.detail}</>}</dd>
        <dt>걸린 시간</dt><dd>{now ? took(Math.max(0, at - now.began)) : "\u00a0"}</dd>
        <dt>남은 시간</dt><dd>{seen && !job.trying && seen.left !== null ? about(seen.left) : "\u00a0"}</dd>
      </dl>
      <footer>
        <button type="button" className={styles.first} onClick={onShow}><Sign of="open" />백업 카드로 이동</button>
        {job.cancel && may("edit") && <button type="button" disabled={job.cancel === "going"} onClick={() => { setSaid(""); ask(`/api/jobs/${job.id}/cancel`, "POST").catch((e: Error) => setSaid(e.message)); }}><Sign of="stop" />{job.cancel === "going" ? "취소 중" : "취소"}</button>}
        {said && <span>{said}</span>}
      </footer>
    </div>
  );
}

// A thin line that is always there: how many backups run right now, on all PCs, and for each its picture and how far it is: a press tells the rest. Those that wait for their turn are pale.
export default function Going({ jobs, pcOf, onShow, onMore }: { jobs: JobView[]; pcOf?: (job: JobView) => string; onShow: (job: JobView) => void; onMore: () => void }) {
  const [picked, pick] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const busy = [...jobs.filter((j) => j.status === "running"), ...jobs.filter((j) => j.status === "queued")];
  const shown = busy.slice(0, MOST);
  const told = shown.find((j) => j.id === picked);
  const runs = busy.some((j) => j.status === "running");
  const at = useClock(runs);
  return (
    <div className={styles.going} ref={frame} data-going>
      <div className={styles.group}>
      <span className={styles.count}>{runs && <Ring />}<span>진행 중</span>{busy.length > 0 && <b>{busy.length}</b>}</span>
      {shown.map((job) => {
        const name = [nameOf(job), pcOf?.(job)].filter(Boolean).join(" · ");
        return <button key={job.id} type="button" data-kind={job.type} className={job.status === "queued" ? styles.waits : undefined} title={name} aria-label={name} aria-expanded={picked === job.id} onClick={() => pick(picked === job.id ? null : job.id)}><Icon type={job.type} /><em>{`${percentOf(job, at)}%`}</em></button>;
      })}
      {busy.length > MOST && <button type="button" className={styles.rest} title="더보기" aria-label="더보기" onClick={onMore}>…</button>}
      </div>
      {told && <Bubble key={told.id} frame={frame} onClose={() => pick(null)}><About job={told} pc={pcOf?.(told)} onShow={() => { pick(null); onShow(told); }} /></Bubble>}
    </div>
  );
}
