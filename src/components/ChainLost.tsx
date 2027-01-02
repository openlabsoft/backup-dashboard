import { useEffect, useState } from "react";
import { chained, isChanged } from "@/lib/chain";
import type { ChainView } from "@/lib/chain-read";
import { isMany, titleOf } from "@/lib/places";
import type { JobView } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { time } from "./format";
import { Caution } from "./Wrong";

const FEW = 3;
// A backup that holds only what changed needs earlier ones. When one of those is gone or broken: which days cannot be restored, and up to when it can be done.
export default function ChainLost({ job }: { job: JobView }) {
  const [view, setView] = useState<ChainView>();
  const has = !job.id.startsWith(OURS) && (chained(job) || job.log.some((e) => isChanged(e.message.split(" ")[0])));
  const when = [job.log[0]?.at, job.count, JSON.stringify(job.counts), job.drilled?.at].join(" ");
  useEffect(() => {
    if (!has) return;
    let left = false;
    ask<ChainView>(`/api/jobs/${job.id}/chain`, "GET", undefined, job.pc).then((found) => { if (!left) setView(found); }, () => { /* an older version, or a place that is away: the card says that itself */ });
    return () => { left = true; };
  }, [has, job.id, job.pc, when]);
  const bad = has ? view?.places.filter((p) => p.lost.length) ?? [] : [];
  return bad.map(({ id, lost, missing, last }) => (
    <section key={id} className={`${styles.caution} ${styles.odd}`} role="status">
      <Caution />
      <div>
        <b>복원할 수 없는 백업 있음{isMany(job) && ` (${titleOf(job, id)})`}</b>
        <dl>
          <div><dt>복원 가능한 가장 최근</dt><dd>{last ? time(last) : "없음"}</dd></div>
          <div><dt>복원 불가</dt><dd data-mark>{lost.slice(0, FEW).map(({ at }) => time(at)).join(", ")}{lost.length > FEW && ` 등 ${lost.length}개`}</dd></div>
          <div><dt>없거나 깨진 파일</dt><dd dir="auto">{missing.slice(0, FEW).join(", ")}</dd></div>
        </dl>
      </div>
    </section>
  ));
}
