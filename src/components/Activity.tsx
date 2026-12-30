import Tip, { TipButton } from "./Tip";
import { useEffect, useRef, useState } from "react";
import type { Act, JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { ago, time } from "./format";
import { nameOf } from "./kinds";
import { percentOf, useClock } from "./Going";
import { tr } from "@/i18n";

function Progress({ job }: { job: JobView }) {
  const percent = percentOf(job, useClock(true));
  return <span className={styles.reading}><span className={styles.mini}><span style={{ width: `${percent}%` }} /></span><strong>{percent}%</strong></span>;
}

// One line at the top: the backup that is running, or the last thing that happened. Opens the list of what happened before.
export default function Activity({ jobs, acts, pcName }: { jobs: JobView[]; acts: Act[]; pcName: (job: JobView) => string }) {
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const [older, setOlder] = useState<Act[]>([]); // read from the program as the list is scrolled down
  const [end, setEnd] = useState(false);
  const reading = useRef(false);
  const all = [...acts, ...older.filter((one) => !acts.some((act) => act.id === one.id))];

  async function readOn() {
    if (reading.current || end) return;
    reading.current = true;
    try {
      const r = await fetch(`/api/activity?after=${encodeURIComponent(all.at(-1)?.id ?? "")}`);
      if (!r.ok) return;
      const next = await r.json() as { acts: Act[]; more: boolean };
      setOlder((had) => [...had, ...next.acts.filter((one) => !had.some((h) => h.id === one.id))]);
      setEnd(!next.more);
    } catch { /* tried again at the next scroll */ } finally {
      reading.current = false;
    }
  }
  const low = (e: React.UIEvent<HTMLUListElement>) => { const at = e.currentTarget; if (at.scrollHeight - at.scrollTop - at.clientHeight < 200) void readOn(); };

  // "1분 전" gets older by itself.
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);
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
  const last = acts[0];
  const name = running ? nameOf(running) : last?.name;
  const what = running ? running.detail : last?.text ?? "활동 없음";
  const pc = running && pcName(running);
  const title = running ? [tr(name ?? ""), pc && `[${tr(pc)}]`, tr(what)].filter(Boolean).join(" ") : what;
  return (
    <div className={styles.recent} ref={box}>
      <TipButton type="button" className={styles.activity} data-running={running ? true : undefined} head={title} at={running ? running.progress?.began ? new Date(running.progress.began).toISOString() : undefined : last?.at} aria-expanded={open} onClick={() => { if (!open) { setOlder([]); setEnd(false); } setOpen(!open); }}>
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
      </TipButton>
      {open && (
        <ul className={styles.acts} onScroll={low}>
          {!all.length && <li>활동 없음</li>}
          {all.map((act) => (
            <li key={act.id}>
              <Tip head={act.text || act.name} at={act.at} tone={act.tone} className={`${styles.dot} ${styles[act.tone]}`} />
              <p><b>{act.name}</b>{act.text}{act.by !== undefined && <small className={styles.by}>{act.by || "자동"}</small>}</p>
              <time dateTime={act.at}>{time(act.at)}</time>
            </li>
          ))}
          <li className={styles.year}>최근 1년까지 보관됨</li>
        </ul>
      )}
    </div>
  );
}
