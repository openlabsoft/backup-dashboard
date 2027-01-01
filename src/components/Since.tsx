import { useRef, type ReactNode } from "react";
import { tr } from "@/i18n";
import type { JobView } from "@/lib/types";
import { since, timestamp } from "./format";
import styles from "./Since.module.css";
import Tip from "./Tip";
import { useClock } from "./visible-clock";

// How long ago a backup of this card last went well. It goes on by itself while the page is open. Where there is little room only the time stays.
// children: what stands behind it. Its place is kept while it is out of sight, and until then this uses it.
export default function Since({ job, children }: { job: JobView; children: ReactNode }) {
  const frame = useRef<HTMLSpanElement>(null), last = Date.parse(job.lastSuccess ?? ""), known = Number.isFinite(last);
  const now = useClock(frame, known, (t) => since(job.lastSuccess, t), last, 60000);
  if (job.draft) return children;
  const time = known ? since(job.lastSuccess, now) : "", [before, after = ""] = tr(known ? `${time} 백업 완료` : "성공한 백업 없음").split(time || "\n"), exact = known ? timestamp(job.lastSuccess!) : "";
  return (
    <span className={styles.room}>
      <span ref={frame} className={styles.since} data-turned={(known && !!before.trim()) || undefined} onPointerEnter={({ currentTarget }) => { currentTarget.title = exact; /* a title given to an element is only read out */ }}>
        <i />
        {known ? <><Tip head="마지막 백업 완료" sub={exact} className={styles.time}>{time}</Tip><span aria-hidden="true">{(before + after).trim()}</span></> : <span>{before}</span>}
      </span>
      {children}
    </span>
  );
}