import { useState } from "react";
import type { JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { may } from "./me";
import ReturnedCheck from "./ReturnedCheck";
import { Caution } from "./Wrong";

// A card that came out of the backup of another dashboard: it waits until somebody looked at its folders on this PC.
export default function Returned({ job }: { job: JobView }) {
  const [open, setOpen] = useState(false);
  if (!job.returned) return null;
  return (
    <section className={`${styles.caution} ${styles.odd}`} role="status">
      <Caution />
      <div>
        <b>되살린 카드 확인 필요</b>
        <dl>
          <div><dt>자동 백업</dt><dd data-mark>멈춤</dd></div>
          <div><dt>자동 삭제</dt><dd data-mark>멈춤</dd></div>
          {job.pc && <div><dt>확인하는 곳</dt><dd>그 PC의 대시보드</dd></div>}
        </dl>
      </div>
      {may("admin") && !job.pc && <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}><span>확인하고 켜기</span><small>폴더와 저장소 확인</small></button>}
      {open && <ReturnedCheck only={job.id} onClose={() => setOpen(false)} />}
    </section>
  );
}
