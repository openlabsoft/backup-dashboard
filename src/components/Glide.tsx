import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./Glide.module.css";
import { how, still } from "./slide";

// A part that comes and goes, and that changes its height by itself: what lies below is pushed along smoothly each time. Nothing in it: it closes and is taken away.
export default function Glide({ children }: { children?: ReactNode }) {
  const open = !!children, [held, setHeld] = useState(children), [there, setThere] = useState(open);
  if (open && held !== children) setHeld(children);
  if (open && !there) setThere(true);
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), way = useRef<Animation>(null);
  const last = useRef<{ height: number; width: number }>(undefined), was = useRef(open);

  useLayoutEffect(() => {
    if (was.current === open) return;
    was.current = open;
    const its = box.current;
    if (!its) return;
    if (open) {
      if (!way.current) { last.current = { height: 0, width: its.offsetWidth }; return; } // it is new, and opens once its height is known
      const from = its.offsetHeight; // pressed again while it closes
      way.current.cancel();
      way.current = its.animate({ height: [`${from}px`, `${inner.current!.offsetHeight}px`], overflow: ["hidden", "hidden"] }, how);
      way.current.onfinish = () => { way.current = null; };
      return;
    }
    const from = its.offsetHeight;
    way.current?.cancel();
    way.current = its.animate({ height: [`${from}px`, "0px"], opacity: [1, 0], overflow: ["hidden", "hidden"] }, { ...how, duration: still() ? 0 : how.duration, fill: "forwards" });
    way.current.onfinish = () => { way.current = null; last.current = undefined; setThere(false); };
  }, [open]);

  useEffect(() => {
    if (!there) return;
    const seen = new ResizeObserver(() => {
      const its = box.current, part = inner.current;
      if (!its || !part || !was.current) return;
      const height = part.offsetHeight, width = part.offsetWidth, before = last.current, from = way.current ? its.offsetHeight : before?.height;
      last.current = height ? { height, width } : undefined; // none: it lies in something that is folded
      if (!height || !before || from === undefined || from === height || before.width !== width || still()) return;
      way.current?.cancel();
      const it = way.current = its.animate({ height: [`${from}px`, `${height}px`], overflow: ["hidden", "hidden"], ...(!before.height && { opacity: [0, 1] }) }, how);
      it.onfinish = () => { if (way.current === it) way.current = null; };
    });
    seen.observe(inner.current!);
    return () => seen.disconnect();
  }, [there]);

  return there ? <div ref={box} className={styles.box} inert={!open}><div ref={inner} className={styles.inner}>{held}</div></div> : null;
}
