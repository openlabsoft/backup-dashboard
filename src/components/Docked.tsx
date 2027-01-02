import { inDocker } from "@/lib/drill-kinds";
import styles from "./Docked.module.css";
import Icon from "./Icon";
import Tip from "./Tip";

const DOES = "복원 테스트에서 도커로 직접 복원해 볼 수 있음";
// At the ways to restore: this kind of backup can be tried out in Docker. Nothing for the others.
export default function Docked({ type }: { type: string }) {
  return inDocker(type) ? <span title={DOES} className={styles.around}><Tip head="도커 복원 지원" sub={DOES} className={styles.docked}><Icon type="docker" />도커 복원 지원</Tip></span> : null;
}
