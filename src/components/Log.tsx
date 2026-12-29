import { language } from "@/i18n";
import { Sign } from "./Icon";
import { useEffect, useState } from "react";
import { stepText } from "@/lib/steps";
import type { JobView, LogEntry } from "@/lib/types";
import { bytes, time, took } from "./format";
import Popup from "./Popup";
import styles from "./Backups.module.css";

function Rows({ log, when }: { log: LogEntry[]; when: (iso: string) => string }) {
  if (!log.length) return <p className={styles.soft}>아직 백업한 기록이 없습니다.</p>;
  return (
    <ol>
      {log.map((entry) => (
        <li key={entry.at}>
          <span className={`${styles.dot} ${entry.ok ? styles.ok : entry.cancelled ? styles.off : styles.failed}`}>{entry.ok ? "성공" : entry.cancelled ? "취소됨" : "실패"}</span>
          <p title={entry.message}>{entry.step && <b className={styles.failed}>{stepText(entry)}에서 멈춤 · </b>}{entry.message}</p>
          <span className={styles.soft}>{[entry.size !== undefined && bytes(entry.size), entry.durationMs > 0 && took(entry.durationMs)].filter(Boolean).join(", ")}</span>
          <time dateTime={entry.at}>{when(entry.at)}</time>
        </li>
      ))}
    </ol>
  );
}

const fullTime = (iso: string) => new Date(iso).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });

function All({ job, onClose }: { job: JobView; onClose: () => void }) {
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState("");
  const newest = job.log[0]?.at; // read again when a backup ends while this is open
  useEffect(() => {
    fetch(`/api/jobs/${job.id}/log`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error);
        setLog(body.log);
        setError("");
      })
      .catch((e) => setError(e instanceof TypeError ? "프로그램에 연결할 수 없습니다." : (e as Error).message));
  }, [job.id, newest]);
  return (
    <Popup labelledBy="log-title" onClose={onClose}>
      <section className={styles.form}>
        <div className={styles.heading}>
          <h2 id="log-title">전체 백업 로그{log && log.length > 0 && ` (${log.length}개)`}</h2>
          <button type="button" onClick={onClose}>닫기</button>
        </div>
        {error && <p className={styles.alert} role="alert">{error}</p>}
        <div className={styles.log}>{log ? <Rows log={log} when={fullTime} /> : !error && <p className={styles.soft}>불러오는 중</p>}</div>
      </section>
    </Popup>
  );
}

// The latest backups on the card, and a button for all of them. What is inside goes to the right end of the first line.
export default function Log({ job, children }: { job: JobView; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className={styles.log}>
      <div className={styles.head}>
        <h3>백업 로그</h3>
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="log" />전체 로그 보기</button>
        {children}
      </div>
      <Rows log={job.log} when={time} />
      {open && <All job={job} onClose={() => setOpen(false)} />}
    </section>
  );
}
