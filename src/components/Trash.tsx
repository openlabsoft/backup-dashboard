import { useState } from "react";
import type { TrashView } from "@/lib/types";
import styles from "./Backups.module.css";
import Icon from "./Icon";
import { TYPE_NAME } from "./JobForm";
import Popup from "./Popup";

const DAY = 24 * 60 * 60 * 1000;
const daysLeft = (until: string) => Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / DAY));

// The removed backups of the last month. Each can come back as it was.
export default function Trash({ trash, onRestore, onErase }: { trash: TrashView[]; onRestore: (id: string) => Promise<string>; onErase: (id: string) => Promise<string> }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(""); // asked once more before it is gone for good
  const [error, setError] = useState("");
  const close = () => { setOpen(false); setSure(""); setError(""); };
  return (
    <>
      <button type="button" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9.5 7V4.5h5V7M6 7l1 12.5h10L18 7M10 11v5M14 11v5" /></svg>
        휴지통{trash.length > 0 && ` (${trash.length})`}
      </button>
      {open && (
        <Popup labelledBy="trash-title" onClose={close}>
          <section className={styles.form}>
            <div className={styles.heading}>
              <h2 id="trash-title">휴지통</h2>
              <button type="button" onClick={close}>닫기</button>
            </div>
            <p className={styles.soft}>삭제한 백업은 한 달 동안 여기 있다가 지워집니다. 저장된 백업 파일은 지우지 않습니다.</p>
            {error && <p className={styles.alert} role="alert">{error}</p>}
            {!trash.length && <p className={styles.nothing}>비어 있습니다.</p>}
            <ul className={styles.trash}>
              {trash.map((one) => (
                <li key={one.id}>
                  <span className={styles.icon}><Icon type={one.type} /></span>
                  <div className={styles.name}><b>{one.name || TYPE_NAME[one.type]}</b><p className={styles.soft}>{TYPE_NAME[one.type]} · {daysLeft(one.until)}일 뒤 지워짐</p></div>
                  {sure === one.id
                    ? <><button type="button" className={styles.danger} onClick={async () => { setSure(""); setError(await onErase(one.id)); }}>정말 지우기</button><button type="button" className={styles.quiet} onClick={() => setSure("")}>취소</button></>
                    : <><button type="button" onClick={async () => setError(await onRestore(one.id))}>되살리기</button><button type="button" className={styles.quiet} onClick={() => setSure(one.id)}>완전히 지우기</button></>}
                </li>
              ))}
            </ul>
          </section>
        </Popup>
      )}
    </>
  );
}
