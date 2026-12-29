import { useEffect, useState } from "react";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { PACE } from "./Version";

// Developer mode: new versions are looked for every few seconds, and there are PCs and cards that are only drawn, see Virtual.tsx.
export default function Dev() {
  const [on, setOn] = useState<boolean | null>(null);
  const [wrong, setWrong] = useState("");
  const go = (next: boolean) => ask<{ on: boolean }>("/api/settings/dev", "PUT", { on: next });
  useEffect(() => { void ask<{ on: boolean }>("/api/settings/dev").then((a) => setOn(a.on), (e: Error) => setWrong(e.message)); }, []);
  const change = (next: boolean) => { setWrong(""); go(next).then((a) => { setOn(a.on); window.dispatchEvent(new Event(PACE)); }, (e: Error) => setWrong(e.message)); };
  return (
    <div className={styles.group}>
      <div className={styles.heading}>
        <h3>개발 모드</h3>
        <label className={styles.toggle}><input type="checkbox" role="switch" checked={!!on} disabled={on === null} onChange={(e) => change(e.target.checked)} />개발 모드 {on ? "켜짐" : "꺼짐"}</label>
      </div>
      <p className={wrong ? styles.failed : styles.soft} role="status">{wrong || "웹페이지가 열려 있을 때만 해당. 새 버전 확인: 웹페이지를 연 뒤 30분 동안 5초마다, 그 뒤와 꺼짐일 때는 5분마다"}</p>
      <p className={styles.soft}>켜짐일 때 맨 위 제목은 백업 DEV, 가상 PC와 가상 백업 카드 추가 버튼 표시</p>
    </div>
  );
}
