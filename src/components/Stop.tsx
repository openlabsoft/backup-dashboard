import { useRef, useState } from "react";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { Sign } from "./Icon";
import { me } from "./me";

// Switches the dashboard off. It asks once, where it was pressed.
export default function Stop() {
  const [asks, setAsks] = useState(false);
  const [state, setState] = useState<"" | "going" | "off">("");
  const [wrong, setWrong] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  const start = me.system === "windows" ? "start.bat" : "start.sh";
  function stop() {
    setAsks(false);
    setWrong("");
    setState("going");
    ask("/api/settings/stop", "POST").then(() => setState("off"), (e: Error) => { setState(""); setWrong(e.message); });
  }
  return (
    <div className={styles.group}>
      <div className={styles.heading} ref={frame}>
        <h3>대시보드 중지</h3>
        <button type="button" disabled={!!state} aria-expanded={asks} onClick={() => setAsks(!asks)}><Sign of="stop" />중지</button>
        {asks && (
          <Bubble frame={frame} onClose={() => setAsks(false)}>
            <div className={styles.sure}>
              <b>대시보드 중지</b>
              <p>자동 백업도 멈춤</p>
              <div>
                <button type="button" onClick={() => setAsks(false)}>취소</button>
                <button type="button" className={styles.danger} onClick={stop}>중지</button>
              </div>
            </div>
          </Bubble>
        )}
      </div>
      <p className={wrong ? styles.failed : state === "off" ? styles.ok : styles.soft} role="status">{wrong || (state === "off" ? `중지 완료. 다시 켜기: ${start}` : `다시 켜기: ${start}`)}</p>
    </div>
  );
}
