import { type CSSProperties, useEffect, useRef, useState } from "react";
import { language } from "@/i18n";
import type { JobView, PcView } from "@/lib/types";
import look from "./BoardDay.module.css";
import Bubble from "./Bubble";
import { took } from "./format";
import about from "./Going.module.css";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { type State, turns } from "./turns";

const HOUR = 3_600_000, MINUTE = 60_000;
const SPAN = 24 * HOUR;
const EVERY = 3; // hours between two lines
const LEAST = 780, FIRST = 800; // px: no narrower than this, then it is moved sideways; and what is taken until it was measured
const TEXT = [84, 230]; // px a backup takes with its time and name: at least, at most
const DATE = 96; // px for a date

const hour = (at: number) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const day = (at: number) => new Date(at).toLocaleDateString(language, { month: "long", day: "numeric" });

type One = { key: string; job: JobView; pc: string; at: number; end: number; state: State; meets: boolean };
type Meet = { key: string; at: number; bands: { at: number; end: number }[]; all: One[] };

// Every backup until then. One that never ran, or ran in no time, counts as a minute.
function plan(list: PcView[], jobs: JobView[], now: number): One[] {
  const known = new Set(list.map((p) => p.id));
  return jobs.filter((job) => known.has(job.pc ?? "")).flatMap((job) => turns(job, now, now + SPAN).filter(({ at }) => at <= now + SPAN).map(({ at, state }, i): One => {
    const gone = state === "running" && job.progress ? Math.max(0, now - job.progress.began) : 0;
    return { key: `${job.id} ${i}`, job, pc: job.pc ?? "", at, end: at + Math.max(MINUTE, (job.durationMs ?? 0) - gone), state, meets: false };
  })).sort((a, b) => a.at - b.at || a.end - b.end);
}

// Those that would run at the same time, on whatever PC, and from when to when that is.
function meetings(all: One[]): Meet[] {
  const found: Meet[] = [];
  let group: One[] = [], end = 0;
  const close = () => {
    if (group.length > 1) {
      const bands: Meet["bands"] = [];
      let last = group[0].end; // until when one of those before is still at it
      for (const one of group.slice(1)) {
        const to = Math.min(last, one.end), before = bands.at(-1);
        if (before && one.at <= before.end) before.end = Math.max(before.end, to);
        else bands.push({ at: one.at, end: to });
        last = Math.max(last, one.end);
      }
      found.push({ key: group[1].key, at: group[1].at, bands, all: group });
      for (const one of group) one.meets = true;
    }
    group = [];
  };
  for (const one of all) {
    if (group.length && one.at >= end) close();
    end = group.length ? Math.max(end, one.end) : one.end;
    group.push(one);
  }
  close();
  return found;
}

// Gives everything a line in which it covers nothing else.
function lanes<T extends { left: number; width: number }>(all: T[]): { put: (T & { lane: number })[]; count: number } {
  const ends: number[] = [];
  const put = [...all].sort((a, b) => a.left - b.left).map((one) => {
    const free = ends.findIndex((end) => end + 6 <= one.left), lane = free < 0 ? ends.length : free;
    ends[lane] = one.left + one.width;
    return { ...one, lane };
  });
  return { put, count: Math.max(1, ends.length) };
}

// About how wide a text is, in px.
const wide = (text: string) => [...text].reduce((n, c) => n + (c > "\u1100" ? 12 : 7.6), 0);

function Told({ one, pc, others, onShow }: { one: One; pc?: string; others: One[]; onShow: () => void }) {
  const rows: [string, string][] = [["예정 시각", one.state === "running" ? "지금" : `${day(one.at)} ${hour(one.at)}`], ["지난번 걸린 시간", one.job.durationMs ? took(one.job.durationMs) : "\u00a0"], ["겹치는 백업", others.length ? others.map((o) => nameOf(o.job)).join(", ") : "\u00a0"]];
  return (
    <div className={about.about} data-kind={one.job.type}>
      <header><span><Icon type={one.job.type} /></span><b className={look.whole}>{nameOf(one.job)}</b></header>
      {pc && <p className={look.on}>{pc}</p>}
      <dl>{rows.map(([name, value]) => <div key={name} className={about.pair}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <footer><button type="button" className={about.first} onClick={onShow}><Sign of="open" />백업 카드로 이동</button></footer>
    </div>
  );
}

// The coming day, a line for every PC: when which backup is planned. Those at the same time stand under one another and are marked all the way down.
export default function BoardDay({ list, jobs, now: exact, onShow }: { list: PcView[]; jobs: JobView[]; now: number; onShow: (job: JobView) => void }) {
  const now = Math.floor(exact / MINUTE) * MINUTE;
  const frame = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(FIRST);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const seen = new ResizeObserver(([it]) => setRoom(it.contentRect.width));
    seen.observe(track.current!);
    return () => seen.disconnect();
  }, []);
  const x = (at: number) => ((Math.min(at, now + SPAN) - now) / SPAN) * room;
  const all = plan(list, jobs, now), meets = meetings(all);
  const pcName = (id: string) => list.find((p) => p.id === id)?.name ?? "";
  const several = list.length > 1;

  const start = new Date(now);
  const ticks = Array.from({ length: 24 + EVERY }, (_, n) => new Date(start.getFullYear(), start.getMonth(), start.getDate(), start.getHours() + 1 + n).getTime()).filter((at) => at <= now + SPAN && new Date(at).getHours() % EVERY === 0);
  const night = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1).getTime(), turn = x(night);
  const box = (one: One) => {
    const from = x(one.at), bar = Math.max(4, x(one.end) - from);
    const text = Math.min(TEXT[1], Math.max(TEXT[0], 78 + wide(nameOf(one.job)))), width = Math.min(room, Math.max(text, bar));
    const left = Math.max(0, Math.min(from, room - width));
    return { one, left, width, off: Math.min(from - left, width - 4), bar: Math.min(bar, room - from) };
  };
  const top = lanes(meets.map((meet) => ({ meet, left: Math.max(0, Math.min(x(meet.at) - 23, room - 46)), width: 46 })));
  const told = all.find((one) => one.key === open), group = meets.find((meet) => `meet ${meet.key}` === open);
  const turnTo = (key: string) => setOpen(open === key ? null : key);
  const show = (job: JobView) => { setOpen(null); onShow(job); };
  return (
    <section className={look.day} aria-labelledby="day-title">
      <header><Sign of="queue" /><h2 id="day-title">앞으로 24시간</h2><span className={look.when}>{`${day(now)} ${hour(now)} ~ ${day(now + SPAN)} ${hour(now + SPAN)}`}</span><span className={look.sums}><span className={look.key}><i aria-hidden="true" />지난번 걸린 시간</span><span>예정된 백업 <b>{all.length}</b></span><span data-some={meets.length > 0 || undefined}>같은 시간에 겹침 <b>{meets.length}</b></span></span></header>
      <div ref={frame} className={look.scroll}>
        <div className={look.grid} style={{ "--least": `${LEAST}px` } as CSSProperties}>
          <div className={look.back} aria-hidden="true">
            {ticks.map((at) => <i key={at} data-night={at === night || undefined} style={{ insetInlineStart: x(at) }} />)}
            {meets.flatMap(({ bands }) => bands).map(({ at, end }) => <em key={at} style={{ insetInlineStart: x(at), width: Math.max(4, x(end) - x(at)) }} />)}
          </div>
          <div className={look.head}>
            <div className={look.side}><span>겹침</span></div>
            <div ref={track} className={look.axis} style={{ height: 46 + top.count * 27 }}>
              {turn >= DATE && <b style={{ insetInlineStart: 0 }}>{day(now)}</b>}
              <b style={{ insetInlineStart: Math.min(turn, room - DATE) }}>{day(night)}</b>
              {ticks.filter((at) => x(at) >= 20 && x(at) <= room - 20).map((at) => <time key={at} style={{ insetInlineStart: x(at) - 22 }}>{hour(at)}</time>)}
              {top.put.map(({ meet, left, lane }) => <button key={meet.key} type="button" aria-expanded={open === `meet ${meet.key}`} title={`${hour(meet.at)} 겹치는 백업 ${meet.all.length}개`} style={{ insetInlineStart: left, top: 45 + lane * 27 }} onClick={() => turnTo(`meet ${meet.key}`)}>{`${meet.all.length}개`}</button>)}
            </div>
          </div>
          {list.map((pc) => {
            const mine = lanes(all.filter((one) => one.pc === pc.id).map(box));
            return (
              <div key={pc.id} className={look.row} role="group" aria-label={pc.name} data-away={!pc.online || undefined}>
                <div className={look.side}><b title={pc.name}>{pc.name}</b>{!pc.online && <small>연결 끊김</small>}</div>
                <div className={look.line} style={{ height: 10 + mine.count * 34 }}>
                  {mine.put.map(({ one, left, width, off, bar, lane }) => (
                    <button key={one.key} type="button" data-kind={one.job.type} data-meets={one.meets || undefined} aria-expanded={open === one.key} title={[hour(one.at), nameOf(one.job), pc.name].join(" · ")} style={{ insetInlineStart: left, width, top: 5 + lane * 34 }} onClick={() => turnTo(one.key)}>
                      <i style={{ marginInlineStart: off, width: bar }} />
                      <span><Icon type={one.job.type} /><time>{one.state === "next" ? hour(one.at) : one.state === "running" ? "지금" : "대기"}</time><em>{nameOf(one.job)}</em></span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {told && <Bubble key={told.key} frame={frame} onClose={() => setOpen(null)}><Told one={told} pc={several ? pcName(told.pc) : undefined} others={meets.find((meet) => meet.all.includes(told))?.all.filter((o) => o !== told && o.at < told.end && told.at < o.end) ?? []} onShow={() => show(told.job)} /></Bubble>}
      {group && <Bubble key={group.key} frame={frame} onClose={() => setOpen(null)}>
        <div className={look.group}>
          <h3>{`${day(group.at)} ${hour(group.at)}`}<small>{`${group.all.length}개`}</small></h3>
          <div>{group.all.map((one) => <button key={one.key} type="button" data-kind={one.job.type} onClick={() => show(one.job)}><Icon type={one.job.type} /><time>{one.state === "next" ? hour(one.at) : one.state === "running" ? "지금" : "대기"}</time><span><b>{nameOf(one.job)}</b>{several && <small>{pcName(one.pc)}</small>}</span></button>)}</div>
        </div>
      </Bubble>}
    </section>
  );
}
