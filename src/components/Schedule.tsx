import { useState } from "react";
import { MOST, START } from "@/lib/limits";
import type { Job } from "@/lib/types";
import styles from "./Backups.module.css";
import { most } from "./me";
import Gone from "./Gone";
import { Keeping } from "./Method";
import { Numbered } from "./Part";
import look from "./Part.module.css";
import { partOf } from "./parts";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

export function usePeriod(weekly: boolean, weekdays: number[]) {
  const [repeat, setRepeat] = useState(weekly ? "weekdays" : "days");
  const [picked, setPicked] = useState<number[]>(weekdays);
  function brief(days: string) {
    return repeat === "days" ? (days === "1" ? "매일" : days && `${days}일마다`) : picked.length === 7 ? "매일" : <span key="week" className={look.week}>{[1, 2, 3, 4, 5, 6, 0].filter((d) => picked.includes(d)).map((d) => <i key={d}>{WEEKDAYS[d]}</i>)}</span>;
  }
  return { repeat, setRepeat, picked, setPicked, weekdays, brief };
}

type Fields = ReturnType<typeof usePeriod> & { test?: boolean; days?: number; time: string; children?: React.ReactNode };
export function Period({ test, repeat, setRepeat, weekdays, picked, setPicked, days, time, children }: Fields) {
  return (
    <>
      <div className={styles.across}>
        <label>{test ? "테스트 주기" : "백업 주기"}
          <select name={test ? "drillRepeat" : "repeat"} value={repeat} onChange={(e) => setRepeat(e.target.value)} required>
            <option value="days">며칠마다</option>
            <option value="weekdays">요일</option>
          </select>
        </label>
        <label>{test ? "테스트 시작 시각" : "백업 시작 시각"}<input name={test ? "drillTime" : "time"} type="time" defaultValue={time} /></label>
        {children}
      </div>
      {/* Both are always there, one on the other, so that nothing below moves when the other is chosen. */}
      <div className={styles.either}>
        <label data-off={repeat !== "days"}>주기(일)<input name={test ? "drillDays" : "days"} type="number" min={1} max={test ? MOST.drillDays : MOST.days} defaultValue={days} disabled={repeat !== "days"} /></label>
        <fieldset className={styles.weekdays} data-off={repeat !== "weekdays"} disabled={repeat !== "weekdays"}>
          <legend>요일</legend>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <label key={d}><input type="checkbox" name={test ? "drillWeekdays" : "weekdays"} value={d} defaultChecked={weekdays.includes(d)} onChange={(e) => setPicked(e.target.checked ? [...picked, d] : picked.filter((one) => one !== d))} />{WEEKDAYS[d]}</label>
          ))}
        </fieldset>
      </div>
    </>
  );
}

type Props = { job: Job; untouched: boolean; begun: boolean; sync: boolean; onSync: (on: boolean) => void; drive: boolean };

// The part of the form about when a backup runs, how many are kept, and what happens when one fails.
// untouched: never saved, so it starts with what a new one is offered. The days of the way of repeating that was not chosen stay on offer after that.
export default function Schedule({ job, untouched, begun, sync, onSync, drive }: Props) {
  const weekdays = untouched || !job.weekdays ? START.weekdays : job.weekdays;
  const days = untouched || job.weekdays ? START.days : job.days || undefined;
  const period = usePeriod(untouched || !!job.weekdays, weekdays);
  const [miss, setMiss] = useState(job.wait ? "wait" : "retry");

  return (
    <Numbered lead id={partOf(job, "when")} first={begun} must={begun} title="백업 주기 및 개수" brief={(value) => [
      period.brief(value("days")),
      value("time"),
      !sync && value("keep") && `최대 ${value("keep")}개 보관`,
    ]}>
      {job.method === "sync" && <Keeping one={sync} onOne={onSync} />}
      {sync && <Gone job={job} drive={drive} />}
      <Period {...period} days={days} time={job.time ?? START.time}>
        <label data-off={sync}>백업 파일 최대 보관 개수<input name="keep" type="number" min={1} max={most().keep} defaultValue={untouched ? Math.min(START.keep, most().keep) : job.keep || undefined} /></label>
      </Period>
      <div className={styles.across}>
        <label>실패하거나 못 했을 때
          <select name="miss" value={miss} onChange={(e) => setMiss(e.target.value)}>
            <option value="retry">다시 하기</option>
            <option value="wait">다음 백업</option>
          </select>
        </label>
        <label data-off={miss === "wait"}>재시도 간격(분)<input name="retryMinutes" type="number" min={1} max={MOST.retryMinutes} defaultValue={(job.retryMinutes ?? START.retryMinutes) || undefined} /></label>
      </div>
    </Numbered>
  );
}
