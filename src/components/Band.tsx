import Arrow from "./Arrow";
import styles from "./Backups.module.css";
import look from "./Band.module.css";

// The title band of a box on a backup card. All of it folds the box, and the arrow at its end says so.
// `plain`: a line of a box that has no band, such as the one of a running backup.
export default function Band({ name, open, onOpen, plain, children }: { name: string; open: boolean; onOpen: (open: boolean) => void; plain?: boolean; children: React.ReactNode }) {
  return (
    <div className={plain ? look.line : `${styles.head} ${look.band}`} data-shut={!open || undefined} onClick={(e) => { if (!(e.target as Element).closest("button")) onOpen(!open); }}>
      {children}
      <Arrow open={open} name={name} onTurn={() => onOpen(!open)} />
    </div>
  );
}
