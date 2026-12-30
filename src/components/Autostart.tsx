import { explain } from "./explain";
import { useEffect, useState } from "react";
import { ask as request } from "./ask";
import { me } from "./me";
import styles from "./Backups.module.css";

export const TOLD = "backup-autostart"; // sent to the page with every answer, so that the notice outside the settings follows at once

export async function ask(on?: boolean) {
  const answer = await request<{ on: boolean; message?: string }>("/api/settings/autostart", on === undefined ? "GET" : "PUT", { on });
  window.dispatchEvent(new CustomEvent(TOLD, { detail: answer.on }));
  return answer;
}

// Whether the dashboard starts with the PC.
export default function Autostart() {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  useEffect(() => {
    let left = false;
    ask().then((a) => { if (!left) setOn(a.on); }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    return () => { left = true; };
  }, []);

  async function change(next: boolean) {
    setBusy(true);
    setSaid(null);
    try {
      const a = await ask(next);
      setOn(a.on);
      if (a.message) setSaid({ text: a.message, good: true });
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
    }
    setBusy(false);
  }

  const pc = me.system === "windows";
  return (
    <div className={styles.group}>
      <div className={styles.heading}>
        <h3>PC를 켤 때 자동으로 켜기</h3>
        <label className={styles.toggle}>
          <input type="checkbox" role="switch" aria-label="자동 시작" checked={!!on} disabled={busy} onChange={(e) => on === null ? explain(e.currentTarget, said?.text || "확인 중") : change(e.target.checked)} />
          {on === null ? "확인 중" : on ? "켜짐" : "꺼짐"}
        </label>
        {(busy || said) && <p className={busy ? styles.soft : said!.good ? styles.ok : styles.failed} role="status">{busy ? (pc ? "윈도우 허용 창에서 \"예\" 대기 중" : "등록 중") : said!.text}</p>}
      </div>
    </div>
  );
}
