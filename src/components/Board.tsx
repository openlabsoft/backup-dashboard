import { useEffect, useRef, useState } from "react";
import { language } from "@/i18n";
import { FIXED } from "@/lib/fixed";
import { placesOf } from "@/lib/places";
import { cloudName, outlook, steps } from "@/lib/steps";
import type { JobView, LogEntry, PcView, VersionView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import look from "./Board.module.css";
import BoardDay from "./BoardDay";
import { bytes, time } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { may } from "./me";
import State from "./Online";
import { showCard } from "./show-card";
import { trouble } from "./trouble";

const DAY = 86_400_000;
const WEEK = 7; // small boxes for the last days
const DISKS = 2; // bars in the box of a PC, always room for them: the fullest ones
const BLANK = "\u00a0";

const dayOf = (at: number | string) => new Date(at).setHours(12, 0, 0, 0);
const daysTo = (now: number, at: string) => Math.round((dayOf(now) - dayOf(at)) / DAY);
const isBusy = (job: JobView) => job.status === "running" || job.status === "queued";
const lastFailed = (job: JobView) => !!job.log[0] && !job.log[0].ok && !job.log[0].cancelled;
const pcOf = (job: JobView) => job.pc ?? "";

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
function sumsOf(jobs: JobView[]): Sums {
  const all: Sums = { ok: 0, bad: 0, space: 0, disconnected: 0, late: 0, busy: 0 };
  for (const kind of jobs.map(kindOf)) if (kind) all[kind]++;
  return all;
}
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
function disksOf(jobs: JobView[]): Disk[] {
  const all = new Map<string, Disk>();
  for (const job of jobs) for (const { id, dest, drive } of [...placesOf(job), { id: "temp", dest: job.tempDir ?? "", drive: undefined }]) {
    const room = job.rooms?.[id];
    if (!room?.known || (!drive && !dest)) continue;
    const name = drive ? cloudName(drive) : diskOf(dest), before = all.get(name), short = job.enabled ? room.short : 0;
    if (!before || short > before.short || (short === before.short && room.more > before.more)) all.set(name, { name, total: room.total, free: room.free, short, more: room.more, job });
  }
  const left = ({ total, free }: Disk) => (total ? free! / total : 1);
  return [...all.values()].sort((a, b) => b.short - a.short || left(a) - left(b));
}

// One thing that wants to be seen to. `job`: none for a PC that is away.
type Todo = { key: string; pc: string; job?: JobView; word: string; urgent: boolean; why: string; days?: number; again?: boolean };
// One begun from here: as long as it waits or runs, its line stays as it was and where it was, so that no other one comes under the pointer.
type Held = Record<string, { todo: Todo; at?: string }>;
function todos(list: PcView[], jobs: JobView[], now: number, held: Held): Todo[] {
  const all: Todo[] = [];
  for (const { id: pc, online } of list) {
    if (!online) {
      const { bad } = sumsOf(jobs.filter((job) => pcOf(job) === pc));
      all.push({ key: `pc ${pc}`, pc, word: "PC 연결 끊김", urgent: true, why: bad ? `끊기기 전 실패 ${bad}개` : "끊긴 동안의 백업 상태는 알 수 없음" });
      continue;
    }
    const own = jobs.filter((job) => pcOf(job) === pc && !job.draft);
    const clouds = new Set<string>();
    for (const job of own) {
      const before = isBusy(job) && held[job.id]?.at === job.log[0]?.at ? held[job.id]?.todo : undefined;
      const word = trouble(job) ? KIND[kindOf(job)!] : isBusy(job) && lastFailed(job) ? KIND.bad : undefined, days = overdue(job, now);
      if (before) all.push({ ...before, job, days });
      else if (word) all.push({ key: job.id, pc, job, word, urgent: true, why: whyOf(job), days, again: true });
      else if (days) all.push({ key: job.id, pc, job, word: "오래된 백업", urgent: false, why: job.lastSuccess ? `마지막 성공 ${time(job.lastSuccess)}` : "성공한 백업 없음", days, again: true });
      for (const { drive } of placesOf(job)) {
        if (!drive?.ends || drive.connection !== "ok" || Date.parse(drive.ends) - now >= FIXED.cutSoon) continue;
        const cloud = cloudName(drive), key = `${pc} ${cloud} ${drive.ends}`;
        if (clouds.has(key)) continue;
        clouds.add(key);
        all.push({ key, pc, job, word: "곧 연결 끊김", urgent: false, why: `${cloud} 연결 끊기는 시각 ${time(drive.ends)}` });
      }
    }
    for (const { name, free, short, more, job } of disksOf(own)) {
      if (!short || job.status === "space" || (isBusy(job) && held[job.id])) continue; // its own line says so already
      all.push({ key: `${pc} disk ${name}`, pc, job, word: short === 2 ? "용량 부족" : "용량 얼마 안 남음", urgent: short === 2, why: [name, `${bytes(free!)} 남음`, ...(more ? [`약 ${bytes(more)} 더 필요`] : [])].join(" · ") });
    }
  }
  return all.sort((a, b) => Number(b.urgent) - Number(a.urgent));
}

// The list of backups that comes by itself has only the newest few entries of each. When those do not reach back over the days shown, all of them are asked for, and again when a backup ends.
function useLogs(jobs: JobView[], since: number) {
  const [logs, setLogs] = useState<Record<string, LogEntry[]>>({});
  const asked = useRef(new Set<string>());
  const want = jobs.filter(({ log }) => log.length && Date.parse(log[log.length - 1].at) >= since).map((job) => `${job.id} ${job.log[0].at}`).join();
  useEffect(() => {
    for (const one of want ? want.split(",") : []) {
      if (asked.current.has(one)) continue;
      asked.current.add(one);
      const [id] = one.split(" ");
      ask<{ log: LogEntry[] }>(`/api/jobs/${id}/log`).then(({ log }) => setLogs((all) => ({ ...all, [id]: log })), () => asked.current.delete(one)); // its PC is away: what is known of it will do
    }
  }, [want]);
  return logs;
}

type Day = { at: number; ok: number; bad: number };
// How each day ended: of a backup that ran several times on a day, the last one counts.
function weekOf(jobs: JobView[], logs: Record<string, LogEntry[]>, now: number): Day[] {
  const today = new Date(now);
  const days = Array.from({ length: WEEK }, (_, n): Day => ({ at: new Date(today.getFullYear(), today.getMonth(), today.getDate() - WEEK + 1 + n, 12).getTime(), ok: 0, bad: 0 }));
  for (const job of jobs) {
    const seen = new Set<number>();
    for (const e of [...job.log, ...(logs[job.id] ?? [])].filter((e) => !e.cancelled).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
      const day = days.find(({ at }) => at === dayOf(e.at));
      if (!day || seen.has(day.at)) continue;
      seen.add(day.at);
      day[e.ok ? "ok" : "bad"]++;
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
function drillOf(jobs: JobView[]) {
  const on = jobs.filter((job) => job.drill), runs = on.find((job) => job.drilling)?.drilling;
  const [last] = on.flatMap((job) => job.drilled ?? []).sort((a, b) => Number(b.result === "failed") - Number(a.result === "failed") || Date.parse(b.at) - Date.parse(a.at));
  return { on: on.length, bad: !runs && last?.result === "failed", text: runs ? `훈련 중 ${Math.floor(runs.share * 100)}%` : last ? WORD[last.result] : BLANK, at: !runs && last ? new Date(last.at).toLocaleDateString(language, { month: "short", day: "numeric" }) : "" };
}

const Bar = ({ share, bad }: { share: number | null; bad?: boolean }) => <span className={look.bar} data-bad={bad || undefined} data-none={share === null || undefined}><i style={{ width: `${Math.round((share ?? 0) * 100)}%` }} /></span>;

type Boxed = { pc: PcView; jobs: JobView[]; sums: Sums; week: Day[]; version: number | null; old: boolean; now: number; onPick: (id: string) => void };
function Box({ pc, jobs, sums, week, version, old, now, onPick }: Boxed) {
  const runs = pc.online ? jobs.find((job) => job.status === "running") : undefined;
  const percent = runs && percentOf(runs, now), waits = jobs.filter((job) => job.status === "queued").length;
  const disks = disksOf(jobs), drill = drillOf(jobs), names = jobs.filter(trouble).map(nameOf).join(", ");
  return (
    <button type="button" className={look.pc} data-away={!pc.online || undefined} data-bad={!pc.online || sums.bad + stuckIn(sums) > 0 || undefined} onClick={() => onPick(pc.id)}>
      <span className={look.name}><Sign of="pc" /><b title={pc.name}>{pc.name}</b><State online={pc.online} /></span>
      <span className={look.sums}><span className={sums.ok ? styles.ok : undefined}>{`성공 ${sums.ok}`}</span><span className={sums.bad ? styles.failed : undefined}>{`실패 ${sums.bad}`}</span><span className={sums.busy ? styles.running : undefined}>{`백업 중 ${sums.busy}`}</span></span>
      <span className={`${look.sums} ${look.stuck}`}>{STUCK.map((kind) => <span key={kind} data-some={sums[kind] > 0 || undefined}><span>{KIND[kind]}</span> {sums[kind]}</span>)}</span>
      <span className={look.trouble} title={names}>{names || BLANK}</span>
      <span className={look.now} data-runs={!!runs || undefined}>
        {runs ? <span title={`${nameOf(runs)} · ${runs.detail}`}><b>{`${percent}%`}</b><em>{nameOf(runs)}</em>{waits > 0 && <small>{`대기 ${waits}개`}</small>}</span> : <span><small>다음 백업</small><em>{pc.next ? time(pc.next) : BLANK}</em></span>}
        <Bar share={runs ? percent! / 100 : null} />
      </span>
      <span className={look.disks}>
        {Array.from({ length: DISKS }, (_, i) => disks[i]).map((disk, i) => (
          <span key={i} className={look.disk} data-bad={!!disk?.short || undefined} title={disk && [disk.name, disk.short === 2 ? "용량 부족" : disk.short ? "용량 얼마 안 남음" : "", disk.total ? `남은 용량 ${bytes(disk.free!)} / 전체 ${bytes(disk.total)}` : "용량 한도 없음"].filter(Boolean).join(" · ")}>
            {disk ? <><b>{disk.name}</b><Bar share={disk.total ? 1 - disk.free! / disk.total : null} bad={disk.short > 0} /><small>{disk.total ? `${bytes(disk.free!)} 남음` : "한도 없음"}</small></> : BLANK}
          </span>
        ))}
      </span>
      <span className={look.fact}><small>복원 훈련</small><b>{drill.on ? `${drill.on}개 켜짐` : BLANK}</b><em className={drill.bad ? styles.failed : undefined}>{drill.on ? drill.text : BLANK}</em><em>{drill.on ? drill.at : BLANK}</em></span>
      <span className={look.fact}><small>버전</small><b>{version ?? BLANK}</b>{old && <em className={look.old}>옛날 버전</em>}</span>
      <span className={look.fact}><small>최근 7일</small><span className={look.week}>{week.map(({ at, ok, bad }) => (
        <i key={at} data-how={bad ? "bad" : ok ? "ok" : undefined} title={[new Date(at).toLocaleDateString(language, { month: "short", day: "numeric", weekday: "short" }), ok && `성공 ${ok}`, bad && `실패 ${bad}`].filter(Boolean).join(" · ")}>{bad ? "!" : ok ? "✓" : ""}</i>
      ))}</span></span>
    </button>
  );
}

type Lined = { job?: JobView; word: string; tone: "bad" | "soon" | "ok" | "runs"; why: string; days?: number; pc?: string; children: React.ReactNode };
// One backup in one line: how it stands, its name, why, and what can be done.
const Line = ({ job, word, tone, why, days, pc, children }: Lined) => (
  <li data-kind={job?.type}>
    <span className={look.word} data-tone={tone} title={word}>{word}</span>
    <span className={look.who}>{job ? <Icon type={job.type} /> : <Sign of="pc" />}<b title={job ? nameOf(job) : pc}>{job ? nameOf(job) : pc}</b>{job && pc && <small title={pc}>{pc}</small>}</span>
    <span className={look.why} title={why}>{why || BLANK}</span>
    <span className={look.days}>{days ? `${days}일째 성공 없음` : ""}</span>
    <span className={look.act}>{children}</span>
  </li>
);

type Which = "pc" | "away" | Kind;

// How all of them stand, at one glance: first what wants to be seen to and why, then the sums, and under them every PC. A sum that is pressed shows only what it counts.
export default function Board({ list, jobs, onPick }: { list: PcView[]; jobs: JobView[]; onPick: (id: string) => void }) {
  const [now, setNow] = useState(Date.now);
  const [which, setWhich] = useState<Which>("pc");
  const [said, setSaid] = useState<Record<string, string>>({}); // why one could not be begun
  const [pressed, setPressed] = useState<Held>({});
  const runs = jobs.some((job) => job.status === "running");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), runs ? 1000 : 30_000);
    return () => clearInterval(timer);
  }, [runs]);
  const online = (job: JobView) => list.some((p) => p.id === pcOf(job) && p.online);
  const logs = useLogs(jobs.filter(online), dayOf(now) - WEEK * DAY);
  const { own, newest } = useVersion();
  const versionOf = (p: PcView) => (p.id ? p.version : own);
  const latest = Math.max(newest, ...list.map((p) => versionOf(p) ?? 0));

  const todo = todos(list, jobs, now, pressed);
  const several = list.length > 1;
  const pcName = (id: string) => list.find((p) => p.id === id)?.name ?? "";

  // The page has to show the backups of that PC first.
  function show(job: JobView) {
    onPick(pcOf(job));
    let left = 40;
    const go = () => { if (document.getElementById(job.id)?.offsetParent) showCard(job.id); else if (left--) setTimeout(go, 50); };
    setTimeout(go, 100);
  }
  function again(job: JobView, it: Todo) {
    setSaid((all) => ({ ...all, [job.id]: "" }));
    setPressed((all) => ({ ...all, [job.id]: { todo: it, at: job.log[0]?.at } }));
    ask(`/api/jobs/${job.id}/run`, "POST").catch((e: Error) => setSaid((all) => ({ ...all, [job.id]: e.message })));
  }
  const toCard = (job: JobView) => <button type="button" onClick={() => show(job)}><Sign of="open" />백업 카드로 이동</button>;
  const state = (job: JobView) => (job.status === "queued" ? "차례 기다림" : `${percentOf(job, now)}%`);

  const ofPc = new Map(list.map((p) => { const own = jobs.filter((job) => pcOf(job) === p.id); return [p.id, { own, sums: sumsOf(own) }] as const; }));
  const known = jobs.filter((job) => ofPc.has(pcOf(job))), whole = sumsOf(known);
  const TONE: Partial<Record<Which, string>> = { ok: styles.ok, busy: styles.running };
  const groups: [string, [Which, string, number][]][] = [
    ["PC", [["pc", "전체", list.length], ["away", "연결 끊김", list.filter((p) => !p.online).length]]],
    ["백업", (["ok", "bad", ...STUCK, "busy"] as const).map((kind) => [kind, KIND[kind], whole[kind]])],
  ];
  const rank = (p: PcView) => { const { sums } = ofPc.get(p.id)!; return sums.bad ? 0 : stuckIn(sums) ? 1 : p.online ? 3 : 2; };
  const boxes = which === "pc" || which === "away" ? [...list].filter((p) => which === "pc" || !p.online).sort((a, b) => rank(a) - rank(b)) : [];
  const picked = known.filter((job) => kindOf(job) === which);
  return (
    <section aria-label="상황판">
      <section className={look.todo} aria-labelledby="todo-title" data-calm={!todo.length || undefined}>
        <header><Sign of={todo.length ? "bell" : "check"} /><h2 id="todo-title">지금 처리할 일</h2><b>{todo.length}</b></header>
        <ul>{todo.map((it) => {
          const { key, pc, job, word, urgent, why, days } = it;
          return (
            <Line key={key} job={job} word={word} tone={urgent ? "bad" : "soon"} why={(job && it.again && said[job.id]) || why} days={days} pc={job && !several ? undefined : pcName(pc)}>
              {it.again && job && may("edit") && <button type="button" className={look.again} disabled={isBusy(job)} onClick={() => again(job, it)}>{isBusy(job) ? state(job) : <><Sign of="run" />지금 백업</>}</button>}
              {job ? toCard(job) : <button type="button" onClick={() => onPick(pc)}><Sign of="lines" />백업 목록 보기</button>}
            </Line>
          );
        })}</ul>
      </section>
      <BoardDay list={list} jobs={jobs} now={now} onShow={show} />
      <div className={look.sum}>{groups.map(([title, all]) => (
        <div key={title} role="group" aria-label={title} style={{ flexGrow: all.length }}>
          <h3>{title}</h3>
          <div>{all.map(([id, name, n]) => <button key={id} type="button" title={name} aria-pressed={which === id} data-bad={(id === "bad" && n > 0) || undefined} onClick={() => setWhich(which === id ? "pc" : id)}><span>{name}</span><b className={n && id !== "pc" ? TONE[id] ?? styles.failed : undefined}>{n}</b></button>)}</div>
        </div>
      ))}</div>
      {picked.length > 0 && <ul className={look.picked}>{picked.map((job) => (
        <Line key={job.id} job={job} pc={several ? pcName(pcOf(job)) : undefined} tone={which === "ok" ? "ok" : which === "busy" ? "runs" : which === "bad" ? "bad" : "soon"} word={which === "busy" ? state(job) : KIND[kindOf(job)!]}
          why={which === "ok" ? (job.lastSuccess ? `마지막 성공 ${time(job.lastSuccess)}` : "") : which === "busy" ? job.detail : whyOf(job)}>{toCard(job)}</Line>
      ))}</ul>}
      <div className={look.all}>
        {boxes.map((pc) => { const { own: mine, sums } = ofPc.get(pc.id)!, version = versionOf(pc); return <Box key={pc.id} pc={pc} jobs={mine} sums={sums} week={weekOf(mine, logs, now)} version={version} old={version !== null && version < latest} now={now} onPick={onPick} />; })}
      </div>
    </section>
  );
}
