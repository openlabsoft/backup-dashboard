import { useSyncExternalStore } from "react";
import { tori } from "./fairy";
import styles from "./Tori.module.css";

const PETALS = ["#f27d8b", "#f4b94a", "#9a86e0", "#ff9a6b", "#6db8ea"];

function Bloom({ kind }: { kind: number }) {
  const c = PETALS[kind];
  return (
    <svg viewBox="0 0 24 36" width="24" height="36" fill="none" strokeLinecap="round" aria-hidden="true">
      <path d="M12 36V14" stroke="#4d9d63" strokeWidth="2.2" />
      <path d="M12 29c-6 0-7-5-7-5s6-1 7 5zM12 26c5 0 7-4 7-4s-6-2-7 4z" fill="#6cbf7c" />
      {kind % 5 === 0 || kind === 3
        ? <path d="M5 4c3 1 4 3 4 3s1-4 3-6c2 2 3 6 3 6s1-2 4-3c1 7-1 13-7 13S4 11 5 4z" fill={c} />
        : <><g fill={c}>{[0, 72, 144, 216, 288].map((turn) => <ellipse key={turn} cx="12" cy="5" rx="3.6" ry="4.6" transform={`rotate(${turn} 12 10)`} />)}</g><circle cx="12" cy="10" r="3" fill="#fff3c4" /></>}
    </svg>
  );
}

// The flowers Tori has grown along the bottom of one card.
export default function Garden({ job }: { job: string }) {
  const flowers = useSyncExternalStore(tori.subscribe, tori.getFlowers);
  const hidden = useSyncExternalStore(tori.subscribe, () => tori.getView().hidden); // not all of it, which changes all the time
  if (hidden) return null;
  return <>{flowers.filter((f) => f.job === job).map((f) => <span key={`${f.id}-${f.wet}`} className={`${styles.flower} ${f.wet ? styles.wet : ""}`} style={{ "--at": f.at, "--size": f.size } as React.CSSProperties}><Bloom kind={f.kind} /></span>)}</>;
}
