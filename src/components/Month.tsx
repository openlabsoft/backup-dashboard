import { useCalendar } from "./calendar-clock";
import Tip, { TipButton } from "./Tip";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { language, tr } from "@/i18n";
import type { Page } from "@/lib/pages";
import { ask, Unreachable } from "./ask";
import { at } from "./me";
import { type Calendar, calendarOf, MONTH_ROWS, type Counted, type Day, DAY_ROWS, type DayPage, FIT, joinDays, type One as Told1, type Span } from "@/lib/plan-sums";
import type { JobView, LogEntry } from "@/lib/types";
import Bubble from "./Bubble";
import { block } from "./explain";
import period from "./Period.module.css";
import { date, took } from "./format";
import { About, backupFacts } from "./Going";
import look from "./Going.module.css";
import Icon from "./Icon";
import { nameOf } from "./kinds";
import { Line } from "./Log";
import styles from "./Month.module.css";
import { query } from "./paged";
import PageNumbers from "./PageNumbers";
import { byPc, fromAll } from "./plan-pages";
import { askAll, type Crowd, heldCard } from "./virtual-line";

const WEEKS = 6; // always, so that the page keeps its height from month to month

type State = "ok" | "failed" | "running" | "queued" | "next";
type One = { key: string; job: JobView; at: number; state: State; entry?: LogEntry };
const MARK: Record<State, string> = { ok: "✓", failed: "!", running: "", queued: "", next: "" };
const WORD: Record<State, string> = { ok: "완료", failed: "실패", running: "백업 중", queued: "차례 기다림", next: "예정" };

const hour = (at: number) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
// From one day to another, with the names of the months: only numbers and dots look like a fraction. The year is only told when there are two.
const ROOM = 40; // letters that have room; a longer one gets the short names, where these are not numbers
function range(from: Date, to: Date, room = ROOM, years = from.getFullYear() !== to.getFullYear()) {
  const near = from.getMonth() === to.getMonth() && /^(ko|ja|zh)/.test(language); // these can leave out the second month
  const tell = (month: "long" | "short") => {
    const one = (day: Date) => day.toLocaleDateString(language, { year: years ? "numeric" : undefined, month, day: "numeric" });
    return `${one(from)} ~ ${near ? to.toLocaleDateString(language, { day: "numeric" }) : one(to)}`;
  };
  const long = tell("long"), short = tell("short");
  return long.length > room && !/\d[./]\s?\d/.test(short) ? short : long;
}
const dayOf = (at: number | Date) => new Date(at).toDateString();
// The day a week begins with, where this language is spoken: 0 is Sunday.
function firstDay() {
  try {
    const here = new Intl.Locale(language).maximize() as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return ((here.getWeekInfo?.() ?? here.weekInfo)?.firstDay ?? 7) % 7;
  } catch { return 0; }
}
const FIRST = firstDay();

const NONE: Counted = { done: 0, left: 0 };
const join = (all: Counted[]) => all.reduce((a, b) => ({ done: a.done + b.done, left: a.left + b.left }), NONE);
const whole = ({ done, left }: Counted) => done + left;

const oneOf = ({ id, at, state, entry }: Told1, job: JobView): One => ({ key: id, job, at: Date.parse(at), state, entry });

// What is asked for: the days that are shown, and the spans of which the plan is counted. month, mode: what is drawn of it.
type Wanted = { month: number; mode: "month" | "year"; edges: number[]; spans: Span[]; until: number; brief: boolean };
type Known = { days: Day[]; sums: Counted[] };
const urlOf = ({ edges, spans, until, brief }: Wanted, first?: number, rows = "none") => `/api/jobs/calendar${query({ days: edges.join(), spans: spans.flat().join(), until, brief: brief ? "yes" : "", first, rows })}`;

// All PCs together. The days come in several answers when many backups are in them.
async function readDays(jobs: JobView[], wanted: Wanted, crowd?: Crowd): Promise<Known> {
  const days: Day[] = [];
  let sums: Counted[] = [];
  for (let first = 0; first < Math.max(1, wanted.edges.length - 1);) {
    const all = await fromAll<Calendar>(jobs, urlOf(wanted, first), () => calendarOf({ ...wanted, rows: "none" }), { first }, [], [], crowd);
    if (!first) sums = wanted.spans.map((_, i) => join(all.map((one) => one.sums[i])));
    const most = Math.min(...all.map((one) => one.days.length)); // of a PC with more in them come fewer days at once
    if (!Number.isFinite(most) || !most) break;
    for (let i = 0; i < most; i++) days.push(joinDays(all.map((one) => one.days[i])));
    first += most;
  }
  return { days, sums };
}
// The cards of the table: some that are here, and of the virtual ones so many from the how manyth on.
type Rows = { from: number; take: number };
async function readCards(jobs: JobView[], wanted: Wanted, crowd?: Crowd, rows?: Rows): Promise<{ sums: Map<string, Counted[]>; far: string[] }> {
  const virtual = crowd && rows?.take ? (await askAll<Page<{ id: string; sums: Counted[] }>>(`/api/jobs/calendar/cards${query({ spans: wanted.spans.flat().join(), until: wanted.until, at: rows.from, take: rows.take })}`, crowd)).items : [];
  const all = await Promise.all([...byPc(jobs).values()].map(async (group) => {
    const rows = group.map((job) => job.id).join(",");
    const [answer] = await fromAll<Calendar>(group, urlOf(wanted, undefined, rows), () => calendarOf(wanted));
    return answer.cards.items;
  }));
  return { sums: new Map([...all.flat(), ...virtual].map(({ id, sums }) => [id, sums])), far: virtual.map(({ id }) => id) };
}

// Read anew when a backup begins or ends, or its plan is another one. What was known before stays until then.
function useWanted<T>(jobs: JobView[], wanted: Wanted, day: string, read: (jobs: JobView[], wanted: Wanted, crowd?: Crowd, rows?: Rows) => Promise<T>, crowd?: Crowd, rows?: Rows) {
  const [known, setKnown] = useState<{ key: string; of: Wanted; its: T } | null>(null); // null: not read yet
  const newest = useMemo(() => jobs.map((job) => [job.id, job.pc, job.log[0]?.at, job.status, job.next, job.enabled, job.trying, job.scheduledFrom, job.time, job.days, job.weekdays, job.progress?.began].join(" ")).join(), [jobs]), key = JSON.stringify([wanted, day, crowd?.key, rows]) + newest;
  const now = useRef({ jobs, wanted, crowd, rows });
  useEffect(() => { now.current = { jobs, wanted, crowd, rows }; });
  useEffect(() => {
    let left = false;
    const { jobs, wanted, crowd, rows } = now.current;
    void read(jobs, wanted, crowd, rows).then((its) => { if (!left) setKnown({ key, of: wanted, its }); });
    return () => { left = true; };
  }, [key, read]);
  return known;
}

function Told({ one: { job, at, state, entry }, pc }: { one: One; pc?: string }) {
  if (state === "running" || state === "queued") return <About job={job} pc={pc} />;
  const plan: [string, string][] = [["예정 시각", new Date(at).toLocaleString(language, { month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })], ["지난번 걸린 시간", job.durationMs ? took(job.durationMs) : "\u00a0"], ...backupFacts(job)];
  return (
    <div className={look.about} data-kind={job.type}>
      <header><span><Icon type={job.type} /></span><b>{nameOf(job)}</b>{pc && <small>{pc}</small>}</header>
      {entry ? <Line job={job} entry={entry} /> : <dl>{plan.map(([name, value]) => <div key={name} className={look.pair}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
    </div>
  );
}

const MODES = [["month", "월별"], ["year", "연도별"]] as const;
const RANK: State[] = ["running", "queued", "ok", "next"]; // what a day of the year is shown as, when there are several and none failed
const DAYS = [["ok", "모두 성공"], ["few", "일부 실패"], ["failed", "백업 절반 이상 실패"], ["next", "예정"]] as const;

// A day of the year. One failure among many backups does not make the whole day a bad one: what counts is how each of them ended that day.
function dayState(day: Day): State | "few" {
  if (!day.failed) return RANK.find((state) => day[state])!;
  return day.bad * 2 >= day.ended ? "failed" : "few";
}
const LEGEND = [["ok", "완료"], ["failed", "실패"], ["next", "예정"]] as const;

// The 42 days that a month is shown with.
function sheet(year: number, month: number) {
  const first = new Date(year, month, 1);
  return Array.from({ length: WEEKS * 7 }, (_, n) => new Date(year, month, 1 - ((first.getDay() - FIRST + 7) % 7) + n));
}

// The days of a month with those around it, or of a year, and what the plan has in all of it, and in each week or month.
function wantedOf(chosen: Date, mode: Wanted["mode"], tops: Span[], until: number): Wanted {
  const y = chosen.getFullYear(), m = chosen.getMonth(), at = (year: number, month: number, day = 1) => new Date(year, month, day).getTime();
  if (mode === "month") {
    const days = sheet(y, m), last = days[days.length - 1], edges = [...days.map((day) => day.getTime()), at(last.getFullYear(), last.getMonth(), last.getDate() + 1)];
    return { month: chosen.getTime(), mode, edges, spans: [...tops, [at(y, m), at(y, m + 1)], ...Array.from({ length: WEEKS }, (_, i): Span => [edges[i * 7], edges[i * 7 + 7]])], until, brief: false };
  }
  const edges = [];
  for (let day = 1, end = at(y + 1, 0); edges.at(-1) !== end; day++) edges.push(at(y, 0, day));
  return { month: chosen.getTime(), mode, edges, spans: [...tops, [at(y, 0), at(y + 1, 0)], ...Array.from({ length: 12 }, (_, i): Span => [at(y, i), at(y, i + 1)])], until, brief: true };
}

// Merge only ordering keys across PCs. Fetch entries just for the selected slice.
function dayReader(jobs: JobView[], from: number, to: number, until: number, crowd?: Crowd) {
  const began = Date.now(); // what waits now stays where it is while one goes on
  const far = (start: number, take: number, points?: number[]) => askAll<DayPage & { counts: number[] }>(`/api/jobs/calendar/day${query({ from, to, until, now: began, start: String(start), take: String(take), points: points?.join() })}`, crowd!);
  let last: { n: number; own: number } | undefined;
  // How many of the first n are real ones: those of which the place, with the virtual ones before them, is within these.
  const ownOf = async (n: number) => {
    if (last?.n === n) return last.own;
    let low = 0, high = Math.min(n, order!.length); // low: that many surely are
    while (low < high) {
      const step = Math.max(1, Math.ceil((high - low) / POINTS)), at = Array.from({ length: Math.ceil((high - low) / step) }, (_, i) => Math.min(high - 1, low + (i + 1) * step - 1));
      const { counts } = await far(0, 0, at.map((i) => order![i].time)), wrong = at.findIndex((i, k) => i + counts[k] >= n);
      if (wrong < 0) low = high; else { high = at[wrong]; if (wrong) low = at[wrong - 1] + 1; if (step === 1) low = high; }
    }
    last = { n, own: low };
    return low;
  };
  const pcs = [...byPc(jobs).keys()];
  const get = (pc: string, start: number, take: number) => ask<DayPage>(at(pc, `/api/jobs/calendar/day${query({ from, to, until, start, take })}`));
  let order: { pc: string; index: number; time: number; id: string }[] | undefined;
  return async (page: number, left: () => boolean) => {
    const start = (page - 1) * DAY_ROWS;
    if (!crowd && pcs.length === 1) return (await get(pcs[0], start, DAY_ROWS)).items;
    if (!order) {
      const keys = await Promise.all(pcs.map(async (pc) => {
        const answer = await get(pc, 0, 0);
        return answer.order!.map(([time, id], index) => ({ pc, index, time, id }));
      }));
      if (left()) return [];
      order = keys.flat().sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
    const begin = crowd ? await ownOf(start) : start, end = crowd ? await ownOf(start + DAY_ROWS) : start + DAY_ROWS;
    const shown = order.slice(begin, end), others = crowd && end - begin < DAY_ROWS ? (await far(start - begin, DAY_ROWS - (end - begin))).items : [];
    const groups = Map.groupBy(shown, (one) => one.pc);
    const rows = new Map<string, Told1>();
    await Promise.all([...groups].map(async ([pc, group]) => {
      const answer = await get(pc, group[0].index, group.length);
      for (const one of answer.items) rows.set(one.id, one);
    }));
    return [...shown.flatMap(({ id }) => rows.get(id) ?? []), ...others].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)); // of the same moment the real ones first
  };
}

const POINTS = 50;

function DayList({ crowd, jobs, from, until, many, known, children }: { crowd?: Crowd; jobs: JobView[]; from: number; until: number; many: number; known: unknown; children: (items: One[]) => React.ReactNode }) {
  const [items, setItems] = useState<Told1[]>([]);
  const [requested, setPage] = useState(1);
  const [problem, setProblem] = useState("");
  const pages = Math.ceil(many / DAY_ROWS), page = Math.min(requested, pages);
  const day = new Date(from), to = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  const now = useRef({ jobs, crowd }), reader = useRef<ReturnType<typeof dayReader> | null>(null);
  useEffect(() => { now.current = { jobs, crowd }; });
  useEffect(() => { reader.current = dayReader(now.current.jobs, from, to, until, now.current.crowd); }, [from, to, until, known]);
  useEffect(() => {
    let left = false, timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      try {
        const rows = await reader.current!(page, () => left);
        if (!left) { setItems(rows); setProblem(""); }
      } catch (e) {
        if (left) return;
        const why = (e as Error).message;
        setProblem(why);
        if (e instanceof Unreachable || why === "프로그램에 연결할 수 없음") timer = setTimeout(read, 1500);
      }
    };
    void read();
    return () => { left = true; clearTimeout(timer); };
  }, [from, to, until, known, page]);
  const byId = useMemo(() => new Map(jobs.map((job) => [job.id, job])), [jobs]);
  return (
    <div className={styles.whole}>
      <h3>{day.toLocaleDateString(language, { month: "long", day: "numeric", weekday: "long" })}<small>{`${many}개`}</small></h3>
      <div key={page} className={styles.entries} style={{ "--rows": Math.min(many, DAY_ROWS) } as CSSProperties}>{problem ? tr(problem) : children(items.flatMap((one) => { const job = byId.get(one.job) ?? heldCard(one.job); return job ? [oneOf(one, job)] : []; }))}</div>
      <PageNumbers page={page} pages={pages} onPage={setPage} />
    </div>
  );
}

// A month as in a calendar, or a whole year: what was backed up is filled, what is to come has only an edge. With how many backups the plan makes.
export default function Month({ jobs, pcOf, crowd }: { crowd?: Crowd; jobs: JobView[]; pcOf?: (job: JobView) => string }) {
  const now = useCalendar(jobs);
  const [away, setAway] = useState(0); // months from this one
  const [mode, setMode] = useState<"month" | "year">("month");
  const [open, setOpen] = useState<{ day?: string; one?: One } | null>(null); // a day of which all are told, or one backup, or one that was chosen of such a day
  const frame = useRef<HTMLDivElement>(null);
  const today = new Date(now), thisYear = today.getFullYear();
  const chosen = new Date(thisYear, today.getMonth() + away, 1);
  const monday = today.getDate() - ((today.getDay() - FIRST + 7) % 7); // the day this week begins with
  const span = (from: Date, to: Date) => ({ from: from.getTime(), to: to.getTime() });
  const week = span(new Date(thisYear, today.getMonth(), monday), new Date(thisYear, today.getMonth(), monday + 7));
  const spans = [
    { name: "이번 주 예상", short: "이번 주", small: range(new Date(week.from), new Date(week.to - 1), 20, false), ...week, when: range(new Date(week.from), new Date(week.to - 1)) },
    { name: "이번 달 예상", short: "이번 달", small: "", ...span(new Date(thisYear, today.getMonth(), 1), new Date(thisYear, today.getMonth() + 1, 1)), when: today.toLocaleDateString(language, { year: "numeric", month: "long" }) },
    { name: "올해 예상", short: "올해", small: "", ...span(new Date(thisYear, 0, 1), new Date(thisYear + 1, 0, 1)), when: today.toLocaleDateString(language, { year: "numeric" }) },
  ];
  const tops = spans.map(({ from, to }): Span => [from, to]);
  const until = new Date(Math.max(thisYear, chosen.getFullYear()) + 1, 0, 14).getTime(); // the last sheet and the last week can go on into the next year
  const said = useWanted(jobs, wantedOf(chosen, mode, tops, until), today.toDateString(), readDays, crowd);
  const [requested, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil((jobs.length + (crowd?.many ?? 0)) / MONTH_ROWS)), page = Math.min(requested, pages);
  const own = jobs.slice((page - 1) * MONTH_ROWS, page * MONTH_ROWS), rows = crowd && { from: Math.max(0, (page - 1) * MONTH_ROWS - jobs.length), take: MONTH_ROWS - own.length };
  const table = useWanted(own, { month: 0, mode, edges: [], spans: tops, until, brief: true }, today.toDateString(), readCards, crowd, rows)?.its, each = table?.sums;
  const shown = [...own, ...(rows ? table?.far ?? [] : []).flatMap((id) => heldCard(id) ?? [])];
  // What is drawn is always the month that was read last, all of it together.
  const drawn = said?.of ?? wantedOf(chosen, mode, tops, until), month = new Date(drawn.month), year = month.getFullYear(), days = sheet(year, month.getMonth());
  const by = useMemo(() => new Map((said?.its.days ?? []).map((day, i) => [dayOf(said!.of.edges[i]), day])), [said]);
  const jobOf = useMemo(() => new Map(jobs.map((job) => [job.id, job])), [jobs]);
  const [seen, ...parts] = drawn.spans.slice(tops.length).map((_, i) => said?.its.sums[tops.length + i] ?? NONE); // of all that is drawn, and of each week or month in it

  const known = said !== null; // numbers only once everything was read, so that they do not jump
  const say = (n: number) => (known ? n.toLocaleString(language) : "\u00a0");
  const tally = (from: number, to: number) => LEGEND.map(([state, word]) => ({ state, word, n: drawn.edges.reduce((n, at, i) => (at >= from && at < to ? n + (said?.its.days[i]?.[state] ?? 0) : n), 0) }));

  const running = (one: One) => one.state !== "running" && one.state !== "queued" || (jobOf.get(one.job.id) ?? heldCard(one.job.id))?.status === one.state;
  const told = open?.one && running(open.one) ? open.one : undefined;
  const listed = open?.day && !told ? by.get(open.day) : undefined;
  const go = (to: number) => { setOpen(null); setAway(to); setPage(1); };
  const turn = (to: "month" | "year") => { setOpen(null); setMode(to); setPage(1); };
  const step = mode === "month" ? 1 : 12;
  const [back, on] = mode === "month" ? ["이전 달", "다음 달"] : ["이전 해", "다음 해"];
  const preview = (one: One) => ({
    head: [tr(WORD[one.state]), nameOf(one.job), pcOf?.(one.job)].filter(Boolean).join(", "),
    at: one.entry?.at ?? (one.state === "next" ? new Date(one.at).toISOString() : one.job.progress?.began ? new Date(one.job.progress.began).toISOString() : undefined),
    tone: one.state,
  });
  const onesOf = (all: Told1[] = []) => all.flatMap((one) => { const job = jobOf.get(one.job) ?? heldCard(one.job); return job ? [oneOf(one, job)] : []; });
  const chip = (one: One) => <><i aria-hidden="true"><Icon type={one.job.type} /></i><time>{hour(one.at)}</time><span>{nameOf(one.job)}</span><em aria-hidden="true">{MARK[one.state]}</em></>;
  const weekday = (day: Date) => <span key={day.getDay()} data-day={day.getDay()}>{day.toLocaleDateString(language, { weekday: "short" })}</span>;

  return (
    <>
      <dl className={styles.spans} aria-label="백업 예상 횟수">{spans.map(({ name, when }, i) => {
        const n = said?.its.sums[i] ?? NONE;
        return (
          <div key={name}>
            <dt>{name}<small title={when}>{when}</small></dt>
            <dd><b>{say(whole(n))}</b><span>회</span></dd>
            <dd className={styles.how}><i aria-hidden="true"><i style={{ width: known && whole(n) ? `${(n.done / whole(n)) * 100}%` : 0 }} /></i><span>끝난 것 <b>{say(n.done)}</b></span><span>남은 것 <b>{say(n.left)}</b></span></dd>
          </div>
        );
      })}</dl>
      <section className={styles.month} aria-labelledby="month-title" data-month>
        <header className={styles.band}>
          <div className={period.units} role="group" aria-label="달력 보기">{MODES.map(([id, name]) => <button key={id} type="button" aria-pressed={mode === id} onClick={() => turn(id)}>{name}</button>)}</div>
          <div className={period.move}>
            <button type="button" aria-label={back} title={back} onClick={() => go(away - step)}>‹</button>
            <button type="button" {...block(!away && "오늘 표시 중")} onClick={() => go(0)}>오늘</button>
            <button type="button" aria-label={on} title={on} onClick={() => go(away + step)}>›</button>
          </div>
          <h2 id="month-title">{month.toLocaleDateString(language, drawn.mode === "month" ? { year: "numeric", month: "long" } : { year: "numeric" })}</h2>
          <ul><li className={styles.sum}>예상<b>{say(whole(seen))}</b></li>{tally(...drawn.spans[tops.length]).map(({ state, word, n }) => <li key={state}><i className={styles[state]} />{word}<b>{say(n)}</b></li>)}</ul>
        </header>
        {drawn.mode === "month" ? <>
          <div className={styles.names} aria-hidden="true">{days.slice(0, 7).map(weekday)}<span>주 예상</span></div>
          <div ref={frame} className={styles.days} style={{ "--fit": FIT } as CSSProperties}>
            {days.map((day, n) => {
              const id = dayOf(day), its = by.get(id), many = its?.n ?? 0, first = onesOf(its?.first).slice(0, many > FIT ? FIT - 1 : FIT), more = many > FIT ? many - first.length : 0, bad = more ? (its!.failed ?? 0) - first.filter((one) => one.state === "failed").length : 0;
              const cell = (
                <div key={id} role="group" aria-label={day.toLocaleDateString(language, { month: "long", day: "numeric", weekday: "long" })} className={styles.day} data-day={day.getDay()} data-other={day.getMonth() !== month.getMonth() || undefined} data-today={id === dayOf(now) || undefined}>
                  <p><b>{day.toLocaleDateString(language, { day: "numeric" })}</b></p>
                  {first.map((one) => (
                    <TipButton key={one.key} type="button" data-kind={one.job.type} className={`${styles.one} ${styles[one.state]}`} {...preview(one)} aria-expanded={!open?.day && open?.one?.key === one.key} onClick={() => setOpen(!open?.day && open?.one?.key === one.key ? null : { one })}>{chip(one)}</TipButton>
                  ))}
                  {more > 0 && <button type="button" className={styles.rest} data-bad={bad > 0 || undefined} aria-expanded={open?.day === id} onClick={() => setOpen(open?.day === id ? null : { day: id })}><span>외 {more}개 더</span>{bad > 0 && <em><Tip inside head="실패한 백업 있음" sub={date(day)} tone="failed">! {bad}</Tip></em>}</button>}
                </div>
              );
              if (n % 7 !== 6) return cell;
              const from = days[n - 6].getTime(), of = parts[(n - 6) / 7] ?? NONE;
              return [cell, <Tip as="div" key={`week ${id}`} className={styles.week} data-now={from === week.from || undefined} head={`끝난 것 ${of.done}, 남은 것 ${of.left}`}><b>{say(whole(of))}</b></Tip>];
            })}
          </div>
        </> : <>
          <ul className={styles.key}>{DAYS.map(([state, word]) => <li key={state}><i className={styles[state]} />{word}</li>)}</ul>
          <div className={styles.year} style={{ "--fit": FIT } as CSSProperties}>
            {Array.from({ length: 12 }, (_, m) => {
              const first = new Date(year, m, 1), end = new Date(year, m + 1, 1), name = first.toLocaleDateString(language, { month: "long" });
              const days = sheet(year, m), firstDay = days.find((d) => d.getMonth() === m && !!by.get(dayOf(d))?.n);
              return (
                <button key={m} type="button" data-now={(year === thisYear && m === today.getMonth()) || undefined} onClick={() => { go((year - thisYear) * 12 + m - today.getMonth()); setMode("month"); }}>
                  <span className={styles.head}><b>{name}</b><span>예상 <b>{say(whole(parts[m] ?? NONE))}</b></span></span>
                  <span className={styles.dots} onKeyDown={(e) => {
                    const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
                    if (!step) return;
                    e.preventDefault();
                    const marks = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-day-mark]")];
                    marks[marks.indexOf(e.target as HTMLElement) + step]?.focus();
                  }}>{days.map((day) => {
                    const own = day.getMonth() === m, its = own ? by.get(dayOf(day)) : undefined;
                    const today = (own && dayOf(day) === dayOf(now)) || undefined;
                    if (!its?.n) return <i key={day.getTime()} data-out={!own || undefined} data-today={today} />;
                    const state = dayState(its);
                    const head = state === "running" || state === "queued" ? WORD[state] : DAYS.find(([key]) => key === state)![1];
                    return <Tip inside key={day.getTime()} head={head} sub={date(day, true)} tone={state} className={styles[state]}
                      data-day-mark="yes" data-today={today} tabIndex={day === firstDay ? 0 : -1} />;
                  })}</span>
                  <span className={styles.sums}>{tally(first.getTime(), end.getTime()).map(({ state, word, n }) => <span key={state} data-state={n && known ? state : undefined}>{word} <b>{say(n)}</b></span>)}</span>
                </button>
              );
            })}
          </div>
        </>}
        {listed && <Bubble info key={open?.day} frame={frame} onClose={() => setOpen(null)}>
          <DayList crowd={crowd} jobs={jobs} from={new Date(open!.day!).getTime()} until={until} many={listed.n} known={said}>{(items) => items.map((one) => <TipButton key={one.key} type="button" data-kind={one.job.type} className={`${styles.one} ${styles[one.state]}`} {...preview(one)} aria-expanded={open?.one?.key === one.key} onClick={() => setOpen({ ...open, one })}>{chip(one)}</TipButton>)}</DayList>
        </Bubble>}
        {told && <Bubble info key={told.key} frame={frame} onClose={() => setOpen(null)}><Told one={told} pc={pcOf?.(told.job)} /></Bubble>}
      </section>
      {(jobs.length > 0 || crowd) && <section className={`${styles.month} ${styles.each}`} aria-labelledby="month-each">
        <header className={styles.band}><h2 id="month-each">백업 카드별 예상 횟수</h2></header>
        <div className={pages > 1 ? styles.paged : undefined}><table>
          <thead><tr><th scope="col">백업 카드</th>{pcOf && <th scope="col">PC</th>}{spans.map(({ short, small }) => <th key={short} scope="col">{short}{small && <small>{small.replaceAll(" ", "\u00a0").replace("~\u00a0", "~ ")}</small>}</th>)}</tr></thead>
          <tbody>{shown.map((job) => (
            <tr key={job.id} data-kind={job.type}>
              <th scope="row"><span><i aria-hidden="true"><Icon type={job.type} /></i><span>{nameOf(job)}</span></span></th>
              {pcOf && <td>{pcOf(job)}</td>}
              {spans.map(({ short }, i) => { const its = each?.get(job.id)?.[i]; return <td key={short}><b>{its ? whole(its).toLocaleString(language) : "\u00a0"}</b></td>; })}
            </tr>
          ))}</tbody>
        </table></div>
        <PageNumbers page={page} pages={pages} onPage={setPage} />
      </section>}
    </>
  );
}
