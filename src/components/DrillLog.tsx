import { deletionPrompt, loadTests, testSelection, type TestPage } from "@/lib/test-selection";
import { restoreText } from "@/lib/words";
import { block, explain, buttonState } from "./explain";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { language } from "@/i18n";
import { FIRST_PLACE, placesOf } from "@/lib/places";
import { cloudName } from "@/lib/steps";
import type { DrillReady, DrillRecord, DrillStep, DrillStepId, JobView, PcView } from "@/lib/types";
import CardPicker from "./CardPicker";
import { ask } from "./ask";
import Arrow from "./Arrow";
import styles from "./DrillLog.module.css";
import { nextOf } from "./drill-date";
import { testPeriod } from "./Drills";
import Fold from "./Fold";
import { bytes, time, timestamp, took } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { filledOf, pathOf, wholeOf } from "./folder-names";
import { at, may } from "./me";
import Bubble from "./Bubble";
import { hideVirtualTests } from "./pretend-drills";
import { OURS } from "./pretend-state";
import { how, slide, still } from "./slide";
import Steady from "./Steady";
import Tip, { type Told } from "./Tip";

type Result = DrillRecord["result"];
type Rec = DrillRecord & { pc: string };
type Left = { job: string; bytes: number }; // what drills left behind on the disk
const WORD: Record<Result, string> = { ok: "성공", failed: "실패", skipped: "건너뜀", stopped: "중단" };
const DID: Record<Result, string> = { ok: "성공했음", failed: "실패했음", skipped: "건너뛰었음", stopped: "중단했음" };
const RESULTS = Object.keys(WORD) as Result[];
const STEPS: [DrillStepId, string][] = [["find", "백업 찾기"], ["fetch", "내려받기"], ["room", "빈 용량 확인"], ["unpack", "압축 풀고 검사"], ["clear", "테스트 파일 삭제"]];
const DOTS = 8; // the last ones on a card: as many as its column has room for
const FEW = 5; // in a narrower window
const LINES = 6; // backups in the list of the regular drills, until all are asked for
const ROWS = 30; // of the list, until more are asked for
const NONE = "\u00a0";

const MARKS = { ok: "M5 12.5l4.5 4.5L19 7.5", failed: "M12 6v7M12 17.4v.2", skipped: "M6 12h12", stopped: "M9 7v10M15 7v10" };
const Mark = ({ of }: { of: Result }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={MARKS[of]} /></svg>;
const Kind = ({ type }: { type: JobView["type"] }) => <span className={styles.kind}><Icon type={type} /></span>;

const day = (iso: string) => new Date(iso).toLocaleDateString(language, { month: language === "ko" ? "long" : "short", day: "numeric" });
const exact = (iso: string) => new Date(iso).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit", second: "2-digit" });
const n = (many: number) => many.toLocaleString(language);
const NAMELESS = { name: "" };

// The disk the drill folder is on, as its path tells: "D:".
const driveOf = (dir = "") => /^[a-z]:/i.exec(dir)?.[0].toUpperCase() ?? /^(\\\\[^\\]+\\[^\\]+|\/(Volumes|mnt|media\/[^/]+|run\/media\/[^/]+)\/[^/]+)/.exec(dir)?.[0] ?? (dir && "/");
const onDrive = (r: DrillRecord, size?: number) => (size ? `${driveOf(r.dir)} ${bytes(size)}`.trim() : "");
const spent = (r: DrillRecord) => onDrive(r, r.most ?? r.size);

// What the bubble of a drill says. Older records do not know everything: what is missing has no line.
function told(r: DrillRecord): Told {
  const steps = r.steps.filter((s) => s.id !== "clear"), stop = r.result === "ok" ? undefined : steps.find((s) => s.result !== "ok" && s.result !== "none") ?? steps.at(-1);
  const at = STEPS.find(([id]) => id === stop?.id)?.[1], room = spent(r);
  return {
    head: DID[r.result], sub: time(r.at), tone: r.result,
    rows: [...(at ? [["멈춘 단계", at, r.message]] : r.result !== "ok" && r.message ? [["이유", r.message]] : []) as [string, ...string[]][], ...(room ? [["쓴 공간", room]] as [string, string][] : [])],
  };
}

const Drilled = ({ r, nth }: { r: DrillRecord; nth: number }) => <Tip {...told(r)} pin activateOnly className={styles.mark} data-r={r.result} data-long={Math.min(String(nth).length, 4)}><Mark of={r.result} /><b>{n(nth)}</b></Tip>;

type Source = { revision?: string };

// Every drill on the PCs that are shown, read anew when one begins or ends.
function useRecords(list: PcView[], jobs: JobView[]) {
  const [all, setAll] = useState<{ key: string; sources: Map<string, Source>; records: Rec[]; waits: string[]; left: Left[] } | null>(null);
  const [asked, again] = useState(0);
  const key = `${asked} ${list.map((p) => `${p.id} ${p.online}`).join()} ${jobs.map((j) => `${j.id} ${j.drilled?.at ?? ""} ${!!j.drilling}`).join()}`;
  const now = useRef(list);
  useEffect(() => { now.current = list; });
  useEffect(() => {
    let left = false;
    void Promise.all(now.current.map(async ({ id }) => {
      try {
        const remote = id && !id.startsWith(OURS);
        const page = await loadTests((from) => ask<TestPage>(remote ? `/api/drills/remote?pc=${encodeURIComponent(id)}&from=${from}` : at(id, `/api/drills?from=${from}&tests=1`)), () => left);
        const records = page.records.map((r) => ({ ...r, message: restoreText(r.message), pc: id }));
        return { id, source: { revision: page.revision }, records, waits: page.waits, left: page.left ?? [] };
      } catch { return { id, source: {}, records: [], waits: [], left: [] }; }
    })).then((parts) => {
      if (!left) setAll({ key, sources: new Map(parts.map((p) => [p.id, p.source])), records: parts.flatMap((p) => p.records).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), waits: parts.flatMap((p) => p.waits), left: parts.flatMap((p) => p.left) });
    });
    return () => { left = true; };
  }, [key]);
  // A short one can be over before anything was told of it: looked at until nothing waits any more.
  const waiting = !!all?.waits.length;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => again((i) => i + 1), 2000);
    return () => clearInterval(timer);
  }, [waiting]);
  const discard = (ids: Set<string>) => {
    setAll((old) => old && { ...old, key: "", records: old.records.filter((r) => !ids.has(JSON.stringify([r.pc, r.id]))) });
    again((i) => i + 1);
  };
  return { ...(all ?? { records: [] as Rec[], waits: [] as string[], left: [] as Left[], sources: new Map<string, Source>() }), loaded: !!all, current: all?.key === key, discard, again: () => { again((i) => i + 1); setTimeout(() => again((i) => i + 1), 1500); } };
}

const Stepper = ({ steps, live }: { steps?: DrillStep[]; live?: JobView["drilling"] }) => {
  const last = live && steps?.at(-1);
  // eslint-disable-next-line react-hooks/purity -- a clock
  const now = Date.now();
  return (
    <ol className={styles.steps}>{STEPS.map(([id, name]) => {
      const step = steps?.find((s) => s.id === id), here = !!step && step === last && step.result !== "none", bad = step && step.result !== "ok" && step.result !== "none" ? step.result : undefined;
      return (
        <li key={id} data-l={!step ? undefined : here ? "here" : step.result === "none" ? "none" : "done"} data-r={bad}>
          <span className={styles.node}>{step && !here && step.result !== "none" && <Mark of={step.result} />}</span>
          <b>{name}</b>
          <small>{!step || step.result === "none" ? NONE : here ? <><span>{took(now - Date.parse(step.at))}</span>{!!live?.total && <span>{`${bytes(live.done ?? 0)} / ${bytes(live.total)}`}</span>}</> : step.ms ? took(step.ms) : NONE}</small>
        </li>
      );
    })}</ol>
  );
};

const titled = (job: JobView, id?: string) => { const p = placesOf(job).find((one) => one.id === id); return p ? job.called?.[p.id] || (p.drive ? cloudName(p.drive) : p.dest) : ""; };
const cannot = (job: JobView) => (job.method === "sync" ? "동기화 백업은 복원 테스트 없음" : job.draft ? "설정 필요" : !job.lastSuccess ? "백업 파일 없음" : "");

const bubbleReason = (text: string) => text === "PC와 연결이 끊김" ? "지금 연결되지 않음" : restoreText(text);
const readyOf = (pc: string | undefined, id: string, file = "") => ask<DrillReady>(at(pc, `/api/drills/${id}/ready?${new URLSearchParams({ at: file })}`));
// Why it cannot begin. One whose room is only reckoned may: it is looked at again on the way.
const hinders = ({ problem, exact, free, need }: DrillReady) => restoreText(problem ?? "") || (exact && free !== undefined && need !== undefined && free < need ? "테스트 폴더의 빈 용량이 모자람" : "");

// A drill right now: what is chosen, how it goes and how it ended, all at one place that keeps its size.
function Stage({ jobs, job, begun, first = "", pcOf, records, waits, onPick, onNow, onStop, onTell }: { jobs: JobView[]; job?: JobView; begun?: string; first?: string; pcOf?: (job: { pc?: string }) => string; records: Rec[]; waits: boolean; onPick: (id: string) => void; onNow: (pick: { at?: string }) => Promise<void>; onStop: () => Promise<void>; onTell: (id: string) => void }) {
  const [file, setFile] = useState(first);
  const [loaded, setReady] = useState<DrillReady | null>(null);
  const [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const [before, setBefore] = useState<string | null>(begun ?? null); // the newest record when it was started: another one is its result
  const live = job?.drilling, id = job?.id, pc = job?.pc, why = job ? cannot(job) : "";
  const done = before !== null && !live && !waits && records[0] && records[0].id !== before ? records[0] : undefined;
  const idle = !live && !waits && !done;
  const button = useRef<HTMLButtonElement>(null), pressed = useRef(0);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => tick((i) => i + 1), 1000);
    return () => clearInterval(timer);
  }, [live]);
  useEffect(() => {
    if (!id || why || !idle) return;
    let left = false;
    readyOf(pc, id, file).then((r) => { if (!left) setReady(r); }, (e: Error) => { if (!left) setReady({ files: [], dir: "", problem: restoreText(e.message) }); });
    return () => { left = true; };
  }, [id, pc, why, idle, file]);
  const ready = why ? null : loaded;
  const known = idle ? ready : null, where = live?.where ?? done?.where ?? (job && ready?.place ? titled(job, ready.place) : "");
  const share = live ? Math.min(99, Math.floor(live.share * 100)) : 0;
  // eslint-disable-next-line react-hooks/purity -- a clock
  const gone = live?.at ? Date.now() - Date.parse(live.at) : 0;
  const left = live && live.share > 0.05 && live.share < 1 && gone > 5000 ? (gone / live.share) * (1 - live.share) : 0;
  const go = (what: () => Promise<void>) => { setBusy(true); setSaid(""); what().catch((e: Error) => setSaid(restoreText(e.message))).finally(() => setBusy(false)); };
  const change = (what: () => void) => { setBefore(null); setSaid(""); setReady(null); what(); };
  const problem = said || (!job && "등록된 백업 없음") || (idle && !may("edit") ? "권한 없음" : "") || (known ? hinders(known) : "");
  const reason = !job ? "등록된 백업 없음" : !may("edit") ? "권한 없음" : idle && (why || (known && bubbleReason(hinders(known))));
  const active = live ? "테스트 중" : waits ? "차례 기다림" : "";
  const fileReason = active || (!job ? "등록된 백업 없음" : why || (!ready ? "확인 중" : !ready.files.length && (bubbleReason(ready.problem ?? "") || "테스트할 백업 파일 없음")));
  const word = live ? "테스트 중단" : waits ? "대기 취소" : done ? "다시 테스트" : "테스트 시작";
  // At once. Only when it cannot be, the button says why.
  const start = async () => {
    const last = records[0]?.id ?? "", hinder = hinders(known ?? await readyOf(pc, id!, file));
    if (hinder) { if (button.current) explain(button.current, bubbleReason(hinder)); return; }
    await onNow({ at: file || undefined });
    setBefore(last);
  };
  const press = () => {
    if (Date.now() - pressed.current < 700) {
      if (button.current) explain(button.current, active || "진행 중");
      return; // A second click must not stop a drill that just started.
    }
    pressed.current = Date.now();
    go(live || waits ? onStop : start);
  };
  const facts: [string, string][] = done
    ? [["테스트에 쓴 공간", done.most ? bytes(done.most) : ""], ["푼 파일 개수", done.files === undefined ? "" : n(done.files)], ["걸린 시간", took(done.durationMs)], ["저장 위치", done.where ?? ""]]
    : live
      ? [["백업 파일", live.packed ? bytes(live.packed) : ""], ["저장 위치", live.where ?? ""], ["지난 시간", gone > 0 ? took(gone) : ""], ["남은 시간", left ? `약 ${took(left)}` : ""]]
      : [["백업 파일", known?.packed ? bytes(known.packed) : ""], ["필요한 용량", known?.need === undefined ? "" : known.exact ? bytes(known.need) : `약 ${bytes(known.need)}`], ["남은 용량", known?.free === undefined ? "" : bytes(known.free)]];
  return (
    <section className={styles.stage} data-kind={job?.type} data-on={!!live || undefined} data-r={done?.result} aria-label="지금 테스트">
      <header>
        <h2><Sign of="restore" />지금 테스트</h2>
      </header>
      <div className={styles.picks}>
        <label><small>백업 카드</small>
          <CardPicker quiet className={styles.target} value={id ?? ""} empty={job ? undefined : NONE}
            cards={jobs.map((j) => ({ id: j.id, name: nameOf(j), pc: j.pc, pcName: pcOf?.(j) }))}
            onPick={(next) => change(() => { setFile(""); onPick(next); })} />
        </label>
        <label><small>백업 파일</small><select value={file}
          onMouseDown={(e) => { if (fileReason) { e.preventDefault(); e.currentTarget.focus(); } }}
          onClick={(e) => { if (fileReason) explain(e.currentTarget, fileReason); }}
          onKeyDown={(e) => {
            if (fileReason && ["Enter", " ", "ArrowDown", "ArrowUp", "Home", "End", "F4"].includes(e.key)) {
              e.preventDefault();
              explain(e.currentTarget, fileReason);
            }
          }}
          onChange={(e) => { if (!fileReason) change(() => setFile(e.target.value)); }}><option value="">{why ? NONE : "최신 백업"}</option>{ready?.files.map((f) => <option key={f.at} value={f.at}>{[time(f.at), f.size ? bytes(f.size) : ""].filter(Boolean).join("\u2002")}</option>)}</select></label>
        <div><small>저장 위치</small><p>{where || NONE}</p></div>
      </div>
      <div className={styles.body}>
        {done
          ? <Tip {...told(done)} className={styles.ring} data-end={done.result} style={{ "--p": 100 } as React.CSSProperties}><b><Mark of={done.result} /></b><small>{WORD[done.result]}</small></Tip>
          : <div className={styles.ring} style={{ "--p": live ? share : 0 } as React.CSSProperties}><b>{live ? `${share}%` : job ? <Icon type={job.type} /> : null}</b><small>{live ? "테스트 중" : waits ? "대기" : problem || !known ? NONE : "준비"}</small></div>}
        <div>
          <Stepper steps={live?.steps ?? done?.steps} live={live} />
          <dl style={{ "--n": facts.length } as React.CSSProperties}>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value || NONE}</dd></div>)}</dl>
        </div>
        <div className={styles.press}>
          <button type="button" className={live || waits ? undefined : styles.big} ref={button} {...buttonState(busy ? "진행 중" : reason || active, busy || !reason ? "busy" : "unavailable", !busy && !reason)} onClick={press}><Sign of={live || waits ? "stop" : done ? "restore" : "run"} /><Steady of={["테스트 시작", "테스트 중단", "대기 취소", "다시 테스트"]} now={word} /></button>
          <button type="button" className={styles.tell} {...block(!done && (active || "테스트 기록 없음"), !!active)} onClick={() => done && onTell(done.id)}>기록 자세히</button>
        </div>
      </div>
      <p className={styles.where}><small>테스트 폴더</small><span>{live?.dir ?? done?.dir ?? (ready?.dir || NONE)}</span></p>
      <p className={styles.said} role="status" data-bad>{problem || (done && done.result !== "ok" && done.message) || NONE}</p>
    </section>
  );
}

const Recent = () => <><span>{`최근 테스트 ${DOTS}번`}</span><span>{`최근 테스트 ${FEW}번`}</span></>; // the page shows the one that fits
const locations = "저장 위치, 최종 테스트일";

// Slide and fade first, then close the gap. A replacement below the visible limit grows in the same interval.
function moveRow(box: HTMLElement, shift: number, entering = false) {
  const { height, paddingBlock, marginBlock, borderTopWidth } = getComputedStyle(box);
  const full = { height, paddingBlock, marginBlock, borderTopWidth, minHeight: 0, overflow: "hidden" };
  const faded = { transform: `translateX(${shift}px)`, opacity: 0 };
  const fade = 160, duration = fade + how.duration;
  const shut = { ...full, ...faded, height: "0px", paddingBlock: 0, marginBlock: 0, borderTopWidth: 0 };
  if (entering) return box.animate([shut, { ...full, opacity: 1 }], { ...how, delay: fade, fill: "backwards" });
  return box.animate([
    { ...full, transform: "translateX(0)", opacity: 1, easing: "ease-in" },
    { ...full, ...faded, offset: fade / duration, easing: how.easing },
    shut,
  ], { duration, fill: "forwards" });
}

// The last row takes the title and column headings with it.
function leaveHeading(box: HTMLElement | null) {
  if (!box || still()) return;
  const animation = moveRow(box, 0);
  return () => animation.cancel();
}

// One backup in the list of the regular drills: its last ones, the places it is kept at, and when the next one is.
function Regular({ job, filling, leaving, onGone, pc, records, picked, waits, left, onPick, onRemove }: { job: JobView; pc?: string; records: Rec[]; picked: boolean; waits: boolean; left?: number; onPick: (button: HTMLElement) => Promise<void>; onRemove: () => Promise<void>; filling: boolean; leaving: boolean; onGone: () => void }) {
  const row = useRef<HTMLLIElement>(null);
  const finish = useEffectEvent(onGone);
  const entering = useRef(filling);
  useLayoutEffect(() => {
    if (!leaving) {
      if (!entering.current || still()) return;
      const animation = moveRow(row.current!, 0, true);
      return () => animation.cancel();
    }
    entering.current = false;
    if (still()) { finish(); return; }
    const animation = moveRow(row.current!, 24);
    animation.onfinish = () => finish();
    return () => animation.cancel();
  }, [leaving]);
  const [busy, setBusy] = useState(false);
  const remove = async (button: HTMLButtonElement) => {
    setBusy(true);
    try { await onRemove(); }
    catch (e) { explain(button, bubbleReason((e as Error).message)); }
    finally { setBusy(false); }
  };
  const active = job.drilling ? "테스트 중" : waits ? "차례 기다림" : "";
  const dots = records.slice(0, DOTS).reverse(), places = placesOf(job), why = cannot(job);
  return (
    <li ref={row} inert={leaving} data-kind={job.type} data-r={records[0]?.result} data-picked={picked || undefined}>
      <span className={styles.identity}>
        <Kind type={job.type} />
        <span className={styles.who}><b>{nameOf(job)}</b>{pc && <small>{`[${pc}]`}</small>}</span>
      </span>
      <span className={styles.history}>
        <small className={styles.recent}><Recent /></small>
        <span className={styles.dots}>{dots.map((r, i) => <Drilled key={r.id} r={r} nth={records.length - dots.length + i + 1} />)}</span>
      </span>
      <span className={styles.storage}>
        <small>{locations}</small>
        <span className={styles.places}>{places.map((p) => {
          const last = records.find((r) => (r.place ?? (places.length === 1 ? FIRST_PLACE : "")) === p.id && (r.result === "ok" || r.result === "failed"));
          const name = titled(job, p.id);
          // Without saved Google folder names only a shortened link is known.
          const path = p.drive && !p.drive.s3 && !p.drive.way ? undefined : pathOf(filledOf(p), p.drive?.way);
          const full = path && wholeOf(path);
          const rows: Told["rows"] = [];
          if (full && full !== name) rows.push(["경로", full]);
          if (last) rows.push(["테스트 결과", WORD[last.result]]);
          return <Tip key={p.id} pin activateOnly head={name} sub={last && time(last.at)} rows={rows} tone={last?.result} data-r={last?.result}><i /><span>{name || NONE}</span><em>{last ? day(last.at) : NONE}</em></Tip>;
        })}</span>
      </span>
      <span className={styles.plan}><small>테스트 주기</small><b data-on={!!job.drill || undefined}>{job.drill ? testPeriod(job.drill) : "꺼짐"}</b></span>
      <span className={styles.next}><small>다음 테스트</small><span>{job.drilling && job.enabled && job.drill ? `테스트 중 ${Math.floor(job.drilling.share * 100)}%` : nextOf(job) || NONE}</span></span>
      <span className={styles.left}><small>남은 파일</small><b>{left === undefined ? NONE : bytes(left)}</b></span>
      {may("edit") && <span className={styles.acts}>
        <button type="button" {...buttonState(busy ? "진행 중" : active || why, busy || active ? "busy" : "unavailable", !busy && !!active)}
          onClick={(e) => { setBusy(true); void onPick(e.currentTarget).finally(() => setBusy(false)); }}>지금 테스트</button>
        <button type="button" {...block(busy && "진행 중", busy)} aria-label={`${nameOf(job)} 복원 테스트 제거`}
          onClick={(e) => { if (e.detail < 2) void remove(e.currentTarget); }}>제거</button>
      </span>}
    </li>
  );
}

// What there is to say about a step, one fact after the other.
function notes(r: Rec, s: DrillStep): string[] {
  const stuck = s.result === "ok" || s.result === "none" ? [] : [s.id === "clear" ? "지우지 못한 파일이 있음" : r.message];
  const room = r.need !== undefined && r.free !== undefined ? [`필요 ${bytes(r.need)}, 남음 ${bytes(r.free)}`] : [];
  if (s.id === "find") return [r.where ?? "", ...(r.parts ? [`파일 ${n(r.parts)}개`] : []), ...stuck];
  if (s.id === "fetch") return s.result === "none" ? ["저장 위치에서 바로 읽음"] : s.result === "ok" ? [`받은 용량 ${bytes(r.packed ?? 0)}`, "크기 일치"] : [...stuck, ...(s.result === "skipped" ? room : [])];
  if (s.id === "room") return [...stuck, ...room];
  if (s.id === "unpack") return s.result === "ok" ? [`파일 ${n(r.files ?? 0)}개`, r.folder ? "파일마다 크기 일치" : "파일마다 검사 값 일치"] : [...stuck, ...(r.last ? [`마지막으로 푼 파일 ${r.last}`] : [])];
  return s.result === "ok" ? ["테스트 폴더 비움", ...(r.most ? [`비운 용량 ${bytes(r.most)}`] : [])] : stuck;
}

function Detail({ r, pc }: { r: Rec; pc?: string }) {
  const top = Math.max(r.packed ?? 0, r.size ?? 0, r.most ?? 0, 1);
  const room: [string, number | undefined, string, Told["rows"]?][] = [["백업 파일", r.packed, "packed", r.where ? [["저장 위치", r.where]] : []], ["푼 파일", r.size, "size"], ["테스트 중 최대", r.most, "most"]];
  const rows: [string, string][] = [
    ["백업 파일", r.file ?? ""], ["저장 위치", r.where ?? ""], ...(pc ? [["PC", pc]] as [string, string][] : []), ["테스트 폴더", r.dir ?? ""],
    ["시작", `${day(r.at)} ${exact(r.at)}`], ["끝", r.durationMs ? `${day(r.at)} ${exact(new Date(Date.parse(r.at) + r.durationMs).toISOString())}` : ""],
    ["푼 파일 개수", r.files === undefined ? "" : n(r.files)], ["시작한 사람", r.by ?? "자동"],
  ];
  return (
    <div className={styles.detail}>
      <section>
        <h4>진행 단계</h4>
        <ol className={styles.line}>{STEPS.map(([id, name]) => {
          const s = r.steps.find((one) => one.id === id);
          return (
            <li key={id} data-r={s && s.result !== "none" ? s.result : undefined}>
              <span className={styles.node}>{s && s.result !== "none" && <Mark of={s.result} />}</span>
              <div><b>{name}</b><small>{s ? notes(r, s).filter(Boolean).map((text, i) => <span key={i}>{text}</span>) : NONE}</small></div>
              <time>{s && s.result !== "none" ? exact(s.at) : NONE}</time><em>{s?.ms ? took(s.ms) : NONE}</em>
            </li>
          );
        })}</ol>
      </section>
      <section>
        <h4>테스트에 쓴 공간</h4>
        <div className={styles.room}>{room.map(([name, size, id, rows]) => <div key={id}><span>{name}</span><Tip pin activateOnly head={name} sub={size === undefined ? undefined : rows ? bytes(size) : onDrive(r, size)} rows={rows} className={styles.track}><i data-of={id} style={{ width: `${((size ?? 0) / top) * 100}%` }} /></Tip><b>{size === undefined ? NONE : bytes(size)}</b></div>)}</div>
        <h4>테스트 정보</h4>
        <dl>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value || NONE}</dd></div>)}</dl>
      </section>
    </div>
  );
}

function Row({ r, nth, name, pc, open, onOpen }: { r: Rec; nth: number; name: string; pc?: string; open: boolean; onOpen: () => void }) {
  const whole = r.steps.reduce((sum, s) => sum + s.ms, 0) || 1;
  return (
    <li id={`drill-${r.id}`} className={styles.rec} data-kind={r.type} data-r={r.result} data-open={open || undefined}>
      <button type="button" aria-expanded={open} onClick={onOpen}>
        <time dateTime={r.at}>{timestamp(r.at)}</time>
        <span className={styles.end}><Drilled r={r} nth={nth} /><em>{WORD[r.result]}</em></span>
        <Kind type={r.type} />
        <span className={styles.who}><b>{name}</b><small>{pc && <span>{pc}</span>}<span>{r.where || NONE}</span></small></span>
        <span className={styles.how}><span className={styles.bar}>{r.steps.filter((s) => s.ms).map((s) => <Tip key={s.id} pin activateOnly head={STEPS.find(([id]) => id === s.id)![1]} sub={time(s.at)} rows={[["걸린 시간", took(s.ms)], ...(s.result === "ok" || s.id === "clear" || !r.message ? [] : [["이유", r.message] as [string, string]])]} tone={s.result === "ok" ? undefined : s.result} data-of={s.id} data-r={s.result === "ok" ? undefined : s.result} style={{ flexGrow: Math.max(s.ms / whole, 0.03) }} />)}</span><small>{r.message || r.file || NONE}</small></span>
        <span className={styles.much}><b>{spent(r) || NONE}</b><small>테스트에 쓴 공간</small></span>
        <span className={styles.duration}><b>{r.durationMs ? took(r.durationMs) : NONE}</b></span>
        <Arrow open={open} />
      </button>
      <Fold open={open} lazy><Detail r={r} pc={pc} /></Fold>
    </li>
  );
}

// Confirm the complete filtered set, including the pages not yet drawn.
function ClearTests({ list, found, card, result, sources, loaded, rows, done }: {
  list: PcView[]; found: Rec[]; card: string; result: Result | ""; sources: Map<string, Source>; loaded: boolean;
  rows: React.RefObject<HTMLOListElement | null>; done: (removed: Set<string>) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [asked, setAsked] = useState<{ found: Rec[]; card: string; result: string; list: PcView[]; sources: Map<string, Source> } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ gone: number; groups: Map<string, string[]> } | null>(null);
  const reason = busy ? "삭제 중" : !may("delete") ? "삭제 권한 없음" : "";
  const request = () => {
    const action = deletionPrompt(may("delete"), loaded, found.length);
    if (action === "wait") { setWaiting(true); return; }
    setWaiting(false);
    if (action !== "confirm") {
      if (button.current) explain(button.current, action);
      return;
    }
    setAsked({ found, card, result, list, sources });
  };
  const ready = useEffectEvent(request);
  useEffect(() => {
    if (!waiting || !loaded) return;
    const frame = requestAnimationFrame(() => ready());
    return () => cancelAnimationFrame(frame);
  }, [waiting, loaded]);
  const close = () => { if (!busy) setAsked(null); };
  const clear = async () => {
    if (reason || !asked) return;
    setBusy(true);
    const parts = testSelection(asked.found).filter(({ pc }) => !pc.startsWith(OURS)).map((p) =>
      ({ ...p, revision: asked.sources.get(p.pc)?.revision }));
    type Answer = { gone: number; failed: { pc: string; reason: string }[]; active?: { pc: string; id: string }[] };
    const answer: Answer = parts.length ? await ask<Answer>("/api/drills/selection", "DELETE", {
      card: asked.card, result: asked.result, parts,
    }).catch((e: Error) => ({ gone: 0, failed: parts.map(({ pc }) => ({ pc, reason: e.message || "기록 삭제 실패" })) })) : { gone: 0, failed: [] };
    const failed = new Map(answer.failed.map(({ pc, reason }) => [pc, reason]));
    for (const { id, online } of asked.list) {
      if (!online && !parts.some((p) => p.pc === id)) failed.set(id, "연결 안 됨");
    }
    const active = new Map(answer.active?.map(({ pc, id }) => [pc, id]));
    const removed = asked.found.filter((r) => !failed.has(r.pc) && active.get(r.pc) !== r.id);
    const virtual = removed.filter((r) => r.pc.startsWith(OURS)).map((r) => r.id);
    hideVirtualTests(virtual);
    const gone = answer.gone + virtual.length;
    const groups = new Map<string, string[]>();
    for (const { id, name } of asked.list) {
      const problem = failed.get(id);
      if (!problem) continue;
      const names = groups.get(problem) ?? [];
      names.push(name || "이 PC");
      groups.set(problem, names);
    }
    const ids = new Set(removed.map((r) => JSON.stringify([r.pc, r.id])));
    const finish = () => {
      setBusy(false);
      setAsked(null);
      if (ids.size) done(ids);
      if (groups.size) setReport({ gone, groups });
      // Let the browser finish adjusting scroll after the rows collapse.
      else requestAnimationFrame(() => requestAnimationFrame(() => {
        if (button.current) explain(button.current, gone ? `${n(gone)}개 삭제` : "테스트 기록 없음");
      }));
    };
    if (rows.current && found.length && found.every((r) => ids.has(JSON.stringify([r.pc, r.id])))) slide(rows.current, false, finish);
    else {
      const fading = [...(rows.current?.children ?? [])].filter((_, i) => found[i] && ids.has(JSON.stringify([found[i].pc, found[i].id])));
      if (!still() && fading.length) await Promise.allSettled(fading.map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], how).finished));
      finish();
    }
  };
  return <>
    <button type="button" ref={button} aria-haspopup="dialog" aria-expanded={!!asked || !!report} {...block(reason, busy)} onClick={request}><Sign of="remove" />테스트 기록 삭제</button>
    {report && <Bubble frame={button} at="" confirm="테스트 기록 삭제" onClose={() => setReport(null)}>
      <div className={styles.report}>
        <div><strong>{`${n(report.gone)}개 삭제`}</strong><button type="button" onClick={() => setReport(null)}>닫기</button></div>
        <div tabIndex={0}>{[...report.groups].map(([problem, names]) =>
          <div key={problem}>
            <strong>{`삭제 안 됨 (${problem}):`}</strong>
            {names.map((name, i) => <span key={i} data-keep>{name}</span>)}
          </div>)}</div>
      </div>
    </Bubble>}
    {asked && <Bubble frame={button} at="" confirm="테스트 기록 삭제" onClose={close}>
      <div className={styles.confirm}>
        <strong>{`${n(asked.found.length)}개 삭제?`}</strong>
        <button type="button" {...block(busy && "삭제 중", busy)} onClick={close}>취소</button>
        <button type="button" {...block(reason, busy)} onClick={clear}>{busy ? "삭제 중" : "확인"}</button>
      </div>
    </Bubble>}
  </>;
}

// History can include removed cards, including the same card ID on different PCs.
const cardKey = (pc: string | undefined, id: string) => JSON.stringify([pc ?? "", id]);
const jobKey = (job: JobView) => cardKey(job.pc, job.id);
const recordKey = (r: Rec) => cardKey(r.pc, r.job);

function Fraction({ ok, total }: { ok: number; total: number }) {
  const text = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = text.current!;
    // Measure the localized digits and grouping separators, including a late font load.
    const fit = () => node.style.setProperty("--fit", String(Math.min(1, 70 / node.offsetWidth)));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ok, total]);
  return <b ref={text}>{n(ok)}<small>/{n(total)}</small></b>;
}

function Summary({ records, loaded }: { records: Rec[]; loaded: boolean }) {
  const groups = useMemo(() => Map.groupBy(records, (r) => r.result), [records]);
  const count = (result: Result) => groups.get(result)?.length ?? 0;
  const last = (r?: Rec) => r ? `마지막: ${day(r.at)}` : NONE;
  const total = records.length, ok = count("ok"), failed = ok + count("failed");
  const end = (amount: number) => `${total ? amount / total * 100 : 0}%`;
  const ring = {
    "--test-success": end(ok),
    "--test-failure": end(failed),
    "--test-skip": end(failed + count("skipped")),
    "--test-end": end(total),
  } as React.CSSProperties;
  return (
    <dl className={styles.sums}>
      <div className={styles.rate}><dt>성공</dt><dd>
        <Tip head="테스트 횟수" sub={n(total)} rows={RESULTS.map((which) => [WORD[which], n(count(which))])} style={ring}>
          {loaded ? <Fraction key={`${ok}/${total}`} ok={ok} total={total} /> : <b>{NONE}</b>}
        </Tip>
      </dd></div>
      <div><dt>테스트 횟수</dt><dd><b key={total}>{loaded ? n(total) : NONE}</b><small>{last(records[0])}</small></dd></div>
      {RESULTS.map((which) => <div key={which} data-r={which} data-any={count(which) > 0 || undefined}>
        <dt><i aria-hidden="true" />{WORD[which]}</dt>
        <dd><b key={count(which)}>{loaded ? n(count(which)) : NONE}</b><small>{last(groups.get(which)?.[0])}</small></dd>
      </div>)}
    </dl>
  );
}

// The restore drills: what runs, how each backup stands, and every drill there ever was.
export default function DrillLog({ list, jobs, pcOf, label, file }: { file?: string; list: PcView[]; jobs: JobView[]; pcOf?: (job: { pc?: string }) => string; label: string }) {
  const { records, waits, left, loaded, again, current, sources, discard } = useRecords(list, jobs);
  const history = useRef<HTMLOListElement>(null);
  const [result, setResult] = useState<Result | "">("");
  const [of, setOf] = useState("");
  const [open, setOpen] = useState<string[]>([]);
  const [rows, setRows] = useState(ROWS);
  const byJob = useMemo(() => Map.groupBy(records, recordKey), [records]);
  const nth = useMemo(() => new Map([...byJob.values()].flatMap((its) => its.map((r, i) => [r, its.length - i] as const))), [byJob]); // the how manyth of its backup
  const can = jobs.filter((job) => job.method !== "sync");
  const [picked, setPicked] = useState(file !== undefined ? jobs[0]?.id ?? "" : "");
  const [begun, setBegun] = useState<{ id: string; n: number; last?: string }>({ id: "", n: 0 }); // the last one that was started in the list, how many times that was done, and its newest record before
  const starting = useRef(new Set<string>());
  const [all, setAll] = useState(false);
  // Until one is chosen: the one that runs, or the first that never had a drill, or else the one whose last was the longest ago.
  const lastAt = (job: JobView) => Date.parse(byJob.get(jobKey(job))?.[0]?.at ?? "") || 0;
  const stage = jobs.find((job) => job.id === picked) ?? (loaded ? jobs.find((job) => job.drilling) ?? can.filter((job) => !cannot(job)).sort((a, b) => lastAt(a) - lastAt(b))[0] ?? jobs[0] : undefined);
  const known = new Map(jobs.map((job) => [jobKey(job), job]));
  const lefts = new Map(left.map(({ job, bytes }) => [job, bytes]));
  const has = (job: JobView) => !!job.drill || lefts.has(job.id);
  const lines = jobs.filter((job) => !job.drillRemoved && (job.method !== "sync" || has(job))).toSorted((a, b) => Number(has(b)) - Number(has(a)) || lastAt(a) - lastAt(b));
  const shown = lines.slice(0, all ? undefined : LINES);
  // Keep only previously visible rows in their original slots while the server marks them removed.
  const [previous, setPrevious] = useState(shown);
  const visible = [...shown];
  previous.forEach((job, i) => {
    if (known.get(jobKey(job))?.drillRemoved) visible.splice(i, 0, job);
  });
  if (previous.length !== visible.length || previous.some((job, i) => job !== visible[i])) setPrevious(visible);
  // Keep the last count on the disappearing button until the exits finish.
  const extra = Math.max(0, lines.length - LINES);
  const [more, setMore] = useState(extra);
  if (more !== extra && (extra || visible.length === shown.length)) setMore(extra);
  // Keep the selected PC separate from the raw card ID used by its deletion API.
  const nameFor = (r: Rec) => nameOf(known.get(recordKey(r)) ?? { ...NAMELESS, ...r });
  const choices = [
    ...jobs.filter((j) => byJob.has(jobKey(j))).map((j) => ({ id: jobKey(j), card: j.id, name: nameOf(j), pc: j.pc, pcName: pcOf?.(j) })),
    ...[...byJob].flatMap(([id, [r]]) => known.has(id) ? [] : [{ id, card: r.job, name: nameFor(r), pc: r.pc, pcName: pcOf?.(r) }]),
  ];
  const choice = choices.find(({ id }) => id === of);
  const chosen = choice?.id ?? "";
  const scope = choice ? list.filter((p) => p.id === (choice.pc ?? "")) : list;
  const summary = byJob.get(chosen) ?? records;
  const nextTest = nextOf(...(chosen ? jobs.filter((j) => jobKey(j) === chosen) : jobs));
  const found = result ? summary.filter((r) => r.result === result) : summary;
  const top = useRef<HTMLDivElement>(null);
  const post = async (job: JobView, what: "now" | "stop", body?: unknown) => { setPicked(job.id); await ask(at(job.pc, `/api/drills/${job.id}/${what}`), "POST", body); again(); };
  const remove = async (job: JobView) => { try { await ask(at(job.pc, `/api/drills/${job.id}/remove`), "POST"); } finally { again(); } };
  // Starts one in the list and shows it at the top. When it cannot be, only the button says why.
  const choose = async (job: JobView, button: HTMLElement) => {
    if (starting.current.has(job.id)) return explain(button, "진행 중");
    starting.current.add(job.id);
    try {
      if (!job.drilling && !waits.includes(job.id)) {
        const last = byJob.get(jobKey(job))?.[0]?.id ?? "", hinder = hinders(await readyOf(job.pc, job.id));
        if (hinder) return explain(button, bubbleReason(hinder));
        await post(job, "now", {});
        setBegun(({ n }) => ({ id: job.id, n: n + 1, last }));
      }
      setPicked(job.id);
    } catch (e) { return explain(button, bubbleReason((e as Error).message)); } finally { starting.current.delete(job.id); }
    top.current?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const tell = (id: string) => { setResult(""); setOf(""); setRows((most) => Math.max(most, records.findIndex((r) => r.id === id) + 1)); setOpen((ids) => (ids.includes(id) ? ids : [...ids, id])); setTimeout(() => document.getElementById(`drill-${id}`)?.scrollIntoView({ block: "center" }), 60); };
  const pick = (change: () => void) => { change(); setRows(ROWS); };

  const panel = <Stage key={`${stage?.id ?? ""} ${begun.n}`} jobs={jobs} job={stage} begun={begun.id === stage?.id ? begun.last : undefined} first={file} pcOf={pcOf} records={(stage && byJob.get(jobKey(stage))) ?? []} waits={!!stage && waits.includes(stage.id)} onPick={(id) => { setPicked(id); setBegun(({ n }) => ({ id: "", n })); }} onNow={(pick) => post(stage!, "now", pick)} onStop={() => post(stage!, "stop")} onTell={tell} />;
  // A file selected in the backup files tab keeps its drill and its result in that window.
  if (file !== undefined) {
    const result = records.find((r) => r.job === stage?.id && open.includes(r.id));
    return <section className={styles.drills} aria-label={label} aria-busy={!loaded}>
      {panel}
      {result && <div id={`drill-${result.id}`}><Detail r={result} pc={pcOf?.(result)} /></div>}
    </section>;
  }

  return (
    <section className={styles.drills} aria-label={label} aria-busy={!loaded}>
      <div ref={top}>{panel}</div>

      {visible.length > 0 && <>
      <h2 ref={lines.length ? undefined : leaveHeading} className={styles.lower}>자동 복원 테스트
        <span className={styles.legend}>
          {RESULTS.map((result) => <span key={result}><span className={styles.mark} data-r={result} aria-hidden="true"><i><Mark of={result} /></i></span>{WORD[result]}</span>)}
        </span>
      </h2>
      <div className={styles.regular} data-edit={may("edit") || undefined}>
        <div ref={lines.length ? undefined : leaveHeading} className={styles.columns}>
          <span>백업 카드</span><span className={styles.recent}><Recent /></span><span>{locations}</span><span>테스트 주기</span><span>다음 테스트</span><span>남은 파일</span>
        </div>
        <ul>{visible.map((job) => <Regular key={jobKey(job)} job={job} filling={!all && visible.length > LINES} leaving={!!known.get(jobKey(job))?.drillRemoved} onGone={() => setPrevious((rows) => rows.filter((r) => r.id !== job.id))} pc={pcOf?.(job)} records={byJob.get(jobKey(job)) ?? []} picked={job.id === stage?.id} waits={waits.includes(job.id)} left={lefts.get(job.id)} onPick={(button) => choose(job, button)} onRemove={() => remove(job)} />)}
          {more > 0 && <li ref={extra ? undefined : leaveHeading} inert={!extra} className={styles.rest}><button type="button" className={styles.more} onClick={() => setAll(!all)}>{all ? "접기" : `더 보기 (${n(more)}개 남음)`}</button></li>}
        </ul>
      </div></>}

      <h2 className={styles.head}>테스트 기록
        <CardPicker className={styles.filter} cards={choices} value={chosen} empty="전체 백업 카드" onPick={(next) => pick(() => setOf(next))} />
        {nextTest && <small className={styles.forecast}>다음 테스트 <b>{nextTest}</b></small>}
      </h2>
      <Summary records={summary} loaded={loaded} />
      <div className={styles.list}>
        <h3>테스트 기록
          <span className={styles.results} role="group" aria-label="테스트 결과">{(["", ...RESULTS] as const).map((which) => <button key={which} type="button" aria-pressed={result === which} onClick={() => pick(() => setResult(which))}>{which ? WORD[which] : "전체"}</button>)}</span>
          <ClearTests list={scope} found={found} card={choice?.card ?? ""} result={result} sources={sources} loaded={current} rows={history} done={discard} />
        </h3>
        <ol ref={history}>{found.slice(0, rows).map((r) => <Row key={cardKey(r.pc, r.id)} r={r} nth={nth.get(r) ?? 1} name={nameFor(r)} pc={pcOf?.(r)} open={open.includes(r.id)} onOpen={() => setOpen(open.includes(r.id) ? open.filter((id) => id !== r.id) : [...open, r.id])} />)}</ol>
        {found.length > rows && <button type="button" className={styles.more} onClick={() => setRows(rows + ROWS)}>{`더 보기 (${n(found.length - rows)}개 남음)`}</button>}
      </div>
    </section>
  );
}
