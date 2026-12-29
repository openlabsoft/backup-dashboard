import { language } from "@/i18n";
import { useEffect, useState } from "react";
import { stepText } from "@/lib/steps";
import type { JobView, LogEntry } from "@/lib/types";
import { ask } from "./ask";
import { bytes, time, took } from "./format";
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

// All of them, in a popup.
export function All({ job, onClose }: { job: JobView; onClose: () => void }) {
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState("");
  const [only, setOnly] = useState<End | "all">("all");
  const newest = job.log[0]?.at; // read again when a backup ends while this is open
  useEffect(() => {
    ask<{ log: LogEntry[] }>(`/api/jobs/${job.id}/log`)
      .then((body) => { setLog(body.log); setError(""); })
      .catch((e: Error) => setError(e.message));
  }, [job.id, newest]);
  const ends = (Object.keys(WORD) as End[]).filter((end) => log?.some((e) => endOf(e) === end));
  const seen = log?.filter((e) => only === "all" || endOf(e) === only) ?? [];
  const days = [...new Set(seen.map((e) => dayOf(e.at)))];
  return (
    <Popup title={`${nameOf(job)} 백업 로그`} sign="log" onClose={onClose}>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {!log && !error && <p className={styles.nothing}>불러오는 중</p>}
      {log?.length === 0 && <p className={styles.nothing}>백업 기록 없음</p>}
      {log && ends.length > 0 && (
        <div className={look.sums} role="group" aria-label="골라 보기">
          <button type="button" className={look.all} aria-pressed={only === "all"} onClick={() => setOnly("all")}>전체 <b>{log.length}</b></button>
          {ends.map((end) => <button key={end} type="button" className={look[end]} aria-pressed={only === end} onClick={() => setOnly(only === end ? "all" : end)}>{WORD[end]} <b>{log.filter((e) => endOf(e) === end).length}</b></button>)}
        </div>
      )}
      <ol className={look.days}>
        {days.map((day) => (
          <li key={day}>
            <h3>{day}</h3>
            <ol>
              {seen.filter((e) => dayOf(e.at) === day).map((e) => (
                <li key={e.at} className={look[endOf(e)]}>
                  <time dateTime={e.at}>{clockOf(e.at)}</time>
                  <span className={look.state}>{WORD[endOf(e)]}</span>
                  <p>{e.step && <b>{stepText(e)}에서 멈춤 · </b>}{e.message}</p>
                  <div className={look.facts}>{e.size !== undefined && <span>{bytes(e.size)}</span>}{e.durationMs > 0 && <span>{`백업 시간 (${took(e.durationMs)})`}</span>}</div>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </Popup>
  );
}

// The latest backups on the card.
export default function Log({ job }: { job: JobView }) {
  return (
    <section className={`${styles.log} ${styles.slab}`}>
      <div className={styles.head}><h3>백업 로그</h3></div>
      <Rows log={job.log} when={time} />
    </section>
  );
}
