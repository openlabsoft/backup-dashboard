import Tip from "./Tip";
import { language } from "@/i18n";
import { useEffect, useRef, useState } from "react";
import { FIXED } from "@/lib/fixed";
import { placesOf, titleOf } from "@/lib/places";
import { cloudName, fileOf, stepText } from "@/lib/steps";
import type { JobView, LogEntry } from "@/lib/types";
import CardPicker from "./CardPicker";
import { ask } from "./ask";
import { bytes, time, took } from "./format";
import Arrow from "./Arrow";
import Bubble from "./Bubble";
import Fold from "./Fold";
import Icon, { Sign } from "./Icon";
import Popup from "./Popup";
import styles from "./Backups.module.css";
import look from "./Log.module.css";
import { nameOf } from "./kinds";

const ROWS = 3; // on a card, always: the lines without a backup stay empty

// What is told of one line when it is pressed.
export function Line({ job, entry: e }: { job: JobView; entry: LogEntry }) {
  const places = placesOf(job);
  const at = places.map((p) => ({ word: places.length > 1 || job.called?.[p.id] ? titleOf(job, p.id) : "저장 위치", where: p.drive ? [cloudName(p.drive), p.drive.folder].filter(Boolean).join(" ") : p.dest, file: e.names ? e.names[p.id] : fileOf(e.message) }));
  const facts: [string, string | undefined][] = [
    ["결과", WORD[endOf(e)]],
    ["시작 시각", time(e.at)],
    ["끝난 시각", e.durationMs > 0 ? time(new Date(Date.parse(e.at) + e.durationMs).toISOString()) : undefined],
    ["걸린 시간", e.durationMs > 0 ? took(e.durationMs) : undefined],
    ["멈춘 단계", e.step ? `${stepText(e)}${e.stepOf ? ` (${e.stepOf}단계 중)` : ""}` : undefined],
    ["백업 파일", e.ok ? (e.gone ? "삭제됨" : at.find((p) => p.file)?.file) : undefined],
    ["백업 용량", e.size !== undefined ? bytes(e.size) : undefined],
    ...(e.ok && !e.gone ? at.filter((p) => p.file).map((p) => [p.word, p.where] as [string, string]) : []),
    [e.ok || e.cancelled ? "내용" : "이유", e.message],
  ];
  return <dl className={look.told}>{facts.map(([name, value]) => value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

function Rows({ job, when }: { job: JobView; when: (iso: string) => string }) {
  const { log } = job;
  const [picked, pick] = useState<string | null>(null);
  const frame = useRef<HTMLOListElement>(null);
  const told = log.slice(0, ROWS).find((e) => e.at === picked);
  return (
    <>
    <ol ref={frame}>
      {log.slice(0, ROWS).map((entry) => (
        <li key={entry.at} role="button" tabIndex={0} aria-expanded={picked === entry.at} onClick={() => pick(picked === entry.at ? null : entry.at)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(picked === entry.at ? null : entry.at); } }}>
          <span className={`${styles.dot} ${entry.ok ? styles.ok : entry.cancelled ? styles.off : styles.failed}`}>{entry.ok ? "성공" : entry.cancelled ? "취소됨" : "실패"}</span>
          <p title={entry.message}>{entry.step && <b className={styles.failed}>{stepText(entry)}에서 멈춤 </b>}{entry.message}</p>
          <span className={styles.soft}>{[entry.size !== undefined && bytes(entry.size), entry.durationMs > 0 && took(entry.durationMs)].filter(Boolean).join(", ")}</span>
          <time dateTime={entry.at}>{when(entry.at)}</time>
        </li>
      ))}
      {Array.from({ length: Math.max(0, ROWS - log.length) }, (_, i) => <li key={i} aria-hidden="true"><span>{"\u00a0"}</span></li>)}
    </ol>
    {told && <Bubble key={told.at} frame={frame} onClose={() => pick(null)}><Line job={job} entry={told} /></Bubble>}
    </>
  );
}

const clockOf = (iso: string) => new Date(iso).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayOf = (iso: string | number) => new Date(iso).toLocaleDateString(language, { year: "numeric", month: "long", day: "numeric", weekday: "short" });
// Today, yesterday, or the day of the week.
function called(iso: string) {
  const now = new Date(), back = [0, 1].find((n) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n).getTime()) === dayOf(iso));
  return back === undefined ? new Date(iso).toLocaleDateString(language, { weekday: "long" }) : new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-back, "day");
}
const dateOf = (iso: string) => new Date(iso).toLocaleDateString(language, { year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric", month: "long", day: "numeric" });
type End = "ok" | "failed" | "off";
const endOf = (e: LogEntry): End => (e.ok ? "ok" : e.cancelled ? "off" : "failed");
const WORD: Record<End, string> = { ok: "성공", failed: "실패", off: "취소됨" };

const FIRST = FIXED.lines; // lines, before more are asked for
type Listed = LogEntry & { job: JobView };

// All of them, in a popup: of one backup card, or with a choice of them. The days are at the side, and only the one that is chosen is told. Read again when a backup ends while this is open.
function Told({ jobs, title, pcOf, onClose }: { jobs: JobView[]; title: string; pcOf?: (job: JobView) => string; onClose: () => void }) {
  const [log, setLog] = useState<(LogEntry & { of: string })[] | null>(null);
  const [error, setError] = useState("");
  const [day, setDay] = useState("");
  const [of, setOf] = useState("");
  const [most, setMost] = useState(FIRST);
  const [offs, setOffs] = useState(""); // the day of which the cancelled ones are shown
  const newest = jobs.map((job) => `${job.id} ${job.log[0]?.at ?? ""}`).join();
  const now = useRef(jobs);
  useEffect(() => { now.current = jobs; });
  useEffect(() => {
    let left = false;
    // One that cannot be asked, such as on a PC that is off, is told with what is known of it.
    void Promise.all(now.current.map((job) => ask<{ log: LogEntry[] }>(`/api/jobs/${job.id}/log`).then(({ log }) => ({ log, wrong: "" }), (e: Error) => ({ log: job.log, wrong: e.message })).then(({ log, wrong }) => ({ wrong, log: log.map((e) => ({ ...e, of: job.id })) })))).then((all) => {
      if (left) return;
      setLog(all.flatMap((one) => one.log).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)));
      setError(all.find((one) => one.wrong)?.wrong ?? "");
    });
    return () => { left = true; };
  }, [newest]);
  const lines: Listed[] = (log ?? []).flatMap((e) => { const job = jobs.find((j) => j.id === e.of); return job && (!of || of === e.of) ? [{ ...e, job }] : []; });
  const days = [...Map.groupBy(lines, (e) => dayOf(e.at))].map(([key, its]) => ({ key, at: its[0].at, bad: its.filter((e) => endOf(e) === "failed").length, ok: its.filter((e) => e.ok).length, its: its.filter((e) => endOf(e) !== "off"), off: its.filter((e) => endOf(e) === "off") }));
  const chosen = days.find((one) => one.key === day) ?? days[0];
  const many = !!pcOf || jobs.length > 1;
  const name = (e: Listed) => <span className={look.who}><strong>{nameOf(e.job)}</strong>{pcOf && <small>{pcOf(e.job)}</small>}</span>;
  return (
    <Popup broad title={title} sign="log" onClose={onClose}>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {!log && !error && <p className={styles.nothing}>불러오는 중</p>}
      {log?.length === 0 && <p className={styles.nothing}>백업 기록 없음</p>}
      {many && !!log?.length && <label className={look.of}>백업 카드
        <CardPicker value={of} empty="전체" onPick={(next) => { setOf(next); setMost(FIRST); }}
          cards={jobs.map((job) => ({ id: job.id, name: nameOf(job), pc: job.pc, pcName: pcOf?.(job) }))} />
      </label>}
      {!!log?.length && <div className={look.two}>
        <div className={look.days} role="group" aria-label="날짜">
          {days.map((one) => (
            <button key={one.key} type="button" aria-pressed={one === chosen} onClick={() => { setDay(one.key); setMost(FIRST); }}>
              <b>{called(one.at)}</b><small>{dateOf(one.at)}</small>
              <i className={one.bad ? look.failed : look.ok}>{one.bad ? `실패 ${one.bad}` : one.ok || ""}</i>
            </button>
          ))}
        </div>
        <div key={chosen?.key} className={look.day}>
          {chosen && <h3>{chosen.key}</h3>}
          <ol>
            {chosen?.its.slice(0, most).map((e) => (
              <li key={`${e.job.id} ${e.at}`}>
                <time dateTime={e.at}>{clockOf(e.at)}</time>
                <span className={look.icon} data-kind={e.job.type}><Icon type={e.job.type} /></span>
                <div className={look.what}>{many && name(e)}<p className={e.ok ? undefined : look.failed} title={e.message}>{e.step && <b>{stepText(e)}에서 멈춤 </b>}{e.message}</p></div>
                <span className={look.facts}>{e.size !== undefined && <b>{bytes(e.size)}</b>}{e.durationMs > 0 && <small>{took(e.durationMs)}</small>}</span>
                <span className={`${look.end} ${look[endOf(e)]}`}>{WORD[endOf(e)]}</span>
              </li>
            ))}
          </ol>
          {chosen && chosen.its.length > most && <p className={look.more}><button type="button" onClick={() => setMost(most + FIRST)}>{`더보기 (${most}/${chosen.its.length})`}</button></p>}
          {!!chosen?.off.length && <div className={look.off}>
            <button type="button" className={look.turn} aria-expanded={offs === chosen.key} onClick={() => setOffs(offs === chosen.key ? "" : chosen.key)}><span>{`취소 ${chosen.off.length}번`}</span><Arrow open={offs === chosen.key} /></button>
            <Fold open={offs === chosen.key} lazy><ul>{chosen.off.map((e) => <li key={`${e.job.id} ${e.at}`}><time dateTime={e.at}>{clockOf(e.at)}</time>{many ? name(e) : <span>{e.message}</span>}</li>)}</ul></Fold>
          </div>}
        </div>
      </div>}
    </Popup>
  );
}
export const All = ({ job, onClose }: { job: JobView; onClose: () => void }) => <Told jobs={[job]} title={`${nameOf(job)} 백업 기록`} onClose={onClose} />;

// The button for those of all backup cards together.
export function History({ jobs, pcOf }: { jobs: JobView[]; pcOf?: (job: JobView) => string }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  // The backup cards that were backed up in the last month.
  const done = jobs.filter((job) => job.lastSuccess && now - Date.parse(job.lastSuccess) < FIXED.recent).length;
  const latest = jobs.reduce<string | undefined>((best, job) => {
    const at = job.log.find((e) => !e.cancelled)?.at;
    return at && (!best || at > best) ? at : best;
  }, undefined);
  const fresh = latest && dayOf(latest) === dayOf(now) ? latest : undefined;
  return (
    <>
      <button type="button" className={styles.past} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="log" /><span>{`최근 백업 (${done})`}</span>{fresh && <Tip inside head="오늘 백업 있음" at={fresh} data-today="yes">N</Tip>}</button>
      {open && <Told jobs={jobs.filter((job) => !job.draft || job.log.length)} title="최근 백업" pcOf={pcOf} onClose={() => setOpen(false)} />}
    </>
  );
}

// The latest backups on the card.
export default function Log({ job, onAll }: { job: JobView; onAll: () => void }) {
  return (
    <section className={`${styles.log} ${styles.slab}`}>
      <div className={`${styles.head} ${look.open}`}><h3><button type="button" aria-haspopup="dialog" title="백업 기록 모두 보기" onClick={onAll}>백업 기록</button></h3></div>
      <Rows job={job} when={time} />
    </section>
  );
}
