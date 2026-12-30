import Tip, { TipButton } from "./Tip";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { language, tr } from "@/i18n";
import type { JobView, LogEntry } from "@/lib/types";
import { ask } from "./ask";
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
import { counts, sum } from "./month-count";
import { turns } from "./turns";

const FIT = 3; // backups in a day, always room for them. With more of them the last place tells how many are left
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

// Everything each backup did, read anew when one of them ends. One that cannot be asked, such as on a PC that is off, is told with what is known of it.
function useLogs(jobs: JobView[]) {
  const [logs, setLogs] = useState<Record<string, LogEntry[]> | null>(null); // null: not read yet
  const newest = jobs.map((job) => `${job.id} ${job.log[0]?.at ?? ""}`).join();
  const now = useRef(jobs);
  useEffect(() => { now.current = jobs; });
  useEffect(() => {
    let left = false;
    void Promise.all(now.current.map((job) => ask<{ log: LogEntry[] }>(`/api/jobs/${job.id}/log`).then(({ log }) => [job.id, log] as const, () => [job.id, job.log] as const))).then((all) => { if (!left) setLogs(Object.fromEntries(all)); });
    return () => { left = true; };
  }, [newest]);
  return logs;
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
function dayState(list: One[]) {
  if (!list.some((one) => one.state === "failed")) return RANK.find((state) => list.some((one) => one.state === state))!;
  const ended = new Map(list.filter((one) => one.entry).map((one) => [one.job.id, one.state])); // in the order of time: the last one stays
  const bad = [...ended.values()].filter((state) => state === "failed").length;
  return bad * 2 >= ended.size ? "failed" : "few";
}
const LEGEND = [["ok", "완료"], ["failed", "실패"], ["next", "예정"]] as const;

// The 42 days that a month is shown with.
function sheet(year: number, month: number) {
  const first = new Date(year, month, 1);
  return Array.from({ length: WEEKS * 7 }, (_, n) => new Date(year, month, 1 - ((first.getDay() - FIRST + 7) % 7) + n));
}

// A month as in a calendar, or a whole year: what was backed up is filled, what is to come has only an edge. With how many backups the plan makes.
export default function Month({ jobs, pcOf }: { jobs: JobView[]; pcOf?: (job: JobView) => string }) {
  const [now, setNow] = useState(Date.now);
  const [away, setAway] = useState(0); // months from this one
  const [mode, setMode] = useState<"month" | "year">("month");
  const [open, setOpen] = useState<{ day?: string; key?: string } | null>(null); // a day of which all are told, or one backup, or one that was chosen of such a day
  const frame = useRef<HTMLDivElement>(null);
  const logs = useLogs(jobs);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const today = new Date(now), thisYear = today.getFullYear();
  const month = new Date(thisYear, today.getMonth() + away, 1), year = month.getFullYear();
  const days = sheet(year, month.getMonth());
  const until = new Date(Math.max(thisYear, year) + 1, 0, 14).getTime(); // the last sheet and the last week can go on into the next year

  const { all, plan } = useMemo(() => {
    const each = jobs.map((job) => {
      const log = logs?.[job.id] ?? job.log, coming = turns(job, now, until);
      return { job, log, coming, counted: counts(job, log, coming) };
    });
    return {
      all: each.flatMap(({ job, log, coming }): One[] => [
        ...log.filter((e) => !e.cancelled).map((entry): One => ({ key: `${job.id} ${entry.at}`, job, at: Date.parse(entry.at), state: entry.ok ? "ok" : "failed", entry })),
        ...coming.map(({ at, state }): One => ({ key: `${job.id} ${state === "next" ? at : state}`, job, at, state })),
      ]).sort((a, b) => a.at - b.at),
      plan: each.map(({ job, counted }) => ({ job, counted })),
    };
  }, [jobs, logs, now, until]);
  const by = useMemo(() => Map.groupBy(all, (one) => dayOf(one.at)), [all]);
  const every = useMemo(() => plan.flatMap((p) => p.counted), [plan]);

  const known = logs !== null; // numbers only once everything was read, so that they do not jump
  const say = (n: number) => (known ? n.toLocaleString(language) : "\u00a0");
  const monday = today.getDate() - ((today.getDay() - FIRST + 7) % 7); // the day this week begins with
  const span = (from: Date, to: Date) => ({ from: from.getTime(), to: to.getTime() });
  const week = span(new Date(thisYear, today.getMonth(), monday), new Date(thisYear, today.getMonth(), monday + 7));
  const spans = [
    { name: "이번 주 예상", short: "이번 주", small: range(new Date(week.from), new Date(week.to - 1), 20, false), ...week, when: range(new Date(week.from), new Date(week.to - 1)) },
    { name: "이번 달 예상", short: "이번 달", small: "", ...span(new Date(thisYear, today.getMonth(), 1), new Date(thisYear, today.getMonth() + 1, 1)), when: today.toLocaleDateString(language, { year: "numeric", month: "long" }) },
    { name: "올해 예상", short: "올해", small: "", ...span(new Date(thisYear, 0, 1), new Date(thisYear + 1, 0, 1)), when: today.toLocaleDateString(language, { year: "numeric" }) },
  ];
  const seen = mode === "month" ? span(month, new Date(year, month.getMonth() + 1, 1)) : span(new Date(year, 0, 1), new Date(year + 1, 0, 1));
  const tally = (from: number, to: number) => {
    const here = all.filter(({ at }) => at >= from && at < to);
    return LEGEND.map(([state, word]) => ({ state, word, n: here.filter((one) => one.state === state).length }));
  };

  const told = open?.key ? all.find((one) => one.key === open.key) : undefined;
  const listed = open?.day && !told ? by.get(open.day) : undefined;
  const go = (to: number) => { setOpen(null); setAway(to); };
  const turn = (to: "month" | "year") => { setOpen(null); setMode(to); };
  const step = mode === "month" ? 1 : 12;
  const [back, on] = mode === "month" ? ["이전 달", "다음 달"] : ["이전 해", "다음 해"];
  const preview = (one: One) => ({
    head: [tr(WORD[one.state]), nameOf(one.job), pcOf?.(one.job)].filter(Boolean).join(", "),
    at: one.entry?.at ?? (one.state === "next" ? new Date(one.at).toISOString() : one.job.progress?.began ? new Date(one.job.progress.began).toISOString() : undefined),
    tone: one.state,
  });
  const chip = (one: One) => <><i aria-hidden="true"><Icon type={one.job.type} /></i><time>{hour(one.at)}</time><span>{nameOf(one.job)}</span><em aria-hidden="true">{MARK[one.state]}</em></>;
  const weekday = (day: Date) => <span key={day.getDay()} data-day={day.getDay()}>{day.toLocaleDateString(language, { weekday: "short" })}</span>;

  return (
    <>
      <dl className={styles.spans} aria-label="백업 예상 횟수">{spans.map(({ name, from, to, when }) => {
        const n = sum(every, from, to);
        return (
          <div key={name}>
            <dt>{name}<small title={when}>{when}</small></dt>
            <dd><b>{say(n.all)}</b><span>회</span></dd>
            <dd className={styles.how}><i aria-hidden="true"><i style={{ width: known && n.all ? `${(n.done / n.all) * 100}%` : 0 }} /></i><span>끝난 것 <b>{say(n.done)}</b></span><span>남은 것 <b>{say(n.left)}</b></span></dd>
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
          <h2 id="month-title">{month.toLocaleDateString(language, mode === "month" ? { year: "numeric", month: "long" } : { year: "numeric" })}</h2>
          <ul><li className={styles.sum}>예상<b>{say(sum(every, seen.from, seen.to).all)}</b></li>{tally(seen.from, seen.to).map(({ state, word, n }) => <li key={state}><i className={styles[state]} />{word}<b>{say(n)}</b></li>)}</ul>
        </header>
        {mode === "month" ? <>
          <div className={styles.names} aria-hidden="true">{days.slice(0, 7).map(weekday)}<span>주 예상</span></div>
          <div ref={frame} className={styles.days} style={{ "--fit": FIT } as CSSProperties}>
            {days.map((day, n) => {
              const id = dayOf(day), list = by.get(id) ?? [], cut = list.length > FIT ? FIT - 1 : FIT, more = list.slice(cut), bad = more.filter((one) => one.state === "failed").length;
              const cell = (
                <div key={id} role="group" aria-label={day.toLocaleDateString(language, { month: "long", day: "numeric", weekday: "long" })} className={styles.day} data-day={day.getDay()} data-other={day.getMonth() !== month.getMonth() || undefined} data-today={id === dayOf(now) || undefined}>
                  <p><b>{day.toLocaleDateString(language, { day: "numeric" })}</b></p>
                  {list.slice(0, cut).map((one) => (
                    <TipButton key={one.key} type="button" data-kind={one.job.type} className={`${styles.one} ${styles[one.state]}`} {...preview(one)} aria-expanded={!open?.day && open?.key === one.key} onClick={() => setOpen(!open?.day && open?.key === one.key ? null : { key: one.key })}>{chip(one)}</TipButton>
                  ))}
                  {more.length > 0 && <button type="button" className={styles.rest} data-bad={bad > 0 || undefined} aria-expanded={open?.day === id} onClick={() => setOpen(open?.day === id ? null : { day: id })}><span>외 {more.length}개 더</span>{bad > 0 && <em><Tip inside head="실패한 백업 있음" sub={date(day)} tone="failed">! {bad}</Tip></em>}</button>}
                </div>
              );
              if (n % 7 !== 6) return cell;
              const from = days[n - 6].getTime(), of = sum(every, from, new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime());
              return [cell, <Tip as="div" key={`week ${id}`} className={styles.week} data-now={from === week.from || undefined} head={`끝난 것 ${of.done}, 남은 것 ${of.left}`}><b>{say(of.all)}</b></Tip>];
            })}
          </div>
        </> : <>
          <ul className={styles.key}>{DAYS.map(([state, word]) => <li key={state}><i className={styles[state]} />{word}</li>)}</ul>
          <div className={styles.year} style={{ "--fit": FIT } as CSSProperties}>
            {Array.from({ length: 12 }, (_, m) => {
              const first = new Date(year, m, 1), end = new Date(year, m + 1, 1), name = first.toLocaleDateString(language, { month: "long" });
              const days = sheet(year, m), firstDay = days.find((d) => d.getMonth() === m && by.has(dayOf(d)));
              return (
                <button key={m} type="button" data-now={(year === thisYear && m === today.getMonth()) || undefined} onClick={() => { go((year - thisYear) * 12 + m - today.getMonth()); setMode("month"); }}>
                  <span className={styles.head}><b>{name}</b><span>예상 <b>{say(sum(every, first.getTime(), end.getTime()).all)}</b></span></span>
                  <span className={styles.dots} onKeyDown={(e) => {
                    const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
                    if (!step) return;
                    e.preventDefault();
                    const marks = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-day-mark]")];
                    marks[marks.indexOf(e.target as HTMLElement) + step]?.focus();
                  }}>{days.map((day) => {
                    const own = day.getMonth() === m, list = own ? by.get(dayOf(day)) : undefined;
                    const today = (own && dayOf(day) === dayOf(now)) || undefined;
                    if (!list) return <i key={day.getTime()} data-out={!own || undefined} data-today={today} />;
                    const state = dayState(list);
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
          <div className={styles.whole}>
            <h3>{new Date(listed[0].at).toLocaleDateString(language, { month: "long", day: "numeric", weekday: "long" })}<small>{`${listed.length}개`}</small></h3>
            <div>{listed.map((one) => <TipButton key={one.key} type="button" data-kind={one.job.type} className={`${styles.one} ${styles[one.state]}`} {...preview(one)} aria-expanded={open?.key === one.key} onClick={() => setOpen({ ...open, key: one.key })}>{chip(one)}</TipButton>)}</div>
          </div>
        </Bubble>}
        {told && <Bubble info key={told.key} frame={frame} onClose={() => setOpen(null)}><Told one={told} pc={pcOf?.(told.job)} /></Bubble>}
      </section>
      {plan.length > 0 && <section className={`${styles.month} ${styles.each}`} aria-labelledby="month-each">
        <header className={styles.band}><h2 id="month-each">백업 카드별 예상 횟수</h2></header>
        <table>
          <thead><tr><th scope="col">백업 카드</th>{pcOf && <th scope="col">PC</th>}{spans.map(({ short, small }) => <th key={short} scope="col">{short}{small && <small>{small.replaceAll(" ", "\u00a0").replace("~\u00a0", "~ ")}</small>}</th>)}</tr></thead>
          <tbody>{plan.map(({ job, counted }) => (
            <tr key={job.id} data-kind={job.type}>
              <th scope="row"><span><i aria-hidden="true"><Icon type={job.type} /></i><span>{nameOf(job)}</span></span></th>
              {pcOf && <td>{pcOf(job)}</td>}
              {spans.map(({ short, from, to }) => <td key={short}><b>{say(sum(counted, from, to).all)}</b></td>)}
            </tr>
          ))}</tbody>
        </table>
      </section>}
    </>
  );
}
