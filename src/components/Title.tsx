import { useRef } from "react";
import { tr } from "@/i18n";
import styles from "./Backups.module.css";
import { useNowAndThen } from "./now-and-then";
import Ring from "./Ring";

const big = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

// The name of the program, or while one of the backups runs that it does. Both have the room of the longer one, so that nothing beside it moves.
// Now and then a wave goes through the letters, like a scale played on them, and another time a wave of colour, but not while a backup runs.
export default function Title({ busy, dev, onPress }: { busy?: boolean; dev?: boolean; onPress?: () => void }) {
  const name = tr("백업 대시보드"), runs = big(tr("백업 중"));
  const text = busy ? runs : name;
  const title = useRef<HTMLHeadingElement>(null);
  const it = () => (title.current ? [title.current] : []);
  useNowAndThen(it, "tune", () => ({ first: 3000, every: 11000, lasts: 1000 + text.length * 110 }), text);
  useNowAndThen(() => (busy ? [] : it()), "tint", () => ({ first: 9000, every: 17000, lasts: 4100 + text.length * 130 }), text);
  return (
    <div className={styles.named}>
    <h1 ref={title} className={`${styles.tune} ${busy ? styles.runs : ""}`} aria-label={text} onClick={onPress} data-press={!!onPress || undefined}>
      <b aria-hidden="true">{[...text].map((letter, i) => <span key={`${text} ${i}`} style={{ "--i": i } as React.CSSProperties}>{letter === " " ? "\u00a0" : letter}</span>)}</b>
      {[name, runs].map((one) => <i key={one} aria-hidden="true" data-room={one} />)}
      {busy && <Ring wide edge />}
    </h1>
    {dev && <small>개발 모드</small>}
    </div>
  );
}
