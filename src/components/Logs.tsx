import type { PcView } from "@/lib/types";
import styles from "./Logs.module.css";

// The log files of a PC, line by line.
export default function Logs({ label }: { list: PcView[]; label: string }) {
  return <section className={styles.logs} aria-label={label} />;
}
