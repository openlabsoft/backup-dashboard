import { useEffect, useRef, useState } from "react";
import type { JobType, PcView } from "@/lib/types";
import styles from "./Backups.module.css";
import Icon from "./Icon";
import { TYPE_NAME, TYPES } from "./kinds";

// The add button with the kinds in a small popup right below it. Closes on a choice, a click elsewhere or Escape.
// `pcs`: the ones to choose from, when there are several and none is chosen on the page.
export default function Add({ pcs, onPick }: { pcs: PcView[]; onPick: (type: JobType, pc: string) => void }) {
  const [pc, setPc] = useState("");
  const on = pcs.some((p) => p.id === pc) ? pc : pcs[0]?.id ?? "";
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
          {pcs.length > 1 && <label className={styles.onto}>추가할 PC<select value={on} onChange={(e) => setPc(e.target.value)}>{pcs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
          {TYPES.map((type) => (
            <button key={type} className={type === "gitea" ? styles.apart : undefined} onClick={() => { setOpen(false); onPick(type, on); }}><Icon type={type} />{TYPE_NAME[type]}</button>
          ))}
        </div>
      )}
    </div>
  );
}
