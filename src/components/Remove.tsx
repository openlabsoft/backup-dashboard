import { block } from "./explain";
import { useEffect, useRef, useState } from "react";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { Sign } from "./Icon";

// The button that deletes a backup. It asks once, right where it was pressed, before the backup goes to the trash, from where it can come back.
export default function Remove({ name, disabled, onRemove }: { name: string; disabled: boolean; onRemove: () => void }) {
  const [asks, setAsks] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (asks) no.current?.focus(); }, [asks]);
  return (
    <div ref={frame} className={styles.away}>
      <button type="button" className={styles.remove} {...block(disabled && "백업 중에는 삭제 불가")} title={disabled ? "백업 중에는 삭제 불가" : undefined} aria-expanded={asks} onClick={() => setAsks(!asks)}><Sign of="remove" />삭제</button>
      {asks && (
        <Bubble frame={frame} onClose={() => setAsks(false)}>
          <div className={styles.sure}>
            <b>{`"${name}" 백업 카드 삭제`}</b>
            <div>
              <button ref={no} type="button" onClick={() => setAsks(false)}>취소</button>
              <button type="button" className={styles.danger} {...block(disabled && "백업 중에는 삭제 불가")} onClick={() => { setAsks(false); onRemove(); }}>삭제</button>
            </div>
          </div>
        </Bubble>
      )}
    </div>
  );
}
