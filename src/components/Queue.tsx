import { type CSSProperties, useEffect, useRef, useState } from "react";
import { language } from "@/i18n";
import type { JobView } from "@/lib/types";
import styles from "./Queue.module.css";
import form from "./Backups.module.css";
import { took } from "./format";
import Bubble, { Says } from "./Bubble";
import { useChatter } from "./chatter";
import Icon, { Sign } from "./Icon";
import Going, { About, Done } from "./Going";
import look from "./Going.module.css";
import { nameOf } from "./kinds";
import Popup from "./Popup";
import { useShuffle } from "./shuffle";
import Steady from "./Steady";
import { trouble } from "./trouble";

const LINE = 7; // days in the line at the top, only those with a backup
const LIST = 30; // days in the popup
const FEW = 4; // pictures in a small box
const BRIEF = "backup-queue-brief";
const FIT = 3; // backups in a box of the line

type State = "running" | "queued" | "ok" | "failed" | "off" | "next";
type Turn = { job: JobView; at: number; state: State };

// When a backup was today and will be until then. The first time comes from the program, the ones after it from the settings.
function turns(job: JobView, now: number, until: number): Turn[] {
  if (job.draft) return [];
  const today = new Date(now).toDateString();
  const all: Turn[] = job.log.filter((e) => !e.cancelled && new Date(e.at).toDateString() === today).map((e) => ({ job, at: Date.parse(e.at), state: e.ok ? "ok" : "failed" })); // what somebody cancelled is only in the log
  const busy = job.status === "running" || job.status === "queued";
  if (busy) all.push({ job, at: now, state: job.status === "running" ? "running" : "queued" });
  if (!job.enabled || !job.next) return all;
  const first = Date.parse(job.next);
  if (!busy || first > now) all.push({ job, at: Math.max(first, now), state: "next" });
  const [hour, minute] = (job.time ?? "").split(":").map(Number);
  for (let n = 1; ; n++) {
    const day = new Date(first);
    day.setDate(day.getDate() + n);
    if (job.time) day.setHours(hour, minute, 0, 0);
    if (day.getTime() > until) return all;
    if (day.getTime() > now && (job.weekdays?.length ? job.weekdays.includes(day.getDay()) : n % Math.max(1, job.days) === 0)) all.push({ job, at: day.getTime(), state: "next" });
  }
}

const near = new Intl.RelativeTimeFormat(language, { numeric: "auto" }); // today and tomorrow in every language
const hour = (at: number) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const RANK: State[] = ["running", "queued", "next", "failed", "off", "ok"];
const WORD: Record<State, string> = { running: "백업 중", queued: "차례 기다림", ok: "성공", failed: "실패", off: "취소됨", next: "" };
// What runs, comes or went wrong is seen before what is done.
const sorted = (list: Turn[]) => [...list].sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state));
const idOf = (t: Turn) => `${t.job.id}-${t.at}`;
// The same backup of a day keeps its place name while it comes, runs and is done.
const placeOf = (t: Turn, day: Turn[]) => `${t.job.id} ${new Date(t.at).toDateString()} ${day.filter((o) => o.job === t.job).indexOf(t)}`;

// What is told of one backup of a day.
function Turned({ turn: { job, at, state }, pc, day, onShow }: { turn: Turn; pc?: string; day: string; onShow: () => void }) {
  if (state === "running" || state === "queued") return <About job={job} pc={pc} onShow={onShow} />;
  const entry = state === "next" ? undefined : job.log.find((e) => Date.parse(e.at) === at);
  return (
    <div className={look.about} data-kind={job.type}>
      <header><span><Icon type={job.type} /></span><b>{nameOf(job)}</b>{pc && <small>{pc}</small>}</header>
      <dl>
        <dt>{entry ? "결과" : "다음 백업"}</dt><dd>{entry ? WORD[state] : `${day} ${hour(at)}`}</dd>
        {entry && <><dt>시작 시각</dt><dd>{`${day} ${hour(at)}`}</dd></>}
        <dt>걸린 시간</dt><dd>{entry ? took(entry.durationMs) : job.durationMs ? `지난번 ${took(job.durationMs)}` : "\u00a0"}</dd>
        {entry && !entry.ok && <><dt>이유</dt><dd>{entry.message}</dd></>}
      </dl>
      <footer><button type="button" className={look.first} onClick={onShow}><Sign of="open" />백업 카드로 이동</button></footer>
    </div>
  );
}

// The queue of all backups, of every PC whatever is shown below: a line of the coming days at the top, and in a popup what comes after.
export default function Queue({ jobs, pcOf, onShow, onAll, ready }: { jobs: JobView[]; pcOf?: (job: JobView) => string; onShow: (job: JobView) => void; onAll?: () => void; ready: number }) {
  const [asks, setAsks] = useState(false); // before all of them begin
  const every = useRef<HTMLSpanElement>(null);
  const [now, setNow] = useState(Date.now);
  const [open, setOpen] = useState(false);
  const [brief, setBrief] = useState(() => { try { return localStorage.getItem(BRIEF) === "yes"; } catch { return false; } }); // each day in one small box
  const [whole, setWhole] = useState<string | null>(null); // the day of which all are told
  const [picked, pick] = useState<string | null>(null); // the backup of a day that is told of
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const days = Array.from({ length: LIST }, (_, n) => { const day = new Date(now); day.setHours(12, 0, 0, 0); day.setDate(day.getDate() + n); return day; });
  const end = new Date(days[LIST - 1]).setHours(23, 59, 59);
  const all = jobs.flatMap((job) => turns(job, now, end)).sort((a, b) => a.at - b.at);
  const on = (day: Date) => all.filter((t) => new Date(t.at).toDateString() === day.toDateString());
  const full = days.map((day, n) => ({ day, n, list: on(day) })).filter(({ list }) => list.length);
  const line = full.slice(0, LINE);
  const day = line.find((one) => one.day.toDateString() === whole);
  const one = (brief ? [] : line).flatMap(({ list }) => list.filter((t) => placeOf(t, list) === picked))[0];
  const next = all.find((t) => t.state === "next");
  const dayName = (at: number) => { const n = days.findIndex((d) => d.toDateString() === new Date(at).toDateString()); const past = Math.round((new Date(at).setHours(12, 0, 0, 0) - days[0].getTime()) / 86_400_000); return past === -1 || (n >= 0 && n < 2) ? near.format(past === -1 ? -1 : n, "day") : new Date(at).toLocaleDateString(language, { month: "short", day: "numeric" }); };
  // Everybody in the line at the top can speak.
  const seen = (brief ? [] : line).flatMap(({ n, list }) => sorted(list).slice(0, list.length > FIT ? FIT - 1 : FIT).map((t) => ({ id: idOf(t), job: t.job, mood: t.state, days: n })));
  const said = useChatter(seen);
  const frame = useRef<HTMLElement>(null);
  const small = useRef<HTMLOListElement>(null);
  const row = useRef<HTMLOListElement>(null);
  const gone = useRef<HTMLDivElement>(null);
  useShuffle(row, gone);
  const label = (day: Date, n: number) => <>{n < 2 && <><b>{near.format(n, "day")}{language === "ko" && <i> 백업</i>}</b> </>}<span>{day.toLocaleDateString(language, { year: n < 2 && language !== "ko" ? undefined : "numeric", month: "numeric", day: "numeric" }).replace(/\.$/, "")}</span></>;
  return (
    <section ref={frame} data-tour="queue" className={`${styles.queue} ${pcOf ? styles.several : ""}`} aria-labelledby="queue-title">
      <header className={styles.band}>
        <span className={styles.sign}><Sign of="queue" /></span>
        <h2 id="queue-title">백업 일정</h2>
        {jobs.filter(trouble).map((job) => <button key={job.id} type="button" className={styles.alarm} onClick={() => onShow(job)}><b>{trouble(job)}</b> <span>{nameOf(job)}{pcOf && ` · ${pcOf(job)}`}</span></button>)}
        {next && <p>다음 백업 <b>{`${dayName(next.at)} ${hour(next.at)}`}</b> {nameOf(next.job)}</p>}
        {onAll && <span ref={every} className={styles.all}>
          <button type="button" className={styles.size} disabled={!ready} aria-expanded={asks} onClick={() => setAsks(!asks)}><Sign of="run" />전체 지금 백업</button>
          {asks && <Bubble frame={every} onClose={() => setAsks(false)}>
            <div className={form.sure}>
              <b>{`백업 카드 ${ready}개를 차례로 백업`}</b>
              <p>{pcOf ? "모든 PC의 백업 카드. 자동 백업이 꺼진 것도 포함" : "자동 백업이 꺼진 것도 포함"}</p>
              <div>
                <button type="button" onClick={() => setAsks(false)}>취소</button>
                <button type="button" onClick={() => { setAsks(false); onAll(); }}>시작</button>
              </div>
            </div>
          </Bubble>}
        </span>}
        <button type="button" className={styles.size} aria-pressed={brief} onClick={() => { setWhole(null); pick(null); setBrief(!brief); try { localStorage.setItem(BRIEF, brief ? "no" : "yes"); } catch { /* until the page closes */ } }}><Steady of={["간략히 보기", "모두 펼치기"]} now={brief ? "모두 펼치기" : "간략히 보기"} /></button>
        <button type="button" className={styles.more} aria-haspopup="dialog" onClick={() => setOpen(true)}>더보기</button>
      </header>
      <Going jobs={jobs} pcOf={pcOf} onShow={onShow} onMore={() => setOpen(true)} />
      <Done jobs={jobs} now={now} pcOf={pcOf} tell={(job, at) => <Turned turn={{ job, at, state: job.log.find((e) => Date.parse(e.at) === at)?.ok ? "ok" : "failed" }} pc={pcOf?.(job)} day={dayName(at)} onShow={() => onShow(job)} />} />
      {!line.length && <div className={brief ? styles.little : styles.none} />}
      {line.length > 0 && brief && <ol ref={small} className={styles.brief}>
        {line.map(({ day, n, list }, i) => (
          <li key={day.toDateString()}>
            <button type="button" className={i === 0 ? styles.near : undefined} aria-expanded={whole === day.toDateString()} onClick={() => setWhole(whole === day.toDateString() ? null : day.toDateString())}>
              <span className={styles.date}>{label(day, n)}</span>
              <span className={styles.icons}>{sorted(list).slice(0, list.length > FEW ? FEW - 1 : FEW).map((t) => <i key={placeOf(t, list)} data-kind={t.job.type} className={styles[t.state]}><Icon type={t.job.type} /></i>)}{list.length > FEW && <small>+{list.length - FEW + 1}</small>}</span>
            </button>
          </li>
        ))}
      </ol>}
      {line.length > 0 && !brief && <div className={styles.frame}><ol ref={row} className={styles.days} style={{ "--days": line.length } as CSSProperties}>
        {line.map(({ day, n, list: unsorted }, i) => {
          const list = sorted(unsorted);
          return (
            <li key={day.toDateString()} data-day={day.toDateString()} className={i === 0 ? styles.first : undefined} style={{ "--nth": i } as CSSProperties}>
              <p className={styles.day}>{label(day, n)}</p>
              {list.slice(0, list.length > FIT ? FIT - 1 : FIT).map((t, i) => (
                <button type="button" key={placeOf(t, unsorted)} data-item={placeOf(t, unsorted)} data-kind={t.job.type} data-one={idOf(t)} className={`${styles[t.state]} ${n > 1 ? styles.asleep : ""} ${said?.id === idOf(t) ? styles.speaks : ""}`} style={{ "--turn": `${(n * 1.7 + i * 2.9) % 8}s` } as CSSProperties} title={[hour(t.at), nameOf(t.job), pcOf?.(t.job), WORD[t.state]].filter(Boolean).join(" ")} aria-expanded={picked === placeOf(t, unsorted)} onClick={() => { setWhole(null); pick(picked === placeOf(t, unsorted) ? null : placeOf(t, unsorted)); }}>
                  <i className={styles.face} aria-hidden="true" /><span>{nameOf(t.job)}<time>{t.state === "running" ? "지금" : hour(t.at)}</time>{pcOf && <small>{pcOf(t.job)}</small>}</span>
                </button>
              ))}
              {list.length > FIT && <button type="button" className={styles.rest} aria-expanded={whole === day.toDateString()} onClick={() => { pick(null); setWhole(whole === day.toDateString() ? null : day.toDateString()); }}>외 {list.length - FIT + 1}개</button>}
            </li>
          );
        })}
      </ol><div ref={gone} className={`${styles.days} ${styles.gone}`} aria-hidden="true" /></div>}
      {day && <Bubble key={whole} frame={brief ? small : row} onClose={() => setWhole(null)}>
        <div className={styles.whole}>
          <h3>{label(day.day, day.n)}<strong>{day.list.length}개</strong></h3>
          <ul className={styles.list}><li>{sorted(day.list).map((t) => (
            <button type="button" key={placeOf(t, day.list)} data-kind={t.job.type} className={styles[t.state]} onClick={() => { setWhole(null); onShow(t.job); }}>
              <time>{t.state === "running" ? "지금" : hour(t.at)}</time><Icon type={t.job.type} /><span>{nameOf(t.job)}{pcOf && <em>{pcOf(t.job)}</em>}</span><small>{WORD[t.state]}</small>
            </button>
          ))}</li></ul>
        </div>
      </Bubble>}
      {one && <Bubble key={picked} frame={row} onClose={() => pick(null)}><Turned turn={one} pc={pcOf?.(one.job)} day={dayName(one.at)} onShow={() => { pick(null); onShow(one.job); }} /></Bubble>}
      {said && !day && !one && seen.some((one) => one.id === said.id) && <Says key={`${said.id}${said.text}`} frame={frame} at={`[data-one="${said.id}"] i`}>{said.text}</Says>}
      {open && (
        <Popup title={`백업 일정 (앞으로 ${LIST}일)`} sign="queue" onClose={() => setOpen(false)}>
            {!all.length && <p className={form.nothing}>예정된 백업 없음</p>}
            <ol className={styles.list}>
              {full.map(({ day, n, list }) => (
                <li key={day.toDateString()} className={n === 0 ? styles.today : undefined}>
                  <h3>{label(day, n)}</h3>
                  {list.map((t) => (
                    <button type="button" key={`${t.job.id} ${t.at}`} data-kind={t.job.type} className={styles[t.state]} onClick={() => { setOpen(false); onShow(t.job); }}>
                      <time>{t.state === "running" ? "지금" : hour(t.at)}</time>
                      <Icon type={t.job.type} />
                      <span>{nameOf(t.job)}{pcOf && <em>{pcOf(t.job)}</em>}</span>
                      <small>{WORD[t.state] || (t.job.durationMs !== null && t.job.durationMs > 0 ? `약 ${took(t.job.durationMs)}` : "")}</small>
                    </button>
                  ))}
                </li>
              ))}
            </ol>
        </Popup>
      )}
    </section>
  );
}
