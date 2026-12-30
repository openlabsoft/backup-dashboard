import type { JobView, PcView } from "@/lib/types";
import styles from "./Disks.module.css";

// How much room the backups take, on every PC and in every cloud. Only files that this program made are ever listed or deleted here.
export default function Disks({ label }: { list: PcView[]; jobs: JobView[]; pcOf?: (job: JobView) => string; onShow: (job: JobView) => void; label: string }) {
  return <section className={styles.disks} aria-label={label} />;
}
