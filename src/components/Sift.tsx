import { useLayoutEffect, useRef, useState } from "react";
import { Sign } from "./Icon";
import styles from "./Sift.module.css";
import Steady from "./Steady";

// What the list of the PCs needs beside it, so that nothing in its title line is cut off. In a narrow window that list has a line of its own, see Pcs.module.css.
const LIST = 340, NARROW = "(max-width: 780px)";
// How much room it takes among the tabs: with its names; only its pictures; or those, and the tabs closer together.
const FITS = ["full", "small", "tight"] as const;
type Toggle = { on: boolean; onChange: (on: boolean) => void };
type Fit = (typeof FITS)[number];

// How the backup cards are shown: each as one line, and whether the line that looks for some of them is there. `tabs`: it stands at the end of the tabs, and shrinks before the row needs scrolling.
// `away`: another tab is open. It keeps its place then, so that the tabs do not move.
export default function Sift({ on = false, brief, tabs, away, onChange, onBrief, summary, management, tools }: { on?: boolean; summary?: Toggle; management?: Toggle & { disks?: boolean }; tools?: Toggle; brief?: boolean; tabs?: boolean; away?: boolean; onChange?: (on: boolean) => void; onBrief?: () => void }) {
  const hasTools = !!tools, sifts = !!onChange, name = management?.disks ? "디스크 관리" : "파일 관리";
  const frame = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit>("full");
  useLayoutEffect(() => {
    const row = frame.current!.parentElement!;
    const look = () => {
      const it = frame.current!;
      if (tabs) {
        // Measure each layout before paint, keeping the smallest one if the row still scrolls.
        const was = it.dataset.fit;
        const next = FITS.find((one) => { it.dataset.fit = one; return row.scrollWidth <= row.clientWidth; }) ?? "tight";
        it.dataset.fit = was;
        return setFit(next);
      }
      // Beside the choice of a PC.
      const was = it.dataset.fit;
      it.dataset.fit = "full";
      const full = it.offsetWidth;
      it.dataset.fit = was;
      const gap = parseFloat(getComputedStyle(row).columnGap), checks = ([...row.children] as HTMLElement[]).slice(1).filter((one) => one !== it);
      const beside = matchMedia(NARROW).matches || !checks.length ? 0 : row.dataset.long ? LIST + gap : Math.min(LIST + gap, checks.reduce((sum, one) => sum + one.offsetWidth + gap, 0));
      setFit(full + gap + row.children[0].clientWidth + beside <= row.clientWidth ? "full" : "small");
    };
    look();
    const seen = new ResizeObserver(look);
    for (const one of [row, ...row.querySelectorAll(":scope > span, [data-word]")]) seen.observe(one);
    return () => seen.disconnect();
  }, [tabs, hasTools, sifts]);
  return (
    <div ref={frame} className={styles.sift} role="group" aria-label={onBrief ? "백업 카드 보기" : sifts ? "백업 파일" : "디스크"} data-sift="yes" data-tabs={tabs || undefined} data-fit={fit} data-away={away || undefined} inert={away}>
      {onBrief && <button type="button" aria-label={brief ? "카드 펼치기" : "카드 접기"} aria-pressed={brief} title={fit === "full" ? undefined : brief ? "카드 펼치기" : "카드 접기"} onClick={onBrief}><Sign of={brief ? "cards" : "lines"} /><span data-word="yes"><Steady of={["카드 접기", "카드 펼치기"]} now={brief ? "카드 펼치기" : "카드 접기"} /></span></button>}
      {onChange && <label title={fit === "full" ? undefined : "필터 표시"}>
        <input type="checkbox" aria-label="필터 표시" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8.500V20l-4-2v-5.500z" /></svg>
        <span data-word="yes">필터 표시</span>
      </label>}
      {summary && <label title={fit === "full" ? undefined : "요약 보기"}>
        <input type="checkbox" aria-label="요약 보기" checked={summary.on} onChange={(e) => summary.onChange(e.target.checked)} />
        <Sign of="stats" />
        <span data-word="yes">요약 보기</span>
      </label>}
      {management && <label title={fit === "full" ? undefined : name}>
        <input type="checkbox" aria-label={name} checked={management.on} onChange={(e) => management.onChange(e.target.checked)} />
        <Sign of={management.disks ? "disk" : "folder"} />
        <span data-word="yes">{name}</span>
      </label>}
      {tools && <label title={fit === "full" ? undefined : "보기"}>
        <input type="checkbox" aria-label="보기" checked={tools.on} onChange={(e) => tools.onChange(e.target.checked)} />
        <Sign of="lines" />
        <span data-word="yes">보기</span>
      </label>}
    </div>
  );
}
