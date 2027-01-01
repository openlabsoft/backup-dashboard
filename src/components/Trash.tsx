import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TrashView } from "@/lib/types";
import styles from "./Backups.module.css";
import { time } from "./format";
import Icon from "./Icon";
import Line from "./Line";
import { nameOf, TYPE_NAME } from "./kinds";
import PageNumbers from "./PageNumbers";
import Popup from "./Popup";
import Steady from "./Steady";
import { block } from "./explain";

const PER_PAGE = 15;

// The backups that were removed last. Each can come back as it was.
export default function Trash({ trash, pcOf, onRestore, onErase, onEmpty }: { trash: TrashView[]; pcOf: (one: TrashView) => string; onRestore: (id: string) => Promise<string>; onErase: (id: string) => Promise<string>; onEmpty: () => Promise<string> }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(""); // asked once more before it is gone for good
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Keep the last rows in place while the PCs reply and while the list fades away.
  const [rows, setRows] = useState(trash);
  if (!busy && rows !== trash && (trash.length || !open)) setRows(trash);
  const list = useRef<HTMLUListElement>(null);
  const [page, setPage] = useState(1);
  const pages = Math.ceil(rows.length / PER_PAGE);
  const current = Math.max(1, Math.min(page, pages));
  if (page !== current) setPage(current);
  const sorted = useMemo(() => open ? rows.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)) : [], [open, rows]);
  const start = (current - 1) * PER_PAGE;
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [current]);
  const turn = (next: number) => {
    if (next === current) return;
    setSure("");
    setPage(next);
  };
  async function empty() {
    setSure("");
    setError("");
    setBusy(true);
    try {
      setError(await onEmpty());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const close = () => { setOpen(false); setPage(1); setSure(""); setError(""); };
  return (
    <>
      <button type="button" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9.5 7V4.5h5V7M6 7l1 12.5h10L18 7M10 11v5M14 11v5" /></svg>
        휴지통{trash.length > 0 && ` (${trash.length})`}
      </button>
      {open && (
        <Popup title="휴지통" sign="remove" onClose={close}>
          <div className={`${styles.actions} ${styles.sweep}`}>
            {error && <Line key={error} as="p" className={styles.failed} alert>{error}</Line>}
            <button type="button" {...block(busy ? "진행 중" : !trash.length && "비어 있음", busy)} onClick={empty}>휴지통 비우기</button>
          </div>
          {/* The same height whatever is in it, with the page numbers always in sight, and lower only where the window is. Half an entry at the bottom shows that the list goes on. */}
          <div className={styles.trashPages} data-empty={!busy && !trash.length || undefined} inert={!busy && !trash.length}>
            <ul ref={list} className={styles.trash}>
              {sorted.slice(start, start + PER_PAGE).map((one) => (
                <li key={one.id}>
                  <span className={styles.icon}><Icon type={one.type} /></span>
                  <div className={styles.trashed}><Line as="b">{nameOf(one)}</Line><Line as="p" className={styles.soft}>{`${TYPE_NAME[one.type]}, ${pcOf(one)}, ${time(one.at)}에 삭제`}</Line></div>
                  {/* The same two buttons, so that nothing moves when it asks once more. */}
                  <button type="button" className={sure === one.id ? styles.danger : undefined} onClick={async () => { setSure(""); setError(await (sure === one.id ? onErase : onRestore)(one.id)); }}><Steady of={["되살리기", "정말 지우기"]} now={sure === one.id ? "정말 지우기" : "되살리기"} /></button>
                  <button type="button" className={styles.quiet} onClick={() => setSure(sure === one.id ? "" : one.id)}><Steady of={["완전히 지우기", "취소"]} now={sure === one.id ? "취소" : "완전히 지우기"} /></button>
                </li>
              ))}
            </ul>
            <PageNumbers page={current} pages={pages} onPage={turn} />
          </div>
        </Popup>
      )}
    </>
  );
}
