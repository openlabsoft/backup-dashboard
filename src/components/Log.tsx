import { useCalendar } from "./calendar-clock";
import Tip from "./Tip";
import { language } from "@/i18n";
import { useEffect, useRef, useState } from "react";
import { FIXED } from "@/lib/fixed";
import { placesOf, titleOf } from "@/lib/places";
import { cloudName, fileOf, stepText } from "@/lib/steps";
import { inTime, type Page, when } from "@/lib/pages";
import { type Past, PAST_ROWS, type PastDay, pastDaysOf, pastOf } from "@/lib/plan-sums";
import type { JobView, LogEntry } from "@/lib/types";
import CardPicker from "./CardPicker";
import { bytes, dayKey, time, took } from "./format";
import { useDayPage } from "./day-pages";
import { RecentEggs } from "./Files";
import PageNumbers from "./PageNumbers";
import { query } from "./paged";
import { useUnseen } from "./recent-seen";
import { fromAll } from "./plan-pages";
import { askAll, type Crowd, heldCard, useHold, useVirtual } from "./virtual-line";
import Arrow from "./Arrow";
import Bubble from "./Bubble";
import Fold from "./Fold";
import Icon, { Sign } from "./Icon";
import Popup from "./Popup";
import styles from "./Backups.module.css";
import look from "./Log.module.css";
import { nameOf } from "./kinds";

const ROWS = 3; // on a card, always: the lines without a backup stay empty

// What is told of one line when it is pressed.
export function Line({ job, entry: e }: { job: JobView; entry: LogEntry }) {
  const places = placesOf(job);
  const at = places.map((p) => ({ word: places.length > 1 || job.called?.[p.id] ? titleOf(job, p.id) : "저장 위치", where: p.drive ? [cloudName(p.drive), p.drive.folder].filter(Boolean).join(" ") : p.dest, file: e.names ? e.names[p.id] : job.placeId ? undefined : fileOf(e.message) }));
  const facts: [string, string | undefined][] = [
    ["결과", WORD[endOf(e)]],
    ["시작 시각", time(e.at)],
    ["끝난 시각", e.durationMs > 0 ? time(new Date(Date.parse(e.at) + e.durationMs).toISOString()) : undefined],
    ["걸린 시간", e.durationMs > 0 ? took(e.durationMs) : undefined],
    ["멈춘 단계", e.step ? `${stepText(e)}${e.stepOf ? ` (${e.stepOf}단계 중)` : ""}` : undefined],
    ["백업 파일", e.ok ? (e.gone ? "삭제됨" : at.find((p) => p.file)?.file ?? fileOf(e.message)) : undefined],
    ["백업 용량", e.size !== undefined ? bytes(e.size) : undefined],
    ...(e.ok && !e.gone ? at.filter((p) => p.file).map((p) => [p.word, p.where] as [string, string]) : []),
    [e.ok || e.cancelled ? "내용" : "이유", e.message],
  ];
  return <dl className={look.told}>{facts.map(([name, value]) => value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

function Rows({ job, when }: { job: JobView; when: (iso: string) => string }) {
  const { log } = job;
  const [picked, pick] = useState<string | null>(null);
  const frame = useRef<HTMLOListElement>(null);
  const told = log.slice(0, ROWS).find((e) => e.at === picked);
  return (
    <>
    <ol ref={frame}>
      {log.slice(0, ROWS).map((entry) => (
        <li key={entry.at} role="button" tabIndex={0} aria-expanded={picked === entry.at} onClick={() => pick(picked === entry.at ? null : entry.at)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(picked === entry.at ? null : entry.at); } }}>
          <span className={`${styles.dot} ${entry.ok ? styles.ok : entry.cancelled ? styles.off : styles.failed}`}>{entry.ok ? "성공" : entry.cancelled ? "취소됨" : "실패"}</span>
          <p title={entry.message}>{entry.step && <b className={styles.failed}>{stepText(entry)}에서 멈춤 </b>}{entry.message}</p>
          <span className={styles.soft}>{[entry.size !== undefined && bytes(entry.size), entry.durationMs > 0 && took(entry.durationMs)].filter(Boolean).join(", ")}</span>
          <time dateTime={entry.at}>{when(entry.at)}</time>
        </li>
      ))}
      {Array.from({ length: Math.max(0, ROWS - log.length) }, (_, i) => <li key={i} aria-hidden="true"><span>{"\u00a0"}</span></li>)}
    </ol>
    {told && <Bubble key={told.at} frame={frame} onClose={() => pick(null)}><Line job={job} entry={told} /></Bubble>}
    </>
  );
}

const clockOf = (iso: string) => new Date(iso).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayOf = (iso: string | number) => new Date(iso).toLocaleDateString(language, { year: "numeric", month: "long", day: "numeric", weekday: "short" });
// Today, yesterday, or the day of the week.
function called(iso: string) {
  const now = new Date(), back = [0, 1].find((n) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n).getTime()) === dayOf(iso));
  return back === undefined ? new Date(iso).toLocaleDateString(language, { weekday: "long" }) : new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-back, "day");
}
const dateOf = (iso: string) => new Date(iso).toLocaleDateString(language, { year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric", month: "long", day: "numeric" });
type End = "ok" | "failed" | "off";
const endOf = (e: LogEntry): End => (e.ok ? "ok" : e.cancelled ? "off" : "failed");
const WORD: Record<End, string> = { ok: "성공", failed: "실패", off: "취소됨" };

const FIRST = FIXED.lines; // lines, before more are asked for
type Listed = LogEntry & { job: JobView; eggs?: Past["eggs"] };
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

// One page of a list that every PC has a part of, the newest first. Of a PC with more the rest comes later: nothing after its last one is given before that.
type Dated = { id: string; at: string };
async function together<T extends Dated>(jobs: JobView[], url: string, make: () => { add: (job: JobView, log: LogEntry[]) => void; over: (next: { after?: string }) => Page<T> }, after?: string, wrong?: string[], crowd?: Crowd): Promise<Page<T>> {
  const pages = await fromAll<Page<T>>(jobs, url, make, { after }, [], wrong, crowd);
  const items = pages.flatMap((one) => one.items).sort(inTime), next = pages.flatMap((one) => (one.next ? one.items.slice(-1) : [])).sort(inTime)[0];
  return { items: next ? items.filter((one) => inTime(one, next) <= 0) : items, total: 0, ...(next && { next: `${when(next.at)} ${next.id}` }) };
}

const localDay = (at: number) => dayKey(new Date(at).toISOString());
type Days = { of: string; days: PastDay[]; next?: string };
// So many of the days, the newest first.
async function readDays(jobs: JobView[], of: string, least: number, wrong: string[], had?: Days, crowd?: Crowd): Promise<Days> {
  const its = of ? jobs.filter((job) => job.id === of) : jobs, one = its.length === 1 && !(crowd && !of) ? its[0].id : "", days = new Map(had?.days.map((day) => [day.id, day]));
  let next = had?.next;
  do {
    // Their times are those of the days here, the same on every PC.
    const after = next, page = await together(its, `/api/jobs/past${query({ zone, of: one, after })}`, () => pastDaysOf(localDay), after, after ? [] : wrong, of ? undefined : crowd);
    for (const { id, at, newest, ok, bad, off } of page.items) {
      const day = days.get(id);
      days.set(id, day ? { ...day, newest: Date.parse(newest) > Date.parse(day.newest) ? newest : day.newest, ok: day.ok + ok, bad: day.bad + bad, off: day.off + off } : { id, at, newest, ok, bad, off });
    }
    ({ next } = page);
  } while (next && days.size < least);
  return { of, days: [...days.values()], next };
}

// Some of the backups of one day, as many as are asked for.
function useDay(jobs: JobView[], of: string, day: string, off: boolean, most: number, newest: string, crowd?: Crowd) {
  const [known, setKnown] = useState<{ of: string; all: Past[]; next?: string } | null>(null);
  const now = useRef({ jobs, crowd }), had = useRef(known);
  useEffect(() => { now.current = { jobs, crowd }; had.current = known; });
  const key = [of, day, off].join(" ");
  const read = useRef("");
  useEffect(() => {
    if (!day || !most) return;
    let left = false;
    const from = new Date(`${day}T00:00`), to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1).getTime();
    const { jobs, crowd } = now.current, its = of ? jobs.filter((job) => job.id === of) : jobs, one = its.length === 1 && !(crowd && !of) ? its[0].id : "", same = read.current === `${key} ${newest}` && had.current?.of === key ? had.current : null;
    void (async () => {
      let all = same?.all ?? [], next = same?.next;
      while (all.length < most && (next || !all.length)) {
        const page: Page<Past> = await together(its, `/api/jobs/past/day${query({ from: from.getTime(), to, off: off ? "yes" : undefined, of: one, after: next })}`, () => pastOf(from.getTime(), to, off), next, undefined, of ? undefined : crowd);
        all = [...all, ...page.items];
        next = page.next;
        if (left) return;
        if (!next) break;
      }
      read.current = `${key} ${newest}`;
      setKnown({ of: key, all, next });
    })();
    return () => { left = true; };
  }, [key, of, day, off, most, newest]);
  return known?.of === key ? known.all : [];
}

// All of them, in a popup: of one backup card, or with a choice of them. paged: only the newest days, and those of the day in pages. The days are at the side, and only the one that is chosen is told. Read again when a backup ends while this is open.
function Told({ jobs: own, crowd, title, paged, pcOf, onClose }: { crowd?: Crowd; jobs: JobView[]; title: string; paged?: boolean; pcOf?: (job: JobView) => string; onClose: () => void }) {
  const [known, setKnown] = useState<Days | null>(null);
  const [error, setError] = useState("");
  const [day, setDay] = useState("");
  const [of, setOf] = useState("");
  const [most, setMost] = useState(FIRST);
  const [offs, setOffs] = useState(""); // the day of which the cancelled ones are shown
  const picked = useVirtual().held.get(of), jobs = picked && !own.some(({ id }) => id === of) ? [...own, picked] : own;
  useHold([of]);
  const newest = jobs.map((job) => `${job.id} ${job.log[0]?.at ?? ""}`).join() + (crowd?.key ?? "");
  const now = useRef({ jobs, crowd });
  const read = useRef(known), busy = useRef(false), list = useRef<HTMLDivElement>(null);
  useEffect(() => { now.current = { jobs, crowd }; read.current = known; });
  useEffect(() => {
    let left = false;
    // One that cannot be asked, such as on a PC that is off, is told with what is known of it.
    const wrong: string[] = [];
    void readDays(now.current.jobs, of, read.current?.of === of ? read.current.days.length : 0, wrong, undefined, now.current.crowd).then((days) => {
      if (left) return;
      setKnown(paged ? { of: days.of, days: days.days.slice(0, FIXED.days) } : days); // one answer has as many: nothing more is asked for
      setError(wrong[0] ?? "");
    }, (e: Error) => { if (!left) setError(e.message); });
    return () => { left = true; };
  }, [newest, of, paged]);
  // More of the days once the list is scrolled to its end.
  const last = known?.days.at(-1)?.id;
  useEffect(() => {
    const end = list.current?.lastElementChild;
    if (!known?.next || !end) return;
    const near = new IntersectionObserver((seen) => {
      if (busy.current || !seen.some((one) => one.isIntersecting)) return;
      busy.current = true;
      void readDays(now.current.jobs, known.of, 0, [], known, now.current.crowd).then((more) => { if (read.current === known) setKnown(more); }, () => { /* asked again at the next scroll */ }).finally(() => { busy.current = false; });
    }, { root: list.current, rootMargin: "600px" });
    near.observe(end);
    return () => near.disconnect();
  }, [known, last]);
  const days = known?.days ?? [];
  const chosen = days.find((one) => one.id === day) ?? days[0];
  const cards = new Map(jobs.map((job) => [job.id, job]));
  const listed = (all: Past[]) => all.flatMap(({ job: id, entry, eggs }) => { const job = cards.get(id) ?? heldCard(id); return job ? [{ ...entry, job, eggs }] : []; });
  const count = chosen ? chosen.ok + chosen.bad : 0;
  const more = useDay(jobs, known?.of ?? "", chosen?.id ?? "", false, !paged && count ? most : 0, newest, crowd), sheet = useDayPage(jobs, known?.of ?? "", paged && count ? chosen!.id : "", newest, crowd);
  const its = listed(paged ? sheet.rows : more);
  const stopped = listed(useDay(jobs, known?.of ?? "", chosen?.id ?? "", true, chosen && offs === chosen.id ? chosen.off : 0, newest, crowd));
  const many = !!pcOf || jobs.length > 1 || !!crowd;
  const name = (e: Listed) => <span className={look.who}><strong>{nameOf(e.job)}</strong>{pcOf && <small>{pcOf(e.job)}</small>}</span>;
  return (
    <Popup broad title={title} sign="log" onClose={onClose}>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {!known && !error && <p className={styles.nothing}>불러오는 중</p>}
      {known && !of && !days.length && <p className={styles.nothing}>백업 기록 없음</p>}
      {many && !!(of || days.length) && <label className={look.of}>백업 카드
        <CardPicker crowd={crowd} value={of} empty="전체" onPick={(next) => { setOf(next); setMost(FIRST); sheet.setPage(1); }}
          cards={jobs.map((job) => ({ id: job.id, name: nameOf(job), pc: job.pc, pcName: pcOf?.(job) }))} />
      </label>}
      {!!known && !!(of || days.length) && <div className={`${look.two} ${paged ? look.tall : ""}`}>
        <div className={look.days} role="group" aria-label="날짜" ref={list}>
          {days.map((one) => (
            <button key={one.id} type="button" aria-pressed={one === chosen} onClick={() => { setDay(one.id); setMost(FIRST); sheet.setPage(1); }}>
              <b>{called(one.newest)}</b><small>{dateOf(one.newest)}</small>
              <i className={one.bad ? look.failed : look.ok}>{one.bad ? `실패 ${one.bad}` : one.ok || ""}</i>
            </button>
          ))}
        </div>
        <div key={chosen?.id} className={`${look.day} ${paged ? look.paged : ""}`}>
          {chosen && <h3>{dayOf(chosen.newest)}</h3>}
          <ol>
            {its.slice(0, most).map((e) => (
              <li key={`${e.job.id} ${e.at}`}>
                <time dateTime={e.at}>{clockOf(e.at)}</time>
                <span className={look.icon} data-kind={e.job.type}><Icon type={e.job.type} /></span>
                <div className={look.what}>{many && name(e)}<p className={e.ok ? undefined : look.failed} title={e.message}>{e.step && <b>{stepText(e)}에서 멈춤 </b>}{e.message}</p></div>
                {paged && <RecentEggs job={e.job} files={e.eggs} reload={sheet.reload} />}
                <span className={look.facts}>{e.size !== undefined && <b>{bytes(e.size)}</b>}{e.durationMs > 0 && <small>{took(e.durationMs)}</small>}</span>
                <span className={`${look.end} ${look[endOf(e)]}`}>{WORD[endOf(e)]}</span>
              </li>
            ))}
          </ol>
          {paged && <div className={look.pages}><PageNumbers page={sheet.page} pages={Math.ceil((sheet.total ?? count) / PAST_ROWS)} onPage={(to) => { setDay(chosen!.id); sheet.setPage(to); }} /></div>}
          {!paged && count > most && <p className={look.more}><button type="button" onClick={() => setMost(most + FIRST)}>{`더보기 (${most}/${count})`}</button></p>}
          {!!chosen?.off && <div className={look.off}>
            <button type="button" className={look.turn} aria-expanded={offs === chosen.id} onClick={() => setOffs(offs === chosen.id ? "" : chosen.id)}><span>{`취소 ${chosen.off}번`}</span><Arrow open={offs === chosen.id} /></button>
            <Fold open={offs === chosen.id} lazy><ul>{stopped.map((e) => <li key={`${e.job.id} ${e.at}`}><time dateTime={e.at}>{clockOf(e.at)}</time>{many ? name(e) : <span>{e.message}</span>}</li>)}</ul></Fold>
          </div>}
        </div>
      </div>}
    </Popup>
  );
}
export const All = ({ job, onClose }: { job: JobView; onClose: () => void }) => <Told jobs={[job]} title={`${nameOf(job)} 백업 기록`} onClose={onClose} />;

// How many of the virtual cards were backed up lately, and the last one: when it began and ended.
type Lately = { cards: number; last?: { at: string; end: number } };
function useLately(crowd?: Crowd) {
  const [known, setKnown] = useState<Lately>(), key = crowd?.key;
  useEffect(() => {
    if (!crowd) return;
    let left = false;
    void askAll<Lately>("/api/cards/lately", crowd).then((its) => { if (!left) setKnown(its); }, () => {});
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says all of it
  }, [key]);
  return crowd && known;
}
// The button for those of all backup cards together.
export function History({ jobs, crowd, pcOf }: { crowd?: Crowd; jobs: JobView[]; pcOf?: (job: JobView) => string }) {
  const [open, setOpen] = useState(false);
  const now = useCalendar(jobs, FIXED.recent), lately = useLately(crowd);
  // The backup cards that were backed up in the last month.
  const done = jobs.filter((job) => job.lastSuccess && now - Date.parse(job.lastSuccess) < FIXED.recent).length + (lately?.cards ?? 0);
  const { latest, see } = useUnseen(jobs, lately?.last);
  const fresh = latest && dayOf(latest) === dayOf(now) ? latest : undefined;
  return (
    <>
      <button type="button" className={styles.past} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="log" /><span>{`최근 백업 (${done})`}</span>{fresh && <Tip inside head="오늘 백업 있음" at={fresh} data-today="yes" data-keep>New</Tip>}</button>
      {open && <Told crowd={crowd} jobs={jobs.filter((job) => !job.draft || job.log.length)} title="최근 백업" paged pcOf={pcOf} onClose={() => { setOpen(false); see(); }} />}
    </>
  );
}

// The latest backups on the card.
export default function Log({ job, onAll }: { job: JobView; onAll: () => void }) {
  return (
    <section className={`${styles.log} ${styles.slab}`}>
      <div className={`${styles.head} ${look.open}`}><h3><button type="button" aria-haspopup="dialog" title="백업 기록 모두 보기" onClick={onAll}>백업 기록</button></h3></div>
      <Rows job={job} when={time} />
    </section>
  );
}
