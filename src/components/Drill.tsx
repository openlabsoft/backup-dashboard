import { Period, usePeriod } from "./Schedule";
import { restoreText } from "@/lib/words";
import Guard from "./Guard";
import { useContext, useRef, useState } from "react";
import { MOST, START } from "@/lib/limits";
import type { Job, JobView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import CheckField from "./CheckField";
import { nextOf } from "./drill-date";
import { bytes } from "./format";
import { Live } from "./keep";
import { Numbered } from "./Part";
import { partOf } from "./parts";

const MORE = 5; // times the size of the backup: only told, generous for what is packed tightly or comes from a cloud first. Whether there is enough is measured before each drill.

// The part of the form about the restore drill. It can need a lot of room, so that is said before it is switched on.
export default function Drill({ job, begun }: { job: Job; begun: boolean }) {
  const { drillHome, size, pc, drillNext, drillSkipTested } = job as Partial<JobView>;
  const legacy = !!pc && drillNext === undefined;
  const canSkip = !pc || drillSkipTested !== undefined;
  const [skip, setSkip] = useState(drillSkipTested ?? job.drill?.skipTested !== false);
  const period = usePeriod(!!job.drill?.weekdays, job.drill?.weekdays ?? START.weekdays);
  const days = job.drill?.days || START.drillDays;
  const need = size ? `약 ${bytes(size * MORE)}` : "";
  // It is switched at once, not when the settings are saved: they can still have blanks.
  const live = useContext(Live);
  const is = !!(live ?? job).drill;
  const [wish, setWish] = useState<boolean | null>(null); // until the program tells the same
  const [said, setSaid] = useState("");
  if (wish !== null && wish === is) setWish(null);
  const on = wish ?? is;
  const nextTest = on ? nextOf(live ?? (job as JobView)) : "";
  function setOn(next: boolean) {
    const typed = (name: string) => frame.current!.closest("[data-drill]")!.querySelector<HTMLInputElement>(`[name=${name}]`)?.value;
    setWish(next);
    setSaid("");
    ask(`/api/jobs/${job.id}`, "PUT", next ? { drill: true, drillDays: typed("drillDays"), drillDir: typed("drillDir"), ...(!legacy && { drillTime: typed("drillTime"), drillRepeat: period.repeat, drillWeekdays: period.picked, ...(canSkip && { drillSkipTested: skip }) }) } : { drill: false }).catch((e: Error) => { setWish(null); setSaid(restoreText(e.message)); });
  }
  const [asks, setAsks] = useState(false);
  const frame = useRef<HTMLSpanElement>(null);
  return (
    <Numbered data-drill id={partOf(job, "drill")} first={begun} must={begun} title="복원 테스트"
      brief={(value) => on ? [period.brief(value("drillDays")), value("drillTime")] : []}
      tools={<span ref={frame}>
        <label className={styles.toggle} aria-expanded={asks}><input type="checkbox" role="switch" checked={on} onChange={(e) => (e.target.checked ? setAsks(true) : setOn(false))} />{on ? "켜짐" : "꺼짐"}</label>
        {asks && <Bubble frame={frame} below onClose={() => setAsks(false)}>
          <div className={styles.sure}>
            <b className={styles.drillTitle}>자동 복원 테스트<small>{`(백업 용량의 약 ${MORE}배 필요)`}</small></b>
            {!!size && <p>마지막 백업 용량 <b>{bytes(size)}</b></p>}
            {need && <p>예상 필요 용량 <b>{need}</b></p>}
            <div>
              <button type="button" onClick={() => setAsks(false)}>취소</button>
              <button type="button" className={styles.turn} onClick={() => { setAsks(false); setOn(true); }}>켜기</button>
            </div>
          </div>
        </Bubble>}
      </span>}>
      <input type="hidden" name="drill" value={on ? "yes" : "no"} />
      {said && <p className={styles.failed} role="alert">{said}</p>}
      <div className={styles.drillFacts}>
        <p>예상 필요 용량 <b>{need || "\u00a0"}</b></p>
        {nextTest && <p>다음 테스트 <b>{nextTest}</b></p>}
      </div>
      <Guard reason={!on && "자동 복원 테스트 꺼짐"}>
      {legacy ? <div className={styles.across}>
        <label>테스트 주기(일)<input name="drillDays" type="number" min={1} max={MOST.drillDays} defaultValue={days} /></label>
        <span>그 PC의 프로그램 버전업 필요</span>
      </div> : <Period test {...period} days={days} time={job.drill?.time || START.drillTime} />}
      {canSkip ? <div className={styles.weekdays}>
        <label><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} />이미 테스트한 파일이면 건너뛰기</label>
        <input type="hidden" name="drillSkipTested" value={skip ? "yes" : "no"} />
      </div> : !legacy && <span>그 PC의 프로그램 버전업 필요</span>}
      <div><CheckField name="drillDir" text="테스트 폴더" defaultValue={job.drill?.dir || job.drillDir || drillHome} use="save" /></div></Guard>
    </Numbered>
  );
}
