import { block } from "./explain";
import styles from "./Backups.module.css";
import { Sign } from "./Icon";
import look from "./Arrow.module.css";

// The arrow that folds something away. There is only this one on the page: it stands at the very end of the title line of what it folds, and other buttons stand before it.
// Without `onTurn` it is only the picture, for a line that is pressed as a whole. That one says itself whether it is open.
// `name`: what is folded, for those who do not see where it stands. `off`: there is nothing to unfold; it keeps its place.
export default function Arrow({ open, name, off, onTurn }: { open: boolean; name?: string; off?: boolean | string; onTurn?: () => void }) {
  if (!onTurn) return <span className={look.turn} data-open={open || undefined} aria-hidden="true"><Sign of="down" /></span>;
  const word = open ? "접기" : "펼치기";
  return <button type="button" className={`${styles.quiet} ${look.turn}`} data-arrow="yes" data-open={open || undefined} aria-expanded={open} aria-label={!name ? word : open ? `${name} 접기` : `${name} 펼치기`} title={word} {...block(typeof off === "string" ? off : off && "백업 파일 없음")} onClick={onTurn}><Sign of="down" /></button>;
}
