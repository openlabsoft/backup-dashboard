import { useEffect, useState } from "react";
import { ask } from "./ask";
import { Sign } from "./Icon";
import { may } from "./me";
import { PACE } from "./Version";
import { addCards, addPc, clear, connect, type Ends, runAll, setEnds, useVirtual } from "./pretend";
import styles from "./Virtual.module.css";

// Whether developer mode is on. Only the administrator is told.
export function useDev() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!may("admin")) return;
    const look = () => void ask<{ on: boolean }>("/api/settings/dev").then((a) => { setOn(a.on); if (!a.on) clear(); }, () => {});
    look();
    window.addEventListener(PACE, look);
    return () => window.removeEventListener(PACE, look);
  }, []);
  return on;
}

// What there is to try things out with in developer mode: PCs and backup cards that are only drawn.
export default function Virtual() {
  const { pcs, jobs, ends } = useVirtual();
  const off = pcs.some((p) => !p.online);
  return (
    <section className={styles.bar} aria-label="개발 모드">
      <b>개발 모드</b>
      <button type="button" onClick={addPc}><Sign of="add" />{`가상 PC 추가 (${pcs.length})`}</button>
      <button type="button" onClick={addCards}><Sign of="add" />{`가상 백업 카드 5개 추가 (${jobs.length})`}</button>
      <button type="button" disabled={!jobs.length} onClick={runAll}><Sign of="run" />가상 백업 시작</button>
      <label>가상 백업 결과
        <select value={ends} onChange={(e) => setEnds(e.target.value as Ends)}>
          <option value="mixed">섞어서</option>
          <option value="ok">성공</option>
          <option value="failed">실패</option>
        </select>
      </label>
      <label><input type="checkbox" role="switch" checked={off} disabled={!pcs.length} onChange={(e) => connect(!e.target.checked)} />가상 PC 연결 끊기</label>
      <button type="button" disabled={!pcs.length && !jobs.length} onClick={clear}><Sign of="remove" />가상 모두 삭제</button>
      <small>실제 백업과 저장된 설정에 영향 없음. 새로 고치면 사라짐</small>
    </section>
  );
}
