import { useEffect, useEffectEvent, useRef } from "react";
import styles from "./Popup.module.css";
import Bubble from "./Bubble";
import { Sign } from "./Icon";
import { drag, EDGES, fit, pull, watchBounds } from "./pull";
import form from "./Backups.module.css";

// Every popup looks like this: a coloured band with a picture, the title and the button to close, and below it what it says.
// Only that part scrolls. Closes with Esc or a click beside it too; not beside a wide or `kept` one, where something may be typed.
// `broad`: as wide, and closes with a click beside it.
// `roomy`: wider than that, for long paths; closes with a click beside it.
// `fits`: wide, and wider where the line of its tabs needs it.
// `tall`: always of the same height, and what is in it scrolls by itself.
// `danger`: red, for what failed. One that asks before something is deleted looks like any other.
// `sized`: its edges can be pulled like those of a window, and the size is remembered under this name.
// `extra`: a button beside the title.
// `guard`: while it holds, every way to close asks first, in a bubble at the button to close.
type Guard = { text: string; holds: () => boolean; asks: boolean; onAsk: (asks: boolean) => void };
export default function Popup({ title, sign, wide, broad, roomy, fits, kept, tall, sized, danger, guard, extra, onClose, children }: { guard?: Guard; extra?: React.ReactNode; title: React.ReactNode; sign: React.ComponentProps<typeof Sign>["of"]; wide?: boolean; broad?: boolean; roomy?: boolean; fits?: boolean; kept?: boolean; tall?: boolean; sized?: string; danger?: boolean; onClose: () => void; children: React.ReactNode }) {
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
  const held = () => { const holds = !!guard?.holds(); if (holds) guard!.onAsk(true); return holds; };
  const leave = () => { if (!held()) ref.current?.close(); };
  // Pressed again and again, a browser closes a dialog at Esc without asking: the key is caught before. Not when something in the popup took it.
  const escape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const inner = e.target instanceof Element && e.target.closest("dialog");
    if (guard?.asks) guard.onAsk(false);
    else if ((inner && inner !== ref.current) || !held()) return;
    e.preventDefault();
  });
  const guarded = !!guard;
  useEffect(() => {
    if (!guarded) return;
    const press = (e: KeyboardEvent) => escape(e);
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [guarded]);
  return (
    <dialog ref={ref} tabIndex={-1} className={`${styles.popup} ${wide || broad ? styles.wide : ""} ${roomy ? styles.roomy : ""} ${fits ? styles.fits : ""} ${sized ? styles.sized : ""} ${tall ? styles.tall : ""} ${danger && sign !== "remove" ? styles.danger : ""}`} aria-labelledby="popup-title" onClose={(e) => { if (e.target === ref.current) onClose(); }} onCancel={(e) => { if (e.target === ref.current && held()) e.preventDefault(); }} onPointerDown={(e) => { if (e.target !== ref.current) return; if (wide || kept) held(); else leave(); }}>
      <header className={styles.band} onPointerDown={(e) => drag(e, ref.current!)}>
        <span className={styles.sign}><Sign of={sign} /></span>
        <h2 id="popup-title">{title}</h2>
        {extra}
        <button type="button" className={styles.close} aria-label="닫기" title="닫기" aria-expanded={guard?.asks} onClick={leave}><Sign of="close" /></button>
      </header>
      {guard?.asks && <Bubble frame={ref} at="header > button" confirm={guard.text} onClose={() => guard.onAsk(false)}>
        <div className={form.sure}>
          <b>{guard.text}</b>
          <div>
            <button type="button" onClick={() => guard.onAsk(false)}>취소</button>
            <button type="button" className={form.danger} onClick={() => ref.current?.close()}>닫기</button>
          </div>
        </div>
      </Bubble>}
      <div className={styles.body}><section className={form.form}>{children}</section></div>
      {sized && EDGES.map((edge) => <i key={edge} className={styles.edge} data-edge={edge} aria-hidden="true" onPointerDown={(e) => pull(e, ref.current!, edge, sized)} />)}
    </dialog>
  );
}
