import { useEffect, useEffectEvent, useRef, useState } from "react";
import { zipOf } from "@/lib/explore-path";
import type { ExploreGoal, FreeAct, FreeCheck, FreeItem } from "@/lib/explore-types";
import base from "../Backups.module.css";
import Bubble from "../Bubble";
import type { Way } from "../Carry";
import { allThere } from "../CarryMany";
import carry from "../Carry.module.css";
import shell from "../Eggs.module.css";
import { buttonState, explain } from "../explain";
import { SAME } from "../lines-of";
import part from "../Part.module.css";
import Popup from "../Popup";
import styles from "./Acts.module.css";
import { checkFree, goFree } from "./outside";
import { goalAt, type Party } from "./moves";
import type { Wish } from "./Put";
import { Folder } from "./signs";
import { Left, What } from "./What";

// The windows of what lies outside of the stores, while that can be changed.
type Its = { pcName: string; onDone: () => void; onClose: () => void };
type Puts = Its & { wish: Wish; onBegin: (way: Way) => void };
const pathsOf = (party: Party) => party.entries.map((one) => one.path);
const sizeOf = (some: FreeItem[]) => some.reduce((n, one) => n + (one.bytes ?? 0), 0), filesOf = (some: FreeItem[]) => some.reduce((n, one) => n + (one.files ?? 1), 0);

// Into a store only backup files go, the way they always do: that is asked first. What is taken out of a zip never goes into one. store: the window for it.
export function FreeOr({ store, ...its }: Puts & { store: React.ReactNode }) {
  const [goal, setGoal] = useState<ExploreGoal | null>(), { to } = its.wish;
  useEffect(() => { let left = false; goalAt(to).catch(() => null).then((got) => { if (!left) setGoal(got); }); return () => { left = true; }; }, [to]);
  return zipOf(its.wish.party.entries[0].path) ? <FreePut {...its} /> : goal === undefined ? null : goal?.out === undefined ? store : <FreePut {...its} />;
}

function FreePut({ wish: { party, to, way: fixed, at }, pcName, onBegin, onDone, onClose }: Puts) {
  const frame = useRef(at ?? null), calm = useRef<HTMLButtonElement>(null), [its, setIts] = useState<FreeCheck>(), [problem, setProblem] = useState(""), [over, setOver] = useState(false);
  const fail = useEffectEvent((e: Error) => { if (!fixed) return setProblem(e.message); explain(at ?? document.body, e.message); onClose(); });
  useEffect(() => { let left = false; checkFree(party.pc, pathsOf(party), to.path).then((got) => { if (!left) setIts(got); }, (e: Error) => { if (!left) fail(e); }); return () => { left = true; }; }, [party, to]);

  const ways: Way[] = fixed ? [fixed] : ["move", "copy"], all = its?.items ?? [], goal = its?.goal;
  const stays = (way: Way, { no, here }: FreeItem) => goal?.no || no || (here && way === "move" ? SAME : "");
  const open = (way: Way) => all.filter((one) => !stays(way, one)), there = all.filter((one) => one.there && ways.some((way) => !stays(way, one)));
  // Two folders become one, so that only the files in them are asked about.
  const goes = (way: Way) => open(way).filter((one) => over || !one.there || (one.folder && one.there.folder));
  const left = all.flatMap((one) => { const whys = ways.map((way) => stays(way, one)); return whys.every(Boolean) ? [whys[0]] : []; });
  const no = (way: Way) => {
    if (problem) return problem;
    if (!its) return "확인 중";
    const some = goes(way);
    if (!some.length) return open(way).length ? allThere() : all.map((one) => stays(way, one)).find(Boolean) ?? "선택한 것 없음";
    return way === "copy" && goal && goal.free !== null && sizeOf(some) > goal.free ? "용량 부족" : "";
  };
  const go = (way: Way) => {
    if (no(way) || !goal) return;
    const some = goes(way);
    onBegin(way);
    void goFree(party.pc, { act: way, paths: some.map((one) => one.path), to: to.path, over }, { title: goal.title, pcName, gives: some.filter((one) => one.there && !one.folder).length }, onDone);
    onClose();
  };
  const plain = !!fixed && !!its && !no(fixed) && !there.length && !left.length;
  const start = useEffectEvent(() => go(fixed!));
  useEffect(() => { if (plain) start(); }, [plain]);
  useEffect(() => calm.current?.focus({ preventScroll: true }), [its]);
  if (fixed && (!its || plain)) return null;

  const body = (
    <div className={`${carry.carry} ${at ? `${carry.quick} ${styles.near}` : styles.put}`} data-route="true">
      <What entries={party.entries} count={its && filesOf(all)} size={its && sizeOf(all)} />
      <p className={styles.to}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg><Folder size={18} /><b data-keep>{goal?.title ?? "\u00a0"}</b></p>
      {there.length > 0 && <div className={carry.exist}>
        <b>{`같은 이름이 이미 있음 ${there.length}개`}</b>
        <div className={part.whose} role="radiogroup" aria-label="같은 이름이 이미 있을 때">{[false, true].map((value) => <label key={String(value)}><input type="radio" name="existing-free" checked={value === over} onChange={() => setOver(value)} />{value ? "덮어쓰기" : "건너뛰기"}</label>)}</div>
        <small>{over ? "덮어쓴 파일은 되돌릴 수 없음" : there.some((one) => one.folder && one.there!.folder) ? "같은 이름의 폴더는 합침" : "\u00a0"}</small>
      </div>}
      <Left whys={left} />
      <footer>{problem && <p role="alert">{problem}</p>}{ways.map((way) => {
        const why = no(way), word = way === "move" ? "이동" : "복사", first = way === ways[0];
        return <button key={way} type="button" data-none={(its && !goes(way).length) || undefined} data-first={(!why && first) || undefined} className={why ? shell.unavailable : first ? base.primary : undefined} {...buttonState(why, its || problem ? "unavailable" : "busy")} onClick={() => go(way)}>{its ? `${word} (${goes(way).length})` : word}</button>;
      })}<button ref={calm} type="button" onClick={onClose}>취소</button></footer>
    </div>
  );
  if (at) return <Bubble frame={frame} at="" followSize onClose={onClose}>{body}</Bubble>;
  return <Popup kept title={fixed === "move" ? "이동" : fixed ? "복사" : "복사, 이동"} sign={fixed === "move" ? "open" : "copy"} onClose={onClose}>{body}</Popup>;
}

// Asks before it is deleted: whether it can be got back is said first.
export function FreeRemove({ party, pcName, onDone, onClose }: Its & { party: Party }) {
  const [its, setIts] = useState<FreeCheck>(), [problem, setProblem] = useState("");
  useEffect(() => { let left = false; checkFree(party.pc, pathsOf(party)).then((got) => { if (!left) setIts(got); }, (e: Error) => { if (!left) setProblem(e.message); }); return () => { left = true; }; }, [party]);
  const all = its?.items ?? [], some = all.filter((one) => !one.no), left = all.flatMap((one) => one.no ?? []), why = problem || (!its ? "확인 중" : some.length ? "" : left[0] ?? "선택한 것 없음"), act: FreeAct = "delete";
  const go = () => {
    if (why || !its) return;
    void goFree(party.pc, { act, paths: some.map((one) => one.path), forever: !its.bin }, { title: party.entries[0].name, pcName }, onDone);
    onClose();
  };
  return (
    <Popup kept title="삭제" sign="remove" onClose={onClose}>
      <div className={`${carry.carry} ${styles.put}`}>
        <What entries={party.entries} count={its && filesOf(all)} size={its && sizeOf(all)} />
        <p className={styles.bin} data-gone={its?.bin === false || undefined}>{!its ? "\u00a0" : its.bin ? "윈도우 휴지통으로 이동" : <><b>되돌릴 수 없음</b> <span>여기서는 윈도우 휴지통을 쓸 수 없어 완전히 삭제</span></>}</p>
        <Left whys={left} />
        <footer><p role="alert">{problem}</p><button type="button" data-first={!why || undefined} className={why ? shell.unavailable : base.primary} {...buttonState(why, its || problem ? "unavailable" : "busy")} onClick={go}>{!its ? "삭제" : its.bin ? `삭제 (${some.length})` : `완전히 삭제 (${some.length})`}</button><button type="button" autoFocus onClick={onClose}>취소</button></footer>
      </div>
    </Popup>
  );
}
