import { block, explain } from "./explain";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ask } from "./ask";
import Arrow from "./Arrow";
import { Sign } from "./Icon";
import { may } from "./me";
import Fold from "./Fold";
import { slide } from "./slide";
import { PACE } from "./Version";
import type { Ends } from "@/lib/virtual-id";
import { bytesOf, CARDS, eachOf, type ListId, LISTS, listsOfEach, MANY as COUNTS, MOST_BYTES, type Scene, sizeText, tooBig, type Trouble, TROUBLES } from "@/lib/virtual-scene";
import { useVirtual } from "./virtual-line";
import look from "./Backups.module.css";
import styles from "./Virtual.module.css";

// Whether developer mode is on. Only the administrator is told.
export function useDev() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!may("admin")) return;
    const look = () => void ask<{ on: boolean }>("/api/settings/dev").then((a) => { setOn(a.on); }, () => {});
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
const PCS = [1, 3, 10, 100, 1000], EACH = [1, 5, 20, 100, 1000], RUNS: [number, string][] = [[30, "30번"], [100, "100번"], [365, "1년치"], [3650, "10년치"], [36500, "100년치"]], FILES = [3, 30, 100, 1000, 10000];
type Place = { x?: number; y?: number; folded?: boolean }; // without x: at the side of the page
const kept = (): Place => { try { return JSON.parse(localStorage.getItem(PLACE) ?? "{}") as Place; } catch { return {}; } };

// no: why one of them cannot be chosen now. It is pale then, and says so when it is pressed.
const Choice = <T,>({ name, of, now, no, onPick }: { name: string; of: [T, string][]; now: T; no?: (one: T) => string; onPick: (next: T) => void }) => (
  <div className={styles.choice}><b>{name}</b><div className={styles.ends} role="group" aria-label={name}>{of.map(([id, word]) => { const why = now !== id && no?.(id); return <button key={word} type="button" aria-pressed={now === id} data-pale={!!why || undefined} {...block(why)} onClick={() => onPick(id)}>{word}</button>; })}</div></div>
);

// What there is to try things out with in developer mode: PCs, backup cards, disks and drills that are only drawn, all at once as they were chosen or one by one. A small window that takes no room from the page:
// it is moved by its title, stays where it is while the page scrolls, and never leaves the window of the browser.
export default function Virtual() {
  const { pcs, cards, ends, phone } = useVirtual();
  const box = useRef<HTMLElement>(null);
  const [stored] = useState(kept);
  const place = useRef<Place>(stored);
  const [folded, setFolded] = useState(!!stored.folded);
  const [inside, setInside] = useState(!stored.folded); // still there until it has folded
  const inner = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("scene");
  const [scene, setScene] = useState<Scene>({ pcs: 3, cards: CARDS, runs: 30, files: 30, drills: true, troubles: [], lists: {} });
  const [more, setMore] = useState(false);
  const fill = (at: HTMLElement, id: ListId, many: number) => { const lists = { ...scene.lists, [id]: many }, no = tooBig({ ...scene, lists }); if (no) explain(at, no); else choose({ lists }); };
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
  // What is pressed here is done by the program, see server/virtual.ts.
  const press = (button: HTMLElement | null, what: string, more: object = {}) => ask("/api/settings/virtual/do", "POST", { what, ...more }).catch((e: Error) => { if (button) explain(button, e.message); });
  const make = (button: HTMLElement) => { ask("/api/settings/virtual/make", "POST", scene).catch((e: Error) => explain(button, e.message)); };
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
    const grown = new ResizeObserver(put); // it never leaves the window, also while something in it unfolds
    grown.observe(box.current!);
    return () => { window.removeEventListener("resize", put); grown.disconnect(); };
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
      <header onPointerDown={grab}><b>개발 모드</b><Arrow open={!folded} onTurn={() => { setFolded(!folded); setInside(true); keep({ folded: !folded }); }} /></header>
      {inside && <div ref={inner} inert={folded}>
        <div className={styles.tabs} role="group" aria-label="방법">{TABS.map(([id, name]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>)}</div>
        <div className={styles.pinned}>
          <div className={styles.size} data-off={tab !== "scene" || undefined}><b style={{ flex: 1, whiteSpace: "nowrap" }} ref={(label) => { if (!label) return; const fit = new ResizeObserver(() => { label.style.fontSize = ""; if (label.scrollWidth > label.clientWidth) label.style.fontSize = `${parseFloat(getComputedStyle(label).fontSize) * label.clientWidth / label.scrollWidth}px`; }); fit.observe(label.nextElementSibling!); return () => fit.disconnect(); }}>예상 테스트 데이터 용량</b><output><strong>{sizeText(bytesOf(scene))}</strong><span>{` / ${sizeText(MOST_BYTES)}`}</span></output></div>
          <label className={look.toggle}><b>앱에서도 보기</b><input type="checkbox" role="switch" checked={phone} onChange={(e) => press(e.target, "phone", { on: e.target.checked })} /></label>
        </div>
        {/* Both lie in the same place, so that nothing below them moves when the other one is chosen. */}
        <div className={styles.pages}>
          <div data-off={tab !== "scene" || undefined} inert={tab !== "scene"}>
            <Choice name="가상 PC" of={PCS.map((n) => [n, `${n}대`])} now={scene.pcs} no={(pcs) => tooBig({ ...scene, pcs })} onPick={(pcs) => choose({ pcs })} />
            <Choice name="백업 카드 (PC당)" of={EACH.map((n) => [n, `${n}개`])} now={scene.cards} no={(cards) => tooBig({ ...scene, cards })} onPick={(cards) => choose({ cards })} />
            <Choice name="카드마다 백업 횟수" of={RUNS} now={scene.runs} no={(runs) => tooBig({ ...scene, runs })} onPick={(runs) => choose({ runs })} />
            <Choice name="카드마다 백업 파일" of={FILES.map((n) => [n, `${n}개`])} now={scene.files} no={(files) => tooBig({ ...scene, files })} onPick={(files) => choose({ files })} />
            <Choice name="나머지 목록" of={COUNTS.map((n): [number | undefined, string] => [n, n ? `${n}개` : "없음"])} now={eachOf(scene.lists)} no={(n) => tooBig({ ...scene, lists: listsOfEach(n!) })} onPick={(n) => choose({ lists: listsOfEach(n!) })} />
            <div className={styles.choice}><b>문제 상황</b><div className={styles.checks}>{TROUBLES.map(([id, name]) => <label key={id}><input type="checkbox" checked={scene.troubles.includes(id)} onChange={(e) => trouble(id, e.target.checked)} />{name}</label>)}</div></div>
            <div className={styles.checks}><label><input type="checkbox" checked={scene.drills} onChange={(e) => choose({ drills: e.target.checked })} />복원 테스트 기록</label></div>
            <div className={styles.more}>
              <button type="button" className={styles.title} aria-expanded={more} onClick={() => setMore(!more)}><b>다른 목록</b><Arrow open={more} /></button>
              <Fold open={more}>{LISTS.map(([group, its]) => (
                <fieldset key={group} className={styles.lists}><legend>{group}</legend>{its.map(([id, name]) => (
                  <label key={id}><b>{name}</b><select className={look.choose} value={scene.lists?.[id] ?? 0} onChange={(e) => fill(e.target, id, Number(e.target.value))}>{COUNTS.map((n) => <option key={n} value={n}>{n ? `${n}개` : "없음"}</option>)}</select></label>
                ))}</fieldset>
              ))}</Fold>
            </div>
            <button type="button" className={styles.run} {...block(tooBig(scene))} onClick={(e) => make(e.currentTarget)}><Sign of="cards" />상황 만들기</button>
          </div>
          <div data-off={tab !== "by hand" || undefined} inert={tab !== "by hand"}>
            <p><b>가상 PC</b><output>{pcs.length}</output><button type="button" aria-label="가상 PC 추가" title="가상 PC 추가" onClick={(e) => press(e.currentTarget, "pcs", { n: 1 })}>+1</button><button type="button" aria-label="가상 PC 10대 추가" title="가상 PC 10대 추가" onClick={(e) => press(e.currentTarget, "pcs", { n: MANY })}>+10</button></p>
            <p><b>가상 백업 카드</b><output>{cards.total}</output><button type="button" aria-label="가상 백업 카드 5개 추가" title="가상 백업 카드 5개 추가" onClick={(e) => press(e.currentTarget, "cards")}>+5</button></p>
            <label className={look.toggle}><b>가상 PC 모두 연결</b><input type="checkbox" role="switch" checked={pcs.length > 0 && pcs.every((p) => p.online)} onChange={(e) => press(e.target, "connect", { online: e.target.checked })} /></label>
            <div className={styles.lines} role="group" aria-label="PC마다 연결">{pcs.map((p) => <label key={p.id} className={look.toggle}><b>{p.name}</b><input type="checkbox" role="switch" checked={p.online} onChange={(e) => press(e.target, "connect", { online: e.target.checked, pc: p.id })} /></label>)}</div>
          </div>
        </div>
        <Choice name="가상 백업 결과" of={ENDS} now={ends} onPick={(ends) => press(null, "ends", { ends })} />
        <button type="button" className={styles.start} {...block(!cards.total && "시작할 가상 백업 없음")} onClick={(e) => press(e.currentTarget, "run")}><Sign of="run" />가상 백업 시작</button>
        <button type="button" className={styles.clear} onClick={(e) => press(e.currentTarget, "clear")}><Sign of="remove" />가상 모두 삭제</button>
      </div>}
    </section>
  );
}
