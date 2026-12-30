import { useLayoutEffect, useRef, useState } from "react";
import styles from "./Sift.module.css";

// How much room it takes among the tabs: with its name; only its picture; or that, and the tabs closer together.
type Fit = "full" | "small" | "tight";
const SMALL = 42, NARROW = 8; // px; NARROW: beside the name of a tab when they are closer together. The same as in the styles

// How many lines boxes of these widths need, one after the other.
function linesOf(widths: number[], room: number, gap: number) {
  let lines = 1, at = 0;
  for (const width of widths) {
    if (at && at + gap + width > room) { lines++; at = width; } else at += (at ? gap : 0) + width;
  }
  return lines;
}

// Whether the line that looks for some of the backup cards is shown. `tabs`: it stands at the end of the tabs, and never makes them need another line if that can be helped.
// `away`: another tab is open. It keeps its place then, so that the tabs do not move.
export default function Sift({ on, tabs, away, onChange }: { on: boolean; tabs?: boolean; away?: boolean; onChange: (on: boolean) => void }) {
  const frame = useRef<HTMLLabelElement>(null), word = useRef<HTMLSpanElement>(null);
  const spare = useRef(0); // what a tab gets narrower
  const [fit, setFit] = useState<Fit>("full");
  useLayoutEffect(() => {
    if (!tabs) return;
    const row = frame.current!.parentElement!;
    const look = () => {
      const all = [...row.querySelectorAll<HTMLElement>(":scope > span")], tight = frame.current!.dataset.fit === "tight";
      if (!all.length) return;
      if (!tight) spare.current = Math.max(0, 2 * (parseFloat(getComputedStyle(all[0].firstElementChild!).paddingInlineStart) - NARROW));
      const pad = getComputedStyle(row), gap = parseFloat(pad.columnGap), room = row.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
      const saved = all.map((one) => one.childElementCount * spare.current), wide = all.map((one, i) => one.getBoundingClientRect().width + (tight ? saved[i] : 0)), least = linesOf(wide, room, gap);
      const full = Math.ceil(word.current!.getBoundingClientRect().width) + 74; // the box, the picture and what is around them
      setFit(linesOf([...wide, full], room, gap) <= least ? "full" : linesOf([...wide, SMALL], room, gap) <= least ? "small" : linesOf([...wide.map((w, i) => w - saved[i]), SMALL], room, gap) <= least ? "tight" : "small");
    };
    look();
    const seen = new ResizeObserver(look);
    for (const one of [row, word.current!, ...row.querySelectorAll(":scope > span")]) seen.observe(one);
    return () => seen.disconnect();
  }, [tabs]);
  return (
    <label ref={frame} className={styles.sift} data-sift="yes" data-tabs={tabs || undefined} data-fit={fit} data-away={away || undefined} inert={away} title={fit === "full" ? undefined : "필터 표시"}>
      <input type="checkbox" aria-label="필터 표시" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8.500V20l-4-2v-5.500z" /></svg>
      <span ref={word}>필터 표시</span>
    </label>
  );
}
