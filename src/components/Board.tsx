import { type CSSProperties, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { block } from "./explain";
import { language } from "@/i18n";
import { FIXED } from "@/lib/fixed";
import { placesOf } from "@/lib/places";
import { cloudName, outlook, steps } from "@/lib/steps";
import type { JobView, LogEntry, PcView, VersionView } from "@/lib/types";
import Arrow from "./Arrow";
import { ask } from "./ask";
import look from "./Board.module.css";
import { Axis, day, type Day, hour, Lane, nextOf, type Planned, planOf, Week } from "./BoardDay";
import { once, type Own, pcOf, sorter } from "./BoardPcs";
import Fold from "./Fold";
import { useFold } from "./folds";
import { bytes, time } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { may } from "./me";
import Rows from "./Rows";
import { trouble } from "./trouble";

const DAY = 86_400_000;
const WEEK = 7; // small boxes for the last days
const FEW = 5; // things to see to that are shown at once, the others are folded away
const BLANK = "\u00a0";

const dayOf = (at: number | string) => new Date(at).setHours(12, 0, 0, 0);
const daysTo = (now: number, at: string) => Math.round((dayOf(now) - dayOf(at)) / DAY);
const isBusy = (job: JobView) => job.status === "running" || job.status === "queued";
const lastFailed = (job: JobView) => !!job.log[0] && !job.log[0].ok && !job.log[0].cancelled;
const NONE: JobView[] = [];

// Each backup is counted once. Failed is only what was tried and failed, as in the daily report (see daily.ts); what cannot be backed up now though nothing failed has a count of its own.
type Kind = "ok" | "bad" | "space" | "disconnected" | "late" | "busy";
const KIND: Record<Kind, string> = { ok: "성공", bad: "실패", space: "공간 부족", disconnected: "연결 안 됨", late: "밀림", busy: "백업 중" };
const STUCK = ["space", "disconnected", "late"] as const;
function kindOf(job: JobView): Kind | undefined {
  if (isBusy(job)) return "busy";
  if (!trouble(job)) return job.status === "ok" ? "ok" : undefined;
  if (job.status === "failed" || job.status === "retry" || job.log.find((e) => !e.cancelled)?.ok === false) return "bad";
  return STUCK.find((kind) => kind === job.status);
}
type Sums = Record<Kind, number>;
const sumsOf = once((jobs): Sums => {
  const all: Sums = { ok: 0, bad: 0, space: 0, disconnected: 0, late: 0, busy: 0 };
  for (const kind of jobs.map(kindOf)) if (kind) all[kind]++;
  return all;
});
const stuckIn = (sums: Sums) => STUCK.reduce((n, kind) => n + sums[kind], 0);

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
type Disk = { name: string; total: number | null; free: number | null; short: 0 | 1 | 2; more: number; job: JobView };
// Where the backups go and where they are made. The original is not told of here.
const disksOf = once((jobs): Disk[] => {
  const all = new Map<string, Disk>();
  for (const job of jobs) for (const { id, dest, drive } of [...placesOf(job), { id: "temp", dest: job.tempDir ?? "", drive: undefined }]) {
    const room = job.rooms?.[id];
    if (!room?.known || (!drive && !dest)) continue;
    const name = drive ? cloudName(drive) : diskOf(dest), before = all.get(name), short = job.enabled ? room.short : 0;
    if (!before || short > before.short || (short === before.short && room.more > before.more)) all.set(name, { name, total: room.total, free: room.free, short, more: room.more, job });
  }
  const left = ({ total, free }: Disk) => (total ? free! / total : 1);
  return [...all.values()].sort((a, b) => b.short - a.short || left(a) - left(b));
});

// One thing that wants to be seen to. `job`: none for a PC that is away.
type Todo = { key: string; pc: string; job?: JobView; word: string; urgent: boolean; why: string; days?: number; again?: boolean };
// One begun from here: as long as it waits or runs, its line stays as it was and where it was, so that no other one comes under the pointer.
type Held = Record<string, { todo: Todo; at?: string }>;
const NOT: Held = {};
// `until`: from then on something may have to be told that was not told before.
type Told = { day: number; until: number; held: Held; all: Todo[] };
const told = new WeakMap<JobView[], Told>();
function todosOf(pc: string, jobs: JobView[], now: number, held: Held): Todo[] {
  const today = dayOf(now), was = told.get(jobs);
  if (was && was.day === today && now < was.until && was.held === held) return was.all;
  const all: Todo[] = [], own = jobs.filter((job) => !job.draft), clouds = new Set<string>();
  let until = Infinity;
  for (const job of own) {
    const before = isBusy(job) && held[job.id]?.at === job.log[0]?.at ? held[job.id]?.todo : undefined;
    const word = trouble(job) ? KIND[kindOf(job)!] : isBusy(job) && lastFailed(job) ? KIND.bad : undefined, days = overdue(job, now);
    if (before) all.push({ ...before, job, days });
    else if (word) all.push({ key: job.id, pc, job, word, urgent: true, why: whyOf(job), days, again: true });
    else if (days) all.push({ key: job.id, pc, job, word: "오래된 백업", urgent: false, why: job.lastSuccess ? `마지막 성공 ${time(job.lastSuccess)}` : "성공한 백업 없음", days, again: true });
    for (const { drive } of placesOf(job)) {
      if (!drive?.ends || drive.connection !== "ok") continue;
      const soon = Date.parse(drive.ends) - FIXED.cutSoon;
      if (now <= soon) { until = Math.min(until, soon + 1); continue; }
      const cloud = cloudName(drive), key = `${pc} ${cloud} ${drive.ends}`;
      if (clouds.has(key)) continue;
      clouds.add(key);
      all.push({ key, pc, job, word: "곧 연결 끊김", urgent: false, why: `${cloud} 연결 끊기는 시각 ${time(drive.ends)}` });
    }
  }
  for (const { name, free, short, more, job } of disksOf(jobs)) {
    if (!short || job.status === "space" || (isBusy(job) && held[job.id])) continue; // its own line says so already
    all.push({ key: `${pc} disk ${name}`, pc, job, word: short === 2 ? "용량 부족" : "용량 얼마 안 남음", urgent: short === 2, why: [name, `${bytes(free!)} 남음`, ...(more ? [`약 ${bytes(more)} 더 필요`] : [])].join(" · ") });
  }
  told.set(jobs, { day: today, until, held, all });
  return all;
}
function todos(list: PcView[], own: Own, now: number, held: Held): Todo[] {
  const all: Todo[] = [], touched = new Set(Object.values(held).map(({ todo }) => todo.pc));
  for (const { id: pc, online } of list) {
    const jobs = own.get(pc) ?? NONE;
    if (online) { all.push(...todosOf(pc, jobs, now, touched.has(pc) ? held : NOT)); continue; }
    const { bad } = sumsOf(jobs);
    all.push({ key: `pc ${pc}`, pc, word: "PC 연결 끊김", urgent: true, why: bad ? `끊기기 전 실패 ${bad}개` : "" });
  }
  const rank = ({ word, urgent }: Todo) => (word === KIND.bad ? 0 : urgent ? 1 : 2); // what failed is never among those folded away while another one is not
  return all.sort((a, b) => rank(a) - rank(b));
}

// The list of backups that comes by itself has only the newest few entries of each. When those do not reach back over the days shown, all of them are asked for, and again when a backup ends. Only of the PCs that are looked at.
function useLogs(since: number) {
  const [logs, setLogs] = useState<Record<string, LogEntry[]>>({});
  const asked = useRef(new Set<string>());
  const need = useCallback((jobs: JobView[]) => {
    for (const { id, log } of jobs) {
      if (!log.length || Date.parse(log[log.length - 1].at) < since) continue;
      const one = `${id} ${log[0].at}`;
      if (asked.current.has(one)) continue;
      asked.current.add(one);
      ask<{ log: LogEntry[] }>(`/api/jobs/${id}/log`).then(({ log }) => setLogs((all) => ({ ...all, [id]: log })), () => asked.current.delete(one)); // its PC is away: what is known of it will do
    }
  }, [since]);
  return { logs, need };
}
const REST = 150; // ms a PC has to be there before more is asked of it: not for all that are scrolled past

// How each day ended: of a backup that ran several times on a day, the last one counts.
function weekOf(jobs: JobView[], logs: Record<string, LogEntry[]>, now: number): Day[] {
  const today = new Date(now);
  const days = Array.from({ length: WEEK }, (_, n): Day => ({ at: new Date(today.getFullYear(), today.getMonth(), today.getDate() - WEEK + 1 + n, 12).getTime(), all: [] }));
  for (const job of jobs) {
    const seen = new Set<number>();
    for (const e of [...job.log, ...(logs[job.id] ?? [])].filter((e) => !e.cancelled).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
      const day = days.find(({ at }) => at === dayOf(e.at));
      if (!day || seen.has(day.at)) continue;
      seen.add(day.at);
      day.all.push({ job, ok: e.ok });
    }
  }
  return days;
}

// The version of this PC, and the newest one that is known of in the repository. Those of the other PCs come with the list.
function useVersion() {
  const [seen, setSeen] = useState<{ own: number | null; newest: number }>({ own: null, newest: 0 });
  useEffect(() => {
    let left = false, timer: ReturnType<typeof setTimeout>;
    const again = () => ask<VersionView>("/api/version").then(({ number, commits }) => { if (!left) setSeen({ own: number, newest: Math.max(number ?? 0, Number(/^Version (\d+)/.exec(commits[0] ?? "")?.[1] ?? 0)) }); }, () => {}).finally(() => { if (!left) timer = setTimeout(again, FIXED.version); });
    void again();
    return () => { left = true; clearTimeout(timer); };
  }, []);
  return seen;
}

const WORD = { ok: "성공", failed: "실패", skipped: "건너뜀" };
// How the restore drills of a PC stand: one that failed comes before the newest one.
const drillOf = once((jobs) => {
  const on = jobs.filter((job) => job.drill), runs = on.find((job) => job.drilling)?.drilling;
  const [last] = on.flatMap((job) => job.drilled ?? []).sort((a, b) => Number(b.result === "failed") - Number(a.result === "failed") || Date.parse(b.at) - Date.parse(a.at));
  return { on: on.length, bad: !runs && last?.result === "failed", text: runs ? `훈련 중 ${Math.floor(runs.share * 100)}%` : last ? WORD[last.result] : BLANK, at: !runs && last ? new Date(last.at).toLocaleDateString(language, { month: "short", day: "numeric" }) : "" };
});

type Disky = { disk: Disk };
const DiskLine = ({ disk: { name, total, free, short } }: Disky) => (
  <span className={look.disk} data-short={short || undefined} title={[name, short === 2 ? "용량 부족" : short ? "용량 얼마 안 남음" : "", total ? `남은 용량 ${bytes(free!)} / 전체 ${bytes(total)}` : "용량 한도 없음"].filter(Boolean).join(" · ")}>
    <b>{name}</b><i data-none={!total || undefined}><i style={{ width: `${total ? Math.round((1 - free! / total) * 100) : 0}%` }} /></i><span>{total ? `${bytes(free!)} 남음` : "한도 없음"}</span>
  </span>
);

// The PC is always told with its sign, a backup with the picture of its kind in a box: so one is not taken for the other.
const PcName = ({ name }: { name: string }) => <span className={look.on}><Sign of="pc" /><span title={name}>{name}</span></span>;

type Lined = { it: Todo; why: string; pc?: string; children: React.ReactNode };
// One thing to see to: what it is, why, and what can be done.
const Line = ({ it: { job, word, days }, why, pc, children }: Lined) => (
  <li data-kind={job?.type} data-tone={word === KIND.bad ? "bad" : "warn"}>
    <span className={look.picture}>{job ? <Icon type={job.type} /> : <Sign of="pc" />}</span>
    <span className={look.who}><b title={job ? nameOf(job) : pc}>{job ? nameOf(job) : pc}</b>{job && pc && <PcName name={pc} />}</span>
    <span className={look.why} title={why}><strong>{word}</strong><span>{why}</span>{days ? <em>{`${days}일째 성공 없음`}</em> : null}</span>
    <span className={look.act}>{children}</span>
  </li>
);

type Rowed = { id: string; name: string; online: boolean; jobs: JobView[]; logs: Record<string, LogEntry[]>; need: (jobs: JobView[]) => void; all: () => Planned[]; version: number | null; old: boolean; now: number; pcName: (id: string) => string };
// One PC in one line: how it stands, its next day, its last seven and the fullest place. Pressed it tells the rest.
const Row = memo(function Row({ id, name, online, jobs, logs, need, all, version, old, now, pcName }: Rowed) {
  const [open, setOpen] = useFold(`board-pc-${id}`, false);
  const today = dayOf(now), week = useMemo(() => weekOf(jobs, logs, today), [jobs, logs, today]);
  useEffect(() => {
    if (!online) return;
    const timer = setTimeout(() => need(jobs), REST);
    return () => clearTimeout(timer);
  }, [online, jobs, need]);
  const sums = sumsOf(jobs), disks = disksOf(jobs), drill = drillOf(jobs), runs = online ? jobs.find((job) => job.status === "running") : undefined, stuck = stuckIn(sums);
  // How its backups stand is always one line, what is wrong with the PC itself the one under it: a backup that is begun moves nothing.
  const first: [string, string?][] = [], second: string[] = [];
  if (!online) first.push(["연결 끊김", "warn"]);
  else {
    if (sums.bad) first.push([`실패 ${sums.bad}`, "bad"]);
    if (stuck) first.push([`멈춤 ${stuck}`, "warn"]);
    if (!first.length) first.push([jobs.length && sums.ok === jobs.length ? `${jobs.length}개 모두 정상` : `백업 ${jobs.length}개`]);
    if (drill.bad) second.push("훈련 실패");
    if (old) second.push("옛날 버전");
  }
  const turn = () => setOpen(!open);
  return (
    <li data-away={!online || undefined}>
      <div className={look.row} onClick={(e) => { if (!(e.target as Element).closest("button, [popover]")) turn(); }}>
        <button type="button" className={look.pc} aria-expanded={open} title={name} onClick={turn}>
          <Sign of="pc" /><b>{name}</b><span>{first.map(([text, tone]) => <em key={text} data-tone={tone}>{text}</em>)}</span>{second.length > 0 && <span>{second.map((text) => <em key={text} data-tone="warn">{text}</em>)}</span>}
        </button>
        <span className={look.day}><Lane plan={planOf(jobs, now)} all={all} now={now} runs={runs && percentOf(runs, now)} pcName={pcName} /></span>
        <span className={look.week}><small>최근 7일</small><Week days={week} /></span>
        <span className={look.fullest}><small>가장 적게 남은 곳</small>{disks[0] && <DiskLine disk={disks[0]} />}</span>
        <Arrow open={open} name={name} onTurn={turn} />
      </div>
      <Fold open={open} lazy>
        <div className={look.more}>
          <div><h4>저장 공간</h4>{disks.map((disk) => <DiskLine key={disk.name} disk={disk} />)}</div>
          <dl><dt>복원 훈련</dt><dd>{drill.on ? <><b>{`${drill.on}개 켜짐`}</b><span data-bad={drill.bad || undefined}>{drill.text}</span><span>{drill.at}</span></> : BLANK}</dd><dt>대시보드 버전</dt><dd><b>{version ?? BLANK}</b>{old && <span data-bad>옛날 버전</span>}</dd></dl>
        </div>
      </Fold>
    </li>
  );
});

type Part = [id: "ok" | "bad" | "warn" | "busy" | "rest", name: string, n: number];
// All backups in one ring. What there is none of is not told.
function Ring({ sums, all }: { sums: Sums; all: number }) {
  const stuck = stuckIn(sums), rest = all - sums.ok - sums.bad - stuck - sums.busy;
  const parts = ([["ok", "정상", sums.ok], ["bad", "실패", sums.bad], ["warn", "멈춤", stuck], ["busy", "백업 중", sums.busy], ["rest", "대기, 꺼짐", rest]] as Part[]).filter(([, , n]) => n > 0);
  let at = 0;
  const slices = parts.map(([id, , n]) => { const from = at; at += (n / all) * 100; return `var(--${id}-tone) ${from}% ${at}%`; });
  return (
    <div className={look.whole}>
      <div className={look.ring} style={{ "--slices": slices.length ? slices.join(", ") : "var(--quiet) 0 100%" } as CSSProperties}><p data-long={`${sums.ok}${all}`.length > 6 || undefined}><b>{sums.ok}<small>/{all}</small></b><span>정상</span></p></div>
      <ul>{parts.map(([id, name, n]) => <li key={id} data-part={id}><i aria-hidden="true" /><span>{name}</span><b>{n}</b></li>)}</ul>
    </div>
  );
}

// How all of them stand, at one glance: a ring of all backups with what wants to be seen to beside it, and under that a line for every PC.
export default function Board({ list, jobs }: { list: PcView[]; jobs: JobView[] }) {
  const [now, setNow] = useState(Date.now);
  const [more, setMore] = useFold("board-todo", false);
  const [said, setSaid] = useState<Record<string, string>>({}); // why one could not be begun
  const [pressed, setPressed] = useState<Held>({});
  const runs = jobs.some((job) => job.status === "running");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), runs ? 1000 : 30_000);
    return () => clearInterval(timer);
  }, [runs]);
  const [sort] = useState(sorter);
  const ofPc = useMemo(() => sort(jobs), [sort, jobs]);
  const { logs, need } = useLogs(dayOf(now) - WEEK * DAY);
  const { own, newest } = useVersion();
  const versionOf = (p: PcView) => (p.id ? p.version : own);
  const latest = list.reduce((most, p) => Math.max(most, versionOf(p) ?? 0), newest);

  const todo = todos(list, ofPc, now, pressed);
  const several = list.length > 1;
  const pcName = useMemo(() => { const names = new Map(list.map(({ id, name }) => [id, name])); return (id: string) => names.get(id) ?? ""; }, [list]);

  function again(job: JobView, it: Todo) {
    setSaid((all) => ({ ...all, [job.id]: "" }));
    setPressed((all) => ({ ...all, [job.id]: { todo: it, at: job.log[0]?.at } }));
    ask(`/api/jobs/${job.id}/run`, "POST").catch((e: Error) => setSaid((all) => ({ ...all, [job.id]: e.message })));
  }
  const state = (job: JobView) => (job.status === "queued" ? "차례 기다림" : `${percentOf(job, now)}%`);

  const whole = { ...sumsOf(NONE) };
  let many = 0;
  for (const { id } of list) {
    const mine = ofPc.get(id) ?? NONE, sums = sumsOf(mine);
    many += mine.length;
    for (const kind of Object.keys(whole) as Kind[]) whole[kind] += sums[kind];
  }
  const known = useCallback(() => list.flatMap(({ id }) => ofPc.get(id) ?? NONE), [list, ofPc]);
  const all = useCallback(() => planOf(known(), now), [known, now]);
  const next = todo.length ? undefined : nextOf(known(), now);
  const line = (it: Todo) => {
    const { key, pc, job, why } = it;
    return (
      <Line key={key} it={it} why={(job && it.again && said[job.id]) || why} pc={job && !several ? undefined : pcName(pc)}>
        {it.again && job && may("edit") && <button type="button" className={look.again} {...block(isBusy(job) && "이미 백업 중이거나 차례를 기다리는 중")} onClick={() => again(job, it)}>{isBusy(job) ? state(job) : <><Sign of="run" />지금 백업</>}</button>}
      </Line>
    );
  };
  return (
    <section aria-label="상황판" className={look.board}>
      <section className={look.top} aria-labelledby="board-title">
        <Ring sums={whole} all={many} />
        <div className={look.todo}>
          <header>
            <h2 id="board-title">{todo.length ? <>문제 <b>{`${todo.length}개`}</b></> : !many ? "등록된 백업 없음" : whole.ok === many ? "모든 백업 정상" : "문제 없음"}</h2>
            {todo.length > FEW && <><span>{more ? "" : `나머지 ${todo.length - FEW}개`}</span><Arrow open={more} name="문제" onTurn={() => setMore(!more)} /></>}
          </header>
          {todo.length > 0 && <ul>{todo.slice(0, FEW).map(line)}</ul>}
          {todo.length > FEW && <Fold open={more} lazy><Rows items={todo.slice(FEW)} keyOf={(it) => it.key}>{line}</Rows></Fold>}
          {!todo.length && next && <p>다음 백업 <b>{`${day(next.at)} ${hour(next.at)}`}</b> {nameOf(next.job)}{several && <PcName name={pcName(pcOf(next.job))} />}</p>}
        </div>
      </section>
      <section className={look.pcs} aria-label="PC">
        <header>
          <span className={look.count}><b>PC</b>{`${list.length}대`}</span>
          <span className={look.day}><span><b>앞으로 24시간</b><span className={look.key}><i data-how="next" />예정된 백업</span></span><Axis now={now} /></span>
          <span className={look.week}><b>최근 7일</b><span><span className={look.key}><i data-how="ok" />성공</span><span className={look.key}><i data-how="bad" />실패</span></span></span>
          <span className={look.fullest}><b>가장 적게 남은 곳</b></span>
        </header>
        <Rows items={list} keyOf={(pc) => pc.id}>{(pc) => { const version = versionOf(pc); return <Row key={pc.id} id={pc.id} name={pc.name} online={pc.online} jobs={ofPc.get(pc.id) ?? NONE} logs={logs} need={need} all={all} version={version} old={version !== null && version < latest} now={now} pcName={pcName} />; }}</Rows>
      </section>
    </section>
  );
}
