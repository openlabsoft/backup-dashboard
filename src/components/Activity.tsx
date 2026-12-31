import { useClock } from "./visible-clock";
import { restoreText } from "@/lib/words";
import Tip from "./Tip";
import { useEffect, useRef, useState } from "react";
import type { Act, JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { ago, time } from "./format";
import { nameOf } from "./kinds";
import { estimates, percentOf } from "./Going";
import { useVirtual } from "./pretend-state";

function Progress({ job }: { job: JobView }) {
  const box = useRef<HTMLSpanElement>(null);
  const percent = percentOf(job, useClock(box, estimates(job), (t) => percentOf(job, t)));
  return <span ref={box} className={styles.reading}><span className={styles.mini}><span style={{ width: `${percent}%` }} /></span><strong>{percent}%</strong></span>;
}

// One line at the top: the backup that is running, or the last thing that happened. Opens the list of what happened before.
export default function Activity({ jobs, acts, pcName }: { jobs: JobView[]; acts: Act[]; pcName: (job: JobView) => string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [older, setOlder] = useState<Act[]>([]); // read from the program as the list is scrolled down
  const [end, setEnd] = useState(false);
  const reading = useRef(false);
  const { transfers } = useVirtual();
  const history = [...acts, ...older.filter((one) => !acts.some((act) => act.id === one.id))];
  // The server cursor must always identify a real activity.
  const all = transfers.length ? [...transfers.map((t) => t.act), ...history].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : history;

  async function readOn() {
    if (reading.current || end) return;
    reading.current = true;
    try {
      const r = await fetch(`/api/activity?after=${encodeURIComponent(history.at(-1)?.id ?? "")}`);
      if (!r.ok) return;
      const next = await r.json() as { acts: Act[]; more: boolean };
      setOlder((had) => [...had, ...next.acts.filter((one) => !had.some((h) => h.id === one.id))]);
      setEnd(!next.more);
    } catch { /* tried again at the next scroll */ } finally {
      reading.current = false;
    }
  }
  const low = (e: React.UIEvent<HTMLUListElement>) => { const at = e.currentTarget; if (at.scrollHeight - at.scrollTop - at.clientHeight < 200) void readOn(); };

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const running = jobs.find((j) => j.status === "running");
  const last = transfers.length ? all[0] : acts[0];
  const since = last ? Date.parse(last.at) : 0;
  useClock(box, !!last && !running, (t) => ago(since, t), since, 60000);
  const name = running ? nameOf(running) : last?.name;
  const what = running ? running.detail : restoreText(last?.text ?? "활동 없음");
  const pc = running && pcName(running);
  return (
    <div className={styles.recent} ref={box}>
      <button type="button" className={styles.activity} data-running={running ? true : undefined} aria-expanded={open} onClick={() => { if (!open) { setOlder([]); setEnd(false); } setOpen(!open); }}>
        {running ? <>
          <span className={styles.lit}>백업 중</span>
          <span className={styles.details}>
            <span className={styles.identity}><b>{name}</b>{pc && <span>[<bdi>{pc}</bdi>]</span>}</span>
            <span className={styles.what}>{what}</span>
          </span>
          <Progress job={running} />
        </> : <>
          <span className={last ? styles[last.tone] : styles.off}>최근 활동</span>
          {name && <b>{name}</b>}
          <span key={last?.id} className={`${styles.what} ${styles.fresh}`}>{what}</span>
          {last && <span className={styles.when}>{ago(Date.parse(last.at))}</span>}
        </>}
      </button>
      {open && (
        <ul className={styles.acts} onScroll={low}>
          {!all.length && <li>활동 없음</li>}
          {all.map((act) => (
            <li key={act.id}>
              <Tip head={restoreText(act.text) || act.name} at={act.at} tone={act.tone} className={`${styles.dot} ${styles[act.tone]}`} />
              <p><b>{act.name}</b>{restoreText(act.text)}{act.by !== undefined && <small className={styles.by}>{act.by || "자동"}</small>}</p>
              <time dateTime={act.at}>{time(act.at)}</time>
            </li>
          ))}
          <li className={styles.year}>최근 1년까지 보관됨</li>
        </ul>
      )}
    </div>
  );
}
