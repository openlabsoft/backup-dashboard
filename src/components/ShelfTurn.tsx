import base from "./Backups.module.css";
import { Sign } from "./Icon";
import styles from "./Files.module.css";

// The arrow that folds a line of this tab: without a border, at the very end of the line, as on every card.
export default function ShelfTurn({ open, onTurn }: { open: boolean; onTurn: () => void }) {
  const text = open ? "접기" : "펼치기";
  return <button type="button" className={`${base.quiet} ${styles.turn}`} aria-expanded={open} aria-label={text} title={text} onClick={onTurn}><Sign of="down" /></button>;
}
