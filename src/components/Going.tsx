import { useClock } from "./visible-clock";
import { TipButton } from "./Tip";
import { buttonState } from "./explain";
import { useMemo, useRef, useState } from "react";
import { language, tr } from "@/i18n";
import { placesOf } from "@/lib/places";
import { cloudName, outlook, steps } from "@/lib/steps";
import { FIXED } from "@/lib/fixed";
import type { Ended } from "@/lib/latest-lines";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import Bubble from "./Bubble";
import { about, bytes, date, time, took } from "./format";
import styles from "./Going.module.css";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { may } from "./me";
import { type Crowd, useVirtual } from "./virtual-line";
import { Edge } from "./Ring";

const MOST = FIXED.going; // of those that run or wait, before the rest are only three dots

// How far one is, in percent. A trial goes by its steps alone.
export function percentOf(job: JobView, at: number) {
  if (job.status !== "running" || !job.progress) return 0;
  const list = steps(job), seen = outlook(list, job.progress, job.laps ?? null, at);
  return job.trying ? Math.floor((Math.max(0, seen.here) / list.length) * 100) : seen.percent;
}
// Only an estimated percentage changes between server events.
export const estimates = (job: JobView) => job.status === "running" && !!job.progress && !job.trying && !!job.laps && !job.progress.total;

export function progressText(job: JobView, at: number) {
  const now = job.progress!;
  const { percent, left } = outlook(steps(job), now, job.laps ?? null, at);
  return [took(at - now.began), !job.trying && percent, !job.trying && !now.stopped && left !== null && about(left)].join();
}

// Current destinations and the last good backup, even while the next one is running.
export function backupFacts(job: JobView, includeLast = true, lastLabel = "마지막 성공"): [string, string][] {
  const locations = placesOf(job).filter((p) => !p.placeOff).map((p) => job.called?.[p.id] || (p.drive ? cloudName(p.drive) : p.dest)).filter(Boolean);
  const facts: [string, string][] = [];
  if (locations.length) facts.push(["저장 위치", locations.join(", ")]);
  if (includeLast && job.lastSuccess) facts.push([lastLabel, [time(job.lastSuccess), job.size != null && bytes(job.size)].filter(Boolean).join("\u2002")]);
  return facts;
}

// What is told of one of them, and what can be done with it from here.
export function About({ job, pc, word }: { job: JobView; pc?: string; word?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const at = useClock(box, job.status === "running" && !!job.progress, (t) => progressText(job, t), (job.progress?.began ?? 0) + 500);
  const [said, setSaid] = useState("");
  const list = steps(job);
  const now = job.status === "running" ? job.progress : null;
  const seen = now && outlook(list, now, job.laps ?? null, at);
  const percent = percentOf(job, at);
  return (
    <div ref={box} className={styles.about} data-kind={job.type} data-keep>
      <header><span><Icon type={job.type} /></span><b>{nameOf(job)}</b>{pc && <small>{pc}</small>}{word && <em className={styles.state} data-state={job.status}>{word}</em>}<strong>{seen ? `${percent}%` : ""}</strong></header>
      <div className={styles.whole}><i style={{ width: `${percent}%` }} /></div>
      <dl>
        <dt>지금 단계</dt><dd>{!seen ? "차례 기다림" : <>{seen.here >= 0 && `${seen.here + 1}/${list.length} `}{job.detail}</>}</dd>
        <dt>걸린 시간</dt><dd>{now ? took(Math.max(0, at - now.began)) : "\u00a0"}</dd>
        <dt>남은 시간</dt><dd>{seen && !job.trying && seen.left !== null ? about(seen.left) : "\u00a0"}</dd>
        {backupFacts(job, true, "최근 백업").map(([key, value]) => <div key={key} className={styles.pair}><dt>{key}</dt><dd>{value}</dd></div>)}
      </dl>
      <footer>
        {job.cancel && may("edit") && <button type="button" {...buttonState(job.cancel === "going" ? "취소 중" : job.status === "queued" ? "차례 기다림" : "백업 중", "busy", job.cancel !== "going")} onClick={() => { setSaid(""); ask(`/api/jobs/${job.id}/cancel`, "POST").catch((e: Error) => setSaid(e.message)); }}><Sign of="stop" />{job.cancel === "going" ? "취소 중" : "취소"}</button>}
        {said && <span>{said}</span>}
      </footer>
    </div>
  );
}

// Those that run and then those that wait, real and virtual ones, and how many there are when not all of them are here.
export function useBusy(jobs: JobView[], crowd?: Crowd) {
  const { cards } = useVirtual(), far = crowd ? cards : undefined, all = [...jobs, ...far?.first ?? []];
  const busy = [...all.filter((j) => j.status === "running"), ...all.filter((j) => j.status === "queued")];
  return { busy, many: busy.length + (far ? far.running + far.queued - far.first.length : 0) };
}

// A thin line that is always there: how many backups run right now, on all PCs, and for each its picture and how far it is: a press tells the rest. Those that wait for their turn are pale.
export default function Going({ jobs, crowd, pcOf, onMore }: { crowd?: Crowd; jobs: JobView[]; pcOf?: (job: JobView) => string; onMore: () => void }) {
  const [picked, pick] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { busy, many } = useBusy(jobs, crowd), shown = busy.slice(0, MOST);
  const told = shown.find((j) => j.id === picked);
  const runs = busy.some((j) => j.status === "running");
  const at = useClock(frame, shown.some(estimates), (t) => shown.map((j) => percentOf(j, t)).join());
  return (
    <div className={styles.going} ref={frame} data-going>
      <div className={styles.group}>
      <span className={styles.count}>{runs && <Edge />}<span>진행 중</span>{many > 0 && <b>{many}</b>}</span>
      {shown.map((job) => {
        const name = [tr(job.status === "queued" ? "차례 기다림" : "백업 중"), nameOf(job), pcOf?.(job)].filter(Boolean).join(", ");
        return <TipButton key={job.id} type="button" data-kind={job.type} className={job.status === "queued" ? styles.waits : undefined} head={name} at={job.progress?.began ? new Date(job.progress.began).toISOString() : undefined} aria-expanded={picked === job.id} onClick={() => pick(picked === job.id ? null : job.id)}><Icon type={job.type} /><em>{`${percentOf(job, at)}%`}</em></TipButton>;
      })}
      {many > MOST && <button type="button" className={styles.rest} title="더보기" aria-label="더보기" onClick={onMore}>…</button>}
      </div>
      {told && <Bubble info key={told.id} frame={frame} onClose={() => pick(null)}><About job={told} pc={pcOf?.(told)} /></Bubble>}
    </div>
  );
}

const near = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
const nightOf = (at: number) => new Date(at).setHours(12, 0, 0, 0);

// Lets a line that is longer than its room be pulled sideways with the mouse. Letting go of it is not a press of what is under it.
function drag(e: React.PointerEvent<HTMLElement>) {
  if (e.pointerType !== "mouse" || e.button) return;
  const strip = e.currentTarget, from = e.clientX, was = strip.scrollLeft;
  let pulled = false;
  const move = (m: PointerEvent) => { pulled ||= Math.abs(m.clientX - from) > 5; if (pulled) strip.scrollLeft = was - (m.clientX - from); };
  const press = (c: MouseEvent) => { if (pulled) { c.stopPropagation(); c.preventDefault(); } };
  const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); setTimeout(() => window.removeEventListener("click", press, true)); };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("click", press, true);
}

// The same for those that are done, day by day, the newest first, in one line that goes on sideways. This is the only place of the schedule that tells how they ended: one that failed has a mark.
export function Done({ ended, now, pcOf, tell }: { ended: { job: JobView; entry: Ended }[]; now: number; pcOf?: (job: JobView) => string; tell: (job: JobView, entry: Ended) => React.ReactNode }) {
  const [picked, pick] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const all = useMemo(() => ended.map(({ job, entry }) => ({ job, entry, ok: entry.ok, at: Date.parse(entry.at), key: `${job.id} ${entry.at}` })), [ended]);
  const days = [...new Set(all.map((one) => nightOf(one.at)))];
  const told = all.find((one) => one.key === picked);
  const today = nightOf(now);
  const dayName = (day: number) => { const ago = Math.round((today - day) / 86_400_000); return ago < 2 ? near.format(-ago, "day") : date(day); };
  return (
    <div className={`${styles.going} ${styles.done}`} ref={frame}>
      <span>최근 완료</span>
      <div className={styles.strip} onPointerDown={drag}>
      {days.map((day) => <div key={day} className={styles.day} role="group" aria-label={dayName(day)}><small>{dayName(day)}</small>{all.filter((one) => nightOf(one.at) === day).map(({ job, ok, key, entry }) => {
        const name = [tr(ok ? "성공" : "실패"), nameOf(job), pcOf?.(job)].filter(Boolean).join(", ");
        return <TipButton key={key} type="button" data-kind={job.type} data-bad={!ok || undefined} head={name} at={entry.at} tone={ok ? "ok" : "failed"} aria-expanded={picked === key} onClick={() => pick(picked === key ? null : key)}><Icon type={job.type} /></TipButton>;
      })}</div>)}
      </div>
      {told && <Bubble info key={told.key} frame={frame} onClose={() => pick(null)}>{tell(told.job, told.entry)}</Bubble>}
    </div>
  );
}
