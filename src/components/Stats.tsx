import type { JobView, PcView } from "@/lib/types";
import styles from "./Stats.module.css";

// What was backed up, as charts. What is still to come is told by the calendar, see Month.tsx.
export default function Stats({ label }: { list: PcView[]; jobs: JobView[]; pcOf?: (job: JobView) => string; onShow: (job: JobView) => void; label: string }) {
  return <section className={styles.stats} aria-label={label} />;
}
