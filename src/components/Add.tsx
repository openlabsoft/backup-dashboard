import { useEffect, useRef, useState } from "react";
import type { JobType } from "@/lib/types";
import styles from "./Backups.module.css";
import Icon from "./Icon";
import { TYPE_NAME } from "./JobForm";

// The add button with the kinds in a small popup right below it. Closes on a choice, a click elsewhere or Escape.
export default function Add({ onPick }: { onPick: (type: JobType) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className={styles.add} ref={box}>
      <button ref={button} data-tour="add" className={styles.primary} aria-expanded={open} onClick={() => setOpen(!open)}>+ 백업 추가</button>
      {open && (
        <div className={styles.pick}>
          {(Object.keys(TYPE_NAME) as JobType[]).map((type) => (
            <button key={type} className={type === "folder" ? styles.apart : undefined} onClick={() => { setOpen(false); onPick(type); }}><Icon type={type} />{TYPE_NAME[type]}</button>
          ))}
        </div>
      )}
    </div>
  );
}
