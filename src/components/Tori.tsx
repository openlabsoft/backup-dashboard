import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { JobView } from "@/lib/types";
import { tori } from "./fairy";
import Body from "./ToriBody";
import styles from "./Tori.module.css";

const CONFETTI = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * 2 * Math.PI;
  return { "--x": `${Math.round(Math.cos(angle) * (52 + (i % 3) * 14))}px`, "--y": `${Math.round(Math.sin(angle) * (46 + (i % 4) * 10) - 26)}px`, "--c": ["#f2a65a", "#0c9a86", "#f27d8b", "#f4cf5d"][i % 4] } as React.CSSProperties;
});

const DROPS = [0, 1, 2, 3, 4, 5];
const Acorn = () => <svg viewBox="0 0 20 24" width="15" height="18" aria-hidden="true"><path d="M3 9c0 8 4 12 7 14 3-2 7-6 7-14z" fill="#d9964a" /><path d="M1 10c0-6 4-7 9-7s9 1 9 7z" fill="#7a5230" /><path d="M10 3V0" stroke="#7a5230" strokeWidth="2.5" /></svg>;

// Draws Tori where fairy.ts says it is.
export default function Tori({ jobs, problem, checks }: { jobs: JobView[]; problem: string; checks: Record<string, { problems?: string[] | null }> }) {
  const view = useSyncExternalStore(tori.subscribe, tori.getView);
  const [through, setThrough] = useState(false); // a button is under it: the button gets the click
  const box = useRef<HTMLDivElement>(null), sky = useRef<HTMLDivElement>(null);
  useEffect(() => { void tori.see(jobs, problem); }, [jobs, problem]);
  useEffect(() => { tori.checked(checks); }, [checks]);
  useEffect(() => tori.start(), []);

  // Over an open popup only what is a popover itself can be seen.
  useLayoutEffect(() => {
    const node = sky.current;
    if (!view.raised || !node) return;
    node.popover = "manual";
    node.showPopover();
    return () => { node.popover = null; };
  }, [view.raised, view.hidden]);

  // The eyes follow the mouse.
  useEffect(() => {
    if (view.hidden) return;
    const follow = (e: PointerEvent) => {
      const el = box.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height * 0.6);
      const far = Math.hypot(x, y) || 1, reach = Math.min(1, far / 160);
      el.style.setProperty("--look-x", `${(x / far) * 3.2 * reach}px`);
      el.style.setProperty("--look-y", `${(y / far) * 2.6 * reach}px`);
      if (far < 90) setThrough(document.elementsFromPoint(e.clientX, e.clientY).some((under) => !el.contains(under) && !!under.closest("button, a, input, select, textarea, label, summary, [role=button], [data-lies]")));
    };
    addEventListener("pointermove", follow, { passive: true });
    return () => removeEventListener("pointermove", follow);
  }, [view.hidden]);

  if (view.hidden) return <button className={styles.call} onClick={() => tori.hide(false)} title="토리 부르기" aria-label="토리 부르기"><Body mood="idle" /></button>;
  const { x, y, ms, mood, tool, said, shine, bug, still } = view;
  const toLeft = still || x > scrollX + innerWidth / 2, below = !still && (view.under || y - scrollY < 230);
  // On a narrow window what it says would stick out at the side: moved back in by that much.
  const wide = Math.min(260, innerWidth - 60);
  const out = still ? 0 : Math.max(0, toLeft ? scrollX + 8 - (x + 30 - wide) : x - 30 + wide - (scrollX + Math.min(document.documentElement.clientWidth, document.body.getBoundingClientRect().right) - 8));
  return (
    <div ref={sky} className={styles.sky} data-sky>
      {shine && <span key={shine.id} className={styles.shine} style={{ left: shine.x, top: shine.y, width: shine.w, height: shine.h }} aria-hidden="true"><i>✦</i><i>✦</i><i>✦</i></span>}
      {bug && (
        <span className={styles.bug} style={{ transform: `translate(${bug.x}px, ${bug.y}px)`, transitionDuration: `${bug.ms}ms` }} aria-hidden="true">
          <svg viewBox="0 0 30 24" width="30" height="24"><g className={styles.flap} fill="#f7a8c4"><path d="M15 12C10 0 0 2 2 9c1 4 7 5 13 3z" /><path d="M15 12C20 0 30 2 28 9c-1 4-7 5-13 3z" /><path d="M15 12c-6 0-10 4-8 8 2 3 7 0 8-8zM15 12c6 0 10 4 8 8-2 3-7 0-8-8z" fill="#f4cf5d" /></g><path d="M15 6v12M15 6l-3-4M15 6l3-4" stroke="#5a4636" strokeWidth="1.6" strokeLinecap="round" /></svg>
        </span>
      )}
      <div data-tori className={`${styles.tori} ${still ? styles.still : ""} ${styles[mood] ?? ""} ${tool ? styles[`with-${tool}`] ?? "" : ""}`} style={still ? undefined : { transform: `translate(${x}px, ${y}px)`, transitionDuration: `${ms}ms` }}>
        {said && (
          <div className={`${styles.bubble} ${toLeft ? styles.toLeft : ""} ${below ? styles.below : ""}`} key={said} style={out ? { translate: `${toLeft ? out : -out}px 0` } : undefined}>
            <p role="status"><b>정원사 토리</b>{said.split("\n").map((part, i) => <Fragment key={i}>{i > 0 && " "}<span>{part}</span></Fragment>)}</p>
            <button onClick={() => tori.hide(true)}>숨기기</button>
          </div>
        )}
        <div className={styles.stand} ref={box}>
          {view.party > 0 && mood === "party" && CONFETTI.map((style, i) => <i key={`${view.party}-${i}`} className={styles.bit} style={style} />)}
          {mood === "sleep" && <span className={styles.zzz} aria-hidden="true"><i>z</i><i>z</i><i>z</i></span>}
          {(tool === "can" || tool === "pee") && DROPS.map((i) => <i key={i} className={tool === "can" ? styles.drop : styles.wee} style={{ animationDelay: `${i * 0.11}s` }} />)}
          {tool === "juggle" && [0, 1, 2, 3].map((i) => <i key={i} className={styles.orbit} style={{ animationDelay: `${i * -0.3}s` }}><Acorn /></i>)}
          {(tool === "dance" || tool === "heart") && [0, 1, 2].map((i) => <i key={i} className={`${styles.rise} ${tool === "heart" ? styles.love : ""}`} style={{ left: `${12 + i * 32}%`, animationDelay: `${i * 0.5}s` }}>{tool === "heart" ? "♥" : "♪♫♬"[i]}</i>)}
          {tool === "dig" && DROPS.map((i) => <i key={i} className={styles.soil} style={{ animationDelay: `${i * 0.12}s` }} />)}
          <button className={`${styles.touch} ${view.spin ? styles.spin : ""}`} key={view.spin} onClick={tori.poke} aria-label="토리에게 물어보기" style={through ? { pointerEvents: "none" } : undefined}><Body mood={mood} tool={tool} /></button>
        </div>
      </div>
    </div>
  );
}
