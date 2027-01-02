import { type FilesPage, type FileView, FILES_PER_PAGE, type MonthSum, type SpotSum, type Use } from "@/lib/disk-pages";
import type { KeptView } from "@/lib/disks";
import { shelfOf, separate, stranger } from "@/lib/file-eggs";
import { ALONE, whyKept } from "@/lib/mark-words";
import { isPre, PRE_NAME } from "@/lib/pre";
import type { JobView } from "@/lib/types";
import { language, tr } from "@/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import Arrow from "./Arrow";
import base from "./Backups.module.css";
import Bubble from "./Bubble";
import Carry, { type Way } from "./Carry";
import { startCleanup, useCleanup } from "./cleanups";
import styles from "./DiskFiles.module.css";
import { readPage } from "./disk-read";
import DisksDrop from "./DisksDrop";
import EggBubble, { type MenuAt } from "./EggMenu";
import shell from "./Eggs.module.css";
import { block, explain } from "./explain";
import { OneEgg, TimelineDetails } from "./Files";
import type { Egg } from "./files-of";
import Fold from "./Fold";
import { bytes, time } from "./format";
import { Sign } from "./Icon";
import { useChanged } from "./Lying";
import { may } from "./me";
import PageNumbers from "./PageNumbers";
import { pollAfter } from "./poll";
import tidy from "./Tidy.module.css";

// The files of one card at one place, in the box of its disk: month by month, each file with its egg. Several can be chosen and deleted at once.
const SOON = 3000; // ms until it is asked again while something is still being looked at
const MONTHS = 12; // on a page
const NONE = "\u00a0";
const n = (many: number) => many.toLocaleString(language);
const MARKS: Record<string, string> = { other: "백업할 때와 내용이 다름", unknown: "확인 불가" };
const DRILLS: Record<NonNullable<KeptView["drill"]>, string> = { ok: "복원 테스트 성공", failed: "복원 테스트 실패", skipped: "" };
const keyOf = (file: KeptView) => `${file.place}\n${file.name}`;

type Of = { pc: string; pcName: string; spot: SpotSum; row: Use; job?: JobView; title: string; turn: number; waiting?: string; onDone: () => void };
type Shown = { its?: FilesPage; show: (page: number) => void };
// One page of them, asked for again with each look at the disks.
function useFilesPage({ pc, spot, row, turn }: Of, on: boolean, again: number, month?: string): Shown {
  const [page, setPage] = useState(1), [soon, setSoon] = useState(0);
  const [its, setIts] = useState<FilesPage>();
  const card = row.id, place = row.place.id;
  useEffect(() => {
    if (!on) return;
    let left = false, timer: (() => void) | undefined;
    readPage(pc, turn, { spot: spot.id, card, place, month }, page, () => left).then((now) => {
      if (left) return;
      setIts(now);
      if (now.soon) timer = pollAfter(() => setSoon((n) => n + 1), SOON);
    }, () => { /* asked again with the next look at the disks */ });
    return () => { left = true; timer?.(); };
  }, [on, pc, turn, spot.id, card, place, month, page, again, soon]);
  return { its, show: setPage };
}

// The same egg as everywhere else, of this one file.
function eggOf(file: FileView, { pc, spot, row, job }: Of): Egg {
  const owner = job ?? stranger(file.job, { name: row.name, type: row.type, pc: row.from ?? "" }, pc), disks = new Map([[spot.id, spot]]);
  const made = { key: file.key ?? keyOf(file), entry: file.entry };
  const { eggs: [whole] } = file.guest ? shelfOf(owner, disks, [], [{ file, pc, spot, ...made }]) : shelfOf(owner, disks, [{ ...file, ...made, dir: file.dir ?? row.place.at, ...(row.place.store && { store: row.place.store }) }], []);
  const [egg] = separate(whole);
  return { ...egg, nth: file.nth ?? 1, fresh: egg.fresh && file.nth === 1, also: [], spots: egg.spots.map((s) => ({ ...s, pc: s.pc || pc })) };
}

type Picks = { has: (file: FileView) => boolean; turn: (file: FileView, on: boolean) => void };
function File({ file, of, picks, again }: { file: FileView; of: Of; picks?: Picks; again: () => void }) {
  const { job, row, spot, waiting, title, pc } = of;
  const frame = useRef<HTMLLIElement>(null), nest = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [told, tell] = useState(false), [menu, setMenu] = useState<MenuAt>(), [carried, carry] = useState<{ egg: Egg; way: Way } | null>(null);
  const egg = useMemo(() => eggOf(file, of), [file, of]);
  const looks = file.state === "looks", kept = whyKept(file), problem = file.state && MARKS[file.state], drill = file.drill && DRILLS[file.drill];
  const noPick = row.from ? ALONE : file.no; // a locked one can be chosen and stays
  const done = () => { tell(false); picks?.turn(file, false); again(); of.onDone(); };
  return (
    <li ref={frame} className={styles.file} data-picked={picks?.has(file) || undefined}>
      {picks && <label className={styles.tick} data-off={noPick ? true : undefined}><input type="checkbox" aria-label={file.name} checked={picks.has(file)} onChange={(e) => (noPick ? explain(e.currentTarget, noPick) : picks.turn(file, e.currentTarget.checked))} /></label>}
      <span ref={nest} className={styles.egg}><OneEgg egg={egg} wide={30} picked={told} onPick={(menu) => { setMenu(menu); tell(true); }} />
        {told && <div className={shell.eggs} style={{ display: "contents" }}><EggBubble key={menu ? "menu" : "bubble"} frame={nest} menu={menu} onClose={() => tell(false)}>
          <TimelineDetails singlePlace stored egg={egg} onCarry={(egg, way) => carry({ egg, way })} onDeleted={done} />
        </EggBubble></div>}
      </span>
      <time>{file.at ? time(file.at) : "날짜 모름"}</time>
      <span className={styles.called}><small title={file.name} data-keep>{file.name}</small>
        {problem && <em data-state={file.state}>{problem}</em>}{isPre(file.name) && <em data-state="other">{PRE_NAME}</em>}{file.newest && <em data-state="last">가장 최근</em>}{drill && <em data-state={file.drill === "ok" ? "drill" : "other"}>{drill}</em>}
      </span>
      <span className={styles.size}>{file.bytes === null ? NONE : bytes(file.bytes)}</span>
      {may("delete") && <button type="button" className={styles.drop} aria-label={`${file.name} 삭제`} {...block(kept || waiting || (looks && "확인 중"), !kept && (!!waiting || looks))} aria-expanded={open || undefined} onClick={() => setOpen(!open)}><Sign of="remove" /><span>삭제</span></button>}
      {open && may("delete") && <DisksDrop single={!!file.guest || undefined} self={false} file={file} spot={spot} type={row.type} card={title} on={pc} waiting={waiting} frame={frame} onDone={done} onClose={() => setOpen(false)} />}
      {carried && <Carry {...carried} live={job} onDone={done} onClose={() => carry(null)} />}
    </li>
  );
}

function List({ shown: { its, show }, of, picks, again }: { shown: Shown; of: Of; picks?: Picks; again: () => void }) {
  const list = useRef<HTMLUListElement>(null), [height, setHeight] = useState<number>();
  const pages = Math.ceil((its?.total ?? 0) / FILES_PER_PAGE);
  return <>
    <ul ref={list} className={styles.list} style={{ minHeight: pages > 1 ? height : undefined }}>{its?.items.map((file) => <File key={keyOf(file)} file={file} of={of} picks={picks} again={again} />)}</ul>
    {pages > 1 && <div className={styles.pages}><PageNumbers page={its?.page ?? 1} pages={pages} onPage={(next) => {
      if (height === undefined && list.current) setHeight(list.current.getBoundingClientRect().height); // a last page with fewer files moves nothing
      show(next);
    }} /></div>}
  </>;
}

const nameOfMonth = (id: string) => { const [year, month] = id.split("-").map(Number); return id ? new Date(year, month - 1, 1).toLocaleDateString(language, { year: "numeric", month: "long" }) : "날짜 모름"; };
// shown: the files of the newest one are there already.
function Month({ sum: { id, count, bytes: size }, open, onTurn, shown, of, picks, again, turned }: { sum: MonthSum; open: boolean; onTurn: () => void; shown?: Shown; of: Of; picks: Picks; again: () => void; turned: number }) {
  const own = useFilesPage(of, open && !shown, turned, id), its = shown ?? own, name = nameOfMonth(id);
  return (
    <section className={styles.month}>
      <button type="button" aria-expanded={open} onClick={onTurn}><Arrow open={open} /><b>{name}</b><span>{`${n(count)}개`}</span><span className={styles.size}>{size === null ? NONE : bytes(size)}</span></button>
      <Fold open={open && !!its.its?.items.length} lazy><List shown={its} of={of} picks={picks} again={again} /></Fold>
    </section>
  );
}

// What was chosen, and the one question before it is deleted. It is always there, so that nothing moves with the first one.
function Chosen({ of, chosen, clear }: { of: Of; chosen: Map<string, FileView>; clear: () => void }) {
  const { pc, pcName, spot, row, title, waiting, onDone } = of;
  const frame = useRef<HTMLDivElement>(null), [asks, ask] = useState(false);
  const place = `${spot.id} ${row.id} ${row.place.id}`, going = useCleanup(pc, place), runs = !!going && !going.over;
  const all = [...chosen.values()], goes = all.filter((f) => !f.lock), locked = all.length - goes.length;
  const sizeOf = (files: FileView[]) => (files.some((f) => f.bytes === null) ? null : files.reduce((sum, f) => sum + f.bytes!, 0)), size = sizeOf(all), free = sizeOf(goes);
  const no = runs ? "삭제 중" : !all.length ? "선택한 것 없음" : !goes.length ? "잠긴 백업 파일은 삭제 불가. 잠금을 풀면 가능" : waiting;
  const go = () => {
    startCleanup({ pc, pcName, spot: place, title, by: "picked", value: "", files: goes.length, size: free, note: [], body: { files: goes.map(({ job, place, name }) => ({ id: job, place, name })) }, onDone });
    ask(false);
    clear();
  };
  if (asks && !goes.length) ask(false);
  return (
    <div ref={frame} className={styles.chosen} data-some={all.length > 0 || undefined}>
      <span role="status"><b>{tr("{0}개 선택").replace("{0}", n(all.length))}</b><span>{size === null ? NONE : bytes(size)}</span></span>
      <button type="button" className={styles.clear} disabled={!all.length} onClick={clear}>선택 해제</button>
      <button type="button" className={styles.drop} aria-haspopup="dialog" aria-expanded={asks} {...block(no, runs || (!!all.length && !!waiting))} onClick={() => ask(!asks)}><Sign of="remove" />선택 삭제</button>
      {asks && <Bubble frame={frame} confirm="선택한 백업 파일 삭제?" onClose={() => ask(false)}>
        <div className={`${tidy.confirm} ${styles.sure}`}>
          <strong>선택한 백업 파일 삭제?</strong>
          <p><b>{tr("삭제 {0}개").replace("{0}", n(goes.length))}</b>{free !== null && <span>{tr("확보 {0}").replace("{0}", bytes(free))}</span>}</p>
          {locked > 0 && <p className={tidy.notes}>{tr("잠긴 파일 {0}개는 남김").replace("{0}", n(locked))}</p>}
          {goes.some((f) => f.newest) && <p className={tidy.warns}>가장 최근 백업도 삭제됨</p>}
          <div className={tidy.acts}><button type="button" onClick={() => ask(false)}>취소</button><button type="button" className={base.primary} onClick={go}>삭제</button></div>
        </div>
      </Bubble>}
    </div>
  );
}

export default function DiskFiles({ open, ...its }: Of & { open: boolean }) {
  const { pc, pcName, spot, row, job, title, turn, waiting, onDone } = its;
  const of = useMemo<Of>(() => ({ pc, pcName, spot, row, job, title, turn, waiting, onDone }), [pc, pcName, spot, row, job, title, turn, waiting, onDone]);
  const [turned, setTurned] = useState(0), again = () => setTurned((n) => n + 1);
  useChanged(row.id, again);
  useEffect(() => { const again = () => setTurned((n) => n + 1); window.addEventListener("files-marked", again); return () => window.removeEventListener("files-marked", again); }, []);
  const top = useFilesPage(of, open, turned), { months, month } = top.its ?? {};
  const [folds, setFolds] = useState<Record<string, boolean>>({}), [chosen, setChosen] = useState<Map<string, FileView>>(() => new Map());
  const [page, setPage] = useState(1), pages = Math.ceil((months?.length ?? 0) / MONTHS), current = Math.min(page, Math.max(1, pages));
  const picks: Picks = {
    has: (file) => chosen.has(keyOf(file)),
    turn: (file, on) => setChosen((was) => { if (!on && !was.has(keyOf(file))) return was; const now = new Map(was); if (on) now.set(keyOf(file), file); else now.delete(keyOf(file)); return now; }),
  };
  return (
    <Fold open={open && !!(months?.length || top.its?.items.length)} lazy>
      <div className={styles.files}>
        {!months ? <List shown={top} of={of} again={again} /> : <>
          {may("delete") && <Chosen of={of} chosen={chosen} clear={() => setChosen(new Map())} />}
          {months.slice((current - 1) * MONTHS, current * MONTHS).map((sum) => { const on = folds[sum.id] ?? sum.id === month; return <Month key={sum.id} sum={sum} open={on} onTurn={() => setFolds({ ...folds, [sum.id]: !on })} shown={sum.id === month ? top : undefined} of={of} picks={picks} again={again} turned={turned} />; })}
          {pages > 1 && <div className={styles.pages}><PageNumbers page={current} pages={pages} onPage={setPage} /></div>}
        </>}
      </div>
    </Fold>
  );
}
