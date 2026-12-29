import { steps } from "@/lib/steps";
import type { Job } from "@/lib/types";
import styles from "./Backups.module.css";
import Popup from "./Popup";
import { TYPE_NAME } from "./JobForm";

export default function Process({ job, onClose }: { job: Job; onClose: () => void }) {
  return (
    <Popup title={`${TYPE_NAME[job.type]} 백업 프로세스`} sign="steps" onClose={onClose}>
      <ol className={styles.steps}>{steps(job).map(({ id, name, about }) => <li key={id}><b>{name}</b><br />{about}</li>)}</ol>
    </Popup>
  );
}
