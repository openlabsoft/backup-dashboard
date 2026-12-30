import Tip from "./Tip";
import { tr } from "@/i18n";
import { useNowAndThen } from "./now-and-then";
import styles from "./TabMark.module.css";

const FIRST = 600, FULL = 2600, NEXT = 1400, EVERY = 9000, LASTS = 900; // ms: one tab after the other, after DISK FULL, then a rest

// NEW on the edge of a tab, as long as nobody looked at what is new there, or DISK FULL, as long as there is not enough room. It takes no room from the tab. What is full comes first.
export default function TabMark({ full = [], news }: { full?: string[]; news: boolean }) {
  if (full.length) return <Tip inside className={`${styles.mark} ${styles.full}`} head={`${tr("용량이 얼마 안 남은 곳")} ${tr(`${full.length}곳`)}`} sub={full.join(", ")} tone="failed"><span>DISK </span>FULL</Tip>;
  return news ? <Tip inside className={`${styles.mark} ${styles.new}`} data-news="yes" head="새 소식">N<span>EW</span></Tip> : null;
}

// The ones with something new wave now and then, in turn.
export const useWaves = (news: string[], full: boolean) => useNowAndThen(() => document.querySelectorAll("[data-news]"), "wave", (i) => ({ first: (full ? FULL : FIRST) + i * NEXT, every: EVERY, lasts: LASTS }), `${news.join()} ${full}`);
