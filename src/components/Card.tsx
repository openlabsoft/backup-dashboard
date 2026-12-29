import type { JobStatus, JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { type Checked, CheckMark } from "./Checkup";
import { language } from "@/i18n";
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

const day = (iso: string) => new Date(iso).toLocaleDateString(language, { month: language === "ko" ? "long" : "short", day: "numeric" });

// How the last one went, with its day. One that was cancelled does not count: then it is the one before that worked.
function last(job: JobView, short: boolean): { text: string; tone: string } {
  const { status, lastSuccess } = job;
  if ((status === "ok" || status === "cancelled") && lastSuccess) return { text: short ? "성공" : `마지막 백업 ${day(lastSuccess)} 성공`, tone: styles.ok };
  const failed = (status === "failed" || status === "retry") && !short && job.log.find((e) => !e.ok && !e.cancelled);
  if (failed) return { text: status === "retry" ? `마지막 백업 ${day(failed.at)} 실패, 곧 다시 합니다` : `마지막 백업 ${day(failed.at)} 실패`, tone: styles.failed };
  return STATUS[status];
}

// How the backups stand, in one line right under the buttons.
export function Info({ job }: { job: JobView }) {
  const info: [string, string | false | null][] = [
    ["마지막 성공", job.lastSuccess && time(job.lastSuccess)],
    ["다음 백업", job.next && time(job.next)],
    ["보관 중", job.count !== null && `${job.count}개`],
    ["마지막 백업할 용량", job.size !== null && bytes(job.size)],
    ["걸린 시간", job.durationMs !== null && took(job.durationMs)],
  ];
  return (
    <dl className={styles.info} data-keep>
      {info.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className={value ? undefined : styles.none}>{value || "아직 없음"}</dd></div>)}
    </dl>
  );
}

export function Heading({ job, checked, short }: { job: JobView; checked?: Checked; short: boolean }) {
  // A wrong setting comes before how the last backup went.
  const wrong = !!checked?.problems?.length && job.status !== "running" && job.status !== "queued";
  const shown = last(job, short);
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
      {/* A draft says so with the mark on its corner. */}
      {!job.draft && <p className={`${styles.pill} ${wrong ? styles.failed : shown.tone}`}>{wrong ? "설정 잘못됨" : job.trying && job.status === "running" ? "시험 중" : job.status === "queued" && job.calm ? "예약됨" : shown.text}</p>}
      {!job.draft && !short && <CheckMark checked={checked} />}
    </>
  );
}

// Without settings it cannot be switched on: pressing it says why.
export function Switch({ job, busy, onChange, onDraft }: { job: JobView; busy: boolean; onChange: (enabled: boolean) => void; onDraft: () => void }) {
  return (
    <label className={styles.toggle}>
      <input type="checkbox" role="switch" checked={job.enabled} aria-disabled={job.draft} disabled={busy} onChange={(e) => (job.draft ? onDraft() : onChange(e.target.checked))} />
      자동 백업 {job.enabled ? "켜짐" : "꺼짐"}
    </label>
  );
}
