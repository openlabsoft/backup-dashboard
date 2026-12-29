import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { JobView } from "@/lib/types";
import { type Mood, type Tool, tori } from "./fairy";
import styles from "./Tori.module.css";

const CONFETTI = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * 2 * Math.PI;
  return { "--x": `${Math.round(Math.cos(angle) * (52 + (i % 3) * 14))}px`, "--y": `${Math.round(Math.sin(angle) * (46 + (i % 4) * 10) - 26)}px`, "--c": ["#f2a65a", "#0c9a86", "#f27d8b", "#f4cf5d"][i % 4] } as React.CSSProperties;
});

function Body({ mood, tool = "" }: { mood: Mood; tool?: Tool }) {
  const shut = mood === "sleep";
  return (
    <svg className={styles.body} viewBox="0 0 120 132" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <defs>
        <linearGradient id="tori-nut" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ffdca3" /><stop offset="1" stopColor="#eeb067" /></linearGradient>
        <linearGradient id="tori-cap" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#2f9c8a" /><stop offset="1" stopColor="#0c6b5e" /></linearGradient>
      </defs>
      <g className={styles.wings} fill="#a9e4d9" fillOpacity="0.7" stroke="#5fbfae" strokeWidth="1.5">
        <g><path d="M36 74C14 50 2 56 5 70c2 11 16 15 31 12z" /><path d="M36 82C20 82 10 90 14 98c5 7 17 1 24-10z" /></g>
        <g><path d="M84 74c22-24 34-18 31-4-2 11-16 15-31 12z" /><path d="M84 82c16 0 26 8 22 16-5 7-17 1-24-10z" /></g>
      </g>
      <path d="M49 116v7M71 116v7" stroke="#b9793a" strokeWidth="6" />
      <path d="M28 58c-3 32 6 51 21 58q11 6 22 0c15-7 24-26 21-58z" fill="url(#tori-nut)" />
      <path d="M35 72c0 16 4 28 11 36" stroke="#fff" strokeOpacity="0.55" strokeWidth="4" />
      <path d="M60 22c-2-6 0-12 5-15" stroke="#7a5230" strokeWidth="5" />
      <path d="M65 9c6-8 17-8 22-3-5 7-15 9-22 3z" fill="#8ccf7a" />
      <path d="M22 58c-2-24 16-38 38-38s40 14 38 38c0 5-4 7-8 7H30c-4 0-8-2-8-7z" fill="url(#tori-cap)" />
      <path d="M34 39q6 6 12 0t12 0 12 0 12 0M27 51q6 6 11 0t11 0 11 0 11 0 11 0 11 0" stroke="#bfeee4" strokeOpacity="0.45" strokeWidth="2" />
      <ellipse cx="39" cy="91" rx="5" ry="3.2" fill="#f58f86" fillOpacity="0.65" /><ellipse cx="81" cy="91" rx="5" ry="3.2" fill="#f58f86" fillOpacity="0.65" />
      {shut || mood === "party" || mood === "relief"
        ? <path d={shut || mood === "relief" ? "M42 82q5 4 10 0M68 82q5 4 10 0" : "M42 84q5-7 10 0M68 84q5-7 10 0"} stroke="#3b2a1c" strokeWidth="3" />
        : <g className={styles.eyes}><g className={styles.look}><ellipse cx="47" cy="81" rx="4.8" ry="6.2" fill="#3b2a1c" /><ellipse cx="73" cy="81" rx="4.8" ry="6.2" fill="#3b2a1c" /><circle cx="48.8" cy="78.6" r="1.8" fill="#fff" /><circle cx="74.8" cy="78.6" r="1.8" fill="#fff" /></g></g>}
      {mood === "worry" && <path d="M40 72l10-3M80 72l-10-3" stroke="#3b2a1c" strokeWidth="2.6" />}
      {mood === "worry" ? <path d="M55 97q5-5 10 0" stroke="#3b2a1c" strokeWidth="2.6" />
        : mood === "party" ? <path d="M53 91h14c0 10-14 10-14 0z" fill="#a8443a" stroke="#3b2a1c" strokeWidth="2.2" />
        : shut ? <ellipse cx="60" cy="94" rx="3" ry="2.4" fill="#a8443a" />
        : <path d="M54 92q6 6 12 0" stroke="#3b2a1c" strokeWidth="2.6" />}
      {tool === "box"
        ? <g className={styles.box}><rect x="41" y="98" width="38" height="24" rx="4" fill="#c98d4f" /><path d="M41 106h38M60 98v24" stroke="#fff" strokeOpacity="0.55" strokeWidth="2.5" /><path d="M31 96q2 12 12 13M89 96q-2 12-12 13" stroke="#e2a259" strokeWidth="6" /></g>
        : tool === "can" ? <><g className={styles.can}><path d="M-8 82h26v22h-26z" fill="#5a9fd4" /><path d="M-8 86l-15-9" stroke="#5a9fd4" strokeWidth="5" /><path d="M-28 82l8-11" stroke="#3f7fb3" strokeWidth="4" /><path d="M18 84c12-2 12 16 0 15" stroke="#3f7fb3" strokeWidth="4" /></g><path d="M31 92q-6 4-9 1M88 92q3 8-3 13" stroke="#e2a259" strokeWidth="6" /></>
        : tool === "cloth" ? <><path d="M31 90q-6-8-3-18M89 90q6-8 3-18" stroke="#e2a259" strokeWidth="6" /><path d="M12 60q12-6 26 0l-2 16q-12-5-23 1z" fill="#ffe9a8" stroke="#eccb6a" strokeWidth="1.5" /></>
        : tool === "snack" ? <><g className={styles.nut}><path d="M53 92c0 9 4 13 7 14 3-1 7-5 7-14z" fill="#b9793a" /><path d="M51 92c0-6 4-8 9-8s9 2 9 8z" fill="#7a5230" /></g><path d="M31 92q4 12 20 8M89 92q-4 12-20 8" stroke="#e2a259" strokeWidth="6" /></>
        : mood === "party" || tool === "juggle" || tool === "dance" ? <path d="M31 88q-12-6-13-17M89 88q12-6 13-17" stroke="#e2a259" strokeWidth="6" />
        : <path d="M32 92q-3 8 3 13M88 92q3 8-3 13" stroke="#e2a259" strokeWidth="6" />}
    </svg>
  );
}

const DROPS = [0, 1, 2, 3, 4, 5];
const Acorn = () => <svg viewBox="0 0 20 24" width="15" height="18" aria-hidden="true"><path d="M3 9c0 8 4 12 7 14 3-2 7-6 7-14z" fill="#d9964a" /><path d="M1 10c0-6 4-7 9-7s9 1 9 7z" fill="#7a5230" /><path d="M10 3V0" stroke="#7a5230" strokeWidth="2.5" /></svg>;

// Draws Tori where fairy.ts says it is.
export default function Tori({ jobs, problem }: { jobs: JobView[]; problem: string }) {
  const view = useSyncExternalStore(tori.subscribe, tori.getView);
  const [through, setThrough] = useState(false); // a button is under it: the button gets the click
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { void tori.see(jobs, problem); }, [jobs, problem]);
  useEffect(() => tori.start(), []);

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
      if (far < 90) setThrough(document.elementsFromPoint(e.clientX, e.clientY).some((under) => !el.contains(under) && !!under.closest("button, a, input, select, textarea, label")));
    };
    addEventListener("pointermove", follow, { passive: true });
    return () => removeEventListener("pointermove", follow);
  }, [view.hidden]);

  if (view.hidden) return <button className={styles.call} onClick={() => tori.hide(false)} title="토리 부르기" aria-label="토리 부르기"><Body mood="idle" /></button>;
  const { x, y, ms, mood, tool, said, shine, bug } = view;
  const toLeft = x > scrollX + innerWidth / 2, below = view.under || y - scrollY < 230;
  // On a narrow window what it says would stick out at the side: moved back in by that much.
  const wide = Math.min(260, innerWidth - 60);
  const out = Math.max(0, toLeft ? scrollX + 8 - (x + 30 - wide) : x - 30 + wide - (scrollX + document.documentElement.clientWidth - 8));
  return (
    <div className={styles.sky}>
      {shine && <span key={shine.id} className={styles.shine} style={{ left: shine.x, top: shine.y, width: shine.w, height: shine.h }} aria-hidden="true"><i>✦</i><i>✦</i><i>✦</i></span>}
      {bug && (
        <span className={styles.bug} style={{ transform: `translate(${bug.x}px, ${bug.y}px)`, transitionDuration: `${bug.ms}ms` }} aria-hidden="true">
          <svg viewBox="0 0 30 24" width="30" height="24"><g className={styles.flap} fill="#f7a8c4"><path d="M15 12C10 0 0 2 2 9c1 4 7 5 13 3z" /><path d="M15 12C20 0 30 2 28 9c-1 4-7 5-13 3z" /><path d="M15 12c-6 0-10 4-8 8 2 3 7 0 8-8zM15 12c6 0 10 4 8 8-2 3-7 0-8-8z" fill="#f4cf5d" /></g><path d="M15 6v12M15 6l-3-4M15 6l3-4" stroke="#5a4636" strokeWidth="1.6" strokeLinecap="round" /></svg>
        </span>
      )}
      <div data-tori className={`${styles.tori} ${styles[mood] ?? ""} ${tool ? styles[`with-${tool}`] ?? "" : ""}`} style={{ transform: `translate(${x}px, ${y}px)`, transitionDuration: `${ms}ms` }}>
        {said && (
          <div className={`${styles.bubble} ${toLeft ? styles.toLeft : ""} ${below ? styles.below : ""}`} key={said} style={out ? { translate: `${toLeft ? out : -out}px 0` } : undefined}>
            <p role="status"><b>정원사 토리</b>{said}</p>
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
