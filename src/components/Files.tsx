import { ExploreAt } from "./Explore";
import PageNumbers from "./PageNumbers";
import { laneOf, lanesOf, type LaneView } from "@/lib/card-lanes";
import { storeKey } from "@/lib/file-stores";
import type { RowsView, RowView } from "@/lib/file-pages";
import EggFlow from "./EggFlow";
import { createContext, memo, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { placesOf, titleOf } from "@/lib/places";
import { isPre, PRE_NAME } from "@/lib/pre";
import { cloudName } from "@/lib/steps";
import type { Drive, JobView, PcView } from "@/lib/types";
import { language, tr } from "@/i18n";
import Arrow from "./Arrow";
import base from "./Backups.module.css";
import Carry, { holds, stays, type Way } from "./Carry";
import CarryMany, { type Aim, type Shelf as Place, together } from "./CarryMany";
import { Depots, isCopy } from "./depots";
import { useDrag } from "./drag-egg";
import { aimAtHead, cardIn, headOf, PUT, refusedAt, shelvesAt } from "./heads";
import { HAS, landing, lying, lyingDrop, ONLY_KEPT } from "./lines-of";
import EggBubble, { type MenuAt, opensMenu, type Several, Together } from "./EggMenu";
import { explain } from "./explain";
import { Account, bucketOf, EggDetails, hasAccount, namedAt, transfersOf } from "./Eggs";
import { calledIn, firstIn, EggTarget, Kinds, type Lies, LOCK, Shell, STORED } from "./Egg";
import shell from "./Eggs.module.css";
import { type At, atOf, cardFor, type Egg, eggFor, hadEggs, hadList, hadRows, readEggs, readFound, readGroups, readList, readNames, readRows, readTallest, type Scope, type Side, type Spot, useFiles, useLoaded } from "./files-of";
import styles from "./Files.module.css";
import Steady from "./Steady";
import Fold from "./Fold";
import Line from "./Line";
import { useFolds } from "./folds";
import FileEgg from "./FileEgg";
import { useWay } from "./folder-names";
import { VIRTUAL, whyKept } from "@/lib/mark-words";
import { OURS } from "@/lib/virtual-id";
import { permanentName } from "@/lib/words";
import { bytes, time } from "./format";
import Icon, { Sign } from "./Icon";
import { useChanged } from "./Lying";
import { nameOf } from "./kinds";
import Mark from "./Mark";
import PathCopy from "./PathCopy";
import { useMarks } from "./marks";
import CloudAccount from "./CloudAccount";
import { placeAccount, spotAccount, storeAccount, tellsAccount, UNKNOWN, useAccounts } from "./accounts";
import { may, opens, pcNameOf, systemOf } from "./me";
import NameTags from "./NameTags";
import { Near } from "./near";
import Retention from "./Retention";
import SpotAbout from "./SpotAbout";
import Store from "./Store";
import StoreRole from "./StoreRole";
import { type Crowd, heldCard, useHold, useVirtual } from "./virtual-line";
import sift from "./Sift.module.css";
import { how, moving, still, TIME } from "./slide";

const NONE = "\u00a0";
const VIEWS = [["cards", "백업 카드별 보기", "cards"], ["stores", "디스크별 보기", "folder"], ["files", "파일별 보기", "egg"], ["pcs", "PC별 보기", "pc"]] as const;
type View = (typeof VIEWS)[number][0];
const LOOKS = [["brief", "간략히 보기", "egg"], ["full", "자세히 보기", "report"]] as const;
type Look = (typeof LOOKS)[number][0];
const LOOK = "backup-files-look";
const readLook = (): Look => { try { return localStorage.getItem(LOOK) === "brief" ? "brief" : "full"; } catch { return "full"; } };
const LINE = 12, LEAST = 4; // eggs on a shelf, at most and at least
const ROWS_PER_PAGE = 8;
const CARDS_PER_PAGE = 10;
const PCS_PER_PAGE = 10;
const STORES_PER_PAGE = 10;
const TITLE_PAGES = 360; // the least room in a title for a long row of page numbers

// How wide the free place in a title is, known before it is painted.
function useRoom() {
  const [room, setRoom] = useState(0);
  const place = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const measure = () => setRoom(node.offsetWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { room, place };
}
const STORE_CARDS_PER_PAGE = 7;
const SOONEST = 3; // of the PCs and stores: they are there at once when their view opens
const NO_ROWS: RowView[] = [];
const BOARD = 62, SIDE = 72, HEAD = 34, LANES = 10, PART = 11, LOW = 34, NAME = 56; // px, the same as in the styles: a board with its eggs, what stands beside it about a store, the title of a card, the room above each of its shelves, the line between two stores with the room above it, the line of a store without files, and the name of a card in a store
const EACH = 50; // px, the same as in the styles
const OLD = 30; // days
const PERIODS = [["", "전체 기간"], ["7", "최근 7일"], ["30", "최근 30일"], ["old", `${OLD}일 지남`]] as const; // as file-pages.ts looks for them
const n = (many: number) => many.toLocaleString(language);
const DRILL = { ok: "성공", failed: "실패", skipped: "건너뜀" };

function pcWindow(list: PcView[], cards: Map<string, number>, wanted: number) {
  const matches = list.filter(({ id }) => cards.get(id));
  const pages = Math.max(1, Math.ceil(matches.length / PCS_PER_PAGE)), page = Math.min(wanted, pages);
  return { pages, shown: matches.slice((page - 1) * PCS_PER_PAGE, page * PCS_PER_PAGE) };
}

const sizeOf = (egg: Egg) => egg.size ?? undefined;
const whole = (s: Spot, name = s.file.name) => (s.drive ? [s.dir, name].filter(Boolean).join("/") : `${s.dir.replace(/[\\/]$/, "")}${systemOf({ pc: s.pc || undefined }) === "windows" ? "\\" : "/"}${name}`);
// One of each for all eggs: to make them takes far longer than to use them.
const made = new Map<string, Intl.DateTimeFormat>();
const formOf = (name: string, how: Intl.DateTimeFormatOptions) => { let form = made.get(name); if (!form) made.set(name, form = new Intl.DateTimeFormat(language, how)); return form; };
const long = (at: string) => formOf("long", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(at));
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

// The ids of the cards with a backup on its way or in the queue, each between spaces: as long as these are the same no egg is drawn anew.
const Busy = createContext<string | undefined>(undefined);
const isBusy = ({ status }: JobView) => status === "running" || status === "queued";
export function OneEgg({ egg, wide, big, picked, onPick }: { egg: Egg; wide: number; big?: boolean; picked?: boolean; onPick?: (menu?: MenuAt) => void }) {
  const busy = useContext(Busy), no = holds(egg, busy === undefined ? egg.job : { status: busy.includes(` ${egg.job.id} `) ? "running" : "ok" });
  const stored = egg.spots.some((s) => s.copy), look = egg.spots[0]?.file, says = [look?.note, ...[look?.lock && LOCK, stored && STORED, no].map((text) => text && tr(text))].filter((text) => !!text);
  const text = [nameOf(egg.job), egg.name, egg.at && long(egg.at)].filter(Boolean).join(", ");
  return (
    <svg className={styles.egg} data-file={egg.name} viewBox="0 0 36 40" width={wide} height={wide / 0.9} data-picked={picked || undefined} aria-hidden={big || undefined} onContextMenu={onPick && opensMenu(onPick)}>
      <g className={`${shell.place} ${styles.place}`} transform="translate(18 21)" {...(onPick && !big && { role: "button", tabIndex: 0, "aria-expanded": !!picked, "aria-label": text, "aria-description": says.join(", ") || undefined, onClick: () => onPick(), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(); } } })}>
        {says.length > 0 && <title>{says.join("\n")}</title>}
        <EggTarget />
        <FileEgg id={egg.id} at={egg.at} shapes={egg.shapes} places={egg.spots} drill={egg.drill} nth={egg.nth} fresh={egg.fresh} size={egg.size} big={big} locked={!!no} look={look} stored={stored} />
      </g>
    </svg>
  );
}

// The same file and actions as on the shelf, in the space reserved by the day list.
export function RecentEggs({ job, files, reload }: { job: JobView; files?: Omit<Egg, "job">[]; reload: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState(0);
  const [picked, pick] = useState(""), [menu, setMenu] = useState<MenuAt>();
  const [carried, carry] = useState<{ egg: Egg; way: Way } | null>(null);
  const width = 30;
  useChanged(job.id, reload);
  useLayoutEffect(() => {
    const node = frame.current!;
    const fit = () => setSlots(Math.floor(node.clientWidth / width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const all = files ?? [], shown = all.slice(0, all.length > slots ? Math.max(0, slots - 1) : slots).map(file => ({
    ...file, job, spots: file.spots.map(s => ({ ...s, pc: s.pc || job.pc || "" })),
  }));
  const selected = shown.find(e => e.id === picked);
  return <div ref={frame}>
    {shown.map(egg => <OneEgg key={egg.id} egg={egg} wide={width} picked={egg === selected} onPick={(menu) => { setMenu(menu); pick(egg.id); }} />)}
    {slots > 0 && all.length > shown.length && <small>{`+${all.length - shown.length}`}</small>}
    {selected && <EggBubble key={selected.id} frame={frame} menu={menu} onClose={() => pick("")}>
      <TimelineDetails singlePlace stored egg={selected} onCarry={(egg, way) => carry({ egg, way })} onDeleted={() => { pick(""); reload(); }} />
    </EggBubble>}
    {carried && <Carry {...carried} live={job} onDone={reload} onClose={() => carry(null)} />}
  </div>;
}

function Who({ job }: { job: JobView }) {
  return <h3 className={styles.who} data-kind={job.type}><i><Icon type={job.type} /></i><b>{nameOf(job)}</b></h3>;
}

const liesOf = ({ spots, job }: Egg): Lies[] => spots.map((s) => ({ id: s.id, title: s.copy ? "복사본" : titleOf(job, s.id), form: s.form }));

// What keeps a backup from being moved.
const whyFixed = (egg: Egg, job: JobView) => holds(egg, job) || (!may("delete") ? "권한 없음" : egg.spots.every((s) => stays(s, true)) ? stays(egg.spots[0], true) : "");

// Where one file lies: the kind of the store, whose account or PC it is, and what the store is called. A press on the kind tells more of it. opens: on the screen of this PC; no: why one may not go there.
function LiesAt({ job, spot, open, ...way }: { job: JobView; spot: Spot; open: boolean; web: string; opens: boolean; no: string | false }) {
  const frame = useRef<HTMLDivElement>(null), [told, tell] = useState<HTMLElement | null>(null);
  const title = useContext(Depots)[spot.pc]?.find(({ id }) => id === spot.file.depot)?.title ?? (spot.copy ? spot.name : titleOf(job, spot.id));
  return <div ref={frame} className={styles.at}>
    <p><button type="button" aria-expanded={!!told} title={whole(spot)} onClick={(e) => tell(told ? null : e.currentTarget)}><Mark drive={spot.drive} size={14} /><span>{spot.drive ? cloudName(spot.drive) : "폴더"}</span></button>{spot.copy && <small>복사본</small>}{!spot.drive ? <small data-keep>{pcNameOf(spot.pc)}</small> : open && hasAccount(spot.drive) && <Account className={styles.account} unknown={UNKNOWN} job={job.id} pc={spot.pc} place={spot.id} />}</p>
    {title !== (spot.drive ? cloudName(spot.drive) : "폴더") && <span>{title}</span>}
    {open && told && <SpotAbout {...way} job={job} spot={spot} title={title} path={whole(spot)} account={spotAccount(job.id, spot)} frame={frame} on={told} onClose={() => tell(null)} />}
  </div>;
}

// The way to the file itself, as in the lines of a card. Of Google Drive the names of the folders are known, or else only the address of the last one.
function FileRoad({ job, spot, web }: { job: JobView; spot: Spot; web: string }) {
  const saved = web ? [...placesOf(job), ...(job.cloudStores ?? [])].find(({ drive }) => drive?.folder === web)?.drive : undefined, way = useWay(job.id, web, saved);
  const name = firstIn(spot.file.name, spot.form), at = web ? (way ? [...(way.mine ? [tr("내 드라이브")] : []), ...way.names, name].join(" / ") : web) : whole(spot, name);
  const last = way ? " / " + name : at.match(/[\\/][^\\/]+[\\/]*$/)?.[0] ?? at;
  return <div className={`${base.address} ${styles.road}`} onPointerEnter={({ currentTarget: line }) => { line.title = at; /* all of it, as its middle can be cut; a title given to an element is only read out */ }}>
    <PathCopy job={{ ...job, pc: spot.pc }} at={at} drive={spot.drive as Drive | undefined} of={spotAccount(job.id, spot)} shown={{ place: spot.id, name: spot.file.name }}>
      <bdi>{at.slice(0, at.length - last.length)}</bdi><b><bdi>{last}</bdi></b>
    </PathCopy>
  </div>;
}

function Stage({ egg, live, pc, open, onTurn, onCarry, onGone }: { egg: Egg; open: boolean; onTurn: (id: string) => void; live?: JobView; pc?: string; onCarry: (egg: Egg, way: Way) => void; onGone: () => void }) {
  const [menu, setMenu] = useState<MenuAt>();
  const body = useRef<HTMLDivElement>(null);
  const { spots: [spot] } = egg, size = sizeOf(egg), job = live ?? egg.job;
  const web = (s: Spot) => (s.drive?.folder.startsWith("https://") ? s.drive.folder : "");
  const canOpen = (s: Spot) => !s.drive && s.pc === (job.pc ?? "") && opens(job) && may("edit");
  const denied = (s: Spot) => !web(s) && !may("edit") && "권한 없음";
  const facts: [string, React.ReactNode, string?][] = [
    ["파일 이름", calledIn(egg.name, liesOf(egg)).replace("~ ", "~\u00a0"), calledIn(egg.name, liesOf(egg))],
    ["백업 날짜", egg.at && time(egg.at)],
    ["용량", size === undefined ? "" : bytes(size)],
    ["파일 종류", <Kinds key="kind" lies={liesOf(egg)} />],
    ["저장 위치", egg.spots.map((s) => <LiesAt key={`${s.pc} ${s.id} ${s.file.name}`} job={job} spot={s} open={open} web={web(s)} opens={canOpen(s)} no={denied(s)} />)],
    ["파일 경로", egg.spots.map((s) => <FileRoad key={`${s.pc} ${s.id} ${s.file.name}`} job={job} spot={s} web={web(s)} />)],
    ...(isPre(spot.file.name) ? [["구분", PRE_NAME] as [string, string]] : []), ...(spot.file.note && !(isPre(spot.file.name) && spot.file.note === PRE_NAME) ? [["메모", spot.file.note, spot.file.note] as [string, string, string]] : []), ...(spot.file.lock ? [["잠금", "잠김"] as [string, string]] : []),
    ["복원 테스트", egg.drill && <em key="drill" data-r={egg.drill}>{DRILL[egg.drill]}</em>],
  ];
  return (
    <section className={styles.stage} data-open={open || undefined} data-kind={job.type} aria-label={[pc, nameOf(job), egg.name].filter(Boolean).join(", ")}>
      <header>
        <div className={styles.mini} data-lies={open ? undefined : egg.id} aria-hidden="true"><OneEgg egg={egg} wide={38} big onPick={setMenu} /></div>
        <div className={styles.title}><Who job={job} />{pc && <small>{pc}</small>}{open && <strong>{egg.nth === 1 ? "가장 최근 백업" : `${egg.nth}번째 백업`}</strong>}</div>
        {!open && <><b title={egg.name}>{spot.name} {spot.copy && <><small>복사본</small>{" "}</>}{calledIn(egg.name, liesOf(egg))}</b><span>{egg.at ? time(egg.at) : NONE}</span><span>{size === undefined ? NONE : bytes(size)}</span></>}
        <Arrow open={open} name={egg.name} onTurn={() => onTurn(egg.id)} />
      </header>
      <Fold open={open} lazy><div className={styles.body}>
      <div ref={body} className={styles.hero} data-lies={egg.id}><OneEgg key={egg.id} egg={egg} wide={150} big onPick={setMenu} /></div>
      <div className={styles.about}>
        <dl>{facts.map(([name, value, title]) => <div key={name} data-name={name === "파일 이름" || undefined}><dt>{name}</dt><dd title={title}>{value || NONE}</dd></div>)}</dl>
      </div>
      <div className={styles.acts}><TimelineDetails key={egg.spots.map((s) => `${s.pc} ${s.id} ${s.file.name}`).join()} bare stored singlePlace egg={{ ...egg, job }} onCarry={onCarry} onDeleted={onGone} /></div>
      </div></Fold>
      {menu && <div className={shell.eggs} style={{ display: "contents" }}><EggBubble frame={body} menu={menu} onClose={() => setMenu(undefined)}><TimelineDetails stored singlePlace egg={egg} onCarry={onCarry} onDeleted={() => { setMenu(undefined); onGone(); }} /></EggBubble></div>}
    </section>
  );
}

// Use the exact files on this shelf, even when the log has gaps or the search hides newer backups.
export function TimelineDetails({ bare, singlePlace, egg, onDeleted, onCarry, stored }: { bare?: boolean; singlePlace?: boolean; egg: Egg; stored: boolean; onDeleted: () => void; onCarry: (egg: Egg, way: Way) => void }) {
  const { job } = egg;
  // Keep the open details on the same sources. A new copy appears on the next press.
  const [shown] = useState(egg.spots);
  const visible = egg.spots.filter((s) => !s.copy || shown.some((old) => old.pc === s.pc && old.id === s.id && old.file.name === s.file.name));
  const gone = !visible.length || (shown.some((s) => !s.copy) && visible.every((s) => s.copy));
  useEffect(() => { if (gone) onDeleted(); }, [gone, onDeleted]);
  if (gone) return null;
  const spots = visible.map((s) => {
    const web = s.drive?.folder.startsWith("https://") ? s.drive.folder : "";
    return { id: s.id, pc: s.pc, copy: s.copy, named: s.copy ? s.name : namedAt(job, s.id), bucket: bucketOf(s.drive), called: s.copy ? undefined : s.file.name, no: whyKept({ no: s.file.no || (bare && s.file.last ? "마지막 성공 백업은 삭제 불가" : undefined), lock: s.file.lock }), form: s.form, drive: s.drive, actionName: s.copy ? s.name : undefined, title: s.copy ? "복사본" : titleOf(job, s.id), word: s.drive ? cloudName(s.drive) : s.dir || s.name,
      web, dest: s.drive || s.pc !== (job.pc ?? "") ? "" : s.dir, at: web || (s.drive ? [s.drive.folder, firstIn(s.file.name, s.form)].filter(Boolean).join("/") : whole(s)) };
  });
  const { sync } = egg, no = holds(egg, job), fixed = whyFixed(egg, job);
  const main = !sync && egg.spots.some((s) => !s.copy) ? egg.main : undefined;
  const first = visible[0];
  const copySource = !sync && visible.every((s) => s.copy) ? { place: first.id, name: first.file.name, copyPc: first.pc } : undefined;
  const mark = !sync && visible.length === 1 ? { pc: first.pc, job: first.file.job, place: first.file.place, name: first.file.name, note: first.file.note, lock: first.file.lock, no: first.pc.startsWith(OURS) || first.file.job.startsWith(OURS) ? VIRTUAL : undefined } : undefined;
  const allowDelete = !stored || !egg.spots.some((s) => s.file.no && s.file.no !== "마지막 성공 백업은 삭제 불가");
  return (
    <EggDetails bare={bare} mark={mark} also={egg.also} singlePlace={singlePlace} copySource={copySource} transfers={transfersOf(no, fixed, (way) => onCarry(egg, way), shell.unavailable)} allowDelete={allowDelete} job={job} i={egg.nth - 1} many={spots.length > 1} drive={egg.spots[0]?.drive} spots={spots}
      name={sync ? "동기화" : egg.name} main={main} sync={sync}
      size={sizeOf(egg)} at={egg.at} durationMs={egg.durationMs} onDeleted={onDeleted} />
  );
}

// Tells that it is drawn now, and when it is not any more.
function Drawn({ on }: { on: (there: boolean) => void }) {
  useLayoutEffect(() => { on(true); return () => on(false); }, [on]);
  return null;
}

// The eggs of one card stand on a shelf, the newest first. What does not fit is on more shelves below. All of them can be folded away. Only the eggs that are to be seen are asked for, and those of a shelf that is far away not at all.
type Looks = { at: At; view: View; turn: number; lost: (now: boolean) => void }; // which look at the files it is of
const NO_EGGS: Egg[] = [], NO_IDS: string[] = [];
const seenOn = (line: number, many: number, start = 0) => Math.min(line * ROWS_PER_PAGE, many - start);
// The eggs of one line, and the pages of them. near: they are to be seen. lane: of a card only what lies in that store.
function useLane({ at, view, turn, lost }: Looks, rowId: string, many: number, line: number, near: boolean, [requested, setPage]: [number, (page: number) => void], lane?: string) {
  const capacity = line * ROWS_PER_PAGE, pages = Math.max(1, Math.ceil(many / capacity));
  const page = Math.min(requested, pages);
  const start = (page - 1) * capacity, count = seenOn(line, many, start), still = `${start}`;
  const had = hadEggs(at, view, rowId, start, count, lane), got = useLoaded(`${at} ${view} ${start} ${count}`, near && count ? async () => ({ still, eggs: await readEggs(at, view, rowId, start, count, lane) }) : null, lost, turn);
  const value = had ? { still, eggs: had } : got?.value, eggs = value?.eggs ?? NO_EGGS;
  // Once the eggs are there it opens with them.
  const ready = () => (many ? readEggs(at, view, rowId, start, count, lane).catch(() => {}) : undefined);
  return { line, page, pages, setPage, count, still: value?.still, ids: eggs.map((egg) => egg.id), shown: eggs.slice(0, count), ...bandsOf(many, line), ready };
}
type Lane = ReturnType<typeof useLane>;
// How many shelves there are under each other, and whether the numbers of the pages stand below.
const bandsOf = (many: number, line: number) => { const all = Math.max(1, Math.ceil(many / line)); return { bands: Math.min(all, ROWS_PER_PAGE), paged: all > ROWS_PER_PAGE }; };
const highOf = ({ bands, paged }: ReturnType<typeof bandsOf>, first = BOARD) => first + (bands - 1) * (BOARD + 12) + (paged ? 48 : 0);
// start, end: what stands before and after its first shelf, also when the eggs are folded away.
function LaneEggs({ lane: { line, page, pages, setPage, bands, count, shown }, open = true, start, end, single, picked, onPick, onGone, onCarry }: { lane: Lane; open?: boolean; start: React.ReactNode; end?: React.ReactNode; single?: boolean; picked?: string; onPick: (egg: Egg | null) => void; onGone: () => void; onCarry: (egg: Egg, way: Way) => void }) {
  const rest = () => Array.from({ length: Math.ceil(count / line) - 1 }, (_, i) => shown.slice(line * (i + 1), line * (i + 2)));
  const frame = useRef<HTMLElement>(null), [menu, setMenu] = useState<MenuAt>();
  const selected = open && picked && shown.find((egg) => egg.id === picked);
  const board = (its: Egg[]) => <div className={styles.board} style={{ gridTemplateColumns: `repeat(${line}, minmax(0, ${EACH}px))` }}>{its.map((egg) => <figure key={egg.id} data-lies={egg.id} ref={egg === selected ? frame : undefined}><OneEgg egg={egg} wide={44} picked={egg.id === picked} onPick={(menu) => { setMenu(menu); onPick(egg); }} /></figure>)}</div>;
  return <>
    <div className={styles.first}>
      {start}
      {end}
      <Fold open={open} lazy className={styles.boards}>{board(shown.slice(0, line))}</Fold>
    </div>
    <Fold open={open && (bands > 1 || pages > 1)} lazy>
      <div className={styles.rest} style={pages > 1 ? { gridTemplateRows: `repeat(${ROWS_PER_PAGE - 1}, minmax(var(--board-height), 1fr))` } : undefined}>
        {rest().map((its, i) => <div key={i}>{board(its)}</div>)}
      </div>
      <PageNumbers page={page} pages={pages} onPage={(number) => { onPick(null); setPage(number); }} />
    </Fold>
    {selected && <div className={shell.eggs} style={{ display: "contents" }}>
      <EggBubble key={selected.id} frame={frame} menu={menu} onClose={() => onPick(null)}>
        <TimelineDetails stored singlePlace={single} egg={selected} onCarry={onCarry} onDeleted={() => { onPick(null); onGone(); }} />
      </EggBubble>
    </div>}
  </>;
}

type RowProps = { looks: Looks; row: RowView; line: number; pc?: string; picked?: string; open: boolean; onOpen: (id: string) => void; onPick: (row: string, egg: Egg | null) => void; onGone: () => void; onCarry: (egg: Egg, way: Way) => void };
// What one card has in one store.
const Row = memo(function Row({ looks, row: { id: rowId, job: jobId, n: many, bytes: size }, line, pc, picked, open, onOpen, onPick: pickIn, onGone, onCarry }: RowProps) {
  const [near, setNear] = useState(false);
  useHold(near ? [jobId] : NO_IDS);
  const job = cardFor(jobId), onPick = (egg: Egg | null) => pickIn(rowId, egg), lane = useLane(looks, rowId, many, line, near && open, useState(1)), { bands, paged } = lane;
  const unfold = () => { if (open) return onOpen(rowId); void Promise.resolve(lane.ready()).then(() => onOpen(rowId)); };
  return (
    <EggFlow shelf className={styles.shelf} still={lane.still} ids={lane.ids}>
      <Near stable like={open ? `shelf ${line} ${bands} ${paged}` : "shelf folded"} first={open ? highOf(lane) : NAME} keep={!!picked && lane.shown.some((egg) => egg.id === picked)}>{() => <>
        <Drawn on={setNear} />
        <LaneEggs lane={lane} open={open} picked={picked} onPick={onPick} onGone={onGone} onCarry={onCarry}
          start={<div className={styles.name} onClick={unfold}><Who job={job} /><p>{pc && <span>{pc}</span>}<b>{`${n(many)}개`}</b><span>{bytes(size)}</span></p></div>}
          end={<div className={styles.end}><Arrow open={open} name={nameOf(job)} onTurn={unfold} /></div>} />
      </>}</Near>
    </EggFlow>
  );
});

const SIDES = [["main", "백업 저장소", "disk"], ["copies", "영구 저장소", "copy"]] as const;
// The eggs that are dragged now, or the line they were put on while that is asked about. Each line takes eggs by itself, as the same store can stand on several cards.
type Taking = { cards?: Set<string>; over: string; refuses: (id: string, over?: boolean) => string; head: (card: string) => { drop?: string; tag?: string } }; // head: how the title line of a card looks meanwhile, which takes them too
const Takes = createContext<Taking | null>(null);
const lineOn = (card: string, key: string) => `${card}\n${key}`; // neither has a line break
const onLine = (id: string) => { const [card, key] = id.split("\n"); if (!key) return; const [kind, pc, store] = JSON.parse(key) as string[]; return { card, key, copy: kind === "copy", pc, store }; };
const boxOf = (id = "") => { const line = onLine(id); return line ? storeKey(line.pc, line.store) : id; }; // the same store at the bottom of the window
// One store of a card: its picture and name, how much is there, and the shelf with it.
function StoreLane({ looks, rowId, store, line, pages, picked, onPick, onGone, onCarry }: { looks: Looks; rowId: string; store: LaneView; line: number; pages: [number, (page: number) => void]; picked?: string; onPick: (egg: Egg | null) => void; onGone: () => void; onCarry: (egg: Egg, way: Way) => void }) {
  const { key, copy, pc, drive, n: many, bytes: size, away } = { ...store, away: store.pc !== (cardFor(rowId).pc ?? "") }, title = useContext(Depots)[pc]?.find(({ id }) => id === store.depot)?.title ?? store.name;
  const taking = useContext(Takes), id = lineOn(rowId, key), over = taking?.over === id;
  // All lines of its own card that take it or have it are marked, one of another card once it is held above it.
  const near = over || taking?.cards?.has(rowId), land = taking?.cards && near ? landing((over) => taking.refuses(id, over)) : undefined;
  const drop = !taking || !near ? undefined : land?.drop ?? (over ? "over" : "yes");
  const lane = useLane(looks, rowId, many, line, true, pages, key);
  const label = <div className={styles.side}>
    <ExploreAt className={styles.explore} to={{ pc, job: cardFor(rowId).id, place: (JSON.parse(key) as string[])[2] }}><Mark drive={drive} size={18} /><Line as="b">{title}</Line></ExploreAt>
    {many > 0 && <><p className={styles.whose}><span>{drive ? cloudName(drive) : "폴더"}</span><CloudAccount pc={pc} drive={drive} of={copy ? storeAccount(store.depot) : placeAccount(cardFor(rowId).id, (JSON.parse(key) as string[])[2])} /></p><p><StoreRole copy={copy} />{away && ` (${pcNameOf(pc)})`}</p></>}
    <p><b>{`${n(many)}개`}</b>{many > 0 && <span>{bytes(size)}</span>}</p>
  </div>;
  // The frame stays the same when the first one comes.
  return <div className={styles.takes} data-store={id} data-drop={drop} data-tag={land?.tag}>{!many ? <div className={styles.none}>{label}</div> : (
    <EggFlow className={styles.lane} still={lane.still} ids={lane.ids}>
      <LaneEggs lane={lane} single picked={picked} onPick={onPick} onGone={onGone} onCarry={onCarry} start={label} />
    </EggFlow>
  )}</div>;
}
// A card with a line for each of its stores: those it saves to, and then the permanent ones. A backup that is in several stands in each of them, with the same number. Folded, only its title line is left.
const NO_LANES: LaneView[] = [];
const Shelf = memo(function Shelf({ looks, row: { id: rowId, job: jobId, lanes = NO_LANES }, line, pc, picked, open, onOpen, onPick: pickIn, onGone, onCarry }: RowProps) {
  const [near, setNear] = useState(false), [pages, setPages] = useState<Record<string, number>>({});
  useHold(near ? [jobId] : NO_IDS);
  const land = useContext(Takes)?.head(jobId);
  const job = cardFor(jobId), name = nameOf(job), onPick = (egg: Egg | null) => pickIn(rowId, egg), full = lanes.filter(({ n }) => n);
  const { at, view } = looks, files = full.reduce((all, lane) => all + lane.n, 0), size = full.reduce((all, lane) => all + lane.bytes, 0), bands = full.map((lane) => bandsOf(lane.n, line));
  // Once the eggs are there it opens with them.
  const unfold = () => { if (open) return onOpen(rowId); setPages({}); void Promise.all(full.map((lane) => readEggs(at, view, rowId, 0, seenOn(line, lane.n), lane.key).catch(() => {}))).then(() => onOpen(rowId)); };
  const high = !open ? HEAD : bands.reduce((all, one) => all + LANES + highOf(one, SIDE), HEAD + (lanes.length - full.length) * LOW + Math.max(0, lanes.length - 1) * PART);
  return (
    <li className={styles.shelf}>
      <Near stable like={open ? `card ${line} ${lanes.length} ${bands.map((one) => `${one.bands} ${one.paged}`).join(" ")}` : "card folded"} first={high} keep={!!picked}>{() => <>
        <Drawn on={setNear} />
        <header className={styles.card} data-store={headOf(jobId)} data-drop={land?.drop} data-tag={land?.tag} onClick={(e) => { if (!(e.target as Element).closest("button")) unfold(); }}>
          <Who job={job} />{pc && <small>{pc}</small>}
          <p><b>{`${n(files)}개`}</b>{files > 0 && <span>{bytes(size)}</span>}</p>
          <Arrow open={open} name={name} onTurn={unfold} />
        </header>
        <Fold open={open} lazy>{lanes.map((store) => <StoreLane key={store.key} looks={looks} rowId={rowId} store={store} line={line} pages={[pages[store.key] ?? 1, (page) => setPages((old) => ({ ...old, [store.key]: page }))]} picked={picked} onPick={onPick} onGone={onGone} onCarry={onCarry} />)}</Fold>
      </>}</Near>
    </li>
  );
});

// As high as the tallest page of a store, so that the numbers below stay where they are. How high that is follows from how many eggs each card has there, which only the program knows of all of them.
function Tallest({ looks: { at, view, turn, lost }, of, line, open, except, children }: { looks: Looks; of: string; line: number; open: boolean; except: string[]; children: React.ReactNode }) {
  // On phones the name and count sit above the eggs.
  const how = { of, line, per: STORE_CARDS_PER_PAGE, header: matchMedia("(max-width: 760px)").matches ? 56 : 0, open, except };
  const minHeight = useLoaded(`${at} ${JSON.stringify(how)}`, () => readTallest(at, view, how), lost, turn)?.value.tallest;
  return <div style={{ minHeight, overflowAnchor: "none" }}>{children}</div>;
}

// asked: the page that was pressed, page: the one that is shown until the other one is there.
function PcShelves({ asked, page, pages, folds, onPage, children }: { asked: number; page: number; pages: number; folds: string; onPage: (next: number) => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ page, folds, height: 0 });
  if (size.page !== page) setSize({ ...size, page, folds });
  else if (size.folds !== folds) setSize({ page, folds, height: 0 });
  if (pages <= 1) return children;
  return <>
    <div ref={box} style={{ minHeight: size.height, overflowAnchor: "none" }}>{children}</div>
    <div className={styles.under}><PageNumbers boxed page={asked} pages={pages} onPage={(next) => {
      if (next === asked) return;
      setSize({ page, folds, height: box.current?.offsetHeight ?? 0 });
      onPage(next);
    }} /></div>
  </>;
}

// Only the eggs, next to each other: as many lines as the window has room for, and always as high, so that the numbers below stay where they are.
const TILE = { wide: 92, high: 100 }, PAGER = 64; // px, the same as in the styles
const BOX = 62, TALL_BOX = 70, GAP = 10, NARROW = 760; // px: a file by itself that is folded, also in a narrow window
function Eggs({ eggs, still, each, lines, picked, onPick, onGone, onCarry }: { eggs: Egg[]; still: string; each: number; lines: number; picked: string; onPick: (egg: Egg | null) => void; onGone: () => void; onCarry: (egg: Egg, way: Way) => void }) {
  const frame = useRef<HTMLElement>(null), [menu, setMenu] = useState<MenuAt>(), its = eggs.slice(0, each * lines).filter((egg) => egg.job), selected = its.find((egg) => egg.id === picked);
  return (
    <EggFlow className={styles.eggs} still={still} ids={eggs.map(egg => egg.id)}>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${each}, minmax(0, 1fr))`, gridAutoRows: TILE.high, height: lines * TILE.high }}>
        {its.map((egg) => <figure key={egg.id} data-lies={egg.id} ref={egg === selected ? frame : undefined}><OneEgg egg={egg} wide={52} picked={egg === selected} onPick={(menu) => { setMenu(menu); onPick(egg); }} /><figcaption><b title={nameOf(egg.job)}>{nameOf(egg.job)}</b></figcaption></figure>)}
        {selected && <div className={shell.eggs} style={{ display: "contents" }}>
          <EggBubble key={selected.id} frame={frame} menu={menu} onClose={() => onPick(null)}>
            <TimelineDetails stored singlePlace egg={selected} onCarry={onCarry} onDeleted={() => { onPick(null); onGone(); }} />
          </EggBubble>
        </div>}
      </div>
    </EggFlow>
  );
}

// The files of one kind of stores in the view by file, each kind with pages of its own. scope: what is looked for: with something else it begins at the first page again.
const FIRST = { egg: 0, file: 0, height: 0, boxes: 0 }; // egg, file: which one was the first to be seen. Where the page has room for more or less of them, the one with this is shown. height: at least as high as the page before, until something is folded or the window changes
function useGroup(side: Side, scope: string, { each, lines, boxes }: { each: number; lines: number; boxes: number }) {
  const [kept, keep] = useState({ scope, ...FIRST });
  if (kept.scope !== scope) keep({ scope, ...FIRST });
  const first = kept.scope === scope ? kept : FIRST, box = useRef<HTMLDivElement>(null);
  const sizeIn = { brief: each * lines, full: boxes }, fromIn = { brief: Math.floor(first.egg / sizeIn.brief) * sizeIn.brief, full: Math.floor(first.file / boxes) * boxes };
  const turnTo = (look: Look, page: number) => keep({ ...first, scope, ...(look === "brief" ? { egg: (page - 1) * sizeIn.brief } : { file: (page - 1) * boxes, height: box.current?.offsetHeight ?? 0, boxes }) });
  return {
    side, box, sizeIn, fromIn, turnTo, low: first.boxes === boxes ? first.height : 0,
    load: (at: At, look: Look) => readList(at, side, true, fromIn[look], sizeIn[look]),
    release: useCallback(() => keep((now) => (now.height ? { ...now, height: 0 } : now)), []),
  };
}
type Wide = { at: At; turn: number; lost: (now: boolean) => void; on: boolean; look: Look; switching: boolean };
function useShown({ side, sizeIn, fromIn, load }: ReturnType<typeof useGroup>, { at, turn, lost, on, look, switching }: Wide) {
  const wants = (one: Look) => on && !!at && (look === one || switching);
  // Of a page that is not there any more it is the last one.
  const get = (look: Look) => async () => {
    const said = await load(at, look), size = sizeIn[look], from = said.eggs.length || !said.total ? fromIn[look] : (Math.ceil(said.total / size) - 1) * size;
    return { from, ...(from === fromIn[look] ? said : await readList(at, side, true, from, size)) };
  };
  const got = {
    brief: useLoaded(`${at} brief ${fromIn.brief} ${sizeIn.brief}`, wants("brief") ? get("brief") : null, lost, turn)?.value,
    full: useLoaded(`${at} full ${fromIn.full} ${sizeIn.full}`, wants("full") ? get("full") : null, lost, turn)?.value,
  };
  const shown = (look: Look) => {
    const had = hadList(at, side, true, fromIn[look], sizeIn[look]), its = had && (had.eggs.length || !had.total) ? { from: fromIn[look], ...had } : got[look], pages = Math.max(1, Math.ceil((its?.total ?? 0) / sizeIn[look]));
    return { eggs: its?.eggs ?? NO_EGGS, total: its?.total, pages, page: Math.min(Math.floor((its?.from ?? 0) / sizeIn[look]) + 1, pages) };
  };
  return { brief: shown("brief"), full: shown("full") };
}

// A shelf above the pressed arrow may replace its estimated height after the click.
// Keep the arrow as the reference until the user takes over, even for a late reply.
function keepArrow(event: MouseEvent) {
  const arrow = event.target instanceof Element && event.target.closest("button[data-arrow]");
  if (!arrow) return;
  const top = arrow.getBoundingClientRect().top;
  let position = scrollY;
  const scrolled = () => { if (scrollY !== position) stop(); };
  const body = document.body.style, anchor = body.overflowAnchor;
  body.overflowAnchor = "none";
  // The shared click guard leaves room below a shortened page. Give back
  // just that room at fold speed once the last box has settled.
  const root = document.getElementById("root")!;
  let shrinking: Animation | undefined;
  const events = ["pointerdown", "wheel", "touchmove", "keydown", "resize", "click"];
  const stop = () => {
    removeEventListener("scroll", scrolled);
    sizes.disconnect();
    changes.disconnect();
    shrinking?.cancel();
    body.overflowAnchor = anchor;
    events.forEach((name) => removeEventListener(name, stop, true));
  };
  const follow = () => {
    if (!arrow.isConnected) return stop();
    const delta = arrow.getBoundingClientRect().top - top;
    if (Math.abs(delta) >= 0.5) {
      scrollBy({ top: delta, behavior: "instant" });
      position = scrollY;
    }
    if (!moving(files) && root.offsetHeight < position + innerHeight) {
      sizes.disconnect();
      changes.disconnect();
      removeEventListener("scroll", scrolled);
      if (still()) { body.minHeight = ""; return stop(); }
      shrinking = document.body.animate([{ minHeight: position + innerHeight + "px" }, { minHeight: root.offsetHeight + "px" }], how);
      shrinking.onfinish = () => { body.minHeight = ""; stop(); };
    }
  };
  const sizes = new ResizeObserver(follow);
  const changes = new MutationObserver(follow);
  const files = event.currentTarget as HTMLElement;
  addEventListener("scroll", scrolled, { passive: true });
  sizes.observe(files);
  changes.observe(files, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
  events.forEach((name) => addEventListener(name, stop, { capture: true, passive: true }));
  return stop;
}

// How many eggs stand next to each other: as many as fit, twelve at most on a shelf. And how many lines of them, or folded boxes, the window has room for.
function useLine() {
  const frame = useRef<HTMLElement>(null);
  const [line, setLine] = useState(LINE);
  const [storeLine, setStoreLine] = useState(LINE);
  const [each, setEach] = useState(10), [{ high, wide }, setRoom] = useState(() => ({ high: innerHeight, wide: innerWidth }));
  useEffect(() => {
    const at = frame.current!;
    const seen = new ResizeObserver(() => {
      setEach(Math.max(1, Math.floor((at.clientWidth - 28) / TILE.wide)));
      const look = getComputedStyle(at), px = (name: string) => parseFloat(look.getPropertyValue(name)) || 0, board = px("--shelf-name");
      const width = at.clientWidth - 36 - board - px("--shelf-end");
      // The board has 8px of padding. On phones the narrower shelf margins already cover it.
      const fits = Math.min(LINE, Math.floor((width - (board ? 8 : 0)) / EACH));
      setLine(Math.max(LEAST, fits));
      setStoreLine(Math.max(1, fits));
    });
    seen.observe(at);
    const measure = () => setRoom({ high: innerHeight, wide: innerWidth });
    addEventListener("resize", measure);
    return () => { seen.disconnect(); removeEventListener("resize", measure); };
  }, []);
  // With its frame and the numbers above, the list is never higher than the window.
  return { frame, line, storeLine, each, lines: Math.max(1, Math.floor((high - PAGER - 24) / TILE.high)), boxes: Math.max(1, Math.floor((high - PAGER + GAP) / ((wide <= NARROW ? TALL_BOX : BOX) + GAP))) };
}

// The copy stores that were seen in this page already, by their PC: one that is added while another tab is open is new when this tab comes back.
type Met = { pcs: Set<string>; stores: Set<string> };
let met: Met = { pcs: new Set(), stores: new Set() };

const CHOOSE_STORE = "choose"; // Real store keys are JSON pairs.

// The permanent stores of the card, and the way to all others. Keep the targets still until release. The drop handler checks their current availability.
type Target = { id: string; title: string; drive?: LaneView["drive"]; pc: string; drop?: string; tag?: string }; // see landing
function Dock({ targets, over, several }: { targets: () => Target[]; over?: string; several: boolean }) {
  const [items] = useState(targets);
  return (
    <div className={styles.dock} data-dock="yes">
      <h3>마우스 드래그하여 영구 저장소에 복사 또는 이동</h3>
      <div>
        {items.map(({ id, title, drive, pc, drop, tag }) => (
          <span key={id} data-store={id} data-drop={drop ?? (over === boxOf(id) ? "over" : "yes")}>
            <Mark drive={drive} size={18} />{title}{several && pc && <small>{pc}</small>}{tag && <small data-lying>{tag}</small>}
          </span>
        ))}
        <span data-store={CHOOSE_STORE} data-drop={over === CHOOSE_STORE ? "over" : "yes"}>영구 저장소 선택</span>
      </div>
    </div>
  );
}

const SHELF = 92, CARD = 14 + HEAD + SIDE + LANES + PART + LOW; // px, about as high as one that is folded: of a store, and of a card
// Some shelves of one PC, or all in one store. They are asked for once they are to be seen. children: also told from which one on they are.
function Shelves({ looks: { at, view, turn, lost }, of, from = 0, count, load, children }: { looks: Looks; of: string; from?: number; count: number; load: (of: string, from: number, count: number) => Promise<RowsView>; children: (rows: RowView[], from: number) => React.ReactNode }) {
  const [near, setNear] = useState(false), [wanted, want] = useState(false), had = hadRows(at, of, from, count, view);
  if ((near || had) && !wanted) want(true);
  const got = useLoaded(`${at} ${of} ${from} ${count} ${view}`, wanted ? async () => ({ from, rows: (await load(of, from, count)).rows }) : null, lost, turn)?.value;
  const value = got ?? (had && { from, rows: had.rows });
  if (value) return children(value.rows, value.from);
  const height = count * (view === "stores" ? SHELF : CARD);
  return <Near stable like={`shelves ${count}`} first={height}><Drawn on={setNear} /><div style={{ height }} /></Near>;
}

export default function Files({ management, bar, summary, filtering, filterPane, list, crowd, jobs, pcOf, label }: { management: boolean; bar: HTMLDivElement | null; summary: boolean; filtering: boolean; filterPane: (bar: React.ReactNode) => React.ReactNode; list: PcView[]; crowd?: Crowd; jobs: JobView[]; pcOf?: (job: { pc?: string }) => string; label: string }) {
  const { head, loaded: answered, again, lost } = useFiles(list, jobs, crowd?.key);
  const [picked, setPicked] = useState("");
  const [carried, setCarried] = useState<{ egg: Egg; way: Way | ""; to?: string; there?: string; anchor?: HTMLElement; over?: boolean; dock?: boolean; line?: string; route?: { to: string } } | null>(null); // is being copied or moved. line: of a card, that it was put on
  const [party, setParty] = useState<{ eggs: Egg[]; way?: Way; store?: string; card?: JobView; anchor?: HTMLElement; dock?: boolean } | null>(null); // the same for several. Without a store it is chosen there: of the card on whose title line they were put
  const [typed, setTyped] = useState(""), [where, setWhere] = useState(""), [period, setPeriod] = useState("");
  useEffect(() => {
    if (filtering) return;
    // Clear the filters after the closing animation, as on the backup cards.
    const timer = setTimeout(() => { setTyped(""); setWhere(""); setPeriod(""); }, TIME);
    return () => clearTimeout(timer);
  }, [filtering]);
  const { frame, line: regularLine, storeLine, each, lines, boxes } = useLine();
  useLayoutEffect(() => {
    const files = frame.current!;
    let release: (() => void) | undefined;
    const press = (event: MouseEvent) => { release = keepArrow(event); };
    files.addEventListener("click", press, true);
    return () => { files.removeEventListener("click", press, true); release?.(); };
  }, [frame]);
  const { defaultOpen, isOpen, exceptions, setOne, setMany, setAll } = useFolds("files");
  const [now] = useState(Date.now);
  const [chosen, setView] = useState<View>("cards");
  const [look, setLook] = useState(readLook);
  const lists = useRef<HTMLDivElement>(null);
  const cardList = useRef<HTMLUListElement>(null), pcList = useRef<HTMLDivElement>(null);
  const resizing = useRef<Animation | null>(null);
  const [switching, setSwitching] = useState(false);
  const chooseLook = (next: Look) => {
    setPicked("");
    if (next === look) return;
    // Both lists have to be there before one turns into the other.
    void Promise.all(both.map((group) => group.load(at, next))).catch(() => {}).then(() => showLook.current(next));
  };
  const lookNow = (next: Look) => {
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
  const showLook = useRef(lookNow);
  useEffect(() => { showLook.current = lookNow; });
  const several = !!pcOf, looked = useDeferredValue(typed), words = looked.normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean);
  const mailAt = useAccounts(list.map(({ id }) => id));
  // The same account can be connected on several PCs: any of them may know it.
  const mails = JSON.stringify((head?.places ?? []).map(({ id, cloud, about }) => { if (about || !cloud || !tellsAccount(cloud)) return about; const told = list.map((pc) => mailAt(pc.id, id)); return told.find((mail) => mail && mail !== UNKNOWN) ?? told.find(Boolean); }));
  const placed = useMemo(() => (head?.places ?? []).map(({ id, pc, cloud, name }, i): [string, string] => [id, (cloud || pc === undefined ? [cloudName(cloud), tr((JSON.parse(mails) as (string | null)[])[i] ?? "")] : [name, pcOf?.({ pc })]).filter(Boolean).join("\u2002")]).sort((a, b) => a[1].localeCompare(b[1])), [head?.places, pcOf, mails]);
  const place = several && placed.some(([id]) => id === where) ? where : "", within = PERIODS.find(([id]) => several && id === period) ?? PERIODS[0];
  const showCount = typed === looked && words.length > 0;
  const sought = words.length > 0 || !!place || !!within[0];
  const wanted = words.join(" ");
  // Whatever is looked for, sorted and counted is done by the program. This only says which part of it is open now.
  const at = head ? atOf(head.rev, { find: wanted, place, period: within[0], ...(within[0] && { now }), ...(wanted && { lang: language, zone }) }) : "";
  const scope = JSON.stringify([chosen, wanted, place, within[0]]);
  const [choice, choose] = useState({ scope, page: 1, height: 0 });
  const [pcPages, setPcPages] = useState(new Map<string, number>());
  const [storeCards, setStoreCards] = useState(new Map<string, number>());
  if (choice.scope !== scope) {
    choose({ scope, page: 1, height: 0 });
    setPcPages(new Map());
    setPicked("");
  }
  const mains = useGroup("main", scope, { each, lines, boxes }), copied = useGroup("copies", scope, { each, lines, boxes }), both = [mains, copied];
  const wantedPage = choice.scope === scope ? choice.page : 1;
  const pcPage = (pc: string, cards: number) => Math.min(pcPages.get(pc) ?? 1, Math.max(1, Math.ceil(cards / CARDS_PER_PAGE)));
  const storePart = (id: string, cards: number) => { const from = (Math.min(storeCards.get(id) ?? 1, Math.max(1, Math.ceil(cards / STORE_CARDS_PER_PAGE))) - 1) * STORE_CARDS_PER_PAGE; return { from, count: Math.min(STORE_CARDS_PER_PAGE, cards - from) }; };
  // With the eggs that are seen first.
  const loadRows = async (at: At, view: View, line: number, of: string, from: number, count: number) => {
    const said = await readRows(at, of, from, count, view);
    await Promise.all(said.rows.slice(0, CARDS_PER_PAGE).filter(({ id }) => isOpen(id)).flatMap(({ id, n, lanes }) => (lanes ? lanes.flatMap((lane) => (lane.n ? readEggs(at, view, id, 0, seenOn(line, lane.n), lane.key) : [])) : [readEggs(at, view, id, 0, seenOn(line, n))])));
    return said;
  };
  // All that belongs together is shown at the same time. Until then what was there before stays, also when another way to look at the files was pressed.
  const scene = useLoaded(`${at} ${chosen} ${chosen === "cards" ? wantedPage : ""}`, at ? async () => {
    const view = chosen, load = (of: string, from: number, count: number, line = regularLine) => loadRows(at, view, line, of, from, count);
    const [found, said] = await Promise.all([readFound(at, view), view === "cards" ? load("cards", (wantedPage - 1) * CARDS_PER_PAGE, CARDS_PER_PAGE) : undefined]);
    const last = Math.max(1, Math.ceil(found.cards / CARDS_PER_PAGE)), page = view === "cards" ? Math.min(wantedPage, last) : 1;
    const { rows } = page < wantedPage ? await load("cards", (page - 1) * CARDS_PER_PAGE, CARDS_PER_PAGE) : said ?? { rows: NO_ROWS };
    if (view === "files") await Promise.all(both.map((group) => group.load(at, look)));
    // Those further down are asked for when one gets there.
    const cards = new Map(found.pcs);
    if (view === "pcs") await Promise.all(pcWindow(list, cards, wantedPage).shown.filter(({ id }) => isOpen("files " + id)).slice(0, SOONEST).map(({ id }) => { const all = cards.get(id)!, from = (pcPage(id, all) - 1) * CARDS_PER_PAGE; return load(`pc ${id}`, from, Math.min(CARDS_PER_PAGE, all - from)); }));
    if (view === "stores") await Promise.all(found.stores.filter(({ id }) => isOpen(`store ${id}`)).slice(0, SOONEST).map(({ id, cards }) => { const { from, count } = storePart(id, cards); return load(`store ${id}`, from, count, storeLine); }));
    return { at, view, page, found, rows };
  } : null, lost, head?.turn)?.value;
  const view = scene?.view ?? chosen, found = scene?.found, rows = scene?.rows ?? NO_ROWS, loaded = answered && !!scene;
  const matches = found?.files ?? 0;
  const onPcs = useMemo(() => new Map(found?.pcs), [found]);
  const pcs = useMemo(() => pcWindow(view === "pcs" ? list : [], onPcs, wantedPage), [view, list, onPcs, wantedPage]);
  const pages = view === "cards" ? Math.max(1, Math.ceil((found?.cards ?? 0) / CARDS_PER_PAGE)) : pcs.pages;
  const page = Math.min(wantedPage, pages);
  const looks = useMemo((): Looks => ({ at: scene?.at ?? "", view, turn: head?.turn ?? 0, lost }), [scene?.at, view, head?.turn, lost]);
  const turnPage = (next: number) => {
    if (next === page) return;
    setPicked("");
    choose({ scope, page: next, height: pcList.current?.getBoundingClientRect().height ?? cardList.current?.offsetHeight ?? 0 });
  };
  const pick = useCallback((one: Egg | null) => setPicked(one ? ` ${one.id}` : ""), []);
  const pickIn = useCallback((row: string, one: Egg | null) => setPicked(one ? `${row} ${one.id}` : ""), []);
  const carry = useCallback((egg: Egg, way: Way | "") => {
    if (!way) setPicked("");
    setCarried({ egg, way });
  }, []);
  const { release: releaseMain } = mains, { release: releaseCopies } = copied;
  const releaseHeight = useCallback(() => { choose((current) => current.height ? { ...current, height: 0 } : current); releaseMain(); releaseCopies(); }, [releaseMain, releaseCopies]);
  const turn = useCallback((id: string) => { releaseHeight(); setOne(id, !isOpen(id)); }, [isOpen, setOne, releaseHeight]);
  const turnFile = useCallback((id: string) => turn("detail " + id), [turn]);
  const depots = useContext(Depots);
  const stores = useMemo(() => new Map(found?.stores.map((store) => [store.id, store])), [found]);
  const checked = useMemo(() => new Map(head?.checked.map(([pc, its]) => [pc, new Set(its)])), [head?.checked]), ships = useMemo(() => new Set(head?.ships), [head?.ships]);
  const owners = new Map<string, string>();
  const privateStores = jobs.flatMap((job) => (job.cloudStores ?? []).filter((s) => !s.link).map((s) => {
    owners.set(s.id, job.id);
    return { ...s, pc: job.pc ?? "" };
  }));
  const registered = list.flatMap((pc) => [...depots[pc.id] ?? [], ...privateStores.filter((s) => s.pc === pc.id)].map((store) => {
    const id = storeKey(pc.id, store.id);
    const known = pc.online && !store.lacks && checked.get(pc.id)?.has(store.id);
    return { id, pc, store, its: known ? stores.get(id) ?? { cards: 0, files: 0, bytes: 0 } : undefined };
  }));
  // Both groups have pages of their own. A copy store that was added opens its page; those of a PC that was not known before are not new.
  const [storePage, setStorePage] = useState({ backups: 1, copies: 1 });
  const storeLists = { backups: useRef<HTMLDivElement>(null), copies: useRef<HTMLDivElement>(null) };
  const backupsTitle = useRoom(), copiesTitle = useRoom();
  const [blank, setBlank] = useState<Record<string, boolean>>({}); // empty stores that were opened or closed by hand, for when their page comes back
  const [knownStores, setKnownStores] = useState(met);
  const copyStores = registered.filter(({ store }) => isCopy(store)), told = list.filter((pc) => depots[pc.id]);
  if (told.some((pc) => !knownStores.pcs.has(pc.id)) || copyStores.some(({ id, pc }) => depots[pc.id] && !knownStores.stores.has(id))) {
    const added = copyStores.findLastIndex(({ id, pc }) => knownStores.pcs.has(pc.id) && !knownStores.stores.has(id));
    if (added >= 0) setStorePage((all) => ({ ...all, copies: Math.floor(added / STORES_PER_PAGE) + 1 }));
    setKnownStores({ pcs: new Set([...knownStores.pcs, ...told.map((pc) => pc.id)]), stores: new Set([...knownStores.stores, ...copyStores.flatMap(({ id, pc }) => (depots[pc.id] ? [id] : []))]) });
  }
  useEffect(() => { met = knownStores; }, [knownStores]);
  // All views use the bulk choice, even before the inventory arrives or when a row is an exception.
  const action = defaultOpen ? "전체 접기" : "전체 펴기";
  const toggle = () => { releaseHeight(); for (const box of Object.values(storeLists)) if (box.current) box.current.style.minHeight = ""; setBlank({}); setPicked(""); setAll(!defaultOpen, defaultOpen && view === "stores" ? ["store group copies"] : []); };
  // What was folded away opens once it is known what is in it.
  const press = useRef(turn);
  useEffect(() => { press.current = turn; });
  const fold = (id: string, ready?: () => Promise<unknown>) => { setPicked(""); if (isOpen(id) || !ready) turn(id); else void ready().catch(() => {}).then(() => press.current(id)); };
  // What can be tidied up is what is in the list now: the open page of the cards, or of each PC that is unfolded, or everything that was looked for. In the view by store only what lies in those that are shown.
  const reach: Scope = view === "cards" ? { view, size: CARDS_PER_PAGE, page: scene?.page ?? 1 } : view === "pcs" ? { view, size: CARDS_PER_PAGE, pcs: (found?.pcs ?? []).flatMap(([pc, cards]) => (isOpen("files " + pc) ? [[pc, pcPage(pc, cards)] as [string, number]] : [])) } : { view };
  const tidy = useLoaded(`${looks.at} ${JSON.stringify(reach)}`, management && scene ? () => readGroups(looks.at, reach) : null, lost, head?.turn)?.value;
  const readable = new Set(registered.flatMap(({ id, its }) => (its ? [id] : [])));
  const tidying = tidy && view === "stores" ? { ...tidy, groups: tidy.groups.filter(({ store, whole }) => whole || readable.has(store!)) } : tidy;
  const known = new Map(jobs.map((job) => [job.id, job])), live = { get: (id: string) => heldCard(id) ?? known.get(id) };
  const busy = ` ${[...new Set([...jobs.filter((job) => isBusy(heldCard(job.id) ?? job)), ...[...useVirtual().held.values()].filter(isBusy)].map(({ id }) => id))].sort().join(" ")} `;
  const detail = (one: Egg) => {
    const open = isOpen("detail " + one.id);
    return (
      <Stage key={one.id} egg={one} live={live.get(one.job.id)} pc={pcOf?.(one.job)} open={open} onTurn={turnFile} onCarry={carry}
        onGone={() => { setPicked((id) => id === one.id ? "" : id); again(); }} />
    );
  };
  const files = view === "files";
  const wide: Wide = { at: looks.at, turn: head?.turn ?? 0, lost, on: files, look, switching };
  const shown = { main: useShown(mains, wide), copies: useShown(copied, wide) };
  useHold([...new Set([shown.main, shown.copies].flatMap((group) => group[look].eggs.flatMap(({ job }) => job?.id ?? [])))]);
  // Both kinds of stores look alike. What they are is said before the numbers.
  const group = (look: Look) => SIDES.map(([side, title, sign]) => {
    const its = side === "main" ? mains : copied, { eggs, total, page, pages } = shown[side][look];
    return <section key={side} className={styles.kind} aria-label={title}>
      <header><h3><Sign of={sign} /><StoreRole big copy={side === "copies"} /><b>{total === undefined ? NONE : `${n(total)}개`}</b></h3><PageNumbers snug page={page} pages={pages} onPage={(next) => { setPicked(""); its.turnTo(look, next); }} /></header>
      {look === "full" ? <div ref={its.box} className={styles.stack} style={pages > 1 ? { minHeight: its.low, alignContent: "start", overflowAnchor: "none" } : undefined}>{eggs.filter((one) => one.job).map(detail)}</div>
        : <Eggs key={`${wanted} ${place} ${within[0]}`} eggs={eggs} still={`${page} ${each * lines}`} each={each} lines={pages > 1 ? lines : Math.max(1, Math.ceil((total ?? 0) / each))} picked={picked.slice(1)} onPick={pick} onGone={again} onCarry={carry} />}
    </section>;
  });
  // A card that was added a moment ago can be known to the program sooner than here: it shows once it is.
  const timeline = (group: RowView[], pc?: string, line = regularLine) => (
    <ul className={styles.shelves} ref={group === rows ? cardList : undefined} style={group === rows && pages > 1 ? { minHeight: choice.height, overflowAnchor: "none" } : undefined}>{group.filter((row) => cardFor(row.job)).map((row) => {
      const One = row.lanes ? Shelf : Row;
      return <One key={JSON.stringify([row.id, wanted, place, within[0]])} looks={looks} row={row} line={line} pc={pc ?? (view === "pcs" ? undefined : pcOf?.(cardFor(row.job)))}
        picked={picked.startsWith(`${row.id} `) ? picked.slice(row.id.length + 1) : undefined} open={isOpen(row.id)} onOpen={turn} onPick={pickIn} onGone={again} onCarry={carry} />;
    })}</ul>
  );
  // To every copy store, also one of another PC or in a cloud.
  const ghost = useRef<HTMLDivElement>(null);
  const eggOf = eggFor;
  // Only real transfers need shipping support at both ends.
  const cannot = (pc: PcView, from: string, cloud: boolean) => (!pc.online ? "연결 끊김" : pc.id === from && !cloud ? "" : [pc.id, from].some((id) => id.startsWith("virtual-")) ? "가상 PC에서는 안 됨" : ships.has(pc.id) && ships.has(from) ? "" : "프로그램 버전업 필요");
  // A folder that is a permanent store of this card alone: no store for all is known by its id.
  const privateOf = ({ card, store }: { card: string; store: string }, egg: Egg) => (card === egg.job.id ? (live.get(card) ?? egg.job).stores?.find((s) => !s.depot && `store ${s.id}` === store) : undefined);
  const refuses = (egg: Egg, id: string, over = false) => { // over: one with its name there can be overwritten
    if (id === CHOOSE_STORE) return "";
    const line = onLine(id), only = line && privateOf(line, egg);
    const box = boxOf(id), to = registered.find((one) => one.id === box), inBox = ({ pc, file: { depot } }: Spot) => !!depot && (storeKey(pc, depot) === box || (pc === to?.pc.id && !!to.store.same?.includes(depot))), its = lying(egg, (spot) => (line && (only || !line.copy) ? line.card === egg.job.id && laneOf(spot) === line.key || (line.copy && inBox(spot)) : inBox(spot)), line ? line.copy : !!to && isCopy(to.store));
    if (its && !(over && its === HAS)) return its;
    if (line && only) return !list.find((pc) => pc.id === line.pc)?.online ? "연결 끊김" : only.dest ? "" : "설정 필요";
    if (!to || !isCopy(to.store) || (owners.has(to.store.id) && owners.get(to.store.id) !== egg.job.id)) return ONLY_KEPT;
    if (!to.pc.online) return "연결 끊김";
    const reason = egg.job.id.startsWith("virtual-") ? "" : egg.spots.map((s) => cannot(to.pc, s.pc, !!to.store.drive || !!s.file.guest)).sort((a, b) => a.length - b.length)[0];
    return reason || to.store.lacks || (to.its ? "" : "조회 불가");
  };
  const refusesAll = (eggs: Egg[], id: string, over = false) => together(eggs.map((egg) => refuses(egg, id, over)));
  const targetsFor = (eggs: Egg[]): Target[] => [...new Map([...new Map(eggs.map((egg) => [egg.job.id, egg])).values()].flatMap(({ job }) => lanesOf(live.get(job.id) ?? job).filter(({ copy }) => copy).map(({ key, pc, depot, name, drive }) => {
    const id = depot ? storeKey(pc, depot) : lineOn(job.id, key), { drop, tag } = landing((over) => refusesAll(eggs, id, over));
    return [id, { id, title: registered.find((one) => one.id === id)?.store.title ?? name, drive, pc: list.find((one) => one.id === pc)?.name ?? "", drop, tag }] as const;
  }))).values()];
  // Where several eggs go that are put on a store or a line: each of them to the folder of its own card there.
  const aim = (egg: Egg, id: string): Aim => {
    const why = refuses(egg, id, true), line = onLine(id), only = line && privateOf(line, egg), to = registered.find((one) => one.id === boxOf(id));
    return { why, to: only ? { pc: line.pc, depot: "", store: only.id, cloud: false, title: titleAt(id) } : to && { pc: to.pc.id, depot: to.store.id, cloud: !!to.store.drive, title: to.store.title } };
  };
  // The title line of a card: which of its stores is asked then.
  const cardOn = (id: string) => { const card = cardIn(id); return card === undefined ? undefined : live.get(card) ?? cardFor(card); };
  const aimOn = (card: JobView, egg: Egg, line: string) => aimAtHead(card, egg, line, list);
  const titleAt = (id: string) => registered.find((one) => one.id === boxOf(id))?.store.title ?? targetsFor(taken).find((one) => one.id === id)?.title ?? "";
  const shelfOf = (id: string): Place => {
    const to = registered.find((one) => one.id === boxOf(id)), pc = to?.pc ?? list.find((one) => one.id === onLine(id)?.pc);
    return { id, title: titleAt(id), drive: to?.store.drive, pc: several ? pc?.name ?? "" : "", free: to?.store.room?.free };
  };
  const drags = may("edit") && registered.some(({ store }) => isCopy(store));
  const marks = useMarks(frame, drags, scope);
  // One of the marked eggs takes all of them along.
  const partyOf = (id: string) => (marks.ids.length > 1 && marks.ids.includes(id) ? marks.ids : [id]).flatMap((one) => eggOf(one) ?? []);
  const drag = useDrag(frame, ghost, drags, (id) => partyOf(id).some((egg) => !holds(egg, live.get(egg.job.id) ?? egg.job)), (id, store, node) => {
    const egg = eggOf(id), eggs = partyOf(id);
    if (!egg) return;
    const card = cardOn(store);
    if (card) {
      const reason = refusedAt(card, eggs, aimOn);
      if (reason) return explain(node, reason);
      setPicked("");
      return setParty({ eggs, card, anchor: node });
    }
    if (eggs.length > 1) {
      const reason = store === CHOOSE_STORE ? "" : refusesAll(eggs, store, may("delete"));
      if (reason) return explain(node, reason, lyingDrop(reason) ? 1500 : undefined);
      setPicked("");
      return setParty(store === CHOOSE_STORE ? { eggs } : { eggs, store, anchor: onLine(store) ? node : node.querySelector("header") ?? node, dock: !!node.closest("[data-dock]") });
    }
    if (store === CHOOSE_STORE) return carry(egg, "");
    const line = onLine(store);
    const over = refuses(egg, store) === HAS && may("delete"), reason = refuses(egg, store, over);
    if (reason) {
      explain(node, reason, lyingDrop(reason) ? 1500 : undefined);
      return;
    }
    if (line) {
      setPicked("");
      const only = privateOf(line, egg), title = only ? permanentName(only.name) || `영구 저장소 ${(live.get(line.card) ?? egg.job).stores!.indexOf(only) + 1}` : registered.find((one) => one.id === boxOf(store))!.store.title;
      return setCarried({ egg, way: "", to: only?.id ?? line.store, there: line.pc, anchor: node, over, line: store, dock: !!node.closest("[data-dock]"), route: { to: title } });
    }
    const target = registered.find((one) => one.id === store)!;
    setPicked("");
    const dock = !!node.closest("[data-dock]");
    setCarried({ egg, way: "", to: target.store.id, there: target.pc.id, anchor: node.querySelector("header") ?? node, over, dock });
  }, undefined, (id) => together(partyOf(id).map((egg) => holds(egg, live.get(egg.job.id) ?? egg.job))));
  const dragged = drag ? eggOf(drag.id) : undefined, taken = drag ? partyOf(drag.id) : party?.eggs ?? [], why = (id: string, over?: boolean) => refusesAll(taken, id, over), asks = carried?.line ?? (party?.card ? headOf(party.card.id) : party?.store);
  const landAt = (id: string) => {
    const card = cardOn(headOf(id)), over = (drag?.over ?? asks) === headOf(id), no = drag && card ? refusedAt(card, taken, aimOn) : "";
    return !over && (!drag || no) ? {} : { drop: no ? "no" : over ? "over" : "yes", tag: over && drag ? tr(no || PUT) : undefined };
  };
  const taking: Taking | null = dragged && drag ? { cards: new Set(taken.map(({ job }) => job.id)), over: drag.over, refuses: why, head: landAt } : asks ? { over: asks, refuses: why, head: landAt } : null;
  const landOn = (id: string) => { if (!dragged || !drag) return {}; const { drop, tag } = landing((over) => why(id, over)); return { drop: drop ?? (drag.over === id ? "over" : "yes"), tag }; };
  // The same for the menu of the right button.
  const among: Several = (id) => {
    if (marks.ids.length < 2 || !marks.ids.includes(id)) return;
    const eggs = partyOf(id), why = (way: Way) => together(eggs.map((egg) => { const job = live.get(egg.job.id) ?? egg.job; return way === "move" ? whyFixed(egg, job) : holds(egg, job); }));
    return eggs.length < 2 ? undefined : { count: eggs.length, no: why, carry: (way) => setParty({ eggs, way }) };
  };
  // The stores with what lies in them. Those for copies are at the bottom of every view.
  const storeGroup = (copy: boolean) => {
    const group = registered.filter(({ store }) => isCopy(store) === copy), title = copy ? "영구 저장소" : "백업 저장소";
    if (copy && !group.length) return null;
    const sum = group.reduce((all, { its }) => all + (its?.files ?? 0), 0);
    const groupId = copy ? "store group copies" : "store group backups", open = isOpen(groupId);
    const which = copy ? "copies" : "backups", box = storeLists[which];
    const storePages = Math.max(1, Math.ceil(group.length / STORES_PER_PAGE)), at = Math.min(storePage[which], storePages);
    // The list never gets lower by another page, so the window does not move up.
    const turnStorePage = (next: number) => {
      setPicked("");
      if (box.current) box.current.style.minHeight = `${box.current.offsetHeight}px`;
      setStorePage((all) => ({ ...all, [which]: next }));
    };
    // The numbers stand in the title where they fit beside its text and buttons, or else right under it.
    const { room, place } = copy ? copiesTitle : backupsTitle, fits = room >= Math.min(TITLE_PAGES, 170 + 36 * storePages);
    const turnStore = () => { if (box.current) box.current.style.minHeight = ""; };
    const load = (of: string, from: number, count: number) => loadRows(looks.at, view, storeLine, of, from, count);
    const folded = copy && view === "stores" && !defaultOpen;
    const storeOpen = ({ id, its, pc, store }: typeof group[number]) => its?.files || folded
      ? isOpen(`store ${id}`) : blank[id] ?? (!!its || !pc.online || !!store.lacks);
    const anyOpen = group.some(storeOpen);
    const label = anyOpen ? "전체 접기" : "전체 펴기";
    const turnBoxes = (ids: string[], next: boolean, empty = false) => {
      turnStore();
      setPicked("");
      if (!empty) setMany(ids.map((id) => `store ${id}`), next);
      setBlank((old) => ({ ...old, ...Object.fromEntries(ids.map((id) => [id, next])) }));
    };
    const numbers = <PageNumbers boxed={!fits} page={at} pages={storePages} onPage={turnStorePage} />;
    return <section className={styles.stores} aria-label={title}>
      <h3><Sign of={copy ? "copy" : "disk"} /><span className={styles.storeName}><StoreRole big copy={copy} />{group.length > 0 && <small>{`${n(group.length)}곳\u2002백업 파일 ${n(sum)}개`}</small>}</span>{storePages > 1 && <span ref={place} className={styles.titlePages} data-shown={open} inert={!open}>{fits && numbers}</span>}{group.length > 0 && <>
        <span className={sift.sift}>
          <button type="button" aria-label={label} aria-pressed={!anyOpen} onClick={() => turnBoxes(group.map(({ id }) => id), !anyOpen)}>
            <Sign of={anyOpen ? "lines" : "cards"} /><span data-word="yes"><Steady of={["전체 접기", "전체 펴기"]} now={label} /></span>
          </button>
        </span>
        <Arrow open={open} name={title} onTurn={() => fold(groupId)} />
      </>}</h3>
      {!group.length && <p>{list.some((pc) => !depots[pc.id]) ? "조회 불가" : "등록된 저장소 없음"}</p>}
      <Fold open={open} lazy>
        {storePages > 1 && !fits && <div className={styles.over}>{numbers}</div>}
        <div ref={box} style={storePages > 1 ? { overflowAnchor: "none" } : undefined}>{group.slice((at - 1) * STORES_PER_PAGE, at * STORES_PER_PAGE).map((item) => {
          const { id, pc, store, its } = item, expanded = storeOpen(item), of = `store ${id}`, cards = its?.cards ?? 0, { from, count } = storePart(id, cards);
          // Once it is known what is in it, it opens.
          const turnBox = () => { const go = () => turnBoxes([id], !expanded, !its?.files && !folded); if (expanded || !cards) go(); else void load(of, from, count).catch(() => {}).then(go); };
          return <Store key={id} id={id} pc={pc} store={store} several={several} files={its?.files} size={its?.bytes ?? 0} {...landOn(id)}
            open={expanded} onTurn={turnBox}><Shelves looks={looks} of={of} from={from} count={count} load={load}>{(rows) => cards <= STORE_CARDS_PER_PAGE ? timeline(rows, "", storeLine) : (
              <div className={styles.storePages}>
                <Tallest looks={looks} of={of} line={storeLine} open={defaultOpen} except={[...exceptions].filter((one) => one.startsWith(`[${JSON.stringify(id)},`))}>{timeline(rows, "", storeLine)}</Tallest>
                <PageNumbers page={from / STORE_CARDS_PER_PAGE + 1} pages={Math.ceil(cards / STORE_CARDS_PER_PAGE)} onPage={(next) => {
                  setPicked("");
                  setStoreCards((old) => new Map(old).set(id, next));
                }} />
              </div>
            )}</Shelves></Store>;
        })}</div>
      </Fold>
    </section>;
  };
  const measuring = !!head?.soon, fileCount = head?.files ?? 0;
  return (
    <Busy value={busy}><Takes value={taking}><Together value={among}><section ref={frame} className={styles.files} data-drags={drags || undefined} data-party={(drag && taken.length > 1) || undefined} aria-label={label} aria-busy={!loaded}>
      {bar && createPortal(
        <button type="button" aria-label={action} aria-pressed={!defaultOpen} onClick={toggle}>
          <Sign of={defaultOpen ? "lines" : "cards"} />
          {/* Retain the original width in every language without showing the former file labels. */}
          <span data-word="yes"><Steady of={["전체 접기", "전체 펴기", "간략히 보기", "자세히 보기"]} now={action} /></span>
        </button>, bar,
      )}
      <div role="group" aria-label="보기 방식" className={`${base.tabs} ${styles.views}`}>
        {VIEWS.map(([id, title, sign]) => <button key={id} type="button" aria-pressed={chosen === id} onClick={() => { setPicked(""); setView(id); }}><Sign of={sign} />{title}</button>)}
      </div>
      {filterPane(
        <div className={styles.tools}>
          <label data-looks={showCount || undefined}><Sign of="search" /><input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="파일 이름, 백업 이름, 날짜 찾기" aria-label="백업 파일 찾기" autoComplete="off" spellCheck={false} /><span role="status">{showCount ? `${n(matches)}개 찾음` : NONE}</span></label>
          {several && <select className={base.choose} aria-label="저장 위치" value={place} onChange={(e) => setWhere(e.target.value)}><option value="">전체 저장 위치</option>{placed.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
          {several && <select className={base.choose} aria-label="기간" value={within[0]} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
        </div>
      )}
      <Fold open={summary} lazy>
        <section className={styles.sums} aria-labelledby="files-summary">
          <svg viewBox="-22 -20 44 34" width="92" height="71" aria-hidden="true">{[[-9.6, -1.4, -10], [9.6, -1.4, 10], [0, 2.2, 0]].map(([x, y, lean], i) => <g key={x} transform={`translate(${x} ${y}) rotate(${lean}) scale(0.72)`}><Shell of={[(["split", "folder", "whole"] as const)[i]]} /></g>)}</svg>
          <div>
            <h3 id="files-summary">전체 요약</h3>
            <p><small>백업 파일 총</small><b>{loaded ? `${n(fileCount)}개` : NONE}</b>{loaded && <span>{measuring ? "용량 재는 중" : bytes(head!.bytes)}</span>}</p>
          </div>
          <dl>
            <div><dt>총 백업 카드</dt><dd>{`${n(head?.cards ?? 0)}개`}</dd></div>
            <div><dt>총 저장 위치 수</dt><dd>{loaded ? `${n(placed.length)}곳` : NONE}</dd></div>
            <div><dt>가장 최근 백업</dt><dd>{head?.last ? time(head.last) : NONE}</dd></div>
          </dl>
        </section>
      </Fold>
      <Fold open={management} lazy>
        <Retention list={list} jobs={jobs} tidying={tidying} names={() => readNames(looks.at, reach, tidy!.groups)} loaded={loaded} again={again} />
      </Fold>
      {view === "files" && <div className={`${base.tabs} ${styles.views} ${styles.controls}`} role="group" aria-label="보기">
        {LOOKS.map(([id, title, sign]) => <button key={id} type="button" aria-pressed={look === id} onClick={() => chooseLook(id)}><Sign of={sign} />{title}</button>)}
      </div>}
      {view !== "stores" && loaded && sought && !matches && <p className={base.empty} role="status">검색 결과 없음</p>}
      {view === "stores" ? <div className={styles.stack}>
        {list.filter((pc) => !depots[pc.id]).map((pc) => <p key={pc.id}>{pc.name || "이 PC"} (조회 불가)</p>)}
        {storeGroup(false)}
        {storeGroup(true)}
      </div> : <>
        {pages > 1 && <div className={styles.over}><PageNumbers boxed page={page} pages={pages} onPage={turnPage} /></div>}
        {view === "files" ? (matches > 0 || switching) && <div ref={lists} className={styles.lists} data-switching={switching || undefined}>
          {(["full", "brief"] as const).map((one) => (look === one || switching) && <div key={one} className={styles.kinds} inert={look !== one}>{group(one)}</div>)}
        </div> : view === "pcs" ? <div ref={pcList} style={pages > 1 ? { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start", minHeight: choice.height, overflowAnchor: "none" } : { display: "contents" }}>
          {pcs.shown.map((pc) => {
            const cards = onPcs.get(pc.id)!, id = `files ${pc.id}`, open = isOpen(id), of = `pc ${pc.id}`, page = pcPage(pc.id, cards), from = (page - 1) * CARDS_PER_PAGE, count = Math.min(CARDS_PER_PAGE, cards - from);
            const load = (of: string, from: number, count: number) => loadRows(looks.at, view, regularLine, of, from, count);
            return <section className={styles.group} key={pc.id}>
              <h3><Sign of="pc" />{pc.name || "이 PC"}<Arrow open={open} name={pc.name || "이 PC"} onTurn={() => fold(id, () => load(of, from, count))} /></h3>
              <Fold open={open} lazy>
                <Shelves looks={looks} of={of} from={from} count={count} load={load}>{(rows, first) => (
                  <PcShelves asked={page} page={Math.floor(first / CARDS_PER_PAGE) + 1} pages={Math.ceil(cards / CARDS_PER_PAGE)} folds={rows.map((row) => Number(isOpen(row.id))).join("")}
                    onPage={(next) => {
                      setPicked("");
                      setPcPages((old) => new Map(old).set(pc.id, next));
                    }}>
                    {timeline(rows)}
                  </PcShelves>
                )}</Shelves>
              </Fold>
            </section>;
          })}
        </div> : rows.length > 0 && timeline(rows)}
              </>}
      {marks.shown}
      {((dragged && drag) || carried?.dock || party?.dock) && createPortal(<>
        {dragged && drag && <div ref={ghost} className={styles.ghost} data-many={taken.length > 1 || undefined}><OneEgg egg={dragged} wide={52} big />{taken.filter((egg) => egg !== dragged).slice(0, 2).map((egg) => <OneEgg key={egg.id} egg={egg} wide={52} big />)}{drag.over && !onLine(drag.over) && cardIn(drag.over) === undefined && why(drag.over) && <span>{why(drag.over)}</span>}</div>}
        {dragged && drag && (taken.length > 1 ? <NameTags ghost={ghost} text={`${n(taken.length)}개`} /> : <NameTags ghost={ghost} text={dragged.name} name={dragged.name} from={drag.id} />)}
        <Dock targets={() => dragged ? targetsFor(taken) : []} over={boxOf(drag?.over ?? (carried ?? party)?.anchor?.dataset.store)} several={several} />
      </>, document.body)}
      {carried && <Carry {...carried} live={live.get(carried.egg.job.id)} pc={pcOf?.(carried.egg.job)} onDone={again} onClose={() => setCarried(null)} />}
      {party && <CarryMany {...party} card={party.card && nameOf(party.card)} aim={party.card ? (egg, line) => aimOn(party.card!, egg, line) : aim} cardOf={(egg) => live.get(egg.job.id) ?? egg.job} onBegin={() => marks.mark([])} onDone={again} onClose={() => setParty(null)}
        shelves={party.card ? shelvesAt(party.card, party.eggs, list, depots, aimOn) : party.store ? [shelfOf(party.store)] : [...new Set([...targetsFor(party.eggs).map(({ id }) => id), ...registered.map(({ id }) => id)])].filter((id) => !refusesAll(party.eggs, id, true)).map(shelfOf)} />}
    </section></Together></Takes></Busy>
  );
}
