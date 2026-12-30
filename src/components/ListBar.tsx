import styles from "./ListBar.module.css";
import { ONLY, type Only } from "./list-only";

// Over the backup cards: looks for some of them.
type Props = { typed: string; only: Only; counts: Record<Only, number>; onType: (typed: string) => void; onOnly: (only: Only) => void };
export default function ListBar({ typed, only, counts, onType, onOnly }: Props) {
  return (
    <div className={styles.bar} role="search">
      <label className={styles.find}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15.5 15.5 5 5" /></svg>
        <input type="search" aria-label="백업 카드 찾기" placeholder="이름, 종류, PC 찾기" value={typed} onChange={(e) => onType(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <div className={styles.only} role="group" aria-label="골라 보기">
        {ONLY.map(([id, name]) => <button key={id} type="button" aria-pressed={only === id} data-bad={(id === "failed" && counts[id] > 0) || undefined} onClick={() => onOnly(id)}>{name}<b>{counts[id]}</b></button>)}
      </div>
    </div>
  );
}
