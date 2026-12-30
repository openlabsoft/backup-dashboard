import { restoreText } from "@/lib/words";
import Tip, { TipButton } from "./Tip";
import { buttonState } from "./explain";
import { useRef, useState } from "react";
import { language, tr } from "@/i18n";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import Bubble from "./Bubble";
import { bytes, time, took } from "./format";
import { backupFacts } from "./Going";
import styles from "./Going.module.css";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import More from "./More";
import { may } from "./me";

const DAY = 86_400_000;
const SOME = 60; // in the page at first, and as many more whenever the end of the line is reached
const WORD = { ok: "성공", failed: "실패", skipped: "건너뜀" };

// One that was switched on today has the same N as the button of the recent backups.
const Fresh = ({ job }: { job: JobView }) => (job.drill?.since && new Date(job.drill.since).toDateString() === new Date().toDateString() ? <Tip inside className={styles.fresh} head="오늘 켬" at={job.drill.since}>N</Tip> : null);

export function testPeriod(plan: NonNullable<JobView["drill"]>) {
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  const period = plan.weekdays ? [1, 2, 3, 4, 5, 6, 0].filter((d) => plan.weekdays!.includes(d)).map((d) => tr(days[d])).join(" ") : tr(`${plan.days}일마다`);
  return [plan.weekdays?.length === 7 || (!plan.weekdays && plan.days === 1) ? tr("매일") : period, plan.time].filter(Boolean).join(" ");
}

// When the next one is: it follows a backup, the first one after so many days.
export function nextOf({ drill, drilled, enabled, draft, drillNext }: JobView) {
  if (draft) return "설정을 마친 뒤 첫 백업 뒤";
  if (drill?.time) return drillNext ? time(new Date(drillNext).toISOString()) : "다음 백업 뒤";
  const last = drilled?.regular === undefined ? drilled : drilled.regular; // one that was asked for does not count
  const at = last && last.result !== "failed" ? Date.parse(last.at) + drill!.days * DAY : 0;
  if (!enabled) return "다음 백업 뒤";
  return at > Date.now() ? `${new Date(at).toLocaleDateString(language, { month: "short", day: "numeric" })} 이후 백업 뒤` : "다음 백업 뒤";
}

function Told({ job, pc }: { job: JobView; pc?: string }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const { drill, drilled } = job;
  const rows: [string, string][] = [
    ["지난 테스트", drilled ? `${time(drilled.at)} ${WORD[drilled.result]}` : ""],
    ...(drilled?.result === "ok" ? [["확인한 백업", drilled.file ?? ""], ["풀어 본 파일", `${(drilled.files ?? 0).toLocaleString(language)}개, ${bytes(drilled.size ?? 0)}`], ["걸린 시간", took(drilled.durationMs)]] as [string, string][] : []),
    ...(drilled?.message ? [["이유", restoreText(drilled.message)]] as [string, string][] : []),
    ["다음 테스트", nextOf(job)],
    ["테스트 주기", testPeriod(drill!)],
    ...backupFacts(job),
    ["테스트 폴더", drill!.dir || job.drillHome || ""],
  ];
  return (
    <div className={styles.about} data-kind={job.type}>
      <header><span><Icon type={job.type} /></span><b>{nameOf(job)}</b>{pc && <small>{pc}</small>}<strong>{job.drilling ? `${Math.floor(job.drilling.share * 100)}%` : ""}</strong></header>
      <dl>{rows.map(([name, value]) => <div key={name} className={styles.pair}><dt>{name}</dt><dd>{value || "\u00a0"}</dd></div>)}</dl>
      <footer>
        {may("edit") && <button type="button" {...buttonState(busy && "진행 중", "busy")} onClick={() => { setBusy(true); setSaid(""); ask(`/api/jobs/${job.id}`, "PUT", { drill: false }).catch((e: Error) => { setSaid(restoreText(e.message)); setBusy(false); }); }}><Sign of="stop" />복원 테스트 취소</button>}
        {said && <span>{said}</span>}
      </footer>
    </div>
  );
}

// On the card itself: that its drill is switched on. A press tells more, and lets it be switched off without the settings.
export function Mark({ job }: { job: JobView }) {
  const [open, setOpen] = useState(false);
  const frame = useRef<HTMLSpanElement>(null);
  return (
    <span ref={frame} className={styles.mark}>
      <button type="button" data-bad={job.drilled?.result === "failed" || undefined} aria-expanded={open} onClick={() => setOpen(!open)}>복원 테스트<Fresh job={job} /></button>
      {open && <Bubble info frame={frame} onClose={() => setOpen(false)}><Told job={job} /></Bubble>}
    </span>
  );
}

// The line of the schedule under what is done, there as long as a backup has its restore drill switched on: which ones do, and how the last drill went.
export default function Drills({ jobs, pcOf }: { jobs: JobView[]; pcOf?: (job: JobView) => string }) {
  const [picked, pick] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [most, setMost] = useState(SOME);
  const all = jobs.filter((job) => job.drill);
  const told = all.find((job) => job.id === picked);
  if (!all.length) return null;
  return (
    <div className={`${styles.going} ${styles.drills}`} ref={frame} data-drills>
      <span>복원 테스트</span>
      <b className={styles.on}>켜짐</b>
      <div className={styles.strip}>
        <div className={styles.group}>
          {all.slice(0, most).map((job) => {
            const name = [tr(job.drilling ? "복원 테스트 중" : job.drilled ? WORD[job.drilled.result] : "복원 테스트"), nameOf(job), pcOf?.(job)].filter(Boolean).join(", ");
            return <TipButton key={job.id} type="button" data-kind={job.type} data-bad={(!job.drilling && job.drilled?.result === "failed") || undefined} head={name} at={job.drilling ? job.drilling.at : job.drilled?.at} tone={job.drilling ? undefined : job.drilled?.result} aria-expanded={picked === job.id} onClick={() => pick(picked === job.id ? null : job.id)}><Icon type={job.type} /><em>{job.drilling ? `${Math.floor(job.drilling.share * 100)}%` : job.drilled ? { ok: "✓", failed: "!", skipped: "–" }[job.drilled.result] : ""}</em><Fresh job={job} /></TipButton>;
          })}
          {all.length > most && <More key={most} onMore={() => setMost(most + SOME)} />}
        </div>
      </div>
      {told && <Bubble info key={told.id} frame={frame} onClose={() => pick(null)}><Told job={told} pc={pcOf?.(told)} /></Bubble>}
    </div>
  );
}
