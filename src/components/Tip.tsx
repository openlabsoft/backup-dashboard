import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tr } from "@/i18n";
import { time } from "./format";
import { settle } from "./Bubble";
import bubble from "./Bubble.module.css";
import styles from "./Tip.module.css";

export type Told = { head: string; at?: string; sub?: string; rows?: [name: string, ...value: string[]][]; tone?: string };

let dismiss: (() => void) | undefined;
let pinned = false;

// A date is always secondary to the meaning of the picture. Explicit text can stand in for it.
function useTip<T extends HTMLElement>({ head, at, sub = at ? time(at) : undefined, rows = [], tone }: Told, expanded = false) {
  const [tip, setTip] = useState<{ home: Element; held: boolean } | null>(null);
  const home = tip?.home, held = !!tip?.held;
  const open = !!home && !expanded, setOpen = (on: boolean, hold = false) => setTip(on ? { home: own.current?.closest("dialog") ?? document.body, held: hold } : null);
  const own = useRef<T>(null), over = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (open) settle(over.current, own.current); });
  useEffect(() => {
    if (!open) return;
    const close = () => setTip(null);
    const follow = () => held ? settle(over.current, own.current) : close();
    dismiss?.();
    dismiss = close;
    pinned = held;
    const away = (e: PointerEvent) => { if (!own.current?.contains(e.target as Node) && !over.current?.contains(e.target as Node)) close(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape);
    document.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      if (dismiss === close) { dismiss = undefined; pinned = false; }
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [open, held]);
  const text = [head, sub ?? "", ...rows.flat()].filter(Boolean).map(tr).join(", ");
  const trigger = {
    ref: own,
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType !== "touch" && !pinned && !expanded) setOpen(true); },
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType !== "touch" && !held && !e.currentTarget.matches(":focus-visible")) setOpen(false); },
    onFocus: (e: React.FocusEvent) => { if (!pinned && !expanded && e.target === e.currentTarget && e.currentTarget.matches(":focus-visible")) setOpen(true); },
    onBlur: () => { if (!held) setOpen(false); },
  };
  const message = open && home && createPortal(
      <div ref={over} className={`${bubble.bubble} ${styles.told}`} data-tone={tone} data-held={held || undefined} onClick={held ? (e) => e.stopPropagation() : undefined} popover="manual" aria-hidden="true">
        <strong>{head}</strong>
        {sub && <small>{sub}</small>}
        {rows.length > 0 && <dl>{rows.map(([name, ...value]) => <div key={name}><dt>{name}</dt><dd>{value.filter(Boolean).map((text, i) => <i key={i}>{text}</i>)}</dd></div>)}</dl>}
      </div>, home);
  return { trigger, text, message, setOpen, held };
}

// For a status picture on its own, or a small mark inside a larger control.
export default function Tip({ head, sub, at, rows, tone, inside, pin, activateOnly, className, children, tabIndex = 0, ...rest }: Told & { inside?: boolean; pin?: boolean; activateOnly?: boolean; tabIndex?: number; className?: string; children?: React.ReactNode; style?: React.CSSProperties } & { [data: `data-${string}`]: string | true | undefined }) {
  const { trigger, text, message, setOpen, held } = useTip<HTMLSpanElement>({ head, sub, at, rows, tone });
  return <>
    <span {...rest} {...(activateOnly ? { ref: trigger.ref } : trigger)} title={inside ? "" : undefined} className={`${styles.tip} ${className ?? ""}`} role={inside && !pin ? "img" : "button"} aria-pressed={pin ? held : undefined} tabIndex={tabIndex} aria-label={text}
      onClick={(e) => {
        if (pin) e.preventDefault();
        if (pin || !inside || (e.nativeEvent as PointerEvent).pointerType !== "mouse") e.stopPropagation();
        setOpen(!held, pin);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); if (!e.repeat) setOpen(!held, pin); }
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
