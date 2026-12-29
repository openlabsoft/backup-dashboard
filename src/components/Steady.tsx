import styles from "./Steady.module.css";

// A label that changes without its button changing size: every text it can have takes its place, and only one is seen.
export default function Steady({ of, now }: { of: string[]; now: string }) {
  return <span className={styles.steady}>{of.map((text) => <span key={text} data-now={text === now} aria-hidden={text !== now}>{text}</span>)}</span>;
}
