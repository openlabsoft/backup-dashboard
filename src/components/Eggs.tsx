import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { JobView, LogEntry } from "@/lib/types";
import { FIRST_PLACE, only, type Place, placesOf } from "@/lib/places";
import { cloudName, fileOf } from "@/lib/steps";
import { ask } from "./ask";
import Bubble from "./Bubble";
import { check } from "./check";
import { copy, paste } from "./copy";
import { brief, bytes, time, took } from "./format";
import { Sign } from "./Icon";
import Mark from "./Mark";
import { at as via, may, opens, systemOf, to } from "./me";
import styles from "./Eggs.module.css";
import Steady from "./Steady";
import { useNowAndThen } from "./now-and-then";

const MOST = 5; // eggs
const DAY = 24 * 60 * 60 * 1000;
const EGG = "M0-17C9-17 13-3.5 13 4A13 12.5 0 0 1-13 4C-13-3.5-9-17 0-17Z";

// The backups that were made, the newest first. A run that found nothing changed made no new one, so only those with a name count.
// Each place has a name of its own for it. An older entry only knows that of the first one.
const calledAt = (e: LogEntry, id: string) => (e.names ? e.names[id] : id === FIRST_PLACE ? fileOf(e.message) : undefined);
const made = (job: JobView, log: LogEntry[], id: string) => log.filter((e, i) => e.ok && (job.method === "sync" || (!e.gone && calledAt(e, id) && log.findIndex((o) => o.message === e.message) === i)));
const countAt = (job: JobView, id: string) => (job.counts ? job.counts[id] : id === FIRST_PLACE ? job.count : job.saved?.[id]?.count) ?? null;

// The backups that are kept, for each place they go to.
export default function Eggs({ job }: { job: JobView }) {
  const [asked, setAsked] = useState(false);
  const [log, setLog] = useState<LogEntry[]>(job.log);
  const newest = job.log[0]?.at;
  const places = placesOf(job);
  // Its last few entries come with the job. All of them are fetched when something is pressed, or when they do not tell the size of every backup.
  const whole = asked || places.some(({ id }) => made(job, job.log, id).length < (countAt(job, id) ?? 0));
  useEffect(() => {
    if (!whole) return;
    let left = false;
    ask<{ log?: LogEntry[] }>(`/api/jobs/${job.id}/log`).then((body) => { if (!left && body.log) setLog(body.log); }).catch(() => { /* the latest ones are known anyway */ });
    return () => { left = true; };
  }, [whole, job.id, newest]);
  const all = { log, onAsk: () => setAsked(true), onGone: (name: string) => setLog((l) => l.map((e) => (fileOf(e.message) === name ? { ...e, gone: true } : e))) };
  if (places.length < 2) return <Nest job={job} place={places[0]} {...all} />;
  if (job.draft) return null;
  return <div className={styles.several}>{places.map((place, i) => <Nest key={place.id} job={{ ...only(job, place), count: countAt(job, place.id) }} place={place} nth={i + 1} {...all} />)}</div>;
}

// Those at one place as eggs, the newest at the left: one for each, five at most. Its mark says where it is; a press tells the rest. `nth`: which place it is, when there are several.
function Nest({ job, place: { id }, nth, log, onAsk, onGone }: { job: JobView; place: Place; nth?: number; log: LogEntry[]; onAsk: () => void; onGone: (name: string) => void }) {
  const [picked, pick] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  const [sure, setSure] = useState<"" | "asks" | "goes">(""); // before a backup is deleted
  const [now] = useState(Date.now);
  const frame = useRef<HTMLDivElement>(null);
  const newest = job.log[0]?.at;
  const { count } = job;

  const laid = `${count} ${job.keep} ${job.draft} ${newest}`;
  useNowAndThen(() => frame.current?.getElementsByClassName(styles.egg), "stir", (i) => ({ first: 3000 + i * 3600, every: 18000, lasts: 720 }), laid);
  useNowAndThen(() => frame.current?.getElementsByClassName(styles.fresh), "blink", () => ({ first: 1400, every: 9000, lasts: 3600 }), laid);
  if ((count === null && !nth) || job.draft) return null;
  const sync = job.method === "sync";
  const most = sync ? 1 : job.keep;
  const eggs = Math.min(MOST, most, count ?? 0);
  if (!eggs && !nth) return null;
  const ones = made(job, log[0]?.at === newest ? log : [...job.log, ...log], id);
  const fresh = ones[0] && now - Date.parse(ones[0].at) - ones[0].durationMs < DAY; // the newest one is marked for a day
  const kept = ones.slice(0, Math.min(most, count ?? 0));
  const sum = kept.reduce((n, e) => n + (e.size ?? 0), 0);
  const total = `총 ${bytes(sum)}`;
  const exact = kept.length === Math.min(most, count ?? 0) && kept.every((e) => e.size !== undefined); // else the size of an older one was not written down
  const press = (i: number) => { onAsk(); setSaid(""); setSure(""); pick(picked === i ? null : i); };
  const place = job.drive ? cloudName(job.drive) : job.dest;
  const web = job.drive?.folder.startsWith("https://") ? job.drive.folder : "";
  const open = async (at: string) => setSaid((await check({ value: at, use: at.endsWith(".zip") ? "file" : "save", open: true, job: job.id })).text);
  const take = async (at: string) => setSaid((await copy(at)) ? (job.dest ? paste(job) : "주소 복사 완료") : "주소를 복사하지 못함");

  const fetchIt = async (name: string) => {
    setSaid("내려받기 준비 중");
    try {
      const { pass } = await ask<{ pass: string }>(`/api/jobs/${job.id}/download`, "POST", { name });
      location.assign(via(job.pc, `/api/jobs/download/${pass}`)); // the browser saves it, and this page stays
      setSaid("내려받기 시작. 진행은 브라우저에 표시");
    } catch (e) {
      setSaid((e as Error).message);
    }
  };
  const drop = async (name: string) => {
    setSaid("");
    setSure("goes");
    try {
      await ask(to(`/api/jobs/${job.id}/files`), "DELETE", { name });
      onGone(name);
      pick(null);
    } catch (e) {
      setSaid((e as Error).message);
    }
    setSure("");
  };

  const tell = (i: number) => {
    const one = ones[i];
    const name = one && (sync ? "동기화" : calledAt(one, id));
    const known = one && fileOf(one.message); // what the program calls it, wherever it is
    const file = !!name?.endsWith(".zip");
    // The backup itself, where it lies.
    const at = web || (job.drive ? [job.drive.folder, name].filter(Boolean).join("/") : name && !sync ? `${job.dest.replace(/[\\/]$/, "")}${systemOf(job) === "windows" ? "\\" : "/"}${name}` : job.dest);
    const done = one && time(new Date(Date.parse(one.at) + one.durationMs).toISOString());
    return (
      <div className={styles.told}>
        <header><Mark drive={job.drive} size={18} /><b>{i === 0 ? "가장 최근 백업" : `${i + 1}번째로 최근 백업`}</b></header>
        {done ? <p>{`백업 날짜: ${done}`}</p> : <p>저장되어 있음. 만든 날짜 기록은 없음</p>}
        <dl>
          <dt>위치</dt><dd>{place}</dd>
          {name && <><dt>{file ? "파일 이름" : "폴더 이름"}</dt><dd>{name}</dd></>}
          {one?.size !== undefined && <><dt>{file ? "파일 크기" : "폴더 크기"}</dt><dd>{bytes(one.size)}</dd></>}
          {one && one.durationMs > 0 && <><dt>걸린 시간</dt><dd>{took(one.durationMs)}</dd></>}
        </dl>
        <footer className={styles.ask} hidden={!sure}>
          <b>{count === 1 ? "하나뿐인 백업 파일 완전히 삭제" : "이 백업 파일 완전히 삭제"}</b>
          <p>{nth ? "모든 저장 위치에서 삭제. 되돌릴 수 없음" : "되돌릴 수 없음"}</p>
          <button type="button" disabled={sure === "goes"} onClick={() => setSure("")}>취소</button>
          <button type="button" className={styles.danger} disabled={sure === "goes"} onClick={() => drop(known!)}><Steady of={["삭제", "삭제 중"]} now={sure === "goes" ? "삭제 중" : "삭제"} /></button>
        </footer>
        <footer hidden={!!sure}>
          {web && <a href={web} target="_blank" rel="noopener noreferrer"><Sign of="open" />구글 드라이브 열기</a>}
          {job.dest && opens(job) && may("edit") && <button type="button" onClick={() => open(at)}><Sign of="folder" />저장된 곳 열기</button>}
          {at && may("edit") && <button type="button" onClick={() => take(at)}><Sign of="copy" />주소 복사</button>}
          {known && !sync && may("admin") && <button type="button" onClick={() => fetchIt(known)}><Sign of="down" />내려받기</button>}
          {known && !sync && may("delete") && <button type="button" className={styles.drop} disabled={!!job.cancel || job.status === "queued"} onClick={() => { setSaid(""); setSure("asks"); }}><Sign of="remove" />백업 파일 삭제</button>}
          {said && <span>{said}</span>}
        </footer>
      </div>
    );
  };

  return (
    <div className={`${styles.eggs} ${nth ? styles.nest : ""}`} ref={frame}>
      <b className={styles.label}>{nth ? `저장 위치 ${nth}` : "백업 파일"}{nth && <small title={place}>{job.drive ? place : "폴더"}</small>}{job.keep > 0 && job.method !== "sync" && <small>{job.count ? `${job.count} / ${job.keep}개` : `최대 ${job.keep}개`}</small>}<small className={styles.total} title={nth ? "저장 위치 1곳의 용량" : undefined}>{job.saved?.[id]?.ok === false ? <span className={styles.missed} title={job.saved[id].message}>저장 실패</span> : sum ? (exact ? total : `${total} 이상`) : "\u00a0"}</small></b>
      {eggs > 0 && <svg viewBox={`0 0 ${eggs * 36} 40`} width={eggs * 45} height="50">
        {Array.from({ length: eggs }, (_, i) => (
          <g key={i} className={styles.place} transform={`translate(${18 + i * 36} 21)`} role="button" tabIndex={0} aria-expanded={picked === i} aria-label={`백업 알 ${i + 1}`}
            onClick={() => press(i)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); press(i); } }}>
            {/* A new key for a new backup: it is laid again. */}
            <g key={ones[i]?.at ?? "egg"} className={styles.egg} style={{ "--i": i } as CSSProperties}>
              <path className={styles.shell} d={EGG} />
              <path className={styles.shine} d="M-7-5C-6-9.5-4-12-1.5-13.2" />
              <Mark drive={job.drive} size={12} x={-6} y={-9.5} />
              {ones[i]?.size !== undefined && <text className={styles.size} x="-1" y="10">{brief(ones[i].size)}</text>}
            </g>
            <circle className={styles.dot} cx="13" cy="14" r="5.5" /><text className={styles.number} x="13" y="17">{i + 1}</text>
            {i === 0 && fresh && <g key={`new ${ones[0].at}`} className={styles.fresh}><rect x="-15" y="-21" width="22" height="10" rx="5" /><text x="-4" y="-13.4">NEW</text></g>}
            <path key={`flash ${ones[i]?.at}`} className={styles.flash} style={{ "--i": i } as CSSProperties} d="M0-24V-31M12-19 17-24M17-6H24M-12-19-17-24M-17-6H-24" />
            <path className={styles.spark} style={{ "--i": i } as CSSProperties} d="M11-19l1.3 3.2 3.2 1.3-3.2 1.3L11-10l-1.3-3.2-3.2-1.3 3.2-1.3z" />
          </g>
        ))}
      </svg>}
      {picked !== null && picked < eggs && <Bubble key={picked} frame={frame} onClose={() => pick(null)}>{tell(picked)}</Bubble>}
    </div>
  );
}
