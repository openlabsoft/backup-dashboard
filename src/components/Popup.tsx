import { useEffect, useRef } from "react";
import styles from "./Backups.module.css";

// Closes with Esc or the buttons inside.
export default function Popup({ labelledBy, wide, onClose, children }: { labelledBy: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className={wide ? `${styles.popup} ${styles.wide}` : styles.popup} aria-labelledby={labelledBy} onClose={onClose}>
      {children}
    </dialog>
  );
}
