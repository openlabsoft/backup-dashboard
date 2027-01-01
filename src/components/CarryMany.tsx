import { useEffect, useMemo, useRef, useState } from "react";
import type { Standing } from "@/lib/disk-moves";
import type { Drive, JobView } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import base from "./Backups.module.css";
import Bubble from "./Bubble";
import { holds, stays, type Way } from "./Carry";
import styles from "./Carry.module.css";
import shell from "./Eggs.module.css";
import { buttonState, explain } from "./explain";
import type { Egg } from "./files-of";
import { bytes } from "./format";
import { HAS, SAME } from "./lines-of";
import Mark from "./Mark";
import { may } from "./me";
import part from "./Part.module.css";
import Popup from "./Popup";
import { type Goal, type Load, lookThere, sendMany, ships } from "./send-many";

// Several eggs that were put on a store together: how many there are and how much, and then once for all of them whether they are moved or copied, and what becomes of those that are there already.
export type Aim = { to?: Goal; why: string }; // why: what keeps this egg from that store
export type Shelf = { id: string; title: string; drive?: Pick<Drive, "s3">; pc: string; free?: number | null; no?: string }; // no: why nothing can be put there
const AT_ONCE = 6; // questions to the program at the same time
const count = (all: string[]) => [...Map.groupBy(all, (why) => why)].map(([why, its]) => [why, its.length] as const);

// None is left to send, as all lie there and are to stay: what is to be done then. Without the right to delete nothing can be overwritten.
export const allThere = () => (may("delete") ? "모두 이미 있음. 보내려면 덮어쓰기" : "모두 이미 있음");

// Of several eggs it is enough that one can go there; the others are left out, and that is told.
export const together = (all: string[]) => (all.includes("") ? "" : all.includes(HAS) ? HAS : all[0]);

// card: whose stores they are, where a card was chosen and not yet one of them.
const Arrow = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg>;
// way: what was chosen already; without it both can be done.
export default function CarryMany({ way: only, eggs, shelves, card, store, anchor, aim, cardOf, onBegin, onDone, onClose }: { way?: Way; eggs: Egg[]; shelves: Shelf[]; card?: string; store?: string; anchor?: HTMLElement; aim: (egg: Egg, store: string) => Aim; cardOf: (egg: Egg) => JobView; onBegin: (way: Way) => void; onDone: () => void; onClose: () => void }) {
  const frame = useRef(anchor ?? null), [picked, pick] = useState(() => { const free = shelves.filter((one) => !one.no); return store ?? (card !== undefined && free.length === 1 ? free[0].id : ""); }), [over, setOver] = useState(false);
  const shelf = shelves.find((one) => one.id === picked);
  // What can go there, as it was when it was put there.
  const plan = useMemo(() => picked ? eggs.map((egg) => ({ egg, ...aim(egg, picked) })) : [], [picked, eggs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [asked, setAsked] = useState<{ of: string; said: Map<string, Standing | Error> } | null>(null);
  useEffect(() => {
    const loads = plan.flatMap(({ egg, to, why }): Load[] => (to && (!why || why === HAS) && !holds(egg, cardOf(egg)) ? [{ egg, to }] : [])), said = new Map<string, Standing | Error>();
    let left = false, next = 0;
    const ask = async () => { while (!left && next < loads.length) { const load = loads[next++]; said.set(load.egg.id, await lookThere(load).catch((e: Error) => e)); } };
    void Promise.all(Array.from({ length: AT_ONCE }, ask)).then(() => { if (!left) setAsked({ of: picked, said }); });
    return () => { left = true; };
  }, [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const said = asked?.of === picked ? asked.said : undefined;
  const all = plan.map(({ egg, to, why: no }) => {
    const answer = said?.get(egg.id), spot = egg.spots[0];
    const why = holds(egg, cardOf(egg)) || (no === HAS ? "" : no) || (to && !to.depot && ships({ egg, to }) ? "공용 저장소 선택" : "") || (answer instanceof Error ? answer.message : answer?.same ? SAME : "");
    const mark = answer && !(answer instanceof Error) ? answer.there?.mark : undefined;
    return { egg, to, why, mark, fixed: why ? "" : stays(spot, true) };
  });
  const open = all.filter((one) => !one.why), there = open.filter(({ mark }) => mark), goes = open.filter(({ mark }) => over || !mark), full = open.length > 0 && there.length === open.length;
  const of = { copy: goes, move: goes.filter(({ fixed }) => !fixed) }, left = count([...all.flatMap(({ why }) => (why ? [why] : [])), ...goes.flatMap(({ fixed }) => (fixed ? [fixed] : []))]);
  const size = (some: { egg: Egg }[]) => some.reduce((n, { egg }) => n + (egg.size ?? 0), 0);
  const no = (way: Way) => {
    if (!picked) return "저장소 선택";
    if (!said) return "확인 중";
    if (way === "move" && !may("delete")) return "삭제 권한 없음";
    if (!of[way].length) return full && !over ? allThere() : left[0]?.[0] ?? "이미 있음";
    if (shelf?.free != null && !eggs[0].job.id.startsWith(OURS) && size(of[way].filter(({ mark }) => !mark)) > shelf.free) return "용량 부족";
    return "";
  };
  const go = (way: Way) => {
    if (no(way)) return;
    onBegin(way);
    void sendMany(of[way].map(({ egg, to, mark }) => ({ egg, to: to!, over: mark })), way, onDone);
    onClose();
  };
  const action = (way: Way) => {
    const reason = no(way);
    return <button type="button" data-none={(!!said && !of[way].length) || undefined} className={reason ? shell.unavailable : way === (only ?? "move") ? base.primary : undefined} {...buttonState(reason, !said && picked ? "busy" : "unavailable")} onClick={() => go(way)}>{`${way === "move" ? "이동" : "복사"}${eggs.length > 1 ? ` (${of[way].length})` : ""}`}</button>;
  };
  const body = <div className={`${styles.carry} ${anchor ? styles.quick : ""}`} data-route="true">
    <div className={styles.route}>
      <b title={eggs.length > 1 ? undefined : eggs[0].name}>{eggs.length > 1 ? `${eggs.length}개, ${bytes(size(eggs.map((egg) => ({ egg }))))}` : eggs[0].name}</b>
      {card !== undefined && <p><Arrow /><span data-card>{card}</span></p>}
      {anchor && card === undefined && shelf && <p><Arrow /><Mark drive={shelf.drive} size={16} /><span>{shelf.title}</span></p>}
    </div>
    {(!anchor || card !== undefined) && <div className={styles.list} role="radiogroup" aria-label="영구 저장소">{shelves.map(({ id, title, drive, pc, no }) => <label key={id} data-off={!!no || undefined}><input type="radio" name="to" checked={id === picked} onChange={(e) => { if (no) return explain(e.currentTarget, no); pick(id); }} /><Mark drive={drive} size={18} /><b>{title}</b><span>{pc || "\u00a0"}</span>{no && <em>{no}</em>}</label>)}</div>}
    {there.length > 0 && <div className={styles.exist}>
      <b>{`이미 있는 파일 ${there.length}개`}</b>
      <div className={part.whose} role="radiogroup" aria-label="이미 있는 파일">{[false, true].map((value) => <label key={String(value)}><input type="radio" name="existing-many" checked={value === over} onChange={(e) => { if (value && !may("delete")) return explain(e.currentTarget, "삭제 권한 없음"); setOver(value); }} />{value ? "덮어쓰기" : "건너뛰기"}</label>)}</div>
      {full && <small>{over ? "\u00a0" : allThere()}</small>}
    </div>}
    {left.length > 0 && <dl className={styles.left}>{left.map(([why, n]) => <div key={why}><dt>{why === SAME ? "지금 위치" : why}</dt><dd>{`${n}개 제외`}</dd></div>)}</dl>}
    <footer>{only !== "copy" && action("move")}{only !== "move" && action("copy")}<button type="button" onClick={onClose}>취소</button></footer>
  </div>;
  if (anchor) return <Bubble frame={frame} at="" followSize onClose={onClose}>{body}</Bubble>;
  return <Popup kept title={only === "move" ? "영구 저장소로 이동" : only ? "영구 저장소에 복사" : "복사, 이동"} sign={only === "move" ? "open" : "copy"} onClose={onClose}>{body}</Popup>;
}