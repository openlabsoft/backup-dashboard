import { useEffect, useId, useRef, useState } from "react";
import { Sign } from "../Icon";
import styles from "./Explorer.module.css";

// A button of the bar that opens a short menu below it. The choices close it; the arrow keys go through them.
export type Choice = { id: string; text: React.ReactNode; sign?: React.ReactNode; on?: boolean; mark?: React.ReactNode; letter?: string; line?: boolean; act: (at: HTMLButtonElement) => void }; // line: one stands above it; on: chosen now; mark: what says so; letter: the key that chooses it
export default function Drop({ children, label, choices, arrow = true, end }: { children: React.ReactNode; label?: string; choices: Choice[]; arrow?: boolean; end?: boolean }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away, true);
    box.current?.querySelector<HTMLElement>("[role^=menuitem]")?.focus({ focusVisible: false } as FocusOptions);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  function key(e: React.KeyboardEvent) {
    if (!open) return;
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") { setOpen(false); box.current?.querySelector("button")?.focus(); }
    const nth = e.ctrlKey || e.altKey || e.metaKey ? -1 : choices.findIndex((one) => one.letter && e.code === `Key${one.letter}`);
    if (nth >= 0) { e.preventDefault(); return box.current!.querySelectorAll<HTMLElement>("[role^=menuitem]")[nth].click(); }
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const all = [...box.current!.querySelectorAll<HTMLElement>("[role^=menuitem]")], now = all.indexOf(document.activeElement as HTMLElement);
    all[(now + by + all.length) % all.length]?.focus();
  }
  return (
    <div ref={box} className={styles.drop} onKeyDown={key}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label} title={label} onClick={() => setOpen(!open)}>{children}{arrow && <Sign of="down" />}</button>
      {open && (
        <div id={id} role="menu" className={styles.menu} data-end={end || undefined}>
          {choices.map((one) => (
            <button key={one.id} type="button" role={one.on === undefined ? "menuitem" : "menuitemradio"} aria-checked={one.on} data-line={one.line || undefined} onClick={(e) => { one.act(e.currentTarget); setOpen(false); }}>
              <i>{one.on ? one.mark ?? <Sign of="check" /> : one.sign}</i><span>{one.text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
