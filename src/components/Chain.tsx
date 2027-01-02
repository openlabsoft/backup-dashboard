import { useState } from "react";
import type { Job } from "@/lib/types";
import { MOST, START } from "@/lib/limits";
import styles from "./Backups.module.css";
import { Card } from "./Method";

// Whether a backup holds everything, or only what changed since the one before. no: why this card cannot do that.
export default function Chain({ saved, no }: { saved: Job["chain"]; no: string }) {
  const [wanted, want] = useState(!!saved), on = wanted && !no;
  return (
    <div className={styles.ignored}>
      <p><b>저장할 내용</b></p>
      <div className={styles.ways} role="radiogroup" aria-label="저장할 내용">
        <Card group="chain" value="no" name="매번 전체" can checked={!on} onPick={() => want(false)} />
        <Card group="chain" value="yes" name="바뀐 파일만" can={!no} no={no} checked={on} onPick={() => want(true)} />
      </div>
      {no ? <small className={styles.soft}>바뀐 파일만: {no}</small> : on && (
        <div className={styles.chain}>
          <label>전체 백업 주기(일)<input name="chainDays" type="number" min={1} max={MOST.chainDays} defaultValue={saved?.fullDays ?? START.chainDays} /></label>
          <small className={styles.soft}>복원에 필요한 앞의 백업은 최대 개수를 넘어도 안 지움</small>
        </div>
      )}
    </div>
  );
}
