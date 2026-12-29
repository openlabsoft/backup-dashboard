import { useState } from "react";
import type { JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { Sign } from "./Icon";
import { TYPE_NAME } from "./JobForm";
import { may } from "./me";
import { ask } from "./SignIn";

// The title of a card. A press on it changes the name: Enter or a click beside it keeps it, Esc does not.
export default function Name({ job }: { job: JobView }) {
  const name = job.name || TYPE_NAME[job.type];
  const [typed, setTyped] = useState<string | null>(null); // while it is being changed
  const [sent, setSent] = useState<{ from: string; to: string } | null>(null); // shown until the program tells the new one
  const [said, setSaid] = useState("");
  const shown = sent?.from === name ? sent.to : name;

  async function keep() {
    const to = typed?.trim() ?? "";
    setTyped(null);
    if (!to || to === name) return;
    setSent({ from: name, to });
    try {
      await ask(`/api/jobs/${job.id}`, "PUT", { rename: to });
    } catch (e) {
      setSent(null);
      setSaid((e as Error).message);
    }
  }

  if (typed !== null) return (
    <h2 className={styles.naming}>
      <input autoFocus aria-label="백업 이름" value={typed} maxLength={80} onFocus={(e) => e.target.select()} onChange={(e) => setTyped(e.target.value)} onBlur={keep} onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return; // a letter of Korean is not finished yet
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setTyped(null);
      }} />
    </h2>
  );
  return (
    <>
      <h2>{may("edit") ? <button type="button" className={styles.rename} title="누르면 이름을 바꿀 수 있습니다" onClick={() => { setSaid(""); setTyped(shown); }}><span>{shown}</span><Sign of="pen" /></button> : shown}</h2>
      {said && <p className={styles.failed} role="alert">{said}</p>}
    </>
  );
}
