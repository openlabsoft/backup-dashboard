import { tr } from "@/i18n";
import { buttonState } from "./explain";
import { useEffect, useRef, useState } from "react";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { Sign } from "./Icon";

// The button that deletes a backup. It asks once, right where it was pressed, before the backup goes to the trash, from where it can come back.
export default function Remove({ name, activity, onRemove }: { name: string; activity: string; onRemove: () => void }) {
  const [asks, setAsks] = useState(false);
  const waiting = buttonState(activity && `${tr(activity)} (${tr("백업이 끝난 뒤 가능")})`, "busy");
  const frame = useRef<HTMLDivElement>(null);
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (asks) no.current?.focus(); }, [asks]);
  return (
    <div ref={frame} className={styles.away}>
      <button type="button" className={styles.remove} {...waiting} aria-expanded={asks} onClick={() => setAsks(!asks)}><Sign of="remove" />휴지통</button>
      {asks && (
        <Bubble frame={frame} onClose={() => setAsks(false)}>
          <div className={styles.sure}>
            <b>{`"${name}" 백업 카드를 휴지통으로 이동`}</b>
            <div>
              <button ref={no} type="button" onClick={() => setAsks(false)}>취소</button>
              <button type="button" className={styles.danger} {...waiting} onClick={() => { setAsks(false); onRemove(); }}>휴지통</button>
            </div>
          </div>
        </Bubble>
      )}
    </div>
  );
}
