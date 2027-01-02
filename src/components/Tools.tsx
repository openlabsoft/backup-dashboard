import { Fragment } from "react";
import { useArrange } from "./arrange";
import styles from "./Backups.module.css";

// The small buttons at the top, in the order that they were dragged into. Each of them is one button, with its popup while that is open.
const ALL = ["trash", "settings", "help", "tell", "phone", "lately"] as const;
export default function Tools(its: Record<(typeof ALL)[number], React.ReactNode>) {
  const { order, frame, on } = useArrange("backup-tools-order", ALL, (id) => !!its[id], `:scope > .${styles.bin}`);
  return <div ref={frame} className={styles.bar} {...on}>{order.map((id) => <Fragment key={id}>{its[id]}</Fragment>)}</div>;
}