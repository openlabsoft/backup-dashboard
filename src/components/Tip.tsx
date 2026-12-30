import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tr } from "@/i18n";
import { time } from "./format";
import { settle } from "./Bubble";
import bubble from "./Bubble.module.css";
import styles from "./Tip.module.css";

export type Told = { head: string; at?: string; sub?: string; rows?: [name: string, ...value: string[]][]; tone?: string };

let dismiss: (() => void) | undefined;

// A date is always secondary to the meaning of the picture. Explicit text can stand in for it.
function useTip<T extends HTMLElement>({ head, at, sub = at ? time(at) : undefined, rows = [], tone }: Told, expanded = false) {
  const [home, setHome] = useState<Element | null>(null); // where its bubble hangs while it is open
  const open = !!home && !expanded, setOpen = (on: boolean) => setHome(on ? own.current?.closest("dialog") ?? document.body : null);
  const own = useRef<T>(null), over = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (open) settle(over.current, own.current); });
  useEffect(() => {
    if (!open) return;
    const close = () => setHome(null);
    dismiss?.();
    dismiss = close;
    const away = (e: PointerEvent) => { if (!own.current?.contains(e.target as Node)) close(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape);
    document.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      if (dismiss === close) dismiss = undefined;
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  const text = [head, sub ?? "", ...rows.flat()].filter(Boolean).map(tr).join(", ");
  const trigger = {
    ref: own,
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType !== "touch" && !expanded) setOpen(true); },
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType !== "touch" && !e.currentTarget.matches(":focus-visible")) setOpen(false); },
    onFocus: (e: React.FocusEvent) => { if (!expanded && e.target === e.currentTarget && e.currentTarget.matches(":focus-visible")) setOpen(true); },
    onBlur: () => setOpen(false),
  };
  const message = open && home && createPortal(
      <div ref={over} className={`${bubble.bubble} ${styles.told}`} data-tone={tone} popover="manual" aria-hidden="true">
        <strong>{head}</strong>
        {sub && <small>{sub}</small>}
        {rows.length > 0 && <dl>{rows.map(([name, ...value]) => <div key={name}><dt>{name}</dt><dd>{value.filter(Boolean).map((text, i) => <i key={i}>{text}</i>)}</dd></div>)}</dl>}
      </div>, home);
  return { trigger, text, message, setOpen };
}

// For a status picture on its own, or a small mark inside a larger control.
export default function Tip({ head, sub, at, rows, tone, inside, className, children, tabIndex = 0, ...rest }: Told & { inside?: boolean; tabIndex?: number; className?: string; children?: React.ReactNode; style?: React.CSSProperties } & { [data: `data-${string}`]: string | true | undefined }) {
  const { trigger, text, message, setOpen } = useTip<HTMLSpanElement>({ head, sub, at, rows, tone });
  return <>
    <span {...rest} {...trigger} title={inside ? "" : undefined} className={`${styles.tip} ${className ?? ""}`} role={inside ? "img" : "button"} tabIndex={tabIndex} aria-label={text}
      onClick={(e) => {
        if (!inside || (e.nativeEvent as PointerEvent).pointerType !== "mouse") e.stopPropagation();
        setOpen(true);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setOpen(true); }
      }}>{children}</span>
    {message}
  </>;
}

// Keep the native button and its action. A full detail popup replaces the short preview.
export function TipButton({ head, sub, at, rows, tone, onClick, ...props }: Told & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { trigger, text, message, setOpen } = useTip<HTMLButtonElement>({ head, sub, at, rows, tone }, props["aria-expanded"] === true);
  return <>
    <button type="button" aria-label={text} {...props} {...trigger} onClick={(e) => {
      setOpen(props["aria-expanded"] === undefined);
      onClick?.(e);
    }} />
    {message}
  </>;
}
