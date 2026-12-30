import { useLayoutEffect, useRef, useState } from "react";
import styles from "./Fold.module.css";
import { slide } from "./slide";

// Everything on the page that can be folded away is in one of these, so that all of it opens and closes alike: see slide.ts.
// `lazy`: what is folded away is not in the page at all, for what is long or costly. Without it, it stays there unseen and keeps what was typed.
// `enter`: opens when it comes into the page, instead of being open from the start.
export default function Fold({ open, lazy, enter, children, className = "" }: { open: boolean; lazy?: boolean; enter?: boolean; children: React.ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [there, setThere] = useState(open); // open, or still on its way out
  if (open && !there) setThere(true);
  const was = useRef(open && !enter);
  useLayoutEffect(() => {
    if (was.current === open) return;
    was.current = open;
    slide(box.current!, open, () => { if (!open) setThere(false); });
  }, [open]);
  return <div className={`${styles.fold} ${className}`} data-open={open} inert={!open}><div ref={box} hidden={!there}>{(there || !lazy) && children}</div></div>;
}
