import { explain } from "./explain";
import { useEffect, useRef, useState } from "react";
import Retype, { gleam } from "./Retype";
import field from "./Retype.module.css";
import styles from "./Label.module.css";

// A name that a press makes a field to type in. Enter or a click beside it keeps it, Esc does not; left empty it is called by its number again.
export default function Label({ name, own, about, onKeep }: { name: string; own: string; about: string; onKeep?: (name: string) => Promise<unknown> }) {
  const [typing, setTyping] = useState(0); // while it is being changed: the how manieth time
  const [sent, setSent] = useState<{ from: string; to: string } | null>(null); // shown until the program tells the new one
  const button = useRef<HTMLButtonElement>(null);
  const [said, setSaid] = useState("");
  useEffect(() => { if (said && button.current) explain(button.current, said); }, [said]);
  const shown = sent?.from === name && sent.to ? sent.to : name;
  if (!onKeep) return <span className={styles.name}>{name}</span>;
  async function keep(to: string) {
    if (to === own || (!own && to === name)) return;
    setSent({ from: name, to });
    try {
      await onKeep!(to);
      gleam(button.current);
    } catch (e) {
      setSent(null);
      setSaid((e as Error).message);
    }
  }
  return (
    <span className={`${styles.box} ${field.home}`}>
      <button ref={button} type="button" className={styles.name} title={said || about} data-bad={!!said || undefined} onClick={() => { setSaid(""); setTyping(typing + 1); }}><span>{shown}</span><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19z" /></svg></button>
      {typing > 0 && <Retype key={typing} className={styles.typing} from={own || name} about={about} max={40} onKeep={keep} onClose={() => setTyping(0)} />}
    </span>
  );
}
