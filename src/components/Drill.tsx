import { useContext, useRef, useState } from "react";
import { FIXED } from "@/lib/fixed";
import { MOST, START } from "@/lib/limits";
import type { Job, JobView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import CheckField from "./CheckField";
import { bytes } from "./format";
import { Live } from "./keep";
import { forPc } from "./me";
import { Numbered } from "./Part";
import { partOf } from "./parts";

const MORE = 5; // times the size of the backup: only told, generous for what is packed tightly or comes from a cloud first. Whether there is enough is measured before each drill.

// The part of the form about the restore drill. It can need a lot of room, so that is said before it is switched on.
export default function Drill({ job, begun }: { job: Job; begun: boolean }) {
  const { drillHome, size } = job as Partial<JobView>;
  const need = size ? `약 ${bytes(size * MORE)}` : "";
  // It is switched at once, not when the settings are saved: they can still have blanks.
  const live = useContext(Live);
  const is = !!(live ?? job).drill;
  const [wish, setWish] = useState<boolean | null>(null); // until the program tells the same
  const [said, setSaid] = useState("");
  if (wish !== null && wish === is) setWish(null);
  const on = wish ?? is;
  function setOn(next: boolean) {
    const typed = (name: string) => frame.current!.closest("[data-drill]")!.querySelector<HTMLInputElement>(`[name=${name}]`)?.value;
    setWish(next);
    setSaid("");
    ask(`/api/jobs/${job.id}`, "PUT", next ? { drill: true, drillDays: typed("drillDays"), drillDir: typed("drillDir") } : { drill: false }).catch((e: Error) => { setWish(null); setSaid(e.message); });
  }
  const [asks, setAsks] = useState(false);
  const frame = useRef<HTMLSpanElement>(null);
  return (
    <Numbered data-drill id={partOf(job, "drill")} first={begun} must={begun} title={<>복원 훈련 <small>{`(훈련 시 용량을 많이 차지할 수 있음. 백업 용량의 약 ${MORE}배 필요)`}</small></>}
      brief={(value) => [on && value("drillDays") && `${value("drillDays")}일마다`]}
      tools={<span ref={frame}>
        <label className={styles.toggle} aria-expanded={asks}><input type="checkbox" role="switch" checked={on} onChange={(e) => (e.target.checked ? setAsks(true) : setOn(false))} />{on ? "켜짐" : "꺼짐"}</label>
        {asks && <Bubble frame={frame} below onClose={() => setAsks(false)}>
          <div className={styles.sure}>
            <b>용량을 아주 많이 쓸 수 있음</b>
            <p>훈련할 때마다 백업 파일 하나를 모두 풀어 봄. 백업이 몇 테라바이트면 빈 용량도 그만큼 필요</p>
            <p>클라우드의 백업은 인터넷으로 모두 내려받음</p>
            {!!size && <p>마지막 백업 용량 <b>{bytes(size)}</b></p>}
            {need && <p>훈련에 필요한 예상 여분 용량 <b>{need}</b></p>}
            <div>
              <button type="button" onClick={() => setAsks(false)}>취소</button>
              <button type="button" className={styles.turn} onClick={() => { setAsks(false); setOn(true); }}>켜기</button>
            </div>
          </div>
        </Bubble>}
      </span>}>
      <input type="hidden" name="drill" value={on ? "yes" : "no"} />
      {said && <p className={styles.failed} role="alert">{said}</p>}
      <p className={styles.soft}>최신 백업 파일을 훈련 폴더에 풀어 보고 확인한 뒤 바로 삭제. 원본에는 복원하지 않음</p>
      <p className={styles.soft}>한 번에 하나씩만 진행. 여러 백업의 훈련은 차례로 함</p>
      <p>훈련에 필요한 예상 여분 용량 <b>{need || "\u00a0"}</b></p>
      <div className={styles.across} inert={!on} data-dim={!on}>
        <label>{`며칠마다 (일, 1~${MOST.drillDays})`}<input name="drillDays" type="number" min={1} max={MOST.drillDays} defaultValue={job.drill?.days ?? START.drillDays} /></label>
      </div>
      <div inert={!on} data-dim={!on}><CheckField name="drillDir" text="훈련 폴더" example={forPc("예: D:\\복원훈련", "예: /var/tmp/restore-drill")} defaultValue={job.drill?.dir || drillHome} use="save" /></div>
      <p className={styles.soft}>{`정한 날수가 지난 뒤 첫 백업이 끝나면 이어서 시작. 빈 용량이 풀린 크기보다 ${Math.round(FIXED.spare * 100)}% 넘게 남지 않으면 건너뜀`}</p>
    </Numbered>
  );
}
