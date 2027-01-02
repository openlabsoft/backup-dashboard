import { useCalendar } from "./calendar-clock";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { language, tr } from "@/i18n";
import type { Page } from "@/lib/pages";
import { reasonsOf, STATS_ROWS, type CardSums, type Room, type Statistics, statisticsOf } from "@/lib/plan-sums";
import type { Stored } from "@/lib/stored-log";
import { joinSum, noSum, runningStart, type Sum, type Why as Reason } from "@/lib/run-sums";
import type { JobView, PcView } from "@/lib/types";
import CardPicker from "./CardPicker";
import { explain } from "./explain";
import period from "./Period.module.css";
import Bubble from "./Bubble";
import { bytes, took } from "./format";
import Icon from "./Icon";
import { nameOf } from "./kinds";
import { everyPage, query } from "./paged";
import PageNumbers from "./PageNumbers";
import { rowsOf, type Sort } from "./both";
import { askAll, type Crowd, heldCard, useHold, useVirtual } from "./virtual-line";
import { byPc, fromAll } from "./plan-pages";
import { Rate, useRates } from "./Rate";
import styles from "./Stats.module.css";

type Unit = "day" | "week" | "month" | "year";
const UNITS: [Unit, string, number, string][] = [["day", "하루별", 30, "최근 30일"], ["week", "주별", 26, "최근 26주"], ["month", "월별", 12, "최근 12개월"], ["year", "연도별", 10, "최근 10년"]]; // how many are shown at once
const UNIT = "backup-stats-unit";
const REASONS = 10;
const TOLD = 3; // reasons in the bubble of one bar
const NONE = "\u00a0";

type Span = { from: number; to: number };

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

const join = (all: Sum[]) => all.reduce((a, b) => joinSum(a, b), noSum());
const byMost = (all: Reason[]) => [...Map.groupBy(all, (one) => one.key).values()].map((its) => ({ ...its[0], n: its.reduce((n, one) => n + one.n, 0) })).sort((a, b) => b.n - a.n);
// Those of a PC with more in the next answer go on after its last one: no further than that.
const least = <T,>(pages: Page<T>[], idOf: (one: T) => string): Page<T> => {
  const items = pages.flatMap((one) => one.items), next = pages.flatMap((one) => one.next ?? []).sort((a, b) => (a < b ? -1 : 1))[0];
  return { items: next === undefined ? items : items.filter((one) => idOf(one) <= next), total: 0, next };
};
const readWhy = async (jobs: JobView[], from: number, to: number, of?: string, crowd?: Crowd) => {
  // The same reason can be there on several PCs.
  const all: Reason[] = [];
  await everyPage<Reason>(async (after) => { const page = least(await fromAll<Page<Reason>>(jobs, `/api/jobs/statistics/reasons${query({ from, to, of, after })}`, () => reasonsOf(from, to), { after }, [], [], crowd), (one) => one.key); all.push(...page.items); return page; }, (one) => one.key);
  return byMost(all);
};

// What is asked for: where the days or weeks begin that are drawn, and since when each tile at the top counts. unit, away, of: what is drawn of it.
type Wanted = { unit: Unit; away: number; of?: string; edges: number[]; since: number[] };
// outSince: from when on it is known what was deleted, where that is not always; without: how many PCs do not tell it, as they have an older version or cannot be asked.
// stored, storedSince, storedWithout: the same of what lay in the permanent stores.
type Known = { stored: (Stored | null)[]; storedSince?: number; storedWithout: number; outSince?: number; without: number; of: Wanted; spans: Sum[]; since: Sum[]; first: number; size: number; room: Room; why: Reason[]; ordered: JobView[]; part: JobView[]; crowd?: Crowd; groups: Sort<Did>[]; keys: Map<string, Did> };
// The table: the ones that fail the most stand first. Of the virtual cards only is known how many did as much.
type Did = { n: number; bad: number };
type Told = Statistics & { groups?: [n: number, bad: number, many: number][]; away?: { total: number; items: JobView[] } };
const worse = (a: Did, b: Did) => b.bad / (b.n || 1) - a.bad / (a.n || 1) || b.bad - a.bad || b.n - a.n;
async function read(jobs: JobView[], wanted: Wanted, crowd?: Crowd): Promise<Known> {
  const { of, edges, since } = wanted, part: JobView[] = [], rows = "order";
  const all = await fromAll<Told>(jobs, `/api/jobs/statistics${query({ days: edges.join(), since: since.join(), of, rows })}`, () => statisticsOf({ edges, since, rows }), {}, part, [], crowd);
  part.push(...all.flatMap((one) => one.away?.items ?? []));
  const keys = new Map<string, Did>();
  for (const answer of all) {
    for (const [n, bad, ids] of answer.order ?? []) for (const id of ids) keys.set(id, { n, bad });
    for (const { id, sum } of answer.cards.items) keys.set(id, told(sum));
  }
  const ordered = jobs.filter((job) => keys.has(job.id)).sort((left, right) => {
    return worse(keys.get(left.id)!, keys.get(right.id)!);
  });
  const groups = all.flatMap((one) => one.groups ?? []).map(([n, bad, many]) => ({ key: { n, bad }, many }));
  const told1 = all.flatMap((one) => one.outSince || []), told2 = all.flatMap((one) => one.storedSince || []);
  return {
    stored: edges.slice(1).map((_, i) => all.flatMap((one) => one.stored?.[i] ?? []).reduce<Stored | null>((a, b) => ({ n: (a?.n ?? 0) + b.n, size: (a?.size ?? 0) + b.size, sure: (a?.sure ?? true) && b.sure }), null)),
    storedSince: told2.length ? Math.min(...told2) : undefined, storedWithout: all.filter((one) => !one.stored).length,
    outSince: told1.length ? Math.min(...told1) : undefined, without: all.filter((one) => one.outSince === undefined).length,
    of: wanted, part, spans: edges.slice(1).map((_, i) => join(all.map((one) => one.spans[i]))), since: since.map((_, i) => join(all.map((one) => one.since[i]))),
    first: Math.min(...all.map((one) => one.first ?? Infinity)), size: all.reduce((n, one) => n + one.size, 0), room: { size: all.reduce((n, one) => n + one.room.size, 0), sure: all.every((one) => one.room.sure) },
    why: all.some((one) => one.why.next) ? await readWhy(jobs, edges[0], edges[edges.length - 1], of, crowd) : byMost(all.flatMap((one) => one.why.items)),
    ordered, crowd, groups, keys,
  };
}
// Read anew when a backup ends. What was known before stays until then.
function useStatistics(jobs: JobView[], wanted: Wanted, crowd?: Crowd) {
  const [known, setKnown] = useState<Known | null>(null);
  const newest = useMemo(() => JSON.stringify(jobs.map((job) => [job.id, job.log[0]?.at, job.count, job.counts, job.keep])), [jobs]);
  const key = JSON.stringify([wanted, crowd?.key]) + newest;
  const now = useRef({ jobs, wanted, crowd });
  useEffect(() => { now.current = { jobs, wanted, crowd }; });
  useEffect(() => {
    let left = false;
    void read(now.current.jobs, now.current.wanted, now.current.crowd).then((its) => { if (!left) setKnown(its); });
    return () => { left = true; };
  }, [key]);
  return known;
}

function useCardPage(known: Known | null, page: number) {
  const [shown, setShown] = useState<{ job: JobView; sum: ReturnType<typeof told>; room: Room }[]>([]);
  useEffect(() => {
    if (!known) return;
    let left = false;
    const { edges, of } = known.of, places = rowsOf(known.ordered, (job) => known.keys.get(job.id)!, known.groups, worse, (page - 1) * STATS_ROWS, STATS_ROWS), jobs = places.filter((one) => typeof one !== "number");
    const far = places.filter((one) => typeof one === "number"), begin = far[0] ?? 0;
    const requests = [...byPc(jobs).values()].map(async (group) => {
      const rows = group.map((job) => job.id).join(",");
      const url = `/api/jobs/statistics${query({ days: edges.join(), rows, of })}`;
      const [answer] = await fromAll<Statistics>(group, url, () => statisticsOf({ edges, since: [], rows }));
      return answer.cards.items;
    });
    const others = far.length ? askAll<Statistics>(`/api/jobs/statistics${query({ days: edges.join(), at: begin, take: far.length })}`, known.crowd!).then(({ cards }) => cards.items) : Promise.resolve([]);
    void Promise.all([others, ...requests]).then(([virtual, ...answers]) => {
      if (left) return;
      const byId = new Map<string, CardSums>(answers.flat().map((card) => [card.id, card] as const));
      setShown(places.flatMap((one) => {
        const card = typeof one === "number" ? virtual[one - begin] : byId.get(one.id), job = typeof one === "number" ? card && heldCard(card.id) : one;
        return card && job ? [{ job, sum: told(card.sum), room: card.room }] : [];
      }));
    }, () => {});
    return () => { left = true; };
  }, [known, page]);
  return shown;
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

// The numbers on the bars. Too many for the room are written a little smaller, and if that is not enough only every second one, third one and so on, counted from the newest.
const SIZES = [0.72, 0.66, 0.6]; // rem
const APART = 3; // px
const THICK: [number, number] = [0.78, 64]; // the bars of what was deleted, with its size in them
type Number = { shift: number; inside: boolean | "up"; off?: boolean; lone?: boolean };
// texts: of each bar, none for one without a value. high: how much of the plot the part has that the first text goes into.
// thick: how wide such a bar is, as a share of its room and at most in px. The first text then goes into it lying or else standing, and only where neither fits above the second one, if the bars beside it leave room for that (else lone: a press on the bar tells it).
function useNumbers(texts: string[][], high?: number[], thick?: [share: number, most: number]) {
  const plot = useRef<HTMLDivElement>(null), ruler = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ key: string; size: number; at: (Number | undefined)[] }>();
  const key = JSON.stringify([texts, high, thick]);
  useLayoutEffect(() => {
    const box = plot.current!, measure = ruler.current!, [texts, high, thick] = JSON.parse(key) as [string[][], number[] | null, [number, number] | null];
    const look = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize), room = box.clientWidth, slot = room / texts.length;
      const wide = Array.from(measure.children, (one) => Array.from(one.children, (text) => text.getBoundingClientRect().width / SIZES[0]));
      const some = texts.flatMap((its, i) => (its.length ? [i] : [])).reverse();
      const lay = (size: number, step: number) => {
        const at: (Number | undefined)[] = texts.map(() => undefined);
        let edge = Infinity, fits = true, cramped = 0;
        const line = size * rem * 1.25, bar = thick ? Math.min(slot * thick[0], thick[1]) : 0;
        const within = (i: number) => {
          const its = wide[i][0] * size, tall = high![i] * box.clientHeight;
          return !texts[i][0] ? false : its + 6 <= bar && line + 6 <= tall ? true : line + 2 <= bar && its + 9 <= tall && "up";
        };
        some.forEach((i, n) => {
          const held = !!thick && within(i), lone = !!thick && !held && wide[i][0] * size > slot;
          if (thick && !held && texts[i][0]) cramped += lone ? 2 : 1;
          if (n % step) { if (held) at[i] = { shift: 0, inside: held, off: true }; return; }
          const width = (held || lone ? wide[i][1] : Math.max(...wide[i])) * size, middle = (i + 0.5) * slot;
          // Those at the ends stay beside the scale and in the box.
          const x = Math.max(width / 2 - 3, Math.min(middle, room + 9 - width / 2));
          if (x + width / 2 + APART > edge) fits = false;
          edge = x - width / 2;
          const tall = !thick && !!high && high[i] * box.clientHeight >= size * rem * 1.3 + 5, inside = tall && wide[i][0] * size + 4 <= slot;
          if (tall && !inside) cramped++;
          at[i] = { shift: Math.round((x - middle) * 10) / 10, inside: held || inside, lone };
        });
        return { size, at, fits, cramped };
      };
      const whole = SIZES.map((size) => lay(size, 1)).filter((one) => one.fits);
      let best = whole.find((one) => !one.cramped) ?? (thick ? whole.toSorted((a, b) => a.cramped - b.cramped)[0] : whole[0]);
      for (let step = 2; !best; step++) { const one = lay(SIZES[SIZES.length - 1], step); if (one.fits) best = one; }
      setPlaced({ key, size: best.size, at: best.at });
    };
    look();
    const seen = new ResizeObserver(look);
    seen.observe(box);
    seen.observe(measure);
    return () => seen.disconnect();
  }, [key]);
  const now = placed?.key === key ? placed : undefined;
  const text = (i: number, n: number, className: string) => {
    const its = now?.at[i];
    const own = !!thick && !n && !!its?.inside; // in its bar, so nothing beside it can be in the way
    return its && texts[i][n] && (own || (!its.off && (n > 0 || !its.lone))) && <span key={className} className={`${styles.number} ${className}`} data-up={(own && its.inside === "up") || undefined} style={{ fontSize: `${now.size}rem`, ...(!own && its.shift && { insetInlineStart: its.shift }) }}>{texts[i][n]}</span>;
  };
  return { plot, text, inside: (i: number) => !!now?.at[i]?.inside, ruler: <div ref={ruler} className={styles.widths} style={{ fontSize: `${SIZES[0]}rem` }} aria-hidden="true">{texts.map((its, i) => <span key={i}>{its.map((one, n) => <span key={n} className={styles.number}>{one}</span>)}</span>)}</div> };
}

const told = (sum: Sum) => ({ ...sum, bad: sum.n - sum.ok, ms: sum.timed ? sum.ms / sum.timed : 0 }); // ms: on average
const no = (n: number) => n.toLocaleString(language); // 1,662
const compact = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
const few = (n: number) => (n < (/^(ko|ja|zh)/.test(language) ? 10_000 : 1000) ? no(n) : compact.format(n)); // 26만, 120K
const manyText = (n: number, size: number) => (!n ? NONE : size ? `${no(n)}개, ${bytes(size)}` : `${no(n)}개`);
const roomText = ({ size, sure }: Room) => (!size ? sure ? NONE : "일부 용량 미확인" : sure ? bytes(size) : `${bytes(size)} 이상`);
// Never 100% with a failure in it.
const rate = ({ n, ok }: { n: number; ok: number }) => (n ? `${ok === n ? 100 : Math.min(99.9, Math.floor((ok / n) * 1000) / 10).toLocaleString(language)}%` : NONE);

const Why = ({ step, message }: { step: string; message: string }) => <>{step && <em>{step}에서 멈춤 </em>}{message}</>;

// The top of a scale: the next round number, of which the half is round too.
const round = (most: number, steps: number[]) => { let by = 1; for (;; by *= 10) for (const step of steps) if (step * by >= most) return step * by; };
const topCount = (most: number) => round(most, [2, 4, 6, 8, 10, 12, 16]);
function topBytes(most: number) {
  let by = 1;
  while (most / by > 1000 && by < 1024 ** 4) by *= 1024;
  return round(Math.max(1, most / by), [1, 2, 4, 6, 8, 10, 12, 16]) * by;
}
const MINUTE = 60_000, HOUR = 60 * MINUTE;
const TIMES = [10_000, 20_000, 40_000, MINUTE, 2 * MINUTE, 4 * MINUTE, 10 * MINUTE, 20 * MINUTE, 40 * MINUTE, HOUR, 2 * HOUR, 4 * HOUR, 8 * HOUR, 12 * HOUR, 24 * HOUR, 48 * HOUR];
const topTime = (most: number) => TIMES.find((t) => t >= most) ?? Math.ceil(most / (48 * HOUR)) * 48 * HOUR;
const inUnit = (n: number, unit: string) => new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 1 }).format(n);
const roughly = (ms: number) => (ms < MINUTE ? inUnit(ms / 1000, "second") : ms < HOUR ? inUnit(ms / MINUTE, "minute") : inUnit(ms / HOUR, "hour"));

// Failed requests fall back to the short log already on the card.
function Partial({ jobs, pcOf }: { jobs: JobView[]; pcOf?: (job: JobView) => string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  return (
    <div ref={frame}>
      <button type="button" className={styles.dot} aria-label="전체 기록 조회 불가" aria-expanded={!!show}
        onClick={() => setShow(!show)} />
      {show && <Bubble info frame={frame} onClose={() => setShow(false)}>
        <b>전체 기록 조회 불가 (최근 기록만 포함)</b>
        <ul className={styles.missing}>{jobs.map((job) => <li key={job.id}>{nameOf(job)}{pcOf && <small> [{pcOf(job)}]</small>}</li>)}</ul>
      </Bubble>}
    </div>
  );
}

// One tile at the top.
const periods = ["week", "month", "year"] as const;
function tileDates(from: number, end: number, now: number) {
  const to = Math.min(end - 1, now), year = new Date(now).getFullYear();
  const date = (at: number, compact: boolean) => {
    const other = new Date(at).getFullYear() !== year;
    if (compact && language === "ko") {
      const d = new Date(at);
      return `${other ? d.getFullYear() % 100 + "." : ""}${d.getMonth() + 1}.${d.getDate()}`;
    }
    return say(at, { month: compact ? "numeric" : "short", day: "numeric", year: other ? compact ? "2-digit" : "numeric" : undefined });
  };
  const range = (compact: boolean) => <><span>{date(from, compact)}</span><span>{language === "ko" ? " ~ " : " – "}</span><span>{date(to, compact)}</span></>;
  return <span className={styles.dates}><span>{range(false)}</span><span>{range(true)}</span></span>;
}

function fitPeriod(box: HTMLDivElement) {
  const dates = box.querySelector<HTMLElement>(`.${styles.dates}`)!;
  const fit = () => {
    box.style.zoom = "";
    dates.removeAttribute("data-short");
    if (dates.scrollWidth > dates.clientWidth) dates.setAttribute("data-short", "");
    const scale = Math.min(box.clientHeight / box.scrollHeight, dates.clientWidth / dates.scrollWidth);
    if (scale < 1) box.style.zoom = String(scale);
  };
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(box.parentElement!.parentElement!);
  return () => observer.disconnect();
}

const Tile = ({ name, big, small, children }: { name: string; big: string; small: React.ReactNode; children?: React.ReactNode }) => <div><dt>{name}</dt><dd><b>{big}</b><small>{small}</small>{children}</dd></div>;

export default function Stats({ jobs, pcOf, label, crowd: far }: { list: PcView[]; crowd?: Crowd; jobs: JobView[]; pcOf?: (job: JobView) => string; label: string }) {
  const now = useCalendar();
  const [unit, setUnit] = useState<Unit>(() => { try { return UNITS.find(([id]) => id === localStorage.getItem(UNIT))?.[0] ?? "day"; } catch { return "day"; } });
  const [away, setAway] = useState(0); // pages back from now
  const [of, setOf] = useState(""); // one backup card, or all
  const [open, setOpen] = useState<{ row: string; at: number } | null>(null); // the bar that was pressed
  const frame = useRef<HTMLDivElement>(null), rates = useRates();

  const picked = useVirtual().held.get(of), one = jobs.find((job) => job.id === of) ?? picked, crowd = one ? undefined : far;
  useHold([of]);
  const choices = useMemo(() => jobs.map((job) => ({ id: job.id, name: nameOf(job), type: job.type, pc: job.pc, pcName: pcOf?.(job) })), [jobs, pcOf]);
  const seen = one ? [one] : jobs, wide = UNITS.find(([id]) => id === unit)![2];
  const edges = Array.from({ length: wide + 1 }, (_, i) => begin(unit, now, i - wide + 1 - away * wide));
  const [back, setBack] = useState([0, 0, 0]);
  const since = periods.flatMap((u, i) => [runningStart(u, now, -back[i]), runningStart(u, now, 1 - back[i]), runningStart(u, now)]);
  const wanted: Wanted = { unit, away, of: one?.id, edges, since };
  const known = useStatistics(seen, wanted, crowd);
  // What is view is always what was read last, all of it together.
  const read = known?.of, view = read ?? wanted, many = view.edges.length - 1, latest = UNITS.find(([id]) => id === view.unit)![3];
  const previous = useRef<Wanted>(undefined);
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = read;
    if (!read || !last || read.away === last.away || read.unit !== last.unit || read.of !== last.of || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const offset = (read.away > last.away ? 20 : -20) * (document.dir === "rtl" ? -1 : 1);
    const animations = Array.from(frame.current!.querySelectorAll(`.${styles.plot}, .${styles.names}`), (node) =>
      node.animate([{ transform: `translateX(${offset}px)`, opacity: 0.35 }, { transform: "translateX(0)", opacity: 1 }],
        { duration: 260, easing: "cubic-bezier(.22,.68,.3,1)" }));
    return () => animations.forEach((animation) => animation.cancel());
  }, [read]);
  const spans: Span[] = view.edges.slice(1).map((to, i) => ({ from: view.edges[i], to }));
  const none = noSum(), sums = spans.map((_, i) => told(known?.spans[i] ?? none));
  const stored = spans.map((_, i) => known?.stored[i] ?? null), lay = stored.map((one) => one?.n ?? 0);
  const earliest = (known?.first ?? Infinity) >= spans[0].from;
  const labels = labelsFor(view.unit, spans, now);
  const { names, ruler, ticks } = useTicks(labels, EVERY[view.unit]);
  const range = `${labels[0]} – ${labels[many - 1]}`;
  const room = known?.room ?? { size: 0, sure: true }, partial = known?.part ?? [], why = known?.why ?? [];
  const [reasonPage, setReasonPage] = useState(1);
  const reasonPages = Math.max(1, Math.ceil(why.length / REASONS));
  const currentReason = Math.min(reasonPage, reasonPages);
  const [requested, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil((known ? known.ordered.length + known.groups.reduce((n, one) => n + one.many, 0) : seen.length) / STATS_ROWS));
  const page = Math.min(requested, pages);
  const cards = useCardPage(view.unit === unit && view.away === away && view.of === wanted.of ? known : null, page);

  // Why those of the bar failed that was pressed.
  const [bar, setBar] = useState<{ from: number; why: Reason[] } | null>(null);
  const pressed = open ? spans[open.at] : undefined, failed = open && sums[open.at].bad > 0 ? pressed : undefined, asked = useRef({ seen, crowd });
  useEffect(() => { asked.current = { seen, crowd }; });
  const cardId = one?.id;
  useEffect(() => {
    if (!failed) return;
    let left = false;
    void readWhy(asked.current.seen, failed.from, failed.to, cardId, asked.current.crowd).then((why) => { if (!left) setBar({ from: failed.from, why }); });
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only its times
  }, [failed?.from, failed?.to, cardId, known]);

  const go = (to: number) => { setOpen(null); setAway(to); setPage(1); setReasonPage(1); };
  const turn = (next: Unit) => { go(0); setUnit(next); try { localStorage.setItem(UNIT, next); } catch { /* until the page closes */ } };
  const shown = open && { span: spans[open.at], sum: sums[open.at], stored: stored[open.at], why: failed && bar?.from === failed.from ? bar.why : [] };
  // With room over the highest one for the numbers on it.
  const most = { count: topCount(Math.max(...sums.map((s) => s.n)) * 1.2), size: topBytes(Math.max(...sums.map((s) => s.size)) * 1.16), out: topCount(Math.max(...sums.map((s) => s.out)) * 1.26), stored: topCount(Math.max(...lay) * 1.26), time: topTime(Math.max(...sums.map((s) => s.ms)) * 1.22) };
  const gone = join(sums);
  const rest = (from?: number, without = 0) => {
    const blank = from !== undefined && from > spans[0].from ? from : undefined;
    return (blank !== undefined || without > 0) && <span className={styles.rest}>{blank !== undefined && <span>{`기록 시작: ${say(blank, { month: "long", day: "numeric" })}`}</span>}{without > 0 && <span>{`PC ${no(without)}대 제외`}</span>}</span>;
  };
  const numbers = {
    count: useNumbers(sums.map((s) => (s.n ? [s.ok ? few(s.ok) : "", s.bad ? few(s.bad) : ""] : [])), sums.map((s) => s.ok / most.count)),
    size: useNumbers(sums.map((s) => (s.size ? [bytes(s.size)] : []))),
    out: useNumbers(sums.map((s) => (s.out ? [s.outSize ? bytes(s.outSize) : "", `${few(s.out)}개`] : [])), sums.map((s) => s.out / most.out), THICK),
    stored: useNumbers(stored.map((s) => (s?.n ? [s.size && s.sure ? bytes(s.size) : "", `${few(s.n)}개`] : [])), lay.map((n) => n / most.stored), THICK),
    time: useNumbers(sums.map((s) => (s.ms ? [took(s.ms)] : []))),
  };
  const timed = sums.flatMap(({ ms }, i) => (ms ? [{ x: ((i + 0.5) / many) * 100, y: 100 - (ms / most.time) * 100 }] : []));

  type Row = "count" | "size" | "out" | "stored" | "time";
  const any = (row: Row) => (row === "stored" ? lay.some((n) => n) : sums.some((s) => (row === "count" ? s.n : row === "size" ? s.size : row === "out" ? s.out : s.ms))); // without anything drawn there is no scale
  const chart = (row: Row, title: string, top: number, name: (n: number) => string, tells: (i: number) => string, drawn: (i: number) => React.ReactNode, behind?: React.ReactNode, beside?: React.ReactNode) => (
    <figure className={styles.chart} data-row={row}>
      <figcaption className={styles.title}><b>{title}</b>{row === "count" && <span className={styles.legend}><i className={styles.ok} /><span>성공</span><i className={styles.failed} /><span>실패</span></span>}{beside}</figcaption>
      <div className={styles.scale} aria-hidden="true">{[top, top / 2, 0].map((n) => <span key={n}>{!n ? "0" : any(row) ? name(n) : NONE}</span>)}</div>
      {numbers[row].ruler}
      <div ref={numbers[row].plot} className={styles.plot}>
        {behind}
        {spans.map((span, i) => (
          <button key={span.from} type="button" className={styles.bar} aria-label={`${whole(view.unit, span, now)}: ${tells(i)}`} title={(row === "out" && sums[i].out) || (row === "stored" && lay[i]) ? tells(i) : undefined} aria-expanded={open?.row === row && open.at === i}
            onClick={() => setOpen(open?.row === row && open.at === i ? null : { row, at: i })}>{drawn(i)}</button>
        ))}
      </div>
      <div ref={row === "count" ? names : undefined} className={styles.names} aria-hidden="true">{spans.map((span, i) => <span key={span.from}>{(i === 0 || i === many - 1 || ticks.includes(i)) && <i>{labels[i]}</i>}</span>)}</div>
    </figure>
  );
  // So many files, with their size in the bar.
  const pieces = (row: "out" | "stored", n: number, i: number) => n > 0 && <>{!numbers[row].inside(i) && numbers[row].text(i, 0, styles.pieces)}{numbers[row].text(i, 1, styles.away)}<i className={styles.out} style={{ width: `min(${THICK[0] * 100}%, ${THICK[1]}px)`, height: `${(n / most[row]) * 100}%` }}>{numbers[row].inside(i) && numbers[row].text(i, 0, styles.within)}</i></>;
  const tile = (name: string, i: number) => {
    const start = known?.since[3 * i] ?? none, end = known?.since[3 * i + 1] ?? none;
    const sum = told({ ...none, n: start.n - end.n, ok: start.ok - end.ok });
    const move = (button: HTMLButtonElement, step: number) => {
      if (step < 0 && !back[i]) return explain(button, "최신 기간 표시 중");
      if (step > 0 && (known?.first ?? Infinity) >= since[3 * i]) return explain(button, "기록 없음");
      setBack(back.map((n, index) => index === i ? n + step : n));
    };
    const head = <span className={styles.period}>
      <button type="button" aria-label="이전 기간" onClick={e => move(e.currentTarget, 1)}>‹</button>
      <span>{name}</span>
      <button type="button" aria-label="다음 기간" onClick={e => move(e.currentTarget, -1)}>›</button>
    </span>;

    // Keep the original subgrid sized by today's values even on a shorter historical period.
    const current = told(known?.since[3 * i + 2] ?? none);
    return <div className={styles.rolling}>
      <dt aria-label={name}><span aria-hidden="true" data-fit={tr(name)} /></dt>
      <dd>
        <b aria-hidden="true" data-fit={tr(`${no(current.n)}번`)} />
        <small aria-hidden="true"><span data-fit={current.n ? tr(`성공률 ${rate(current)}`) : NONE} />{current.bad > 0 && <span data-fit={tr(`실패 ${no(current.bad)}`)} />}</small>
        <div className={styles.values} ref={box => { if (box) return fitPeriod(box); }}>
          {head}
          <b>{`${no(sum.n)}번`}</b>
          <small>{sum.n ? <><span>{`성공률 ${rate(sum)}`}</span>{sum.bad > 0 && <span>{`실패 ${no(sum.bad)}`}</span>}</> : NONE}</small>
          {tileDates(view.since[3 * i], view.since[3 * i + 1], now)}
        </div>
        <Rate n={sum.n} ok={sum.ok} />
      </dd>
    </div>;
  };

  return (
    <section className={styles.stats} aria-label={label} aria-busy={!known}>
      <div className={styles.box}>
        <header className={styles.pick}>
          <CardPicker crowd={far} cards={choices} empty="전체 백업 카드" value={one?.id ?? ""} onPick={(id) => { go(0); setOf(id); }} />
          {partial.length > 0 && <Partial key={one?.id ?? ""} jobs={partial} pcOf={pcOf} />}
        </header>
        <dl ref={rates} className={styles.tiles}>
          {tile("주 단위", 0)}
          {tile("월 단위", 1)}
          {tile("년 단위", 2)}
          <Tile name="지금 차지하는 용량" big={room.size ? bytes(room.size) : NONE} small={room.sure ? NONE : "일부 용량 미확인"} />
          <Tile name="지금까지 백업한 용량" big={known?.size ? bytes(known.size) : NONE} small={NONE} />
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
          {numbers.count.text(i, 1, styles.bad)}
          {!numbers.count.inside(i) && numbers.count.text(i, 0, styles.good)}
          {sums[i].bad > 0 && <i className={styles.failed} style={{ height: `${(sums[i].bad / most.count) * 100}%` }} />}
          {sums[i].ok > 0 && <i className={styles.ok} style={{ height: `${(sums[i].ok / most.count) * 100}%` }}>{numbers.count.inside(i) && numbers.count.text(i, 0, styles.within)}</i>}
        </>)}
        {chart("size", "백업한 용량", most.size, bytes, (i) => bytes(sums[i].size), (i) => sums[i].size > 0 && <>{numbers.size.text(i, 0, styles.much)}<i className={styles.size} style={{ height: `${(sums[i].size / most.size) * 100}%` }} /></>)}
        {chart("time", "평균 걸린 시간", most.time, roughly, (i) => (sums[i].ms ? took(sums[i].ms) : NONE), (i) => sums[i].ms > 0 && <><em style={{ bottom: `${(sums[i].ms / most.time) * 100}%` }} /><span className={styles.over} style={{ bottom: `${(sums[i].ms / most.time) * 100}%` }}>{numbers.time.text(i, 0, styles.much)}</span></>,
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points={timed.map(({ x, y }) => `${x},${y}`).join(" ")} /></svg>)}
        {chart("stored", "영구 저장소에 보관된 개수", most.stored, no, (i) => manyText(lay[i], stored[i]?.size ?? 0), (i) => pieces("stored", lay[i], i), undefined, rest(known?.storedSince, known?.storedWithout))}
        {chart("out", "최대 개수 초과로 오래된 백업 파일 삭제한 개수", most.out, no, (i) => manyText(sums[i].out, sums[i].outSize), (i) => pieces("out", sums[i].out, i), undefined, <>
          {gone.out > 0 && <span className={styles.total}>{gone.outSize ? `총 ${no(gone.out)}개, ${bytes(gone.outSize)}` : `총 ${no(gone.out)}개`}</span>}
          {rest(known?.outSince, known?.without)}
        </>)}
      </div>

        <section className={`${styles.box} ${styles.cards}`}>
          <h3 className={styles.title}><b>백업 카드별</b><small>{range}</small></h3>
          <div className={styles.wide} data-paged={pages > 1 || undefined} data-pc={!!pcOf || undefined}><table>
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
          <PageNumbers page={page} pages={pages} onPage={setPage} />
        </section>
        <section className={`${styles.box} ${styles.cards}`}>
          <h3 className={styles.title}><b>실패 이유</b><small>{range}</small><span className={styles.rest}>{known ? `${no(why.length)}개` : NONE}</span></h3>
          <ol className={styles.why} style={reasonPages > 1 ? { minHeight: 12 + REASONS * 34 } : undefined}>{why.slice((currentReason - 1) * REASONS, currentReason * REASONS).map((w) => <li key={w.key}><b>{`${no(w.n)}번`}</b><p title={w.message}><Why {...w} /></p></li>)}</ol>
          <PageNumbers page={currentReason} pages={reasonPages} onPage={setReasonPage} />
        </section>

      {shown && open && <Bubble info key={`${open.row} ${shown.span.from}`} frame={frame} onClose={() => setOpen(null)}>
        <div className={styles.told}>
          <h3>{whole(view.unit, shown.span, now)}</h3>
          <dl>
            <dt>백업한 횟수</dt><dd>{`${no(shown.sum.n)}번`}</dd>
            <dt>성공</dt><dd>{`${no(shown.sum.ok)}번`}</dd>
            <dt>실패</dt><dd data-bad={shown.sum.bad > 0 || undefined}>{`${no(shown.sum.bad)}번`}</dd>
            <dt>백업한 용량</dt><dd>{shown.sum.size ? bytes(shown.sum.size) : NONE}</dd>
            <dt>최대 개수 초과로 오래된 파일 삭제</dt><dd>{shown.sum.out ? `${no(shown.sum.out)}개` : NONE}</dd>
            <dt>최대 개수 초과로 오래된 파일 삭제한 용량</dt><dd>{shown.sum.outSize ? bytes(shown.sum.outSize) : NONE}</dd>
            {shown.sum.outBlind > 0 && <><dt>용량 미확인</dt><dd>{`${no(shown.sum.outBlind)}개`}</dd></>}
            <dt>영구 저장소에 보관된 개수</dt><dd>{shown.stored ? `${no(shown.stored.n)}개` : NONE}</dd>
            <dt>영구 저장소에 보관된 용량</dt><dd>{shown.stored ? roomText(shown.stored) : NONE}</dd>
            <dt>평균 걸린 시간</dt><dd>{shown.sum.ms ? took(shown.sum.ms) : NONE}</dd>
          </dl>
          {shown.why.length > 0 && <><h4>실패 이유</h4><ul>{shown.why.slice(0, TOLD).map((w) => <li key={w.key}><b>{`${no(w.n)}번`}</b><span><Why {...w} /></span></li>)}</ul></>}
          {shown.why.length > TOLD && <p>{`외 ${no(shown.why.length - TOLD)}개`}</p>}
        </div>
      </Bubble>}
    </section>
  );
}
