import { useCalendar } from "./calendar-clock";
import { block } from "./explain";
import { type CSSProperties, Fragment, useEffect, useMemo, useRef, useState } from "react";
import { language, tr } from "@/i18n";
import { type Lines, linesFor } from "@/lib/latest-lines";
import type { JobView } from "@/lib/types";
import styles from "./Queue.module.css";
import form from "./Backups.module.css";
import { bytes, date, time, took } from "./format";
import Arrow from "./Arrow";
import Bubble, { Says } from "./Bubble";
import { useChatter } from "./chatter";
import Icon, { Sign } from "./Icon";
import Going, { About, backupFacts, Done, useBusy } from "./Going";
import Drills from "./Drills";
import Fold from "./Fold";
import look from "./Going.module.css";
import { nameOf } from "./kinds";
import Popup from "./Popup";
import { isLate, type State, type Turn, turns } from "./turns";
import { useShuffle } from "./shuffle";
import { query } from "./paged";
import { realOnes } from "./day-window";
import { DAY_ROWS } from "@/lib/plan-sums";
import PageNumbers from "./PageNumbers";
import { askAll, type Crowd, heldCard, useHold, useVirtual } from "./virtual-line";

const LINE = 7; // days in the line at the top, only those with a backup
const LIST = 30; // days in the popup
const BRIEF = "backup-queue-brief";
const FIT = 3; // backups in a box of the line

const near = new Intl.RelativeTimeFormat(language, { numeric: "auto" }); // today and tomorrow in every language
const hour = (at: number) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const RANK: State[] = ["running", "queued", "next"];
const WORD: Record<State, string> = { running: "진행 중", queued: "차례 기다림", next: "예정" };
const wordOf = (t: Turn, now: number) => (isLate(t, now) ? "밀림" : WORD[t.state]);
const Word = ({ of, now }: { of: Turn; now: number }) => <em className={look.state} data-state={isLate(of, now) ? "late" : of.state}>{wordOf(of, now)}</em>;
// What runs is seen before what comes.
const sorted = (list: Turn[]) => [...list].sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state));
const idOf = (t: Turn) => `${t.job.id}-${t.at}`;
// The same backup of a day keeps its place name while it comes, runs and is done.
const names = new WeakMap<Turn, string>();
const placeOf = (t: Turn) => names.get(t)!;

// What is told of one backup of a day, or of one that is done.
function Told({ job, pc, facts, word }: { job: JobView; pc?: string; facts: [string, string][]; word?: React.ReactNode }) {
  return (
    <div className={look.about} data-kind={job.type}>
      <header><span><Icon type={job.type} /></span><b>{nameOf(job)}</b>{pc && <small>{pc}</small>}{word}</header>
      <dl>{facts.map(([name, value]) => <Fragment key={name}><dt>{name}</dt><dd>{value}</dd></Fragment>)}</dl>
    </div>
  );
}
function Turned({ turn, pc, day, now }: { turn: Turn; pc?: string; day: string; now: number }) {
  const { job, at, state } = turn;
  if (state !== "next") return <About job={job} pc={pc} word={WORD[state]} />;
  return <Told job={job} pc={pc} word={<Word of={turn} now={now} />} facts={[isLate(turn, now) ? ["예정 시각", time(job.next!)] : ["다음 백업", `${day} ${hour(at)}`], ["걸린 시간", job.durationMs ? `지난번 ${took(job.durationMs)}` : "\u00a0"], ...backupFacts(job)]} />;
}

// many: how many there are, when not all of them are here; own: the real ones of them.
type Planned = { day: Date; n: number; list: Turn[]; ranked: Turn[]; many?: number; own?: Turn[] };
const rankOf = (t: Turn) => RANK.indexOf(t.state);
const manyOf = ({ list, many }: Planned) => many ?? list.length;
// What is planned on these days, one after the other, without the days that have nothing. `ranked`: with what runs first.
function planned(jobs: JobView[], now: number, days: Date[]): Planned[] {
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

// ---- The virtual ones: the first of each day, and more of a day that is open
type Far = { id: string; job: string; at: string; state: State };
type Ahead = { days: { n: number; list: Turn[] }[]; total: number; drafts: number; ready: number; busy: number; lines: Lines; cards: JobView[] }; // cards: those of the lines
const NONE: string[] = [];
type Said = { days: { n: number; first: Far[] }[] } & Pick<Ahead, "total" | "drafts" | "ready" | "busy" | "lines">;
const turnsOf = (all: Far[], day: Date): Turn[] => all.flatMap(({ job: id, at, state }) => { const job = heldCard(id); if (!job) return []; const turn: Turn = { job, at: Date.parse(at), state }; names.set(turn, `${id} ${day.toDateString()} ${state}`); return [turn]; });
const middays = (now: number) => Array.from({ length: LIST }, (_, n) => { const day = new Date(now); day.setHours(12, 0, 0, 0); day.setDate(day.getDate() + n); return day; });
const beginOf = (day: Date) => new Date(day).setHours(0, 0, 0, 0), endOf = (day: Date) => new Date(day).setHours(24, 0, 0, 0);
function useAhead(crowd: Crowd | undefined, now: number): Ahead | undefined {
  const [known, setKnown] = useState<Ahead>(), today = new Date(now).toDateString(), key = crowd ? `${crowd.key} ${today}` : "", at = useRef(now);
  useEffect(() => { at.current = now; });
  useEffect(() => {
    if (!crowd) return;
    let left = false;
    const days = middays(at.current);
    void askAll<Said>(`/api/cards/queue?days=${[...days.map(beginOf), endOf(days[LIST - 1])].join()}&until=${endOf(days[LIST - 1]) - 1000}`, crowd).then(({ days: said, ...its }) => {
      if (!left) setKnown({ ...its, days: said.map(({ n, first }, i) => ({ n, list: turnsOf(first, days[i]) })), cards: [...new Set([...its.lines.done.map(({ job }) => job), ...its.lines.drills])].flatMap((id) => heldCard(id) ?? []) });
    }, () => {});
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says all of it
  }, [key]);
  return crowd && known;
}
// One page of a day: of the real ones and the virtual ones in their order only those that are shown. Until it is read the page before stays.
function useSheet(crowd: Crowd | undefined, day: Planned | undefined, page: number, now: number, all = day?.ranked ?? [], read = true): Turn[] {
  const own = day?.own ?? [], key = read && crowd && day?.many ? `${crowd.key} ${day.day.toDateString()} ${day.many} ${own.map(placeOf).join()}` : "", from = useRef({ crowd, day, now });
  const [known, setKnown] = useState<{ day: string; own: Set<string>; far: Far[] }>(), reader = useRef<(page: number) => Promise<{ own: Set<string>; far: Far[] }>>(undefined);
  useEffect(() => { from.current = { crowd, day, now }; });
  useEffect(() => {
    const { crowd, day, now } = from.current;
    if (!key || !crowd || !day) return;
    const own = day.own ?? [], began = Date.now(), until = endOf(middays(now)[LIST - 1]) - 1000; // what waits now stays where it is
    const ask = (start: number, take: number, points?: number[]) => askAll<{ items: Far[]; counts: number[] }>(`/api/jobs/calendar/day${query({ from: beginOf(day.day), to: endOf(day.day), until, now: began, only: "plan", start: String(start), take: String(take), points: points?.join() })}`, crowd);
    const ownOf = realOnes(own.map(({ at }) => at), async (times) => (await ask(0, 0, times)).counts);
    reader.current = async (page) => {
      const start = (page - 1) * DAY_ROWS, begin = await ownOf(start), end = await ownOf(start + DAY_ROWS), rest = DAY_ROWS - (end - begin);
      return { own: new Set(own.slice(begin, end).map(placeOf)), far: rest ? (await ask(start - begin, rest)).items : [] };
    };
  }, [key]);
  const name = day?.day.toDateString() ?? "";
  useEffect(() => {
    if (!key) return;
    let left = false, timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => void reader.current!(page).then((its) => { if (!left) setKnown({ day: name, ...its }); }, () => { if (!left) timer = setTimeout(read, 1500); });
    read();
    return () => { left = true; clearTimeout(timer); };
  }, [key, page, name]);
  if (!day) return [];
  if (!day.many) return all.slice((page - 1) * DAY_ROWS, page * DAY_ROWS);
  return known?.day === name ? [...own.filter((t) => known.own.has(placeOf(t))), ...turnsOf(known.far, day.day)].sort((a, b) => a.at - b.at) : day.list.slice(0, DAY_ROWS);
}

// A day of the popup, with pages of its own. What is far below is read once it comes near.
function DayGroup({ crowd, of, now, title, line, told, onTurn }: { crowd?: Crowd; of: Planned; now: number; title: React.ReactNode; line: (t: Turn) => React.ReactNode; told: (sheet: Turn[]) => React.ReactNode; onTurn: () => void }) {
  const box = useRef<HTMLLIElement>(null), [near, setNear] = useState(false), [asked, setPage] = useState(1);
  const many = manyOf(of), pages = Math.ceil(many / DAY_ROWS), page = Math.min(asked, pages), sheet = useSheet(crowd, of, page, now, of.list, near);
  useEffect(() => {
    const observer = new IntersectionObserver((all) => { if (all.some((one) => one.isIntersecting)) { setNear(true); observer.disconnect(); } }, { rootMargin: "400px" });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <li ref={box} className={of.n === 0 ? styles.today : undefined}>
      <h3>{title}</h3>
      <div className={styles.sheet} style={{ "--rows": Math.min(many, DAY_ROWS) } as CSSProperties}>{sheet.map(line)}</div>
      <PageNumbers snug page={page} pages={pages} onPage={(to) => { onTurn(); setPage(to); }} />
      {told(sheet)}
    </li>
  );
}

// A word or two of the folded schedule. `none`: there is nothing to say. It gives its room to the others then, and takes it back the same way.
const Item = ({ none, children }: { none: boolean; children: React.ReactNode }) => <li data-none={none || undefined} aria-hidden={none}><span>{children}</span></li>;

// The queue of all backups, of every PC whatever is shown below: a line of the coming days at the top, and in a popup what comes after.
export default function Queue({ jobs, lines, crowd, pcOf, onAll, ready: mine }: { crowd?: Crowd; lines: Lines[]; jobs: JobView[]; pcOf?: (job: JobView) => string; onAll?: () => void; ready: number }) {
  const now = useCalendar(jobs), far = useAhead(crowd, now), ready = mine + (far?.ready ?? 0), any = jobs.length + (crowd?.many ?? 0) > 0;
  const drafts = jobs.every((j) => j.draft) && (far ? far.drafts === far.total : true), running = !ready && any && jobs.every((j) => j.status === "running" || j.status === "queued") && (!far || far.busy === far.total);
  const none = ready ? "" : !any ? "등록된 백업 없음" : drafts ? "설정 필요"
    : running ? "이미 백업 중이거나 차례를 기다리는 중" : `백업 카드 ${ready}개를 차례로 백업`;
  const [asks, setAsks] = useState(false); // before all of them begin
  const every = useRef<HTMLSpanElement>(null);
  // With the virtual cards the two lines tell of, as they are now.
  const held = useVirtual().held, cards = useMemo(() => (far ? [...jobs, ...far.cards.map((job) => held.get(job.id) ?? job)] : jobs), [jobs, far, held]);
  const { done, drills } = useMemo(() => linesFor(cards, far ? [...lines, far.lines] : lines), [cards, lines, far]);
  useHold(far?.lines.drills ?? NONE);
  const [open, setOpen] = useState(false);
  const schedule = useRef<HTMLOListElement>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [brief, setBrief] = useState(() => { try { return localStorage.getItem(BRIEF) === "yes"; } catch { return false; } }); // only the title, with the most important in a few words
  const [whole, setWhole] = useState<string | null>(null); // the day of which all are told
  const [picked, pick] = useState<string | null>(null); // the backup of a day that is told of
  const days = useMemo(() => Array.from({ length: LIST }, (_, n) => { const day = new Date(now); day.setHours(12, 0, 0, 0); day.setDate(day.getDate() + n); return day; }), [now]);
  // All days are only worked out when they are looked at, or when the first ones are not enough for the line.
  const real = useMemo(() => { const few = planned(jobs, now, days.slice(0, LINE)); return open || few.length < LINE ? planned(jobs, now, days) : few; }, [jobs, now, days, open]);
  // Of the virtual ones only the first of each day are here, and how many there are.
  const full = useMemo((): Planned[] => { if (!far) return real; const by = new Map(real.map((one) => [one.n, one])); return days.flatMap((day, n) => { const its = by.get(n), more = far.days[n]; if (!more?.n) return its ? [its] : []; const list = [...its?.list ?? [], ...more.list].sort((a, b) => a.at - b.at || rankOf(a) - rankOf(b)); return [{ day, n, list, ranked: sorted(list), many: (its?.list.length ?? 0) + more.n, own: its?.list ?? [] }]; }); }, [real, far, days]);
  const line = full.slice(0, LINE);
  const day = line.find((one) => one.day.toDateString() === whole);
  const [asked, setPage] = useState(1), pages = day ? Math.ceil(manyOf(day) / DAY_ROWS) : 1, page = Math.min(asked, pages), sheet = useSheet(crowd, day, page, now); // of that day
  const one = picked && (day ? [sheet, day.list] : line.map(({ list }) => list)).flatMap((list) => list.filter((t) => placeOf(t) === picked))[0];
  const preview = (t: Turn) => ({
    head: [tr(wordOf(t, now)), nameOf(t.job), pcOf?.(t.job)].filter(Boolean).join(", "),
    at: isLate(t, now) ? t.job.next! : t.state === "next" ? new Date(t.at).toISOString() : t.job.progress?.began ? new Date(t.job.progress.began).toISOString() : undefined,
  });
  const accessibleName = (t: Turn) => {
    const { head, at } = preview(t);
    return [head, at ? time(at) : ""].filter(Boolean).map(tr).join(", ");
  };
  const closeDay = () => { setWhole(null); pick(null); setPage(1); };
  const closeSchedule = () => { setOpen(false); setDetail(null); };
  const next = useMemo(() => { for (const { list } of full) for (const t of list) if (t.state === "next") return t; }, [full]);
  const dayName = (at: number) => { const n = days.findIndex((d) => d.toDateString() === new Date(at).toDateString()); return n >= 0 && n < 2 ? near.format(n, "day") : date(at); };
  const { many } = useBusy(jobs, crowd), failed = useMemo(() => done.filter(({ entry }) => !entry.ok).length, [done]), when = next ? `${dayName(next.at)} ${hour(next.at)}` : "";
  // Everybody in the line at the top can speak.
  const seen = (brief ? [] : line).flatMap((one) => one.ranked.slice(0, manyOf(one) > FIT ? FIT - 1 : FIT).map((t) => ({ id: idOf(t), job: t.job, mood: t.state, days: one.n })));
  const frame = useRef<HTMLElement>(null);
  const said = useChatter(seen, frame);
  const row = useRef<HTMLOListElement>(null), sheetBox = useRef<HTMLDivElement>(null);
  const gone = useRef<HTMLDivElement>(null);
  useShuffle(row, gone);
  const label = (day: Date, n: number) => <>{n < 2 && <><b>{near.format(n, "day")}{language === "ko" && <i> 백업</i>}</b> </>}<span>{date(day, n > 1)}</span></>;
  return (
    <section ref={frame} data-tour="queue" className={`${styles.queue} ${pcOf ? styles.several : ""}`} aria-labelledby="queue-title">
      <header className={styles.band}>
        <span className={styles.sign}><Sign of="queue" /></span>
        <h2 id="queue-title">백업 일정</h2>
        <div className={styles.says}>
          {next && <p aria-hidden={brief}>다음 백업 <b>{when}</b> {nameOf(next.job)}</p>}
          <ul aria-hidden={!brief}>
            <Item none={!many}>진행 중 <b className={styles.live}>{many}</b></Item>
            <Item none={!next}>다음 백업 <b>{when}</b></Item>
            <Item none={!done.length}>최근 완료 <b>{done.length}</b>{failed > 0 && <em>{`실패 ${failed}`}</em>}</Item>
            <Item none={!any}>복원 테스트 <b className={drills.length ? undefined : styles.idle}>{drills.length ? "켜짐" : "꺼짐"}</b></Item>
          </ul>
        </div>
        {onAll && <span ref={every} className={styles.all}>
          <button type="button" className={styles.size} {...block(none, running && !drafts)} aria-expanded={asks} onClick={() => setAsks(!asks)}><Sign of="run" />전체 지금 백업</button>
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
      <Fold open={!brief} lazy>
        <Going jobs={jobs} crowd={crowd} pcOf={pcOf} onMore={() => setOpen(true)} />
        <Done ended={done} now={now} pcOf={pcOf} tell={(job, e) => {
          const facts: [string, string][] = [["결과", e.ok ? "성공" : "실패"], ["시작 시각", time(e.at)], ["걸린 시간", took(e.durationMs)]];
          if (!e.ok) facts.push(["이유", e.message]);
          else if (e.size !== undefined) facts.push(["백업 용량", bytes(e.size)]);
          return <Told job={job} pc={pcOf?.(job)} facts={[...facts, ...backupFacts(job, false)]} />;
        }} />
        <Drills jobs={cards} tested={drills} pcOf={pcOf} />
        {!line.length && <div className={styles.none} />}
        {line.length > 0 && <div className={styles.frame}><ol ref={row} className={styles.days} style={{ "--days": line.length } as CSSProperties}>
          {line.map(({ day, n, ranked: list, many = list.length }, i) => {
            return (
              <li key={day.toDateString()} data-day={day.toDateString()} className={i === 0 ? styles.first : undefined} style={{ "--nth": i } as CSSProperties}>
                <p className={styles.day}>{label(day, n)}</p>
                {list.slice(0, many > FIT ? FIT - 1 : FIT).map((t, i) => (
                  <button type="button" key={placeOf(t)} data-item={placeOf(t)} data-kind={t.job.type} data-one={idOf(t)} className={`${styles[t.state]} ${n > 1 ? styles.asleep : ""} ${said?.id === idOf(t) ? styles.speaks : ""}`} style={{ "--turn": `${(n * 1.7 + i * 2.9) % 8}s` } as CSSProperties} aria-label={accessibleName(t)} aria-expanded={!whole && picked === placeOf(t)} onClick={() => { setWhole(null); pick(!whole && picked === placeOf(t) ? null : placeOf(t)); }}>
                    <i className={styles.face} aria-hidden="true" /><span>{nameOf(t.job)}<time>{t.state === "running" ? "지금" : hour(t.at)}</time>{pcOf && <small>{pcOf(t.job)}</small>}</span>
                  </button>
                ))}
                {many > FIT && <button type="button" className={styles.rest} aria-expanded={whole === day.toDateString()} onClick={() => { pick(null); setPage(1); setWhole(whole === day.toDateString() ? null : day.toDateString()); }}>외 {many - FIT + 1}개</button>}
              </li>
            );
          })}
        </ol><div ref={gone} className={`${styles.days} ${styles.gone}`} aria-hidden="true" /></div>}
      </Fold>
      {day && <Bubble info key={whole} held={!!one} frame={row} onClose={closeDay}>
        <div ref={sheetBox} className={styles.whole}>
          <h3>{label(day.day, day.n)}<strong>{manyOf(day)}개</strong></h3>
          <ul key={page} className={styles.list} style={{ "--rows": Math.min(manyOf(day), DAY_ROWS) } as CSSProperties}><li>{sheet.map((t) => (
            <button type="button" key={placeOf(t)} data-kind={t.job.type} className={styles[t.state]} aria-expanded={picked === placeOf(t)} onClick={() => pick(picked === placeOf(t) ? null : placeOf(t))}>
              <time>{t.state === "running" ? "지금" : hour(t.at)}</time><Icon type={t.job.type} /><span>{nameOf(t.job)}{pcOf && <em>{pcOf(t.job)}</em>}</span><Word of={t} now={now} />
            </button>
          ))}</li></ul>
          <PageNumbers snug page={page} pages={pages} onPage={(to) => { pick(null); setPage(to); }} />
        </div>
        {one && <Bubble beside key={picked} frame={sheetBox} onClose={() => pick(null)}><Turned now={now} turn={one} pc={pcOf?.(one.job)} day={dayName(one.at)} /></Bubble>}
      </Bubble>}
      {one && !day && <Bubble info key={picked} frame={row} onClose={closeDay}><Turned now={now} turn={one} pc={pcOf?.(one.job)} day={dayName(one.at)} /></Bubble>}
      {said && !day && !one && seen.some((one) => one.id === said.id) && <Says key={`${said.id}${said.text}`} frame={frame} at={`[data-one="${said.id}"] i`}>{said.text}</Says>}
      {open && (
        <Popup title={`백업 일정 (${LIST}일)`} sign="queue" onClose={closeSchedule}>
            {!full.length && <p className={form.nothing}>예정된 백업 없음</p>}
            <ol ref={schedule} className={styles.list}>
              {full.map((its) => <DayGroup key={its.day.toDateString()} crowd={crowd} of={its} now={now} title={label(its.day, its.n)} onTurn={() => setDetail(null)}
                line={(t) => (
                  <button type="button" key={placeOf(t)} data-kind={t.job.type} className={styles[t.state]} aria-expanded={detail === placeOf(t)} onClick={() => setDetail(detail === placeOf(t) ? null : placeOf(t))}>
                    <time>{t.state === "running" ? "지금" : hour(t.at)}</time>
                    <Icon type={t.job.type} />
                    <span>{nameOf(t.job)}{pcOf && <em>{pcOf(t.job)}</em>}</span>
                    {t.state === "next" && !!t.job.durationMs && t.job.durationMs > 0 && <small>{`약 ${took(t.job.durationMs)}`}</small>}
                    <Word of={t} now={now} />
                  </button>
                )}
                told={(sheet) => { const t = detail && sheet.find((one) => placeOf(one) === detail); return t && <Bubble info key={detail} frame={schedule} onClose={() => setDetail(null)}><Turned now={now} turn={t} pc={pcOf?.(t.job)} day={dayName(t.at)} /></Bubble>; }} />)}
            </ol>
        </Popup>
      )}
    </section>
  );
}
