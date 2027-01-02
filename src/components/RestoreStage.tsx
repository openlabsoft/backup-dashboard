import { useEffect, useId, useMemo, useRef, useState } from "react";
import { inDocker } from "@/lib/drill-kinds";
import { placesOf } from "@/lib/places";
import { isPre, preJob, PRE_NAME } from "@/lib/pre";
import { cannotPut, UNPACKED, UNPACKS, type PreKind, type RestoreLive, type RestoreReady, type RestoreRecord, type RestoreStepId } from "@/lib/restore-types";
import { locks, needsTemp, outlook, packsTwice, steps as stepsOf, whereOf } from "@/lib/steps";
import type { DrillRecord, JobView, KeptFile, StepId } from "@/lib/types";
import { tr } from "@/i18n";
import { ask } from "./ask";
import CardPicker, { Paged } from "./CardPicker";
import pick from "./CardPicker.module.css";
import styles from "./DrillLog.module.css";
import { Stage } from "./DrillLog";
import { useDepots } from "./depots";
import { buttonState, explain } from "./explain";
import { bytes, madeAt, took } from "./format";
import FolderHold from "./FolderHold";
import FolderLine from "./FolderLine";
import FilePicker, { fileKey, nameAt, type PickedFile } from "./FilePicker";
import { estimates, percentOf } from "./Going";
import { Sign } from "./Icon";
import { nameOf } from "./kinds";
import { at, may, opens } from "./me";
import { Confirm, count, DOES, NONE, Parts, partsNow, WORD } from "./RestoreParts";
import PreTemp from "./PreTemp";
import PreWhere, { KINDS } from "./PreWhere";
import { resize } from "./resize";
import RestoreWhere, { type Into } from "./RestoreWhere";
import own from "./RestoreTab.module.css";
import Steady from "./Steady";
import { factsOf as tellsOf, Flow, type Stop } from "./Steps";
import { type Picture, restoreSign, signOf } from "./StepSigns";
import { placeCalled, storeOfPlace } from "./store-of-place";
import { useTurn } from "./swap";
import { useClock } from "./visible-clock";
import Where, { type Place } from "./Where";

const NOTHING: KeptFile[] = [], IN_ENGLISH = "Pre-restore backup";
export const cannot = (job: JobView) => cannotPut(job) || (job.draft ? "설정 필요" : !job.lastSuccess ? "백업 파일 없음" : "");
const hinders = ({ problem, exact, free, need, to }: RestoreReady) => problem || (exact && free !== undefined && need !== undefined && free < need ? (to ? "고른 폴더의 드라이브에 빈 용량이 모자람" : "원래 위치의 드라이브에 빈 용량이 모자람") : "");

// How much of a step is done. The unit is written once when it is the same.
const unitOf = (text: string) => /\D+$/.exec(text)?.[0] ?? "", of = (some: string, all: string) => `${unitOf(some) === unitOf(all) ? some.slice(0, some.length - unitOf(some).length) : some} / ${all}`;
const far = ({ done, total, unit }: { done?: number; total?: number; unit?: string }) => (done === undefined || !total ? "" : unit === "bytes" ? of(bytes(done), bytes(total)) : `${count(done)} / ${count(total)}`);
const STOPS = ["백업 중단", "테스트 중단", "복원 중단"], STARTS = ["현재 데이터 백업", "복원 테스트", "복원 시작"], WORDS = [...STOPS, ...STARTS];
const UNPACK: RestoreStepId[] = ["find", "fetch", "test", "make"];
type Fact = [name: string, value: React.ReactNode];

// What was looked at last, for whoever comes back from another tab: the card, its file and the part. Gone when the page is loaded again.
type Seen = { id?: string; pc?: string; chosen: PickedFile | null; mine?: string; into: Into; look: { turn: string; i: number } };
let seenLast: Seen | undefined;
export const lastCard = () => seenLast?.id ?? "";

// The panel of the restore tests for one file, which is the same one until its place or name is another.
function Test({ place, name, ...its }: { place?: string; name?: string } & Omit<React.ComponentProps<typeof Stage>, "inside" | "source">) {
  return <Stage {...its} inside source={useMemo(() => (place !== undefined && name ? { place, name } : undefined), [place, name])} />;
}

// A restore right now: what is chosen, and its three parts as tabs, each with what it does, how far it is, how it ended, and the button that starts it alone.
type Props = { jobs: JobView[]; job?: JobView; live?: RestoreLive; tests?: DrillRecord[]; waits: boolean; records: RestoreRecord[]; fault?: string; pcOf?: (job: { pc?: string }) => string; onPick: (id: string) => void; onOpen: (job: JobView, which: Place, at: string) => void; again: () => Promise<unknown> };
export default function RestoreStage({ jobs, job, live: told, tests, waits, records, fault, pcOf, onPick, onOpen, again }: Props) {
  const [was] = useState(() => (seenLast && seenLast.id === job?.id && seenLast.pc === job?.pc ? seenLast : undefined));
  const [chosen, setChosen] = useState<PickedFile | null>(was?.chosen ?? null);
  const [loaded, setReady] = useState<(RestoreReady & { dir?: string }) | null>(null); // dir: it was asked for that folder
  const [into, setInto] = useState<Into>(was?.into ?? { other: false, dir: "" }), [picking, setPicking] = useState(false);
  const [hint, setHint] = useState(0), chooser = useRef<HTMLButtonElement>(null); // hint: how often the other folder was asked for while none is chosen
  useEffect(() => { if (hint) chooser.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [hint]);
  const [away, show] = useState<PreKind | "">(""), [making, setMaking] = useState(false), [formed, setFormed] = useState<PreKind>("depot"), [busy, setBusy] = useState(false), [said, setSaid] = useState(""), [asked, setAsked] = useState(false);
  const [given, setGiven] = useState<string>(), live = told && told.at === given ? undefined : told; // given: it was given up here for another file
  const resting = !!live && !!(live.asks || live.rests), active = !!live && !resting; // resting: between two parts
  const [mine, setMine] = useState<string | undefined>(live?.at ?? was?.mine); // the one that is looked at here: its record is shown once it is over
  if (live && live.at !== mine) { setMine(live.at); if (live.to) setInto({ other: true, dir: live.dir ?? "" }); }
  const id = job?.id, pc = job?.pc, why = job ? fault || cannot(job) : "";
  const done = !live && mine ? records.find((r) => r.job === id && r.at === mine) : undefined, idle = !live && !done;
  const [turn, setTurn] = useState(0); // what was chosen already can be chosen again
  // Where it goes, or went: to the original place or to another folder. What rests can be unpacked for the other one of the two.
  const other = active ? !!live.to : done ? !!done.to : into.other, dir = into.other ? into.dir : "", ripe = !!live?.asks && !!live.to === other && (live.dir ?? "") === dir;
  const its = live ?? done, newest = why ? undefined : loaded?.files.find((f) => !isPre(f.name)), file = chosen?.at ?? live?.pick?.at ?? "", from = (chosen ?? live?.pick)?.place ?? "";
  const main = useRef<HTMLButtonElement>(null), stage = useRef<HTMLElement>(null), body = useRef<HTMLDivElement>(null), pressed = useRef(-700);
  const began = live ? Date.parse(live.at) : 0, step = live?.steps.at(-1);
  const saving = step?.id === "save" && active && job?.status === "running" && job.progress ? job.progress : undefined;
  const now = useClock(stage, active, (t) => [took(t - began), step && took(t - Date.parse(step.at)), saving && estimates(job!) && percentOf(job!, t)].join(), began + 500);
  useEffect(() => {
    if (!id || why || active) return;
    let left = false;
    ask<RestoreReady>(at(pc, `/api/restores/${id}/ready?${new URLSearchParams({ at: file, place: from, ...(dir && { dir }) })}`)).then((r) => { if (!left) setReady({ ...r, dir }); }, (e: Error) => { if (!left) setReady({ files: [], puts: [], there: false, problem: e.message, dir }); });
    return () => { left = true; };
  }, [id, pc, why, active, file, from, dir, turn]);
  const ready = why ? null : loaded, known = (idle || resting) && ready?.dir === dir ? ready : null;
  const picker = useMemo(() => jobs.map((j) => ({ id: j.id, name: nameOf(j), type: j.type, pc: j.pc, pcName: pcOf?.(j) })), [jobs, pcOf]);
  const place = !job ? undefined : chosen?.place ?? live?.pick?.place ?? done?.place ?? (its?.where ? placeCalled(job, its.where) : ready?.place);
  const change = (what: () => void) => { setTurn((n) => n + 1); setMine(undefined); setSaid(""); setReady(null); what(); };
  // With another file all begins anew, so what rests is given up.
  const choose = (next: PickedFile | null) => { if (live && next?.at === file && next?.place === from) return; if (live) { setGiven(live.at); go("stop"); } change(() => setChosen(next)); };
  const go = (what: "now" | "go" | "into" | "stop", body?: unknown) => {
    setBusy(true); setSaid("");
    ask(at(pc, `/api/restores/${id}/${what}`), "POST", body).then(again).catch((e: Error) => { setSaid(e.message); setGiven(undefined); setTurn((n) => n + 1); }).finally(() => setBusy(false));
  };
  const hinder = !job ? "" : !may("edit") ? "권한 없음" : why || (known && !ripe && !other ? hinders(known) : "");
  // The file that it is about, by its place and name. After a restore it is the same one, as long as it is kept.
  const same = done && place ? loaded?.files.find((f) => (f.names?.[place] ?? f.name) === done.file) : undefined;
  const one = file ? loaded?.files.find((f) => f.at === file) : done ? same : newest;
  const take: PickedFile | null = chosen ?? (one && place ? { at: one.at, place, name: one.names?.[place] ?? one.name } : null);
  // The test of it is one like any other, so its record says how it went, wherever it was started.
  const test = take ? tests?.find((r) => r.job === id && r.place === take.place && r.file === take.name) : undefined, testing = !!job?.drilling || waits;
  const tested = async (what: "now" | "stop", body?: unknown) => { await ask(at(pc, `/api/drills/${id}/${what}`), "POST", body); await again(); };
  const verdict = test && (test.result === "skipped" ? "failed" : test.result);
  const parts = partsNow(its?.steps ?? []), running = active && step ? parts.findIndex((p) => p.its.includes(step)) : testing ? 1 : -1;
  parts[1] = { ...parts[1], its: test && !testing ? [{ id: "tried", at: test.at, ms: test.durationMs, result: verdict! }] : [], bad: testing || verdict === "ok" ? undefined : verdict, skipped: false, ms: testing ? 0 : test?.durationMs ?? 0 };
  const current = testing ? 1 : active ? Math.max(0, running) : its ? (done?.result === "ok" ? 2 : Math.max(0, partsNow(its.steps).findIndex((p) => p.its.includes(its.steps.at(-1)!)))) : 0; // what rests stays where it was
  // The one that runs is shown by itself. Another one that was pressed stays until the next part begins.
  const turnOf = `${id} ${its?.at} ${current}`, [look, setLook] = useState(was?.look ?? { turn: "", i: 0 }), tab = look.turn === turnOf ? look.i : current, panel = useId();
  useTurn(body, tab);
  useEffect(() => { if (id) seenLast = { id, pc, chosen, mine, into, look }; }, [id, pc, chosen, mine, into, look]);
  // Where the backup of now goes: to the places of the card, or to the one that was chosen for it.
  const saves = job ? placesOf(preJob(job)).filter((p) => !p.placeOff) : [], to = job?.preTo, stores = useDepots(pc), sort = away || (to?.of ?? "card");
  const cut = saves.some((p) => p.drive && p.drive.connection && p.drive.connection !== "ok") ? "저장 위치 연결 필요" : "", tight = saves.some(({ id }) => { const free = job!.rooms?.[id]?.free; return !!job!.size && free != null && free < job!.size; });
  const made = job && preJob(job), twice = made && (packsTwice(made) || locks(made)) ? 2 : 1, room = (job?.rooms?.preTemp ?? job?.rooms?.temp)?.free, narrow = !!made && needsTemp(made) && !!job!.size && room != null && room < job!.size * twice;
  // Only the last part has to do with the other folder. An older version does not know of it.
  const fresh = ready?.dir === dir ? ready : null;
  const target = tab === 2 && other && !active ? (!into.dir ? "복원할 폴더 선택 필요" : fresh && !ripe ? hinders(fresh) || (fresh.to ? "" : "프로그램 버전업 필요") : "") : "";
  const wrong = target && fresh?.to !== undefined && !fresh.problem ? target : target && fresh?.no; // it is the chosen folder that hinders it, and that is told at the folder
  // The backup can be left out, which the last question tells, but not when it was tried and failed.
  const first = testing ? "복원 테스트 중" : tab === 0 ? cut : other ? target || (!ripe && !fresh && "확인 중") : live && parts[0].bad === "failed" ? "현재 데이터 백업 먼저" : !ripe && verdict !== "ok" && "복원 테스트 먼저";
  const reason = !job ? "등록된 백업 없음" : active ? "" : hinder || ((idle || live?.rests) && !known ? "확인 중" : "") || first || "";
  const problem = said || live?.said || (tab === 0 && !active && !parts[0].its.length && (!away && tight ? "복원 전 백업을 저장할 위치의 남은 용량 부족" : !making && narrow && "중간 저장 폴더의 남은 용량 부족")) || hinder  || (!wrong && into.dir && target) || (done && done.result !== "ok" ? done.message : "");
  const fileReason = active ? "복원 중" : !job ? "등록된 백업 없음" : why || (!ready ? "확인 중" : !ready.files.length && (ready.problem || "복원할 백업 파일 없음"));
  // The form of the last kind stays until it is folded. From one kind to another only its height changes.
  const setAway = (next: PreKind | "") => {
    const change = () => { show(next); if (next) setFormed(next); }, head = stage.current?.querySelector<HTMLElement>("[data-sort]");
    if (away && next && away !== next && head) resize(head, change); else change();
  };
  const toCard = () => {
    setAway("");
    if (!to) return;
    setBusy(true); setSaid("");
    ask(at(pc, `/api/restores/${id}/place`), "PUT", { kind: "card" }).catch((e: Error) => setSaid(e.message)).finally(() => setBusy(false));
  };
  const fixed = live?.stopping ? "중단 중" : live?.final ? (live.to ? "마무리 중" : "폴더를 바꾸는 중") : "";
  const press = ({ timeStamp }: React.MouseEvent) => {
    if (timeStamp - pressed.current < 700) { if (main.current) explain(main.current, "진행 중"); return; } // a second click must not stop what just began
    pressed.current = timeStamp;
    if (active) { go("stop"); return; }
    if (done && !chosen && !same) { change(() => {}); return; } // that file is not kept any more: another one is never taken unseen
    if (tab === 2) { setAsked(true); return; }
    begin("now", { part: "save" });
  };
  const begin = (what: "now" | "go" | "into", body: object) => {
    if (live || !take) { go(what, { ...body, ...(live?.pick ?? {}) }); return; }
    setChosen(take); setReady(null); go(what, { ...body, at: take.at, place: take.place }); // what is newest is another one once the data of now was backed up
  };
  // Only shows the next part. That button is not in the last one, so what is pressed next is its tab.
  const onward = () => { setLook({ turn: turnOf, i: tab + 1 }); if (tab === 1) document.getElementById(`${panel}-2`)?.focus(); };
  const part = parts[tab], here = running === tab, over = part.its.length > 0 && !part.skipped && !here && !(tab === 2 && live);
  const swaps: [string, string, Picture][] = [["off", "서비스 끄기", "off"], ["swap", "폴더 바꾸기", "differ"], ["on", "서비스 켜고 응답 확인", "on"], ["size", "이전 폴더 용량 확인", "size"]];
  const moves = other ? [] : swaps.filter(([one]) => job?.service || one === "swap" || one === "size"), move = moves.findIndex(([one]) => one === live?.doing);
  // Nearly all of the last part is unpacking. How long the exchange takes is not known, it is soon over.
  const share = running === 1 ? job?.drilling && Math.min(99, Math.floor(job.drilling.share * 100)) : running === 2 ? (step?.id === "put" ? 90 + Math.floor((10 * Math.max(0, move)) / moves.length) : Math.floor(live!.share * (other ? 99 : 90))) : saving ? percentOf(job!, now) : undefined;
  const gone = (i: number) => (i === running && parts[i].its[0] ? Math.max(0, now - Date.parse(parts[i].its[0].at)) : parts[i].ms);
  const rest = running === 2 && step?.id !== "put" && live!.share > 0.05 && live!.share < 1 && gone(2) > 5000 ? (gone(2) / live!.share) * (1 - live!.share) : 0, seen = saving && outlook(stepsOf(preJob(job!)), saving, job!.laps ?? null, now);
  const says = parts.map((p, i) => (i === 1 && waits && !job?.drilling ? "차례 기다림" : i === running ? (share == null ? "진행 중" : `진행 중 ${share}%`) : p.skipped ? "건너뜀" : p.bad ? WORD[p.bad] : p.ms ? took(p.ms) : ""));

  const left = (its?.puts ?? []).filter((one) => one.old), size = left.reduce((n, one) => n + (one.bytes ?? 0), 0);
  // What a part does, one after the other, with the same words as on a card.
  const box = (id: string, sign: Picture, name: string, l?: Stop["state"] | "none", ms = 0, percent?: number | null): Stop => l === "none" ? { id, sign, name, state: "later", note: "건너뜀", only: true }
    : { id, sign, name, percent: l === "now" ? percent : undefined, state: l ?? (here || part.bad ? "later" : "plain"), note: l === "done" ? (ms >= 1000 ? `끝남 (${took(ms)})` : "끝남") : l === "now" ? `하는 중${typeof percent === "number" ? ` ${percent}%` : ""}` : l === "stopped" ? "여기서 멈춤" : here ? "기다림" : part.bad ? "하지 않음" : "" };
  const ofSave = (name: string, one: StepId, sign: Picture, i: number): Stop => ({
    ...(part.skipped ? box(one, sign, name, "none") : over ? (part.bad ? { ...box(one, sign, name), note: "" } : box(one, sign, name, "done"))
      : !here || !seen || i > seen.here ? box(one, sign, name) : i < seen.here ? box(one, sign, name, "done", saving!.laps?.[one]) : box(one, sign, name, "now", 0, seen.step)),
    facts: tellsOf(whereOf(job!, one), job!.laps?.[one]) });
  const ofTest = (one: RestoreStepId): Stop => {
    const s = part.its.find((its) => its.id === one), name = DOES[one], sign = restoreSign(one);
    return !s ? box(one, sign, name) : s.result === "none" ? box(one, sign, name, "none") : here && s === step ? box(one, sign, name, "now", 0, live?.total && live.done !== undefined ? Math.min(99, Math.floor((live.done / live.total) * 100)) : null) : box(one, sign, name, s.result === "ok" ? "done" : "stopped", s.ms);
  };
  const stops: Stop[] = tab === 0 ? [...(job ? stepsOf(preJob(job)) : []).flatMap(({ id: one, name, away: far }, i) => (one === "old" ? [] : [ofSave(name, one, signOf(one, far), i)])), box("lock-it", "lock", "자물쇠 걸기", part.skipped ? "none" : over && !part.bad ? "done" : undefined)]
    : [...UNPACK.filter((one) => one !== "make" || (job && inDocker(job.type) && !other)).map(ofTest), ...moves.map(([one, name, sign], i) => box(one, sign, name, done?.result === "ok" || (here && i < move) ? "done" : here && i === move ? "now" : undefined))];
  const filled = over ? 100 : tab === 2 && ripe ? 90 : here ? share ?? (stops.filter(({ state }) => state === "done").length / stops.length) * 100 : 0;
  const amount = !here ? "" : tab === 0 ? saving && far(saving) : far({ ...live, unit: "bytes" });
  const where = its?.puts.length && !its.to ? its.puts.map((one) => one.at) : ready?.puts.length ? ready.puts : job?.source ? [job.source] : [];
  const none = (live?.asks && !live.to && !left.length) || (live?.rests && known?.there === false) || (done?.result === "ok" && !done.to && !left.length) || (known && !known.there && known.files.length > 0);
  const lines = (all: (string | undefined)[]) => all.filter(Boolean).map((one) => <span key={one} data-keep>{one}</span>);
  const spent = (i: number): Fact => [i === running ? "지난 시간" : "걸린 시간", gone(i) > 0 && took(gone(i))];
  const pairs = (all: Fact[]) => { const its = all.filter(([, value]) => value); return its.length > 0 && <span className={own.pairs}>{its.map(([name, value]) => <span key={name}><small>{name}</small><b>{value}</b></span>)}</span>; };
  // The folders that a part works with, a thin line for each, and what else is known of it below.
  const open = (at: string, which: "source" | "save" = "source") => (job && opens(job) && may("edit") ? () => onOpen(job, which, at) : undefined);
  const stored = (one: string, name: string) => {
    const its = job && placesOf(job).find(({ id }) => id === one);
    return its && <FolderLine key={one} job={job} name={name} at={its.drive ? its.drive.folder : its.dest} place={one} drive={its.drive} called={its.depot && storeOfPlace(job, one)!.name} room={job.rooms?.[one]} onOpen={open(its.dest, "save")} />;
  };
  const beside = (name: string, at: string, note?: string, there = !note, more = false) => <FolderLine key={name + at} job={job!} name={name} at={at} note={note} more={more} room={job!.rooms?.source} onOpen={there ? open(at) : undefined} />;
  // The same lines as on the card, so that they are known at once. Above the places stands what goes there, and what kind of place it is.
  const fixedNow = active || busy ? "진행 중" : may("edit") ? "" : "권한 없음";
  const kinds = job?.prePlaces && <span className={`${pick.field} ${own.sort}`} data-sort><span className={pick.caption} aria-hidden="true"><bdi>{KINDS.find(([one]) => one === sort)![1]}</bdi></span>
    <Paged label="복원 전 백업을 저장할 곳" quiet least={430} no={fixedNow} title={KINDS.find(([one]) => one === sort)![1]} value={sort} cards={KINDS.map(([one, name, about]) => ({ id: one, name, more: <span className={own.about}>{about}</span> }))} onPick={(one) => (one === "card" ? toCard() : setAway(one as PreKind))} /></span>;
  const savesTo = job && tab === 0 && <Where job={job} onOpen={(which, at) => onOpen(job, which, at)} before={{ job: preJob(job), ids: saves.map((p) => p.id), none: !!none, className: own.goes, copy: to?.of === "copy", title: to && stores.find((d) => d.id === to.depot)?.title,
    head: <div className={own.head}><div><b>복원 전 백업을 저장할 곳</b>{tr(PRE_NAME) !== IN_ENGLISH && <i data-keep title={tr("보통 백업과 따로 저장하고 자동으로 지우지 않음. 백업이 실패하면 복원하지 않음")}>{IN_ENGLISH}</i>}<small>{to || away ? "지금 데이터를 고른 곳에만 저장. 카드의 저장 위치는 그대로" : saves.length > 1 ? `지금 데이터를 아래 ${saves.length}곳에 모두 저장` : "지금 데이터를 아래 위치에 저장"}</small><small>보통 백업과 따로 저장하고 자동으로 지우지 않음</small></div>{kinds}</div>,
    open: !!away, temp: { own: !!job.preTemp, open: making, form: <PreTemp key={id} job={job} out={!making} onClose={() => setMaking(false)} />,
      change: job.preTemps && <button type="button" {...buttonState(fixedNow, "busy")} onClick={() => setMaking(true)}><Sign of="folder" />위치 변경</button> },
    form: <PreWhere key={formed} job={job} kind={formed} out={!away} onClose={() => setAway("")} />,
    change: job.prePlaces && <button type="button" {...buttonState(fixedNow, "busy")} onClick={() => (to ? setAway(to.of) : stage.current!.querySelector<HTMLElement>("[data-sort] button")!.click())}><Sign of="folder" />위치 변경</button> }} />;
  const choosing = (name: string) => !active && <button ref={chooser} type="button" aria-haspopup="dialog" data-hint={(!goal && !into.dir && !picking && !fixedNow) || undefined} {...buttonState(fixedNow, "busy")} onClick={() => setPicking(true)}><span className={own.face}><Sign of="folder" />{name}</span></button>;
  // What is over stays to be seen until something else is chosen.
  const aim = (next: Into) => { if (done) change(() => setInto(next)); else { setSaid(""); setInto(next); } };
  // Unpacked is beside the original folder, and what belongs on another drive is brought there then. Before it is made it is the name that is free now.
  const drive = (at: string) => /^[a-z]:/i.exec(at)?.[0].toLowerCase(), source = job?.source ?? "";
  const unpacks = live?.works ?? [(!other && known?.work) || `${source.replace(/[\\/]+$/, "")}${UNPACKS}`];
  const end = (at: string) => at.slice(Math.max(at.lastIndexOf(UNPACKS), at.lastIndexOf(UNPACKED))), unmade = (at: string) => !live?.works?.some((one) => at.startsWith(one));
  // Each of several original folders has a place that it is unpacked to. First all the original ones are shown, then all those places.
  const beds = live ? live.into : loaded?.into, coupled = where.length > 1 && where.every((at) => beds?.some((one) => one.at === at));
  const temps = done && !live ? [] : where.flatMap((at, i) => (coupled ? beds!.find((one) => one.at === at)!.path : unpacks[i]) ?? []);
  const temp = (at: string, i: number) => {
    const same = drive(at) === drive(source);
    return <FolderLine key={at} job={job!} name="임시로 푸는 곳" at={at} more={i > 0} made={end(at)} yet={unmade(at)} room={same ? job!.rooms?.source : undefined} need={same && known?.exact ? known.need : undefined} />;
  };
  // Into another folder: a new one that is called as the original, and until it is complete it has the other name.
  const goal = (active || done || ripe ? its?.to : undefined) ?? (known?.no ? undefined : known?.to), roomy = known?.free !== undefined ? { total: null, free: known.free } : undefined, bed = (live?.to ? live.works?.[0] : undefined) ?? known?.work ?? `${goal}${UNPACKS}`;
  const another = other && job && <>
    {goal || (into.dir && known?.no) ? <FolderLine job={job} name="복원할 폴더" bad={wrong || undefined} {...(goal ? { at: goal, made: goal.slice(Math.max(goal.lastIndexOf("\\"), goal.lastIndexOf("/")) + 1), yet: done?.result !== "ok" } : { at: into.dir })} room={roomy} onOpen={goal && done?.result === "ok" ? open(goal) : undefined}>{choosing("폴더 변경")}</FolderLine>
      : <div className={own.fact}><b>복원할 폴더</b><span className={own.choice}>{into.dir ? <em data-keep>{into.dir}</em> : "폴더 선택 필요"}</span><div className={own.acts}>{choosing(into.dir ? "폴더 변경" : "찾아보기")}</div></div>}
    {!goal ? <div className={own.fact}><b>임시로 푸는 곳</b><span className={own.choice}>복원할 폴더를 고르면 정해짐</span></div> : !(done && !live) && <FolderLine job={job} name="임시로 푸는 곳" at={bed} made={end(bed)} yet={unmade(bed)} room={roomy} need={known?.exact ? known.need : undefined} />}
  </>;
  const folders = !job || tab !== 2 ? null
    : other ? <>{place && stored(place, "백업 파일 위치")}{job.source && beside("원본 폴더", job.source, "그대로 둠", true)}{another}</>
    : <>{place && stored(place, "백업 파일 위치")}{where.map((at, i) => beside("원본 폴더", at, undefined, true, i > 0))}{temps.map(temp)}{left.map(({ old }, i) => beside("이전 폴더", old!, size > 0 ? bytes(size) : done ? undefined : "이 이름으로 남김", undefined, i > 0))}</>;
  // A server whose backup was only unpacked. What a restore that is over was about is in its own record.
  const unsure = !!job && inDocker(job.type) && (its?.steps.some(({ id }) => id === "tried") ? its.how === "unzip" : verdict === "ok" && test!.how !== "docker");
  const loose = !!job && inDocker(job.type), saved = live ? live.saved : done && done.result !== "ok" ? done.saved : undefined, nothing = ripe ? !left.length : known?.there === false;
  const facts: Fact[] = !job || tab === 1 ? [] : tab === 0 ? [["새 백업 파일", its?.saved && lines([its.saved])]]
    : other ? [["서비스", loose && "파일만 복원. 서비스가 이 폴더를 자동으로 쓰지는 않음"]]
    : [["이전 폴더", !left.length && (none ? "없음" : done && done.result !== "ok" ? "그대로 있음" : "지우지 않고 이름을 바꿔 남김")], ["잠시 끄는 서비스", job.service], ["복원 테스트", unsure && <em className={own.unsure}><Sign of="help" />프로그램이 켜지는지는 확인 안 함</em>]];
  const shownFacts = facts.filter(([, value]) => value && (!Array.isArray(value) || value.length > 0));
  const clock = pairs([["처리한 양", amount], spent(tab), ["남은 시간", tab === 0 ? seen && seen.left && `약 ${took(seen.left)}` : tab === 2 && rest > 0 && `약 ${took(rest)}`], ["푼 파일 개수", tab === 2 && done?.files !== undefined && count(done.files)]]);
  return (
    <section ref={stage} className={styles.stage} data-kind={job?.type} data-on={active || undefined} data-r={done?.result} aria-label="지금 복원">
      <header><h2><Sign of="bring" />지금 복원</h2></header>
      <div className={styles.picks}>
        <label><small>백업 카드</small><CardPicker quiet className={styles.target} value={id ?? ""} empty={job ? undefined : NONE} cards={picker} onPick={(next) => { if (next !== id) change(() => { setChosen(null); onPick(next); }); }} /></label>
        <FilePicker key={job?.id} className={styles.file} job={job} files={(!why && loaded?.files) || NOTHING} when={madeAt} where={its?.where} no={fileReason} value={chosen && loaded ? fileKey(chosen) : ""}
          any={why || (chosen && !loaded ? madeAt(chosen.at) : its && !chosen ? its.file ?? NONE : newest ? `최신 백업 ${madeAt(newest.at)}` : "최신 백업")} latest={why ? undefined : chosen && loaded ? newest?.places[0] : place} anyFile={why ? undefined : chosen && !loaded ? chosen.name : its && !chosen ? undefined : nameAt(newest, chosen ? newest?.places[0] : place)} onPick={choose} />
      </div>
      <Parts parts={parts} here={running} picked={tab} says={says} panel={panel} onPick={(i) => setLook({ turn: turnOf, i })} />
      <div ref={body} className={own.panel} role="tabpanel" id={panel} aria-labelledby={`${panel}-${tab}`} data-at={tab} data-r={part.bad}>
        {tab === 1 && (take || !job || why || (ready && (!ready.files.length || done))
          // The very one of the restore tests, for the file that is chosen above.
          ? <Test key={take ? `${take.at} ${take.place}` : ""} place={take?.place} name={take?.name} no={active ? "복원 중" : why || (job && !take ? "복원할 백업 파일 없음" : "")} jobs={jobs} job={job} begun="" first={take?.at} records={test ? [test] : []} waits={waits} onPick={onPick}
            onNow={(what) => tested("now", what)} onStop={() => tested("stop")} />
          : <div className={own.soon} />)}
        {savesTo}
        {tab === 2 && job && !why && <div className={own.ways}><RestoreWhere job={job} own={where} into={{ ...into, other }} no={fixedNow} picking={picking} onPicking={setPicking} onAsk={() => setHint((n) => n + 1)} onInto={aim} /></div>}
        {(folders || shownFacts.length > 0) && <div className={own.rows}>{folders}{tab === 2 && job && !active && !done && !why && !other && known?.there && <FolderHold job={job} turn={`${turn} ${live?.said}`} />}{shownFacts.map(([name, value]) => <div key={name} className={own.fact}><b>{name}</b><span>{value}</span></div>)}</div>}
        {tab !== 1 && <section className={own.work}>
          <h4>진행{clock}</h4>
          <div className={own.bar} role="progressbar" aria-label={part.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(filled)}><i style={{ inlineSize: `${filled}%` }} /></div>
          <Flow key={tab} stops={stops} least={2} />
        </section>}
        <footer>
          <p role="status" data-bad={tab !== 1 && problem ? true : undefined}>{tab === 1 ? "" : problem || (live?.asks ? "백업을 풀어 둠. 아직 바뀐 것 없음" : live?.rests ? "백업 끝. 아직 바뀐 것 없음" : "")}</p>
          {live?.asks && tab === 2 && <button type="button" className={own.stop} {...buttonState(busy ? "진행 중" : may("edit") ? "" : "권한 없음", "busy")} onClick={() => go("stop")}>복원 중단</button>}
          {tab < 2 && <button type="button" className={own.next} onClick={onward}>다음 단계<Sign of="down" /></button>}
          {tab !== 1 && <button type="button" ref={main} className={active ? own.main : `${own.main} ${own.big}`} {...buttonState(busy ? "진행 중" : reason || fixed, busy || fixed ? "busy" : "unavailable")} onClick={press}><Sign of={active ? "stop" : tab === 2 ? "bring" : "run"} /><Steady of={WORDS} now={(active ? STOPS : STARTS)[active ? current : tab]} /></button>}
        </footer>
      </div>
      {asked && job && !active && <Confirm at={main} job={job} to={other ? (ripe ? live!.to : fresh?.to) : undefined} file={take?.name ?? live?.file ?? ""} puts={live?.asks ? live.puts : where.map((at) => ({ at }))} there={!nothing} saved={saved} when={its?.steps.find(({ id }) => id === "save")?.at} unsure={unsure} onClose={() => setAsked(false)} onBack={() => { setAsked(false); setLook({ turn: turnOf, i: 0 }); document.getElementById(`${panel}-0`)?.focus(); }} onYes={(save) => { setAsked(false); if (other) begin("into", { dir: into.dir }); else begin("go", { save }); }} />}
    </section>
  );
}