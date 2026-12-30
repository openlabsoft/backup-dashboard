import type { JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { Heading, Info, Switch } from "./Card";
import { type Checked, Checkup, Faults, Todo } from "./Checkup";
import Eggs from "./Eggs";
import Fold from "./Fold";
import { Sign } from "./Icon";
import list from "./ListBar.module.css";
import { Ends } from "./Keys";
import { nameOf } from "./kinds";
import Log from "./Log";
import { may } from "./me";
import Progress, { Brief, News } from "./Progress";
import Remove from "./Remove";
import { Flow } from "./Ring";
import { useShow } from "./show";
import Steady from "./Steady";
import { trouble } from "./trouble";
import Where, { type Place } from "./Where";

export type Hint = { text: string; draft: boolean }; // something was pressed that did not work; draft: because settings are still empty
export type Telling = "process" | "log" | "restore"; // the popups that a card opens

type Props = {
  job: JobView;
  pc: string;
  online?: boolean; // whether that PC can be reached, when there are several // the name of the PC it is on
  checked?: Checked; // what the test of its settings found
  hint?: Hint;
  form: React.ReactNode; // the open settings
  open: boolean; // they are, and not on their way out
  short: boolean; // only one line
  added: boolean;
  popping: boolean;
  leaving: boolean;
  hidden: boolean; // not looked for just now: it stays in the page, so that open settings keep what was typed
  tick?: { on: boolean; onTick: (on: boolean) => void }; // while several are chosen
  onAct: (method: string, what: string, body?: unknown) => void; // asks the server for something about this backup
  onChecked: (id: string, checked: Checked) => void;
  onSettings: () => void;
  onFold: (pressed: HTMLElement) => void;
  onNeeds: (what: string) => void;
  onPlace: (which: Place, at: string) => void;
  onTell: (what: Telling) => void;
  onRemove: () => void;
};

// The card of one backup.
export default function JobCard({ job, pc, online, checked, hint, form, open, short, added, popping, leaving, hidden, tick, onAct, onChecked, onSettings, onFold, onNeeds, onPlace, onTell, onRemove }: Props) {
  const [show] = useShow(job.id);
  const busy = job.status === "running" || job.status === "queued";
  const problems = busy ? [] : [...new Set([...(job.wrong ?? []), ...(checked?.problems ?? [])])];
  const bad = problems.length > 0;
  const tight = Math.max(0, ...Object.values(job.rooms ?? {}).map((r) => r.short));
  const fresh = job.draft && !job.log.length;
  const card = `${styles.job} ${bad ? styles.wrong : job.draft ? styles.unset : ""} ${trouble(job) ? styles.trouble : ""} ${popping ? styles.pop : ""} ${leaving ? styles.leaving : ""}`;
  const cancel = job.cancel && may("edit") && <button disabled={job.cancel === "going"} onClick={() => onAct("POST", "/cancel")}><Sign of="stop" /><Steady of={["지금 백업", "취소", "취소 중"]} now={job.cancel === "going" ? "취소 중" : "취소"} /></button>;
  return (
    <li id={job.id} data-kind={job.type} className={card} inert={leaving} hidden={hidden}>
      {job.status === "running" && <span className={styles.round} aria-hidden="true" />}
      <div className={styles.badges}>
        {added && <span className={styles.new}>NEW</span>}
        {tight > 0 && <span className={`${styles.new} ${tight === 2 ? styles.bad : styles.need} ${styles.tight}`}>{tight === 2 ? "용량 부족" : "용량 얼마 안 남음"}</span>}
        <Ends job={job} className={`${styles.new} ${styles.need} ${styles.tight}`} />
        {(bad || job.draft) && (may("edit")
          ? <button type="button" className={`${styles.new} ${bad ? styles.bad : styles.need}`} title="설정 열기" onClick={onSettings}>{bad ? "BAD" : "설정 필요"}</button>
          : <span className={`${styles.new} ${bad ? styles.bad : styles.need}`}>{bad ? "BAD" : "설정 필요"}</span>)}
      </div>
      {may("edit") && <Checkup job={job} busy={busy || !online} onChecked={onChecked} />}
      <div className={`${styles.title} ${short ? styles.line : ""} ${job.status === "running" ? styles.lively : ""}`}>
        {job.status === "running" && <Flow />}
        <Heading job={job} pc={pc} online={online} wrong={bad} short={short} tick={tick && <label className={list.tick}><input type="checkbox" aria-label={nameOf(job)} checked={tick.on} onChange={(e) => tick.onTick(e.target.checked)} /></label>} />
        {short && <Brief job={job} wrong={problems} />}
        {short && (cancel || (may("edit") && !job.draft && <button className={styles.once} disabled={busy} onClick={() => onAct("POST", "/run")}><Sign of="run" />지금 백업</button>))}
        {!short && <Switch job={job} off={!may("edit")} onChange={(enabled) => onAct("PUT", "", { enabled })} />}
        {!short && may("edit") && <button data-settings data-tour="settings" disabled={busy && !open} aria-expanded={open} className={(job.draft || bad) && !open ? styles.point : undefined} onClick={(e) => (open ? e.currentTarget.closest("li")!.querySelector<HTMLButtonElement>("[data-close]")!.click() : onSettings())}><Sign of="settings" />설정</button>}
        <button type="button" className={`${styles.quiet} ${styles.spread}`} aria-expanded={!short} aria-label={short ? "펼치기" : "접기"} title={short ? "펼치기" : "접기"} onClick={(e) => onFold(e.currentTarget)}><Sign of="down" /></button>
      </div>
      {!short && <>
      {/* Everything there is to press stands here; what comes below is only to look at. */}
      <div className={styles.corner}>
        <News job={job} hint={hint && (!hint.draft || (job.draft && !open)) ? hint.text : undefined} hidden={job.status === "disconnected" && !!checked?.problems?.length} />
        <div className={styles.row}>
          <Eggs job={job} />
          {/* What starts something, and what only shows something. */}
          <div className={styles.sets}>
            {(cancel || may("edit")) && (
              <div className={styles.set}>
                {cancel || (may("edit") && <button data-tour="run" className={styles.go} disabled={busy} aria-disabled={job.draft} onClick={() => (job.draft ? onNeeds("백업할") : onAct("POST", "/run"))}><Sign of="run" />지금 백업</button>)}
                {may("edit") && <button data-tour="try" disabled={busy} aria-disabled={job.draft} title="저장 없이 단계별 동작만 확인" onClick={() => (job.draft ? onNeeds("테스트할") : onAct("POST", "/try"))}><Sign of="try" />백업 테스트</button>}
              </div>
            )}
            <div className={styles.set}>
              <button aria-haspopup="dialog" onClick={() => onTell("process")}><Sign of="steps" />백업 프로세스</button>
              {!fresh && <button aria-haspopup="dialog" onClick={() => onTell("log")}><Sign of="log" />백업 기록</button>}
              {!fresh && <button aria-haspopup="dialog" onClick={() => onTell("restore")}><Sign of="restore" />복원 방법</button>}
            </div>
          </div>
        </div>
      </div>
      <Info job={job} />
      <Fold open={show.folders}><Where job={job} onOpen={onPlace} /></Fold>
      {bad && <Faults problems={problems} onOpen={open ? undefined : onSettings} />}
      <Progress job={job} />
      {fresh ? <Todo job={job} onOpen={may("edit") ? onSettings : undefined} /> : <Fold open={show.log}><Log job={job} onAll={() => onTell("log")} /></Fold>}
      </>}
      {form && <div className={`${styles.unfold} ${open ? "" : styles.fold}`} hidden={short} inert={!open}><div><div className={styles.settings} data-form>{form}</div></div></div>}
      {!short && may("delete") && <Remove name={nameOf(job)} disabled={busy} onRemove={onRemove} />}
    </li>
  );
}
