import { type CSSProperties, useEffect, useRef, useState } from "react";
import { language } from "@/i18n";
import type { JobView, LogEntry } from "@/lib/types";
import { ask } from "./ask";
import Bubble from "./Bubble";
import { took } from "./format";
import { About } from "./Going";
import look from "./Going.module.css";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { Line } from "./Log";
import styles from "./Month.module.css";
import { turns } from "./turns";

const FIT = 4; // backups in a day, always room for them
const WEEKS = 6; // always, so that the page keeps its height from month to month

type State = "ok" | "failed" | "running" | "queued" | "next";
type One = { key: string; job: JobView; at: number; state: State; entry?: LogEntry };
const MARK: Record<State, string> = { ok: "✓", failed: "!", running: "", queued: "", next: "" };
const WORD: Record<State, string> = { ok: "완료", failed: "실패", running: "백업 중", queued: "차례 기다림", next: "예정" };

const hour = (at: number) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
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
  const [logs, setLogs] = useState<Record<string, LogEntry[]>>({});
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

function Told({ one: { job, at, state, entry }, pc, onShow }: { one: One; pc?: string; onShow: () => void }) {
  if (state === "running" || state === "queued") return <About job={job} pc={pc} onShow={onShow} />;
  const plan: [string, string][] = [["예정 시각", new Date(at).toLocaleString(language, { month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })], ["지난번 걸린 시간", job.durationMs ? took(job.durationMs) : "\u00a0"]];
  return (
    <div className={look.about} data-kind={job.type}>
      <header><span><Icon type={job.type} /></span><b>{nameOf(job)}</b>{pc && <small>{pc}</small>}</header>
      {entry ? <Line job={job} entry={entry} /> : <dl>{plan.map(([name, value]) => <div key={name} className={look.pair}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      <footer><button type="button" className={look.first} onClick={onShow}><Sign of="open" />백업 카드로 이동</button></footer>
    </div>
  );
}

// A month as in a calendar: what was backed up is filled, what is to come has only an edge.
export default function Month({ jobs, pcOf, onShow }: { jobs: JobView[]; pcOf?: (job: JobView) => string; onShow: (job: JobView) => void }) {
  const [now, setNow] = useState(Date.now);
  const [away, setAway] = useState(0); // months from this one
  const [open, setOpen] = useState<{ day?: string; key?: string } | null>(null); // a day of which all are told, or one backup, or one that was chosen of such a day
  const frame = useRef<HTMLDivElement>(null);
  const logs = useLogs(jobs);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const today = new Date(now);
  const month = new Date(today.getFullYear(), today.getMonth() + away, 1);
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - ((month.getDay() - FIRST + 7) % 7));
  const days = Array.from({ length: WEEKS * 7 }, (_, n) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + n));
  const end = new Date(days[days.length - 1]).setHours(23, 59, 59, 999);
  const all: One[] = jobs.flatMap((job): One[] => [
    ...(logs[job.id] ?? job.log).filter((e) => !e.cancelled).map((entry): One => ({ key: `${job.id} ${entry.at}`, job, at: Date.parse(entry.at), state: entry.ok ? "ok" : "failed", entry })),
    ...turns(job, now, end).map(({ at, state }): One => ({ key: `${job.id} ${state === "next" ? at : state}`, job, at, state })),
  ]).filter(({ at }) => at >= start.getTime() && at <= end).sort((a, b) => a.at - b.at);
  const by = Map.groupBy(all, (one) => dayOf(one.at));
  const here = all.filter(({ at }) => new Date(at).getMonth() === month.getMonth());
  const sums = ([["ok", "완료"], ["failed", "실패"], ["next", "예정"]] as const).map(([state, word]) => ({ state, word, n: here.filter((one) => one.state === state).length }));
  const told = open?.key ? all.find((one) => one.key === open.key) : undefined;
  const listed = open?.day && !told ? by.get(open.day) : undefined;
  const go = (to: number) => { setOpen(null); setAway(to); };
  const label = (one: One) => [hour(one.at), nameOf(one.job), pcOf?.(one.job), WORD[one.state]].filter(Boolean).join(" ");
  const chip = (one: One) => <><i aria-hidden="true"><Icon type={one.job.type} /></i><time>{hour(one.at)}</time><span>{nameOf(one.job)}</span><em aria-hidden="true">{MARK[one.state]}</em></>;
  return (
    <section className={styles.month} aria-labelledby="month-title" data-month>
      <header className={styles.band}>
        <div className={styles.move}>
          <button type="button" aria-label="이전 달" title="이전 달" onClick={() => go(away - 1)}>‹</button>
          <button type="button" disabled={!away} onClick={() => go(0)}>오늘</button>
          <button type="button" aria-label="다음 달" title="다음 달" onClick={() => go(away + 1)}>›</button>
        </div>
        <h2 id="month-title">{month.toLocaleDateString(language, { year: "numeric", month: "long" })}</h2>
        <ul>{sums.map(({ state, word, n }) => <li key={state}><i className={styles[state]} />{word}<b>{n}</b></li>)}</ul>
      </header>
      <div className={styles.names} aria-hidden="true">{days.slice(0, 7).map((day) => <span key={day.getDay()} data-day={day.getDay()}>{day.toLocaleDateString(language, { weekday: "short" })}</span>)}</div>
      <div ref={frame} className={styles.days} style={{ "--fit": FIT } as CSSProperties}>
        {days.map((day) => {
          const id = dayOf(day), list = by.get(id) ?? [], cut = list.length > FIT ? FIT - 1 : FIT;
          return (
            <div key={id} role="group" aria-label={day.toLocaleDateString(language, { month: "long", day: "numeric", weekday: "long" })} className={styles.day} data-day={day.getDay()} data-other={day.getMonth() !== month.getMonth() || undefined} data-today={id === dayOf(now) || undefined}>
              <p><b>{day.getDate()}</b></p>
              {list.slice(0, cut).map((one) => (
                <button key={one.key} type="button" data-kind={one.job.type} className={`${styles.one} ${styles[one.state]}`} title={label(one)} aria-label={label(one)} aria-expanded={!open?.day && open?.key === one.key} onClick={() => setOpen(!open?.day && open?.key === one.key ? null : { key: one.key })}>{chip(one)}</button>
              ))}
              {list.length > cut && <button type="button" className={styles.rest} aria-expanded={open?.day === id} onClick={() => setOpen(open?.day === id ? null : { day: id })}>외 {list.length - cut}개</button>}
            </div>
          );
        })}
      </div>
      {listed && <Bubble key={open?.day} frame={frame} onClose={() => setOpen(null)}>
        <div className={styles.whole}>
          <h3>{new Date(listed[0].at).toLocaleDateString(language, { month: "long", day: "numeric", weekday: "long" })}<small>{`${listed.length}개`}</small></h3>
          <div>{listed.map((one) => <button key={one.key} type="button" data-kind={one.job.type} className={`${styles.one} ${styles[one.state]}`} title={label(one)} onClick={() => setOpen({ ...open, key: one.key })}>{chip(one)}</button>)}</div>
        </div>
      </Bubble>}
      {told && <Bubble key={told.key} frame={frame} onClose={() => setOpen(null)}><Told one={told} pc={pcOf?.(told.job)} onShow={() => { setOpen(null); onShow(told.job); }} /></Bubble>}
    </section>
  );
}
