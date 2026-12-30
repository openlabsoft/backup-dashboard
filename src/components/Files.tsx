import { deleteWait, useTransfers } from "./transfers";
import EggFlow from "./EggFlow";
import { memo, useCallback, useContext, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { titleOf } from "@/lib/places";
import { wordOf } from "@/lib/file-kind";
import { cloudName } from "@/lib/steps";
import type { FileSource, DepotView, JobView, PcView } from "@/lib/types";
import { language } from "@/i18n";
import Arrow from "./Arrow";
import base from "./Backups.module.css";
import Carry, { BACKING_UP, holds, stays, type Way } from "./Carry";
import { Depots, isCopy } from "./depots";
import { useDrag } from "./drag-egg";
import DisksDrop from "./DisksDrop";
import Bubble from "./Bubble";
import { buttonState, explain } from "./explain";
import { copyPath, download, EggDetails, openPath } from "./Eggs";
import { calledIn, EggTarget, Kinds, type Lies, Shell } from "./Egg";
import shell from "./Eggs.module.css";
import { type Egg, type Shelf, type Spot, useFiles } from "./files-of";
import styles from "./Files.module.css";
import Steady from "./Steady";
import Fold from "./Fold";
import { useFolds } from "./folds";
import FileEgg from "./FileEgg";
import { bytes, time } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf, TYPE_NAME } from "./kinds";
import Mark from "./Mark";
import { may, opens, pcNameOf, systemOf } from "./me";
import { Near, Tiles } from "./near";
import Retention from "./Retention";
import Store from "./Store";
import { how, still, TIME } from "./slide";

const NONE = "\u00a0";
const VIEWS = [["cards", "백업 카드별 보기", "cards"], ["stores", "저장소별 보기", "folder"], ["files", "파일별 보기", "egg"], ["pcs", "PC별 보기", "pc"]] as const;
type View = (typeof VIEWS)[number][0];
const LOOKS = [["brief", "간략히 보기", "egg"], ["full", "자세히 보기", "report"]] as const;
type Look = (typeof LOOKS)[number][0];
const LOOK = "backup-files-look";
const readLook = (): Look => { try { return localStorage.getItem(LOOK) === "brief" ? "brief" : "full"; } catch { return "full"; } };
const LINE = 12, LEAST = 4; // eggs on a shelf, at most and at least
const EACH = 50; // px, the same as in the styles
const DAY = 24 * 60 * 60 * 1000;
const OLD = 30; // days
const PERIODS: [string, string, (days: number) => boolean][] = [["", "전체 기간", () => true], ["7", "최근 7일", (d) => d <= 7], ["30", "최근 30일", (d) => d <= 30], ["old", `${OLD}일 지남`, (d) => d > OLD]];
const n = (many: number) => many.toLocaleString(language);
const DRILL = { ok: "성공", failed: "실패", skipped: "건너뜀" };

const sumOf = (eggs: Egg[]) => eggs.reduce((all, egg) => all + egg.spots.reduce((sum, s) => sum + (s.file.bytes ?? 0), 0), 0);
const sizeOf = (egg: Egg) => egg.size ?? undefined;
const whole = (s: Spot) => (s.drive ? [s.dir, s.file.name].filter(Boolean).join("/") : `${s.dir.replace(/[\\/]$/, "")}${systemOf({ pc: s.pc || undefined }) === "windows" ? "\\" : "/"}${s.file.name}`);
// One of each for all eggs: to make them takes far longer than to use them.
const made = new Map<string, Intl.DateTimeFormat>();
const formOf = (name: string, how: Intl.DateTimeFormatOptions) => { let form = made.get(name); if (!form) made.set(name, form = new Intl.DateTimeFormat(language, how)); return form; };
const short = (at: string) => formOf("short", { month: "numeric", day: "numeric" }).format(new Date(at)).replace(/\. (\d+)\.$/, ".$1");
const long = (at: string) => formOf("long", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(at));
const texts = new WeakMap<Egg, string>();
const wordsOf = (egg: Egg, pc: string) => { let text = texts.get(egg); if (text === undefined) texts.set(egg, text = allOf(egg, pc)); return text; };
const allOf = ({ job, at, name, spots }: Egg, pc: string) => {
  const d = at ? new Date(at) : undefined, two = (i: number) => String(i).padStart(2, "0");
  return [name, ...spots.flatMap((s) => [s.file.name, s.name]), job.name, TYPE_NAME[job.type], job.type, pc, ...spots.map((s) => wordOf(s.form)), ...(d ? [long(at!), `${d.getMonth() + 1}월 ${d.getDate()}일`, `${d.getMonth() + 1}.${d.getDate()}`, `${d.getMonth() + 1}/${d.getDate()}`, `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`] : [])].join(" ").normalize("NFC").toLowerCase();
};

function OneEgg({ egg, wide, big, picked, onPick }: { egg: Egg; wide: number; big?: boolean; picked?: boolean; onPick?: () => void }) {
  const text = [nameOf(egg.job), egg.name, egg.at && long(egg.at)].filter(Boolean).join(", ");
  return (
    <svg className={styles.egg} viewBox="0 0 36 40" width={wide} height={wide / 0.9} data-picked={picked || undefined} aria-hidden={big || undefined}>
      <g className={`${shell.place} ${styles.place}`} transform="translate(18 21)" {...(onPick && { role: "button", tabIndex: 0, "aria-expanded": !!picked, "aria-label": text, onClick: onPick, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(); } } })}>
        <EggTarget />
        <FileEgg id={egg.id} shapes={egg.shapes} places={egg.spots} drill={egg.drill} nth={egg.nth} fresh={egg.fresh} size={egg.size} big={big} />
      </g>
    </svg>
  );
}

function Who({ job }: { job: JobView }) {
  return <h3 className={styles.who} data-kind={job.type}><i><Icon type={job.type} /></i><b>{nameOf(job)}</b></h3>;
}

const liesOf = ({ spots, job }: Egg): Lies[] => spots.map((s) => ({ id: s.id, title: s.copy ? "복사본" : titleOf(job, s.id), form: s.form }));

// What keeps a backup from being moved.
const whyFixed = (egg: Egg, job: JobView) => holds(egg, job) || (!may("delete") ? "권한 없음" : egg.spots.every((s) => stays(s, true)) ? stays(egg.spots[0], true) : "");

// Split only the detailed file view, before filtering. Keep the backup's date and ordinal.
function separate(egg: Egg): Egg[] {
  return egg.spots.map((spot) => {
    const { file } = spot;
    const form = file.parts && file.parts > 1 ? { shape: "split" as const, parts: file.parts } : spot.form;
    return {
      ...egg, id: JSON.stringify([egg.job.id, spot.pc, spot.id, file.name]), spots: [{ ...spot, form }],
      name: file.name, size: file.bytes, drill: file.drill, shapes: [form.shape],
    };
  });
}

function Stage({ egg, live, pc, open, onTurn, onCarry, onDrill, onGone }: { egg: Egg; open: boolean; onTurn: (id: string) => void; live?: JobView; pc?: string; onCarry: (egg: Egg, way: Way) => void; onDrill: (job: JobView, at: string, source: FileSource) => void; onGone: () => void }) {
  const [popup, setPopup] = useState(false);
  const remove = useRef<HTMLButtonElement>(null);
  const { spots: [spot], main, sync } = egg, size = sizeOf(egg), job = live ?? egg.job;
  const source = { place: spot.id, name: spot.file.name };
  const web = (s: Spot) => (s.drive?.folder.startsWith("https://") ? s.drive.folder : "");
  const canOpen = (s: Spot) => !s.drive && s.pc === (job.pc ?? "") && opens(job) && may("edit");
  const denied = (s: Spot) => !web(s) && !may("edit") && "권한 없음";
  const show = async (s: Spot, button: HTMLButtonElement) => {
    if (web(s)) return void window.open(web(s), "_blank", "noopener,noreferrer");
    if (!canOpen(s)) return copyPath(button, whole(s), pcNameOf(s.pc));
    return openPath(button, whole(s), job);
  };
  const waiting = deleteWait(job, useTransfers());
  const busy = job.status === "running" || job.status === "queued";
  const stays = spot.file.no || (spot.file.last ? "마지막 성공 백업은 삭제 불가" : "");
  const lacks = "권한 없음";
  // Why something cannot be done with this one; nothing when it can.
  const not = {
    fetch: !may("admin") ? lacks : sync ? "동기화 백업은 내려받기 없음" : !main || spot.copy ? "백업 기록으로 확인할 수 없음" : "",
    copy: holds(egg, job),
    move: whyFixed(egg, job),
    drill: !may("edit") ? lacks : sync ? "동기화 백업은 복원 테스트 없음" : !main || spot.copy || !egg.at ? "백업 기록으로 확인할 수 없음" : "",
    drop: !may("delete") ? lacks : stays || (busy ? "백업 중에는 백업 파일 삭제 불가" : waiting),
  };
  const facts: [string, React.ReactNode, string?][] = [
    ["파일 이름", calledIn(egg.name, liesOf(egg)), calledIn(egg.name, liesOf(egg))],
    ["백업 날짜", egg.at && time(egg.at)],
    ["용량", size === undefined ? "" : bytes(size)],
    ["파일 종류", <Kinds key="kind" lies={liesOf(egg)} />],
    ["저장 위치", <button key="spot" type="button" title={whole(spot)} {...buttonState(denied(spot), "unavailable")} onClick={(e) => void show(spot, e.currentTarget)}><Mark drive={spot.drive} size={14} /><span>{spot.name}</span>{spot.copy && <small>복사본</small>}</button>],
    ["복원 테스트", egg.drill && <em key="drill" data-r={egg.drill}>{DRILL[egg.drill]}</em>],
  ];
  return (
    <section className={styles.stage} data-open={open || undefined} data-kind={job.type} aria-label={[pc, nameOf(job), egg.name, spot.name].filter(Boolean).join(", ")}>
      <header>
        <div className={styles.mini} data-lies={open ? undefined : egg.id} aria-hidden="true"><OneEgg egg={egg} wide={38} big /></div>
        <div className={styles.title}><Who job={job} />{pc && <small>{pc}</small>}{open && <strong>{egg.nth === 1 ? "가장 최근 백업" : `${egg.nth}번째 백업`}</strong>}</div>
        {!open && <><b title={whole(spot)}><span className={styles.location}><Mark drive={spot.drive} size={14} /><span>{spot.name}</span>{spot.copy && <small>복사본</small>}</span><span className={styles.filename}>{calledIn(egg.name, liesOf(egg))}</span></b><span>{egg.at ? time(egg.at) : NONE}</span><span>{size === undefined ? NONE : bytes(size)}</span></>}
        <Arrow open={open} name={egg.name} onTurn={() => onTurn(egg.id)} />
      </header>
      <Fold open={open} lazy><div className={styles.body}>
      <div className={styles.hero} data-lies={egg.id}><OneEgg key={egg.id} egg={egg} wide={150} big /></div>
      <div className={styles.about}>
        <dl>{facts.map(([name, value, title]) => <div key={name}><dt>{name}</dt><dd title={title}>{value || NONE}</dd></div>)}</dl>
      </div>
      <div className={styles.acts}>
        <div className={styles.paths}>
          <button type="button" className={denied(spot) ? shell.unavailable : base.primary} {...buttonState(denied(spot), "unavailable")} onClick={(e) => void show(spot, e.currentTarget)}>
            {web(spot) || canOpen(spot) ? <><Sign of="folder" />저장된 곳 열기</> : <><Sign of="copy" />저장 경로 복사</>}
          </button>
        </div>
        <button type="button" className={not.copy ? shell.unavailable : undefined} {...buttonState(not.copy, not.copy === BACKING_UP ? "busy" : "unavailable")} onClick={() => onCarry(egg, "copy")}><Sign of="copy" />복사 저장소에 복사</button>
        <button type="button" className={not.move ? shell.unavailable : undefined} {...buttonState(not.move, not.move === BACKING_UP ? "busy" : "unavailable")} onClick={() => onCarry(egg, "move")}><Sign of="open" />복사 저장소로 이동</button>
        <button type="button" className={not.fetch ? shell.unavailable : shell.downloading} {...buttonState(not.fetch, "unavailable")} onClick={(e) => main && void download(e.currentTarget, job, main, true, source)}><Sign of="down" />내려받기</button>
        <button type="button" className={not.drill ? shell.unavailable : undefined} {...buttonState(not.drill, "unavailable")} onClick={() => onDrill(job, egg.at!, source)}><Sign of="restore" />복원 테스트</button>
        <button ref={remove} aria-haspopup="dialog" aria-expanded={popup} type="button" className={not.drop ? shell.unavailable : undefined} {...buttonState(not.drop, (busy || waiting) && may("delete") && !stays ? "busy" : "unavailable")} onClick={() => setPopup(true)}><Sign of="remove" />삭제</button>
      </div>
      </div></Fold>
      {popup && <DisksDrop single frame={remove} waiting={not.drop} file={spot.file} type={job.type} card={nameOf(job)} on={spot.pc} onDone={onGone} onClose={() => setPopup(false)} />}
    </section>
  );
}

// Use the exact files on this shelf, even when the log has gaps or the search hides newer backups.
function TimelineDetails({ egg, onDeleted, onCarry, stored }: { egg: Egg; stored: boolean; onDeleted: () => void; onCarry: (egg: Egg, way: Way) => void }) {
  const { job } = egg;
  // Keep the open details on the same sources. A new copy appears on the next press.
  const [shown] = useState(egg.spots);
  const visible = egg.spots.filter((s) => !s.copy || shown.some((old) => old.pc === s.pc && old.id === s.id && old.file.name === s.file.name));
  const gone = !visible.length || (shown.some((s) => !s.copy) && visible.every((s) => s.copy));
  useEffect(() => { if (gone) onDeleted(); }, [gone, onDeleted]);
  if (gone) return null;
  const spots = visible.map((s) => {
    const web = s.drive?.folder.startsWith("https://") ? s.drive.folder : "";
    return { id: s.id, pc: s.pc, called: s.copy ? undefined : s.file.name, no: s.file.no, form: s.form, drive: s.drive, actionName: s.copy ? s.name : undefined, title: s.copy ? "복사본" : titleOf(job, s.id), word: s.drive ? cloudName(s.drive) : s.dir || s.name,
      web, dest: s.drive || s.pc !== (job.pc ?? "") ? "" : s.dir, at: web || (s.drive ? [s.drive.folder, s.file.name].filter(Boolean).join("/") : whole(s)) };
  });
  const { sync } = egg, no = holds(egg, job), fixed = whyFixed(egg, job);
  return (
    <EggDetails transfers={<>
      <button type="button" className={no ? shell.unavailable : undefined} {...buttonState(no, no === BACKING_UP ? "busy" : "unavailable")} onClick={() => onCarry(egg, "copy")}><Sign of="copy" />복사 저장소에 복사</button>
      <button type="button" className={fixed ? shell.unavailable : undefined} {...buttonState(fixed, fixed === BACKING_UP ? "busy" : "unavailable")} onClick={() => onCarry(egg, "move")}><Sign of="open" />복사 저장소로 이동</button>
    </>} allowDelete={!stored || !egg.spots.some((s) => s.file.no && s.file.no !== "마지막 성공 백업은 삭제 불가")} job={job} i={egg.nth - 1} many={spots.length > 1} drive={egg.spots[0]?.drive} spots={spots}
      name={sync ? "동기화" : egg.name} main={!sync && egg.spots.some((s) => !s.copy) ? egg.main : undefined}
      size={sizeOf(egg)} at={egg.at} durationMs={egg.durationMs} onDeleted={onDeleted} />
  );
}

// The eggs of one card stand on a shelf, the newest first. What does not fit is on more shelves below, which can be folded away.
const Row = memo(function Row({ rowId, shelf: { job }, eggs, line, pc, picked, open, onOpen, onPick, onGone, onCarry }: { rowId: string; shelf: Shelf; eggs: Egg[]; line: number; pc?: string; picked?: string; open: boolean; onOpen: (id: string) => void; onPick: (egg: Egg | null) => void; onGone: () => void; onCarry: (egg: Egg, way: Way) => void }) {
  const more = eggs.length - line, rest = Array.from({ length: Math.max(0, Math.ceil(more / line)) }, (_, i) => eggs.slice(line * (i + 1), line * (i + 2)));
  const frame = useRef<HTMLElement>(null);
  const selected = picked && (open ? eggs : eggs.slice(0, line)).find((egg) => egg.id === picked);
  const board = (its: Egg[]) => <div className={styles.board}>{its.map((egg) => <figure key={egg.id} data-lies={egg.id} ref={egg === selected ? frame : undefined}><OneEgg egg={egg} wide={44} picked={egg.id === picked} onPick={() => onPick(egg)} /><figcaption>{egg.at ? short(egg.at) : NONE}</figcaption></figure>)}</div>;
  return (
    <EggFlow shelf className={styles.shelf} ids={eggs.map(egg => egg.id)}>
      <div className={styles.first}>
        <div className={styles.name}><Who job={job} /><p>{pc && <span>{pc}</span>}<b>{`${n(eggs.length)}개`}</b><span>{bytes(sumOf(eggs))}</span></p></div>
        {more > 0 && <div className={styles.end}><Arrow open={open} name={nameOf(job)} onTurn={() => onOpen(rowId)} /><small aria-hidden={open}>{`+${n(more)}개`}</small></div>}
        {board(eggs.slice(0, line))}
      </div>
      <Fold open={open && more > 0} lazy><div className={styles.rest}>{rest.map((its) => <div key={its[0].id}>{board(its)}</div>)}</div></Fold>
      {selected && <div className={shell.eggs} style={{ display: "contents" }}>
        <Bubble followSize key={selected.id} frame={frame} onClose={() => onPick(null)}>
          <TimelineDetails stored={rowId !== job.id} egg={selected} onCarry={onCarry} onDeleted={() => { onPick(null); onGone(); }} />
        </Bubble>
      </div>}
    </EggFlow>
  );
});

// Only the eggs, next to each other, as many as fit in a line.
function Eggs({ eggs, picked, onPick, onGone, onCarry }: { eggs: Egg[]; picked: string; onPick: (egg: Egg | null) => void; onGone: () => void; onCarry: (egg: Egg, way: Way) => void }) {
  const frame = useRef<HTMLElement>(null);
  return (
    <EggFlow className={styles.eggs} ids={eggs.map(egg => egg.id)}>
      <Tiles count={eggs.length} wide={92} high={116}>{(from, to) => {
        const its = eggs.slice(from, to), selected = its.find((egg) => egg.id === picked);
        return <>
          {its.map((egg) => <figure key={egg.id} data-lies={egg.id} ref={egg === selected ? frame : undefined}><OneEgg egg={egg} wide={52} picked={egg === selected} onPick={() => onPick(egg)} /><figcaption><b title={nameOf(egg.job)}>{nameOf(egg.job)}</b>{egg.at ? short(egg.at) : NONE}</figcaption></figure>)}
          {selected && <div className={shell.eggs} style={{ display: "contents" }}>
            <Bubble followSize key={selected.id} frame={frame} onClose={() => onPick(null)}>
              <TimelineDetails stored={false} egg={selected} onCarry={onCarry} onDeleted={() => { onPick(null); onGone(); }} />
            </Bubble>
          </div>}
        </>;
      }}</Tiles>
    </EggFlow>
  );
}

// How many eggs stand next to each other: as many as fit, twelve at most.
function useLine() {
  const frame = useRef<HTMLElement>(null);
  const [line, setLine] = useState(LINE);
  const [storeLine, setStoreLine] = useState(LINE);
  useEffect(() => {
    const at = frame.current!;
    const seen = new ResizeObserver(() => {
      const look = getComputedStyle(at), px = (name: string) => parseFloat(look.getPropertyValue(name)) || 0, board = px("--shelf-name");
      const width = at.clientWidth - 36 - board - px("--shelf-end");
      setLine(Math.max(LEAST, Math.min(LINE, Math.floor(width / EACH))));
      // The board has 8px of padding. On phones the narrower shelf margins already cover it.
      setStoreLine(Math.max(1, Math.min(LINE, Math.floor((width - (board ? 8 : 0)) / EACH))));
    });
    seen.observe(at);
    return () => seen.disconnect();
  }, []);
  return { frame, line, storeLine };
}

type TimelineRow = { id: string; shelf: Shelf; eggs: Egg[] };
const storeKey = (pc: string, id: string) => JSON.stringify([pc, id]);

// Keep each physical file on its own store's timeline. The same backup may also have
// another name, size and drill result at a different destination.
function byStore(rows: TimelineRow[], selected: (spot: Spot, job: JobView) => boolean) {
  const groups = new Map<string, TimelineRow[]>();
  for (const { shelf, eggs } of rows) {
    const local = new Map<string, Egg[]>();
    for (const egg of eggs) for (const spot of egg.spots) {
      const { file } = spot;
      if (!file.depot || !selected(spot, shelf.job)) continue;
      const key = storeKey(spot.pc, file.depot);
      if (!local.has(key)) local.set(key, []);
      local.get(key)!.push({
        ...egg, id: JSON.stringify([key, egg.id, spot.id, file.name]), spots: [spot],
        name: file.name, size: file.bytes, drill: file.drill, shapes: [spot.form.shape],
        // The shared bubble's file actions operate across all primary destinations.
        main: !spot.copy && !shelf.job.more?.length ? egg.main : undefined,
      });
    }
    for (const [key, files] of local) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push({ id: JSON.stringify([key, shelf.job.id]), shelf, eggs: files });
    }
  }
  return groups;
}

const CHOOSE_STORE = "choose"; // Real store keys are JSON pairs.

// Keep the targets still until release. The drop handler checks their current availability.
function Dock({ targets, over, several }: { targets: () => { id: string; store: DepotView; pc: PcView }[]; over?: string; several: boolean }) {
  const [items] = useState(() => targets().map(({ id, store, pc }) => ({ id, store, name: several ? pc.name : "" })));
  return (
    <div className={styles.dock} data-dock="yes">
      <h3>마우스 드래그하여 복사 저장소에 복사 또는 이동</h3>
      <div>
        {items.length ? items.slice(0, 2).map(({ id, store, name }) => (
          <span key={id} data-store={id} data-drop={over === id ? "over" : "yes"}>
            <Mark drive={store.drive} size={18} />{store.title}{name && <small>{name}</small>}
          </span>
        )) : <small>놓을 수 있는 저장소 없음</small>}
        {items.length > 2 && <span data-store={CHOOSE_STORE} data-drop={over === CHOOSE_STORE ? "over" : "yes"}>복사 저장소 선택</span>}
      </div>
    </div>
  );
}

export default function Files({ management, bar, summary, filtering, filterPane, list, jobs, pcOf, onDrill, label }: { management: boolean; bar: HTMLDivElement | null; summary: boolean; filtering: boolean; filterPane: (bar: React.ReactNode) => React.ReactNode; list: PcView[]; jobs: JobView[]; pcOf?: (job: { pc?: string }) => string; onDrill: (job: JobView, at: string, source: FileSource) => void; label: string }) {
  const { shelves, loaded, problems, again, checked, ships } = useFiles(list, jobs);
  const [picked, setPicked] = useState("");
  const [carried, setCarried] = useState<{ egg: Egg; way: Way | ""; to?: string; there?: string; anchor?: HTMLElement; dock?: boolean } | null>(null); // is being copied or moved
  const [typed, setTyped] = useState(""), [where, setWhere] = useState(""), [period, setPeriod] = useState("");
  useEffect(() => {
    if (filtering) return;
    // Clear the filters after the closing animation, as on the backup cards.
    const timer = setTimeout(() => { setTyped(""); setWhere(""); setPeriod(""); }, TIME);
    return () => clearTimeout(timer);
  }, [filtering]);
  const { frame, line: regularLine, storeLine } = useLine();
  const { defaultOpen, isOpen, setOne, setAll } = useFolds("files");
  const [now] = useState(Date.now);
  const [view, setView] = useState<View>("cards");
  const [look, setLook] = useState(readLook);
  const lists = useRef<HTMLDivElement>(null);
  const resizing = useRef<Animation | null>(null);
  const [switching, setSwitching] = useState(false);
  const chooseLook = (next: Look) => {
    setPicked("");
    if (next === look) return;
    const box = lists.current;
    const from = box?.getBoundingClientRect().height;
    resizing.current?.cancel();
    if (box && from && !still()) {
      // Keep both lists at the same origin until the new tiles and nearby cards
      // have measured themselves. A second press starts at the current height.
      flushSync(() => { setSwitching(true); setLook(next); });
      const target = box.querySelector<HTMLElement>(":scope > :not([inert])")!;
      const to = target.getBoundingClientRect().height;
      const resize = box.animate([{ height: from + "px" }, { height: to + "px" }], how);
      resizing.current = resize;
      resize.onfinish = () => {
        if (resizing.current !== resize) return;
        resizing.current = null;
        setSwitching(false);
      };
    } else {
      setSwitching(false);
      setLook(next);
    }
    try { localStorage.setItem(LOOK, next); } catch { /* until the page closes */ }
  };
  const several = !!pcOf, looked = useDeferredValue(typed), words = looked.normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean);
  const placeOf = (job: JobView, s: Spot) => (s.drive ? s.spot.id : `${s.pc} ${s.spot.id}`);
  const placed = [...new Map(shelves.flatMap(({ job, eggs }) => eggs.flatMap((egg) => egg.spots.map((s) => [placeOf(job, s), s.drive ? [cloudName(s.spot.cloud), s.spot.about].filter(Boolean).join("\u2002") : [s.spot.name, pcOf?.({ pc: s.pc })].filter(Boolean).join("\u2002")] as const))))].sort((a, b) => a[1].localeCompare(b[1]));
  const place = several && placed.some(([id]) => id === where) ? where : "", within = PERIODS.find(([id]) => several && id === period) ?? PERIODS[0];
  const showCount = typed === looked && words.length > 0;
  const looks = words.length > 0 || !!place || !!within[0];
  const wanted = words.join(" ");
  const detailed = view === "files" && look === "full";
  const split = detailed || (view === "files" && switching);
  const inventory = useMemo(() => split ? shelves.map((shelf) => ({ ...shelf, eggs: shelf.eggs.flatMap(separate) })) : shelves, [shelves, split]);
  const filterRows = useMemo(() => {
    const isIt = (egg: Egg) => {
      if (within[0] && !(egg.at && within[2]((now - Date.parse(egg.at)) / DAY))) return false;
      if (place && !egg.spots.some((s) => placeOf(egg.job, s) === place)) return false;
      if (!wanted) return true;
      const text = wordsOf(egg, pcOf?.(egg.job) ?? "");
      return wanted.split(" ").every((word) => text.includes(word));
    };
    return (items: Shelf[]) => items.map((shelf) => ({ id: shelf.job.id, shelf, eggs: looks ? shelf.eggs.filter(isIt) : shelf.eggs })).filter(({ eggs }) => !looks || eggs.length);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the names of the PCs come with their shelves
  }, [wanted, place, within, looks, now]);
  const rows = useMemo(() => filterRows(detailed ? inventory : shelves), [filterRows, detailed, inventory, shelves]);
  const files = shelves.flatMap((shelf) => shelf.eggs);
  const fileCount = view === "files" ? files.reduce((sum, egg) => sum + egg.spots.length, 0) : files.length;
  const results = rows.flatMap((row) => row.eggs);
  const newest = (eggs: Egg[]) => eggs.reduce<Egg | undefined>((best, egg) => (egg.at && egg.at > (best?.at ?? "") ? egg : best), undefined);
  const pick = useCallback((one: Egg | null) => setPicked(one?.id ?? ""), []);
  const carry = useCallback((egg: Egg, way: Way | "") => {
    if (!way) setPicked("");
    setCarried({ egg, way });
  }, []);
  const turn = useCallback((id: string) => setOne(id, !isOpen(id)), [isOpen, setOne]);
  const turnFile = useCallback((id: string) => turn("detail " + id), [turn]);
  const depots = useContext(Depots);
  const stores = useMemo(() => byStore(rows, (spot, job) => !place || placeOf(job, spot) === place), [rows, place]);
  const registered = list.flatMap((pc) => (depots[pc.id] ?? []).map((store) => {
    const id = storeKey(pc.id, store.id);
    const known = pc.online && !store.lacks && checked.get(pc.id)?.has(store.id);
    return { id, pc, store, group: known ? stores.get(id) ?? [] : undefined };
  }));
  // Outside of the view by store the copies are there twice: on the shelf of their card and in their store below. They count once.
  const visible = view === "stores" ? registered.flatMap(({ group }) => group ?? []) : rows, below = view === "stores" ? [] : registered.filter(({ store }) => isCopy(store)).flatMap(({ group }) => group ?? []);
  const byPc = view === "pcs" ? Map.groupBy(rows, ({ shelf }) => shelf.job.pc ?? "") : undefined;
  // All views use the bulk choice, even before the inventory arrives or when a row is an exception.
  const action = defaultOpen ? "전체 접기" : "전체 펴기";
  const toggle = () => { setPicked(""); setAll(!defaultOpen); };
  const fold = (id: string) => { setPicked(""); turn(id); };
  // Every file that is in the list now, folded away or not: at each place that is looked at.
  const listed = visible.flatMap((row) => row.eggs).flatMap((egg) => egg.spots.flatMap((spot) => (egg.sync || spot.file.guest || (place && placeOf(egg.job, spot) !== place) ? [] : [{ job: egg.job.id, spot }])));
  const live = new Map(jobs.map((job) => [job.id, job]));
  const detail = (one: Egg) => {
    const open = isOpen("detail " + one.id);
    return <Near key={one.id} like={open ? "file" : "folded file"} first={open ? 256 : 62}>
      <Stage egg={one} live={live.get(one.job.id)} pc={pcOf?.(one.job)} open={open} onTurn={turnFile} onCarry={carry}
        onDrill={onDrill} onGone={() => { setPicked((id) => id === one.id ? "" : id); again(); }} />
    </Near>;
  };
  const ordered = (items: Egg[]) => items.toSorted((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : (a.at ?? "") > (b.at ?? "") ? -1 : 0));
  const sorted = view === "files" ? ordered(results) : [];
  const outgoing = switching ? ordered(filterRows(detailed ? shelves : inventory).flatMap((row) => row.eggs)) : [];
  const timeline = (group: TimelineRow[], pc?: string, line = regularLine) => (
    <ul className={styles.shelves}>{group.map(({ id, shelf, eggs }) => (
      <Row key={id} rowId={id} shelf={shelf} eggs={eggs} line={line} pc={pc ?? (byPc ? undefined : pcOf?.(shelf.job))}
        picked={eggs.some((one) => one.id === picked) ? picked : undefined} open={isOpen(id)} onOpen={turn} onPick={pick} onGone={again} onCarry={carry} />
    ))}</ul>
  );
  // To every copy store, also one of another PC or in a cloud.
  const ghost = useRef<HTMLDivElement>(null);
  const eggOf = (id: string) => [...visible, ...below].flatMap((row) => row.eggs).find((egg) => egg.id === id);
  // Only real transfers need shipping support at both ends.
  const cannot = (pc: PcView, from: string, cloud: boolean) => (!pc.online ? "연결 끊김" : pc.id === from && !cloud ? "" : [pc.id, from].some((id) => id.startsWith("virtual-")) ? "가상 PC에서는 안 됨" : ships.has(pc.id) && ships.has(from) ? "" : "프로그램 버전업 필요");
  const refuses = (egg: Egg, id: string) => {
    if (id === CHOOSE_STORE) return "";
    const to = registered.find((one) => one.id === id);
    if (!to || !isCopy(to.store)) return "복사 저장소에만 놓을 수 있음";
    if (egg.spots.some((spot) => spot.pc === to.pc.id && spot.file.depot === to.store.id)) return "지금 있는 저장소";
    if (!to.pc.online) return "연결 끊김";
    const reason = egg.job.id.startsWith("virtual-") ? "" : egg.spots.map((s) => cannot(to.pc, s.pc, !!to.store.drive || !!s.file.guest)).sort((a, b) => a.length - b.length)[0];
    return reason || to.store.lacks || (to.group ? "" : "조회 불가");
  };
  const takersFor = (egg: Egg) => {
    const found = [];
    for (const target of registered) {
      if (!refuses(egg, target.id)) found.push(target);
      if (found.length === 3) break;
    }
    return found;
  };
  const drags = may("edit") && registered.some(({ store }) => isCopy(store));
  const drag = useDrag(frame, ghost, drags, (id) => { const egg = eggOf(id); return !!egg && !holds(egg, live.get(egg.job.id) ?? egg.job); }, (id, store, node) => {
    const egg = eggOf(id);
    if (!egg) return;
    if (store === CHOOSE_STORE) return carry(egg, "");
    const reason = refuses(egg, store);
    if (reason) {
      explain(node, reason);
      return;
    }
    const target = registered.find((one) => one.id === store)!;
    setPicked("");
    const dock = !!node.closest("[data-dock]");
    setCarried({ egg, way: "", to: target.store.id, there: target.pc.id, anchor: node.querySelector("header") ?? node, dock });
  });
  const dragged = drag ? eggOf(drag.id) : undefined;
  const dropOf = (id: string) => (!dragged || !drag ? undefined : refuses(dragged, id) ? "no" : drag.over === id ? "over" : "yes");
  // The stores with what lies in them. Those for copies are at the bottom of every view.
  const storeGroup = (copy: boolean) => {
    const group = registered.filter(({ store }) => isCopy(store) === copy), title = copy ? "복사 저장소" : "백업 저장소";
    if (copy && !group.length) return null;
    const sum = group.reduce((all, { group: cards }) => all + (cards ?? []).reduce((n, row) => n + row.eggs.length, 0), 0);
    const groupId = copy ? "store group copies" : "store group backups", open = isOpen(groupId);
    return <section className={styles.stores} aria-label={title}>
      <h3><Sign of={copy ? "copy" : "disk"} />{title}{group.length > 0 && <small>{`${n(group.length)}곳\u2002백업 파일 ${n(sum)}개`}</small>}{group.length > 0 && <Arrow open={open} name={title} onTurn={() => fold(groupId)} />}</h3>
      {!group.length && <p>{list.some((pc) => !depots[pc.id]) ? "조회 불가" : "등록된 저장소 없음"}</p>}
      <Fold open={open} lazy>
        {group.map(({ id, pc, store, group: cards }) => {
          const eggs = cards?.flatMap((row) => row.eggs) ?? [];
          return <Store key={id} id={id} pc={pc} store={store} several={several} files={cards && eggs.length} size={sumOf(eggs)} drop={dropOf(id)}
            open={eggs.length > 0 && isOpen(`store ${id}`)} onTurn={() => fold(`store ${id}`)}>{timeline(cards ?? [], "", storeLine)}</Store>;
        })}
      </Fold>
    </section>;
  };
  const measuring = files.some((one) => one.spots.some((s) => s.file.bytes === null)), last = newest(files);
  return (
    <section ref={frame} className={styles.files} data-drags={drags || undefined} aria-label={label} aria-busy={!loaded}>
      {bar && createPortal(
        <button type="button" aria-label={action} aria-pressed={!defaultOpen} onClick={toggle}>
          <Sign of={defaultOpen ? "lines" : "cards"} />
          {/* Retain the original width in every language without showing the former file labels. */}
          <span data-word="yes"><Steady of={["전체 접기", "전체 펴기", "간략히 보기", "자세히 보기"]} now={action} /></span>
        </button>, bar,
      )}
      <div role="group" aria-label="보기 방식" className={`${base.tabs} ${styles.views}`}>
        {VIEWS.map(([id, title, sign]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => { setPicked(""); setView(id); }}><Sign of={sign} />{title}</button>)}
      </div>
      {filterPane(
        <div className={styles.tools}>
          <label data-looks={showCount || undefined}><Sign of="search" /><input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="파일 이름, 백업 이름, 날짜 찾기" aria-label="백업 파일 찾기" autoComplete="off" spellCheck={false} /><span role="status">{showCount ? `${n(results.length)}개 찾음` : NONE}</span></label>
          {several && <select className={base.choose} aria-label="저장 위치" value={place} onChange={(e) => setWhere(e.target.value)}><option value="">전체 저장 위치</option>{placed.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
          {several && <select className={base.choose} aria-label="기간" value={within[0]} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
        </div>
      )}
      <Fold open={summary} lazy>
        <section className={styles.sums} aria-labelledby="files-summary">
          <svg viewBox="-22 -20 44 34" width="92" height="71" aria-hidden="true">{[[-9.6, -1.4, -10], [9.6, -1.4, 10], [0, 2.2, 0]].map(([x, y, lean], i) => <g key={x} transform={`translate(${x} ${y}) rotate(${lean}) scale(0.72)`}><Shell of={[(["split", "folder", "whole"] as const)[i]]} /></g>)}</svg>
          <div>
            <h3 id="files-summary">전체 요약</h3>
            <p><small>백업 파일 총</small><b>{loaded ? `${n(fileCount)}개` : NONE}</b>{loaded && <span>{measuring ? "용량 재는 중" : bytes(sumOf(files))}</span>}</p>
          </div>
          <dl>
            <div><dt>총 백업 카드</dt><dd>{`${n(shelves.length)}개`}</dd></div>
            <div><dt>총 저장 위치 수</dt><dd>{loaded ? `${n(placed.length)}곳` : NONE}</dd></div>
            <div><dt>가장 최근 백업</dt><dd>{last?.at ? time(last.at) : NONE}</dd></div>
          </dl>
        </section>
      </Fold>
      <Fold open={management} lazy>
        <Retention list={list} jobs={jobs} listed={management ? listed : []} loaded={loaded} again={again} />
      </Fold>
      {view === "files" && <div className={`${base.tabs} ${styles.views} ${styles.controls}`} role="group" aria-label="보기" onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const next = e.currentTarget.querySelector<HTMLButtonElement>("button:not(:focus)");
        next?.focus({ preventScroll: true });
        next?.click();
      }}>
        {LOOKS.map(([id, title, sign]) => <button key={id} type="button" aria-pressed={look === id} onClick={() => chooseLook(id)}><Sign of={sign} />{title}</button>)}
      </div>}
      {view !== "stores" && problems.map((text) => <p key={text} className={styles.wrong} role="alert">{text}</p>)}
      {view !== "stores" && loaded && looks && !results.length && <p className={base.empty} role="status">검색 결과 없음</p>}
      {view === "stores" ? <div className={styles.stack}>
        {list.filter((pc) => !depots[pc.id]).map((pc) => <p key={pc.id}>{pc.name || "이 PC"} (조회 불가)</p>)}
        {storeGroup(false)}
        {storeGroup(true)}
      </div> : <>
        {view === "files" ? (results.length > 0 || switching) && <div ref={lists} className={styles.lists} data-switching={switching || undefined}>
          {(look === "full" || switching) && <div inert={look !== "full"} className={styles.stack}>{(detailed ? sorted : outgoing).map(detail)}</div>}
          {(look === "brief" || switching) && <div inert={look !== "brief"}>{results.length > 0 && <Eggs key={`${wanted} ${place} ${within[0]}`} eggs={detailed ? outgoing : sorted} picked={picked} onPick={pick} onGone={again} onCarry={carry} />}</div>}
        </div> : byPc ? list.map((pc) => {
            const group = byPc.get(pc.id), id = `files ${pc.id}`, open = isOpen(id);
            return group && <section className={styles.group} key={pc.id}>
              <h3><Sign of="pc" />{pc.name || "이 PC"}<Arrow open={open} name={pc.name || "이 PC"} onTurn={() => fold(id)} /></h3>
              <Fold open={open} lazy>{timeline(group)}</Fold>
            </section>;
          }) : rows.length > 0 && timeline(rows)}
        {loaded && <div className={styles.below}>{storeGroup(true)}</div>}
      </>}
      {((dragged && drag) || carried?.dock) && createPortal(<>
        {dragged && drag && <div ref={ghost} className={styles.ghost}><OneEgg egg={dragged} wide={52} big />{drag.over && refuses(dragged, drag.over) && <span>{refuses(dragged, drag.over)}</span>}</div>}
        <Dock targets={() => dragged ? takersFor(dragged) : []} over={drag?.over ?? carried?.anchor?.dataset.store} several={several} />
      </>, document.body)}
      {carried && <Carry {...carried} live={live.get(carried.egg.job.id)} pc={pcOf?.(carried.egg.job)} onDone={again} onClose={() => setCarried(null)} />}
    </section>
  );
}
