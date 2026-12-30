import { block, buttonState } from "./explain";
import { useEffect, useRef, useState } from "react";
import { language, tr } from "@/i18n";
import { DAILY_PARTS, dailyWords, dayBegin as begin, figuresOf, type Need, type Space, verdictOf } from "@/lib/daily";
import type { DrillRecord, JobView, LogEntry, NotifyView, PcView } from "@/lib/types";
import Arrow from "./Arrow";
import { ask } from "./ask";
import shared from "./Backups.module.css";
import look from "./Board.module.css";
import { copy } from "./copy";
import Fold from "./Fold";
import { useFold } from "./folds";
import { bytes, clock, took } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { at } from "./me";
import Notify, { dailyWays } from "./Notify";
import Popup from "./Popup";
import styles from "./Daily.module.css";
import Steady from "./Steady";
import { turns } from "./turns";

// One day at one glance: how it went in a line, and what there is to see to. Under that the results, and at the end what comes next. What there is nothing of is not there at all. It looks like the board and has its lines from there.
const NONE = "\u00a0";
const SAID = 2500; // ms
const FEW = 5; // lines of a list that are shown at once, the others are folded away
const SOON = 3; // backups to come that are told
const DRILL: Record<DrillRecord["result"], string> = { ok: "성공", failed: "실패", skipped: "건너뜀", stopped: "중단" };

const hour = (when: number | string) => new Date(when).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const whole = (day: number) => new Date(day).toLocaleDateString(language, { ...(new Date(day).getFullYear() !== new Date().getFullYear() && { year: "numeric" as const }), month: "long", day: "numeric", weekday: "long" });
const no2 = (n: number) => String(n).padStart(2, "0");
const forInput = (day: number) => { const d = new Date(day); return `${d.getFullYear()}-${no2(d.getMonth() + 1)}-${no2(d.getDate())}`; };
const n = (many: number) => many.toLocaleString(language);
const change = (by: number) => (by ? `${by > 0 ? "+" : "−"}${bytes(Math.abs(by))}` : "0");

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

type Drill = DrillRecord & { pc: string };
// The restore drills since that day, newest first. missing: PCs that did not answer. While another day is asked for it is still the one before, so that the page does not jump.
function useDrills(list: PcView[], jobs: JobView[], from: number) {
  const [all, setAll] = useState<{ from: number; records: Drill[]; missing: string[] } | null>(null);
  const key = `${list.map((p) => `${p.id} ${p.online}`).join()} ${jobs.map((j) => `${j.id} ${j.drilled?.at ?? ""} ${!!j.drilling}`).join()}`;
  const now = useRef(list);
  useEffect(() => { now.current = list; });
  useEffect(() => {
    let left = false;
    void Promise.all(now.current.map(async ({ id, online }) => {
      const records: Drill[] = [];
      try {
        if (!online) throw new Error();
        for (;;) {
          const some = await ask<{ records: DrillRecord[]; more: boolean }>(at(id, `/api/drills?from=${records.length}`));
          records.push(...some.records.map((r) => ({ ...r, pc: id })));
          const last = records.at(-1);
          if (!some.more || !some.records.length || left || (last && Date.parse(last.at) < from)) return { records, missing: [] };
        }
      } catch { return { records, missing: [id] }; }
    })).then((parts) => { if (!left) setAll({ from, records: parts.flatMap((p) => p.records), missing: parts.flatMap((p) => p.missing) }); });
    return () => { left = true; };
  }, [key, from]);
  return all;
}

const Cloud = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 18.500a4.300 4.300 0 0 1-.5-8.600 5.800 5.800 0 0 1 11.200 1.400 3.700 3.700 0 0 1-.4 7.200z" /></svg>;
const Printer = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v6H7z" /></svg>;
const PcName = ({ name }: { name: string }) => <span className={look.on}><Sign of="pc" /><span title={name}>{name}</span></span>;

// How full a place is that is short of room: large, for it is only told then.
const Full = ({ space: { free, total } }: { space: Space }) => (free === null ? null : <span className={styles.full}>{total ? <i><i style={{ width: `${Math.max(0, 100 - (free / total) * 100)}%` }} /></i> : null}<b>{total ? `${bytes(free)} / ${bytes(total)}` : bytes(free)}</b></span>);

// Lines of which the first few are shown, with the arrow for the rest at the end of the title.
function Lines({ id, title, side, lines, className }: { id: string; title: React.ReactNode; side?: React.ReactNode; lines: React.ReactNode[]; className?: string }) {
  const [more, setMore] = useFold(`daily-${id}`, false), rest = lines.length - FEW;
  return (
    <div className={className}>
      {(title || rest > 0) && <header>{title}{side}{rest > 0 && <><span>{more ? "" : `나머지 ${rest}개`}</span><Arrow open={more} onTurn={() => setMore(!more)} /></>}</header>}
      <ul>{lines.slice(0, FEW)}</ul>
      {rest > 0 && <Fold open={more}><ul>{lines.slice(FEW)}</ul></Fold>}
    </div>
  );
}

// Just as it is sent: written by the program, in the language of the notices.
function Look({ day, ways, onClose }: { day: string; ways: string[]; onClose: () => void }) {
  const [words, setWords] = useState<{ long: string; short: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  useEffect(() => {
    let left = false;
    ask<{ long: string; short: string }>(`/api/daily?day=${day}`).then((its) => { if (!left) setWords(its); }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    return () => { left = true; };
  }, [day]);
  async function send() {
    setBusy(true);
    setSaid(null);
    try { setSaid({ text: (await ask<{ message: string }>("/api/daily/send", "POST", { day })).message, good: true }); } catch (e) { setSaid({ text: (e as Error).message, good: false }); }
    setBusy(false);
  }
  return (
    <Popup wide title="일일 보고서 미리 보기" sign="bell" onClose={onClose}>
      <div className={styles.look} aria-busy={!words}>
        <section><h3>카카오톡</h3><pre data-keep>{words?.short ?? NONE}</pre></section>
        <section><h3>메일, 슬랙, 디스코드, 텔레그램, 팀즈, 웹훅</h3><pre data-keep>{words?.long ?? NONE}</pre></section>
        <footer><p className={said?.good ? shared.ok : shared.failed} role="status">{said?.text ?? NONE}</p><span>{ways.length ? ways.join(", ") : NONE}</span><button type="button" className={shared.primary} {...block(busy ? "보내는 중" : !ways.length ? "받을 곳 없음" : !words && "불러오는 중", busy || (!!ways.length && !words))} onClick={() => void send()}><Steady of={["지금 보내기", "보내는 중"]} now={busy ? "보내는 중" : "지금 보내기"} /></button></footer>
      </div>
    </Popup>
  );
}

export default function Daily({ notify, list, jobs, pcOf, label }: { notify?: NotifyView; list: PcView[]; jobs: JobView[]; pcOf?: (job: JobView) => string; label: string }) {
  const [now, setNow] = useState(Date.now);
  const [chosen, setChosen] = useState<number | null>(null); // null: yesterday, the day that the last report was about
  const [open, setOpen] = useState<"look" | "notify" | null>(null);
  const [said, setSaid] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(""), SAID);
    return () => clearTimeout(timer);
  }, [said]);

  const today = begin(now), yesterday = begin(now, -1), want = chosen ?? yesterday;
  const logs = useLogs(jobs), drills = useDrills(list, jobs, want), ready = !!logs && !!drills;
  const day = drills?.from ?? want, isNew = day >= yesterday;
  const logOf = (job: JobView) => logs?.[job.id]?.log ?? job.log;
  const pcName = (job: JobView) => pcOf?.(job) ?? "";
  const unread = [...new Set([...jobs.filter((job) => logs?.[job.id]?.part).map((job) => job.pc ?? ""), ...(drills?.missing ?? [])])];
  const figures = figuresOf({ day, now, jobs, logOf, drills: drills?.records ?? [], pcs: list, unread, nameOf, pcOf: pcName, language });
  const { rows, needs, spaces } = figures, drilled = figures.drilled as Drill[], { tone, text } = verdictOf(figures);
  const first = Math.min(yesterday, begin(jobs.reduce((min, job) => Math.min(min, Date.parse(logOf(job).at(-1)?.at ?? "") || min), today)));
  const plan = isNew ? jobs.flatMap((job) => turns(job, now, begin(today, 1) - 1)).filter((t) => t.at < begin(today, 1)).sort((a, b) => a.at - b.at) : [];
  const least = needs.some((x) => x.space) ? undefined : spaces.find((x) => x.free !== null);
  const go = (to: number) => { if (to >= first && to <= today) setChosen(to === yesterday ? null : to); };

  const settings = notify?.daily, ways = notify ? dailyWays(notify) : [];
  const words = () => dailyWords(figures, DAILY_PARTS.map(([id]) => id), tr, language, pcOf ? "" : list[0]?.name).long;

  const need = ({ key, of, on, type, name, pc, word, why, days, space }: Need) => (
    <li key={key} data-kind={on === "job" ? type : undefined} data-tone={of === "failed" && !key.startsWith("stuck ") ? "bad" : "warn"}>
      <span className={look.picture}>{on === "pc" ? <Sign of="pc" /> : on === "disk" ? <Sign of="disk" /> : on === "cloud" ? <Cloud /> : type && <Icon type={type} />}</span>
      <span className={look.who}><b title={name}>{name}</b>{pc && <PcName name={pc} />}</span>
      <span className={styles.what}><span className={look.why} title={why}><strong>{word}</strong>{!space?.total && <span>{why}</span>}{days ? <em>{`${days}일째 성공 없음`}</em> : null}</span>{space && <Full space={space} />}</span>
    </li>
  );
  // A backup or a drill of that day in one line.
  type Did = { key: string; at: string; type: JobView["type"]; name: string; pc: string; tone: "ok" | "bad" | "off"; word: string; more?: string; size?: string; by?: string; less?: boolean; ms: number };
  const did = ({ key, at, type, name, pc, tone, word, more, size, by, less, ms }: Did) => (
    <li key={key} data-kind={type}>
      <time>{hour(at)}</time><span className={styles.kind}><Icon type={type} /></span>
      <span className={look.who}><b title={name}>{name}</b>{pc && <PcName name={pc} />}</span>
      <span className={styles.how} data-tone={tone}><b>{word}</b>{more && <small>{more}</small>}</span>
      <span className={styles.size}>{size && <b>{size}</b>}{by && <small title="지난번과 차이" data-less={less || undefined}>{by}</small>}</span>
      <span className={styles.ms} title="걸린 시간">{took(ms)}</span>
    </li>
  );
  const several = !!pcOf;

  return (
    <section className={`${look.board} ${styles.daily}`} aria-label={label} aria-busy={!ready || day !== want}>
      <section className={styles.sheet} aria-labelledby="daily-title">
        <div className={styles.bar}>
          <div className={styles.days}>
            <button type="button" aria-label="전날" title="전날" onClick={() => go(begin(want, -1))}><i data-to="back"><Sign of="down" /></i></button>
            <input type="date" aria-label="날짜" value={forInput(want)} min={forInput(first)} max={forInput(today)} onChange={(e) => { const [y, m, d] = e.target.value.split("-").map(Number); go(new Date(y, m - 1, d).getTime()); }} />
            <button type="button" aria-label="다음 날" title="다음 날" onClick={() => go(begin(want, 1))}><i data-to="on"><Sign of="down" /></i></button>
          </div>
          <div className={styles.pick}>
            <button type="button" aria-pressed={want === yesterday} onClick={() => go(yesterday)}>어제</button>
            <button type="button" aria-pressed={want === today} onClick={() => go(today)}>오늘</button>
          </div>
          <div className={styles.act}>
            {settings && <button type="button" aria-haspopup="dialog" title={["알림 설정", settings.on ? "켜짐" : "꺼짐", ways.join(", "), settings.skip ? "아무 일 없는 날 건너뜀" : ""].filter(Boolean).join(", ")} onClick={() => setOpen("notify")}><Sign of="bell" /><span>매일 받기</span><b data-on={settings.on || undefined}>{settings.on ? clock(settings.time) : "꺼짐"}</b></button>}
            {settings && <button type="button" {...buttonState(!ready && "불러오는 중", "busy")} aria-haspopup="dialog" onClick={() => setOpen("look")}>미리 보기</button>}
            <button type="button" {...buttonState(!ready && "불러오는 중", "busy")} onClick={() => void copy(words()).then((good) => setSaid(good ? "복사 완료" : "복사 실패"))}><Sign of="copy" /><Steady of={["글로 복사", "복사 완료", "복사 실패"]} now={said || "글로 복사"} /></button>
            <button type="button" {...buttonState(!ready && "불러오는 중", "busy")} aria-label="인쇄, PDF" title="인쇄, PDF" onClick={() => window.print()}><Printer /></button>
          </div>
        </div>
        <div className={styles.head} data-tone={ready ? tone : "none"}>
          <span className={styles.mark}>{ready && (tone === "ok" ? <Sign of="check" /> : tone === "none" ? <Sign of="report" /> : <b>!</b>)}</span>
          <div><p>{whole(day)}</p><h2 id="daily-title">{ready ? text : NONE}</h2></div>
          <dl>
            <div><dt>성공</dt><dd>{ready ? n(figures.ok) : NONE}</dd></div>
            <div data-bad={(ready && figures.bad > 0) || undefined}><dt>실패</dt><dd>{ready ? n(figures.bad) : NONE}</dd></div>
            <div><dt>백업한 용량</dt><dd>{ready ? (figures.size ? bytes(figures.size) : 0) : NONE}</dd></div>
          </dl>
        </div>
        {ready && needs.length > 0 && <Lines id="todo" className={`${look.todo} ${styles.todo}`} title={null} lines={needs.map(need)} />}
      </section>

      {ready && rows.length > 0 && <section className={styles.box}><Lines id="rows" title={<h3>백업 결과</h3>} side={<small><b>{`${n(figures.times)}번`}</b>{"\u2002"}<b>{took(figures.ms)}</b></small>}
        lines={rows.map(({ job, runs, last, bad, by, less }) => did({ key: job.id, at: last.at, type: job.type, name: nameOf(job), pc: pcName(job), tone: last.ok ? "ok" : "bad", word: last.ok ? "성공" : "실패", more: runs.length > 1 ? (bad ? `${runs.length}번 중 ${bad}번 실패` : `${runs.length}번`) : undefined, size: last.ok && last.size !== undefined ? bytes(last.size) : undefined, by: by ? change(by) : undefined, less, ms: last.durationMs }))} /></section>}

      {ready && drilled.length > 0 && <section className={styles.box}><Lines id="drills" title={<h3>복원 훈련</h3>} side={<small><b>{`${drilled.length}번`}</b></small>}
        lines={drilled.map((r) => did({ key: r.id, at: r.at, type: r.type, name: r.name, pc: several ? list.find((p) => p.id === r.pc)?.name ?? "" : "", tone: r.result === "ok" ? "ok" : r.result === "failed" ? "bad" : "off", word: DRILL[r.result], ms: r.durationMs }))} /></section>}

      {ready && (plan.length > 0 || least) && <section className={styles.next}>
        {plan.length > 0 && <p><b>다음 예정</b>{plan.slice(0, SOON).map((t) => <span key={`${t.job.id} ${t.at}`} title={[nameOf(t.job), pcName(t.job)].filter(Boolean).join(", ")}><time>{t.state === "running" ? "백업 중" : t.state === "queued" ? "차례 기다림" : hour(t.at)}</time><span>{nameOf(t.job)}</span></span>)}{plan.length > SOON && <small title={plan.slice(SOON).map((t) => `${hour(t.at)} ${nameOf(t.job)}`).join(", ")}>{`외 ${plan.length - SOON}개`}</small>}</p>}
        {least && <p><b>가장 적게 남은 곳</b><span title={least.pc}>{[least.pc, tr(least.name)].filter(Boolean).join(" ")}</span><strong>{bytes(least.free!)}</strong></p>}
      </section>}
      {open === "look" && <Look day={forInput(want)} ways={ways} onClose={() => setOpen(null)} />}
      {open === "notify" && notify && <Popup wide title="알림 받기" sign="bell" onClose={() => setOpen(null)}><div className={shared.stack}><Notify view={notify} /></div></Popup>}
    </section>
  );
}
