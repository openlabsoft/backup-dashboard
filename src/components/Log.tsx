import { language } from "@/i18n";
import { useEffect, useRef, useState } from "react";
import { FIXED } from "@/lib/fixed";
import { stepText } from "@/lib/steps";
import type { JobView, LogEntry } from "@/lib/types";
import { ask } from "./ask";
import { bytes, time, took } from "./format";
import Icon, { Sign } from "./Icon";
import Popup from "./Popup";
import styles from "./Backups.module.css";
import look from "./Log.module.css";
import { nameOf } from "./kinds";

const ROWS = 3; // on a card, always: the lines without a backup stay empty

function Rows({ log, when }: { log: LogEntry[]; when: (iso: string) => string }) {
  return (
    <ol>
      {log.slice(0, ROWS).map((entry) => (
        <li key={entry.at}>
          <span className={`${styles.dot} ${entry.ok ? styles.ok : entry.cancelled ? styles.off : styles.failed}`}>{entry.ok ? "성공" : entry.cancelled ? "취소됨" : "실패"}</span>
          <p title={entry.message}>{entry.step && <b className={styles.failed}>{stepText(entry)}에서 멈춤 · </b>}{entry.message}</p>
          <span className={styles.soft}>{[entry.size !== undefined && bytes(entry.size), entry.durationMs > 0 && `백업 시간 (${took(entry.durationMs)})`].filter(Boolean).join(", ")}</span>
          <time dateTime={entry.at}>{when(entry.at)}</time>
        </li>
      ))}
      {Array.from({ length: Math.max(0, ROWS - log.length) }, (_, i) => <li key={i} aria-hidden="true"><span>{"\u00a0"}</span></li>)}
    </ol>
  );
}

const clockOf = (iso: string) => new Date(iso).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString(language, { year: "numeric", month: "long", day: "numeric", weekday: "short" });
type End = "ok" | "failed" | "off";
const endOf = (e: LogEntry): End => (e.ok ? "ok" : e.cancelled ? "off" : "failed");
const WORD: Record<End, string> = { ok: "성공", failed: "실패", off: "취소됨" };

const FIRST = FIXED.lines; // lines, before more are asked for
type Line = LogEntry & { job: JobView };

// All of them, in a popup: of one backup card, or with a choice of them. Read again when a backup ends while this is open.
function Told({ jobs, title, pcOf, onClose }: { jobs: JobView[]; title: string; pcOf?: (job: JobView) => string; onClose: () => void }) {
  const [log, setLog] = useState<(LogEntry & { of: string })[] | null>(null);
  const [error, setError] = useState("");
  const [only, setOnly] = useState<End | "all">("all");
  const [of, setOf] = useState("");
  const [most, setMost] = useState(FIRST);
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
  const lines: Line[] = (log ?? []).flatMap((e) => { const job = jobs.find((j) => j.id === e.of); return job && (!of || of === e.of) ? [{ ...e, job }] : []; });
  const ends = (Object.keys(WORD) as End[]).filter((end) => lines.some((e) => endOf(e) === end));
  const all = lines.filter((e) => only === "all" || endOf(e) === only), seen = all.slice(0, most);
  const days = [...new Set(seen.map((e) => dayOf(e.at)))];
  const many = !!pcOf || jobs.length > 1;
  return (
    <Popup title={title} sign="log" onClose={onClose}>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {!log && !error && <p className={styles.nothing}>불러오는 중</p>}
      {log?.length === 0 && <p className={styles.nothing}>백업 기록 없음</p>}
      {many && !!log?.length && <label className={look.of}>백업 카드
        <select value={of} onChange={(e) => { setOf(e.target.value); setOnly("all"); setMost(FIRST); }}>
          <option value="">전체</option>
          {jobs.map((job) => <option key={job.id} value={job.id}>{[nameOf(job), pcOf?.(job)].filter(Boolean).join(" · ")}</option>)}
        </select>
      </label>}
      {log && ends.length > 0 && (
        <div className={look.sums} role="group" aria-label="골라 보기">
          <button type="button" className={look.all} aria-pressed={only === "all"} onClick={() => setOnly("all")}>전체 <b>{lines.length}</b></button>
          {ends.map((end) => <button key={end} type="button" className={look[end]} aria-pressed={only === end} onClick={() => setOnly(only === end ? "all" : end)}>{WORD[end]} <b>{lines.filter((e) => endOf(e) === end).length}</b></button>)}
        </div>
      )}
      <ol className={look.days}>
        {days.map((day) => (
          <li key={day}>
            <h3>{day}</h3>
            <ol>
              {seen.filter((e) => dayOf(e.at) === day).map((e) => (
                <li key={`${e.job.id} ${e.at}`} className={look[endOf(e)]}>
                  <time dateTime={e.at}>{clockOf(e.at)}</time>
                  <span className={look.state}>{WORD[endOf(e)]}</span>
                  <p>{many && <span className={look.who} data-kind={e.job.type}><Icon type={e.job.type} /><strong>{nameOf(e.job)}</strong>{pcOf && <small>{pcOf(e.job)}</small>}</span>}{e.step && <b>{stepText(e)}에서 멈춤 · </b>}{e.message}</p>
                  <div className={look.facts}>{e.size !== undefined && <span>{bytes(e.size)}</span>}{e.durationMs > 0 && <span>{`백업 시간 (${took(e.durationMs)})`}</span>}</div>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
      {all.length > most && <p className={look.more}><button type="button" onClick={() => setMost(most + FIRST)}>{`더보기 (${most}/${all.length})`}</button></p>}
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
  // The backup cards that were backed up in the last day.
  const done = jobs.filter((job) => job.lastSuccess && now - Date.parse(job.lastSuccess) < FIXED.recent).length;
  return (
    <>
      <button type="button" className={styles.past} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="log" />{`최근 백업 (${done})`}</button>
      {open && <Told jobs={jobs.filter((job) => !job.draft || job.log.length)} title="최근 백업" pcOf={pcOf} onClose={() => setOpen(false)} />}
    </>
  );
}

// The latest backups on the card.
export default function Log({ job }: { job: JobView }) {
  return (
    <section className={`${styles.log} ${styles.slab}`}>
      <div className={styles.head}><h3>백업 기록</h3></div>
      <Rows log={job.log} when={time} />
    </section>
  );
}
