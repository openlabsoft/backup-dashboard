import { useState } from "react";
import type { TrashView } from "@/lib/types";
import styles from "./Backups.module.css";
import { time } from "./format";
import Icon from "./Icon";
import { nameOf, TYPE_NAME } from "./kinds";
import Popup from "./Popup";
import Steady from "./Steady";

const ALL = "all"; // asked about the whole trash instead of one

// The backups that were removed last. Each can come back as it was.
export default function Trash({ trash, pcOf, onRestore, onErase, onEmpty }: { trash: TrashView[]; pcOf: (one: TrashView) => string; onRestore: (id: string) => Promise<string>; onErase: (id: string) => Promise<string>; onEmpty: () => Promise<string> }) {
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
        <Popup title="휴지통" sign="remove" onClose={close}>
            <p className={styles.soft}>최대 500개까지 보관. 넘으면 가장 오래된 것부터 삭제. 저장된 백업 파일은 유지</p>
            {error && <p className={styles.alert} role="alert">{error}</p>}
            {!trash.length && <p className={styles.nothing}>비어 있음</p>}
            {trash.length > 0 && (
              <div className={`${styles.actions} ${styles.sweep}`}>
                {sure === ALL
                  ? <><b>{trash.length}개 모두 완전히 삭제</b><button type="button" className={styles.danger} onClick={async () => { setSure(""); setError(await onEmpty()); }}>예</button><button type="button" onClick={() => setSure("")}>취소</button></>
                  : <button type="button" onClick={() => setSure(ALL)}>휴지통 비우기</button>}
              </div>
            )}
            <ul className={styles.trash}>
              {trash.map((one) => (
                <li key={one.id}>
                  <span className={styles.icon}><Icon type={one.type} /></span>
                  <div className={styles.name}><b>{nameOf(one)}</b><p className={styles.soft}>{TYPE_NAME[one.type]} · {pcOf(one)} · {time(one.at)}에 삭제</p></div>
                  {/* The same two buttons, so that nothing moves when it asks once more. */}
                  <button type="button" className={sure === one.id ? styles.danger : undefined} onClick={async () => { setSure(""); setError(await (sure === one.id ? onErase : onRestore)(one.id)); }}><Steady of={["되살리기", "정말 지우기"]} now={sure === one.id ? "정말 지우기" : "되살리기"} /></button>
                  <button type="button" className={styles.quiet} onClick={() => setSure(sure === one.id ? "" : one.id)}><Steady of={["완전히 지우기", "취소"]} now={sure === one.id ? "취소" : "완전히 지우기"} /></button>
                </li>
              ))}
            </ul>
        </Popup>
      )}
    </>
  );
}
