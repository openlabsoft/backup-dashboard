import styles from "./Backups.module.css";
import Guard from "./Guard";

// A field that is of no use with what is chosen stays where it is, only fainter, and keeps what was typed. `why`: what it says when it is pressed.
export default function Dim({ off, why = "지원 안 함", children }: { off: boolean; why?: string; children: React.ReactNode }) {
  return <div className={styles.dim} data-off={off || undefined}><Guard reason={off && why}>{children}</Guard></div>;
}
