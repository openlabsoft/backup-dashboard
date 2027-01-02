import { useRef, useState } from "react";
import type { JobView } from "@/lib/types";
import styles from "./Backups.module.css";
import { nameOf } from "./kinds";
import { may } from "./me";
import { ask } from "./ask";
import Retype, { gleam } from "./Retype";
import field from "./Retype.module.css";

// The title of a card. A press on it changes the name: Enter or a click beside it keeps it, Esc does not.
export default function Name({ job }: { job: JobView }) {
  const name = nameOf(job);
  const [typing, setTyping] = useState(0); // while it is being changed: the how manieth time
  const button = useRef<HTMLButtonElement>(null);
  const [sent, setSent] = useState<{ from: string; to: string } | null>(null); // shown until the program tells the new one
  const [said, setSaid] = useState("");
  const shown = sent?.from === name ? sent.to : name;

  async function keep(to: string) {
    if (!to || to === name) return;
    setSent({ from: name, to });
    try {
      await ask(`/api/jobs/${job.id}`, "PUT", { rename: to });
      gleam(button.current);
    } catch (e) {
      setSent(null);
      setSaid((e as Error).message);
    }
  }

  return (
    <>
      <h2 className={field.home}>{may("edit") ? <button ref={button} type="button" className={styles.rename} title="이름 변경" onClick={() => { setSaid(""); setTyping(typing + 1); }}><span>{shown}</span></button> : shown}
        {typing > 0 && <Retype key={typing} className={styles.naming} from={shown} about="백업 이름" max={80} line="[data-name-line]" wide={300} onKeep={keep} onClose={() => setTyping(0)} />}
      </h2>
      {said && <p className={styles.failed} role="alert">{said}</p>}
    </>
  );
}
