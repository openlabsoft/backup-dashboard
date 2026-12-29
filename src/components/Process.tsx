import { steps } from "@/lib/steps";
import type { Job } from "@/lib/types";
import styles from "./Backups.module.css";
import { TYPE_NAME } from "./JobForm";

export default function Process({ job, onClose }: { job: Job; onClose: () => void }) {
  return (
    <section className={styles.form}>
      <h2 id="process-title">{TYPE_NAME[job.type]} 백업 프로세스</h2>
      <ol className={styles.steps}>{steps(job).map(({ id, name, about }) => <li key={id}><b>{name}</b><br />{about}</li>)}</ol>
      <button type="button" onClick={onClose}>닫기</button>
    </section>
  );
}
