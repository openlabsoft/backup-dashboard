import { useEffect, useRef, useState } from "react";
import { language, tr } from "@/i18n";
import { DAILY_PARTS, type DailyRow as Row, dailyWords, dayBegin as begin, figuresOf, type Need, rowOf, STAND_WORD } from "@/lib/daily";
import type { DrillRecord, JobView, LogEntry, NotifyView, PcView } from "@/lib/types";
import { ask } from "./ask";
import shared from "./Backups.module.css";
import { copy } from "./copy";
import { bytes, clock, took } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { at } from "./me";
import Notify, { dailyWays } from "./Notify";
import State from "./Online";
import Popup from "./Popup";
import styles from "./Daily.module.css";
import Steady from "./Steady";
import { turns } from "./turns";

// One day on one sheet: what went well, what wants to be looked at, and what is still to come. Only to be looked at, copied and printed.
const NONE = "\u00a0";
const SAID = 2500; // ms
const DRILL: Record<DrillRecord["result"], string> = { ok: "성공", failed: "실패", skipped: "건너뜀", stopped: "중단" };

const hour = (when: number | string) => new Date(when).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const whole = (day: number) => new Date(day).toLocaleDateString(language, { year: "numeric", month: "long", day: "numeric", weekday: "long" });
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
// The restore drills since that day, newest first. missing: PCs that did not answer.
function useDrills(list: PcView[], jobs: JobView[], from: number) {
  const [all, setAll] = useState<{ from: number; records: Drill[]; missing: string[] } | null>(null);
  const key = `${list.map((p) => `${p.id} ${p.online}`).join()} ${jobs.map((j) => `${j.id} ${j.drilled?.at ?? ""} ${!!j.drilling}`).join()}`;
  const now = useRef(list);
  useEffect(() => { now.current = list; });
  useEffect(() => {
    let left = false;
    void Promise.all(now.current.map(async ({ id, name, online }) => {
      const records: Drill[] = [];
      try {
        if (!online) throw new Error();
        for (;;) {
          const some = await ask<{ records: DrillRecord[]; more: boolean }>(at(id, `/api/drills?from=${records.length}`));
          records.push(...some.records.map((r) => ({ ...r, pc: id })));
          const last = records.at(-1);
          if (!some.more || !some.records.length || left || (last && Date.parse(last.at) < from)) return { records, missing: [] };
        }
      } catch { return { records, missing: [name] }; }
    })).then((parts) => { if (!left) setAll({ from, records: parts.flatMap((p) => p.records), missing: parts.flatMap((p) => p.missing) }); });
    return () => { left = true; };
  }, [key, from]);
  return all?.from === from ? all : null;
}

const left = ({ free, total }: { free: number | null; total: number | null }) => (free === null ? NONE : total ? `${bytes(free)} / ${bytes(total)}` : bytes(free));

const Cloud = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 18.500a4.300 4.300 0 0 1-.5-8.600 5.800 5.800 0 0 1 11.200 1.400 3.700 3.700 0 0 1-.4 7.200z" /></svg>;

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
        <section><h3>카카오톡<small>200글자까지</small></h3><pre data-keep>{words?.short ?? NONE}</pre></section>
        <section><h3>메일, 슬랙, 디스코드, 텔레그램, 팀즈, 웹훅</h3><pre data-keep>{words?.long ?? NONE}</pre></section>
        <footer><p className={said?.good ? shared.ok : shared.failed} role="status">{said?.text ?? NONE}</p><span>{ways.length ? ways.join(", ") : NONE}</span><button type="button" className={shared.primary} disabled={!ways.length || !words || busy} title={ways.length ? undefined : "받을 곳 없음"} onClick={() => void send()}><Steady of={["지금 보내기", "보내는 중"]} now={busy ? "보내는 중" : "지금 보내기"} /></button></footer>
      </div>
    </Popup>
  );
}

export default function Daily({ notify, list, jobs, pcOf, onShow, label }: { notify?: NotifyView; list: PcView[]; jobs: JobView[]; pcOf?: (job: JobView) => string; onShow: (job: JobView) => void; label: string }) {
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

  const today = begin(now), yesterday = begin(now, -1), day = chosen ?? yesterday, end = begin(day, 1), isToday = day === today, isNew = day >= yesterday;
  const logs = useLogs(jobs), drills = useDrills(list, jobs, day);
  const logOf = (job: JobView) => logs?.[job.id]?.log ?? job.log;
  const pcName = (job: JobView) => pcOf?.(job) ?? "";
  const figures = figuresOf({ day, now, jobs, logOf, drills: drills?.records ?? [], pcs: list, nameOf, pcOf: pcName, language });
  const { rows, spaces, needs, other } = figures, drilled = figures.drilled as Drill[];
  const before = jobs.flatMap((job) => rowOf(job, logOf(job), begin(day, -1), day) ?? []);
  const first = begin(jobs.reduce((min, job) => Math.min(min, Date.parse(logOf(job).at(-1)?.at ?? "") || min), today));
  const sum = (all: Row[]) => ({ ok: all.filter((r) => r.last.ok).length, n: all.reduce((s, r) => s + r.runs.length, 0), off: all.filter((r) => !r.last.ok).length, bad: all.reduce((s, r) => s + (other.has(r.job) ? 0 : r.bad), 0), size: all.reduce((s, r) => s + r.size, 0), ms: all.reduce((s, r) => s + r.runs.reduce((ms, e) => ms + e.durationMs, 0), 0) });
  const is = sum(rows), was = sum(before);
  const plan = isNew ? jobs.flatMap((job) => turns(job, now, begin(today, isToday ? 2 : 1) - 1)).filter((t) => t.at < begin(today, isToday ? 2 : 1)).sort((a, b) => a.at - b.at) : [];
  const cut = [...new Set([...jobs.filter((job) => logs?.[job.id]?.part).map((job) => list.find((p) => p.id === (job.pc ?? ""))?.name ?? ""), ...(drills?.missing ?? [])])].filter(Boolean);

  const ready = !!logs && !!drills;
  const state = !ready ? undefined : needs.length ? "bad" : rows.length || drilled.length ? "ok" : undefined;
  const verdict = state === "bad" ? `확인 필요 ${needs.length}개` : state === "ok" ? "모두 정상" : NONE;

  const settings = notify?.daily, ways = notify ? dailyWays(notify) : [];
  const words = () => dailyWords(figures, DAILY_PARTS.map(([id]) => id), tr, language, pcOf ? "" : list[0]?.name).long;

  // A name with its picture: a backup card, which can be gone to, or a PC, a disk, a cloud, or a card that is gone.
  const card = (job: JobView | undefined, name: string, pc?: string, type = job?.type, on: Need["on"] = "job") => {
    const inside = <><span data-on={on}>{on === "pc" ? <Sign of="pc" /> : on === "disk" ? <Sign of="disk" /> : on === "cloud" ? <Cloud /> : type && <Icon type={type} />}</span><b title={name}>{name}</b>{pc && <small title={pc}>{pc}</small>}</>;
    return job ? <button type="button" className={styles.name} title="백업 카드로 이동" data-kind={type} onClick={() => onShow(job)}>{inside}</button> : <div className={styles.name} data-kind={on === "job" ? type : undefined}>{inside}</div>;
  };
  const pill = (tone: "ok" | "bad" | "soon" | "off", word: string) => <span className={styles.pill} data-tone={tone} title={word}>{word}</span>;
  const tile = (name: string, big: string, small: string, bad?: boolean) => <div data-bad={bad || undefined}><dt>{name}</dt><dd><b>{ready ? big : NONE}</b><small title={ready ? small : undefined}>{ready ? small : NONE}</small></dd></div>;
  const groups = pcOf ? list.map((pc) => ({ pc, rows: rows.filter((r) => (r.job.pc ?? "") === pc.id) })).filter((g) => g.rows.length) : [{ pc: undefined, rows }];

  return (
    <section className={styles.daily} aria-label={label} aria-busy={!ready}>
      <header className={styles.band}>
        <div className={styles.move}>
          <button type="button" aria-label="전날" title="전날" disabled={day <= Math.min(first, yesterday)} onClick={() => setChosen(begin(day, -1))}>‹</button>
          <button type="button" aria-pressed={day === yesterday} onClick={() => setChosen(null)}>어제</button>
          <button type="button" aria-pressed={isToday} onClick={() => setChosen(today)}>오늘</button>
          <button type="button" aria-label="다음 날" title="다음 날" disabled={isToday} onClick={() => setChosen(end === yesterday ? null : end)}>›</button>
        </div>
        <input type="date" aria-label="날짜" value={forInput(day)} min={forInput(Math.min(first, yesterday))} max={forInput(today)} onChange={(e) => { const [y, m, d] = e.target.value.split("-").map(Number); const to = new Date(y, m - 1, d).getTime(); if (to >= Math.min(first, yesterday) && to <= today) setChosen(to === yesterday ? null : to); }} />
        <div className={styles.act}>
          <button type="button" disabled={!ready} onClick={() => void copy(words()).then((good) => setSaid(good ? "복사 완료" : "복사 실패"))}><Sign of="copy" /><Steady of={["글로 복사", "복사 완료", "복사 실패"]} now={said || "글로 복사"} /></button>
          <button type="button" disabled={!ready} onClick={() => window.print()}><Sign of="log" />인쇄, PDF</button>
        </div>
      </header>
      {settings && <div className={styles.send}>
        <Sign of="bell" /><b>매일 받기</b>{pill(settings.on ? "ok" : "off", settings.on ? "켜짐" : "꺼짐")}
        <span>{clock(settings.time)}</span><span className={styles.ways}>{ways.length ? ways.join(", ") : NONE}</span>{settings.skip && <span className={styles.ways}>아무 일 없는 날 건너뜀</span>}
        <div className={styles.act}><button type="button" disabled={!ready} aria-haspopup="dialog" onClick={() => setOpen("look")}>미리 보기</button><button type="button" aria-haspopup="dialog" onClick={() => setOpen("notify")}><Sign of="settings" />알림 설정</button></div>
      </div>}

      <div className={styles.head} data-state={state}>
        <div><small>백업 일일 보고서</small><h2>{whole(day)}</h2></div>
        <strong>{state && <Sign of={state === "ok" ? "check" : "tell"} />}{verdict}</strong>
      </div>
      <dl className={styles.tiles}>
        {tile("성공", n(is.ok), `전날 ${n(was.ok)}`)}
        {tile("실패", n(figures.bad), figures.before ? `전부터 ${n(figures.before)}개` : `전날 ${n(was.off)}`, figures.bad > 0)}
        {tile("공간 부족", isNew ? n(figures.space) : NONE, isNew ? "지금" : NONE, figures.space > 0)}
        {tile("연결 안 됨", isNew ? n(figures.cut) : NONE, isNew ? "지금" : NONE, figures.cut > 0)}
        {tile("백업한 횟수", `${n(is.n)}번`, is.bad ? `실패 ${n(is.bad)}번 포함` : NONE)}
        {tile("백업한 용량", is.size ? bytes(is.size) : NONE, was.size ? `전날 ${bytes(was.size)}` : NONE)}
        {tile("걸린 시간 합계", is.ms ? took(is.ms) : NONE, was.ms ? `전날 ${took(was.ms)}` : NONE)}
        {tile("가장 적게 남은 곳", spaces[0] ? (spaces[0].free === null ? NONE : bytes(spaces[0].free)) : NONE, spaces[0] ? [spaces[0].pc, tr(spaces[0].name)].filter(Boolean).join(" ") : NONE, !!spaces[0]?.short)}
      </dl>
      <p className={styles.cut} role="status">{cut.length ? `연결 끊긴 PC. 기록이 빠질 수 있음: ${cut.join(", ")}` : NONE}</p>

      <section className={styles.part} data-bad={needs.length > 0 || undefined}>
        <h3>확인 필요<b>{needs.length ? `${needs.length}개` : NONE}</b></h3>
        <ul>{needs.map((x) => <li key={x.key} className={styles.need}>{card(x.job, x.name, x.pc, x.type, x.on)}{pill(x.soon ? "soon" : "bad", x.word)}<p>{x.why || NONE}</p></li>)}</ul>
      </section>

      <section className={styles.part}>
        <h3>백업 결과<b>{rows.length ? `백업 카드 ${rows.length}개` : NONE}</b></h3>
        <div className={styles.wide}><table>
          <colgroup><col style={{ width: "9%" }} /><col /><col style={{ width: "19%" }} /><col style={{ width: "11%" }} /><col style={{ width: "13%" }} /><col style={{ width: "15%" }} /></colgroup>
          <thead><tr><th>시작</th><th>백업 카드</th><th>결과</th><th>용량</th><th>지난번과 차이</th><th>걸린 시간</th></tr></thead>
          {groups.map(({ pc, rows }) => (
            <tbody key={pc?.id ?? ""}>
              {pc && <tr className={styles.pc}><th colSpan={6} scope="rowgroup"><div><Sign of="pc" /><b>{pc.name}</b><State online={pc.online} /></div></th></tr>}
              {rows.map(({ job, runs, last, bad, by, less }) => (
                <tr key={job.id}>
                  <td>{hour(last.at)}</td>
                  <th scope="row">{card(job, nameOf(job))}</th>
                  <td><div>{pill(last.ok ? "ok" : "bad", last.ok ? "성공" : STAND_WORD[other.get(job) ?? "failed"])}<small>{runs.length > 1 ? (bad && !other.has(job) ? `${runs.length}번 중 ${bad}번 실패` : `${runs.length}번`) : NONE}</small></div></td>
                  <td>{last.ok && last.size !== undefined ? bytes(last.size) : NONE}</td>
                  <td data-bad={less || undefined}>{by === null ? NONE : change(by)}</td>
                  <td>{took(last.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table></div>
      </section>

      {isNew && <section className={styles.part}>
        <h3>남은 용량<b>지금</b></h3>
        <ul className={styles.spaces}>{spaces.map((x) => <li key={x.key} data-low={x.short || undefined}><b>{x.name}</b><small>{x.pc || NONE}</small><i><i style={{ width: `${x.total && x.free !== null ? 100 - (x.free / x.total) * 100 : 0}%` }} /></i><span>{left(x)}</span></li>)}</ul>
      </section>}

      <section className={styles.part}>
        <h3>복원 훈련<b>{drilled.length ? `${drilled.length}번` : NONE}</b></h3>
        <ul>{drilled.map((r) => <li key={r.id} className={styles.line}><time>{hour(r.at)}</time>{card(jobs.find((j) => j.id === r.job), r.name, pcOf && list.find((p) => p.id === r.pc)?.name, r.type)}{pill(r.result === "ok" ? "ok" : r.result === "failed" ? "bad" : "off", DRILL[r.result])}<span>{took(r.durationMs)}</span></li>)}</ul>
      </section>

      {isNew && <section className={styles.part}>
        <h3>다음 예정<b>{isToday ? "오늘, 내일" : "오늘"}</b></h3>
        <ul>{plan.map((t) => <li key={`${t.job.id} ${t.at} ${t.state}`} className={styles.line}><time>{hour(t.at)}</time>{card(t.job, nameOf(t.job), pcOf && pcName(t.job))}{pill("off", t.state === "running" ? "백업 중" : t.state === "queued" ? "차례 기다림" : t.at < begin(today, 1) ? "오늘" : "내일")}<span>{t.state === "next" && t.job.durationMs ? `지난번 ${took(t.job.durationMs)}` : NONE}</span></li>)}</ul>
      </section>}
      <p className={styles.note}>백업을 시작한 날짜 기준. 성공과 실패는 백업 카드마다 그날 마지막 결과. 실패는 백업을 해 보고 실패한 것만. 공간 부족과 연결 안 됨은 지금 상태로 따로 셈. 취소한 백업 제외. 백업한 용량은 저장 위치마다 더함. 동기화 백업은 늘어난 만큼만 더함. 지난번의 절반보다 작아진 백업은 "용량 줄어듦"</p>
      {open === "look" && <Look day={forInput(day)} ways={ways} onClose={() => setOpen(null)} />}
      {open === "notify" && notify && <Popup wide title="알림 받기" sign="bell" onClose={() => setOpen(null)}><div className={shared.stack}><Notify view={notify} /></div></Popup>}
    </section>
  );
}
