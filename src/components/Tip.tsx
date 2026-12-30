import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tr } from "@/i18n";
import { time } from "./format";
import { settle, useInformation } from "./Bubble";
import bubble from "./Bubble.module.css";
import styles from "./Tip.module.css";

export type Told = { head: string; at?: string; sub?: string; rows?: [name: string, ...value: string[]][]; tone?: string };

function describe({ head, sub, rows = [] }: Told) {
  return [head, sub ?? "", ...rows.flat()].filter(Boolean).map(tr).join(", ");
}

// Keep the caller's tag and layout. All marks, including ones inside controls, act independently.
type Mark = Told & { as?: "span" | "div" | "small" | "p" | "em" | "li"; inside?: boolean; pin?: boolean; activateOnly?: boolean; tabIndex?: number; className?: string; children?: React.ReactNode; style?: React.CSSProperties } & { [data: `data-${string}`]: string | true | undefined };
export default function Tip({ as: Tag = "span", head, at, sub = at ? time(at) : undefined, rows = [], tone, className, children, tabIndex = 0, ...rest }: Mark) {
  // Legacy flags belong to the component, never to the DOM.
  delete rest.inside;
  delete rest.pin;
  delete rest.activateOnly;
  const [home, setHome] = useState<Element | null>(null);
  const own = useRef<HTMLElement>(null), over = useRef<HTMLDivElement>(null);
  const toggle = () => setHome(home ? null : own.current?.closest("dialog") ?? document.body);
  useInformation(!!home, () => setHome(null));
  useLayoutEffect(() => { if (home) settle(over.current, own.current); });
  useEffect(() => {
    if (!home) return;
    const follow = () => settle(over.current, own.current);
    const away = (e: Event) => { if (!own.current?.contains(e.target as Node) && !over.current?.contains(e.target as Node)) setHome(null); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setHome(null); } };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("click", away, true);
    document.addEventListener("keydown", escape);
    document.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("click", away, true);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [home]);
  return <>
    <Tag {...rest} ref={(node: HTMLElement | null) => { own.current = node; }} className={`${styles.tip} ${className ?? ""}`} role="button" aria-pressed={!!home} tabIndex={tabIndex} aria-label={describe({ head, sub, rows })}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(); }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); if (!e.repeat) toggle(); }
      }}>{children}</Tag>
    {home && createPortal(
      <div ref={over} className={`${bubble.bubble} ${styles.told}`} data-tone={tone} data-held onClick={(e) => e.stopPropagation()} popover="manual" aria-hidden="true">
        <strong>{head}</strong>
        {sub && <small>{sub}</small>}
        {rows.length > 0 && <dl>{rows.map(([name, ...value]) => <div key={name}><dt>{name}</dt><dd>{value.filter(Boolean).map((text, i) => <i key={i}>{text}</i>)}</dd></div>)}</dl>}
      </div>, home)}
  </>;
}

// A native button already opens its full details. Keep the accessible preview only.
export function TipButton({ head, sub, at, rows, ...props }: Told & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  delete props.tone;
  return <button type="button" aria-label={describe({ head, sub: sub ?? (at ? time(at) : undefined), rows })} {...props} />;
}
