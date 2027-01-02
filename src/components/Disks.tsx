import { ordinary } from "@/lib/kept-log";
import { OURS } from "@/lib/virtual-id";
import { type DisksPage, type SpotSum, type Use } from "@/lib/disk-pages";
import { ALONE } from "@/lib/mark-words";
import DiskFiles from "./DiskFiles";
import { type Pages, readFiles, readSpots, readUses, type Row, rowKey } from "./disk-read";
import { stateOf } from "./Lying";
import { FIXED } from "@/lib/fixed";
import { whyKept } from "@/lib/mark-words";
import { fullIn, TREND } from "@/lib/full-in";
import { flushSync } from "react-dom";
import { everyPage } from "./paged";
import { pollAfter } from "./poll";
import Tip from "./Tip";
import { deleteWait, useTransfers } from "./transfers";
import { block } from "./explain";
import { language, tr } from "@/i18n";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeptView } from "@/lib/disks";
import type { JobView, PcView } from "@/lib/types";
import styles from "./Disks.module.css";
import Arrow from "./Arrow";
import PageNumbers from "./PageNumbers";
import DrivePath, { DriveName } from "./DrivePath";
import { placeAccount } from "./accounts";
import { placesOf } from "@/lib/places";
import { bytes } from "./format";
import Fold from "./Fold";
import { hold } from "./still";
import { useFold, type useFolds } from "./folds";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Mark from "./Mark";
import { Near } from "./near";
import State from "./Online";
import Tidy, { type Disk, type Gathered, ManageDisk } from "./Tidy";

const PER_PAGE = 10, CLOUD = 690; // px: about as high as one with ten cards
const AGAIN = 30_000, SOON = 3000; // ms until it is asked again: usually, and while something is still being measured
const NONE = "\u00a0";
const n = (many: number) => many.toLocaleString(language);
type View = Pick<DisksPage, "all" | "soon"> & { spots: SpotSum[]; turn: number }; // turn: another number for each look at the disks
type Known = { view?: View; problem?: string };
const LOW = ["", "용량 얼마 안 남음", "용량 부족"];

let last: Record<string, Known> = {}; // what was said before, to begin with when somebody comes back to this tab
let turns = 0;

async function readView(pc: string): Promise<View> {
  const turn = ++turns, read = (after?: string) => readSpots(pc, turn, after);
  const first = await read(), spots = first.next ? [...first.items, ...await everyPage((after) => read(after ?? first.next), ({ id }) => id)] : first.items;
  return { all: first.all, soon: first.soon, spots, turn };
}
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
// done: another number when something came of the virtual cards. news: the newest of what was done with a backup file anywhere.
function useDisks(list: PcView[], jobs: JobView[], done?: number, news?: string): [Record<string, Known>, () => void, number] {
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
    for (const pc of list) if (pc.online) byPc.set(pc.id, pc.id.startsWith(OURS) ? [pc.count, done] : [news]);
    for (const job of jobs) {
      const rooms = Object.values(job.rooms ?? {}).map((r) => [r.free, r.short, r.more]);
      byPc.get(job.pc ?? "")?.push([stateOf(job), job.keep, rooms]);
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
  }, [list, jobs, turn, done, news]);
  return [known, useCallback(() => setTurn((n) => n + 1), []), turn];
}

// Not among the signs that all share.
const DiskSign = () => <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5.5 5h13l2.500 9v4a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18v-4z" /><path d="M3 14h18M16.500 17h1" /></svg>;
// One disk or account: how full it is and with what, and below it every backup that is there.
type Opened = [string[], (keys: string[]) => void]; // the backups of which every file is shown
// Where the files of a card lie. A folder in Google Drive is written as on the card itself, when the card is known here.
function At({ job, place: { id, at: where, store }, plain }: { job?: JobView; place: Use["place"]; plain?: boolean }) {
  const drive = job && !store ? placesOf(job).find((p) => p.id === id)?.drive : undefined;
  if (!job || !drive || drive.s3 || drive.folder !== where) return plain ? store ? `${store} (${where})` : where : <small title={where}>{store ? `${store} (${where})` : where}</small>;
  if (plain) return <DriveName job={job} drive={drive} />;
  return <small className={styles.way}><DrivePath job={job} drive={drive} className={styles.path} of={placeAccount(job.id, id)} shown={{ place: id }} /></small>;
}
// The button that deletes old files of one disk, or of one card at one place there, and its speech bubble. no: why nothing can go.
function Clean({ name, no, ...its }: { name: string; no?: string } & Omit<React.ComponentProps<typeof ManageDisk>, "frame" | "onClose">) {
  const frame = useRef<HTMLSpanElement>(null), [open, setOpen] = useState(false);
  return <span ref={frame} className={styles.clean}>
    <button type="button" aria-label={`${name} ${tr("파일 정리")}`} aria-haspopup="dialog" aria-expanded={open} {...block(no)} onClick={() => setOpen(!open)}><Sign of="disk" /><span>파일 정리</span></button>
    {open && <ManageDisk {...its} frame={frame} onClose={() => setOpen(false)} />}
  </span>;
}
const Spot = memo(function Spot({ turn, spot, jobs, owner, opened: [open, setOpen], onDone }: { turn: number; spot: SpotSum; jobs: JobView[]; owner: PcView; opened: Opened; onDone: () => void }) {
  const on = owner.id;
  const transfers = useTransfers();
  const { total, free, ours, low, more, count, hidden } = spot;
  const rest = total !== null && free !== null && ours !== null ? Math.max(0, total - free - ours) : null;
  const part = (n: number | null) => ({ width: `${total && n ? Math.min(100, Math.max(0.6, (n / total) * 100)) : 0}%` });
  const summary = spot.uses > 0, hasList = summary || spot.others > 0, temp = spot.temp ?? spot.others;
  const [expanded, setExpanded] = useFold(`disk cards ${on} ${spot.id}`, summary);
  const { all: rows, total: folders, more: next } = useList<Row>(hasList && expanded, turn, (after) => readUses(on, turn, spot.id, after), rowKey);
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
  // Every file that can be deleted there, of all cards: not only of those that were read so far. only: of this card at this place.
  const gather = async (only?: { card: string; place: string }): Promise<Gathered> => {
    const left = new Set<string>(), found = new Map<string, { job: string; place: string; files: KeptView[] }>();
    const newest = new Map<string, KeptView>(); // of those that are as the backup left them, also when it is locked
    let total = 0;
    if (!only) for (const row of await everyPage<Row>((after) => readUses(on, turn, spot.id, after), rowKey)) if (!("what" in row) && (row.trashed || row.sync || row.place.problem)) left.add(rowKey(row));
    for (const file of await everyPage<KeptView>((after) => readFiles(on, turn, { spot: spot.id, ...only }, false, after), (one) => JSON.stringify([one.job, one.place, one.name]))) {
      const key = `${file.job} ${file.place}`;
      if (left.has(key)) continue;
      total++;
      if (file.guest) continue; // these stay
      if (!file.no && !(Date.parse(newest.get(key)?.at ?? "") >= Date.parse(file.at ?? ""))) newest.set(key, file);
      if (whyKept(file)) continue;
      const its = found.get(key);
      if (its) its.files.push(file); else found.set(key, { job: file.job, place: file.place, files: [file] });
    }
    const all = [...found.values()];
    return { total, listed: all.map(({ files, ...its }) => ({ ...its, names: files.map((f) => f.name) })), files: all.map(({ files }) => files.map((f) => ({ at: f.at ?? "", bytes: f.bytes, newest: newest.get(`${f.job} ${f.place}`) === f })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) };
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
      {summary && <div className={styles.sum}>
        <span>백업 파일<b key={count}>{`${n(count)}개`}</b></span>
        {hidden && <Tip as="em" head={hidden || "목록 확인 불가"}>목록 확인 불가</Tip>}
        <Clean name={spot.name} title={spot.name} about={spot.about} sign={spot.cloud ? <Mark drive={spot.cloud as never} size={19} /> : <DiskSign />} binned={spot.cloud?.s3?.kind === "onedrive"} pc={owner} jobs={jobs} turn={turn} onDone={onDone}
          disk={{ spot: spot.id, cards: rows.flatMap((row) => ("what" in row ? [] : [row.id])) }} gather={() => gather()} />
        <Arrow open={expanded} name="백업 파일" onTurn={() => setExpanded(!expanded)} />
      </div>}
      {!summary && hasList && <div className={styles.sum} style={{ justifyContent: "space-between" }}>
        <span>중간 저장 폴더<b key={temp}>{`${temp}개`}</b></span>
        <Arrow open={expanded} name="중간 저장 폴더" onTurn={() => setExpanded(!expanded)} />
      </div>}
      {hasList && (
        <Fold open={expanded} lazy><ul className={styles.cards}>
          {rows.slice((current - 1) * PER_PAGE, current * PER_PAGE).map((row) => {
            if ("what" in row) return (
              <li key={rowKey(row)} data-other className={styles.row}>
                <span className={styles.icon}><Sign of="folder" /></span>
                <span className={styles.name}><b>{row.what === "temp" ? "중간 저장 폴더" : "복원 테스트 폴더"}</b><small title={row.at}>{row.at}</small></span>
                <span className={styles.count} title={nameAt(row.job, row.name)}>{nameAt(row.job, row.name)}</span>
                <span className={styles.size}>{row.bytes === null ? NONE : bytes(row.bytes)}</span>
                <span className={styles.clean} />
              </li>
            );
            const card = row, { place } = row;
            const key = `${on} ${card.id} ${place.id}`, shown = open.includes(key);
            const title = `${nameAt(card.id, nameOf(card))}${card.from ? ` (${card.from})` : ""}`, { guests } = place;
            const job = jobs.find((j) => j.id === card.id && (j.pc ?? "") === on), disk: Disk = { spot: spot.id, id: `${spot.id} ${card.id} ${place.id}`, cards: [card.id] };
            const waiting = deleteWait(jobs.find(j => j.id === card.id && (j.pc ?? "") === on), transfers);
            return (
              <li key={key} data-kind={card.type} className={styles.both}><div className={styles.row}>
                <span className={styles.icon}><Icon type={card.type} /></span>
                <span className={styles.name}><b>{card.from ? title : nameOf(card)}</b>{place.problem ? <small className={styles.problem} title={`${place.problem} (${place.at})`}>{place.problem}</small> : guests && spot.cloud ? <small data-keep>{place.store}</small> : <At job={job} place={place} />}</span>
                <span key={place.count} className={styles.count}>{place.store || (place.problem && place.count) ? (place.store ? `${n(place.count)}개` : `${n(ordinary(place))} / ${n(card.keep)}개`) : card.trashed ? "휴지통" : card.sync ? "동기화" : place.problem && !place.count ? NONE : `${n(ordinary(place))} / ${n(card.keep)}개`}</span>
                <span key={`size ${place.bytes}`} className={styles.size}>{place.problem ? <em>확인 불가</em> : place.bytes === null ? <small>용량 재는 중</small> : bytes(place.bytes)}</span>
                <Clean name={nameOf(card)} title={nameOf(card)} about={<At job={job} place={place} plain />} sign={<Icon type={card.type} />} binned={spot.cloud?.s3?.kind === "onedrive"} pc={owner} jobs={jobs} turn={turn} onDone={onDone} disk={disk} gather={() => gather({ card: card.id, place: place.id })}
                  no={guests ? card.from ? ALONE : "영구 저장소에 복사한 파일은 체크해서 삭제 가능" : card.trashed ? "휴지통에 있는 백업 카드의 파일은 삭제 불가" : card.sync ? "동기화 백업은 삭제 불가" : place.problem || (!card.files ? "백업 파일 없음" : undefined)} />
                {card.files > 0 && <Arrow open={shown} name={nameOf(card)} onTurn={() => setOpen(shown ? open.filter((k) => k !== key) : [...open, key])} />}
              </div><DiskFiles open={shown && card.files > 0} turn={turn} pc={on} pcName={owner.name} spot={spot} row={card} job={job} title={title} waiting={waiting} onDone={onDone} /></li>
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
export default function Disks({ news, folds, done, management, list, jobs, pcOf, label }: { news?: string; folds: DiskFolds; done?: number; management: boolean; list: PcView[]; jobs: JobView[]; pcOf?: (job: JobView) => string; label: string }) {
  const [open, setOpen] = useState<string[]>([]);
  const opened = useMemo<Opened>(() => [open, setOpen], [open]);
  const [page, setPage] = useState(1);
  const visible = useMemo(() => list.slice((page - 1) * PER_PAGE, page * PER_PAGE), [list, page]);
  const [known, again, turn] = useDisks(visible, jobs, done, news);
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
