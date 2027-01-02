import { useCalendar } from "./calendar-clock";
import Tip from "./Tip";
import { language } from "@/i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FIXED } from "@/lib/fixed";
import { isMany, placesOf, titleOf } from "@/lib/places";
import { cloudName, fileOf, stepText } from "@/lib/steps";
import { type Past, PAST_ROWS } from "@/lib/plan-sums";
import type { JobView, LogEntry } from "@/lib/types";
import CardPicker from "./CardPicker";
import { bytes, time, took } from "./format";
import { usePastPage } from "./past-pages";
import { RecentEggs } from "./Files";
import PageNumbers from "./PageNumbers";
import { useUnseen } from "./recent-seen";
import { askAll, type Crowd, heldCard, useHold, useVirtual } from "./virtual-line";
import Band from "./Band";
import band from "./Band.module.css";
import Bubble from "./Bubble";
import Fold from "./Fold";
import { useFold } from "./folds";
import Icon, { Sign } from "./Icon";
import Popup from "./Popup";
import styles from "./Backups.module.css";
import look from "./Log.module.css";
import { nameOf } from "./kinds";

const ROWS = 3; // on a card, always: the lines without a backup stay empty

// What is told of one line when it is pressed.
export function Line({ job, entry: e }: { job: JobView; entry: LogEntry }) {
  const places = placesOf(job);
  const at = places.map((p) => ({ word: isMany(job) || p.aside || job.called?.[p.id] ? titleOf(job, p.id) : "저장 위치", where: p.drive ? [cloudName(p.drive), p.drive.folder].filter(Boolean).join(" ") : p.dest, file: e.names ? e.names[p.id] : job.placeId ? undefined : fileOf(e.message) }));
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
const dateOf = (iso: string) => new Date(iso).toLocaleDateString(language, { year: "numeric", month: "long", day: "numeric" }); // always with the year
type End = "ok" | "failed" | "off";
const endOf = (e: LogEntry): End => (e.ok ? "ok" : e.cancelled ? "off" : "failed");
const WORD: Record<End, string> = { ok: "성공", failed: "실패", off: "취소됨" };

type Listed = LogEntry & { job: JobView; eggs?: Past["eggs"] };

// All of them in one list, the newest first, in a popup: of one backup card, or with a choice of them. Only the page that is open is read, and again when a backup ends meanwhile.
function Told({ jobs: own, crowd, title, eggs, pcOf, onClose }: { crowd?: Crowd; jobs: JobView[]; title: string; eggs?: boolean; pcOf?: (job: JobView) => string; onClose: () => void }) {
  const [of, setOf] = useState("");
  const picked = useVirtual().held.get(of), jobs = picked && !own.some(({ id }) => id === of) ? [...own, picked] : own;
  useHold([of]);
  const newest = jobs.map((job) => `${job.id} ${job.log[0]?.at ?? ""}`).join() + (crowd?.key ?? "");
  const { rows, total, wrong, page, setPage, reload } = usePastPage(jobs, of, newest, crowd);
  const cards = new Map(jobs.map((job) => [job.id, job])), many = !!pcOf || jobs.length > 1 || !!crowd;
  const its = rows.flatMap(({ job: id, entry, eggs }): Listed[] => { const job = cards.get(id) ?? heldCard(id); return job ? [{ ...entry, job, eggs }] : []; });
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.scrollTo(0, 0); }, [page, of]);
  return (
    <Popup broad title={title} sign="log" onClose={onClose}>
      {wrong && <p className={styles.alert} role="alert">{wrong}</p>}
      {many && !!(of || total) && <label className={look.of}>백업 카드
        <CardPicker crowd={crowd} value={of} empty="전체" onPick={(next) => { setPage(1); setOf(next); }}
          cards={jobs.map((job) => ({ id: job.id, name: nameOf(job), type: job.type, pc: job.pc, pcName: pcOf?.(job) }))} />
      </label>}
      {total ? <div className={look.all} data-eggs={eggs || undefined}>
        <div className={look.list} ref={list}>
          <ol>
            {its.map((e) => (
              <li key={`${e.job.id} ${e.at}`} data-end={endOf(e)}>
                <time dateTime={e.at}><small>{dateOf(e.at)}</small><b>{clockOf(e.at)}</b></time>
                <span className={look.icon} data-kind={e.job.type}><Icon type={e.job.type} /></span>
                <div className={look.what}>
                  {many && <span className={look.who}><strong>{nameOf(e.job)}</strong>{pcOf && <small>{pcOf(e.job)}</small>}</span>}
                  <p title={e.message}>{e.step && <b>{stepText(e)}에서 멈춤 </b>}{e.message}</p>
                </div>
                {eggs && <RecentEggs job={e.job} files={e.eggs} reload={reload} />}
                <span className={look.facts}>{e.size !== undefined && <b>{bytes(e.size)}</b>}{e.durationMs > 0 && <small>{took(e.durationMs)}</small>}</span>
                <span className={look.end}>{WORD[endOf(e)]}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className={look.pages}><PageNumbers page={page} pages={Math.ceil(total / PAST_ROWS)} onPage={setPage} /></div>
      </div> : <p className={`${styles.nothing} ${look.none}`}>{total === undefined ? "불러오는 중" : "백업 기록 없음"}</p>}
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
  // New lies half over the line above the button. The box of the buttons cuts off what sticks out of it, so it stands beside that box.
  const [button, setButton] = useState<HTMLElement | null>(null), [line, setLine] = useState({ top: 0, left: 0 });
  useLayoutEffect(() => {
    if (!button) return;
    const look = () => setLine({ top: button.offsetTop - 0.5, left: button.offsetLeft + button.offsetWidth });
    look();
    const watch = new ResizeObserver(look); // in a narrow window the button is in another row
    watch.observe(button.parentElement!);
    watch.observe(button);
    const moved = new MutationObserver(look); // it can be dragged to another place
    moved.observe(button.parentElement!, { childList: true });
    return () => { watch.disconnect(); moved.disconnect(); };
  }, [button]);
  return (
    <>
      <button ref={setButton} type="button" className={`${styles.quiet} ${styles.bin} ${styles.lately}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="log" /><span>{`최근 백업 (${done})`}</span></button>
      {fresh && button && createPortal(<Tip className={styles.today} head="오늘 백업 있음" at={fresh} style={line} data-keep>New</Tip>, button.closest("[data-tied]")!)}
      {open && <Told crowd={crowd} jobs={jobs.filter((job) => !job.draft || job.log.length)} title="최근 백업" eggs pcOf={pcOf} onClose={() => { setOpen(false); see(); }} />}
    </>
  );
}

// The latest backups on the card.
export default function Log({ job }: { job: JobView }) {
  const [open, setOpen] = useFold(`log ${job.id}`, true);
  return (
    <section className={`${styles.log} ${styles.slab} ${band.box}`}>
      <Band name="백업 기록" open={open} onOpen={setOpen}><h3>백업 기록</h3></Band>
      <Fold open={open}><div className={band.rows}><Rows job={job} when={time} /></div></Fold>
    </section>
  );
}
