import { useRef, useState } from "react";
import { language } from "@/i18n";
import type { JobView } from "@/lib/types";
import look from "./BoardDay.module.css";
import Bubble from "./Bubble";
import { took } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { type State, turns } from "./turns";

// The small pictures in the line of a PC on the board: its coming day and its last seven days. What a point stands for is told in a bubble, under the mouse or when it is pressed.
const HOUR = 3_600_000, MINUTE = 60_000;
const SPAN = 24 * HOUR;
const EVERY = 6; // hours between two lines
const NEAR = HOUR; // what begins that soon after another one is told in the same point: two would lie over each other
const MOST = 9; // backups in a bubble

export const hour = (at: number) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const day = (at: number) => new Date(at).toLocaleDateString(language, { month: "long", day: "numeric" });

export type Planned = { job: JobView; at: number; end: number; state: State };
// Every backup of the coming day, on all PCs. One that never ran, or ran in no time, counts as a minute.
export function planOf(jobs: JobView[], exact: number): Planned[] {
  const now = Math.floor(exact / MINUTE) * MINUTE;
  return jobs.flatMap((job) => turns(job, now, now + SPAN).filter(({ at }) => at <= now + SPAN).map(({ at, state }): Planned => {
    const gone = state === "running" && job.progress ? Math.max(0, now - job.progress.began) : 0;
    return { job, at, end: at + Math.max(MINUTE, (job.durationMs ?? 0) - gone), state };
  })).sort((a, b) => a.at - b.at || a.end - b.end);
}

// The first one that is to begin. Of the many only those that can be it are looked at closely.
export function nextOf(jobs: JobView[], exact: number): Planned | undefined {
  const now = Math.floor(exact / MINUTE) * MINUTE, begins = (job: JobView) => (job.enabled && !job.draft && job.next ? Math.max(Date.parse(job.next), now) : Infinity);
  const isBusy = ({ status }: JobView) => status === "running" || status === "queued";
  const soonest = jobs.reduce((least, job) => (isBusy(job) ? least : Math.min(least, begins(job))), Infinity);
  return planOf(jobs.filter((job) => isBusy(job) || begins(job) <= soonest), exact).find(({ state }) => state === "next");
}

// Which point is told of: the one under the mouse, or the one that was pressed until something else is.
function useTold() {
  const [told, tell] = useState<{ key: number; stays: boolean } | null>(null);
  const on = (key: number) => ({
    "aria-expanded": told?.key === key,
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === "mouse" && !told?.stays) tell({ key, stays: false }); },
    onPointerLeave: () => { if (!told?.stays) tell(null); },
    onClick: () => tell(told?.key === key && told.stays ? null : { key, stays: true }),
  });
  return { told: told?.key, on, close: () => tell(null) };
}

const ticksOf = (now: number) => {
  const d = new Date(now);
  return Array.from({ length: 25 }, (_, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1 + n).getTime()).filter((at) => at < now + SPAN && new Date(at).getHours() % EVERY === 0);
};
const x = (at: number, now: number) => `${Math.max(0, Math.min(100, ((at - now) / SPAN) * 100))}%`;

// The hours over the lines of all PCs. Midnight has the date of the day that begins.
export function Axis({ now }: { now: number }) {
  const ticks = ticksOf(now), near = (ticks[0] - now) / SPAN;
  return <span className={look.axis}>{near > 0.15 && <small data-now data-near={near < 0.22 || undefined}>지금</small>}{ticks.map((at) => <small key={at} style={{ insetInlineStart: x(at, now) }}>{new Date(at).getHours() ? new Date(at).toLocaleTimeString(language, { hour: "numeric" }) : new Date(at).toLocaleDateString(language, { month: "short", day: "numeric" })}</small>)}</span>;
}

const WORD: Record<State, string> = { running: "백업 중", queued: "차례 기다림", next: "예정" };

// The coming day of one PC: a point where a backup begins. The time stands over the next one. `all`: of every PC, for what runs at the same time; `runs`: how far the running one is, told in the place of the time.
export function Lane({ plan, all, now, runs, pcName }: { plan: Planned[]; all: () => Planned[]; now: number; runs?: number; pcName: (id: string) => string }) {
  const frame = useRef<HTMLSpanElement>(null);
  const { told, on, close } = useTold();
  const groups: Planned[][] = [];
  for (const one of plan) {
    const last = groups.at(-1);
    if (last && one.at - last[0].at < NEAR) last.push(one);
    else groups.push([one]);
  }
  const first = runs === undefined ? groups.findIndex((group) => group[0].state === "next") : 0, group = told === undefined ? undefined : groups[told];
  const meets = group && all().filter((o) => !group.some(({ job, at, state }) => job === o.job && at === o.at && state === o.state) && group.some((one) => o.at < one.end && one.at < o.end));
  return (
    <span ref={frame} className={look.lane}>
      {ticksOf(now).map((at) => <u key={at} data-night={!new Date(at).getHours() || undefined} style={{ insetInlineStart: x(at, now) }} />)}
      {groups.map((group, i) => (
        <button key={`${group[0].job.id} ${group[0].state === "next" ? group[0].at : group[0].state}`} type="button" className={look.point} data-runs={group[0].state !== "next" || undefined} data-many={group.length > 1 || undefined} style={{ insetInlineStart: x(group[0].at, now) }}
          aria-label={group.map((one) => `${hour(one.at)} ${nameOf(one.job)}`).join(", ")} {...on(i)}>
          <i>{group.length > 1 ? group.length : ""}</i>{i === first && <time>{runs === undefined ? hour(group[0].at) : `${runs}%`}</time>}
        </button>
      ))}
      {group && <Bubble key={told} frame={frame} onClose={close}>
        <div className={look.told}>
          <h4>{day(group[0].at)}</h4>
          <ul>{group.slice(0, MOST).map((one) => <li key={`${one.job.id} ${one.at}`} data-kind={one.job.type}><Icon type={one.job.type} /><b>{nameOf(one.job)}</b><time>{one.state === "next" ? hour(one.at) : ""}</time><span>{one.state === "next" && one.job.durationMs ? `약 ${took(one.job.durationMs)}` : WORD[one.state]}</span></li>)}</ul>
          {group.length > MOST && <p>외 {group.length - MOST}개</p>}
          {!!meets?.length && <p><b>같은 시간에 겹침</b>{meets.slice(0, 3).map((o) => <span key={`${o.job.id} ${o.at}`}>{nameOf(o.job)}<small><Sign of="pc" />{pcName(o.job.pc ?? "")}</small></span>)}{meets.length > 3 && <span>외 {meets.length - 3}개</span>}</p>}
        </div>
      </Bubble>}
    </span>
  );
}

export type Day = { at: number; all: { job: JobView; ok: boolean }[] };
// The last seven days of one PC, today at the end.
export function Week({ days }: { days: Day[] }) {
  const frame = useRef<HTMLSpanElement>(null);
  const { told, on, close } = useTold();
  const name = (at: number) => new Date(at).toLocaleDateString(language, { month: "long", day: "numeric", weekday: "short" });
  const one = told === undefined ? undefined : days[told], all = one ? [...one.all].sort((a, b) => Number(a.ok) - Number(b.ok)) : [];
  return (
    <span ref={frame} className={look.days}>
      {days.map(({ at, all }, i) => { const bad = all.filter(({ ok }) => !ok).length; return <button key={at} type="button" className={look.date} aria-label={[name(at), all.length > bad && `성공 ${all.length - bad}`, bad && `실패 ${bad}`].filter(Boolean).join(" · ")} {...on(i)}><i data-how={bad ? "bad" : all.length ? "ok" : undefined} /></button>; })}
      {one && <Bubble key={told} frame={frame} onClose={close}>
        <div className={look.told}>
          <h4>{name(one.at)}<small>{all.length ? "" : "백업한 것 없음"}</small></h4>
          {all.length > 0 && <ul>{all.slice(0, MOST).map(({ job, ok }) => <li key={job.id} data-kind={job.type}><Icon type={job.type} /><b>{nameOf(job)}</b><time /><span data-how={ok ? "ok" : "bad"}>{ok ? "성공" : "실패"}</span></li>)}</ul>}
          {all.length > MOST && <p>외 {all.length - MOST}개</p>}
        </div>
      </Bubble>}
    </span>
  );
}
