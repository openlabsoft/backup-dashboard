import { tr } from "@/i18n";
import styles from "./Backups.module.css";

// Now and then a wave goes through the letters, like a scale played on them, and another time a wave of colour.
export default function Title() {
  const text = tr("백업 대시보드");
  return (
    <h1 className={styles.tune} aria-label={text}>
      {[...text].map((letter, i) => <span key={i} aria-hidden="true" style={{ "--i": i } as React.CSSProperties}>{letter === " " ? "\u00a0" : letter}</span>)}
    </h1>
  );
}
