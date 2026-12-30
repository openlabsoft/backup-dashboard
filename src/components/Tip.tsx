import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tr } from "@/i18n";
import { settle } from "./Bubble";
import bubble from "./Bubble.module.css";
import styles from "./Tip.module.css";

export type Told = { head: string; sub?: string; rows?: [name: string, ...value: string[]][]; tone?: string };

// Something small that tells about itself in a speech bubble over it: while the mouse is on it, when it is pressed, and with the keyboard.
// `inside`: it lies in a button. A mouse then presses that button, only a finger opens the bubble instead.
export default function Tip({ head, sub, rows = [], tone, inside, className, children, ...rest }: Told & { inside?: boolean; className?: string; children?: React.ReactNode; style?: React.CSSProperties } & { [data: `data-${string}`]: string | true | undefined }) {
  const [home, setHome] = useState<Element | null>(null); // where its bubble hangs while it is open
  const open = !!home, setOpen = (on: boolean) => setHome(on ? own.current?.closest("dialog") ?? document.body : null);
  const own = useRef<HTMLSpanElement>(null), over = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (open) settle(over.current, own.current); });
  useEffect(() => {
    if (!open) return;
    const close = () => setHome(null);
    const away = (e: PointerEvent) => { if (!own.current?.contains(e.target as Node)) close(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape);
    document.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  const told = [head, sub ?? "", ...rows.flat()].filter(Boolean).map(tr).join(", ");
  const props = {
    ...rest, className: `${styles.tip} ${className ?? ""}`, "aria-label": told,
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === "mouse") setOpen(true); },
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === "mouse") setOpen(false); },
    onClick: (e: React.MouseEvent) => {
      const mouse = (e.nativeEvent as PointerEvent).pointerType === "mouse";
      if (inside && mouse) return;
      e.stopPropagation();
      setOpen(mouse || !open);
    },
  };
  const alone = !inside && {
    role: "button", tabIndex: 0,
    onFocus: (e: React.FocusEvent) => { if (e.currentTarget.matches(":focus-visible")) setOpen(true); },
    onBlur: () => setOpen(false),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(!open); } },
  };
  return <>
    <span ref={own} role="img" {...props} {...alone}>{children}</span>
    {home && createPortal(
      <div ref={over} className={`${bubble.bubble} ${styles.told}`} data-tone={tone} popover="manual" aria-hidden="true">
        <strong>{head}</strong>
        {sub && <small>{sub}</small>}
        {rows.length > 0 && <dl>{rows.map(([name, ...value]) => <div key={name}><dt>{name}</dt><dd>{value.filter(Boolean).map((text, i) => <i key={i}>{text}</i>)}</dd></div>)}</dl>}
      </div>, home)}
  </>;
}
