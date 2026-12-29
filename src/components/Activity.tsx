import { useEffect, useRef, useState } from "react";
import type { Act, JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { ago, time } from "./format";
import { TYPE_NAME } from "./JobForm";

const show = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "center", behavior: "smooth" });

// One line at the top: the backup that is running, or the last thing that happened. Opens the list of what happened before.
export default function Activity({ jobs, acts }: { jobs: JobView[]; acts: Act[] }) {
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const box = useRef<HTMLDivElement>(null);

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
  const name = running ? running.name || TYPE_NAME[running.type] : last?.name;
  const what = running ? `백업 중 · ${running.detail}` : last?.text ?? "아직 활동이 없습니다.";
  const tone = running ? `${styles.running} ${styles.busy}` : last ? styles[last.tone] : styles.off;
  return (
    <div className={styles.recent} ref={box}>
      <button type="button" className={styles.activity} title={what} aria-expanded={open} disabled={!last} onClick={() => setOpen(!open)}>
        <span className={tone}>최근 활동</span>
        {name && <b>{name}</b>}
        <span key={running?.id ?? last?.id} className={`${styles.what} ${styles.fresh}`}>{what}</span>
        {(running || last) && <span className={styles.when}>{running ? "지금" : ago(Date.parse(last.at))}</span>}
      </button>
      {open && (
        <ul className={styles.acts}>
          {acts.map((act) => (
            <li key={act.id}>
              <button type="button" disabled={!jobs.some((j) => j.id === act.job)} onClick={() => { setOpen(false); show(act.job); }}>
                <span className={`${styles.dot} ${styles[act.tone]}`} />
                <p><b>{act.name}</b>{act.text}</p>
                <time dateTime={act.at}>{time(act.at)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
