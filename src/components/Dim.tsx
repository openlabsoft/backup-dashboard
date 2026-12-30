import Guard from "./Guard";
import styles from "./Backups.module.css";

// A field that is of no use with what is chosen stays where it is, dimmed, and keeps what was typed.
export default function Dim({ off, children }: { off: boolean; children: React.ReactNode }) {
  return <div className={off ? styles.dim : undefined}><Guard reason={off && "지원 안 함"}>{children}</Guard></div>;
}
