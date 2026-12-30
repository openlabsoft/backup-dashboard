import { useRef, useState } from "react";
import form from "./Backups.module.css";
import Bubble from "./Bubble";
import { Sign } from "./Icon";
import styles from "./ListBar.module.css";
import { ONLY, type Only, type Order, ORDERS } from "./list-order";
import { may } from "./me";
import Steady from "./Steady";

// Over the backup cards: looks for some of them, says how they are sorted, and lets several be chosen at once.
type Props = { typed: string; only: Only; order: Order; counts: Record<Only, number>; picking: boolean; onType: (typed: string) => void; onOnly: (only: Only) => void; onOrder: (order: Order) => void; onPick: () => void };
export default function ListBar({ typed, only, order, counts, picking, onType, onOnly, onOrder, onPick }: Props) {
  return (
    <div className={styles.bar} role="search">
      <label className={styles.find}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15.5 15.5 5 5" /></svg>
        <input type="search" aria-label="백업 카드 찾기" placeholder="이름, 종류, PC 찾기" value={typed} onChange={(e) => onType(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <div className={styles.only} role="group" aria-label="골라 보기">
        {ONLY.map(([id, name]) => <button key={id} type="button" aria-pressed={only === id} data-bad={(id === "failed" && counts[id] > 0) || undefined} onClick={() => onOnly(id)}>{name}<b>{counts[id]}</b></button>)}
      </div>
      <select className={styles.order} aria-label="순서" value={order} onChange={(e) => onOrder(e.target.value as Order)}>{ORDERS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      {may("edit") && <button type="button" className={styles.many} aria-pressed={picking} onClick={onPick}>여러 개 고르기</button>}
    </div>
  );
}

// What is done with those that are chosen. It stays at the bottom of the window, and asks before anything begins.
const ACTS = [["run", "지금 백업", "시작"], ["on", "자동 백업 켜기", "켜기"], ["off", "자동 백업 끄기", "끄기"]] as const;
export type ManyAct = (typeof ACTS)[number][0];
export function ListPicked({ chosen, all, able, onAll, onAct, onClose }: { chosen: number; all: number; able: Record<ManyAct, number>; onAll: () => void; onAct: (act: ManyAct) => void; onClose: () => void }) {
  const [asks, setAsks] = useState<ManyAct | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const act = ACTS.find(([id]) => id === asks);
  const n = asks ? able[asks] : 0;
  const what = { run: `백업 카드 ${n}개를 차례로 백업`, on: `백업 카드 ${n}개의 자동 백업 켜기`, off: `백업 카드 ${n}개의 자동 백업 끄기` };
  const left = { run: `설정이 덜 되었거나 백업 중인 ${chosen - n}개 제외`, on: `이미 켜진 ${chosen - n}개 제외`, off: `이미 꺼진 ${chosen - n}개 제외` };
  return (
    <div ref={frame} className={styles.picked} role="toolbar" aria-label="고른 백업 카드">
      <b>{`${chosen}개 선택`}</b>
      <button type="button" disabled={!all} onClick={onAll}><Steady of={["모두 선택", "모두 해제"]} now={all > 0 && chosen === all ? "모두 해제" : "모두 선택"} /></button>
      <span className={styles.gap} />
      {ACTS.map(([id, name]) => <button key={id} type="button" className={id === "run" ? styles.go : undefined} disabled={!able[id]} aria-expanded={asks === id} onClick={() => setAsks(asks === id ? null : id)}>{id === "run" && <Sign of="run" />}{name}</button>)}
      <button type="button" onClick={onClose}>닫기</button>
      {act && n > 0 && <Bubble key={asks} frame={frame} onClose={() => setAsks(null)}>
        <div className={form.sure}>
          <b>{what[act[0]]}</b>
          <p>{chosen > n ? left[act[0]] : "\u00a0"}</p>
          <div>
            <button type="button" onClick={() => setAsks(null)}>취소</button>
            <button type="button" onClick={() => { setAsks(null); onAct(act[0]); }}>{act[2]}</button>
          </div>
        </div>
      </Bubble>}
    </div>
  );
}
