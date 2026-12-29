import { useEffect, useState } from "react";
import { outlook, steps } from "@/lib/steps";
import type { JobView } from "@/lib/types";
import { about } from "./format";
import styles from "./Going.module.css";
import Icon from "./Icon";
import { nameOf } from "./kinds";

// What is backed up right now, on all PCs, in one place: how far each is, and behind them the ones that wait for their turn. A press goes to its card.
// The row is there without any too, so that nothing below it moves when a backup begins or ends.
export default function Going({ jobs, pcOf, onShow }: { jobs: JobView[]; pcOf?: (job: JobView) => string; onShow: (job: JobView) => void }) {
  const [at, setAt] = useState(Date.now);
  const busy = [...jobs.filter((j) => j.status === "running"), ...jobs.filter((j) => j.status === "queued")];
  const runs = busy.length > 0;
  useEffect(() => {
    if (!runs) return;
    const timer = setInterval(() => setAt(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [runs]);
  return (
    <div className={styles.going} data-going>
      <h3><i className={runs ? styles.live : undefined} aria-hidden="true" />진행 중인 백업{runs && <b>{busy.length}</b>}</h3>
      <ul>
        {busy.map((job) => {
          const waits = job.status === "queued" || !job.progress;
          const list = steps(job);
          const seen = waits ? null : outlook(list, job.progress!, job.laps ?? null, at);
          const percent = !seen ? 0 : job.trying ? Math.floor((Math.max(0, seen.here) / list.length) * 100) : seen.percent;
          return (
            <li key={job.id} data-kind={job.type}>
              <button type="button" className={waits ? styles.waits : undefined} onClick={() => onShow(job)}>
                <span className={styles.icon}><Icon type={job.type} /></span>
                <span className={styles.who}><b>{nameOf(job)}</b>{pcOf && <small>{pcOf(job)}</small>}</span>
                <strong>{waits ? "" : `${percent}%`}</strong>
                <span className={styles.what}>{waits ? "차례 기다림" : <>{seen!.here >= 0 && `${seen!.here + 1}/${list.length} `}{job.detail}</>}</span>
                <span className={styles.left}>{seen && !job.trying && seen.left !== null ? about(seen.left) : ""}</span>
                <span className={styles.whole} aria-hidden="true"><i style={{ width: `${percent}%` }} /></span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
