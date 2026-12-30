import Tip from "./Tip";
import { explain } from "./explain";
import { language } from "@/i18n";
import type { JobStatus, JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { Mark } from "./Drills";
import { bytes, time, took } from "./format";
import Icon, { Sign } from "./Icon";
import { TYPE_NAME } from "./kinds";
import Machine from "./Machine";
import Name from "./Name";
import State from "./Online";
import OpenPc from "./OpenPc";
import look from "./Pcs.module.css";
import { Around } from "./Ring";
import Steady from "./Steady";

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
    ["보관 중", job.count !== null && `${job.count}개`],
    ["마지막 백업 용량", job.size !== null && bytes(job.size)],
    ["걸린 시간", job.durationMs !== null && took(job.durationMs)],
  ];
  return (
    <dl className={styles.info} data-keep>
      <div>
        <dt>마지막 백업</dt>
        <dd className={failed ? styles.failed : job.lastSuccess ? styles.ok : styles.none}>{failed ? `${time(failed.at)} 실패` : job.lastSuccess ? `${time(job.lastSuccess)} 성공` : "\u00a0"}</dd>
        {failed && job.lastSuccess && <dd><small className={styles.soft}>마지막 성공 {time(job.lastSuccess)}</small></dd>}
      </div>
      {info.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className={value ? undefined : styles.none}>{value || "\u00a0"}</dd></div>)}
    </dl>
  );
}

// `wrong`: some of its settings are, which comes before how the last backup went.
export function Heading({ job, pc, online, wrong, short }: { job: JobView; pc: string; online?: boolean; wrong: boolean; short: boolean }) {
  const now = shown(job);
  const beside = !short && (language === "en" || language === "de");
  const status = (!job.draft || wrong) && (short || job.status === "running" || job.status === "queued") && <p className={`${styles.pill} ${wrong ? styles.failed : now.tone}`}>{wrong ? "설정 잘못됨" : job.trying && job.status === "running" ? "테스트 중" : job.status === "queued" && job.calm ? "예약됨" : now.text}</p>;
  return (
    <>
      <div className={`${styles.name} ${online === undefined ? "" : styles.wide}`}>
        <div className={`${styles.soft} ${look.line} ${short ? look.tight : ""}`}><span>{TYPE_NAME[job.type]}</span><span className={look.pair}><Machine pc={job.pc} name={pc} className={online === undefined ? look.on : `${look.on} ${look.both}`}><Sign of="pc" /><span data-keep>{pc || "\u00a0"}</span>{online !== undefined && (short ? <Tip inside head={online ? "연결됨" : "연결 끊김"}><State online={online} /></Tip> : <State online={online} />)}</Machine>{job.pc && <OpenPc id={job.pc} name={pc} brief={short} />}</span>{job.drill && <Mark job={job} />}</div>
        <div className={styles.nameRow}>
          <span className={styles.icon}>
            <Icon type={job.type} />
            <Around on={job.status === "running"} />
            {wrong && <Tip head="설정 잘못됨" tone="failed" className={styles.warn}>!</Tip>}
          </span>
          <div className={beside ? styles.caption : undefined}><Name job={job} />{beside && status}</div>
        </div>
      </div>
      {/* The open card tells all of this below, in the line of news and right under it. */}
      {!beside && status}
    </>
  );
}

// Always there to be pressed, also during a backup or with settings still empty: a backup starts by itself once they are filled in.
export function Switch({ job, off, onChange }: { job: JobView; off: boolean; onChange: (enabled: boolean) => void }) {
  return (
    <label className={styles.toggle}>
      <input type="checkbox" role="switch" checked={job.enabled} onChange={(e) => off ? explain(e.currentTarget, "권한 없음") : onChange(e.target.checked)} />
      <Steady of={["자동 백업 켜짐", "자동 백업 꺼짐"]} now={job.enabled ? "자동 백업 켜짐" : "자동 백업 꺼짐"} />
    </label>
  );
}
