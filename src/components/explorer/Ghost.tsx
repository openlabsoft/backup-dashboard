import { bytes } from "../format";
import { SAME } from "../lines-of";
import styles from "./Acts.module.css";
import Picture from "./Picture";
import { useHeld } from "./take";

// What is taken with the mouse, at the pointer: what it is, and where it would go or why it cannot.
export default function Ghost({ at }: { at: React.RefObject<HTMLDivElement | null> }) {
  const held = useHeld(), entries = held?.party.entries ?? [], aim = held?.aim, size = entries.reduce((n, one) => n + (one.bytes ?? 0), 0);
  return (
    <div ref={at} className={styles.ghost} hidden={!held} aria-hidden="true">
      <i>{entries.slice(0, 3).map((one) => <Picture key={one.path} of={one} size={44} />)}</i>
      {entries.length > 1 && <em>{entries.length}</em>}
      <p>{aim?.why ? <span>{aim.why === SAME ? "지금 위치" : aim.why}</span> : <>{aim && <b data-keep>{aim.title}</b>}<span>{size ? `${entries.length}개, ${bytes(size)}` : `${entries.length}개`}</span></>}</p>
    </div>
  );
}
