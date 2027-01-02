import { useSyncExternalStore } from "react";
import { explain } from "./explain";
import look from "./PageWidth.module.css";
import { pageWidth, USUAL } from "./page-width";

const SIDES = 40; // what stays free beside the page
const resized = (l: () => void) => { addEventListener("resize", l); return () => removeEventListener("resize", l); };
const room = () => document.documentElement.clientWidth;

// How wide the page is: it follows while the thumb moves. The far end is the width of the window.
export default function PageWidth() {
  const chosen = useSyncExternalStore(pageWidth.subscribe, pageWidth.get), wide = useSyncExternalStore(resized, room);
  const most = wide - SIDES, now = Math.min(chosen || most, most), narrow = most <= USUAL;
  const no = (e: React.MouseEvent<HTMLElement>) => explain(e.currentTarget, "창이 좁아 더 넓힐 수 없음");
  return (
    <div className={look.card} data-page-width>
      <span className={look.screen} aria-hidden="true">
        <span className={look.bar}><i /><i /><i /></span>
        <span className={look.page} style={{ width: `${Math.min(100, now / wide * 100)}%` }}><i /><span><i /><i /><i /></span><i /></span>
      </span>
      <div className={look.set}>
        <p><b>가로 폭</b><output>{`${Math.round(now).toLocaleString("en")}px`}</output></p>
        <span className={look.rail} onClick={narrow ? no : undefined}>
          <input type="range" aria-label="가로 폭" aria-valuetext={`${Math.round(now)}px`} min={USUAL} max={Math.max(most, USUAL + 1)} step={1} disabled={narrow} value={Math.max(now, USUAL)} style={{ "--at": narrow ? 0 : (now - USUAL) / (most - USUAL) } as React.CSSProperties}
            onKeyDown={(e) => { const by = { ArrowRight: 20, ArrowUp: 20, ArrowLeft: -20, ArrowDown: -20 }[e.key]; if (by) { e.preventDefault(); const next = Math.max(USUAL, now + by); pageWidth.set(next >= most ? 0 : next); } }}
            onChange={(e) => { const next = Number(e.target.value); pageWidth.set(next >= most ? 0 : Math.max(USUAL, Math.round(next / 10) * 10)); }} />
        </span>
        <div role="group" aria-label="가로 폭">
          <button type="button" aria-pressed={chosen === USUAL} onClick={() => pageWidth.set(USUAL)}>기본값</button>
          <button type="button" aria-pressed={chosen === 0} onClick={() => pageWidth.set(0)}>창에 맞추기</button>
        </div>
      </div>
    </div>
  );
}
