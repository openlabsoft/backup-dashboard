import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { language } from "@/i18n";
import { FIRST_PLACE, placesOf } from "@/lib/places";
import { fileOf, stepText } from "@/lib/steps";
import type { JobView, LogEntry, PcView } from "@/lib/types";
import { ask } from "./ask";
import CardPicker from "./CardPicker";
import { explain } from "./explain";
import period from "./Period.module.css";
import Bubble from "./Bubble";
import { bytes, took } from "./format";
import Icon from "./Icon";
import { nameOf } from "./kinds";
import styles from "./Stats.module.css";

type Unit = "day" | "week" | "month" | "year";
const UNITS: [Unit, string, number, string][] = [["day", "하루별", 30, "최근 30일"], ["week", "주별", 26, "최근 26주"], ["month", "월별", 12, "최근 12개월"], ["year", "연도별", 10, "최근 10년"]]; // how many are shown at once
const UNIT = "backup-stats-unit";
const REASONS = 5; // lines, always, so that nothing below them moves
const TOLD = 3; // reasons in the bubble of one bar
const NONE = "\u00a0";

// One run that counts. A cancelled one does not, as in the calendar. size: what it added to the places it is kept at, added up.
type Run = { job: JobView; at: number; ok: boolean; size: number; ms: number; step: string; message: string };
type Span = { from: number; to: number; runs: Run[] };

// The day a week begins with, where this language is spoken: 0 is Sunday. The same as in Month.tsx.
function firstDay() {
  try {
    const here = new Intl.Locale(language).maximize() as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return ((here.getWeekInfo?.() ?? here.weekInfo)?.firstDay ?? 7) % 7;
  } catch { return 0; }
}
const FIRST = firstDay();

// When the day, week, month or year of `now` began, or one that many before or after it.
function begin(unit: Unit, now: number, away = 0) {
  const d = new Date(now), [y, m, day] = [d.getFullYear(), d.getMonth(), d.getDate()];
  if (unit === "day") return new Date(y, m, day + away).getTime();
  if (unit === "week") return new Date(y, m, day - ((d.getDay() - FIRST + 7) % 7) + away * 7).getTime();
  return (unit === "month" ? new Date(y, m + away, 1) : new Date(y + away, 0, 1)).getTime();
}

const say = (at: number, how: Intl.DateTimeFormatOptions) => new Date(at).toLocaleDateString(language, how);
const between = (from: number, to: number, how: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(language, how).formatRange(from, to - 1);
const whole = (unit: Unit, { from, to }: Span, now: number) => (unit === "day" ? say(from, { year: "numeric", month: "long", day: "numeric", weekday: "short" }) : unit === "week" ? between(from, Math.min(to, now + 1), { year: "numeric", month: "long", day: "numeric" }) : unit === "month" ? say(from, { year: "numeric", month: "long" }) : say(from, { year: "numeric" }));
const short = (unit: Unit, { from }: Span) => (unit === "day" || unit === "week" ? say(from, { month: "short", day: "numeric" }) : unit === "month" ? say(from, { month: "short" }) : say(from, { year: "numeric" }));
const EVERY: Record<Unit, number> = { day: 5, week: 4, month: 1, year: 1 }; // which ones have their name under them, counted from the newest, when there is room for it

// A backup that is kept equal to the original is one folder. Every run tells how big all of it is, but only what it grew by is new.
const isSync = (job: JobView, e: LogEntry) => job.method === "sync" && !fileOf(e.message);
function runsOf(job: JobView, log: LogEntry[]): Run[] {
  let before = 0;
  return [...log].reverse().flatMap((e): Run[] => {
    if (e.cancelled) return [];
    let size = e.ok ? e.size ?? 0 : 0;
    // A measured zero resets the baseline. Failed and unmeasured runs do not.
    if (e.ok && e.size !== undefined && isSync(job, e)) [size, before] = [Math.max(0, size - before), size];
    const places = e.names ? Object.keys(e.names).length || placesOf(job).length : 1;
    return [{ job, at: Date.parse(e.at), ok: e.ok, size: size * places, ms: e.durationMs, step: stepText(e), message: e.message }];
  });
}

// What the backups that are still there take, at every place: counted as on the backup card, see Eggs.tsx. sure: false when the size of one of them was not written down, or a place cannot be looked at.
function taken(job: JobView, log: LogEntry[]): { size: number; sure: boolean } {
  const sync = job.method === "sync";
  const good = log.filter((e, i) => e.ok && (sync ? e.size !== undefined : !e.gone && log.findIndex((o) => o.message === e.message) === i));
  let size = 0, sure = true;
  for (const { id } of placesOf(job)) {
    const main = id === FIRST_PLACE;
    const count = (job.counts ? job.counts[id] : main ? job.count : job.saved?.[id]?.count) ?? null;
    const made = sync ? good : good.filter((e) => (e.names ? e.names[id] : main && fileOf(e.message)));
    if (count === null) { sure &&= !made.length; continue; }
    const most = Math.min(sync ? 1 : job.keep, count), kept = made.slice(0, most);
    size += kept.reduce((n, e) => n + (e.size ?? 0), 0);
    sure &&= kept.length === most && kept.every((e) => e.size !== undefined);
  }
  return { size, sure };
}

type Logs = Record<string, { log: LogEntry[]; part?: true }>; // part: only the latest are known, its PC cannot be asked
// Everything each backup did, read anew when one of them ends.
function useLogs(jobs: JobView[]) {
  const [logs, setLogs] = useState<Logs | null>(null);
  const newest = jobs.map((job) => `${job.id} ${job.log[0]?.at ?? ""}`).join();
  const now = useRef(jobs);
  useEffect(() => { now.current = jobs; });
  useEffect(() => {
    let left = false;
    void Promise.all(now.current.map((job) => ask<{ log: LogEntry[] }>(`/api/jobs/${job.id}/log`).then(({ log }) => [job.id, { log }] as const, () => [job.id, { log: job.log, part: true as const }] as const))).then((all) => { if (!left) setLogs(Object.fromEntries(all)); });
    return () => { left = true; };
  }, [newest]);
  return logs;
}

// The current week ends on screen at today, not at the next weekend.
function labelsFor(unit: Unit, spans: Span[], now: number) {
  const start = spans[0].from, end = Math.min(now, spans[spans.length - 1].to - 1);
  const year = new Date(start).getFullYear(), same = year === new Date(end).getFullYear();
  const dates: Intl.DateTimeFormatOptions = unit === "year" ? {} : {
    month: language === "ko" ? "long" : "short",
    day: unit === "month" ? undefined : "numeric",
  };
  const currentWeeks = unit === "week" && same && year === new Date(now).getFullYear();
  const left = say(start, { ...dates, year: currentWeeks ? undefined : "numeric" });
  const right = say(end, { ...dates, year: currentWeeks || (language === "ko" && same && unit !== "year") ? undefined : "numeric" });
  return spans.map((span, i) => i === 0 ? left : i === spans.length - 1 ? right : short(unit, span));
}

// Reserve both endpoints first. Only the inner ticks are optional.
function useTicks(labels: string[], every: number) {
  const names = useRef<HTMLDivElement>(null), ruler = useRef<HTMLDivElement>(null);
  const [ticks, setTicks] = useState<number[]>([]);
  const key = labels.join("\n");
  useLayoutEffect(() => {
    const line = names.current!, measure = ruler.current!;
    const look = () => {
      const widths = Array.from(measure.children, (node) => node.getBoundingClientRect().width);
      const last = widths.length - 1, step = line.clientWidth / widths.length;
      let edge = line.clientWidth - widths[last];
      const inner = [];
      for (let i = last - every; i > 0; i -= every) {
        const x = (i + 0.5) * step, half = widths[i] / 2;
        if (x - half < widths[0] + 8 || x + half > edge - 8) continue;
        inner.push(i);
        edge = x - half;
      }
      setTicks(inner);
    };
    look();
    const seen = new ResizeObserver(look);
    seen.observe(line);
    seen.observe(measure);
    return () => seen.disconnect();
  }, [key, every]);
  return { names, ruler, ticks };
}

const add = (runs: Run[]) => {
  const ok = runs.filter((r) => r.ok), timed = ok.filter((r) => r.ms > 0);
  return { n: runs.length, ok: ok.length, bad: runs.length - ok.length, size: runs.reduce((n, r) => n + r.size, 0), ms: timed.length ? timed.reduce((n, r) => n + r.ms, 0) / timed.length : 0 };
};
const no = (n: number) => n.toLocaleString(language); // 1,662
// Never 100% with a failure in it.
const rate = ({ n, ok }: { n: number; ok: number }) => (n ? `${ok === n ? 100 : Math.min(99.9, Math.floor((ok / n) * 1000) / 10).toLocaleString(language)}%` : NONE);
const reasons = (runs: Run[]) => [...Map.groupBy(runs.filter((r) => !r.ok), (r) => `${r.step}\n${r.message}`)].map(([key, its]) => ({ key, step: its[0].step, message: its[0].message, n: its.length })).sort((a, b) => b.n - a.n);

const Why = ({ step, message }: { step: string; message: string }) => <>{step && <em>{step}에서 멈춤 </em>}{message}</>;

// The top of a scale: the next round number, of which the half is round too.
const round = (most: number, steps: number[]) => { let by = 1; for (;; by *= 10) for (const step of steps) if (step * by >= most) return step * by; };
const topCount = (most: number) => round(most, [2, 4, 6, 8, 10]);
function topBytes(most: number) {
  let by = 1;
  while (most / by > 1000 && by < 1024 ** 4) by *= 1024;
  return round(Math.max(1, most / by), [1, 2, 4, 6, 8, 10]) * by;
}
const MINUTE = 60_000, HOUR = 60 * MINUTE;
const TIMES = [10_000, 20_000, 40_000, MINUTE, 2 * MINUTE, 4 * MINUTE, 10 * MINUTE, 20 * MINUTE, 40 * MINUTE, HOUR, 2 * HOUR, 4 * HOUR, 8 * HOUR, 12 * HOUR, 24 * HOUR, 48 * HOUR];
const topTime = (most: number) => TIMES.find((t) => t >= most) ?? Math.ceil(most / (48 * HOUR)) * 48 * HOUR;
const inUnit = (n: number, unit: string) => new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 1 }).format(n);
const roughly = (ms: number) => (ms < MINUTE ? inUnit(ms / 1000, "second") : ms < HOUR ? inUnit(ms / MINUTE, "minute") : inUnit(ms / HOUR, "hour"));

// Failed requests fall back to the short log already on the card.
function Partial({ jobs, pcOf }: { jobs: JobView[]; pcOf?: (job: JobView) => string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState<"hover" | "pinned" | null>(null);
  return (
    <div ref={frame} onPointerLeave={() => setShow((was) => was === "hover" ? null : was)}>
      <button type="button" className={styles.dot} aria-label="전체 기록 조회 불가" aria-expanded={!!show}
        onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setShow("hover"); }} onBlur={() => setShow(null)}
        onPointerEnter={(e) => { if (e.pointerType === "mouse") setShow((was) => was ?? "hover"); }}
        onClick={() => setShow(show === "pinned" ? null : "pinned")} />
      {show && <Bubble frame={frame} onClose={() => setShow(null)}>
        <b>전체 기록 조회 불가 (최근 기록만 포함)</b>
        <ul className={styles.missing}>{jobs.map((job) => <li key={job.id}>{nameOf(job)}{pcOf && <small> [{pcOf(job)}]</small>}</li>)}</ul>
      </Bubble>}
    </div>
  );
}

// One tile at the top.
const Tile = ({ name, big, small }: { name: string; big: string; small: React.ReactNode }) => <div><dt>{name}</dt><dd><b>{big}</b><small>{small}</small></dd></div>;

export default function Stats({ jobs, pcOf, label }: { list: PcView[]; jobs: JobView[]; pcOf?: (job: JobView) => string; label: string }) {
  const [now, setNow] = useState(Date.now);
  const [unit, setUnit] = useState<Unit>(() => { try { return UNITS.find(([id]) => id === localStorage.getItem(UNIT))?.[0] ?? "day"; } catch { return "day"; } });
  const [away, setAway] = useState(0); // pages back from now
  const [of, setOf] = useState(""); // one backup card, or all
  const [over, setOver] = useState<number | null>(null); // the span the pointer is on
  const [open, setOpen] = useState<{ row: string; at: number } | null>(null); // the bar that was pressed
  const frame = useRef<HTMLDivElement>(null);
  const previous = useRef({ away, unit, of });
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { away, unit, of };
    if (away === last.away || unit !== last.unit || of !== last.of || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const offset = (away > last.away ? 20 : -20) * (document.dir === "rtl" ? -1 : 1);
    const animations = Array.from(frame.current!.querySelectorAll(`.${styles.plot}, .${styles.names}`), (node) =>
      node.animate([{ transform: `translateX(${offset}px)`, opacity: 0.35 }, { transform: "translateX(0)", opacity: 1 }],
        { duration: 260, easing: "cubic-bezier(.22,.68,.3,1)" }));
    return () => animations.forEach((animation) => animation.cancel());
  }, [away, unit, of]);
  const logs = useLogs(jobs);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const one = jobs.find((job) => job.id === of);
  const seen = one ? [one] : jobs;
  const logOf = (job: JobView) => logs?.[job.id]?.log ?? job.log;
  const all = seen.flatMap((job) => runsOf(job, logOf(job)));
  const [, , many, latest] = UNITS.find(([id]) => id === unit)!;
  const spans: Span[] = Array.from({ length: many }, (_, i) => {
    const back = i - many + 1 - away * many, from = begin(unit, now, back), to = begin(unit, now, back + 1);
    return { from, to, runs: all.filter((r) => r.at >= from && r.at < to) };
  });
  const sums = spans.map((s) => add(s.runs));
  const here = spans.flatMap((s) => s.runs);
  const first = all.reduce((n, r) => Math.min(n, r.at), Infinity);
  const earliest = first >= spans[0].from;
  const labels = labelsFor(unit, spans, now);
  const { names, ruler, ticks } = useTicks(labels, EVERY[unit]);
  const range = `${labels[0]} – ${labels[many - 1]}`;
  const since = (u: Unit) => add(all.filter((r) => r.at >= begin(u, now)));
  const room = seen.map((job) => taken(job, logOf(job))).reduce((a, b) => ({ size: a.size + b.size, sure: a.sure && b.sure }), { size: 0, sure: true });
  const partial = seen.filter((job) => logs?.[job.id]?.part);
  const why = reasons(here);
  const cards = seen.map((job) => ({ job, sum: add(here.filter((r) => r.job === job)), room: taken(job, logOf(job)) })).sort((a, b) => b.sum.bad / (b.sum.n || 1) - a.sum.bad / (a.sum.n || 1) || b.sum.bad - a.sum.bad || b.sum.n - a.sum.n);

  const go = (to: number) => { setOpen(null); setOver(null); setAway(to); };
  const turn = (next: Unit) => { go(0); setUnit(next); try { localStorage.setItem(UNIT, next); } catch { /* until the page closes */ } };
  const told = open && { span: spans[open.at], sum: sums[open.at], why: reasons(spans[open.at].runs) };
  const most = { count: topCount(Math.max(...sums.map((s) => s.n))), size: topBytes(Math.max(...sums.map((s) => s.size))), time: topTime(Math.max(...sums.map((s) => s.ms))) };
  const timed = sums.flatMap(({ ms }, i) => (ms ? [{ x: ((i + 0.5) / many) * 100, y: 100 - (ms / most.time) * 100 }] : []));

  const any = (row: "count" | "size" | "time") => sums.some((s) => (row === "count" ? s.n : row === "size" ? s.size : s.ms)); // without anything drawn there is no scale
  const chart = (row: "count" | "size" | "time", title: string, top: number, name: (n: number) => string, tells: (i: number) => string, drawn: (i: number) => React.ReactNode, behind?: React.ReactNode) => (
    <figure className={styles.chart} data-row={row}>
      <figcaption className={styles.title}><b>{title}</b>{row === "count" && <span className={styles.legend}><i className={styles.ok} /><span>성공</span><i className={styles.failed} /><span>실패</span></span>}<output>{over === null ? NONE : <><span>{whole(unit, spans[over], now)}</span><strong>{tells(over)}</strong></>}</output></figcaption>
      <div className={styles.scale} aria-hidden="true">{[top, top / 2, 0].map((n) => <span key={n}>{!n ? "0" : any(row) ? name(n) : NONE}</span>)}</div>
      <div className={styles.plot}>
        {behind}
        {spans.map((span, i) => (
          <button key={span.from} type="button" className={styles.bar} data-over={over === i || undefined} aria-label={`${whole(unit, span, now)}: ${tells(i)}`} aria-expanded={open?.row === row && open.at === i}
            onPointerEnter={() => setOver(i)} onPointerLeave={() => setOver(null)} onFocus={() => setOver(i)} onBlur={() => setOver(null)}
            onClick={() => setOpen(open?.row === row && open.at === i ? null : { row, at: i })}>{drawn(i)}</button>
        ))}
      </div>
      <div ref={row === "count" ? names : undefined} className={styles.names} aria-hidden="true">{spans.map((span, i) => <span key={span.from}>{(i === 0 || i === many - 1 || ticks.includes(i)) && <i>{labels[i]}</i>}</span>)}</div>
    </figure>
  );
  const tile = (name: string, sum: ReturnType<typeof add>) => <Tile name={name} big={`${no(sum.n)}번`} small={sum.n ? <><span>{`성공률 ${rate(sum)}`}</span>{sum.bad > 0 && <span>{`실패 ${no(sum.bad)}`}</span>}</> : NONE} />;

  return (
    <section className={styles.stats} aria-label={label} aria-busy={!logs}>
      <div className={styles.box}>
        <header className={styles.pick}>
          <CardPicker cards={jobs.map((job) => ({ id: job.id, name: nameOf(job), pc: job.pc, pcName: pcOf?.(job) }))} empty="전체 백업 카드" value={one?.id ?? ""} onPick={(id) => { go(0); setOf(id); }} />
          {partial.length > 0 && <Partial key={one?.id ?? ""} jobs={partial} pcOf={pcOf} />}
        </header>
        <dl className={styles.tiles}>
          {tile("이번 주", since("week"))}
          {tile("이번 달", since("month"))}
          {tile("올해", since("year"))}
          <Tile name="지금 차지하는 용량" big={room.size ? bytes(room.size) : NONE} small={room.sure ? NONE : "일부 용량 미확인"} />
          <Tile name="지금까지 백업한 용량" big={all.some((r) => r.size) ? bytes(all.reduce((n, r) => n + r.size, 0)) : NONE} small={NONE} />
        </dl>
      </div>
      <div ref={frame} className={`${styles.box} ${styles.charts}`}>
        <header className={styles.band}>
          <div className={period.units} role="group" aria-label="기간 단위">
            {UNITS.map(([id, name]) => <button key={id} type="button" aria-pressed={unit === id} onClick={() => turn(id)}>{name}</button>)}
          </div>
          <div className={`${period.move} ${styles.move}`}>
            <button type="button" aria-label="이전 기간" title={earliest ? undefined : "이전 기간"} onClick={(e) => earliest ? explain(e.currentTarget, "기록 없음") : go(away + 1)}>‹</button>
            <button type="button" title={away ? latest : undefined} onClick={(e) => away ? go(0) : explain(e.currentTarget, "최신 기간 표시 중")}>
              <span>{labels[0]} – </span><span>{labels[many - 1]}</span>
              {away > 0 && <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m8 4-5 5 5 5M3 9h12a6 6 0 0 1 0 12h-4" /></svg>}
            </button>
            <button type="button" aria-label="다음 기간" title={away ? "다음 기간" : undefined} onClick={(e) => away ? go(away - 1) : explain(e.currentTarget, "기록 없음")}>›</button>
          </div>
        </header>
        <div ref={ruler} className={styles.ruler} aria-hidden="true">{spans.map((span, i) => <i key={span.from}>{labels[i]}</i>)}</div>
        {chart("count", "백업한 횟수", most.count, no, (i) => `성공 ${no(sums[i].ok)}, 실패 ${no(sums[i].bad)}`, (i) => <>
          {sums[i].bad > 0 && <i className={styles.failed} style={{ height: `${(sums[i].bad / most.count) * 100}%` }} />}
          {sums[i].ok > 0 && <i className={styles.ok} style={{ height: `${(sums[i].ok / most.count) * 100}%` }} />}
        </>)}
        {chart("size", "백업한 용량", most.size, bytes, (i) => bytes(sums[i].size), (i) => sums[i].size > 0 && <i className={styles.size} style={{ height: `${(sums[i].size / most.size) * 100}%` }} />)}
        {chart("time", "평균 걸린 시간", most.time, roughly, (i) => (sums[i].ms ? took(sums[i].ms) : NONE), (i) => sums[i].ms > 0 && <em style={{ bottom: `${(sums[i].ms / most.time) * 100}%` }} />,
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points={timed.map(({ x, y }) => `${x},${y}`).join(" ")} /></svg>)}
      </div>

        <section className={`${styles.box} ${styles.cards}`}>
          <h3 className={styles.title}><b>백업 카드별</b><small>{range}</small></h3>
          <div className={styles.wide}><table>
            <colgroup><col style={{ width: "28%" }} /><col /><col /><col style={{ width: "10%" }} /><col style={{ width: "8%" }} /><col /><col /><col style={{ width: "14%" }} /></colgroup>
            <thead><tr><th>백업 카드</th><th>백업한 횟수</th><th>실패한 횟수</th><th colSpan={2}>성공률</th><th>평균 걸린 시간</th><th>백업한 용량</th><th>지금 차지하는 용량</th></tr></thead>
            <tbody>{cards.map(({ job, sum, room }) => (
              <tr key={job.id} data-kind={job.type}>
                <th scope="row"><span><span><Icon type={job.type} /></span><b>{nameOf(job)}{pcOf && <small>{pcOf(job)}</small>}</b></span></th>
                <td>{sum.n ? no(sum.n) : NONE}</td><td data-bad={sum.bad > 0 || undefined}>{sum.n ? no(sum.bad) : NONE}</td>
                <td className={styles.share}><span data-none={!sum.n || undefined}><i style={{ width: `${sum.n ? (sum.ok / sum.n) * 100 : 0}%` }} /></span></td><td>{rate(sum)}</td>
                <td>{sum.ms ? took(sum.ms) : NONE}</td><td>{sum.size ? bytes(sum.size) : NONE}</td><td>{room.size ? (room.sure ? bytes(room.size) : `${bytes(room.size)} 이상`) : NONE}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
        <section className={styles.box}>
          <h3 className={styles.title}><b>실패 이유</b><small>{range}</small><span className={styles.rest}>{why.length > REASONS ? `외 ${no(why.length - REASONS)}개` : NONE}</span></h3>
          <ol className={styles.why} style={{ minHeight: 12 + REASONS * 34 }}>{why.slice(0, REASONS).map((w) => <li key={w.key}><b>{`${no(w.n)}번`}</b><p title={w.message}><Why {...w} /></p></li>)}</ol>
        </section>

      {told && open && <Bubble key={`${open.row} ${told.span.from}`} frame={frame} onClose={() => setOpen(null)}>
        <div className={styles.told}>
          <h3>{whole(unit, told.span, now)}</h3>
          <dl>
            <dt>백업한 횟수</dt><dd>{`${no(told.sum.n)}번`}</dd>
            <dt>성공</dt><dd>{`${no(told.sum.ok)}번`}</dd>
            <dt>실패</dt><dd data-bad={told.sum.bad > 0 || undefined}>{`${no(told.sum.bad)}번`}</dd>
            <dt>백업한 용량</dt><dd>{told.sum.size ? bytes(told.sum.size) : NONE}</dd>
            <dt>평균 걸린 시간</dt><dd>{told.sum.ms ? took(told.sum.ms) : NONE}</dd>
          </dl>
          {told.why.length > 0 && <><h4>실패 이유</h4><ul>{told.why.slice(0, TOLD).map((w) => <li key={w.key}><b>{`${no(w.n)}번`}</b><span><Why {...w} /></span></li>)}</ul></>}
          {told.why.length > TOLD && <p>{`외 ${no(told.why.length - TOLD)}개`}</p>}
        </div>
      </Bubble>}
    </section>
  );
}
