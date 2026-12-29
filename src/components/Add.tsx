import { useEffect, useRef, useState } from "react";
import type { JobType, PcView } from "@/lib/types";
import styles from "./Backups.module.css";
import Icon, { Sign } from "./Icon";
import { TYPE_NAME, TYPES } from "./kinds";
import State from "./Online";
import look from "./Pcs.module.css";
import Popup from "./Popup";

// The add button with the kinds in a small popup right below it. Closes on a choice, a click elsewhere or Escape.
// With several PCs it is a popup of two halves: the PC first, then the kind. `first`: the only PC that is shown on the page.
export default function Add({ pcs, first, onPick }: { pcs: PcView[]; first: string | null; onPick: (type: JobType, pc: string) => void }) {
  const several = pcs.length > 1;
  const [pc, setPc] = useState<string | null>(null);
  const on = pcs.find((p) => p.id === pc && p.online);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || several) return;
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
  }, [open, several]);

  return (
    <div className={styles.add} ref={box}>
      <button ref={button} data-tour="add" className={styles.primary} aria-expanded={open} onClick={() => { setPc(first); setOpen(!open); }}>+ 백업 추가</button>
      {open && !several && (
        <div className={styles.pick}>
          {TYPES.map((type) => (
            <button key={type} className={type === "gitea" ? styles.apart : undefined} onClick={() => { setOpen(false); onPick(type, ""); }}><Icon type={type} />{TYPE_NAME[type]}</button>
          ))}
        </div>
      )}
      {open && several && (
        <Popup wide title="백업 추가" sign="pc" onClose={() => setOpen(false)}>
          <div className={look.halves}>
            <section aria-label="백업할 PC">
              <h3><i>1</i>백업할 PC</h3>
              <div>{pcs.map((p) => <button key={p.id} type="button" className={look.half} aria-pressed={p === on} disabled={!p.online} onClick={() => setPc(p.id)}><Sign of="pc" /><b title={p.name}>{p.name}</b>{!p.id && <small>(이 PC)</small>}<State online={p.online} /></button>)}</div>
            </section>
            <section aria-label="백업 종류" data-off={!on || undefined}>
              <h3><i>2</i>백업 종류{on && <span className={look.onto} title={on.name}><Sign of="pc" /><span>{on.name}</span></span>}</h3>
              <div>{TYPES.map((type) => <button key={type} type="button" className={look.half} disabled={!on} onClick={() => { setOpen(false); onPick(type, on!.id); }}><Icon type={type} /><b>{TYPE_NAME[type]}</b></button>)}</div>
            </section>
          </div>
        </Popup>
      )}
    </div>
  );
}
