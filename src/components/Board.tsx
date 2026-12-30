import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { language } from "@/i18n";
import { FIXED } from "@/lib/fixed";
import { placesOf } from "@/lib/places";
import { cloudName, outlook, steps } from "@/lib/steps";
import type { JobView, PcView } from "@/lib/types";
import look from "./Board.module.css";
import { once, sorter } from "./BoardPcs";
import Bubble from "./Bubble";
import { bytes, date, time } from "./format";
import Icon from "./Icon";
import { nameOf } from "./kinds";
import Rows from "./Rows";
import { trouble } from "./trouble";
import { turns } from "./turns";

const DAY = 86_400_000, MINUTE = 60_000;
const FEW = 4; // lines of a kind in a bubble
const REST = 150; // ms the mouse has to be over a line before its bubble comes: not for all that it passes
const NONE: JobView[] = [];

const dayOf = (at: number | string) => new Date(at).setHours(12, 0, 0, 0);
const daysTo = (now: number, at: string) => Math.round((dayOf(now) - dayOf(at)) / DAY);
const isBusy = (job: JobView) => job.status === "running" || job.status === "queued";
const lastRun = (job: JobView) => job.log.find((e) => !e.cancelled);

// How far one is, in percent. A trial goes by its steps alone.
function percentOf(job: JobView, at: number) {
  if (!job.progress) return 0;
  const list = steps(job), seen = outlook(list, job.progress, job.laps ?? null, at);
  return job.trying ? Math.floor((Math.max(0, seen.here) / list.length) * 100) : seen.percent;
}

// The most days there are between two backups as they are set.
function pause({ weekdays, days }: JobView) {
  if (!weekdays?.length) return Math.max(1, days);
  const all = [...weekdays].sort((a, b) => a - b);
  return Math.max(...all.map((day, i) => (i + 1 < all.length ? all[i + 1] : all[0] + 7) - day));
}
// For how many days there was no backup that worked, once that is longer than it was set. 0: all is as it should be.
function overdue(job: JobView, now: number) {
  const since = job.lastSuccess ?? job.scheduledFrom;
  if (!job.enabled || job.draft || !since) return 0;
  const days = daysTo(now, since);
  return days > pause(job) ? days : 0;
}

// Why it stands as it does, in one line.
const whyOf = (job: JobView) => (job.status === "late" && job.next ? `예정 시각 ${time(job.next)}` : (!isBusy(job) && job.detail) || job.log.find((e) => !e.ok && !e.cancelled)?.message || "");

// The disk or the cloud that a folder is on, as short as it can be.
const diskOf = (dir: string) => /^[a-z]:/i.exec(dir)?.[0].toUpperCase() ?? /^(\\\\[^\\]+\\[^\\]+|\/(Volumes|mnt)\/[^/]+|\/(run\/)?media\/[^/]+\/[^/]+)/.exec(dir)?.[0] ?? "/";
type Disk = { name: string; total: number | null; free: number | null; short: 0 | 1 | 2; more: number };
// Where the backups go and where they are made. The original is not told of here.
const disksOf = once((jobs): Disk[] => {
  const all = new Map<string, Disk>();
  for (const job of jobs) for (const { id, dest, drive } of [...placesOf(job), { id: "temp", dest: job.tempDir ?? "", drive: undefined }]) {
    const room = job.rooms?.[id];
    if (!room?.known || (!drive && !dest)) continue;
    const name = drive ? cloudName(drive) : diskOf(dest), before = all.get(name), short = job.enabled ? room.short : 0;
    if (!before || short > before.short || (short === before.short && room.more > before.more)) all.set(name, { name, total: room.total, free: room.free, short, more: room.more });
  }
  const left = ({ total, free }: Disk) => (total ? free! / total : 1);
  return [...all.values()].sort((a, b) => b.short - a.short || left(a) - left(b));
});

type Tone = "bad" | "warn" | "runs" | "ok" | "off";
type State = { rank: number; tone?: Tone; word: string; runs?: JobView };
// In the order in which they are listed. Of a PC only the most urgent one is told.
const RANK = { failed: 0, space: 1, away: 2, late: 3, old: 4, runs: 5, ok: 6, waits: 7, off: 8, none: 9 };
const AWAY: State = { rank: RANK.away, tone: "warn", word: "연결 끊김" };
const EMPTY: State = { rank: RANK.none, word: "" };
// One that failed stays so while it is tried again, until that has worked: its line does not jump there and back.
const failed = (job: JobView) => job.status === "failed" || job.status === "retry" || ((isBusy(job) || !!trouble(job)) && lastRun(job)?.ok === false);
function work(all: JobView[], now: number): State {
  const jobs = all.filter((job) => !job.draft);
  if (!jobs.length) return EMPTY;
  const bad = jobs.filter(failed).length, is = (status: JobView["status"]) => jobs.find((job) => job.status === status);
  if (bad) return { rank: RANK.failed, tone: "bad", word: `실패 ${bad}개` };
  if (is("space") || disksOf(all).some(({ short }) => short === 2)) return { rank: RANK.space, tone: "warn", word: "용량 부족" };
  if (is("disconnected")) return { rank: RANK.away, tone: "warn", word: "연결 안 됨" };
  if (is("late")) return { rank: RANK.late, tone: "warn", word: "밀림" };
  if (jobs.some((job) => overdue(job, now))) return { rank: RANK.old, tone: "warn", word: "오래된 백업" };
  const runs = is("running");
  if (runs) return { rank: RANK.runs, tone: "runs", word: "백업 중", runs };
  if (is("queued")) return { rank: RANK.runs, tone: "runs", word: "차례 기다림" };
  if (jobs.every((job) => !job.enabled)) return { rank: RANK.off, tone: "off", word: "꺼짐" };
  return jobs.some((job) => job.lastSuccess) ? { rank: RANK.ok, tone: "ok", word: "정상" } : { rank: RANK.waits, tone: "off", word: "대기" };
}
// Worked out again only when something about the backups of the PC changed, and on another day.
const worked = new WeakMap<JobView[], { day: number; is: State }>();
function stateOf(jobs: JobView[], online: boolean, now: number): State {
  if (!jobs.length) return online ? EMPTY : AWAY;
  if (!online) return AWAY;
  const day = dayOf(now), was = worked.get(jobs);
  if (was?.day === day) return was.is;
  const is = work(jobs, now);
  worked.set(jobs, { day, is });
  return is;
}

// When the next one of them begins.
function nextOf(jobs: JobView[], exact: number) {
  const now = Math.floor(exact / MINUTE) * MINUTE, all = jobs.flatMap((job) => turns(job, now, now + DAY)).filter(({ state }) => state === "next");
  return all.length ? Math.min(...all.map(({ at }) => at)) : undefined;
}
const hour = (at: number) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// What is wrong with one backup.
type Wrong = { key: string; job: JobView; tone: Tone; word: string; why: string; days: number };
function wrongOf(jobs: JobView[], now: number): Wrong[] {
  const all: Wrong[] = [], clouds = new Set<string>();
  for (const job of jobs) {
    if (job.draft) continue;
    const days = overdue(job, now), bad = failed(job), word = bad ? "실패" : trouble(job);
    if (word) all.push({ key: job.id, job, tone: bad ? "bad" : "warn", word, why: whyOf(job), days });
    else if (days) all.push({ key: job.id, job, tone: "warn", word: "오래된 백업", why: job.lastSuccess ? "" : "성공한 백업 없음", days: job.lastSuccess ? days : 0 });
    for (const { drive } of placesOf(job)) {
      if (!drive?.ends || drive.connection !== "ok" || Date.parse(drive.ends) - now >= FIXED.cutSoon) continue;
      const cloud = cloudName(drive), key = `${cloud} ${drive.ends}`;
      if (clouds.has(key)) continue;
      clouds.add(key);
      all.push({ key, job, tone: "warn", word: "곧 연결 끊김", why: `${cloud} 연결 끊기는 시각 ${time(drive.ends)}`, days: 0 });
    }
  }
  return all.sort((a, b) => Number(b.tone === "bad") - Number(a.tone === "bad"));
}

// All there is to tell of a PC: only in its bubble.
function More({ name, jobs, now }: { name: string; jobs: JobView[]; now: number }) {
  const wrong = wrongOf(jobs, now), runs = jobs.filter((job) => job.status === "running"), disks = disksOf(jobs), short = disks.filter((disk) => disk.short);
  const last = jobs.flatMap((job) => { const run = lastRun(job); return run ? [{ job, run }] : []; }).reduce<{ job: JobView; run: JobView["log"][number] } | undefined>((a, b) => (a && Date.parse(a.run.at) >= Date.parse(b.run.at) ? a : b), undefined);
  return (
    <div className={look.more}>
      <h4>{name}</h4>
      {wrong.length > 0 && <ul>{wrong.slice(0, FEW).map(({ key, job, tone, word, why, days }) => <li key={key} data-kind={job.type}><Icon type={job.type} /><b>{nameOf(job)}</b><strong data-tone={tone}>{word}</strong>{(why || days > 0) && <p>{why && <span>{why}</span>}{days > 0 && <em>{`${days}일째 성공 없음`}</em>}</p>}</li>)}</ul>}
      {wrong.length > FEW && <small>외 {wrong.length - FEW}개</small>}
      {runs.length > 0 && <ul>{runs.slice(0, FEW).map((job) => <li key={job.id} data-kind={job.type}><Icon type={job.type} /><b>{nameOf(job)}</b><strong data-tone="runs">{`백업 중 ${percentOf(job, now)}%`}</strong></li>)}</ul>}
      {!jobs.length ? <p>등록된 백업 없음</p> : <dl>
        {disks.length > 0 && <><dt>저장 공간</dt><dd>{(short.length ? short : disks).slice(0, short.length ? FEW : 1).map((disk) => <span key={disk.name} data-short={disk.short || undefined}><i>{disk.name}</i> {disk.total ? `${bytes(disk.free!)} 남음` : "한도 없음"}</span>)}</dd></>}
        {last && <><dt>마지막 백업</dt><dd><span>{time(last.run.at)}</span><span><i>{nameOf(last.job)}</i></span></dd></>}
      </dl>}
    </div>
  );
}

type Tell = (id: string, how: "over" | "left" | "pressed" | "closed") => void;
type Rowed = { id: string; name: string; jobs: JobView[]; state: State; now: number; told: boolean; tell: Tell };
const Row = memo(function Row({ id, name, jobs, state: { tone, word, runs }, now, told, tell }: Rowed) {
  const frame = useRef<HTMLLIElement>(null);
  const next = nextOf(jobs, now), away = next === undefined ? 0 : Math.round((dayOf(next) - dayOf(now)) / DAY);
  // Scrolled away with its bubble, it is not told any more.
  useEffect(() => (told ? () => tell(id, "closed") : undefined), [told, tell, id]);
  return (
    <li ref={frame}>
      <button type="button" aria-expanded={told} data-none={!word || undefined} onPointerEnter={(e) => { if (e.pointerType === "mouse") tell(id, "over"); }} onPointerLeave={() => tell(id, "left")} onClick={() => tell(id, "pressed")}>
        <b>{name}</b>
        <span className={look.state} data-tone={tone}>{runs ? `백업 중 ${percentOf(runs, now)}%` : word}</span>
        <span className={look.when}>{next !== undefined && <><span>{away === 0 ? "오늘" : away === 1 ? "내일" : date(next)}</span><time>{hour(next)}</time></>}</span>
      </button>
      {told && <Bubble frame={frame} onClose={() => tell(id, "closed")}><More name={name} jobs={jobs} now={now} /></Bubble>}
    </li>
  );
});

// Whether all is well, on every PC: three numbers, and a line for each of them that says how it stands and when it is backed up next. Anything more is told in a bubble: with many PCs one more word in a line is a thousand more.
export default function Board({ list, jobs }: { list: PcView[]; jobs: JobView[] }) {
  const [now, setNow] = useState(Date.now);
  const runs = jobs.some((job) => job.status === "running");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), runs ? 1000 : 30_000);
    return () => clearInterval(timer);
  }, [runs]);
  const [sort] = useState(sorter);
  const ofPc = useMemo(() => sort(jobs), [sort, jobs]);

  // Which one is told of: the one under the mouse, or the one that was pressed until something else is.
  const [told, setTold] = useState<{ id: string; stays: boolean } | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(rest.current), []);
  const tell = useCallback<Tell>((id, how) => {
    clearTimeout(rest.current);
    if (how === "over") rest.current = setTimeout(() => setTold((was) => (was?.stays ? was : { id, stays: false })), REST);
    else setTold((was) => (how === "pressed" ? (was?.id === id && was.stays ? null : { id, stays: true }) : was?.id === id && (how === "closed" || !was.stays) ? null : was));
  }, []);

  const all = list.map((pc) => { const mine = ofPc.get(pc.id) ?? NONE; return { pc, jobs: mine, state: stateOf(mine, pc.online, now) }; });
  // While the mouse is over the lines, or one was pressed, they stay in the order they had: none comes under the pointer that was not aimed at.
  const [over, setOver] = useState(false), [kept, setKept] = useState<Map<string, number> | null>(null);
  const still = over || !!told?.stays;
  if (!still && kept) setKept(null);
  const place = ({ pc, state }: (typeof all)[number]) => (still && kept ? kept.get(pc.id) ?? kept.size : state.rank);
  const lines = [...all].sort((a, b) => place(a) - place(b));
  const hold = () => setKept((was) => was ?? new Map(lines.map(({ pc }, i) => [pc.id, i])));

  const count = (is: (one: (typeof all)[number]) => boolean) => all.reduce((n, one) => n + Number(is(one)), 0);
  const failing = count(({ state }) => state.rank === RANK.failed), wrong = count(({ state }) => state.rank <= RANK.old);
  // One that backs up while something else of it is wrong is among both.
  const figures = [["정상", count(({ state }) => state.rank === RANK.ok), "ok"], ["문제", wrong, failing ? "bad" : "warn"], ["백업 중", count(({ pc, jobs }) => pc.online && jobs.some(isBusy)), "runs"]] as const;
  return (
    <section aria-label="상황판" className={look.board}>
      <dl className={look.sums}>{figures.map(([name, n, tone]) => <div key={name}><dt className={look.state} data-tone={n ? tone : "off"}>{name}</dt><dd>{`${n}대`}</dd></div>)}</dl>
      <section className={look.pcs} aria-label="PC" onPointerEnter={(e) => { if (e.pointerType === "mouse") { hold(); setOver(true); } }} onPointerLeave={() => setOver(false)} onClickCapture={hold}>
        <header><span>PC</span><span>상태</span><span>다음 백업</span></header>
        <Rows items={lines} keyOf={({ pc }) => pc.id}>{({ pc, jobs, state }) => <Row key={pc.id} id={pc.id} name={pc.name} jobs={jobs} state={state} now={now} told={told?.id === pc.id} tell={tell} />}</Rows>
      </section>
    </section>
  );
}
