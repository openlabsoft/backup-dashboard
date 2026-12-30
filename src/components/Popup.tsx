import { useEffect, useRef } from "react";
import styles from "./Popup.module.css";
import { Sign } from "./Icon";
import { drag, EDGES, fit, pull, watchBounds } from "./pull";
import form from "./Backups.module.css";

// Every popup looks like this: a coloured band with a picture, the title and the button to close, and below it what it says.
// Only that part scrolls. Closes with Esc or a click beside it too; not beside a wide or `kept` one, where something may be typed.
// `broad`: as wide, and closes with a click beside it.
// `danger`: red, for what failed. One that asks before something is deleted looks like any other.
// `sized`: its edges can be pulled like those of a window, and the size is remembered under this name.
export default function Popup({ title, sign, wide, broad, kept, sized, danger, onClose, children }: { title: React.ReactNode; sign: React.ComponentProps<typeof Sign>["of"]; wide?: boolean; broad?: boolean; kept?: boolean; sized?: string; danger?: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    if (sized) fit(dialog, sized);
    // The browser marks the first button, which is the one to close: nothing is marked until somebody uses the keyboard.
    if (document.activeElement?.closest("header")) dialog.focus();
  }, [sized]);
  useEffect(() => watchBounds(ref.current!, sized), [sized]);
  return (
    <dialog ref={ref} tabIndex={-1} className={`${styles.popup} ${wide || broad ? styles.wide : ""} ${sized ? styles.sized : ""} ${danger && sign !== "remove" ? styles.danger : ""}`} aria-labelledby="popup-title" onClose={(e) => { if (e.target === ref.current) onClose(); }} onPointerDown={(e) => { if (!wide && !kept && e.target === ref.current) ref.current?.close(); }}>
      <header className={styles.band} onPointerDown={(e) => drag(e, ref.current!)}>
        <span className={styles.sign}><Sign of={sign} /></span>
        <h2 id="popup-title">{title}</h2>
        <button type="button" className={styles.close} aria-label="닫기" title="닫기" onClick={() => ref.current?.close()}><Sign of="close" /></button>
      </header>
      <div className={styles.body}><section className={form.form}>{children}</section></div>
      {sized && EDGES.map((edge) => <i key={edge} className={styles.edge} data-edge={edge} aria-hidden="true" onPointerDown={(e) => pull(e, ref.current!, edge, sized)} />)}
    </dialog>
  );
}
