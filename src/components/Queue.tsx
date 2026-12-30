import Tip from "./Tip";
import { block } from "./explain";
import { type CSSProperties, Fragment, useEffect, useMemo, useRef, useState } from "react";
import { language, tr } from "@/i18n";
import type { JobView } from "@/lib/types";
import styles from "./Queue.module.css";
import form from "./Backups.module.css";
import { bytes, date, time, took } from "./format";
import Arrow from "./Arrow";
import Bubble, { Says } from "./Bubble";
import { useChatter } from "./chatter";
import Icon, { Sign } from "./Icon";
import Going, { About, backupFacts, Done } from "./Going";
import Drills from "./Drills";
import Fold from "./Fold";
import More from "./More";
import look from "./Going.module.css";
import { nameOf } from "./kinds";
import Popup from "./Popup";
import { type State, type Turn, turns } from "./turns";
import { useShuffle } from "./shuffle";

const LINE = 7; // days in the line at the top, only those with a backup
const LIST = 30; // days in the popup
const FEW = 4; // pictures in a small box
const BRIEF = "backup-queue-brief";
const FIT = 3; // backups in a box of the line
const SOME = 200; // of a long list are in the page, and as many more whenever its end is reached

const near = new Intl.RelativeTimeFormat(language, { numeric: "auto" }); // today and tomorrow in every language
const hour = (at: number) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const RANK: State[] = ["running", "queued", "next"];
const WORD: Record<State, string> = { running: "백업 중", queued: "차례 기다림", next: "" };
// What runs is seen before what comes.
const sorted = (list: Turn[]) => [...list].sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state));
const idOf = (t: Turn) => `${t.job.id}-${t.at}`;
// The same backup of a day keeps its place name while it comes, runs and is done.
const names = new WeakMap<Turn, string>();
const placeOf = (t: Turn) => names.get(t)!;

// What is told of one backup of a day, or of one that is done.
function Told({ job, pc, facts }: { job: JobView; pc?: string; facts: [string, string][] }) {
  return (
    <div className={look.about} data-kind={job.type}>
      <header><span><Icon type={job.type} /></span><b>{nameOf(job)}</b>{pc && <small>{pc}</small>}</header>
      <dl>{facts.map(([name, value]) => <Fragment key={name}><dt>{name}</dt><dd>{value}</dd></Fragment>)}</dl>
    </div>
  );
}
function Turned({ turn: { job, at, state }, pc, day }: { turn: Turn; pc?: string; day: string }) {
  if (state !== "next") return <About job={job} pc={pc} />;
  return <Told job={job} pc={pc} facts={[["다음 백업", `${day} ${hour(at)}`], ["걸린 시간", job.durationMs ? `지난번 ${took(job.durationMs)}` : "\u00a0"], ...backupFacts(job)]} />;
}

// What is planned on these days, one after the other, without the days that have nothing. `ranked`: with what runs first.
function planned(jobs: JobView[], now: number, days: Date[]) {
  const ends = days.map((day) => new Date(day).setHours(24, 0, 0, 0)), lists = days.map((): Turn[] => []);
  for (const job of jobs) {
    let n = 0, nth = 0;
    for (const t of turns(job, now, ends[days.length - 1] - 1000).sort((a, b) => a.at - b.at)) {
      while (n < days.length && t.at >= ends[n]) { n++; nth = 0; }
      if (n < days.length) names.set(t, `${job.id} ${days[n].toDateString()} ${nth++}`);
      lists[n]?.push(t);
    }
  }
  return days.map((day, n) => { const list = lists[n].sort((a, b) => a.at - b.at); return { day, n, list, ranked: sorted(list) }; }).filter(({ list }) => list.length);
}

// The queue of all backups, of every PC whatever is shown below: a line of the coming days at the top, and in a popup what comes after.
export default function Queue({ jobs, pcOf, onAll, ready }: { jobs: JobView[]; pcOf?: (job: JobView) => string; onAll?: () => void; ready: number }) {
  const running = !ready && jobs.length > 0 && jobs.every((j) => j.status === "running" || j.status === "queued");
  const none = ready ? "" : !jobs.length ? "등록된 백업 없음" : jobs.every((j) => j.draft) ? "설정 필요"
    : running ? "이미 백업 중이거나 차례를 기다리는 중" : `백업 카드 ${ready}개를 차례로 백업`;
  const [asks, setAsks] = useState(false); // before all of them begin
  const every = useRef<HTMLSpanElement>(null);
  const [now, setNow] = useState(Date.now);
  const [open, setOpen] = useState(false);
  const schedule = useRef<HTMLOListElement>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [brief, setBrief] = useState(() => { try { return localStorage.getItem(BRIEF) === "yes"; } catch { return false; } }); // each day in one small box
  const [whole, setWhole] = useState<string | null>(null); // the day of which all are told
  const [picked, pick] = useState<string | null>(null); // the backup of a day that is told of
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const days = useMemo(() => Array.from({ length: LIST }, (_, n) => { const day = new Date(now); day.setHours(12, 0, 0, 0); day.setDate(day.getDate() + n); return day; }), [now]);
  // All days are only worked out when they are looked at, or when the first ones are not enough for the line.
  const full = useMemo(() => { const few = planned(jobs, now, days.slice(0, LINE)); return open || few.length < LINE ? planned(jobs, now, days) : few; }, [jobs, now, days, open]);
  const line = full.slice(0, LINE);
  const day = line.find((one) => one.day.toDateString() === whole);
  const one = picked && (day ? [day] : line).flatMap(({ list }) => list.filter((t) => placeOf(t) === picked))[0];
  const selected = detail && full.flatMap(({ list }) => list.filter((t) => placeOf(t) === detail))[0];
  const [most, setMost] = useState(SOME); // of the open list, so many are in the page
  const begins = [0]; // how many are planned before each day
  for (const { list } of full) begins.push(begins[begins.length - 1] + list.length);
  const preview = (t: Turn) => ({
    head: [tr(WORD[t.state] || "예정"), nameOf(t.job), pcOf?.(t.job)].filter(Boolean).join(", "),
    at: t.state === "next" ? new Date(t.at).toISOString() : t.job.progress?.began ? new Date(t.job.progress.began).toISOString() : undefined,
  });
  const accessibleName = (t: Turn) => {
    const { head, at } = preview(t);
    return [head, at ? time(at) : ""].filter(Boolean).map(tr).join(", ");
  };
  const closeDay = () => { setWhole(null); pick(null); setMost(SOME); };
  const closeSchedule = () => { setOpen(false); setDetail(null); setMost(SOME); };
  const next = useMemo(() => { for (const { list } of full) for (const t of list) if (t.state === "next") return t; }, [full]);
  const dayName = (at: number) => { const n = days.findIndex((d) => d.toDateString() === new Date(at).toDateString()); return n >= 0 && n < 2 ? near.format(n, "day") : date(at); };
  // Everybody in the line at the top can speak.
  const seen = (brief ? [] : line).flatMap(({ n, list, ranked }) => ranked.slice(0, list.length > FIT ? FIT - 1 : FIT).map((t) => ({ id: idOf(t), job: t.job, mood: t.state, days: n })));
  const said = useChatter(seen);
  const frame = useRef<HTMLElement>(null);
  const small = useRef<HTMLOListElement>(null);
  const row = useRef<HTMLOListElement>(null);
  const gone = useRef<HTMLDivElement>(null);
  useShuffle(row, gone);
  const label = (day: Date, n: number) => <>{n < 2 && <><b>{near.format(n, "day")}{language === "ko" && <i> 백업</i>}</b> </>}<span>{date(day, n > 1)}</span></>;
  return (
    <section ref={frame} data-tour="queue" className={`${styles.queue} ${pcOf ? styles.several : ""}`} aria-labelledby="queue-title">
      <header className={styles.band}>
        <span className={styles.sign}><Sign of="queue" /></span>
        <h2 id="queue-title">백업 일정</h2>
        {next && <p>다음 백업 <b>{`${dayName(next.at)} ${hour(next.at)}`}</b> {nameOf(next.job)}</p>}
        {onAll && <span ref={every} className={styles.all}>
          <button type="button" className={styles.size} {...block(none, running && !jobs.every((j) => j.draft))} aria-expanded={asks} onClick={() => setAsks(!asks)}><Sign of="run" />전체 지금 백업</button>
          {asks && ready > 0 && <Bubble frame={every} onClose={() => setAsks(false)}>
            <div className={form.sure}>
              <b>{`백업 카드 ${ready}개`}</b>
              <div>
                <button type="button" onClick={() => setAsks(false)}>취소</button>
                <button type="button" onClick={() => { setAsks(false); onAll(); }}>시작</button>
              </div>
            </div>
          </Bubble>}
        </span>}
        <button type="button" className={styles.more} aria-haspopup="dialog" onClick={() => setOpen(true)}>더보기</button>
        <Arrow open={!brief} onTurn={() => { closeDay(); setBrief(!brief); try { localStorage.setItem(BRIEF, brief ? "no" : "yes"); } catch { /* until the page closes */ } }} />
      </header>
      <Going jobs={jobs} pcOf={pcOf} onMore={() => setOpen(true)} />
      <Done jobs={jobs} now={now} pcOf={pcOf} tell={(job, e) => {
        const facts: [string, string][] = [["결과", e.ok ? "성공" : "실패"], ["시작 시각", time(e.at)], ["걸린 시간", took(e.durationMs)]];
        if (!e.ok) facts.push(["이유", e.message]);
        else if (e.size !== undefined) facts.push(["백업 용량", bytes(e.size)]);
        return <Told job={job} pc={pcOf?.(job)} facts={[...facts, ...backupFacts(job, false)]} />;
      }} />
      <Drills jobs={jobs} pcOf={pcOf} />
      {!line.length && <div className={brief ? styles.little : styles.none} />}
      {line.length > 0 && <Fold open={brief} lazy><ol ref={small} className={styles.brief}>
        {line.map(({ day, n, list, ranked }, i) => (
          <li key={day.toDateString()}>
            <button type="button" className={i === 0 ? styles.near : undefined} aria-expanded={whole === day.toDateString()} onClick={() => { pick(null); setWhole(whole === day.toDateString() ? null : day.toDateString()); }}>
              <span className={styles.date}>{label(day, n)}</span>
              <span className={styles.icons}
                onClickCapture={(e) => { if ((e.target as Element).closest("[aria-pressed]")) closeDay(); }}
                onKeyDownCapture={(e) => { if (e.key === "Enter" || e.key === " ") closeDay(); }}>{ranked.slice(0, list.length > FEW ? FEW - 1 : FEW).map((t) => <Tip pin activateOnly key={placeOf(t)} {...preview(t)} data-kind={t.job.type} className={styles[t.state]}><Icon type={t.job.type} /></Tip>)}{list.length > FEW && <small>+{list.length - FEW + 1}</small>}</span>
            </button>
          </li>
        ))}
      </ol></Fold>}
      {line.length > 0 && <Fold open={!brief} lazy><div className={styles.frame}><ol ref={row} className={styles.days} style={{ "--days": line.length } as CSSProperties}>
        {line.map(({ day, n, ranked: list }, i) => {
          return (
            <li key={day.toDateString()} data-day={day.toDateString()} className={i === 0 ? styles.first : undefined} style={{ "--nth": i } as CSSProperties}>
              <p className={styles.day}>{label(day, n)}</p>
              {list.slice(0, list.length > FIT ? FIT - 1 : FIT).map((t, i) => (
                <button type="button" key={placeOf(t)} data-item={placeOf(t)} data-kind={t.job.type} data-one={idOf(t)} className={`${styles[t.state]} ${n > 1 ? styles.asleep : ""} ${said?.id === idOf(t) ? styles.speaks : ""}`} style={{ "--turn": `${(n * 1.7 + i * 2.9) % 8}s` } as CSSProperties} aria-label={accessibleName(t)} aria-expanded={!whole && picked === placeOf(t)} onClick={() => { setWhole(null); pick(!whole && picked === placeOf(t) ? null : placeOf(t)); }}>
                  <i className={styles.face} aria-hidden="true" /><span>{nameOf(t.job)}<time>{t.state === "running" ? "지금" : hour(t.at)}</time>{pcOf && <small>{pcOf(t.job)}</small>}</span>
                </button>
              ))}
              {list.length > FIT && <button type="button" className={styles.rest} aria-expanded={whole === day.toDateString()} onClick={() => { pick(null); setWhole(whole === day.toDateString() ? null : day.toDateString()); }}>외 {list.length - FIT + 1}개</button>}
            </li>
          );
        })}
      </ol><div ref={gone} className={`${styles.days} ${styles.gone}`} aria-hidden="true" /></div></Fold>}
      {day && !one && <Bubble info key={whole} frame={brief ? small : row} onClose={closeDay}>
        <div className={styles.whole}>
          <h3>{label(day.day, day.n)}<strong>{day.list.length}개</strong></h3>
          <ul className={styles.list}><li>{day.ranked.slice(0, most).map((t) => (
            <button type="button" key={placeOf(t)} data-kind={t.job.type} className={styles[t.state]} onClick={() => pick(placeOf(t))}>
              <time>{t.state === "running" ? "지금" : hour(t.at)}</time><Icon type={t.job.type} /><span>{nameOf(t.job)}{pcOf && <em>{pcOf(t.job)}</em>}</span><small>{WORD[t.state]}</small>
            </button>
          ))}{day.list.length > most && <More key={most} onMore={() => setMost(most + SOME)} />}</li></ul>
        </div>
      </Bubble>}
      {one && <Bubble info key={picked} frame={brief ? small : row} onClose={closeDay}><Turned turn={one} pc={pcOf?.(one.job)} day={dayName(one.at)} /></Bubble>}
      {said && !day && !one && seen.some((one) => one.id === said.id) && <Says key={`${said.id}${said.text}`} frame={frame} at={`[data-one="${said.id}"] i`}>{said.text}</Says>}
      {open && (
        <Popup title={`백업 일정 (${LIST}일)`} sign="queue" onClose={closeSchedule}>
            {!full.length && <p className={form.nothing}>예정된 백업 없음</p>}
            <ol ref={schedule} className={styles.list}>
              {full.map(({ day, n, list }, i) => { const before = begins[i]; return before < most && (
                <li key={day.toDateString()} className={n === 0 ? styles.today : undefined}>
                  <h3>{label(day, n)}</h3>
                  {list.slice(0, most - before).map((t) => (
                    <button type="button" key={placeOf(t)} data-kind={t.job.type} className={styles[t.state]} aria-expanded={detail === placeOf(t)} onClick={() => setDetail(detail === placeOf(t) ? null : placeOf(t))}>
                      <time>{t.state === "running" ? "지금" : hour(t.at)}</time>
                      <Icon type={t.job.type} />
                      <span>{nameOf(t.job)}{pcOf && <em>{pcOf(t.job)}</em>}</span>
                      <small>{WORD[t.state] || (t.job.durationMs !== null && t.job.durationMs > 0 ? `약 ${took(t.job.durationMs)}` : "")}</small>
                    </button>
                  ))}
                </li>
              ); })}
              {begins[full.length] > most && <More key={most} onMore={() => setMost(most + SOME)} />}
            </ol>
            {selected && <Bubble info key={detail} frame={schedule} onClose={() => setDetail(null)}>
              <Turned turn={selected} pc={pcOf?.(selected.job)} day={dayName(selected.at)} />
            </Bubble>}
        </Popup>
      )}
    </section>
  );
}
