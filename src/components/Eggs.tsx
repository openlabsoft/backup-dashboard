import { deleteWait, useTransfers } from "./transfers";
import EggFlow, { EggNumber, useEggRow } from "./EggFlow";
import { CopyLocations, CopySign } from "./CopyLocations";
import { copyMarks } from "./pretend-stores";
import { logs, OURS } from "./pretend-state";
import { buttonState, explain, explainText } from "./explain";
import { tr } from "@/i18n";
import { type CSSProperties, Fragment, useEffect, useRef, useState } from "react";
import type { FileSource, JobView, LogEntry } from "@/lib/types";
import { FIRST_PLACE, type Place, placesOf, titleOf } from "@/lib/places";
import { type Form, formAt } from "@/lib/file-kind";
import { cloudName, fileOf } from "@/lib/steps";
import { ask } from "./ask";
import Bubble from "./Bubble";
import { check } from "./check";
import { copy } from "./copy";
import { brief, bytes, time, took } from "./format";
import { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Carry, { BACKING_UP, holds, stays, type Way } from "./Carry";
import { cardFile, type Egg } from "./files-of";
import Copies from "./Copies";
import { calledIn, EggTarget, Kinds, Marks, Shell } from "./Egg";
import Mark from "./Mark";
import { at as via, may, opens, pcNameOf, systemOf } from "./me";
import Popup from "./Popup";
import styles from "./Eggs.module.css";
import DisksDrop, { type DropPlace } from "./DisksDrop";
import { useNowAndThen } from "./now-and-then";

const MOST = 5; // eggs on the card; all of them are in a popup
const DAY = 24 * 60 * 60 * 1000;

// Each place has a name of its own for it. An older entry only knows that of the first one.
const calledAt = (e: LogEntry, id: string) => (e.names ? e.names[id] : id === FIRST_PLACE ? fileOf(e.message) : undefined);
// The backups that were made, the newest first. A run that found nothing changed made no new one, so only those with a name count.
const made = (job: JobView, log: LogEntry[], id?: string) => log.filter((e, i) => e.ok && (job.method === "sync" || (!e.gone && (id ? calledAt(e, id) : fileOf(e.message)) && log.findIndex((o) => o.message === e.message) === i)));
const countAt = (job: JobView, id: string) => (job.more?.length ? (job.counts ? job.counts[id] : id === FIRST_PLACE ? job.count : job.saved?.[id]?.count) : job.count) ?? null;
const mostOf = (job: JobView) => (job.method === "sync" ? 1 : job.keep);

// How many are kept at one place, and how big they are together. `exact`: not when the size of an older one was not written down.
function keptAt(job: JobView, log: LogEntry[], id: string) {
  const count = countAt(job, id), n = Math.min(mostOf(job), count ?? 0);
  const kept = made(job, log, id).slice(0, n);
  return { count, sum: kept.reduce((all, e) => all + (e.size ?? 0), 0), exact: kept.length === n && kept.every((e) => e.size !== undefined) };
}
const sumText = ({ sum, exact }: { sum: number; exact: boolean }) => (sum ? (exact ? `총 ${bytes(sum)}` : `${`총 ${bytes(sum)}`} 이상`) : "");

// Its last few entries come with the job. All of them are fetched when they are asked for, or when they do not tell the size of every backup.
function useLog(job: JobView, asked: boolean): [LogEntry[], (change: (log: LogEntry[]) => LogEntry[]) => void] {
  const [log, setLog] = useState<LogEntry[]>(job.log);
  const newest = job.log[0]?.at;
  const counts = JSON.stringify(job.counts);
  const whole = asked || placesOf(job).some(({ id }) => made(job, job.log, id).length < (countAt(job, id) ?? 0));
  useEffect(() => {
    if (!whole) return;
    let left = false;
    ask<{ log?: LogEntry[] }>(`/api/jobs/${job.id}/log`).then((body) => { if (!left && body.log) setLog(body.log); }).catch(() => { /* the latest ones are known anyway */ });
    return () => { left = true; };
  }, [whole, job.id, newest, job.count, counts]);
  if (job.id.startsWith(OURS)) return [logs.get(job.id) ?? job.log, setLog];
  if (!whole) return [job.log, setLog];
  return [log[0]?.at === newest ? log : [...job.log, ...log], setLog];
}

// Said by the line of a place: the popup with all of them opens, at that place.
const SHOW = "backup-eggs";
const GROUP = [[0, -0.1, 0, 0.76, 2], [-10.5, 3.5, -10, 0.54, 0], [10.5, 3.5, 10, 0.54, 1]]; // x, y, tilt, scale, wobble order. Draw the large egg first.
function Nest({ job, id, last }: { job: JobView; id: string; last?: LogEntry }) {
  const text = `${titleOf(job, id)} 백업 파일 보기`, place = placesOf(job).find((p) => p.id === id), shape = last && place && formAt(job, last, place).shape;
  return (
    <button type="button" className={styles.nest} aria-haspopup="dialog" aria-label={text} title={text} onClick={() => window.dispatchEvent(new CustomEvent(SHOW, { detail: { job: job.id, id } }))}>
      <svg viewBox="-20 -13.5 40 27" width="37" height="25" aria-hidden="true">
        {GROUP.map(([x, y, lean, scale, delay]) => <g key={x} transform={`translate(${x} ${y}) rotate(${lean}) scale(${scale})`}><g className={styles.lies} style={{ "--i": delay } as CSSProperties}><Shell of={shape && [shape]} /></g></g>)}
      </svg>
    </button>
  );
}

// What is kept at one of several places, in words, and a button that shows it: for its line on the card.
export function Kept({ job, id }: { job: JobView; id: string }) {
  const [log] = useLog(job, false);
  const all = keptAt(job, log, id);
  return <p className={styles.kept}>{all.count === null ? "\u00a0" : <>백업 파일 <b>{job.method === "sync" ? `${all.count}개` : `${all.count} / ${job.keep}개`}</b> <span>{sumText(all)}</span>{all.count > 0 && <Nest job={job} id={id} last={made(job, log, id)[0]} />}</>}</p>;
}

// Never infer a source or a deletion permission from the card's count.
function Transfers({ job, entry, onCarry, revision }: { revision: number; job: JobView; entry: LogEntry; onCarry: (egg: Egg, way: Way) => void }) {
  const [found, setFound] = useState<{ egg?: Egg; error?: string }>();
  // The parent keys this lookup by the file. Live progress still updates the guards below.
  const [source] = useState(() => ({ job, entry }));
  useEffect(() => {
    let left = false;
    cardFile(source.job, source.entry).then((egg) => { if (!left) setFound({ egg }); }, (e: Error) => { if (!left) setFound({ error: e.message }); });
    return () => { left = true; };
  }, [source, revision, job.count]);
  const egg = found?.egg;
  if (!found || (!egg && !found.error)) return null;
  const no = !may("edit") ? "권한 없음" : egg ? holds(egg, job) : found.error || "";
  const fixed = no || (!may("delete") ? "권한 없음" : egg?.spots.every((s) => stays(s, true)) ? stays(egg.spots[0], true) : "");
  return <>
    <button type="button" {...buttonState(no, no === BACKING_UP ? "busy" : "unavailable")} onClick={() => egg && onCarry(egg, "copy")}><Sign of="copy" />복사 저장소에 복사</button>
    <button type="button" {...buttonState(fixed, fixed === BACKING_UP ? "busy" : "unavailable")} onClick={() => egg && onCarry(egg, "move")}><Sign of="open" />복사 저장소로 이동</button>
  </>;
}

// Results stay above the initiating button, including inside an egg popover.
function report(button: HTMLButtonElement, text: string) {
  if (text && button.getClientRects().length) explain(button, text);
}

export async function copyPath(button: HTMLButtonElement, path: string, success: string) {
  report(button, await copy(path) ? success : "주소를 복사하지 못함");
}

export async function openPath(button: HTMLButtonElement, value: string, job: JobView) {
  const result = await check({ value, use: value.endsWith(".zip") ? "file" : "save", open: true, job: job.id });
  report(button, result.text);
}

export async function download(button: HTMLButtonElement, job: JobView, name: string, showProgress = true, source?: FileSource) {
  if (button.ariaBusy === "true") return report(button, "내려받는 중");
  button.ariaBusy = "true";
  if (showProgress) report(button, "내려받기 준비 중");
  // Keep native streaming for large backups. An error response must not replace the dashboard.
  const frame = document.createElement("iframe");
  frame.hidden = true;
  try {
    const { pass } = await ask<{ pass: string }>(`/api/jobs/${job.id}/download`, "POST", source ? { main: name, place: source.place, stored: source.name } : { name });
    if (!pass) throw new Error("내려받기 실패");
    const url = `/api/jobs/download/${pass}`;
    frame.src = via(job.pc, url);
    let refused = false;
    frame.onload = () => { refused = true; }; // Attachments do not load a document.
    document.body.append(frame);
    if (showProgress) report(button, "내려받기 시작");
    const until = Date.now() + 30_000;
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      // The dashboard streams both local and remote downloads to the browser.
      const { state } = await ask<{ state: string }>(url + "/status");
      if (state === "done") {
        if (showProgress) report(button, "내려받기 완료");
        return;
      }
      if (state === "sending" || (state === "waiting" && !refused && Date.now() < until)) continue;
      throw new Error("내려받기 실패");
    }
  } catch (e) {
    report(button, (e as Error).message || "내려받기 실패");
  } finally {
    frame.remove();
    button.removeAttribute("aria-busy");
  }
}

// The list and file timelines share the same details and permission checks.
// Only a name verified by the backup log can be used for a download or deletion.
type EggDetailsProps = {
  allowDelete?: boolean;
  transfers?: React.ReactNode;
  job: JobView; i: number; many: boolean; drive?: Pick<NonNullable<Place["drive"]>, "s3">;
  spots: { id: string; pc?: string; actionName?: string; called?: string; no?: string; title: string; word: string; web: string; dest: string; at: string; form?: Form; drive?: Pick<NonNullable<Place["drive"]>, "s3"> }[];
  name?: string; main?: string; size?: number; at?: string; durationMs?: number;
  onDeleted: (name: string, place?: string) => void;
};
export function EggDetails({ allowDelete = true, transfers, job, i, many, drive, spots, name, main, size, at, durationMs = 0, onDeleted }: EggDetailsProps) {
  const frame = useRef<HTMLDivElement>(null);
  // Freeze the file names at the press. Live card updates must never retarget a confirmation.
  const [sure, setSure] = useState<{ main: string; places: DropPlace[] }>();
  const noEdit = !may("edit") && "권한 없음";
  const canOpen = (s: EggDetailsProps["spots"][number]) => !noEdit && !!s.dest && !s.drive && opens(job);
  const noFetch = !may("admin") && "권한 없음";
  const waiting = deleteWait(job, useTransfers());
  const busy = !!job.cancel || job.status === "running" || job.status === "queued";
  const noDrop = !may("delete") ? "삭제 권한 없음" : !allowDelete || !main || !spots.some((s) => s.called) ? "백업 기록으로 확인할 수 없음"
    : busy ? "백업 중. 끝난 뒤 가능" : waiting;
  const file = !!name?.endsWith(".zip");
  const lies = spots.flatMap(({ id, title, form }) => (form ? { id, title, form } : []));
  const done = at && time(new Date(Date.parse(at) + durationMs).toISOString());
  const confirm = (main: string) => {
    const originals = spots.filter((s) => s.called);
    const places = originals.map((s) => ({
      name: s.title, file: { job: job.id, place: s.id, name: s.called!, no: s.no, bytes: null, others: originals.length - 1 },
    }));
    if (places.length) setSure({ main, places });
  };
  const copyHere = async (button: HTMLButtonElement, spot: EggDetailsProps["spots"][number]) => {
    const cloud = spot.drive ?? (!many ? drive : undefined);
    const pc = pcNameOf(spot.pc ?? job.pc);
    const source = cloud ? tr(cloudName(cloud)) : pc === "이 PC" ? tr(pc) : pc;
    const message = cloud || /(?:^| )PC$/i.test(pc) ? tr("복사 완료: {0}입니다") : tr("복사 완료: {0} PC입니다");
    if (!await copy(spot.at)) return report(button, "주소를 복사하지 못함");
    if (button.getClientRects().length) explainText(button, message.replace("{0}", () => source), 2500, 420);
  };
  const paths = spots.map((s) => {
    const { id, web, at } = s, title = s.actionName || s.title;
    if (web) return <a key={id} href={web} target="_blank" rel="noopener noreferrer"><Sign of="open" />{many ? `${title} 열기` : "구글 드라이브 열기"}</a>;
    if (!at) return null;
    if (canOpen(s)) return <button key={id} type="button" onClick={(e) => void openPath(e.currentTarget, at, job)}><Sign of="folder" />{many ? `${title} 열기` : "저장된 곳 열기"}</button>;
    return <button key={id} type="button" title={spots.length > 1 ? title : undefined} {...buttonState(noEdit, "unavailable")} onClick={(e) => void copyHere(e.currentTarget, s)}>
      <Sign of="copy" />경로 복사
    </button>;
  }).filter((item) => item !== null);
  if (!many && spots[0]?.at && (spots[0].web || canOpen(spots[0]))) paths.push(<button key="address" type="button" className={noEdit ? styles.unavailable : undefined} {...buttonState(noEdit, "unavailable")} onClick={(e) => void copyHere(e.currentTarget, spots[0])}><Sign of="copy" />주소 복사</button>);
  return <>
    <div className={styles.told}>
      <header data-shape={lies[0]?.form.shape}>
        {lies.length > 0 && <strong><Kinds lies={lies} big /></strong>}
        <b>{i === 0 ? "가장 최근 백업" : `${i + 1}번째 백업`}</b>
        {done && <time>{done}</time>}
      </header>
      <dl>
        {spots.map((s) => <Fragment key={s.id}><dt>{many ? s.title : "위치"}</dt><dd className={styles.at}><Mark drive={s.drive ?? (many ? undefined : drive)} size={15} />{s.word}</dd></Fragment>)}
        {name && <><dt>{file ? "파일 이름" : "폴더 이름"}</dt><dd>{calledIn(name, lies)}</dd></>}
        {size !== undefined && <><dt>{file ? "파일 크기" : "폴더 크기"}</dt><dd>{bytes(size)}</dd></>}
        {durationMs > 0 && <><dt>걸린 시간</dt><dd>{took(durationMs)}</dd></>}
      </dl>
      <footer>
        <div className={styles.buttons}>
          {main ? paths[0] : paths}
          {main && <button type="button" {...buttonState(noFetch, "unavailable")} onClick={(e) => void download(e.currentTarget, job, main, false)}><Sign of="down" />내려받기</button>}
        </div>
        {main && paths.length > 1 && <div className={styles.buttons}>{paths.slice(1)}</div>}
        <div className={styles.buttons}>{transfers}</div>
        {allowDelete && main && <div ref={frame} className={styles.buttons}><button type="button" aria-haspopup="dialog" aria-expanded={!!sure} {...buttonState(noDrop, ((busy || waiting) && may("delete") && allowDelete && !!main) ? "busy" : "unavailable")} onClick={() => confirm(main)}><Sign of="remove" />백업 파일 삭제</button></div>}
      </footer>
    </div>
    {sure && main === sure.main && <DisksDrop frame={frame} egg={{ main, blocked: noDrop }} file={sure.places.find((p) => !p.file.no)?.file ?? sure.places[0].file}
      at={sure.places} type={job.type} card={nameOf(job)} on={job.pc ?? ""}
      onClose={() => setSure(undefined)} onDone={(place) => { setSure(undefined); onDeleted(main, place); }} />}
  </>;
}

// The backups that are kept, as eggs, the newest first: one for each, wherever it was saved. Its marks say where; a press tells the rest.
export default function Eggs({ job }: { job: JobView }) {
  const [carried, setCarried] = useState<{ egg: Egg; way: Way } | null>(null);
  const [revision, refresh] = useState(0);
  const [picked, pick] = useState<{ i: number; at: string; stamp?: string } | null>(null); // at: the place it is shown under in the popup; empty on the card
  const [all, setAll] = useState(false); // every one of them, in a popup
  const [asked, setAsked] = useState(""); // the place whose line it was opened from
  const [ticked, setTicked] = useState<string[]>([]); // to be copied, by their names
  const [now] = useState(Date.now);
  const frame = useRef<HTMLDivElement>(null);
  const [log, setLog] = useLog(job, picked !== null || all);
  const newest = job.log[0]?.at;
  const places = placesOf(job), many = places.length > 1;
  const counts = places.map(({ id }) => countAt(job, id)).filter((n) => n !== null);
  const count = counts.length ? Math.max(...counts) : null;
  const showRow = useEggRow(count);

  useEffect(() => {
    const show = (e: Event) => { const { job: of, id } = (e as CustomEvent<{ job: string; id: string }>).detail; if (of === job.id) { pick(null); setAsked(id); setAll(true); } };
    window.addEventListener(SHOW, show);
    return () => window.removeEventListener(SHOW, show);
  }, [job.id]);
  // Once the popup is open, and again when the older ones of the places above it have come in.
  const known = log.length;
  useEffect(() => { if (all && asked) frame.current?.querySelector("[data-asked]")?.scrollIntoView({ block: "start" }); }, [all, asked, known]);

  const laid = `${count} ${job.keep} ${job.draft} ${newest}`;
  useNowAndThen(() => frame.current?.getElementsByClassName(styles.egg), "stir", (i) => ({ first: 3000 + i * 3600, every: 18000, lasts: 720 }), laid);
  useNowAndThen(() => frame.current?.getElementsByClassName(styles.fresh), "blink", () => ({ first: 1400, every: 9000, lasts: 3600 }), laid);
  const carry = carried && <Carry {...carried} live={job} onClose={() => setCarried(null)} onDone={() => {
    refresh((n) => n + 1);
    if (carried.way === "move") void ask<{ log: LogEntry[] }>(`/api/jobs/${job.id}/log`).then(({ log }) => { if (log) setLog(() => log); }).catch(() => { /* The next press asks again. */ });
  }} />;
  if (count === null || job.draft) return carry;
  const sync = job.method === "sync";
  const eggs = Math.min(mostOf(job), count);
  if (!eggs && (!showRow || count)) return carry;
  const ones = made(job, log), copiesByName = copyMarks(job);
  const fresh = ones[0] && now - Date.parse(ones[0].at) - ones[0].durationMs < DAY; // the newest one is marked for a day
  const kept = places.map(({ id }) => keptAt(job, log, id));
  const total = sumText({ sum: kept.reduce((n, one) => n + one.sum, 0), exact: kept.every((one) => one.exact) });
  const having = (e?: LogEntry, at = "") => (many && !sync && (e || at) ? places.filter(({ id }) => (e ? calledAt(e, id) : id === at)) : places);
  const shapesOf = (e: LogEntry, at = "") => (at ? places.filter(({ id }) => id === at) : having(e)).map((place) => formAt(job, e, place).shape);
  // A move can put another backup into the same numbered slot.
  const selected = picked?.stamp ? ones.findIndex((entry) => entry.at === picked.stamp) : picked?.i;
  const isPicked = (i: number, at: string) => selected === i && picked?.at === at;
  const press = (i: number, at: string) => pick({ i, at, stamp: ones[i]?.at });
  const wordOf = ({ dest, drive }: Place) => (drive ? cloudName(drive) : dest);
  const tell = (i: number, at: string) => {
    const one = ones[i];
    const name = one && (sync ? "동기화" : fileOf(one.message));
    // The backup itself, where it lies.
    const spots = having(one, at).map((place) => {
      const called = one && !sync ? calledAt(one, place.id) : undefined, { dest, drive } = place;
      const web = drive?.folder.startsWith("https://") ? drive.folder : "";
      return { id: place.id, ...(one && { form: formAt(job, one, place) }), drive, title: titleOf(job, place.id), word: wordOf(place), called, web, dest, at: web || (drive ? [drive.folder, called].filter(Boolean).join("/") : called ? `${dest.replace(/[\\/]$/, "")}${systemOf(job) === "windows" ? "\\" : "/"}${called}` : dest) };
    });
    return (
      <EggDetails key={name} job={job} i={i} many={many} spots={spots}
        drive={spots[0]?.id ? places.find(({ id }) => id === spots[0].id)?.drive : job.drive}
        name={name} main={sync ? undefined : name} size={one?.size} at={one?.at} durationMs={one?.durationMs}
        transfers={!sync && one && name && <Transfers key={`${job.pc} ${job.id} ${one.at} ${name}`} job={job} entry={one}
          revision={revision} onCarry={(egg, way) => setCarried({ egg, way })} />}
        onDeleted={(removed, place) => {
          if (place) void ask<{ log: LogEntry[] }>(`/api/jobs/${job.id}/log`).then(({ log }) => { if (log) setLog(() => log); }).catch(() => { /* the next press asks again */ });
          else setLog((all) => all.map((e) => (fileOf(e.message) === removed ? { ...e, gone: true } : e)));
          pick(null);
        }} />
    );
  };

  const identity = (i: number) => ones[i]?.at ?? `slot-${i}`;
  const visible = Array.from({ length: Math.min(MOST, eggs) }, (_, i) => i);
  // `at`: under that place, so only its mark is in it.
  const egg = (i: number, at = "", extra = copiesByName.get(fileOf(ones[i]?.message ?? "") ?? "") ?? []) => (
    <svg key={identity(i)} data-backup={at ? undefined : identity(i)} viewBox="0 0 36 40" width="45" height="50">
      <g className={styles.place} transform="translate(18 21)" role="button" tabIndex={0} aria-expanded={isPicked(i, at)} aria-label={`백업 알 ${i + 1}`} aria-description={extra.map((s) => s.title).join(", ") || undefined}
        onClick={() => press(i, at)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); press(i, at); } }}>
        <EggTarget />
        {/* A new key for a new backup: it is laid again. */}
        <g key={ones[i]?.at ?? "egg"} className={styles.egg} style={{ "--i": Math.min(i, 12) } as CSSProperties}>
          <Shell of={ones[i] ? shapesOf(ones[i], at) : undefined} />
          <Marks places={at ? places.filter(({ id }) => id === at) : [...having(ones[i]), ...extra]} />
          {ones[i]?.size !== undefined && <text className={styles.size} x="-1" y="10">{brief(ones[i].size)}</text>}
          <EggNumber id={identity(i)} nth={i + 1} x={13} y={14} />
        </g>
        {i === 0 && fresh && <g key={`new ${ones[0].at}`} className={styles.fresh}><rect x="-15" y="-21" width="22" height="10" rx="5" /><text x="-4" y="-13.4">NEW</text></g>}
        <path key={`flash ${ones[i]?.at}`} className={styles.flash} style={{ "--i": Math.min(i, 12) } as CSSProperties} d="M0-24V-31M12-19 17-24M17-6H24M-12-19-17-24M-17-6H-24" />
        <path className={styles.spark} style={{ "--i": Math.min(i, 12) } as CSSProperties} d="M11-19l1.3 3.2 3.2 1.3-3.2 1.3L11-10l-1.3-3.2-3.2-1.3 3.2-1.3z" />
      </g>
    </svg>
  );
  // Under each place what is there, the newest first. A backup has the same number wherever it is. One that is there but not in the log comes last.
  const groups = places.map((place, n) => {
    const its = Math.min(mostOf(job), kept[n].count ?? 0), known = made(job, log, many ? place.id : undefined).slice(0, its).map((e) => ones.indexOf(e));
    return { place, kept: kept[n], list: [...known, ...Array.from({ length: its - known.length }, (_, k) => ones.length + k)] };
  });
  const names = ones.filter((_, i) => groups.some(({ list }) => list.includes(i))).flatMap((e) => fileOf(e.message) ?? []), taken = names.filter((name) => ticked.includes(name));
  const tick = (i: number) => {
    const name = ones[i] && fileOf(ones[i].message);
    return copies && name && <input type="checkbox" aria-label={`복사할 백업 ${i + 1}`} checked={ticked.includes(name)} onChange={(e) => setTicked(e.target.checked ? [...ticked, name] : ticked.filter((one) => one !== name))} />;
  };
  const copies = !sync && may("edit");
  const bubble = picked && selected !== undefined && selected >= 0 && (all
    ? groups.some(({ place, list }) => place.id === picked.at && list.includes(selected))
    : selected < Math.min(MOST, eggs)) && <Bubble followSize key={`${picked.at} ${selected}`} frame={frame} onClose={() => pick(null)}>{tell(selected, picked.at)}</Bubble>;

  return (
    <div className={styles.eggs} ref={all ? undefined : frame}>
      <b className={styles.label}>{"백업 파일"}{job.keep > 0 && !sync && <small>{count ? `${count} / ${job.keep}개` : `최대 ${job.keep}개`}</small>}<small className={styles.total} title={many ? "모든 저장 위치의 합계" : undefined}>{total || "\u00a0"}</small></b>
      <EggFlow className={styles.few} ids={visible.map(identity)}>{visible.map(i => egg(i))}</EggFlow>
      {eggs > MOST && <button type="button" className={styles.every} aria-haspopup="dialog" onClick={() => { pick(null); setAsked(""); setAll(true); }}>모두 보기</button>}
      {carry}
      {!all && bubble}
      {all && (
        <Popup broad title={`${nameOf(job)} 백업 파일`} sign="log" onClose={() => { pick(null); setAll(false); }}>
          {many && <p className={styles.sum}><b>{`저장 위치 ${places.length}곳`}</b>{total}</p>}
          <CopyLocations job={job} revision={revision}>
          <div className={styles.places} ref={frame}>
            {groups.map(({ place: { id, dest, drive }, kept: its, list }) => (
              <section key={id} aria-label={titleOf(job, id)} data-asked={id === asked || undefined}>
                <header>
                  <Mark drive={drive} size={22} />
                  <h3>{titleOf(job, id)}<small>{drive ? cloudName(drive) : "폴더"}</small></h3>
                  <p className={styles.sum}><b>{its.count === null ? "\u00a0" : `${its.count} / ${job.keep}개`}</b>{sumText(its)}</p>
                  {(!drive || drive.s3) && <p className={styles.at}>{drive ? drive.folder : dest}</p>}
                </header>
                <EggFlow className={styles.all} ids={list.map(identity)}>{list.map((i) => <figure key={identity(i)} data-backup={identity(i)}>{egg(i, id)}<figcaption>{tick(i)}{ones[i] ? time(ones[i].at) : "\u00a0"}<CopySign entry={ones[i]} /></figcaption></figure>)}</EggFlow>
              </section>
            ))}
            {bubble}
          </div>
          </CopyLocations>
          {copies && <Copies job={job} source={(name) => {
            const i = ones.findIndex((e) => fileOf(e.message) === name);
            const from = groups.find(({ list }) => list.includes(i))?.place.id ?? "";
            return { from, name: ones[i]?.names?.[from] ?? name };
          }} names={taken} all={names.length > 0 && taken.length === names.length} onAll={(on) => setTicked(on ? names : [])} />}
        </Popup>
      )}
    </div>
  );
}
