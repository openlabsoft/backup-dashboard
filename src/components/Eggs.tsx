import { isChanged } from "@/lib/chain";
import { ExploreFile, ExploreStore } from "./Explore";
import { deleteWait, useTransfers } from "./transfers";
import Age from "./Age";
import EggFlow, { EggNumber, useEggRow } from "./EggFlow";
import { CopyLocations, CopySign } from "./CopyLocations";
import { useCopyMarks } from "./copy-marks";
import { calledAt, countAt, keptAt, keptLog, type Laid, made, mostOf, ordinary, sumText, useLog } from "./egg-log";
import { everyName, useEggPages } from "./egg-pages";
import PageNumbers from "./PageNumbers";
import { block, buttonState, explain, explainText } from "./explain";
import { tr } from "@/i18n";
import { memo, type CSSProperties, useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { LOCKED } from "@/lib/mark-words";
import type { FileSource, JobView, LogEntry, Look } from "@/lib/types";
import { isMany, ordinaryOf, type Place, placesOf, titleOf } from "@/lib/places";
import { type Form, formAt } from "@/lib/file-kind";
import { isPre, PRE_NAME } from "@/lib/pre";
import { bucketOf, cloudName, fileOf, isZip, plainName, signsIn } from "@/lib/steps";
import { ask } from "./ask";
import NoteBox, { Locks, type Marking, putLook } from "./EggMark";
import EggBubble, { AsMenu, type MenuAt, opensMenu, over } from "./EggMenu";
import { fileLink, openExplorer } from "./explorer/link";
import { FileCount, LIST, ListFiles, listNo } from "./EggInside";
import FilesInside from "./FilesInside";
import Menu, { type Item } from "./explorer/Menu";
import { hasLink } from "@/lib/cloud-link";
import type { ExploreFound, ExploreLinks } from "@/lib/explore-types";
import { check } from "./check";
import { copy, pathCopied } from "./copy";
import { brief, bytes, time, took } from "./format";
import { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Carry, { BACKING_UP, holds, stays, type Way } from "./Carry";
import { cardFile, type Egg } from "./files-of";
import { Drill } from "./keep";
import { fetchFile } from "./fetch-file";
import { lockOf } from "./lines-of";
import Copies from "./Copies";
import { calledIn, EggTarget, Kinds, LOCK, Lock, Marked, Marks, Shell, STORED, Stored } from "./Egg";
import Mark from "./Mark";
import { opensIn } from "./OpensIn";
import StoreRole from "./StoreRole";
import CloudAccount from "./CloudAccount";
import { placeAccount } from "./accounts";
import { paged, query } from "./paged";
import { may, opens, pcNameOf, systemOf } from "./me";
import Popup from "./Popup";
import base from "./Backups.module.css";
import styles from "./Eggs.module.css";
import DisksDrop, { type DropPlace } from "./DisksDrop";
import { useNowAndThen } from "./now-and-then";
import AllDragged from "./AllDragged";
import { CardEggs, type Lines, spreads, StoreShelves, Stray } from "./Lying";

const MOST = 5; // eggs on the card; all of them are in a popup
const DAY = 24 * 60 * 60 * 1000;

// Said by the line of a place or a store: the popup with all of them opens, at that place.
const SHOW = "backup-eggs";
export const showAll = (job: string, id: string) => window.dispatchEvent(new CustomEvent(SHOW, { detail: { job, id } }));
const GROUP = [[0, -0.1, 0, 0.76, 2], [-10.5, 3.5, -10, 0.54, 0], [10.5, 3.5, 10, 0.54, 1]]; // x, y, tilt, scale, wobble order. Draw the large egg first.
function Nest({ job, id, last }: { job: JobView; id: string; last?: LogEntry }) {
  const text = `${titleOf(job, id)} 백업 파일 보기`, place = placesOf(job).find((p) => p.id === id), shape = last && place && formAt(job, last, place).shape;
  return (
    <button type="button" className={styles.nest} aria-haspopup="dialog" aria-label={text} title={text} onClick={() => showAll(job.id, id)}>
      <svg viewBox="-20 -13.5 40 27" width="37" height="25" aria-hidden="true">
        {GROUP.map(([x, y, lean, scale, delay]) => <g key={x} transform={`translate(${x} ${y}) rotate(${lean}) scale(${scale})`}><g className={styles.lies} style={{ "--i": delay } as CSSProperties}><Shell of={shape && [shape]} /></g></g>)}
      </svg>
    </button>
  );
}

// What is kept at one of several places, in words, and a button that shows it: for its line on the card.
// apart: only backups before a restore lie there. bare: without the button, where the card that shows them is not on the page.
export const Kept = memo(function Kept({ job, id, apart, bare }: { job: JobView; id: string; apart?: boolean; bare?: boolean }) {
  const [log] = useLog(job, false);
  const all = keptAt(job, log, id);
  return <p className={styles.kept}>{all.count === null ? "\u00a0" : <>백업 파일 <b>{apart ? `${PRE_NAME} ${all.pre}개` : job.method === "sync" ? `${all.count}개` : `${ordinary(all)} / ${job.keep}개`}</b> {!apart && !!all.pre && <span>{`${PRE_NAME} ${all.pre}개`}</span>} <span>{sumText(all)}</span>{all.count > 0 && !bare && <Nest job={job} id={id} last={all.last} />}</>}</p>;
}, (a, b) => a.job === b.job && a.id === b.id && a.apart === b.apart);

// What can be done with an egg: a button in its bubble, and a line in its menu. no: why it cannot; busy: only for now. waits: not known yet. href: it opens that page instead. copies: the address of this place.
export type EggAct = { id: string; text: string; sign: React.ComponentProps<typeof Sign>["of"]; className?: string; title?: string; no?: string | false; busy?: boolean; waits?: boolean; opens?: boolean; href?: string; copies?: EggDetailsProps["spots"][number]; run?: (on: HTMLElement) => void };
const EggButton = ({ text, sign, className, title, no, busy, opens, href, run }: EggAct) => (href
  ? <a href={href} target="_blank" rel="noopener noreferrer"><Sign of={sign} />{text}</a>
  : <button type="button" className={className} title={title} aria-haspopup={opens === undefined ? undefined : "dialog"} aria-expanded={opens} {...buttonState(no, busy ? "busy" : "unavailable")} onClick={(e) => run?.(e.currentTarget)}><Sign of={sign} />{text}</button>);
// Moving and copying to a permanent store. fixed: why it can only be copied.
export const transfersOf = (no: string, fixed: string, go: (way: Way) => void, dim?: string): EggAct[] => [
  { id: "move", text: "영구 저장소로 이동", sign: "open", no: fixed, busy: fixed === BACKING_UP, className: fixed ? dim : undefined, run: () => go("move") },
  { id: "copy", text: "영구 저장소에 복사", sign: "copy", no, busy: no === BACKING_UP, className: no ? dim : undefined, run: () => go("copy") },
];

// Never infer a source or a deletion permission from the card's count. The details of a backup as the log tells it, whose files are looked up first.
function LoggedDetails({ entry, onCarry, revision, ...its }: { revision: number; entry?: LogEntry; onCarry: (egg: Egg, way: Way) => void } & Omit<EggDetailsProps, "transfers">) {
  const { job } = its, [found, setFound] = useState<{ egg?: Egg; error?: string }>();
  // The parent keys this lookup by the file. Live progress still updates the guards below.
  const [source] = useState(() => entry && { job, entry });
  useEffect(() => {
    if (!source) return;
    let left = false;
    cardFile(source.job, source.entry).then((egg) => { if (!left) setFound({ egg }); }, (e: Error) => { if (!left) setFound({ error: e.message }); });
    return () => { left = true; };
  }, [source, revision, job.count]);
  const egg = found?.egg, none = !source || (found && !egg && !found.error);
  const no = !may("edit") ? "권한 없음" : egg ? holds(egg, job) : found?.error || "";
  const fixed = no || (!may("delete") ? "권한 없음" : egg?.spots.every((s) => stays(s, true)) ? stays(egg.spots[0], true) : "");
  const [spot] = its.spots, file = !its.sync && its.spots.length === 1 ? egg?.spots.find((s) => !s.copy && s.id === spot.id && s.file.name === spot.called)?.file : undefined;
  return <EggDetails {...its} mark={file && { pc: job.pc ?? "", job: job.id, place: file.place, name: file.name, note: file.note, lock: file.lock }} transfers={none ? undefined : transfersOf(no, fixed, (way) => egg && onCarry(egg, way)).map((one) => ({ ...one, waits: !found }))} />;
}

// Results stay above the initiating button, including inside an egg popover.
function report(button: HTMLElement, text: string) {
  if (text && button.getClientRects().length) explain(button, text);
}

export async function copyPath(button: HTMLElement, path: string, pc: string, cloud: boolean) {
  const done = await copy(path);
  if (!done || cloud) return report(button, done ? pc : "주소를 복사하지 못함");
  if (button.getClientRects().length) explainText(button, pathCopied(pc));
}

// In a cloud: the address that opens that file in a browser. Nothing is shared by it.
async function copyLink(on: HTMLElement, { pc, ...file }: { pc: string; job: string; place: string; name?: string }) {
  try {
    const { path, entry } = await ask<ExploreFound>("/api/explore/find", "POST", file, pc);
    if (file.name && !entry) throw new Error("백업 파일 없음");
    const { texts } = await ask<ExploreLinks>("/api/explore/link", "POST", { paths: [entry?.path ?? path] }, pc);
    if (await copy(texts[0])) explain(on, "URL 경로 복사됨"); else explain(on, "복사 실패", 1500, undefined, true);
  } catch (e) { const { message } = e as Error; explain(on, message.startsWith("Cannot ") ? "프로그램 버전업 필요" : message, 2500, 420, true); }
}

export async function openPath(button: HTMLElement, value: string, job: JobView) {
  const result = await check({ value, use: isZip(value) ? "file" : "save", open: true, job: job.id });
  report(button, result.text);
}

export async function download(button: HTMLElement, job: JobView, name: string, showProgress = true, source?: FileSource & { copyPc?: string }) {
  if (button.ariaBusy === "true") return report(button, "내려받는 중");
  button.ariaBusy = "true";
  if (showProgress) report(button, "내려받기 준비 중");
  try {
    await fetchFile(source?.copyPc ?? job.pc ?? "", job.id, source?.copyPc !== undefined ? { copyFrom: source.place, stored: source.name } : source ? { main: name, place: source.place, stored: source.name } : { name }, () => { if (showProgress) report(button, "내려받기 시작"); });
    if (showProgress) report(button, "내려받기 완료");
  } catch (e) {
    report(button, (e as Error).message || "내려받기 실패");
  } finally {
    button.removeAttribute("aria-busy");
  }
}

// Whose account the cloud is, as the PC tells it that the file belongs to: another one can use another account. The room for it is there from the start, so that nothing moves when it comes. unknown: what is said when that PC does not tell.
export function Account({ job, pc, place, unknown = "", className }: { job: string; pc: string; place: string; unknown?: string; className: string }) {
  const [mail, setMail] = useState("");
  useEffect(() => {
    let left = false;
    paged<{ account?: string }>(pc, `/api/disks/account${query({ job, place })}`, async () => ({})).then(({ account }) => { if (!left) setMail(account || unknown); }, () => { if (!left) setMail(unknown); });
    return () => { left = true; };
  }, [job, pc, place, unknown]);
  return <small className={className} data-keep={mail !== unknown || undefined} dir="auto" title={mail || undefined} data-there={!!mail || undefined} data-unknown={(!!mail && mail === unknown) || undefined}>{mail || "\u00a0"}</small>;
}
export const hasAccount = (drive?: Pick<NonNullable<Place["drive"]>, "s3">) => !!drive && (!drive.s3 || signsIn(drive.s3));

// Why a backup file cannot be tested; nothing when it can. known: the log knows the original.
export const noDrill = ({ sync, known }: { sync?: boolean; known: boolean }) => (!may("edit") ? "권한 없음" : sync ? "동기화 백업은 복원 테스트 없음" : known ? "" : "백업 기록으로 확인할 수 없음");

export { bucketOf };
// What the owner called a place, or which of several it is.
export const namedAt = (job: JobView, id: string) => (job.called?.[id] || isMany(job) ? titleOf(job, id) : undefined);

// The list and file timelines share the same details and permission checks.
// Only a name verified by the backup log can be used for a download or deletion.
type EggDetailsProps = {
  mark?: Marking; // of the one file that it tells of: the note and the lock on it
  bare?: boolean; // only the buttons, all of them: one that cannot be used says why
  also?: { copy?: boolean }[]; // where else the same backup lies
  sync?: boolean;
  singlePlace?: boolean;
  allowDelete?: boolean;
  transfers?: EggAct[];
  copySource?: FileSource & { copyPc: string };
  job: JobView; i: number; many: boolean; drive?: Pick<NonNullable<Place["drive"]>, "s3">;
  spots: { id: string; copy?: boolean; named?: string; bucket?: string; pc?: string; actionName?: string; called?: string; no?: string; title: string; word: string; web: string; dest: string; at: string; form?: Form; drive?: Pick<NonNullable<Place["drive"]>, "s3"> }[];
  name?: string; main?: string; size?: number; at?: string; durationMs?: number;
  onDeleted: (name: string, place?: string) => void;
};
export function EggDetails({ bare, mark: known, also = [], sync, singlePlace, allowDelete = true, transfers = [], copySource, job, i, many, drive, spots, name, main, size, at, durationMs = 0, onDeleted }: EggDetailsProps) {
  const frame = useRef<HTMLDivElement>(null), menu = useContext(AsMenu);
  // Freeze the file names at the press. Live card updates must never retarget a confirmation.
  const [sure, setSure] = useState<{ main: string; places: DropPlace[] }>();
  const noEdit = !may("edit") && "권한 없음";
  // What was just put on it is told at once, until the list with it came anew.
  const [put, setPut] = useState<{ over: string; look: Look }>(), state = JSON.stringify([known?.name, known?.note, known?.lock]), mark = known && put?.over === state ? { ...known, note: undefined, lock: undefined, ...put.look } : known;
  const [writing, setWriting] = useState(false), keep = (look: Look) => setPut({ over: state, look });
  const canOpen = (s: EggDetailsProps["spots"][number]) => !noEdit && !!s.dest && !s.drive && opens(job);
  const downloadName = main ?? copySource?.name;
  const noFetch = !may("admin") && "권한 없음";
  const waiting = deleteWait(job, useTransfers());
  const busy = !!job.cancel || job.status === "running" || job.status === "queued";
  const singleCopy = spots.length === 1 ? copySource : undefined;
  const dropName = singleCopy?.name ?? (bare ? main ?? spots[0]?.called : allowDelete ? main : undefined);
  const target = sure?.places[0];
  const samePlace = target?.pc === singleCopy?.copyPc && (!singleCopy || target?.file.place === singleCopy.place);
  const noDrop = !may("delete") ? "삭제 권한 없음"
    : mark?.lock ? LOCKED
    : bare && spots[0]?.no ? spots[0].no
    : !singleCopy && !bare && (!allowDelete || !main || !spots.some((s) => s.called)) ? "백업 기록으로 확인할 수 없음"
    : singleCopy && spots[0].no ? spots[0].no : busy ? "백업 중. 끝난 뒤 가능" : waiting;
  const original = main && at ? spots.find((s) => s.called) : undefined, untested = noDrill({ sync, known: !!original }), drill = useContext(Drill);
  const test: EggAct[] = drill && name ? [{ id: "test", text: "복원 테스트", sign: "restore", no: untested, run: () => original && drill(job, at!, { place: original.id, name: original.called! }) }] : [];
  const file = isZip(name);
  const lies = spots.flatMap(({ id, title, form }) => (form ? { id, title, form } : []));
  const done = at && time(new Date(Date.parse(at) + durationMs).toISOString());
  const confirm = (main: string) => {
    if (singleCopy) {
      setSure({ main, places: [{ name: spots[0].title, pc: singleCopy.copyPc, file: { job: job.id, place: singleCopy.place, name: main, bytes: size ?? null, others: 0 } }] });
      return;
    }
    const originals = spots.filter((s) => s.called);
    const places = originals.map((s) => ({
      name: s.title, file: { job: job.id, place: s.id, name: s.called!, no: s.no, bytes: null, others: originals.length - 1 },
    }));
    if (places.length) setSure({ main, places });
  };
  const copyHere = async (button: HTMLElement, spot: EggDetailsProps["spots"][number]) => {
    const cloud = spot.drive ?? (!many ? drive : undefined);
    const pc = pcNameOf(spot.pc ?? job.pc);
    const message = cloud ? tr("복사 완료: {0}입니다").replace("{0}", () => tr(cloudName(cloud))) : pathCopied(pc);
    if (!await copy(spot.at)) return report(button, "주소를 복사하지 못함");
    if (button.getClientRects().length) explainText(button, message, 2500, 420);
  };
  // Where it is for the program of its PC, and for the explorer.
  const soughtOf = (s: EggDetailsProps["spots"][number]) => ({ pc: s.pc ?? job.pc ?? "", job: job.id, place: singleCopy?.place ?? s.id, name: singleCopy?.name ?? s.called });
  const first = spots[0] && soughtOf(spots[0]), counted = first?.name && !listNo(first, spots[0].form?.shape) ? first : undefined; // what holds no files that can be told has no number of them
  // One button copies a path, however many places there are: that of the first, where the backup itself is kept.
  const final = spots.find((s) => s.at), copies = spots.find((s) => s.at && !s.web && !canOpen(s));
  const roads = spots.flatMap((s): EggAct[] => {
    const { id, web, at } = s, title = s.actionName || s.title;
    if (web) return [{ id, href: web, sign: "open", text: many ? `${title} 열기` : "구글 드라이브 열기" }];
    if (!at) return [];
    if (canOpen(s)) return [{ id, className: base.primary, sign: "folder", text: many ? `${title} 열기` : opensIn(), run: (on) => void openPath(on, at, job) }];
    if (s !== copies || !final) return [];
    return [{ id, className: base.primary, sign: "copy", text: "경로 복사", title: spots.length > 1 ? final.actionName || final.title : undefined, no: noEdit, copies: final, run: (on) => void copyHere(on, final) }];
  });
  if (!many && spots[0]?.at && (spots[0].web || canOpen(spots[0]))) roads.push({ id: "address", className: base.primary, sign: "copy", text: "경로 복사", no: noEdit, copies: spots[0], run: (on) => void copyHere(on, spots[0]) });
  // The page of a file in a cloud that has one, instead of where it is.
  const paths = roads.map((one): EggAct => {
    const spot = one.copies, cloud = spot && (spot.drive ?? (!many ? drive : undefined));
    return cloud && hasLink({ kind: cloud.s3?.kind ?? "google" }) ? { ...one, text: "URL 복사", run: (on) => void copyLink(on, soughtOf(spot)) } : one;
  });
  const unknown = "백업 기록으로 확인할 수 없음";
  const fetch: EggAct[] = downloadName ? [{ id: "fetch", text: "내려받기", sign: "down", no: noFetch, run: (on) => void download(on, job, downloadName, !!menu || bare, copySource ?? (singlePlace && spots[0]?.called ? { place: spots[0].id, name: spots[0].called } : undefined)) }] : bare ? [{ id: "fetch", text: "내려받기", sign: "down", no: noFetch || (sync ? "동기화 백업은 내려받기 없음" : unknown) }] : [];
  const drop: EggAct[] = dropName ? [{ id: "drop", text: "백업 파일 삭제", sign: "remove", opens: !!sure, no: noDrop, busy: !!(busy || waiting) && may("delete"), run: () => confirm(dropName) }] : bare ? [{ id: "drop", text: "백업 파일 삭제", sign: "remove", no: noDrop || unknown }] : [];
  const marks: EggAct[] = mark ? [
    { id: "note", text: mark.note ? "메모 수정" : "메모", sign: "note", opens: writing, no: noEdit || mark.no, run: () => setWriting(true) },
    { id: "lock", text: mark.lock ? "잠금 풀기" : "잠그기", sign: mark.lock ? "unlock" : "lock", no: noEdit || mark.no, run: (on) => void putLook(mark, { lock: !mark.lock }).then(keep, (e: Error) => explain(on, e.message, 2500, 420, true)) },
  ] : [];
  const noting = (self?: HTMLElement) => writing && mark && <NoteBox of={mark} self={!!self} frame={self ? { current: self } : frame} onDone={keep} onClose={() => setWriting(false)} />;
  const confirmation = (self?: HTMLElement) => sure && dropName === sure.main && samePlace && <DisksDrop self={self ? true : bare ? false : undefined} single={!!singleCopy || singlePlace} frame={self ? { current: self } : frame} egg={{ main: dropName, blocked: noDrop }} file={sure.places.find((p) => !p.file.no)?.file ?? sure.places[0].file}
    at={sure.places} type={job.type} card={nameOf(job)} on={job.pc ?? ""}
    onClose={() => setSure(undefined)} onDone={(place) => { setSure(undefined); onDeleted(dropName, place); }} />;
  // Once a line of the menu was pressed only the question is left, if it asks one.
  const [pressed, setPressed] = useState(false), [listing, setListing] = useState(false), ended = pressed && !sure && !writing && !listing, leave = useEffectEvent(() => menu?.onClose());
  useEffect(() => { if (ended) leave(); }, [ended]);
  if (menu) {
    const line = ({ id, text, sign, no, waits, href, run }: EggAct): Item => ({ id, text, sign: <Sign of={sign} />, no: waits ? "확인 중" : no || undefined, bad: id === "drop", act: () => { if (href) window.open(href, "_blank", "noopener,noreferrer"); else run?.(menu.on); } });
    const parts: EggAct[][] = [[...(spots[0] ? [{ id: "see", text: "파일 탐색기에서 보기", sign: "folder", run: () => openExplorer(fileLink(soughtOf(spots[0]))) }, { id: "list", text: LIST, sign: "lines", opens: listing, run: () => setListing(true) }] satisfies EggAct[] : []), ...paths.map((one) => (one.copies ? { ...one, sign: "link" } satisfies EggAct : one))], [...test, ...fetch], marks, transfers, drop];
    return <>
      {!pressed && over(menu.on, <Menu at={menu.at} label="파일 메뉴" onClose={() => setPressed(true)} items={parts.filter((part) => part.length).flatMap((part, i) => [...(i ? ["line" as const] : []), ...part.map(line)])} />)}
      {confirmation(menu.on)}
      {noting(menu.on)}
      {listing && first && over(menu.on, <FilesInside to={first} shape={spots[0].form?.shape} onClose={() => setListing(false)} />)}
    </>;
  }
  const buttons = (some: EggAct[]) => some.filter((one) => !one.waits).map((one) => <EggButton key={one.id} {...one} />);
  const all = buttons([...paths, ...test, ...fetch, ...marks, ...drop, ...transfers]);
  if (bare) return <>
    <div ref={frame} className={`${styles.buttons} ${styles.set}`}>{spots[0] && <><ExploreFile to={soughtOf(spots[0])} /><ListFiles to={soughtOf(spots[0])} shape={spots[0].form?.shape} /></>}{all}</div>
    {confirmation()}
    {noting()}
  </>;
  const elsewhere = [false, true].filter((copy) => also.some((s) => !!s.copy === copy)).map((copy) => (spots.some((s) => !!s.copy === copy) ? copy ? "다른 영구 저장소에도 있음" : "다른 백업 저장소에도 있음" : copy ? "영구 저장소에도 있음" : "백업 저장소에도 있음"));
  return <>
    <div className={styles.told}>
      <header data-shape={lies[0]?.form.shape}>
        {lies.length > 0 && <strong><Kinds lies={lies} big /></strong>}
        <b>{i === 0 ? "가장 최근 백업" : `${i + 1}번째 백업`}</b>
        {done && <time>{done}</time>}
      </header>
      <ul className={styles.files}>
        {spots.map((s) => {
          const cloud = s.drive ?? (many ? undefined : drive), kind = cloud ? cloudName(cloud) : "폴더";
          return <li key={`${s.pc} ${s.id} ${s.called ?? s.at}`}>
            <p><StoreRole copy={s.copy}>{s.copy ? "영구 저장소 파일" : "백업 저장소 파일"}</StoreRole>{s.named && s.named !== kind && s.named !== s.word && <small title={s.named}>{s.named}</small>}</p>
            <p><Mark drive={cloud} size={17} /><b>{kind}</b>{!cloud ? <span data-keep>{s.word}</span> : hasAccount(cloud) ? <Account className={styles.account} unknown="계정 모름" job={job.id} pc={s.pc ?? job.pc ?? ""} place={s.id} /> : s.bucket && <span data-keep>{s.bucket}</span>}</p>
          </li>;
        })}
        {elsewhere.map((text) => <li key={text} className={styles.also}>{text}</li>)}
      </ul>
      <dl>
        {name && <><dt>{file ? "파일 이름" : "폴더 이름"}</dt><dd>{calledIn(name, lies)}</dd></>}
        {isPre(name) && <><dt>구분</dt><dd>{PRE_NAME}</dd></>}
        {name && isChanged(name) && <><dt>담긴 것</dt><dd>바뀐 파일만</dd></>}
        {counted && <FileCount key={`${counted.pc} ${counted.place} ${counted.name}`} to={counted} shape={spots[0].form?.shape} />}
        {size !== undefined && <><dt>{file ? "파일 크기" : "폴더 크기"}</dt><dd>{bytes(size)}</dd></>}
        {durationMs > 0 && <><dt>걸린 시간</dt><dd>{took(durationMs)}</dd></>}
        {mark?.note && !(isPre(name) && mark.note === PRE_NAME) && <><dt>메모</dt><dd data-keep>{mark.note}</dd></>}
        {mark?.lock && <><dt>잠금</dt><dd>잠김</dd></>}
      </dl>
      <footer>
        <div ref={frame} className={styles.buttons}>
          {spots[0] && <><ExploreFile to={soughtOf(spots[0])} /><ListFiles to={soughtOf(spots[0])} shape={spots[0].form?.shape} /></>}{all}
        </div>
      </footer>
    </div>
    {confirmation()}
    {noting()}
  </>;
}

// The same eggs in the head of a folded card, in the room that its name leaves: as many as fit there, and how many more there are.
export const SMALL = 34;
export const LARGE = 45;
// How wide a place is.
export function useRoom() {
  const [room, setRoom] = useState(0);
  const box = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const fit = () => setRoom(node.clientWidth);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [box, room] as const;
}
export function HeadEggs({ job, lying, held }: { held?: string; job: JobView; lying: Lines }) {
  const [box, room] = useRoom();
  return <div ref={box} className={styles.room}><Eggs job={job} room={room} lying={spreads(job) ? lying : undefined} held={held} /></div>;
}

// The button for the rest takes room too.
export const words = (n: number) => 32 + String(n).length * 8;
// How many of them fit.
export function fitting(eggs: number, room: number, wide = SMALL, most = eggs) {
  if (eggs <= most && eggs * wide <= room) return eggs;
  return Math.max(0, Math.min(most, Math.floor((room - words(eggs)) / wide)));
}

// One egg of a card. onPress: with where the menu of the right button opens, or without it for the bubble. lies: it can be dragged, told by this. stamp: another one is another backup, which is laid again. arrived: it is there without being laid. no: why it can be neither moved nor copied. stored: it lies in a permanent store, or there as well.
export function CardEgg({ id, file, backup, lies, arrived, wide = LARGE, nth, stamp, shapes, marks, note, size, fresh, no, look, stored, picked, onPress }: { no?: string; look?: Look; stored?: boolean; id: string; file?: string; backup?: string; lies?: string; arrived?: boolean; wide?: number; nth: number; stamp?: string; shapes?: Form["shape"][]; marks: React.ComponentProps<typeof Marks>["places"]; note?: string; size?: number; fresh?: boolean; picked: boolean; onPress: (menu?: MenuAt) => void }) {
  const order = { "--i": Math.min(nth - 1, 12) } as CSSProperties, says = [look?.note, ...[look?.lock && LOCK, stored && STORED, no].map((text) => text && tr(text))].filter((text) => !!text);
  return (
    <svg data-backup={backup} data-file={file} data-lies={lies} data-arrived={arrived || undefined} viewBox="0 0 36 40" width={wide} height={wide / 0.9} style={{ "--nth": nth } as React.CSSProperties} onContextMenu={opensMenu(onPress)}>
      <g className={styles.place} transform="translate(18 21)" role="button" tabIndex={0} aria-expanded={picked} aria-label={`백업 알 ${nth}`} aria-description={[note, ...says].filter(Boolean).join(", ") || undefined}
        onClick={() => onPress()} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPress(); } }}>
        {says.length > 0 && <title>{says.join("\n")}</title>}
        <EggTarget />
        {/* A new key for a new backup: it is laid again. */}
        <g key={stamp ?? "egg"} className={styles.egg} style={order}>
          <Shell of={shapes} />
          <Marks places={marks} />
          {size !== undefined && <text className={styles.size} x="-1" y="10">{brief(size)}</text>}
          <Age at={stamp} small={wide < LARGE} />
          <EggNumber id={id} nth={nth} />
          {no && <Lock over={look} />}
          {look && <Marked {...look} />}
          {stored && <Stored />}
        </g>
        {fresh && <g key={`new ${stamp}`} className={styles.fresh}><rect x="-15" y="-21" width="22" height="10" rx="5" /><text x="-4" y="-13.4">NEW</text></g>}
        <path key={`flash ${stamp}`} className={styles.flash} style={order} d="M0-24V-31M12-19 17-24M17-6H24M-12-19-17-24M-17-6H-24" />
        <path className={styles.spark} style={order} d="M11-19l1.3 3.2 3.2 1.3-3.2 1.3L11-10l-1.3-3.2-3.2-1.3 3.2-1.3z" />
      </g>
    </svg>
  );
}

// The files that are kept, as eggs, the newest first: one for each file, so a backup in two stores is two eggs. The mark says where; a press tells the rest.
// `room`: how wide the place for them is, in the head of a folded card.
// `lying`: what lies at all places and in all permanent stores. On a folded card only when it has more than one store. Until it is known the log tells those of the first place.
// `held`: which one is dragged.
export default function Eggs({ job, room, lying, held }: { held?: string; job: JobView; room?: number; lying?: Lines }) {
  const [carried, setCarried] = useState<{ egg: Egg; way: Way } | null>(null);
  const [revision, refresh] = useState(0);
  const [picked, pick] = useState<{ i: number; at: string; stamp?: string; menu?: MenuAt } | null>(null); // at: the place it is shown under in the popup; empty on the card
  const [all, setAll] = useState(false); // every one of them, in a popup
  const [asked, setAsked] = useState(""); // the place or store whose line it was opened from: the popup shows only what lies there. Empty: everything
  const [ticked, setTicked] = useState(new Map<string, Laid>()); // to be copied, by their names, also those of other pages
  const [now] = useState(Date.now);
  const frame = useRef<HTMLDivElement>(null);
  const marks = useCopyMarks(job);
  const small = room !== undefined, [shelf, space] = useRoom(); // space: on the open card beside the button
  const readAll = async () => new Map((await everyName(job)).flatMap((one) => { const name = fileOf(one.message); return name ? [[name, one] as const] : []; }));
  const newest = job.log[0]?.at;
  const [before] = useState(newest ?? ""); // what was there when the card came: only a later backup is laid
  const places = placesOf(job), many = places.length > 1;
  const counts = places.map(({ id }) => countAt(job, id)).filter((n) => n !== null);
  const count = counts.length ? Math.max(...counts) : null;
  const files = lying?.all, most = files ? lying!.files.count : Math.min(mostOf(job), count ?? 0), there = files ? most : count, shown = small ? fitting(most, room, SMALL, files?.length) : fitting(most, space, LARGE, MOST);
  const [log, setLog] = useLog(job, picked !== null && !all, small ? shown : undefined);
  const within = asked ? places.filter(({ id }) => id === asked) : places;
  const book = useEggPages(job, within.map(({ id }) => id), all, frame, revision);
  const showRow = useEggRow(there), begin = useEffectEvent(book.begin);

  useEffect(() => {
    if (small) return;
    const show = (e: Event) => { const { job: of, id } = (e as CustomEvent<{ job: string; id: string }>).detail; if (of === job.id) { pick(null); setAsked(id); begin(); setAll(true); } };
    window.addEventListener(SHOW, show);
    return () => window.removeEventListener(SHOW, show);
  }, [job.id, small]);

  // What is gone cannot stay ticked.
  const settled = `${count} ${JSON.stringify(job.counts)} ${newest} ${revision}`;
  const reread = useEffectEvent(() => (ticked.size ? readAll() : undefined));
  useEffect(() => {
    let left = false;
    reread()?.then((there) => { if (!left) setTicked((old) => new Map([...there].filter(([name]) => old.has(name)))); }).catch(() => { /* with the next change */ });
    return () => { left = true; };
  }, [settled]);

  const laid = `${count} ${job.keep} ${job.draft} ${newest} ${shown} ${files?.[0]?.id}`;
  useNowAndThen(() => frame.current?.getElementsByClassName(styles.egg), "stir", (i) => ({ first: 3000 + i * 3600, every: 18000, lasts: 720 }), laid);
  useNowAndThen(() => frame.current?.getElementsByClassName(styles.fresh), "blink", () => ({ first: 1400, every: 9000, lasts: 3600 }), laid);
  const carry = carried && <Carry {...carried} live={job} onClose={() => setCarried(null)} onDone={() => {
    refresh((n) => n + 1);
    if (carried.way === "move") void keptLog(job).then((log) => setLog(() => log)).catch(() => { /* The next press asks again. */ });
  }} />;
  if (small ? there === null || job.draft : job.draft && !job.log.length) return carry;
  const sync = job.method === "sync";
  const eggs = most;
  if (small && !eggs && (!showRow || there)) return carry;
  const ones = made(job, log), copiesByName = marks;
  // In the popup those of the pages that are open, each at its number.
  const parts = all ? within.flatMap(({ id }) => book.by[id] ?? []) : [], sums = parts[0]?.sums;
  if (all) { ones.length = Math.min(ones.length, shown); for (const { items } of parts) for (const one of items) ones[one.nth] = one; }
  const fresh = ones[0] && now - Date.parse(ones[0].at) - ones[0].durationMs < DAY; // the newest one is marked for a day
  const kept = places.map(({ id }) => { const own = keptAt(job, log, id), whole = sums?.[id]; return whole ? { ...own, sum: whole.bytes, exact: whole.exact, pre: whole.pre } : own; });
  const total = sumText({ sum: kept.reduce((n, one) => n + one.sum, 0), exact: kept.every((one) => one.exact) });
  const having = (e?: LogEntry, at = "") => (many && !sync && (e || at) ? places.filter(({ id }) => (e ? calledAt(e, id) : id === at)) : places);
  const shapesOf = (e: LogEntry, at = "") => (at ? places.filter(({ id }) => id === at) : having(e)).map((place) => formAt(job, e, place).shape);
  // A move can put another backup into the same numbered slot.
  const selected = picked?.stamp ? ones.findIndex((entry) => entry?.at === picked.stamp) : picked?.i;
  const isPicked = (i: number, at: string) => selected === i && picked?.at === at;
  const press = (i: number, at: string, menu?: MenuAt) => pick({ i, at, stamp: ones[i]?.at, menu });
  const wordOf = ({ dest, drive }: Place) => (drive ? cloudName(drive) : dest);
  const tell = (i: number, at: string) => {
    const one = ones[i];
    const name = one && (sync ? "동기화" : fileOf(one.message));
    // The backup itself, where it lies.
    const spots = having(one, at).map((place) => {
      const called = one && !sync ? calledAt(one, place.id) : undefined, { dest, drive } = place;
      const web = drive?.folder.startsWith("https://") ? drive.folder : "";
      return { id: place.id, named: namedAt(job, place.id), bucket: bucketOf(drive), ...(one && { form: formAt(job, one, place) }), drive, title: titleOf(job, place.id), word: wordOf(place), called, web, dest, at: web || (drive ? [drive.folder, called].filter(Boolean).join("/") : called ? `${dest.replace(/[\\/]$/, "")}${systemOf(job) === "windows" ? "\\" : "/"}${called}` : dest) };
    });
    return (
      <LoggedDetails key={`${job.pc} ${job.id} ${one?.at} ${name}`} job={job} i={i} many={many} spots={spots} also={one && !sync ? [...having(one).filter(({ id }) => at && id !== at).map(() => ({})), ...(copiesByName.get(plainName(name ?? "")) ?? []).map(() => ({ copy: true }))] : undefined}
        drive={spots[0]?.id ? places.find(({ id }) => id === spots[0].id)?.drive : job.drive}
        name={name} main={sync ? undefined : name} sync={sync} size={one?.size} at={one?.at} durationMs={one?.durationMs}
        entry={!sync && name ? one : undefined} revision={revision} onCarry={(egg, way) => setCarried({ egg, way })}
        onDeleted={(removed, place) => {
          if (place) void keptLog(job).then((log) => setLog(() => log)).catch(() => { /* the next press asks again */ });
          else setLog((all) => all.map((e) => (fileOf(e.message) === removed ? { ...e, gone: true } : e)));
          refresh((n) => n + 1);
          pick(null);
        }} />
    );
  };

  const identity = (i: number) => ones[i]?.at ?? `slot-${i}`;
  const visible = Array.from({ length: shown }, (_, i) => i);
  // `at`: under that place. On the card it is the file at the first one that has it. Only the mark of its own store is in it.
  const egg = (i: number, inside = "", lies?: (place: string, name?: string) => string | undefined, at = inside || (many ? having(ones[i])[0]?.id ?? "" : ""), extra = inside ? copiesByName.get(plainName(fileOf(ones[i]?.message ?? "") ?? "")) ?? [] : [], called = inside && !sync && ones[i] ? calledAt(ones[i], inside) : undefined, look?: (place: string, name?: string) => Look | undefined) => (
    <CardEgg key={identity(i)} id={identity(i)} file={called} lies={lies?.(inside, called)} backup={inside ? undefined : identity(i)} arrived={!inside && !((ones[i]?.at ?? "") > before)} wide={small && !inside ? SMALL : LARGE} nth={i + 1} stamp={ones[i]?.at}
      shapes={ones[i] ? shapesOf(ones[i], at) : undefined} marks={at ? places.filter(({ id }) => id === at) : having(ones[i])} note={extra.map((s) => s.title).join(", ") || undefined}
      size={ones[i]?.size} fresh={i === 0 && fresh} no={ones[i] && lockOf({ sync, spots: [] }, job)} look={look?.(inside, called)} picked={isPicked(i, at)} onPress={(menu) => press(i, at, menu)} />
  );
  // Under each place what is there, the newest first. A backup has the same number wherever it is. One that is there but not in the log comes last.
  const groups = !all ? [] : within.map((place) => {
    const part = book.by[place.id], { many, pages, page } = book.pages[place.id], held = part ? Math.max(0, Math.min(part.count, many - part.start)) : 0;
    const list = Array.from({ length: held }, (_, k) => part.items[k]?.nth ?? part.all + part.start + k - part.known);
    // The box of one with pages is always as high as a full one.
    return { place, kept: kept[places.indexOf(place)], list, all: part?.all ?? 0, still: `${part?.start} ${part?.count}`, pages, page, spare: !book.size ? 0 : (pages > 1 ? book.size : many) - held };
  });
  const names = Math.max(0, ...parts.map((part) => (asked ? part.known : part.names)));
  const taken = [...ticked].sort(([, a], [, b]) => Date.parse(b.at) - Date.parse(a.at)).map(([name]) => name);
  const tick = (i: number) => {
    const name = ones[i] && fileOf(ones[i].message);
    return copies && name && <input type="checkbox" aria-label={`복사할 백업 ${i + 1}`} checked={ticked.has(name)} onChange={(e) => { const next = new Map(ticked); if (e.target.checked) next.set(name, ones[i] as Laid); else next.delete(name); setTicked(next); }} />;
  };
  const copies = !sync && may("edit");
  const bubble = picked && selected !== undefined && selected >= 0 && (all
    ? groups.some(({ place, list }) => place.id === picked.at && list.includes(selected))
    : selected < shown) && <EggBubble key={`${picked.at} ${selected}`} frame={frame} menu={picked.menu} onClose={() => pick(null)}>{tell(selected, picked.at)}</EggBubble>;

  const openAll = () => { pick(null); setAsked(""); book.begin(); setAll(true); };
  const row = <>
    {files ? <CardEggs job={job} files={files.slice(0, shown)} wide={small ? SMALL : LARGE} before={before} frame={frame} reload={lying!.again} held={held} />
      : <EggFlow className={styles.few} ids={visible.map(identity)}>{visible.map(i => egg(i))}</EggFlow>}
    {(small || lying?.known) && eggs > shown && (room ?? space) >= words(eggs) && <button type="button" className={styles.rest} aria-haspopup="dialog" aria-label="모두 보기" onClick={openAll}>{`+${eggs - shown}`}</button>}
  </>;
  return (
    <div className={`${styles.eggs} ${small ? styles.small : ""}`} ref={all ? undefined : frame}>
      {small ? row : <>
      <button type="button" className={styles.label} aria-haspopup="dialog" {...block(!eggs && (count === null && job.lastSuccess ? "백업 파일 확인 불가" : "백업 파일 없음"))} onClick={openAll}><b><Sign of="egg" />전체 파일</b><small>{files ? `${lying!.files.count}개` : "\u00a0"}<Locks n={lying?.locked} /></small><small className={styles.total} title={isMany(job) ? "모든 저장 위치의 합계" : undefined}>{(files && sumText(lying!.files)) || "\u00a0"}</small></button>
      <div ref={shelf} className={styles.shelf} style={{ containIntrinsicInlineSize: `${eggs > 1 ? LARGE + words(eggs) : eggs * LARGE}px` }}>
        {row}
      </div>
      </>}
      {carry}
      {!all && bubble}
      {all && (
        <Popup broad title={`${nameOf(job)} 백업 파일`} sign="log" onClose={() => { pick(null); setAll(false); }}>
          {isMany(job) && !asked && <p className={styles.sum}><b>{`저장 위치 ${ordinaryOf(job).length}곳`}</b>{total}</p>}
          <CopyLocations job={job} revision={revision}>
          <AllDragged job={job} ticked={ticked} revision={revision} onLift={() => pick(null)} onDone={() => { refresh((n) => n + 1); void keptLog(job).then((log) => setLog(() => log)).catch(() => { /* the next press asks again */ }); }}>{({ lies, look, locked, stray, again, held, row }) => <div className={styles.places} ref={frame}>
            {groups.map(({ place: { id, dest, drive }, kept: its, list, all, still, pages, page, spare }) => (
              <section key={id} aria-label={titleOf(job, id)} data-arrived={id in book.turned ? "" : undefined} {...row(id)}>
                <header>
                  <Mark drive={drive} size={22} />
                  <h3>{titleOf(job, id)}<small>{drive ? cloudName(drive) : "폴더"}</small><CloudAccount pc={job.pc} drive={drive} of={placeAccount(job.id, id)} /></h3>
                  <p className={styles.sum}><b>{its.count === null ? "\u00a0" : `${ordinary(its)} / ${job.keep}개`}</b>{!!its.pre && <span>{`${PRE_NAME} ${its.pre}개`}</span>}{sumText(its)}<Locks n={locked(id)} /></p>
                  {(dest || drive) && <ExploreStore className={styles.explore} to={{ pc: job.pc ?? "", job: job.id, place: id }} />}
                  {(!drive || drive.s3) && <p className={styles.at}>{drive ? drive.folder : dest}</p>}
                </header>
                <EggFlow className={styles.all} still={still} ids={list.map(identity)}>{list.map((i) => { const alone = ones[i] || sync ? undefined : stray(id, i - all); return alone ? <Stray key={identity(i)} job={job} place={id} file={alone} held={held} reload={() => { again(); refresh((n) => n + 1); }} /> : <figure key={identity(i)} data-backup={identity(i)}>{egg(i, id, lies, undefined, undefined, undefined, look)}<figcaption>{tick(i)}<CopySign entry={ones[i]} /></figcaption></figure>; })}{Array.from({ length: spare }, (_, k) => <figure key={`spare ${k}`} className={styles.spare} aria-hidden="true"><i /><figcaption><i className={styles.copySlot} /></figcaption></figure>)}</EggFlow>
                {pages > 1 && <div className={styles.pages}><PageNumbers page={page} pages={pages} onPage={(next) => { pick(null); book.turn(id, next); }} /></div>}
              </section>
            ))}
            {!(asked && groups.length) && <StoreShelves job={job} size={book.size} asked={asked} revision={revision} held={held} row={row} />}
            {bubble}
          </div>}</AllDragged>
          </CopyLocations>
          {copies && groups.length > 0 && <Copies job={job} source={(name) => {
            const one = ticked.get(name), from = (one?.in.includes(asked) ? asked : one?.in[0]) ?? "";
            return { from, name: one?.names?.[from] ?? name };
          }} names={taken} all={names > 0 && taken.length >= names} onAll={(on) => { if (on) void readAll().then((there) => setTicked(asked ? new Map([...there].filter(([, one]) => one.in.includes(asked))) : there)).catch(() => { /* the next press asks again */ }); else setTicked(new Map()); }} />}
        </Popup>
      )}
    </div>
  );
}
