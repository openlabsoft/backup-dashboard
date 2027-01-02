import { useContext, useEffect, useRef, useState } from "react";
import { LOCK_MOST, lockNo } from "@/lib/lock-rule";
import { onlyFiles } from "@/lib/steps";
import type { Job, JobView } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import styles from "./Backups.module.css";
import { explain } from "./explain";
import Fold from "./Fold";
import { Sign } from "./Icon";
import { Live } from "./keep";
import look from "./Lock.module.css";
import Steady from "./Steady";
import { MADE } from "./survey";
import { Caution } from "./Wrong";

const field = { type: "password", autoComplete: "new-password", maxLength: LOCK_MOST, spellCheck: false } as const;

// The password for what goes up to a cloud, one for the whole backup. The page is told only whether there is one.
export default function Lock({ job, method, clouds }: { job: Job; method: string; clouds: boolean }) {
  const { lock, locks, pc, cloudStores } = (useContext(Live) ?? job) as JobView;
  const [on, setOn] = useState(!!lock?.on);
  const [changes, setChanges] = useState(false);
  const [typed, setTyped] = useState({ pass: "", again: "" });
  const box = useRef<HTMLElement>(null);
  const whole = onlyFiles({ type: job.type, method: method as Job["method"] });
  const why = !locks ? (pc && !pc.startsWith(OURS) ? "그 PC의 프로그램 버전업 필요" : "가상 카드에서는 사용 불가") : whole ? "압축 파일로 올리는 백업만 가능" : !clouds && !cloudStores?.length ? "클라우드 저장 위치 필요" : "";
  const asks = on && (!lock?.has || changes);
  // Saved with the form still open: what was typed is never shown again.
  useEffect(() => {
    const form = box.current!.closest("form")!, done = () => { setChanges(false); setTyped({ pass: "", again: "" }); };
    form.addEventListener(MADE, done);
    return () => form.removeEventListener(MADE, done);
  }, []);
  const turn = (next: boolean, at: HTMLElement) => {
    if (next && why) return explain(at, why);
    setOn(next);
    setChanges(false);
    setTyped({ pass: "", again: "" });
    if (next && !lock?.has) setTimeout(() => box.current?.querySelector<HTMLInputElement>("[name=lockPass]")?.focus({ preventScroll: true }));
  };
  const wrong = typed.pass && (typed.again || typed.pass.length >= LOCK_MOST || !/^[ -~]*$/.test(typed.pass)) ? lockNo(typed.pass, typed.again || typed.pass) : "";
  const fits = !!typed.again && !wrong;
  return (
    <section ref={box} className={`${styles.extra} ${look.lock}`} data-on={on || undefined}>
      <header>
        <h4><Sign of="lock" /><span>클라우드 백업 암호</span></h4>
        {(lock?.has || on) && <input type="hidden" name="lock" value={on ? "yes" : "no"} />}
        <label className={styles.toggle} data-no={(!on && !!why) || undefined}>
          <input type="checkbox" role="switch" aria-label="클라우드 백업 암호" checked={on} onChange={(e) => turn(!on, e.currentTarget)} />
          <Steady of={["사용", "사용 안 함"]} now={on ? "사용" : "사용 안 함"} />
        </label>
      </header>
      <Fold open={on}>
        <div className={look.inside}>
          {lock?.has && !changes && (
            <div className={look.set}>
              <p><b>암호 설정됨</b><span>새로 올리는 파일부터 암호 적용</span></p>
              <button type="button" className={styles.quiet} onClick={() => setChanges(true)}><Sign of="lock" />암호 바꾸기</button>
            </div>
          )}
          {asks && <>
            <div className={styles.caution} role="note">
              <Caution />
              <div><section>
                <b>암호를 잊으면 아무도 백업을 열 수 없음</b>
                <ul>
                  <li>이 PC가 아닌 곳에도 암호를 적어 두기</li>
                  {lock?.has ? <li>이미 올린 백업은 이전 암호로만 열림</li> : <li>이미 올린 백업은 암호 없이 그대로</li>}
                </ul>
              </section></div>
            </div>
            <div className={look.typed}>
              <label>{lock?.has ? "새 암호" : "암호"}<input name="lockPass" {...field} placeholder="8자 이상, 영어와 숫자, 기호" value={typed.pass} aria-invalid={(!!wrong && !typed.again) || undefined} onChange={(e) => setTyped({ ...typed, pass: e.target.value })} /></label>
              <label>암호 다시 입력<input name="lockAgain" {...field} value={typed.again} aria-invalid={(!!wrong && !!typed.again) || undefined} onChange={(e) => setTyped({ ...typed, again: e.target.value })} /></label>
            </div>
            <div className={look.end}>
              <p role="status" data-wrong-word={!!wrong || undefined}>{wrong || (fits ? "암호가 서로 같음" : "")}</p>
              {changes && <button type="button" className={styles.quiet} onClick={() => { setChanges(false); setTyped({ pass: "", again: "" }); }}>이전 암호 그대로 쓰기</button>}
            </div>
          </>}
        </div>
      </Fold>
    </section>
  );
}