import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Standing } from "@/lib/disk-moves";
import type { ExploreItem } from "@/lib/explore-types";
import base from "../Backups.module.css";
import Bubble from "../Bubble";
import type { Way } from "../Carry";
import { allThere } from "../CarryMany";
import carry from "../Carry.module.css";
import shell from "../Eggs.module.css";
import { buttonState, explain } from "../explain";
import { HAS, SAME } from "../lines-of";
import { may } from "../me";
import { Compare } from "../Overwrite";
import part from "../Part.module.css";
import Popup from "../Popup";
import { type Load, lookThere, ships } from "../send-many";
import styles from "./Acts.module.css";
import { isOut, loadOf, type Party, prepare, type Ready, send, type Spot } from "./moves";
import { StoreMark } from "./Picture";
import { Folder } from "./signs";
import { Cards, Left, Loses, What } from "./What";

// Files and folders on their way to another folder: how many there are and how much, and once for all of them whether they are moved or copied, and what becomes of those that are there already.
// way: that was chosen already, and it is only asked when there is something to say.
export type Wish = { party: Party; to: Spot; way?: Way; at?: HTMLElement };
const AT_ONCE = 6; // questions to the program at the same time
type Line = { item: ExploreItem; load?: Load; why: string; mark?: string; look?: Standing };
const sizeOf = (some: Line[]) => some.reduce((n, { item }) => n + (item.entry.bytes ?? 0), 0);

export default function Put({ wish, onBegin, onDone, onClose }: { wish: Wish; onBegin: (way: Way) => void; onDone: () => void; onClose: () => void }) {
  const { party, to, way: fixed, at } = wish, frame = useRef(at ?? null), calm = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState<Ready>(), [said, setSaid] = useState<Map<string, Standing | Error>>(), [problem, setProblem] = useState(""), [chosen, setOver] = useState(false);
  const fail = useEffectEvent((e: Error) => { if (!fixed) return setProblem(e.message); explain(at ?? document.body, e.message); onClose(); });
  useEffect(() => {
    let left = false;
    prepare(party, to).then((its) => { if (!left) setReady(its); }, (e: Error) => { if (!left) fail(e); });
    return () => { left = true; };
  }, [party, to]);
  const plan = useMemo(() => ready?.items.map((item) => ({ item, ...loadOf(item, ready, party.pc, to) })), [ready, party, to]);
  // What lies there by the same name. On this very PC that is known already, and only those are looked at.
  useEffect(() => {
    if (!plan) return;
    const some = plan.filter(({ item, load }) => load && (item.there || ships(load))), answers = new Map<string, Standing | Error>();
    let left = false, next = 0;
    const ask = async () => { while (!left && next < some.length) { const { item, load } = some[next++]; answers.set(item.entry.path, await lookThere(load!).catch((e: Error) => e)); } };
    void Promise.all(Array.from({ length: AT_ONCE }, ask)).then(() => { if (!left) setSaid(answers); });
    return () => { left = true; };
  }, [plan]);

  const folders = ready?.folders ?? [], folderOf = new Map(folders.map((one) => [one.path, one])), known = !!said && !!plan;
  const all: Line[] = (plan ?? []).map((one) => {
    const answer = said?.get(one.item.entry.path), look = answer instanceof Error ? undefined : answer;
    return { ...one, why: one.why || (answer instanceof Error ? answer.message : look?.same ? SAME : ""), look, mark: look?.there?.mark };
  });
  // Why one of them stays, when it is done that way. A folder that only gets another path takes along what is in it.
  const stays = (way: Way, { item, why }: Line) => { const its = item.of ? folderOf.get(item.of) : undefined; return its?.no[way] || (way === "move" && its?.swift ? "" : why || item.entry.no?.[way] || ""); };
  const swift = (way: Way, { item }: Line) => way === "move" && !!item.of && !!folderOf.get(item.of)?.swift;
  const ways: Way[] = fixed ? [fixed] : ["move", "copy"], there = all.filter((one) => one.mark && ways.some((way) => !stays(way, one) && !swift(way, one)));
  const single = all.length === 1 && there.length === 1 ? there[0] : undefined, over = chosen || !!single;
  const open = (way: Way) => all.filter((one) => !stays(way, one)), goes = (way: Way) => open(way).filter((one) => over || !one.mark || swift(way, one));
  const full = there.length > 0 && ways.every((way) => open(way).every((one) => one.mark && !swift(way, one))); // all of them lie there
  // Those that stay whatever is pressed, and those that can only be copied.
  const shut = folders.filter((one) => !one.files && ways.every((way) => one.no[way])).map((one) => one.no[ways[0]]!);
  const left = [...shut, ...all.flatMap((one) => { const whys = ways.map((way) => stays(way, one)); return whys.every(Boolean) ? [whys.at(-1)!] : []; })];
  const cards = ways.includes("move") && may("delete") ? [...new Map(folders.filter((one) => !one.no.move).flatMap((one) => one.cards).map((card) => [card.id, card])).values()] : [];
  // Out of the stores its card does not know it any more.
  const loses = ready?.goal.out !== undefined && ways.includes("move") && may("delete") && open("move").some(({ item }) => !isOut(item.entry)), alone = loses ? ready!.goal.alone ?? [] : [];
  const no = (way: Way) => {
    if (problem) return problem;
    if (!known) return "확인 중";
    if (!may(way === "move" ? "delete" : "edit")) return way === "move" ? "삭제 권한 없음" : "권한 없음";
    const its = goes(way), free = ready!.goal.free;
    if (!its.length) return open(way).length ? allThere() : all.map((one) => stays(way, one)).find(Boolean) ?? shut[0] ?? "백업 파일 없음";
    return free !== null && sizeOf(its.filter((one) => !one.mark && !swift(way, one))) > free ? "용량 부족" : "";
  };
  const go = (way: Way) => {
    if (no(way) || !ready) return;
    const its = folders.filter((one) => !one.no[way]), quick = (one: typeof its[number]) => way === "move" && !!one.swift;
    onBegin(way);
    void send(way, { loads: goes(way).filter((one) => !swift(way, one)).map(({ load, mark, item }) => ({ ...load!, item, ...(mark && { over: mark }) })), swift: its.filter(quick), folders: its.filter((one) => !quick(one)), from: party.pc, to, title: ready.goal.title, home: party.title }, onDone);
    onClose();
  };
  // Nothing to ask: it was said already which way.
  const plain = !!fixed && known && !no(fixed) && !there.length && !left.length && !loses && !(fixed === "move" && cards.length);
  const start = useEffectEvent(() => go(fixed!));
  useEffect(() => { if (plain) start(); }, [plain]);
  useEffect(() => calm.current?.focus({ preventScroll: true }), [known]);
  if (fixed && (!known || plain)) return null;

  const action = (way: Way) => {
    const reason = no(way), word = way === "move" ? "이동" : "복사";
    return <button key={way} type="button" data-none={(known && !goes(way).length) || undefined} data-first={(!reason && !single && way === ways[0]) || undefined} className={reason ? shell.unavailable : !single && way === ways[0] ? base.primary : undefined} {...buttonState(reason, known || problem ? "unavailable" : "busy")} onClick={() => go(way)}>{single ? (way === "move" ? "덮어쓰고 이동" : "덮어쓰고 복사") : known ? `${word} (${goes(way).length})` : word}</button>;
  };
  const cancel = <button ref={calm} type="button" data-first={!!single || undefined} className={single ? base.primary : undefined} onClick={onClose}>취소</button>;
  const body = (
    <div className={`${carry.carry} ${at ? `${carry.quick} ${styles.near}` : styles.put}`} data-route="true" data-over={single ? true : undefined}>
      {single ? <><div className={carry.route}><strong>{HAS}</strong><b title={single.item.entry.name} data-keep>{single.item.entry.name}</b></div><Compare look={single.look} from={party.title} to={ready!.goal.title} />{loses && <Loses alone={alone} />}</> : <>
        <What entries={party.entries} count={ready && (all.length || folders.length)} size={ready && sizeOf(all)} />
        <p className={styles.to}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg>{ready?.goal.out !== undefined ? <Folder size={18} /> : <StoreMark cloud={ready?.goal.cloud} size={16} />}<b data-keep>{ready?.goal.title ?? "\u00a0"}</b></p>
        <Cards of={cards} />
        {loses && <Loses alone={alone} />}
        {there.length > 0 && <div className={carry.exist}>
          <b>{`이미 있는 파일 ${there.length}개`}</b>
          <div className={part.whose} role="radiogroup" aria-label="이미 있는 파일">{[false, true].map((value) => <label key={String(value)}><input type="radio" name="existing-many" checked={value === over} onChange={(e) => { if (value && !may("delete")) return explain(e.currentTarget, "삭제 권한 없음"); setOver(value); }} />{value ? "덮어쓰기" : "건너뛰기"}</label>)}</div>
          {full && <small>{over ? "\u00a0" : allThere()}</small>}
        </div>}
        <Left whys={left} />
      </>}
      <footer>{single ? <><small>{ways.includes("move") ? "이동하면 원본 삭제" : "\u00a0"}</small>{cancel}{ways.map(action)}</> : <>{problem && <p role="alert">{problem}</p>}{ways.map(action)}{cancel}</>}</footer>
    </div>
  );
  if (at) return <Bubble frame={frame} at="" followSize onClose={onClose}>{body}</Bubble>;
  return <Popup kept title={fixed === "move" ? "이동" : fixed ? "복사" : "복사, 이동"} sign={fixed === "move" ? "open" : "copy"} onClose={onClose}>{body}</Popup>;
}
