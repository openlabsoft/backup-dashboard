import { block, explain, notSaved, unsaved } from "./explain";
import { useEffect, useState } from "react";
import { HIGHEST, LOWEST, type Limits as Values } from "@/lib/limits";
import { ask } from "./ask";
import styles from "./Backups.module.css";

type Names = [keyof Values, string][];
const NAMES: Names = [["keep", "백업 파일 최대 보관 개수"], ["skip", "제외할 폴더 개수"], ["places", "저장 위치 개수"]];

// How much can be entered in the settings of a backup, on this PC.
export default function Limits() {
  return <>
    <Form title="개수 제한" names={NAMES} />
    <Form title="새 버전 확인" names={[["again", "저장소 로그인 재시도 횟수"]]} />
  </>;
}
// How long any backup may take.
export function Longest() {
  return <Form title="백업 최대 시간" names={[["hours", "시간"]]} />;
}

function Form({ title, names }: { title: string; names: Names }) {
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
    if (!now || busy) return;
    const form = e.currentTarget, typed = Object.fromEntries(new FormData(form));
    setBusy(true);
    setSaid(null);
    try {
      setNow(await ask<Values>("/api/settings/limits", "PUT", typed));
      setSaid({ text: "저장 완료", good: true });
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
      notSaved(form.querySelector("button"), (e as Error).message);
    }
    setBusy(false);
  }
  return (
    <div className={styles.group}>
      <h3>{title}</h3>
      <form onInvalidCapture={unsaved} onSubmit={save}>
        <div className={styles.across}>
          {names.map(([id, name]) => <label key={id}>{name}<input key={now ? "known" : "asked"} name={id} type="number" min={LOWEST[id]} max={HIGHEST[id]} required readOnly={!now} onClick={(e) => { if (!now) explain(e.currentTarget, said?.text || "불러오는 중"); }} defaultValue={now?.[id]} /></label>)}
        </div>
        <div className={styles.actions}><button {...block(busy ? "저장하는 중" : !now && (said?.text || "불러오는 중"), busy || (!now && !said?.text))}>저장</button></div>
      </form>
      <p className={said?.good ? styles.ok : styles.failed} role="status">{said?.text ?? "\u00a0"}</p>
    </div>
  );
}
