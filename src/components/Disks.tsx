import { OURS } from "@/lib/virtual-id";
import { type DisksPage, disksPage, FILES_PER_PAGE, type FilesPage, filesPage, type Folder, type SpotSum, type Use, usesPage } from "@/lib/disk-pages";
import { FIXED } from "@/lib/fixed";
import { fullIn, TREND } from "@/lib/full-in";
import { flushSync } from "react-dom";
import type { Page } from "@/lib/pages";
import type { Listed } from "@/lib/retention";
import { everyPage, paged, query } from "./paged";
import { pollAfter } from "./poll";
import Tip from "./Tip";
import { deleteWait, useTransfers } from "./transfers";
import { block } from "./explain";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DisksView, KeptView } from "@/lib/disks";
import type { JobView, PcView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Disks.module.css";
import Arrow from "./Arrow";
import PageNumbers from "./PageNumbers";
import DisksDrop from "./DisksDrop";
import { bytes, time } from "./format";
import Fold from "./Fold";
import { hold } from "./still";
import { useFold, type useFolds } from "./folds";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Mark from "./Mark";
import { Near } from "./near";
import { at, may } from "./me";
import State from "./Online";
import Tidy, { ManageDisk } from "./Tidy";

const PER_PAGE = 10, CLOUD = 690; // px: about as high as one with ten cards
const AGAIN = 30_000, SOON = 3000; // ms until it is asked again: usually, and while something is still being measured
const NONE = "\u00a0";
type View = Pick<DisksPage, "all" | "soon"> & { spots: SpotSum[]; turn: number }; // turn: another number for each look at the disks
type Known = { view?: View; problem?: string };
const LOW = ["", "용량 얼마 안 남음", "용량 부족"];

let last: Record<string, Known> = {}; // what was said before, to begin with when somebody comes back to this tab
let turns = 0;

// A PC with an older version says everything at once: the pages are made of that here.
const wholes = new Map<string, { turn: number; value: Promise<DisksView> }>();
function wholeOf(pc: string, turn: number, open = false) {
  const key = `${pc} ${open}`;
  let known = wholes.get(key);
  if (known?.turn !== turn) wholes.set(key, known = { turn, value: ask<DisksView>(at(pc, `/api/disks${open ? "?open=yes" : ""}`)) });
  return known.value;
}
async function readView(pc: string): Promise<View> {
  const turn = ++turns, read = (after?: string) => paged<DisksPage>(pc, `/api/disks/page${query({ after })}`, async () => disksPage(await wholeOf(pc, turn), after));
  const first = await read(), spots = first.next ? [...first.items, ...await everyPage((after) => read(after ?? first.next), ({ id }) => id)] : first.items;
  return { all: first.all, soon: first.soon, spots, turn };
}
type Row = Use | Folder;
type Pages<T> = Page<T> & { soon?: true };
const rowKey = (row: Row) => ("what" in row ? `${row.what} ${row.job}` : `${row.id} ${row.place.id}`);
const readUses = (pc: string, turn: number, spot: string, after?: string) => paged<Pages<Row>>(pc, `/api/disks/uses${query({ spot, after })}`, async () => usesPage(await wholeOf(pc, turn), spot, after));
const readFiles = (pc: string, turn: number, of: { spot: string; card?: string; place?: string; page?: string }, open: boolean, after?: string) => paged<FilesPage>(pc, `/api/disks/files${query({ ...of, open: open ? "yes" : "", after })}`, async () => filesPage(await wholeOf(pc, turn, open), of, after));

// A list of which the next ones are read when one gets near its end, and all that were read anew with each look at the disks.
function useList<T>(active: boolean, turn: number, read: (after?: string) => Promise<Pages<T>>, keyOf: (one: T) => string) {
  const [its, setIts] = useState<{ all: T[]; next?: string; total: number; soon?: true } | null>(null);
  const now = useRef({ read, keyOf, its }), busy = useRef(false);
  useEffect(() => { now.current = { read, keyOf, its }; });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!active) return;
    let left = false, timer: (() => void) | undefined;
    void (async () => {
      const { read, keyOf, its } = now.current;
      let page = await read();
      const all = new Map(page.items.map((one) => [keyOf(one), one]));
      while (page.next && all.size < (its?.all.length ?? 0) && !left) { page = await read(page.next); for (const one of page.items) all.set(keyOf(one), one); }
      if (left) return;
      setIts({ all: [...all.values()], next: page.next, total: page.total, soon: page.soon });
      if (page.soon) timer = pollAfter(() => setAgain((n) => n + 1), SOON);
    })().catch(() => { /* asked again with the next look at the disks */ });
    return () => { left = true; timer?.(); };
  }, [active, turn, again]);
  const more = async (until?: () => number) => {
    const { read, keyOf, its } = now.current;
    if (!its?.next || busy.current) return;
    busy.current = true;
    try {
      let page = await read(its.next);
      const all = new Map(its.all.map((one) => [keyOf(one), one]));
      for (;;) {
        if (now.current.its !== its) return;
        for (const one of page.items) if (!all.has(keyOf(one))) all.set(keyOf(one), one);
        if (!page.next || !until || all.size >= until()) break;
        page = await read(page.next);
      }
      const updated = { ...its, all: [...all.values()], next: page.next, total: page.total };
      const apply = () => setIts((was) => (was === its ? updated : was));
      if (until) flushSync(apply); else apply();
      return true;
    } catch { /* asked again when one gets there once more */ } finally { busy.current = false; }
  };
  return { all: its?.all ?? [], total: its?.total ?? 0, more: its?.next ? more : undefined };
}
// What each PC says of its disks. One that cannot be asked keeps what it said last.
// done: another number when something came of the virtual cards.
function useDisks(list: PcView[], jobs: JobView[], done?: number): [Record<string, Known>, () => void, number] {
  const [known, setKnown] = useState(last);
  const [turn, setTurn] = useState(0);
  const polls = useRef(new Map<string, { key: string; stop: () => void }>());
  useEffect(() => {
    const active = polls.current;
    return () => { for (const poll of active.values()) poll.stop(); active.clear(); };
  }, []);
  useEffect(() => {
    // A new reading from one worker only calls that PC, including when a second store changed.
    const byPc = new Map<string, unknown[]>();
    for (const pc of list) if (pc.online) byPc.set(pc.id, pc.id.startsWith(OURS) ? [pc.count, done] : []);
    for (const job of jobs) {
      const rooms = Object.values(job.rooms ?? {}).map((r) => [r.free, r.short, r.more]);
      byPc.get(job.pc ?? "")?.push([job.id, job.log[0]?.at, job.keep, job.count, job.counts, rooms]);
    }
    const active = polls.current;
    for (const [id, poll] of active) if (!byPc.has(id)) {
      poll.stop();
      active.delete(id);
    }
    for (const [id, cards] of byPc) {
      const key = JSON.stringify([turn, cards]);
      const previous = active.get(id);
      if (previous?.key === key) continue;
      previous?.stop();
      let left = false, timer: (() => void) | undefined;
      const look = async () => {
        const next: Known = await readView(id).then((view) => ({ view }), (e: Error) => ({ problem: e.message }));
        if (left) return;
        const soon = next.view?.soon;
        setKnown((all) => (last = { ...all, [id]: next.view ? next : { ...all[id], ...next } }));
        timer = pollAfter(look, soon ? SOON : AGAIN);
      };
      active.set(id, { key, stop: () => { left = true; timer?.(); } });
      if (document.hidden) timer = pollAfter(look, 0); else void look();
    }
  }, [list, jobs, turn, done]);
  return [known, useCallback(() => setTurn((n) => n + 1), []), turn];
}

// Not among the signs that all share.
const DiskSign = () => <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5.5 5h13l2.500 9v4a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18v-4z" /><path d="M3 14h18M16.500 17h1" /></svg>;
const STATE: Record<NonNullable<KeptView["state"]>, string> = { looks: "확인 중", ok: "정상", other: "백업할 때와 내용이 다름", unknown: "확인 불가" };
const DRILL: Record<NonNullable<KeptView["drill"]>, string> = { ok: "복원 테스트 성공", failed: "복원 테스트 실패", skipped: "복원 테스트 건너뜀" };

// One kept backup in the box of its disk.
function File({ file, ...props }: Omit<React.ComponentProps<typeof DisksDrop>, "frame" | "onClose" | "at">) {
  const frame = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <li ref={frame} className={styles.file}>
      <span className={styles.name}><b title={file.name}>{file.name}</b>
        <span className={styles.states}><time>{file.at ? time(file.at) : NONE}</time>{file.state && <em data-state={file.state}>{STATE[file.state]}</em>}{file.last && <em data-state="last">가장 최근</em>}{file.drill && <em data-state={file.drill === "ok" ? "drill" : file.drill === "failed" ? "other" : "unknown"}>{DRILL[file.drill]}</em>}</span>
      </span>
      <span className={styles.size}>{file.bytes === null ? NONE : bytes(file.bytes)}</span>
      {may("delete") && <button type="button" className={styles.drop} aria-label={`${file.name} 삭제`} {...block(file.no || props.waiting || (file.state === "looks" && "확인 중"), !file.no && (!!props.waiting || file.state === "looks"))} aria-expanded={open || undefined} onClick={() => setOpen(!open)}><Sign of="remove" />삭제</button>}
      {open && may("delete") && <DisksDrop {...props} file={file} frame={frame} onClose={() => setOpen(false)} />}
    </li>
  );
}

// One disk or account: how full it is and with what, and below it every backup that is there.
type Opened = [string[], (keys: string[]) => void]; // the backups of which every file is shown
// The files of one card at one place.
function Files({ open, turn, pc, spot, card, place, children }: { open: boolean; turn: number; pc: string; spot: string; card: string; place: string; children: (file: KeptView) => React.ReactNode }) {
  const page = useRef(1);
  const list = useRef<HTMLUListElement>(null);
  const [height, setHeight] = useState<number>();
  const [shown, setShown] = useState<FilesPage>();
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!open) return;
    let left = false, timer: (() => void) | undefined;
    const read = async () => {
      const requested = page.current;
      const of = { spot, card, place };
      let result = await readFiles(pc, turn, { ...of, page: String(requested) }, true);
      // Older PCs only support cursors. Stop at the batch containing the requested page.
      if (result.page === undefined) {
        const number = Math.max(1, Math.min(requested, Math.ceil(result.total / FILES_PER_PAGE)));
        let from = (number - 1) * FILES_PER_PAGE;
        while (!left && result.next && from >= result.items.length) {
          from -= result.items.length;
          result = await readFiles(pc, turn, of, true, result.next);
        }
        result = { ...result, items: result.items.slice(from, from + FILES_PER_PAGE), page: number };
      }
      if (left) return;
      page.current = result.page ?? 1;
      setShown(result);
      if (result.soon) timer = pollAfter(() => setAgain((n) => n + 1), SOON);
    };
    void read().catch(() => { /* retry with the next disk reading */ });
    return () => { left = true; timer?.(); };
  }, [open, turn, pc, spot, card, place, again]);
  const showPage = (next: number) => {
    if (next === page.current) return;
    if (list.current && height === undefined) setHeight(list.current.getBoundingClientRect().height);
    page.current = next;
    setAgain((n) => n + 1);
  };
  const pages = Math.ceil((shown?.total ?? 0) / FILES_PER_PAGE);
  return (
    <Fold open={open && !!shown?.items.length} lazy>
      <ul className={styles.inside} ref={list} style={{ height: pages > 1 ? height : undefined }}>{shown?.items.map(children)}</ul>
      {pages > 1 && <div className={styles.pages}><PageNumbers page={shown?.page ?? 1} pages={pages} onPage={showPage} /></div>}
    </Fold>
  );
}
const Spot = memo(function Spot({ turn, spot, jobs, owner, opened: [open, setOpen], onDone }: { turn: number; spot: SpotSum; jobs: JobView[]; owner: PcView; opened: Opened; onDone: () => void }) {
  const on = owner.id;
  const transfers = useTransfers();
  const [manage, setManage] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const { total, free, ours, low, more, count, hidden } = spot;
  const rest = total !== null && free !== null && ours !== null ? Math.max(0, total - free - ours) : null;
  const part = (n: number | null) => ({ width: `${total && n ? Math.min(100, Math.max(0.6, (n / total) * 100)) : 0}%` });
  const summary = spot.uses > 0, hasList = summary || spot.others > 0, temp = spot.temp ?? spot.others;
  const [expanded, setExpanded] = useFold(`disk cards ${on} ${spot.id}`, summary);
  const { all: rows, total: folders, more: next } = useList<Row>(hasList && (expanded || manage), turn, (after) => readUses(on, turn, spot.id, after), rowKey);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(folders / PER_PAGE));
  const current = Math.min(page, pages);
  const pager = useRef<HTMLDivElement>(null);
  const requested = useRef(0);
  async function showPage(number: number) {
    if (number * PER_PAGE > rows.length && next) {
      requested.current = number;
      if (!await next(() => requested.current * PER_PAGE) || !requested.current) return;
      number = requested.current;
      hold();
    }
    requested.current = 0;
    const row = pager.current;
    if (!row) return;
    keepPage(row.closest<HTMLElement>(`section.${styles.disks}`)!, () => row.getBoundingClientRect().bottom, () => setPage(number));
  }
  // Every file that can be deleted there, of all cards: not only of those that were read so far.
  const gather = async (): Promise<Listed[]> => {
    const left = new Set<string>(), found = new Map<string, Listed>();
    for (const row of await everyPage<Row>((after) => readUses(on, turn, spot.id, after), rowKey)) if (!("what" in row) && (row.trashed || row.sync || row.place.problem)) left.add(rowKey(row));
    for (const file of await everyPage<KeptView>((after) => readFiles(on, turn, { spot: spot.id }, false, after), (one) => JSON.stringify([one.job, one.place, one.name]))) {
      const key = `${file.job} ${file.place}`;
      if (file.guest || file.no || left.has(key)) continue;
      const its = found.get(key);
      if (its) its.names.push(file.name); else found.set(key, { job: file.job, place: file.place, names: [file.name] });
    }
    return [...found.values()];
  };
  const facts: [string, string, number | null][] = [["ours", "백업", ours], ["rest", "백업이 아닌 것", rest], ["free", "남은 용량", free], ["", "전체", total]];
  const nameAt = (id: string, or?: string) => { const job = jobs.find((j) => j.id === id); return job ? nameOf(job) : or || NONE; };
  return (
    <article className={styles.spot} data-low={low || undefined}>
      {low > 0 && <p className={styles.low}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4 2.8 20h18.4zM12 10v4.500M12 17.300v.1" /></svg><b>{LOW[low]}</b>{more > 0 && <span key={bytes(more)}>{`약 ${bytes(more)} 더 필요`}</span>}</p>}
      <header data-cloud={spot.cloud ? "" : undefined}>
        {spot.cloud ? <Mark drive={spot.cloud as never} size={19} /> : <DiskSign />}
        <h3 title={spot.name}>{spot.name}{spot.about && <small dir="auto">{spot.about}</small>}</h3>
        <span className={styles.days}>{spot.days !== null ? spot.days <= FIXED.fullSoon ? <b>{fullIn(spot.days)}</b> : fullIn(spot.days) : spot.trend === "short" ? `예측 준비 중 ${spot.have ?? 0} / ${TREND.least}일` : spot.trend === "steady" ? "가득 찰 흐름 없음" : NONE}</span>
      </header>
      <div className={styles.bar} data-none={!total || undefined} aria-hidden="true"><i data-of="ours" style={part(ours)} /><i data-of="rest" style={part(rest)} /></div>
      <dl>{facts.map(([of, name, n]) => <div key={name} data-of={of}><dt>{of && <i aria-hidden="true" />}{name}</dt><dd key={n === null ? NONE : bytes(n)}>{n === null ? NONE : bytes(n)}</dd></div>)}</dl>
      {summary && <div className={styles.sum} ref={controls}>
        <span>백업 파일<b key={count}>{`${count}개`}</b></span>
        <button type="button" className={styles.manage} aria-haspopup="dialog" aria-expanded={manage} onClick={() => setManage(!manage)}>관리</button>
        {hidden && <Tip as="em" head={hidden || "목록 확인 불가"}>목록 확인 불가</Tip>}
        <Arrow open={expanded} name="백업 파일" onTurn={() => setExpanded(!expanded)} />
      </div>}
      {!summary && hasList && <div className={styles.sum} style={{ justifyContent: "space-between" }}>
        <span>중간 저장 폴더<b key={temp}>{`${temp}개`}</b></span>
        <Arrow open={expanded} name="중간 저장 폴더" onTurn={() => setExpanded(!expanded)} />
      </div>}
      {manage && summary && <ManageDisk frame={controls} pc={owner} jobs={jobs} title={spot.name} onDone={onDone} onClose={() => setManage(false)}
        disk={{ spot: spot.id, cards: rows.flatMap((row) => ("what" in row ? [] : [row.id])) }} gather={gather} />}
      {hasList && (
        <Fold open={expanded} lazy><ul className={styles.cards}>
          {rows.slice((current - 1) * PER_PAGE, current * PER_PAGE).map((row) => {
            if ("what" in row) return (
              <li key={rowKey(row)} data-other className={styles.row}>
                <span className={styles.icon}><Sign of="folder" /></span>
                <span className={styles.name}><b>{row.what === "temp" ? "중간 저장 폴더" : "복원 테스트 폴더"}</b><small title={row.at}>{row.at}</small></span>
                <span className={styles.count} title={nameAt(row.job, row.name)}>{nameAt(row.job, row.name)}</span>
                <span className={styles.size}>{row.bytes === null ? NONE : bytes(row.bytes)}</span>
              </li>
            );
            const card = row, { place } = row;
            const key = `${on} ${card.id} ${place.id}`, shown = open.includes(key);
            const title = nameAt(card.id, nameOf(card));
            const waiting = deleteWait(jobs.find(j => j.id === card.id && (j.pc ?? "") === on), transfers);
            return (
              <li key={key} data-kind={card.type} className={styles.both}><div className={styles.row}>
                <span className={styles.icon}><Icon type={card.type} /></span>
                <span className={styles.name}><b>{nameOf(card)}</b>{place.problem ? <small className={styles.problem} title={`${place.problem} (${place.at})`}>{place.problem}</small> : <small title={place.at}>{place.store ? `${place.store} (${place.at})` : place.at}</small>}</span>
                <span key={place.count} className={styles.count}>{place.store || (place.problem && place.count) ? (place.store ? `${place.count}개` : `${place.count} / ${card.keep}개`) : card.trashed ? "휴지통" : card.sync ? "동기화" : place.problem && !place.count ? NONE : `${place.count} / ${card.keep}개`}</span>
                <span key={`size ${place.bytes}`} className={styles.size}>{place.problem ? <em>확인 불가</em> : place.bytes === null ? <small>용량 재는 중</small> : bytes(place.bytes)}</span>
                {card.files > 0 && <Arrow open={shown} name={nameOf(card)} onTurn={() => setOpen(shown ? open.filter((k) => k !== key) : [...open, key])} />}
              </div><Files open={shown && card.files > 0} turn={turn} pc={on} spot={spot.id} card={card.id} place={place.id}>{(file) => <File key={file.name} waiting={waiting} file={file} spot={spot} type={card.type} card={title} on={on} onDone={onDone} />}</Files></li>
            );
          })}
        </ul>
        {pages > 1 && <div ref={pager} className={styles.pages}><PageNumbers page={current} pages={pages} onPage={showPage} /></div>}
        </Fold>
      )}
    </article>
  );
});

// A shorter page can end above the viewport. Keep its bottom in sight without scrolling the window.
function keepPage(box: HTMLElement, bottom: () => number, change: () => void) {
  const before = bottom();
  flushSync(change);
  box.style.paddingTop = "";
  const space = Math.min(-box.getBoundingClientRect().top, before - bottom());
  if (space > 0) box.style.paddingTop = space + "px";
}

type DiskFolds = Pick<ReturnType<typeof useFolds>, "isOpen" | "setOne">;
function PcBox({ pc, folds, several, all, problem, paged, children }: { folds: DiskFolds; pc: PcView; several: boolean; all?: View["all"]; problem?: string; paged: boolean; children: React.ReactNode }) {
  const id = `disks pc ${pc.id}`, open = folds.isOpen(id);
  return (
    <section className={styles.group} style={paged ? { contentVisibility: "visible" } : undefined} data-away={!pc.online || undefined} data-pc>
      <h2 className={styles.heading}>
        <button type="button" aria-expanded={open} onClick={() => folds.setOne(id, !open)}>
          <Sign of="pc" /><span title={pc.name}>{pc.name}</span>{several && <State online={pc.online} />}
          <em>백업 전체<b key={all?.bytes}>{typeof all?.bytes === "number" ? (all.more ? `${bytes(all.bytes)} 이상` : bytes(all.bytes)) : NONE}</b></em>
          <Arrow open={open} />
        </button>
      </h2>
      <Fold open={open}>
        {problem && <p className={styles.problem} role="alert">{problem}</p>}
        {children}
      </Fold>
    </section>
  );
}

// How much room the backups take, on every PC and in every cloud. Only files that this program made are ever listed or deleted here.
export default function Disks({ folds, done, management, list, jobs, pcOf, label }: { folds: DiskFolds; done?: number; management: boolean; list: PcView[]; jobs: JobView[]; pcOf?: (job: JobView) => string; label: string }) {
  const [open, setOpen] = useState<string[]>([]);
  const opened = useMemo<Opened>(() => [open, setOpen], [open]);
  const [page, setPage] = useState(1);
  const visible = useMemo(() => list.slice((page - 1) * PER_PAGE, page * PER_PAGE), [list, page]);
  const [known, again, turn] = useDisks(visible, jobs, done);
  const [byPc, setByPc] = useState<Record<string, number>>({});
  const panel = useRef<HTMLElement>(null);
  function changePage(next: number, id: string) {
    const box = panel.current!;
    const bottom = () => Array.from(box.querySelectorAll("[data-pc]")).at(-1)!.getBoundingClientRect().bottom;
    keepPage(box, bottom, () => setByPc((all) => ({ ...all, [id]: next })));
  }
  useEffect(() => {
    const release = () => {
      const box = panel.current;
      if (!box?.style.paddingTop) return;
      const room = -box.getBoundingClientRect().top;
      if (room < parseFloat(box.style.paddingTop)) box.style.paddingTop = room > 0 ? room + "px" : "";
    };
    window.addEventListener("scroll", release);
    return () => window.removeEventListener("scroll", release);
  }, []);
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  if (page > pages) setPage(pages);
  const several = !!pcOf;
  return (
    <>
    <Fold open={management} lazy><Tidy done={done} list={list} jobs={jobs} again={again} turn={turn} /></Fold>
    <section ref={panel} className={styles.disks} aria-label={label}>
      <PageNumbers boxed page={page} pages={pages} onPage={setPage} />
      {visible.map((pc) => {
        const { view, problem } = known[pc.id] ?? {};
        const disks = view?.spots.filter((s) => !s.cloud).sort((a, b) => Number(b.uses > 0) - Number(a.uses > 0)) ?? [];
        const total = Math.max(1, Math.ceil(disks.length / PER_PAGE));
        const current = Math.min(byPc[pc.id] ?? 1, total);
        return (
          <PcBox key={pc.id} folds={folds} pc={pc} several={several} all={view?.all} problem={problem} paged={pages > 1 || total > 1}>
            <div className={styles.spots}>
              {disks.slice((current - 1) * PER_PAGE, current * PER_PAGE).map((spot) => <Spot key={spot.id} turn={view!.turn} spot={spot} jobs={jobs} owner={pc} opened={opened} onDone={again} />)}
              <PageNumbers page={current} pages={total} onPage={(next) => changePage(next, pc.id)} />
              {view?.spots.filter((spot) => spot.cloud).map((spot) => {
                const its = <Spot key={spot.id} turn={view.turn} spot={spot} jobs={jobs} owner={pc} opened={opened} onDone={again} />;
                return pc.id.startsWith(OURS) ? <Near key={spot.id} like={`cloud ${Math.min(PER_PAGE, spot.uses + spot.others)}`} first={CLOUD}>{its}</Near> : its;
              })}
            </div>
          </PcBox>
        );
      })}
    </section>
    </>
  );
}
