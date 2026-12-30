import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ask } from "./ask";
import { Sign } from "./Icon";
import { may } from "./me";
import { PACE } from "./Version";
import { addCards, addPc, clear, connect, type Ends, runAll, setEnds, useVirtual } from "./pretend";
import look from "./Backups.module.css";
import styles from "./Virtual.module.css";

// Whether developer mode is on. Only the administrator is told.
export function useDev() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!may("admin")) return;
    const look = () => void ask<{ on: boolean }>("/api/settings/dev").then((a) => { setOn(a.on); if (!a.on) clear(); }, () => {});
    look();
    window.addEventListener(PACE, look);
    return () => window.removeEventListener(PACE, look);
  }, []);
  return on;
}

const PLACE = "backup-dev-place", EDGE = 6; // px it keeps from the edge of the window
const ENDS: [Ends, string][] = [["mixed", "섞어서"], ["ok", "성공"], ["failed", "실패"]];
type Place = { x?: number; y?: number; folded?: boolean }; // without x: at the side of the page
const kept = (): Place => { try { return JSON.parse(localStorage.getItem(PLACE) ?? "{}") as Place; } catch { return {}; } };

// What there is to try things out with in developer mode: PCs and backup cards that are only drawn. A small window that takes no room from the page:
// it is moved by its title, stays where it is while the page scrolls, and never leaves the window of the browser.
export default function Virtual() {
  const { pcs, jobs, ends } = useVirtual();
  const box = useRef<HTMLElement>(null);
  const [stored] = useState(kept);
  const place = useRef<Place>(stored);
  const [folded, setFolded] = useState(!!stored.folded);
  const off = pcs.some((p) => !p.online);

  const keep = (next: Place) => { place.current = { ...place.current, ...next }; try { localStorage.setItem(PLACE, JSON.stringify(place.current)); } catch { /* until the page closes */ } };
  const put = useCallback(() => {
    const it = box.current;
    if (!it) return;
    const wide = Math.min(document.documentElement.clientWidth, document.body.getBoundingClientRect().right), side = it.parentElement!.getBoundingClientRect().right - 8;
    const inside = (at: number, room: number) => Math.max(EDGE, Math.min(at, room - EDGE));
    it.style.left = `${inside(place.current.x ?? side, wide - it.offsetWidth)}px`;
    it.style.top = `${inside(place.current.y ?? 110, window.innerHeight - it.offsetHeight)}px`;
  }, []);
  useLayoutEffect(put, [put, folded]);
  useEffect(() => {
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  }, [put]);

  function grab(e: React.PointerEvent<HTMLElement>) {
    if (e.button || (e.target as Element).closest("button")) return;
    const title = e.currentTarget, at = box.current!.getBoundingClientRect(), dx = e.clientX - at.left, dy = e.clientY - at.top;
    title.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => { place.current = { ...place.current, x: m.clientX - dx, y: m.clientY - dy }; put(); };
    const drop = () => {
      title.removeEventListener("pointermove", move);
      const { left, top } = box.current!.getBoundingClientRect();
      if (place.current.x !== undefined) keep({ x: left, y: top });
    };
    title.addEventListener("pointermove", move);
    title.addEventListener("lostpointercapture", drop, { once: true });
  }

  return (
    <section ref={box} className={styles.bar} aria-label="개발 모드">
      <header onPointerDown={grab}><b>개발 모드</b><button type="button" aria-expanded={!folded} aria-label={folded ? "펼치기" : "접기"} title={folded ? "펼치기" : "접기"} onClick={() => { setFolded(!folded); keep({ folded: !folded }); }}><Sign of="down" /></button></header>
      {!folded && <div>
        <p><b>가상 PC</b><output>{pcs.length}</output><button type="button" aria-label="가상 PC 추가" title="가상 PC 추가" onClick={addPc}>+1</button></p>
        <p><b>가상 백업 카드</b><output>{jobs.length}</output><button type="button" aria-label="가상 백업 카드 5개 추가" title="가상 백업 카드 5개 추가" onClick={addCards}>+5</button></p>
        <label className={look.toggle}><b>가상 PC 연결 끊기</b><input type="checkbox" role="switch" checked={off} disabled={!pcs.length} onChange={(e) => connect(!e.target.checked)} /></label>
        <div className={styles.ends} role="group" aria-label="가상 백업 결과">{ENDS.map(([id, name]) => <button key={id} type="button" aria-pressed={ends === id} onClick={() => setEnds(id)}>{name}</button>)}</div>
        <button type="button" className={styles.run} disabled={!jobs.length} onClick={runAll}><Sign of="run" />가상 백업 시작</button>
        <button type="button" className={styles.clear} disabled={!pcs.length && !jobs.length} onClick={clear}><Sign of="remove" />가상 모두 삭제</button>
        <small>실제 백업에 영향 없음</small>
      </div>}
    </section>
  );
}
