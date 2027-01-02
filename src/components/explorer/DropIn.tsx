import { useEffect, useEffectEvent, useRef, useState } from "react";
import { zipOf } from "@/lib/explore-path";
import type { ExploreCloud, PutCheck } from "@/lib/explore-types";
import base from "../Backups.module.css";
import { allThere } from "../CarryMany";
import carry from "../Carry.module.css";
import shell from "../Eggs.module.css";
import { buttonState, explain } from "../explain";
import { Sign } from "../Icon";
import { may, ONLY_LOOK, OWN } from "../me";
import part from "../Part.module.css";
import Popup from "../Popup";
import acts from "./Acts.module.css";
import styles from "./DropIn.module.css";
import { checkDrop, type Dropped, sendDrop, sizeOf, takeDrop } from "./drops";
import type { Pane } from "./pane";
import { StoreMark } from "./Picture";
import { Folder } from "./signs";
import { type Explorer, useExplorer } from "./state";
import { OFF } from "./undo";
import { Left, What } from "./What";

// Files and folders from the desktop or the explorer of Windows are dropped into the folder that is open.
type Over = { nth: number; box: DOMRect; why: string; title: string; cloud?: ExploreCloud; many: number; looks?: boolean }; // many: 0 when the browser does not tell yet; looks: it was dropped, and what is there is asked for
type Asks = { its: Dropped; cloud?: ExploreCloud; check: PutCheck; pc: string; to: string };

// Why nothing can be dropped into what is open there.
function whyNot({ edit }: Explorer, { spot, pc, page }: Pane): string {
  if (spot.kind !== "folder") return "폴더를 연 뒤 가능";
  if (pc === OWN) return ONLY_LOOK;
  if (!may("admin")) return "관리자만 넣을 수 있음";
  if (zipOf(spot.path)) return "zip 안에는 넣을 수 없음";
  if (page?.store) return "저장소에는 백업 파일만 넣을 수 있음";
  if (page?.cloud && page.cloud.kind !== "google") return "PC 폴더와 구글 드라이브에만 가능";
  return edit ? page?.take ?? "" : OFF;
}
const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");

export default function DropIn() {
  const x = useExplorer(), [over, setOver] = useState<Over>(), [asks, setAsks] = useState<Asks>(), inner = useRef(false); // inner: a picture of this page is taken, no file
  const groundAt = (e: DragEvent) => { const at = (e.target as Element | null)?.closest?.<HTMLElement>("[data-ground]") ?? (x.panes.length === 1 ? document.querySelector<HTMLElement>("[data-ground]") : null); return at && { at, nth: Number(at.dataset.ground) }; };
  const shut = () => !!asks || !!document.querySelector("dialog[open]");

  const move = useEffectEvent((e: DragEvent) => {
    if (inner.current || !hasFiles(e)) return;
    e.preventDefault(); // or else the browser opens the file instead of this page
    const ground = shut() || over?.looks ? null : groundAt(e), pane = ground && x.panes[ground.nth], why = pane ? whyNot(x, pane) : "";
    e.dataTransfer!.dropEffect = pane && !why ? "copy" : "none";
    if (over?.looks) return;
    if (!ground || !pane) return setOver(undefined);
    const many = e.dataTransfer!.items.length;
    if (over?.nth !== ground.nth || over.why !== why || over.many !== many) setOver({ nth: ground.nth, box: ground.at.getBoundingClientRect(), why, title: pane.page?.name ?? "", cloud: pane.page?.cloud, many });
  });
  const leave = useEffectEvent((e: DragEvent) => { if (!e.relatedTarget && !over?.looks) setOver(undefined); });
  const drop = useEffectEvent(async (e: DragEvent) => {
    if (inner.current || !hasFiles(e)) return;
    e.preventDefault();
    const ground = shut() || over?.looks ? null : groundAt(e), pane = ground && x.panes[ground.nth];
    if (!ground || !pane) return;
    const why = whyNot(x, pane), { spot, pc } = pane;
    if (why || spot.kind !== "folder") { setOver(undefined); return explain(ground.at, why); }
    const read = takeDrop(e.dataTransfer!), to = spot.path;
    setOver({ nth: ground.nth, box: ground.at.getBoundingClientRect(), why: "", title: pane.page?.name ?? "", cloud: pane.page?.cloud, many: e.dataTransfer!.items.length, looks: true });
    try {
      const its = await read(), check = await checkDrop(pc, to, its);
      if (check.goal.no) throw new Error(check.goal.no);
      // It only asks when there is something to say.
      if (!check.there.length && !check.no.length && (check.goal.free === null || sizeOf(its.files) <= check.goal.free)) void sendDrop(pc, to, its, its.files, { over: false, skipped: 0, title: check.goal.title }, x.refresh);
      else setAsks({ its, check, pc, to, cloud: pane.page?.cloud });
    } catch (e) { explain(ground.at, (e as Error).message, 3500); }
    setOver(undefined);
  });
  useEffect(() => {
    const away = new AbortController(), { signal } = away, on = (kind: "dragenter" | "dragover" | "dragleave" | "drop", run: (e: DragEvent) => void) => addEventListener(kind, run, { signal });
    on("dragenter", (e) => move(e)); on("dragover", (e) => move(e)); on("dragleave", (e) => leave(e)); on("drop", (e) => void drop(e));
    document.addEventListener("dragstart", () => { inner.current = true; }, { signal });
    document.addEventListener("dragend", () => { inner.current = false; }, { signal });
    return () => away.abort();
  }, []);

  return (
    <>
      {over && <div className={styles.over} data-no={over.why ? true : undefined} style={{ left: over.box.left, top: over.box.top, width: over.box.width, height: over.box.height }}>
        <div role="status">
          <i>{over.why ? <Sign of="lock" /> : <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v11M7.5 9.5 12 14l4.5-4.5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" /></svg>}</i>
          <b>{over.why ? "여기에는 넣을 수 없음" : over.looks ? "확인 중" : "여기에 놓아 넣기"}</b>
          {over.why ? <span>{over.why}</span> : <span className={styles.to}>{over.cloud ? <StoreMark cloud={over.cloud} size={18} /> : <Folder size={18} />}<em data-keep>{over.title}</em>{over.many > 0 && <small>{`${over.many}개`}</small>}</span>}
        </div>
      </div>}
      {asks && <Ask {...asks} onDone={x.refresh} onClose={() => setAsks(undefined)} />}
    </>
  );
}

// Something of the same name is there, there is no room, or some of it cannot go there.
function Ask({ its, check: { goal, there, no }, pc, to, cloud, onDone, onClose }: Asks & { onDone: () => void; onClose: () => void }) {
  const [overs, setOvers] = useState(false), calm = useRef<HTMLButtonElement>(null);
  useEffect(() => calm.current?.focus({ preventScroll: true }), []);
  const same = new Set(there), not = new Set(no.map(([n]) => n)), goes = its.files.filter((_, n) => !not.has(n) && (overs || !same.has(n))), skipped = overs ? 0 : there.length;
  const why = !goes.length ? (there.length && !overs ? allThere() : no[0]?.[1] ?? "선택한 것 없음") : goal.free !== null && sizeOf(goes) > goal.free ? "용량 부족" : "";
  const go = () => { if (why) return; void sendDrop(pc, to, its, goes, { over: overs, skipped, title: goal.title }, onDone); onClose(); };
  return (
    <Popup kept title="끌어다 넣기" sign="copy" onClose={onClose}>
      <div className={`${carry.carry} ${acts.put}`}>
        <What entries={its.tops} count={its.files.length} size={sizeOf(its.files)} />
        <p className={acts.to}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg>{cloud ? <StoreMark cloud={cloud} size={18} /> : <Folder size={18} />}<b data-keep>{goal.title}</b></p>
        {there.length > 0 && <div className={carry.exist}>
          <b>{`같은 이름이 이미 있음 ${there.length}개`}</b>
          <div className={part.whose} role="radiogroup" aria-label="같은 이름이 이미 있을 때">{[false, true].map((value) => <label key={String(value)}><input type="radio" name="existing-drop" checked={value === overs} onChange={() => setOvers(value)} />{value ? "덮어쓰기" : "건너뛰기"}</label>)}</div>
          <small>{overs ? "덮어쓴 파일은 되돌릴 수 없음" : "\u00a0"}</small>
        </div>}
        <Left whys={no.map(([, one]) => one)} />
        <footer><button type="button" data-first={!why || undefined} className={why ? shell.unavailable : base.primary} {...buttonState(why, "unavailable")} onClick={go}>{`넣기 (${goes.length})`}</button><button ref={calm} type="button" onClick={onClose}>취소</button></footer>
      </div>
    </Popup>
  );
}
