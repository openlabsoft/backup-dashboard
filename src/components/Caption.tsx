import styles from "./Backups.module.css";

export default function Caption({ text, example }: { text: string; example?: string }) {
  return (
    <span className={styles.caption}>
      {text}
      {example && <span className={styles.example}>{example}</span>}
    </span>
  );
}
