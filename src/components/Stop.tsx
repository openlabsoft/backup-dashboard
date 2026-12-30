import { block } from "./explain";
import { useRef, useState } from "react";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { Sign } from "./Icon";

// Switches the dashboard off. It asks once, where it was pressed.
export default function Stop() {
  const [asks, setAsks] = useState(false);
  const [state, setState] = useState<"" | "going" | "off">("");
  const [wrong, setWrong] = useState("");
  const frame = useRef<HTMLDivElement>(null);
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
        <button type="button" {...block(state === "going" ? "중지 중" : state === "off" && "중지 완료", state === "going")} aria-expanded={asks} onClick={() => setAsks(!asks)}><Sign of="stop" />중지</button>
        {asks && (
          <Bubble frame={frame} onClose={() => setAsks(false)}>
            <div className={styles.sure}>
              <b>대시보드 중지</b>
              <div>
                <button type="button" onClick={() => setAsks(false)}>취소</button>
                <button type="button" className={styles.danger} onClick={stop}>중지</button>
              </div>
            </div>
          </Bubble>
        )}
      </div>
      {(wrong || state) && <p className={wrong ? styles.failed : styles.ok} role="status">{wrong || (state === "off" ? "중지 완료" : "중지 중")}</p>}
    </div>
  );
}
