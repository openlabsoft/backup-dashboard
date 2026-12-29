import { useState } from "react";
import Popup from "./Popup";
import styles from "./Backups.module.css";

const WORD = "삭제";

// Asks for the word to be typed before an entry goes to the trash.
export default function Remove({ name, onClose, onRemove }: { name: string; onClose: () => void; onRemove: () => void }) {
  const [typed, setTyped] = useState("");
  const ready = typed.trim() === WORD;
  return (
    <Popup labelledBy="remove-title" onClose={onClose}>
      <section className={styles.form}>
        <h2 id="remove-title">&quot;{name}&quot; 백업을 삭제할까요?</h2>
        <form onSubmit={(e) => { e.preventDefault(); if (ready) onRemove(); }}>
          <p>휴지통으로 옮겨지고, 한 달 안에는 설정과 로그까지 그대로 되살릴 수 있습니다. 이미 저장된 백업 파일은 지우지 않습니다.</p>
          <label>삭제하려면 &quot;{WORD}&quot;를 입력하세요.<input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus /></label>
          <div className={styles.actions}>
            <button type="submit" className={styles.danger} disabled={!ready}>삭제</button>
            <button type="button" className={styles.quiet} onClick={onClose}>취소</button>
          </div>
        </form>
      </section>
    </Popup>
  );
}
