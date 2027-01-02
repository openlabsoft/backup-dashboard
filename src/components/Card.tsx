import { placesOf, titleOf } from "@/lib/places";
import Tip from "./Tip";
import { HeadEggs } from "./Eggs";
import { explain } from "./explain";
import { language } from "@/i18n";
import type { JobStatus, JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import Wave from "./Wave";
import wave from "./Wave.module.css";
import { Mark } from "./Drills";
import { every } from "./Every";
import { bytes, time, took } from "./format";
import Icon, { Sign } from "./Icon";
import { TYPE_NAME } from "./kinds";
import type { Lines } from "./Lying";
import Machine from "./Machine";
import Name from "./Name";
import Safety from "./Safety";
import Since from "./Since";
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
  cancelled: { text: "백업 취소", tone: styles.running },
  retry: { text: "다시 시도 예정", tone: styles.failed },
  late: { text: "밀림", tone: styles.failed },
  off: { text: "꺼짐", tone: styles.off },
  disconnected: { text: "연결 안 됨", tone: styles.failed },
  space: { text: "공간 부족", tone: styles.failed },
};

// How the backups stand, in one line right under the buttons.
export function Info({ job }: { job: JobView }) {
  const failed = (job.status === "failed" || job.status === "retry") && job.log.find((e) => !e.ok && !e.cancelled);
  const info: [string, string | false | null][] = [
    ["다음 백업", job.next && (job.status === "late" ? `${time(job.next)} (밀림)` : time(job.next))],
    ["보관 중", job.count !== null && `${job.count}개`],
    ["마지막 백업 용량", job.size !== null && bytes(job.size)],
    ["걸린 시간", job.durationMs !== null && took(job.durationMs)],
  ];
  // Also while the automatic backup is off.
  const often = job.weekdays?.length || !job.weekdays ? every(job.weekdays, job.days) : undefined;
  return (
    <dl className={styles.info} data-keep>
      <div>
        <dt>마지막 백업</dt>
        <dd className={failed ? styles.failed : job.lastSuccess ? styles.ok : styles.none}>{failed ? `${time(failed.at)} 실패` : job.lastSuccess ? `${time(job.lastSuccess)} 성공` : "\u00a0"}</dd>
        {failed && job.lastSuccess && <dd><small className={styles.soft}>마지막 성공 {time(job.lastSuccess)}</small></dd>}
      </div>
      <div><dt>백업 주기</dt><dd className={often ? styles.every : styles.none}>{often ? <>{often}{job.time && <> <span>{job.time}</span></>}</> : "\u00a0"}</dd></div>
      {info.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className={value ? undefined : styles.none}>{value || "\u00a0"}</dd></div>)}
    </dl>
  );
}

// `wrong`: some of its settings are, which comes before how the last backup went.
export function Heading({ job, pc, online, wrong, short, lying, held, onSettings }: { onSettings: () => void; held?: string; job: JobView; pc: string; online?: boolean; wrong: boolean; short: boolean; lying: Lines }) {
  const now = STATUS[job.status];
  const beside = !short && (language === "en" || language === "de");
  const pulse = !wrong && job.status === "running" && !job.trying && job.cancel !== "going";
  const status = (!job.draft || wrong) && (short || job.status === "running" || job.status === "queued" || job.status === "cancelled") && <p className={`${styles.pill} ${wrong ? styles.failed : now.tone}${pulse ? ` ${wave.badge}` : ""}`}>{pulse ? <Wave text={now.text} /> : wrong ? "설정 잘못됨" : job.trying && job.status === "running" ? "테스트 중" : job.status === "queued" && job.calm ? "예약됨" : now.text}</p>;
  return (
    <>
      <div className={`${styles.name} ${online === undefined ? "" : styles.wide}`}>
        <div className={`${styles.soft} ${look.line} ${short && online === undefined ? look.tight : ""}`}><span>{TYPE_NAME[job.type]}</span><span className={look.pair}><Machine pc={job.pc} name={pc} className={online === undefined ? look.on : `${look.on} ${look.both}`}><Sign of="pc" /><span data-keep>{pc || "\u00a0"}</span>{online !== undefined && (short ? <Tip inside className={look.connection} head={online ? "연결됨" : "연결 끊김"}><State online={online} /></Tip> : <State online={online} />)}</Machine>{job.pc && <OpenPc id={job.pc} name={pc} brief={short && online === undefined} />}<Safety job={job} alone={online === undefined} lines={lying} onSettings={onSettings} /></span><Since job={job}><Mark job={job} /></Since>{job.more && placesOf(job).filter((p) => p.placeOff).map((p) => <span key={p.id}>{titleOf(job, p.id)} 꺼짐</span>)}</div>
        <div className={styles.nameRow} data-name-line>
          <span className={styles.icon}>
            <Icon type={job.type} />
            <Around on={job.status === "running"} />
            {wrong && <Tip head="설정 잘못됨" tone="failed" className={styles.warn}>!</Tip>}
          </span>
          <div className={beside ? styles.caption : short ? styles.called : undefined}><Name job={job} />{beside && status}{short && <HeadEggs job={job} lying={lying} held={held} />}</div>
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
