import { useEffect, useState } from "react";
import { HIGHEST, type Limits as Values } from "@/lib/limits";
import { ask } from "./ask";
import styles from "./Backups.module.css";

const NAMES: [keyof Values, string][] = [["keep", "백업 파일 최대 보관 개수"], ["skip", "제외할 폴더 개수"], ["places", "저장 위치 개수"]];

// How much can be entered in the settings of a backup, on this PC.
export default function Limits() {
  const [now, setNow] = useState<Values | null>(null);
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let left = false;
    ask<Values>("/api/settings/limits").then((v) => { if (!left) setNow(v); }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    return () => { left = true; };
  }, []);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typed = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setSaid(null);
    try {
      setNow(await ask<Values>("/api/settings/limits", "PUT", typed));
      setSaid({ text: "저장 완료", good: true });
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
    }
    setBusy(false);
  }
  return (
    <div className={styles.group}>
      <h3>개수 제한</h3>
      <p className={styles.soft}>백업 설정에서 입력할 수 있는 가장 큰 개수. 이 PC의 백업에 적용</p>
      <form onSubmit={save}>
        <div className={styles.across}>
          {NAMES.map(([id, name]) => <label key={id}>{`${name} (1~${HIGHEST[id]})`}<input key={now ? "known" : "asked"} name={id} type="number" min={1} max={HIGHEST[id]} required disabled={!now} defaultValue={now?.[id]} /></label>)}
        </div>
        <div className={styles.actions}><button disabled={busy || !now}>저장</button></div>
      </form>
      <p className={said?.good ? styles.ok : styles.failed} role="status">{said?.text ?? "\u00a0"}</p>
    </div>
  );
}
