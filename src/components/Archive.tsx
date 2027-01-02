import { useId, useState } from "react";
import { EVERY, EVERY_NAME, MOST_KEPT } from "@/lib/archive-plan";
import { chained } from "@/lib/chain";
import type { Archive as Rule, JobView } from "@/lib/types";
import styles from "./Archive.module.css";
import buttons from "./Backups.module.css";
import Dim from "./Dim";
import { time } from "./format";
import part from "./Part.module.css";

const START = 12; // how many stay, before somebody says so

// For one store for copies in the settings: whether a backup of every week, month or year goes there by itself, and how many of these stay.
export function ArchiveFields({ rule }: { rule?: Rule }) {
  const id = useId();
  const [on, setOn] = useState(!!rule), [every, setEvery] = useState(rule?.every ?? "month");
  const [some, setSome] = useState(!!rule?.keep), [keep, setKeep] = useState(String(rule?.keep ?? START));
  const choice = (name: string, label: string, all: [string, string][], now: string, pick: (value: string) => void) => (
    <div className={part.whose} role="radiogroup" aria-label={label}>
      {all.map(([value, text]) => <label key={value}><input type="radio" name={`${name} ${id}`} checked={value === now} onChange={() => pick(value)} />{text}</label>)}
    </div>
  );
  return (
    <div className={styles.archive} data-on={on || undefined}>
      <input type="hidden" name="storeArchive" value={on ? "yes" : "no"} />
      <input type="hidden" name="storeEvery" value={every} />
      <input type="hidden" name="storeKeep" value={some ? keep : ""} />
      <label className={`${buttons.toggle} ${styles.switch}`}><input type="checkbox" role="switch" checked={on} onChange={(e) => setOn(e.target.checked)} /><b>자동 보관</b></label>
      <Dim off={!on} why="자동 보관 꺼짐">
        <div className={styles.rule}>
          <div><span>주기</span>{choice("every", "자동 보관 주기", EVERY.map((one) => [one, EVERY_NAME[one]]), every, (value) => setEvery(value as Rule["every"]))}</div>
          <div><span>보관 개수</span>{choice("keep", "자동 보관 개수", [["all", "계속 보관"], ["some", "최근 것만"]], some ? "some" : "all", (value) => setSome(value === "some"))}
            <label className={styles.count} data-off={!some || undefined}><input type="number" aria-label="최근 몇 개" min={1} max={MOST_KEPT} value={keep} inert={!some} onChange={(e) => setKeep(e.target.value)} onBlur={() => setKeep((now) => String(Math.min(MOST_KEPT, Math.max(1, Math.floor(Number(now)) || START))))} />개</label>
          </div>
        </div>
      </Dim>
    </div>
  );
}

// On the line of that store on the card: the last one that was kept, or why there is none.
export function ArchiveLine({ job, id }: { job: JobView; id: string }) {
  const rule = job.archive?.[id], now = job.archived?.[id];
  if (!rule || !job.archived) return null;
  return (
    <p className={styles.line}>
      <b>자동 보관</b><span>{EVERY_NAME[rule.every]}</span>
      {now?.made && <><span title={now.name}>{`마지막 ${time(now.made)}`}</span><span>{rule.keep ? `${now.count} / ${rule.keep}개` : `${now.count}개`}</span></>}
      {now?.why ? <span className={buttons.failed}>{now.why}</span> : !now?.made && <span>{chained(job) ? "다음 전체 백업부터" : "다음 백업부터"}</span>}
    </p>
  );
}
