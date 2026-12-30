import { explain } from "./explain";
import { useEffect, useState } from "react";
import { FIXED as F } from "@/lib/fixed";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { span } from "./Fixed";
import look from "./Fixed.module.css";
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
        <label className={styles.toggle}><input type="checkbox" role="switch" checked={!!on} onChange={(e) => on === null ? explain(e.currentTarget, wrong || "확인 중") : change(e.target.checked)} aria-label="개발 모드" />{on ? "켜짐" : "꺼짐"}</label>
      </div>
      <dl className={look.rows}>
        {([
          ["새 버전 확인 주기", span(F.versionDev)],
          ["짧은 확인 주기 유지", span(F.versionDevFor)],
          ["유지 시간 뒤, 꺼짐일 때", span(F.version)],
        ] as const).map(([what, value]) => <div key={what}><dt>{what}</dt><dd>{value}</dd></div>)}
      </dl>
      {wrong && <p className={styles.failed} role="alert">{wrong}</p>}
    </div>
  );
}
