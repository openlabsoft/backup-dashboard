import { useLayoutEffect, useRef } from "react";
import styles from "./Rate.module.css";

const LARGEST = 52, LEAST = 4; // px across; percent of the circle that a failure takes at least, so that it is seen

// How much succeeded and failed, as a circle. The numbers stand beside it. Without a backup it is empty.
export function Rate({ n, ok }: { n: number; ok: number }) {
  const bad = n > ok ? Math.max(LEAST, ((n - ok) / n) * 100) : 0;
  return (
    <svg className={styles.rate} viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="15" />
      {n > 0 && bad < 100 && <circle className={styles.ok} cx="18" cy="18" r="15" pathLength="100" strokeDasharray={`${100 - bad} ${bad}`} />}
      {bad > 0 && <circle className={styles.bad} cx="18" cy="18" r="15" pathLength="100" strokeDasharray={`${bad} ${100 - bad}`} strokeDashoffset={bad} />}
    </svg>
  );
}

// The circles take only room that the words leave, at the end of their tiles: as large as fits in all of them, at the same place, and as near the middle as can be.
export function useRates() {
  const frame = useRef<HTMLDListElement>(null);
  useLayoutEffect(() => {
    const all = frame.current!;
    const look = () => {
      const tiles = Array.from(all.children).filter((tile) => tile.querySelector(`.${styles.rate}`)), range = document.createRange();
      const { width, height } = tiles[0].getBoundingClientRect(), pad = parseFloat(getComputedStyle(tiles[0]).paddingInlineEnd), rtl = getComputedStyle(all).direction === "rtl", gap = Math.min(8, pad);
      const lines = tiles.flatMap((tile) => {
        const box = tile.getBoundingClientRect(), words = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT), rects = [];
        while (words.nextNode()) {
          if (!words.currentNode.textContent!.trim()) continue;
          range.selectNodeContents(words.currentNode);
          for (const r of range.getClientRects()) rects.push({ top: r.top - box.top, bottom: r.bottom - box.top, free: (rtl ? r.left - box.left : box.right - r.right) - pad - gap });
        }
        return rects;
      });
      let size = Math.floor(Math.min(LARGEST, height - 8, width - 2 * pad)), top = 0;
      for (; size > 0; size--) {
        const tops = [];
        for (let y = 4; y <= height - size - 4; y++) if (lines.every((l) => l.free >= size || l.bottom <= y || l.top >= y + size)) tops.push(y);
        if (!tops.length) continue;
        const middle = (height - size) / 2;
        top = tops.reduce((a, b) => (Math.abs(b - middle) < Math.abs(a - middle) ? b : a));
        break;
      }
      all.style.setProperty("--rate", `${size}px`);
      all.style.setProperty("--rate-top", `${top}px`);
    };
    look();
    const seen = new ResizeObserver(look);
    seen.observe(all);
    return () => seen.disconnect();
  }); // after every drawing: the words may be others
  return frame;
}
