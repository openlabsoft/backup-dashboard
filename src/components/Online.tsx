import styles from "./Backups.module.css";
import look from "./Pcs.module.css";
import Steady from "./Steady";

// Whether a PC can be reached just now.
export default function State({ online }: { online: boolean }) {
  return <span className={`${look.state} ${online ? styles.ok : styles.failed}`} data-online={online || undefined}><i aria-hidden="true" /><Steady of={["연결됨", "연결 끊김"]} now={online ? "연결됨" : "연결 끊김"} /></span>;
}
