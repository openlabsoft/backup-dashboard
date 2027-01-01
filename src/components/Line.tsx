import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";

// One line. Where it is cut a press shows all of it.
export default function Line({ as: Tag, className = "", alert, children }: { as: "b" | "p"; className?: string; alert?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), line = useRef<HTMLElement>(null);
  const [cut, setCut] = useState(false), [open, setOpen] = useState(false);
  const look = useRef(() => { const { current } = line; if (current) setCut(current.scrollWidth > current.clientWidth); });
  useLayoutEffect(() => look.current(), [children]);
  useEffect(() => {
    const sizes = new ResizeObserver(() => look.current());
    sizes.observe(line.current!);
    return () => sizes.disconnect();
  }, []);
  const shown = cut && open;
  return (
    <div ref={box} className={styles.lineBox} role={alert ? "alert" : undefined}>
      <Tag ref={line as never} className={className} {...(cut && {
        role: "button", tabIndex: 0, "aria-expanded": shown, onClick: () => setOpen(!shown),
        onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!e.repeat) setOpen(!shown); } },
      })}>{children}</Tag>
      {shown && <Bubble info frame={box} onClose={() => setOpen(false)}><p className={styles.lineAll}>{children}</p></Bubble>}
    </div>
  );
}
