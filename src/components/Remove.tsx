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
      <button type="button" className={styles.remove} disabled={disabled} aria-expanded={asks} onClick={() => setAsks(!asks)}><Sign of="remove" />삭제</button>
      {asks && (
        <Bubble frame={frame} onClose={() => setAsks(false)}>
          <div className={styles.sure}>
            <b>{`"${name}" 백업을 삭제할까요?`}</b>
            <p>휴지통으로 옮깁니다. 저장된 백업 파일은 그대로입니다.</p>
            <div>
              <button ref={no} type="button" onClick={() => setAsks(false)}>아니요</button>
              <button type="button" className={styles.danger} disabled={disabled} onClick={() => { setAsks(false); onRemove(); }}>삭제</button>
            </div>
          </div>
        </Bubble>
      )}
    </div>
  );
}
