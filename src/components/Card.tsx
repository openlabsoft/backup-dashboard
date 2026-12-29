import type { JobStatus, JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { type Checked, CheckMark } from "./Checkup";
import { bytes, time, took } from "./format";
import Icon from "./Icon";
import { TYPE_NAME } from "./JobForm";
import Name from "./Name";

// What stands at the top of a card.
const STATUS: Record<JobStatus, { text: string; tone: string }> = {
  draft: { text: "설정 전", tone: styles.off },
  waiting: { text: "대기 중", tone: styles.running },
  queued: { text: "차례 기다림", tone: styles.running },
  running: { text: "백업 중", tone: `${styles.running} ${styles.busy}` },
  ok: { text: "성공", tone: styles.ok },
  failed: { text: "실패", tone: styles.failed },
  cancelled: { text: "대기 중", tone: styles.running }, // somebody stopped it: nothing is wrong, see last()
  retry: { text: "다시 시도 예정", tone: styles.failed },
  late: { text: "밀림", tone: styles.failed },
  off: { text: "꺼짐", tone: styles.off },
  disconnected: { text: "연결 안 됨", tone: styles.failed },
  space: { text: "공간 부족", tone: styles.failed },
};

// For the one line of the compact view. One that was cancelled does not count: then it is the one before that worked.
const shown = (job: JobView) => ((job.status === "ok" || job.status === "cancelled") && job.lastSuccess ? { text: "성공", tone: styles.ok } : STATUS[job.status]);

// How the backups stand, in one line right under the buttons.
export function Info({ job }: { job: JobView }) {
  const failed = (job.status === "failed" || job.status === "retry") && job.log.find((e) => !e.ok && !e.cancelled);
  const info: [string, string | false | null][] = [
    ["다음 백업", job.next && (job.status === "late" ? `${time(job.next)} (밀림)` : time(job.next))],
    ["보관 중", job.count !== null && (job.keep ? `${job.count}개 (최대 ${job.keep}개)` : `${job.count}개`)],
    ["마지막 백업할 용량", job.size !== null && bytes(job.size)],
    ["걸린 시간", job.durationMs !== null && took(job.durationMs)],
  ];
  return (
    <dl className={styles.info} data-keep>
      <div>
        <dt>마지막 백업</dt>
        <dd className={failed ? styles.failed : job.lastSuccess ? styles.ok : styles.none}>{failed ? `${time(failed.at)} 실패` : job.lastSuccess ? `${time(job.lastSuccess)} 성공` : "아직 없음"}</dd>
        {failed && job.lastSuccess && <dd><small className={styles.soft}>마지막 성공 {time(job.lastSuccess)}</small></dd>}
      </div>
      {info.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className={value ? undefined : styles.none}>{value || "아직 없음"}</dd></div>)}
    </dl>
  );
}

export function Heading({ job, checked, short }: { job: JobView; checked?: Checked; short: boolean }) {
  // A wrong setting comes before how the last backup went.
  const wrong = !!checked?.problems?.length && job.status !== "running" && job.status !== "queued";
  const now = shown(job);
  return (
    <>
      <span className={styles.icon}>
        <Icon type={job.type} />
        {job.status === "running" && <span className={styles.ring} />}
        {(wrong || job.draft) && <span className={styles.warn} aria-hidden="true">!</span>}
      </span>
      <div className={styles.name}>
        <Name job={job} />
        {job.name && job.name !== TYPE_NAME[job.type] && <p className={styles.soft}>{TYPE_NAME[job.type]}</p>}
      </div>
      {/* The open card tells all of this below, in the line of news and right under it. A draft says so with the mark on its corner. */}
      {!job.draft && short && <p className={`${styles.pill} ${wrong ? styles.failed : now.tone}`}>{wrong ? "설정 잘못됨" : job.trying && job.status === "running" ? "시험 중" : job.status === "queued" && job.calm ? "예약됨" : now.text}</p>}
      {!job.draft && !short && <CheckMark checked={checked} />}
    </>
  );
}

// Always there to be pressed, also during a backup or with settings still empty: a backup starts by itself once they are filled in.
export function Switch({ job, off, onChange }: { job: JobView; off: boolean; onChange: (enabled: boolean) => void }) {
  return (
    <label className={styles.toggle}>
      <input type="checkbox" role="switch" checked={job.enabled} disabled={off} onChange={(e) => onChange(e.target.checked)} />
      자동 백업 {job.enabled ? "켜짐" : "꺼짐"}
    </label>
  );
}
