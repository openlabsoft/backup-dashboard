import { useState } from "react";
import styles from "./Backups.module.css";
import Fold from "./Fold";
import { Sign } from "./Icon";

// What a setting means, in more words than there is room for. Folded until somebody wants to know.
export default function About({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.about}>
      <button type="button" className={styles.asks} aria-expanded={open} onClick={() => setOpen(!open)}><Sign of="help" /><span>{title}</span><Sign of="down" /></button>
      <Fold open={open}><div className={styles.tells}>{children}</div></Fold>
    </div>
  );
}
