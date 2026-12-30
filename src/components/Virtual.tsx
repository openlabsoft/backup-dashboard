import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { VersionView } from "@/lib/types";
import { ask } from "./ask";
import { Sign } from "./Icon";
import { may } from "./me";
import { slide } from "./slide";
import { offer } from "./pretend-mcp";
import { PACE } from "./Version";
import { addCards, addPcs, CARDS, clear, connect, type Ends, learnVersion, make, runAll, type Scene, setEnds, type Trouble, TROUBLES, useVirtual } from "./pretend";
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
const MANY = 10; // PCs at once
const TABS = [["scene", "상황 만들기"], ["by hand", "직접 추가"]] as const;
const PCS = [1, 3, 10], RUNS: [number, string][] = [[30, "30번"], [100, "100번"], [365, "1년치"]], FILES = [3, 30, 100];
type Place = { x?: number; y?: number; folded?: boolean }; // without x: at the side of the page
const kept = (): Place => { try { return JSON.parse(localStorage.getItem(PLACE) ?? "{}") as Place; } catch { return {}; } };

const Choice = <T,>({ name, of, now, onPick }: { name: string; of: [T, string][]; now: T; onPick: (next: T) => void }) => (
  <div className={styles.choice}><b>{name}</b><div className={styles.ends} role="group" aria-label={name}>{of.map(([id, word]) => <button key={word} type="button" aria-pressed={now === id} onClick={() => onPick(id)}>{word}</button>)}</div></div>
);

// What there is to try things out with in developer mode: PCs, backup cards, disks and drills that are only drawn, all at once as they were chosen or one by one. A small window that takes no room from the page:
// it is moved by its title, stays where it is while the page scrolls, and never leaves the window of the browser.
export default function Virtual() {
  const { pcs, jobs, ends } = useVirtual();
  const box = useRef<HTMLElement>(null);
  const [stored] = useState(kept);
  const place = useRef<Place>(stored);
  const [folded, setFolded] = useState(!!stored.folded);
  const [inside, setInside] = useState(!stored.folded); // still there until it has folded
  const inner = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("scene");
  const [scene, setScene] = useState<Scene>({ pcs: 3, runs: 30, files: 30, drills: true, troubles: [] });
  const choose = (part: Partial<Scene>) => setScene({ ...scene, ...part });
  const trouble = (id: Trouble, on: boolean) => choose({ troubles: TROUBLES.map(([one]) => one).filter((one) => (one === id ? on : scene.troubles.includes(one))) });

  const keep = (next: Place) => { place.current = { ...place.current, ...next }; try { localStorage.setItem(PLACE, JSON.stringify(place.current)); } catch { /* until the page closes */ } };
  const put = useCallback(() => {
    const it = box.current;
    if (!it) return;
    const wide = Math.min(document.documentElement.clientWidth, document.body.getBoundingClientRect().right), side = it.parentElement!.getBoundingClientRect().right - 8;
    const inside = (at: number, room: number) => Math.max(EDGE, Math.min(at, room - EDGE));
    it.style.left = `${inside(place.current.x ?? side, wide - it.offsetWidth)}px`;
    it.style.top = `${inside(place.current.y ?? 110, window.innerHeight - it.offsetHeight)}px`;
  }, []);
  useEffect(() => { void ask<VersionView>("/api/version").then(({ number }) => learnVersion(number), () => {}); }, []);
  useEffect(offer, []);
  const was = useRef(folded);
  useLayoutEffect(() => {
    put(); // where there is room for all of it
    if (was.current === folded) return;
    was.current = folded;
    slide(inner.current!, !folded, () => { if (folded) setInside(false); });
  }, [put, folded]);
  useLayoutEffect(() => { if (!inside) put(); }, [put, inside]);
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
      <header onPointerDown={grab}><b>개발 모드</b><button type="button" aria-expanded={!folded} aria-label={folded ? "펼치기" : "접기"} title={folded ? "펼치기" : "접기"} onClick={() => { setFolded(!folded); setInside(true); keep({ folded: !folded }); }}><Sign of="down" /></button></header>
      {inside && <div ref={inner} inert={folded}>
        <div className={styles.tabs} role="group" aria-label="방법">{TABS.map(([id, name]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>)}</div>
        {/* Both lie in the same place, so that nothing below them moves when the other one is chosen. */}
        <div className={styles.pages}>
          <div data-off={tab !== "scene" || undefined} inert={tab !== "scene"}>
            <Choice name="가상 PC" of={PCS.map((n) => [n, `${n}대`])} now={scene.pcs} onPick={(pcs) => choose({ pcs })} />
            <Choice name="카드마다 백업 횟수" of={RUNS} now={scene.runs} onPick={(runs) => choose({ runs })} />
            <Choice name="카드마다 백업 파일" of={FILES.map((n) => [n, `${n}개`])} now={scene.files} onPick={(files) => choose({ files })} />
            <div className={styles.choice}><b>문제 상황</b><div className={styles.checks}>{TROUBLES.map(([id, name]) => <label key={id}><input type="checkbox" checked={scene.troubles.includes(id)} onChange={(e) => trouble(id, e.target.checked)} />{name}</label>)}</div></div>
            <div className={styles.checks}><label><input type="checkbox" checked={scene.drills} onChange={(e) => choose({ drills: e.target.checked })} />복원 훈련 기록</label></div>
            <button type="button" className={styles.run} onClick={() => make(scene)}><Sign of="cards" />상황 만들기</button>
            <small>{`PC마다 백업 카드 ${CARDS}개. 지금 있는 가상 자료는 삭제`}</small>
          </div>
          <div data-off={tab !== "by hand" || undefined} inert={tab !== "by hand"}>
            <p><b>가상 PC</b><output>{pcs.length}</output><button type="button" aria-label="가상 PC 추가" title="가상 PC 추가" onClick={() => addPcs(1)}>+1</button><button type="button" aria-label="가상 PC 10대 추가" title="가상 PC 10대 추가" onClick={() => addPcs(MANY)}>+10</button></p>
            <p><b>가상 백업 카드</b><output>{jobs.length}</output><button type="button" aria-label="가상 백업 카드 5개 추가" title="가상 백업 카드 5개 추가" onClick={addCards}>+5</button></p>
            <label className={look.toggle}><b>가상 PC 모두 연결</b><input type="checkbox" role="switch" checked={pcs.length > 0 && pcs.every((p) => p.online)} disabled={!pcs.length} onChange={(e) => connect(e.target.checked)} /></label>
            <div className={styles.lines} role="group" aria-label="PC마다 연결">{pcs.map((p) => <label key={p.id} className={look.toggle}><b>{p.name}</b><input type="checkbox" role="switch" checked={p.online} onChange={(e) => connect(e.target.checked, p.id)} /></label>)}</div>
          </div>
        </div>
        <Choice name="가상 백업 결과" of={ENDS} now={ends} onPick={setEnds} />
        <button type="button" className={styles.start} disabled={!jobs.length} onClick={runAll}><Sign of="run" />가상 백업 시작</button>
        <button type="button" className={styles.clear} disabled={!pcs.length && !jobs.length} onClick={clear}><Sign of="remove" />가상 모두 삭제</button>
        <small>실제 백업에 영향 없음</small>
      </div>}
    </section>
  );
}
