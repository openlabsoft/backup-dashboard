import { type ReactNode, useLayoutEffect, useRef } from "react";
import styles from "./Slip.module.css";

// One of several in a row that comes and goes: it grows to its width or shrinks to nothing, and the others are moved along. It is always there, so pressed again on the way it turns round from where it is.
export default function Slip({ on, children }: { on: boolean; children: ReactNode }) {
  const inner = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const its = inner.current!, box = its.parentElement!;
    const look = () => { const width = its.getBoundingClientRect().width; if (width) box.style.setProperty("--wide", `${Math.ceil(width)}px`); }; // none: it lies in something that is folded
    look();
    const seen = new ResizeObserver(look);
    seen.observe(its);
    return () => seen.disconnect();
  }, []);
  return <span className={styles.slip} data-on={on || undefined} inert={!on}><span ref={inner}>{children}</span></span>;
}
