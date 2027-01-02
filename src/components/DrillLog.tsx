import { TEST_ROWS } from "@/lib/drill-lists";
import PageNumbers from "./PageNumbers";
import { useClock } from "./visible-clock";
import type { DrillMarks } from "@/lib/drill-lists";
import { deletionPrompt } from "@/lib/test-selection";
import { cardKey, useRecords, type Rec, type Sums } from "./drill-records";
import { restoreText } from "@/lib/words";
import { block, explain, buttonState } from "./explain";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { language } from "@/i18n";
import { FIRST_PLACE, isMany, placesOf } from "@/lib/places";
import { cloudName } from "@/lib/steps";
import type { FileSource, DrillReady, DrillRecord, DrillStep, DrillStepId, JobView, PcView } from "@/lib/types";
import CardPicker from "./CardPicker";
import { ask } from "./ask";
import Arrow from "./Arrow";
import styles from "./DrillLog.module.css";
import { earlier, nextOf } from "./drill-date";
import FilePicker, { fileKey, nameAt, type PickedFile } from "./FilePicker";
import { placeCalled } from "./store-of-place";
import { testPeriod } from "./Drills";
import Fold from "./Fold";
import { bytes, madeAt, time, timestamp, took } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { filledOf, pathOf, wholeOf } from "./folder-names";
import { at, may } from "./me";
import Bubble from "./Bubble";
import KeptTests from "./KeptTests";
import { dockWhy, type DrillWay, onlyUnpacks, startWay } from "@/lib/drill-kinds";
import DrillWays, { dockOf, factsOf, notDocked, pulled, staysOf, useDocks, wayName } from "./DrillWays";
import type { OwnTest } from "./own-test";
import { ALL, OURS } from "@/lib/virtual-id";
import { rowsOf, type Sort } from "./both";
import { askAll, type Crowd, useHold, useVirtual } from "./virtual-line";
import { how, slide, still } from "./slide";
import Steady from "./Steady";
import Tip, { type Told } from "./Tip";

type Result = DrillRecord["result"];
const WORD: Record<Result, string> = { ok: "성공", failed: "실패", skipped: "건너뜀", stopped: "중단" };
const DID: Record<Result, string> = { ok: "성공했음", failed: "실패했음", skipped: "건너뛰었음", stopped: "중단했음" };
const RESULTS = Object.keys(WORD) as Result[];
const STEPS: [DrillStepId, string][] = [["find", "백업 찾기"], ["dock", "프로그램 설치"], ["fetch", "내려받기"], ["room", "빈 용량 확인"], ["unpack", "압축 풀고 검사"], ["put", "백업 넣기"], ["boot", "켜기"], ["look", "내용 확인"], ["clear", "테스트 폴더 삭제"], ["drop", "도커 삭제"]];
const DOCKED: DrillStepId[] = ["dock", "put", "boot", "look", "drop"]; // only when it is put back in Docker
const PLAINLY: DrillStepId[] = ["find", "dock", "unpack", "look", "drop"]; // any other kind is unpacked right into it
const ENDS: DrillStepId[] = ["clear", "drop"]; // what goes at the end, or stays
// old: a record of a version that deleted the folder and the container in one step.
const stepsOf = (type?: string, how?: string, old?: boolean): typeof STEPS => {
  const all = waysOf(type, how);
  return old ? [...all.filter(([id]) => !ENDS.includes(id)), ["clear", "테스트 파일 삭제"]] : all;
};
const isOld = (how?: string, steps?: DrillStep[]) => how === "docker" && !!steps?.some((s) => s.id === "clear") && !steps.some((s) => s.id === "drop");
const waysOf = (type?: string, how?: string) => (how !== "docker" ? STEPS.filter(([id]) => !DOCKED.includes(id)) : type && onlyUnpacks(type, how) ? STEPS.filter(([id]) => PLAINLY.includes(id)).map(([id, name]): (typeof STEPS)[number] => [id, id === "dock" ? "도커 준비" : name]) : STEPS);
const DOTS = 8; // the last ones on a card: as many as its column has room for
const FEW = 5; // in a narrower window
const LINES = 6;
const NONE = "\u00a0";
const NOTHING: DrillReady["files"] = [];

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
  const steps = r.steps.filter((s) => !ENDS.includes(s.id)), stop = r.result === "ok" ? undefined : steps.find((s) => s.result !== "ok" && s.result !== "none") ?? steps.at(-1);
  const at = STEPS.find(([id]) => id === stop?.id)?.[1], room = spent(r);
  return {
    head: DID[r.result], sub: time(r.at), tone: r.result,
    rows: [...(at ? [["멈춘 단계", at, r.message]] : r.result !== "ok" && r.message ? [["이유", r.message]] : []) as [string, ...string[]][], ...(room ? [["쓴 공간", room]] as [string, string][] : [])],
  };
}

const Drilled = ({ r, nth }: { r: DrillRecord; nth: number }) => <Tip {...told(r)} pin activateOnly className={styles.mark} data-r={r.result} data-long={Math.min(String(nth).length, 4)}><Mark of={r.result} /><b>{n(nth)}</b></Tip>;

// stays: what will not be deleted, as it is chosen before one begins.
const Stepper = ({ type, steps, live, how, stays }: { type?: string; steps?: DrillStep[]; live?: JobView["drilling"]; how?: string; stays?: DrillStepId[] }) => {
  const last = live && steps?.at(-1), all = stepsOf(type, how, isOld(how, steps) && (!live || onlyUnpacks(type ?? "", how)));
  // eslint-disable-next-line react-hooks/purity -- a clock
  const now = Date.now();
  return (
    <ol className={styles.steps} data-many={all.length > 6 || undefined}>{all.map(([id, name]) => {
      const step = steps?.find((s) => s.id === id), here = !!step && step === last && step.result !== "none", bad = step && step.result !== "ok" && step.result !== "none" ? step.result : undefined;
      return (
        <li key={id} data-stays={(step ? step.result === "none" && ENDS.includes(id) : stays?.includes(id)) || undefined} data-l={!step ? undefined : here ? "here" : step.result === "none" ? "none" : "done"} data-r={bad}>
          <span className={styles.node}>{step && !here && step.result !== "none" && <Mark of={step.result} />}</span>
          <b>{name}</b>
          <small>{(step ? step.result === "none" && ENDS.includes(id) : stays?.includes(id)) ? "남김" : !step || step.result === "none" ? NONE : here ? <><span>{took(now - Date.parse(step.at))}</span>{!!live?.total && <span>{`${bytes(live.done ?? 0)} / ${bytes(live.total)}`}</span>}</> : step.ms ? took(step.ms) : NONE}</small>
        </li>
      );
    })}</ol>
  );
};

const titled = (job: JobView, id?: string) => { const p = placesOf(job).find((one) => one.id === id); return p ? job.called?.[p.id] || (p.drive ? cloudName(p.drive) : p.dest) : ""; };
const cannot = (job: JobView) => (job.method === "sync" ? "동기화 백업은 복원 테스트 없음" : job.draft ? "설정 필요" : !job.lastSuccess ? "백업 파일 없음" : "");

const bubbleReason = (text: string) => text === "PC와 연결이 끊김" ? "지금 연결되지 않음" : restoreText(text);
const readyOf = async (pc: string | undefined, id: string, file = "", source?: FileSource) => {
  const query = new URLSearchParams({ at: file, ...(source && { place: source.place, stored: source.name }) });
  const ready = await ask<DrillReady>(at(pc, `/api/drills/${id}/ready?${query}`));
  if (source && !ready.scoped && !ready.problem) return { ...ready, problem: "프로그램 버전업 필요" };
  return ready;
};
// Why it cannot begin. One whose room is only reckoned may: it is looked at again on the way.
const hinders = ({ problem, exact, free, need }: DrillReady, apart = false) => restoreText(problem ?? "") || (!apart && exact && free !== undefined && need !== undefined && free < need ? "테스트 폴더의 빈 용량이 모자람" : "");

// A drill right now: what is chosen, how it goes and how it ended, all at one place that keeps its size.
// inside: it is a part of a restore, where the card and the file are chosen above it. no: why none can begin there.
export function Stage({ inside, no = "", crowd, jobs, job, begun, first = "", source: given, pcOf, records, waits, onPick, onNow, onStop }: { inside?: boolean; no?: string; crowd?: Crowd; jobs: JobView[]; job?: JobView; begun?: string; first?: string; source?: FileSource; pcOf?: (job: { pc?: string }) => string; records: DrillRecord[]; waits: boolean; onPick: (id: string) => void; onNow: (pick: { at?: string; place?: string; stored?: string; how?: string; dock?: string; keep?: boolean; folder?: boolean; on?: boolean }) => Promise<void>; onStop: () => Promise<void> }) {
  // given: the one file that this is about. Else the newest one is taken, until one is chosen with its store.
  const [chosen, setChosen] = useState<PickedFile | null>(null), file = chosen?.at ?? first;
  const source = useMemo((): FileSource | undefined => given ?? (chosen ? { place: chosen.place, name: chosen.name } : undefined), [given, chosen]);
  const [turn, setTurn] = useState(0); // what was chosen already can be chosen again
  const [list, setList] = useState<{ files: DrillReady["files"]; latest?: string }>();
  const [loaded, setReady] = useState<DrillReady | null>(null);
  const [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const [before, setBefore] = useState<string | null>(begun ?? null); // the newest record when it was started: another one is its result
  const live = job?.drilling, id = job?.id, pc = job?.pc, why = job ? cannot(job) : "";
  const done = before !== null && !live && !waits && records[0] && records[0].id !== before ? records[0] : undefined;
  const idle = !live && !waits && !done;
  const [wish, setWay] = useState<DrillWay>(); // until one is chosen, it is done as the card says
  const mine: DrillWay = job?.drillDocker ? wish ?? (job.drillKept ? startWay(job.type, job.drillWay) : job.drillWay) ?? { how: "unzip" } : { how: "unzip" };
  const shown = live ?? done, how = shown ? shown.how ?? "unzip" : mine.how;
  const plain = !!job && onlyUnpacks(job.type, how), keeps = !!job?.drillKept, folders = !!job?.drillFolder; // plain: no folder of the PC is used
  const docks = useDocks(job, !!job?.drillDocker && !why && mine.how === "docker", file), dock = mine.how === "docker" ? docks.looks[mine.pc ?? ""] : undefined;
  const button = useRef<HTMLButtonElement>(null), pressed = useRef(0);
  const stage = useRef<HTMLElement>(null);
  const began = live?.at ? Date.parse(live.at) : 0;
  const step = live?.steps?.at(-1);
  const remaining = (ms: number) => live && live.share > 0.05 && live.share < 1 && ms > 5000 ? (ms / live.share) * (1 - live.share) : 0;
  const at = useClock(stage, !!live, (t) => {
    const left = remaining(t - began);
    return [took(t - began), left && took(left), step && step.result !== "none" && took(t - Date.parse(step.at))].join();
  }, began + 500);
  useEffect(() => {
    if (!id || why || !idle) return;
    let left = false;
    readyOf(pc, id, file, source).then((r) => {
      if (left) return;
      setReady(r);
      if (given || !source) setList({ files: r.files, latest: file ? undefined : r.place });
      else if (r.all) setList({ files: r.all, latest: r.auto });
    }, (e: Error) => { if (!left) setReady({ files: [], dir: "", problem: restoreText(e.message) }); });
    return () => { left = true; };
  }, [id, pc, why, idle, file, source, given, turn]);
  const ready = why ? null : loaded;
  const known = idle ? ready : null, where = live?.where ?? done?.where ?? "";
  // Where it is, known by its id: a record has only the words of it.
  const place = !job ? undefined : live ? placeCalled(job, live.where) : done ? done.place : chosen?.place ?? ready?.place;
  const latest = why ? undefined : file ? list?.latest : place ?? (idle ? list?.latest : undefined);
  const share = live ? Math.min(99, Math.floor(live.share * 100)) : 0;
  const gone = began ? at - began : 0, left = remaining(gone);
  const go = (what: () => Promise<void>) => { setBusy(true); setSaid(""); what().catch((e: Error) => setSaid(restoreText(e.message))).finally(() => setBusy(false)); };
  const picker = useMemo(() => (job?.id.startsWith(OURS) ? [...jobs, job] : jobs).map((j) => ({ id: j.id, name: nameOf(j), type: j.type, pc: j.pc, pcName: pcOf?.(j) })), [jobs, job, pcOf]);
  const docked = mine.how === "docker" && dock ? dockWhy(dock) : ""; // why Docker cannot be used
  const change = (what: () => void) => { setTurn((n) => n + 1); setBefore(null); setSaid(""); setReady(null); what(); };
  const problem = said || (!job && "등록된 백업 없음") || (idle && !may("edit") ? "권한 없음" : "") || (known ? hinders(known, plain) : "") || (idle ? restoreText(docked) : "");
  const reason = !job ? "등록된 백업 없음" : !may("edit") ? "권한 없음" : (idle || done) && (no || why || (known && bubbleReason(hinders(known, plain))) || restoreText(docked));
  const active = live ? "테스트 중" : waits ? "차례 기다림" : "";
  const newest = !file && done?.file && done.file !== nameAt(list?.files[0], latest) ? undefined : list?.files[0]; // a test that is over may have been of an older one
  const fileReason = active || (!job ? "등록된 백업 없음" : why || (!list ? ready ? bubbleReason(ready.problem ?? "") || "테스트할 백업 파일 없음" : "확인 중" : !list.files.length && (bubbleReason(ready?.problem ?? "") || "테스트할 백업 파일 없음")));
  const word = live ? "테스트 중단" : waits ? "대기 취소" : done ? "다시 테스트" : "테스트 시작";
  // At once. Only when it cannot be, the button says why.
  const start = async () => {
    const last = records[0]?.id ?? "", hinder = hinders(known ?? await readyOf(pc, id!, file, source), onlyUnpacks(job!.type, mine.how));
    if (hinder) { if (button.current) explain(button.current, bubbleReason(hinder)); return; }
    if (mine.how === "docker") {
      const no = dockWhy(await dockOf(job!, mine.pc, file));
      if (no) { docks.look(mine.pc ?? ""); if (button.current) explain(button.current, restoreText(no)); return; }
    }
    await onNow({ at: file || undefined, ...(job!.drillDocker && { how: mine.how, ...(mine.pc && { dock: mine.pc }), ...(keeps && { keep: !!mine.keep }), ...(folders && mine.how === "docker" && { folder: !!mine.folder }), ...(mine.on && mine.how === "docker" && { on: true }) }), ...(source && { place: source.place, stored: source.name }) });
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
    ? [["테스트에 쓴 공간", done.most ? bytes(done.most) : ""], done.facts ? ["확인한 내용", factsOf(done.facts)[0] ?? ""] : ["푼 파일 개수", done.files === undefined ? "" : n(done.files)], ["걸린 시간", took(done.durationMs)], done.how ? ["도커를 쓴 PC", done.dock ?? ""] : ["저장 위치", done.where ?? ""]]
    : live
      ? [["백업 파일", live.packed ? bytes(live.packed) : ""], ["저장 위치", live.where ?? ""], ["지난 시간", gone > 0 ? took(gone) : ""], ["남은 시간", left ? `약 ${took(left)}` : ""]]
      : [["백업 파일", known?.packed ? bytes(known.packed) : ""], ...(plain ? [["도커에 필요한 용량", dock?.room ? `약 ${bytes(dock.room)}` : ""]] as [string, string][] : [["필요한 용량", known?.need === undefined ? "" : known.exact ? bytes(known.need) : `약 ${bytes(known.need)}`], ["남은 용량", known?.free === undefined ? "" : bytes(known.free)]] as [string, string][]), ...(mine.how === "docker" ? [["프로그램 내려받기", pulled(dock)]] as [string, string][] : [])];
  return (
    <section ref={stage} className={inside ? styles.inside : styles.stage} data-kind={job?.type} data-on={!!live || undefined} data-r={done?.result} aria-label="지금 테스트">
      {!inside && <><header>
        <h2><Sign of="restore" />지금 테스트</h2>
      </header>
      <div className={styles.picks}>
        <label><small>백업 카드</small>
          <CardPicker quiet className={styles.target} value={id ?? ""} empty={job ? undefined : NONE}
            crowd={crowd} cards={picker}
            onPick={(next) => change(() => { setChosen(null); setWay(undefined); setList(undefined); onPick(next); })} />
        </label>
        <FilePicker key={job?.id} className={styles.file} job={job} files={(!why && list?.files) || NOTHING} when={madeAt} any={given ? undefined : why ? NONE : newest ? `최신 백업 ${madeAt(newest.at)}` : "최신 백업"} latest={latest} where={where} only={given?.place} anyFile={why ? undefined : (!file && done?.file) || nameAt(list?.files[0], latest)} no={fileReason}
          value={chosen ? fileKey(chosen) : first ? fileKey({ at: first, place: given?.place ?? ready?.place ?? "" }) : ""} onPick={(next) => change(() => setChosen(next))} />
      </div></>}
      {job && <div className={styles.ways}><small>테스트 방식</small>
        <DrillWays key={job.id} live type={job.type} keeps={keeps} folders={folders} way={live ? { ...mine, how: live.how ?? "unzip" } : mine} docks={docks} box={{ job, on: !!live, kept: done?.box }} no={notDocked(job)} what={active || (!may("edit") ? "권한 없음" : no || why)} onPick={(way) => { setBefore(null); setSaid(""); setWay(way); }} />
      </div>}
      <div className={styles.body}>
        {done
          ? <Tip {...told(done)} className={styles.ring} data-end={done.result} style={{ "--p": 100 } as React.CSSProperties}><b><Mark of={done.result} /></b><small>{WORD[done.result]}</small></Tip>
          : <div className={styles.ring} style={{ "--p": live ? share : 0 } as React.CSSProperties}><b>{live ? `${share}%` : job ? <Icon type={job.type} /> : null}</b><small>{live ? "테스트 중" : waits ? "대기" : problem || !known ? NONE : "준비"}</small></div>}
        <div>
          <Stepper type={job?.type} steps={live?.steps ?? done?.steps} live={live} how={how} stays={shown ? undefined : staysOf(mine)} />
          <dl style={{ "--n": facts.length } as React.CSSProperties}>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value || NONE}</dd></div>)}</dl>
        </div>
        <div className={styles.press}>
          <button type="button" className={live || waits ? undefined : styles.big} ref={button} {...buttonState(busy ? "진행 중" : reason || active, busy || !reason ? "busy" : "unavailable", !busy && !reason)} onClick={press}><Sign of={live || waits ? "stop" : done ? "restore" : "run"} /><Steady of={["테스트 시작", "테스트 중단", "대기 취소", "다시 테스트"]} now={word} /></button>
        </div>
      </div>
      <p className={styles.where}><small>{plain ? "푸는 곳" : "테스트 폴더"}</small><span>{plain ? "도커 컨테이너 안" : live?.dir ?? done?.dir ?? (ready?.dir || NONE)}</span></p>
      {job && <KeptTests job={job} no={active} inside={inside} />}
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
function Regular({ job, filling, leaving, onGone, pc, marks, picked, waits, left, onPick, onRemove }: { job: JobView; pc?: string; marks?: DrillMarks; picked: boolean; waits: boolean; left?: number; onPick: (button: HTMLElement) => Promise<void>; onRemove: () => Promise<void>; filling: boolean; leaving: boolean; onGone: () => void }) {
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
  const records = marks?.items ?? [], many = marks?.n ?? 0;
  const dots = records.slice(0, DOTS).reverse(), places = placesOf(job), why = cannot(job);
  return (
    <li ref={row} inert={leaving} data-kind={job.type} data-r={records[0]?.result} data-picked={picked || undefined}>
      <span className={styles.identity}>
        <Kind type={job.type} />
        <span className={styles.who}><b>{nameOf(job)}</b>{pc && <small>{`[${pc}]`}</small>}</span>
      </span>
      <span className={styles.history}>
        <small className={styles.recent}><Recent /></small>
        <span className={styles.dots}>{dots.map((r, i) => <Drilled key={r.id} r={r} nth={many - dots.length + i + 1} />)}</span>
      </span>
      <span className={styles.storage}>
        <small>{locations}</small>
        <span className={styles.places}>{places.map((p) => {
          const last = [marks?.places[p.id], !isMany(job) && p.id === FIRST_PLACE ? marks?.places[""] : undefined].filter((one) => !!one).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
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
      <span className={styles.next}><small>다음 테스트</small><span>{job.drilling && job.drill ? `테스트 중 ${Math.floor(job.drilling.share * 100)}%` : nextOf(job) || NONE}</span></span>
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
  const stuck = s.result === "ok" || s.result === "none" ? [] : [s.id === "clear" ? "지우지 못한 파일이 있음" : s.id === "drop" ? "지우지 못한 컨테이너가 있음" : r.message];
  const room = r.need !== undefined && r.free !== undefined ? [`필요 ${bytes(r.need)}, 남음 ${bytes(r.free)}`] : [];
  if (s.id === "find") return [r.where ?? "", ...(r.parts ? [`파일 ${n(r.parts)}개`] : []), ...stuck];
  if (s.id === "fetch") return s.result === "none" ? ["저장 위치에서 바로 읽음"] : s.result === "ok" ? [`받은 용량 ${bytes(r.packed ?? 0)}`, "크기 일치"] : [...stuck, ...(s.result === "skipped" ? room : [])];
  if (s.id === "room") return [...stuck, ...room];
  if (s.id === "unpack") return s.result === "ok" ? [`파일 ${n(r.files ?? 0)}개`, r.folder ? "파일마다 크기 일치" : "파일마다 검사 값 일치"] : [...stuck, ...(r.last ? [`마지막으로 푼 파일 ${r.last}`] : [])];
  if (s.id === "dock") return s.result === "ok" ? [...(r.maker ? [`버전 ${r.maker}`, ...(r.made ? [`백업은 ${r.made}`] : [])] : []), r.dock ?? ""] : stuck;
  if (s.id === "put") return s.result === "ok" ? ["컨테이너에 복사"] : stuck;
  if (s.id === "boot") return s.result === "ok" ? ["정상 응답"] : stuck;
  if (s.id === "look") return s.result === "ok" ? factsOf(r.facts ?? {}) : stuck;
  if (s.result === "none") return ["삭제하지 않고 남김"];
  if (s.id === "drop") return s.result === "ok" ? [r.box ? "컨테이너 삭제" : ""] : stuck;
  return s.result === "ok" ? [!isOld(r.how, r.steps) ? "테스트 폴더 비움" : onlyUnpacks(r.type, r.how) ? "컨테이너 삭제" : "테스트 폴더와 컨테이너 삭제", ...(r.most ? [`비운 용량 ${bytes(r.most)}`] : [])] : stuck;
}

function Detail({ r, pc }: { r: Rec; pc?: string }) {
  const top = Math.max(r.packed ?? 0, r.size ?? 0, r.most ?? 0, 1);
  const room: [string, number | undefined, string, Told["rows"]?][] = [["백업 파일", r.packed, "packed", r.where ? [["저장 위치", r.where]] : []], ["푼 파일", r.size, "size"], ["테스트 중 최대", r.most, "most"]];
  const rows: [string, string][] = [
    ["백업 파일", r.file ?? ""], ["저장 위치", r.where ?? ""], ...(pc ? [["PC", pc]] as [string, string][] : []), ["테스트 폴더", r.dir ?? ""],
    ["시작", `${day(r.at)} ${exact(r.at)}`], ["끝", r.durationMs ? `${day(r.at)} ${exact(new Date(Date.parse(r.at) + r.durationMs).toISOString())}` : ""],
    ["푼 파일 개수", r.files === undefined ? "" : n(r.files)], ["테스트 방식", wayName(r.type, r.how)], ...(r.how ? [["도커를 쓴 PC", r.dock ?? ""], ["프로그램 버전", r.maker ?? ""], ...(r.made ? [["백업을 만든 버전", r.made]] : []), ...(r.box ? [["이미지", r.box.image], ["테스트 컨테이너", r.box.name]] : [])] as [string, string][] : []), ["시작한 사람", r.by ?? "자동"],
  ];
  return (
    <div className={styles.detail}>
      <section>
        <h4>진행 단계</h4>
        <ol className={styles.line}>{stepsOf(r.type, r.how, isOld(r.how, r.steps)).map(([id, name]) => {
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
    <li className={styles.rec} data-kind={r.type} data-r={r.result} data-open={open || undefined}>
      <button type="button" aria-expanded={open} onClick={onOpen}>
        <time dateTime={r.at}>{timestamp(r.at)}</time>
        <span className={styles.end}><Drilled r={r} nth={nth} /><em>{WORD[r.result]}</em></span>
        <Kind type={r.type} />
        <span className={styles.who}><b>{name}</b><small>{pc && <span>{pc}</span>}{r.how && <span>도커</span>}<span>{r.where || NONE}</span></small></span>
        <span className={styles.how}><span className={styles.bar}>{r.steps.filter((s) => s.ms).map((s) => <Tip key={s.id} pin activateOnly head={stepsOf(r.type, r.how, isOld(r.how, r.steps)).find(([id]) => id === s.id)?.[1] ?? ""} sub={time(s.at)} rows={[["걸린 시간", took(s.ms)], ...(s.result === "ok" || ENDS.includes(s.id) || !r.message ? [] : [["이유", r.message] as [string, string]])]} tone={s.result === "ok" ? undefined : s.result} data-of={s.id} data-r={s.result === "ok" ? undefined : s.result} style={{ flexGrow: Math.max(s.ms / whole, 0.03) }} />)}</span><small>{r.message || r.file || NONE}</small></span>
        <span className={styles.much}><b>{spent(r) || NONE}</b><small>테스트에 쓴 공간</small></span>
        <span className={styles.duration}><b>{r.durationMs ? took(r.durationMs) : NONE}</b></span>
        <Arrow open={open} />
      </button>
      <Fold open={open} lazy><Detail r={r} pc={pc} /></Fold>
    </li>
  );
}

// Confirm the complete filtered set, including the pages not yet read. parts: what there is of it on each PC.
type Clears = { pc: string; count: number; until: number; revision?: string }[];
function ClearTests({ crowd, list, parts, shown, card, result, loaded, rows, done }: {
  crowd?: Crowd; list: PcView[]; parts: Clears; shown: Rec[]; card: string; result: Result | ""; loaded: boolean;
  rows: React.RefObject<HTMLOListElement | null>; done: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const count = parts.reduce((n, one) => n + one.count, 0);
  const [asked, setAsked] = useState<{ parts: Clears; count: number; card: string; result: string; list: PcView[] } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ gone: number; groups: Map<string, string[]> } | null>(null);
  const reason = busy ? "삭제 중" : !may("delete") ? "삭제 권한 없음" : "";
  const request = () => {
    const action = deletionPrompt(may("delete"), loaded, count);
    if (action === "wait") { setWaiting(true); return; }
    setWaiting(false);
    if (action !== "confirm") {
      if (button.current) explain(button.current, action);
      return;
    }
    setAsked({ parts, count, card, result, list });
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
    const parts = asked.parts.filter(({ pc }) => !pc.startsWith(OURS));
    type Answer = { gone: number; failed: { pc: string; reason: string }[]; active?: { pc: string; id: string }[] };
    const answer: Answer = parts.length ? await ask<Answer>("/api/drills/selection", "DELETE", {
      card: asked.card, result: asked.result, parts,
    }).catch((e: Error) => ({ gone: 0, failed: parts.map(({ pc }) => ({ pc, reason: e.message || "기록 삭제 실패" })) })) : { gone: 0, failed: [] };
    const failed = new Map(answer.failed.map(({ pc, reason }) => [pc, reason]));
    for (const { id, online } of asked.list) {
      if (!online && !parts.some((p) => p.pc === id)) failed.set(id, "연결 안 됨");
    }
    const active = new Map(answer.active?.map(({ pc, id }) => [pc, id]));
    const leaves = (r: Rec) => !failed.has(r.pc) && active.get(r.pc) !== r.id;
    // What is virtual is asked for apart from the real ones.
    const virtual = await Promise.all(asked.parts.filter(({ pc }) => pc.startsWith(OURS)).map(({ pc }) => (pc === ALL ? askAll<{ gone: number }>("/api/drills/selection", crowd!, "DELETE", { result: asked.result }) : ask<{ gone: number }>(at(pc, "/api/drills/selection"), "DELETE", { card: asked.card, result: asked.result })).then(({ gone }) => gone, () => 0)));
    const gone = answer.gone + virtual.reduce((n, one) => n + one, 0);
    const groups = new Map<string, string[]>();
    for (const { id, name } of asked.list) {
      const problem = failed.get(id);
      if (!problem) continue;
      const names = groups.get(problem) ?? [];
      names.push(name || "이 PC");
      groups.set(problem, names);
    }
    const finish = () => {
      setBusy(false);
      setAsked(null);
      if (gone) done();
      if (groups.size) setReport({ gone, groups });
      // Let the browser finish adjusting scroll after the rows collapse.
      else requestAnimationFrame(() => requestAnimationFrame(() => {
        if (button.current) explain(button.current, gone ? `${n(gone)}개 삭제` : "테스트 기록 없음");
      }));
    };
    if (rows.current && gone && gone === asked.count) slide(rows.current, false, finish);
    else {
      const fading = [...(rows.current?.children ?? [])].filter((_, i) => shown[i] && leaves(shown[i]));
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
        <strong>{`${n(asked.count)}개 삭제?`}</strong>
        <button type="button" {...block(busy && "삭제 중", busy)} onClick={close}>취소</button>
        <button type="button" {...block(reason, busy)} onClick={clear}>{busy ? "삭제 중" : "확인"}</button>
      </div>
    </Bubble>}
  </>;
}

// History can include removed cards, including the same card ID on different PCs.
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

function Summary({ sums, loaded }: { sums?: Sums; loaded: boolean }) {
  const count = (result: Result) => sums?.results[result]?.n ?? 0;
  const last = (at?: string) => at ? `마지막: ${day(at)}` : NONE;
  const total = sums?.all.n ?? 0, ok = count("ok"), failed = ok + count("failed");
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
      <div><dt>테스트 횟수</dt><dd><b key={total}>{loaded ? n(total) : NONE}</b><small>{last(sums?.all.last)}</small></dd></div>
      {RESULTS.map((which) => <div key={which} data-r={which} data-any={count(which) > 0 || undefined}>
        <dt><i aria-hidden="true" />{WORD[which]}</dt>
        <dd><b key={count(which)}>{loaded ? n(count(which)) : NONE}</b><small>{last(sums?.results[which]?.last)}</small></dd>
      </div>)}
    </dl>
  );
}

// The virtual cards of the list of the regular drills: how many there are of each sort, and some of them from the how manyth on.
type Stand = [has: number, at: number];
const stands = (a: Stand, b: Stand) => b[0] - a[0] || a[1] - b[1];
type Lines = { items: { id: string; at?: string; last?: string }[]; total: number; groups: [number, number, number][] };
function useFar(crowd: Crowd | undefined, from: number, take: number) {
  const [known, setKnown] = useState<Lines>(), key = crowd && take ? `${crowd.key} ${from} ${take}` : "";
  useEffect(() => {
    if (!crowd || !key) return;
    let left = false;
    void askAll<Lines>(`/api/drills/lines?at=${from}&take=${take}`, crowd).then((its) => { if (!left) setKnown(its); }, () => {});
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says all of it
  }, [key]);
  const its = key ? known : undefined;
  return { rows: its?.items ?? [], total: its?.total ?? 0, sorts: useMemo(() => (its?.groups ?? []).map(([has, at, many]): Sort<Stand> => ({ key: [has, at], many })), [its]) };
}

// The restore drills: what runs, how each backup stands, and every drill there ever was.
export default function DrillLog({ list, jobs, crowd, pcOf, label, file, source, own }: { crowd?: Crowd; file?: string; source?: FileSource; own?: OwnTest; list: PcView[]; jobs: JobView[]; pcOf?: (job: { pc?: string }) => string; label: string }) {
  const history = useRef<HTMLOListElement>(null);
  const [result, setResult] = useState<Result | "">("");
  const [open, setOpen] = useState<string[]>([]);
  const [testPage, setTestPage] = useState(1);
  const [looked, setLooked] = useState<{ pc: string; card: string; name?: string; type?: JobView["type"] } | null>(null); // the card whose records are listed
  const [near, setNear] = useState<{ pc?: string; id: string }[]>([]);
  const { records, total, shownPage, cards, marks, sums, by, waits, left, loaded, again, current, discard, running, soon } = useRecords(list, jobs, { pc: looked?.pc, card: looked?.card ?? "", result }, near, testPage, crowd);
  const byJob = useMemo(() => new Map(cards.map((card) => [cardKey(card.pc, card.id), card])), [cards]);
  const far = useVirtual().held, ends = useFar(crowd, 0, LINES); // ends: the virtual cards that stand first, see lines
  const [picked, setPicked] = useState(file !== undefined ? jobs[0]?.id ?? "" : "");
  const [begun, setBegun] = useState<{ id: string; n: number; last?: string }>({ id: "", n: 0 }); // the last one that was started in the list, how many times that was done, and its newest record before
  const starting = useRef(new Set<string>());
  const [requested, setPage] = useState(1);
  // Until one is chosen: the one that runs, or the first that never had a drill, or else the one whose last was the longest ago.
  const { lastAt, known, lefts, has, lines } = useMemo(() => {
    const times = new Map([...byJob].map(([key, card]) => [key, Date.parse(card.at) || 0]));
    const lastAt = (job: JobView) => times.get(jobKey(job)) ?? 0;
    const known = new Map(jobs.map((job) => [jobKey(job), job]));
    const lefts = new Map(left.map(({ job, bytes }) => [job, bytes]));
    const has = (job: JobView) => !!job.drill || lefts.has(job.id);
    const lines = jobs.filter((job) => !job.drillRemoved && (job.method !== "sync" || has(job))).toSorted((a, b) => Number(has(b)) - Number(has(a)) || lastAt(a) - lastAt(b));
    return { lastAt, known, lefts, has, lines };
  }, [jobs, byJob, left]);
  const stage = useMemo(() => {
    const others = ends.rows.flatMap(({ id, at }) => { const job = far.get(id); return job && !cannot(job) ? [{ job, at: Date.parse(at ?? "") || 0 }] : []; });
    return jobs.find((job) => job.id === picked) ?? far.get(picked) ?? (loaded ? jobs.find((job) => job.drilling) ?? (running ? far.get(running) : undefined) ?? [...jobs.filter((job) => !cannot(job)).map((job) => ({ job, at: lastAt(job) })), ...others].sort((a, b) => a.at - b.at)[0]?.job ?? jobs[0] ?? far.get(ends.rows[0]?.id ?? "") : undefined);
  }, [jobs, far, ends.rows, running, loaded, picked, lastAt]);
  const pages = Math.max(1, Math.ceil((lines.length + ends.total) / LINES)), page = Math.min(requested, pages);
  const places = rowsOf(lines, (job): Stand => [Number(has(job)), lastAt(job)], ends.sorts, stands, (page - 1) * LINES, LINES), mine = places.filter((one) => typeof one === "number"), rest = useFar(crowd, mine[0] ?? 0, mine.length);
  const shown = places.flatMap((one) => (typeof one === "number" ? far.get(rest.rows[one - mine[0]]?.id ?? "") ?? [] : one));
  const nowOf = (job: JobView) => known.get(jobKey(job)) ?? far.get(job.id);
  // Keep only previously visible rows in their original slots while the server marks them removed.
  const [previous, setPrevious] = useState(shown);
  const visible = [...shown];
  previous.forEach((job, i) => {
    if (nowOf(job)?.drillRemoved && !visible.some(({ id }) => id === job.id)) visible.splice(i, 0, job);
  });
  if (previous.length !== visible.length || previous.some((job, i) => job !== visible[i])) setPrevious(visible);
  // Keep the selected PC separate from the raw card ID used by its deletion API.
  const nameFor = (r: Rec) => nameOf(known.get(recordKey(r)) ?? { ...NAMELESS, ...r });
  const choices = useMemo(() => [
    ...jobs.filter((j) => byJob.has(jobKey(j))).map((j) => ({ id: jobKey(j), card: j.id, name: nameOf(j), type: j.type, pc: j.pc, pcName: pcOf?.(j) })),
    ...[...byJob].flatMap(([id, card]) => known.has(id) ? [] : [{ id, card: card.id, name: restoreText(nameOf({ ...NAMELESS, ...card })), type: card.type, pc: card.pc, pcName: pcOf?.(card) }]),
  ], [jobs, byJob, known, pcOf]);
  const choice = !looked ? undefined : looked.card.startsWith(OURS) && looked.name ? { id: looked.card, card: looked.card, name: looked.name, type: looked.type, pc: looked.pc, pcName: pcOf?.(looked) } : choices.find(({ id }) => id === cardKey(looked.pc, looked.card));
  if (looked && loaded && !choice) setLooked(null);
  const chosen = choice?.id ?? "";
  const scope = choice ? list.filter((p) => p.id === (choice.pc ?? "")) : list;
  const other = far.get(chosen), nextTest = other ? nextOf(other) : chosen ? nextOf(...jobs.filter((j) => jobKey(j) === chosen)) : earlier(jobs, soon);
  const parts: Clears = [...scope.map(({ id }) => id), ...(crowd && !choice ? [ALL] : []), ...(choice && !scope.length ? [choice.pc ?? ""] : [])].flatMap((id) => {
    const its = by.get(id), of = choice ? sums : its, one = result ? of?.results[result] : of?.all;
    return one?.n ? [{ pc: id, count: one.n, until: one.until, revision: its?.revision }] : [];
  });
  useHold([picked, ...[...visible, ...(stage ? [stage] : [])].map(({ id }) => id)]);
  // Of these the last tests are shown.
  const seen = [...shown, ...(stage ? [stage] : [])].map(({ pc, id }) => ({ pc, id }));
  if (JSON.stringify(seen) !== JSON.stringify(near)) setNear(seen);
  const its = stage && marks.get(jobKey(stage))?.items;
  useEffect(() => { if (its) own?.look(its); }, [own, its]);
  const top = useRef<HTMLDivElement>(null);
  const post = async (job: JobView, what: "now" | "stop", body?: unknown) => { setPicked(job.id); await (own ? own[what](body) : ask(at(job.pc, `/api/drills/${job.id}/${what}`), "POST", body)); again(); };
  const remove = async (job: JobView) => { try { await ask(at(job.pc, `/api/drills/${job.id}/remove`), "POST"); } finally { again(); } };
  // Starts one in the list and shows it at the top. When it cannot be, only the button says why.
  const choose = async (job: JobView, button: HTMLElement) => {
    if (starting.current.has(job.id)) return explain(button, "진행 중");
    starting.current.add(job.id);
    try {
      if (!job.drilling && !waits.includes(job.id)) {
        const last = byJob.get(jobKey(job))?.last ?? "", hinder = hinders(await readyOf(job.pc, job.id), onlyUnpacks(job.type, job.drillWay?.how)) || (job.drillDocker && job.drillWay?.how === "docker" ? dockWhy(await dockOf(job, job.drillWay.pc)) : "");
        if (hinder) return explain(button, bubbleReason(hinder));
        await post(job, "now", {});
        setBegun(({ n }) => ({ id: job.id, n: n + 1, last }));
      }
      setPicked(job.id);
    } catch (e) { return explain(button, bubbleReason((e as Error).message)); } finally { starting.current.delete(job.id); }
    top.current?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const pick = (change: () => void) => { change(); setTestPage(1); };

  const panel = <Stage key={`${stage?.id ?? ""} ${begun.n}`} crowd={crowd} jobs={jobs} job={stage} begun={begun.id === stage?.id ? begun.last : undefined} first={file} source={source} pcOf={pcOf} records={its ?? []} waits={!!stage && waits.includes(stage.id)} onPick={(id) => { setPicked(id); setBegun(({ n }) => ({ id: "", n })); }} onNow={(pick) => post(stage!, "now", pick)} onStop={() => post(stage!, "stop")} />;
  // A file selected in the backup files tab keeps its drill in that window.
  if (file !== undefined) return <section className={styles.drills} aria-label={label} aria-busy={!loaded}>{panel}</section>;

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
        <ul key={page} data-paged={pages > 1 || undefined}>{visible.map((job) => <Regular key={jobKey(job)} job={job} filling={visible.length > LINES} leaving={!!nowOf(job)?.drillRemoved} onGone={() => setPrevious((rows) => rows.filter((r) => r.id !== job.id))} pc={pcOf?.(job)} marks={marks.get(jobKey(job))} picked={job.id === stage?.id} waits={waits.includes(job.id)} left={lefts.get(job.id)} onPick={(button) => choose(job, button)} onRemove={() => remove(job)} />)}
        </ul>
        <PageNumbers page={page} pages={pages} onPage={setPage} />
      </div></>}

      <h2 className={styles.head}>테스트 기록
        <CardPicker className={styles.filter} cards={looked?.name && choice ? [...choices, choice] : choices} value={chosen} empty="전체 백업 카드" crowd={crowd} onPick={(next, one) => pick(() => { const card = choices.find(({ id }) => id === next); setLooked(card ? { pc: card.pc ?? "", card: card.card } : one && next.startsWith(OURS) ? { pc: one.pc ?? "", card: next, name: one.name, type: one.type } : null); })} />
        {nextTest && <small className={styles.forecast}>다음 테스트 <b>{nextTest}</b></small>}
      </h2>
      <Summary sums={sums} loaded={loaded && !!sums} />
      <div className={styles.list}>
        <h3>테스트 기록
          <span className={styles.results} role="group" aria-label="테스트 결과">{(["", ...RESULTS] as const).map((which) => <button key={which} type="button" aria-pressed={result === which} onClick={() => pick(() => setResult(which))}>{which ? WORD[which] : "전체"}</button>)}</span>
          <ClearTests crowd={crowd} list={scope} parts={parts} shown={records} card={choice?.card ?? ""} result={result} loaded={current} rows={history} done={() => { setTestPage(1); discard(); }} />
        </h3>
        <ol ref={history} data-paged={total > TEST_ROWS || undefined}>{records.map((r) => <Row key={cardKey(r.pc, r.id)} r={r} nth={r.nth} name={nameFor(r)} pc={pcOf?.(r)} open={open.includes(r.id)} onOpen={() => setOpen(open.includes(r.id) ? open.filter((id) => id !== r.id) : [...open, r.id])} />)}</ol>
        <PageNumbers page={shownPage} pages={Math.ceil(total / TEST_ROWS)} onPage={setTestPage} />
      </div>
    </section>
  );
}
