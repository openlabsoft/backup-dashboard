import { useEffect, useRef } from "react";
import styles from "./Popup.module.css";
import { Sign } from "./Icon";
import form from "./Backups.module.css";

// Every popup looks like this: a coloured band with a picture, the title and the button to close, and below it what it says.
// Only that part scrolls. Closes with Esc or a click beside it too; not beside a wide one, where something may be typed.
export default function Popup({ title, sign, wide, danger, onClose, children }: { title: React.ReactNode; sign: React.ComponentProps<typeof Sign>["of"]; wide?: boolean; danger?: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // The browser marks the first button, which is the one to close: nothing is marked until somebody uses the keyboard.
    if (document.activeElement?.closest("header")) dialog.focus();
  }, []);
  return (
    <dialog ref={ref} tabIndex={-1} className={`${form.popup} ${styles.popup} ${wide ? styles.wide : ""} ${danger ? styles.danger : ""}`} aria-labelledby="popup-title" onClose={(e) => { if (e.target === ref.current) onClose(); }} onPointerDown={(e) => { if (!wide && e.target === ref.current) ref.current?.close(); }}>
      <header className={styles.band}>
        <span className={styles.sign}><Sign of={sign} /></span>
        <h2 id="popup-title">{title}</h2>
        <button type="button" className={styles.close} aria-label="닫기" title="닫기" onClick={() => ref.current?.close()}><Sign of="close" /></button>
      </header>
      <div className={styles.body}><section className={form.form}>{children}</section></div>
    </dialog>
  );
}
