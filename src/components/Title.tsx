import { useRef } from "react";
import { tr } from "@/i18n";
import styles from "./Backups.module.css";
import { useNowAndThen } from "./now-and-then";
import Ring from "./Ring";

// Now and then a wave goes through the letters, like a scale played on them, and another time a wave of colour.
export default function Title({ busy, dev }: { busy?: boolean; dev?: boolean }) {
  const text = tr("백업 대시보드");
  const title = useRef<HTMLHeadingElement>(null);
  const it = () => (title.current ? [title.current] : []);
  useNowAndThen(it, "tune", () => ({ first: 3000, every: 11000, lasts: 1000 + text.length * 110 }), text);
  useNowAndThen(it, "tint", () => ({ first: 9000, every: 17000, lasts: 4100 + text.length * 130 }), text);
  return (
    <div className={styles.named}>
    <h1 ref={title} className={styles.tune} aria-label={text}>
      {[...text].map((letter, i) => <span key={i} aria-hidden="true" style={{ "--i": i } as React.CSSProperties}>{letter === " " ? "\u00a0" : letter}</span>)}
      {busy && <Ring wide />}
    </h1>
    {dev && <small>개발 모드</small>}
    </div>
  );
}
