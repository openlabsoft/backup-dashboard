import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { FILE_KINDS } from "@/lib/file-kind";
import { cloudName } from "@/lib/steps";
import type { FileKind, JobView, PcView } from "@/lib/types";
import { language } from "@/i18n";
import { ask } from "./ask";
import base from "./Backups.module.css";
import { check } from "./check";
import Copies from "./Copies";
import { copy, paste } from "./copy";
import DisksDrop from "./DisksDrop";
import { Broken, Marks, Shell, Tiny } from "./Egg";
import shell from "./Eggs.module.css";
import { type Egg, OLD, type Shelf, type Spot, useFiles } from "./files-of";
import styles from "./Files.module.css";
import Fold from "./Fold";
import { brief, bytes, time } from "./format";
import Icon, { Sign } from "./Icon";
import { nameOf, TYPE_NAME } from "./kinds";
import Mark from "./Mark";
import { at as via, may, opens, systemOf } from "./me";
import Popup from "./Popup";
import { still, TIME } from "./slide";
import Steady from "./Steady";

const NONE = "\u00a0";
const VIEWS = [["cards", "백업 카드별 보기", "cards"], ["files", "파일별 보기", "egg"], ["pcs", "PC별 보기", "pc"]] as const;
type View = (typeof VIEWS)[number][0];
const LINE = 12, LEAST = 4; // eggs on a shelf, at most and at least
const EACH = 50, BUTTON = 74; // px, the same as in the styles
const DAY = 24 * 60 * 60 * 1000;
const KIND = Object.fromEntries(FILE_KINDS) as Record<FileKind, string>;
const PERIODS: [string, string, (days: number) => boolean][] = [["", "전체 기간", () => true], ["7", "최근 7일", (d) => d <= 7], ["30", "최근 30일", (d) => d <= 30], ["old", `${OLD}일 지남`, (d) => d > OLD]];
const n = (many: number) => many.toLocaleString(language);
const DRILL = { ok: "성공", failed: "실패", skipped: "건너뜀" };

const isFile = (egg: Egg) => !egg.fails;
const sumOf = (eggs: Egg[]) => eggs.reduce((all, egg) => all + egg.spots.reduce((sum, s) => sum + (s.file.bytes ?? 0), 0), 0);
const sizeOf = (egg: Egg) => egg.size ?? undefined;
const whole = (s: Spot, job: JobView) => (s.drive ? [s.dir, s.file.name].filter(Boolean).join("/") : `${s.dir.replace(/[\\/]$/, "")}${systemOf(job) === "windows" ? "\\" : "/"}${s.file.name}`);
// One of each for all eggs: to make them takes far longer than to use them.
const made = new Map<string, Intl.DateTimeFormat>();
const formOf = (name: string, how: Intl.DateTimeFormatOptions) => { let form = made.get(name); if (!form) made.set(name, form = new Intl.DateTimeFormat(language, how)); return form; };
const short = (at: string) => formOf("short", { month: "numeric", day: "numeric" }).format(new Date(at)).replace(/\. (\d+)\.$/, ".$1");
const long = (at: string) => formOf("long", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(at));
const texts = new WeakMap<Egg, string>();
const wordsOf = (egg: Egg, pc: string) => { let text = texts.get(egg); if (text === undefined) texts.set(egg, text = allOf(egg, pc)); return text; };
const allOf = ({ job, at, name, spots, kinds }: Egg, pc: string) => {
  const d = at ? new Date(at) : undefined, two = (i: number) => String(i).padStart(2, "0");
  return [name, ...spots.flatMap((s) => [s.file.name, s.name]), job.name, TYPE_NAME[job.type], job.type, pc, ...kinds.map((k) => KIND[k]), ...(d ? [long(at!), `${d.getMonth() + 1}월 ${d.getDate()}일`, `${d.getMonth() + 1}.${d.getDate()}`, `${d.getMonth() + 1}/${d.getDate()}`, `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`] : [])].join(" ").normalize("NFC").toLowerCase();
};

function OneEgg({ egg, wide, big, picked, onPick }: { egg: Egg; wide: number; big?: boolean; picked?: boolean; onPick?: () => void }) {
  const { fails, drill, nth, fresh } = egg, size = sizeOf(egg);
  const text = [nameOf(egg.job), fails ? "실패" : egg.name, egg.at && long(egg.at)].filter(Boolean).join(" · ");
  return (
    <svg className={styles.egg} viewBox="0 0 36 40" width={wide} height={wide / 0.9} data-picked={picked || undefined} aria-hidden={big || undefined}>
      <g className={`${shell.place} ${styles.place}`} transform="translate(18 21)" {...(onPick && { role: "button", tabIndex: 0, "aria-expanded": !!picked, "aria-label": text, onClick: onPick, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(); } } })}>
        <g className={big ? shell.egg : styles.body}>
          {fails ? <Broken /> : <><Shell kinds={egg.kinds} old={egg.old} /><Marks places={egg.spots} />{size !== undefined && <text className={shell.size} x="-1" y="10">{brief(size)}</text>}</>}
        </g>
        {drill && drill !== "skipped" && <g className={styles.drill} data-r={drill}><circle cx="-12" cy="17" r="4.8" /><path d={drill === "ok" ? "M-14.2 17.2l1.6 1.6 2.9-3.3" : "M-13.8 15.2l3.6 3.6M-10.2 15.2l-3.6 3.6"} /></g>}
        {(nth > 0 || fails! > 1) && <g data-bad={!!fails || undefined} className={styles.nth}><circle className={shell.dot} cx="14" cy="16" r={4 + String(nth || fails).length * 1.5} /><text className={shell.number} x="14" y="19">{nth || fails}</text></g>}
        {fresh && !big && <g><rect className={styles.new} x="-15" y="-21" width="22" height="10" rx="5" /><text className={styles.newer} x="-4" y="-13.4">NEW</text></g>}
      </g>
    </svg>
  );
}

function Who({ job, onShow }: { job: JobView; onShow?: () => void }) {
  const name = <><i><Icon type={job.type} /></i><b>{nameOf(job)}</b></>;
  if (!onShow) return <h3 className={styles.who} data-kind={job.type}>{name}</h3>;
  return <button type="button" className={styles.who} title={`${nameOf(job)} · 백업 카드로 이동`} data-kind={job.type} onClick={onShow}>{name}</button>;
}

// The picked one, large, with all there is to do with it. It keeps its size whatever is picked, and stays in sight where there is room for it.
function Stage({ egg, listed, live, pc, names, onLog, onDrill, onGone }: { egg: Egg; listed: boolean; live?: JobView; pc?: string; names: string[]; onLog: (job: JobView) => void; onDrill: (job: JobView, at: string) => void; onGone: () => void }) {
  const [said, setSaid] = useState("");
  const [popup, setPopup] = useState<"" | "copy" | "drop">("");
  const [all, setAll] = useState(false); // every file of the card is to be copied
  const { spots, fails, main } = egg, job = live ?? egg.job, kept = spots.filter((s) => !s.copy), sync = egg.kinds[0] === "sync";
  const web = (s: Spot) => (s.drive?.folder.startsWith("https://") ? s.drive.folder : "");
  const canOpen = (s: Spot) => !s.drive && opens(job) && may("edit");
  const open = async (s: Spot) => {
    if (web(s)) return void window.open(web(s), "_blank", "noopener,noreferrer");
    if (!canOpen(s)) return setSaid((await copy(whole(s, job))) ? paste(job) : "주소를 복사하지 못함");
    setSaid((await check({ value: whole(s, job), use: s.file.name.endsWith(".zip") ? "file" : "save", open: true, job: job.id })).text);
  };
  const fetchIt = async () => {
    setSaid("내려받기 준비 중");
    try {
      const { pass } = await ask<{ pass: string }>(`/api/jobs/${job.id}/download`, "POST", { name: main });
      location.assign(via(job.pc, `/api/jobs/download/${pass}`)); // the browser saves it, and this page stays
      setSaid("내려받기 시작. 진행은 브라우저에 표시");
    } catch (e) {
      setSaid((e as Error).message);
    }
  };
  const first = spots.find((s) => web(s) || canOpen(s)), busy = job.status === "running" || job.status === "queued";
  const free = spots.filter((s) => !s.file.no), stays = free.length ? undefined : spots[0]?.file.no;
  const lacks = "권한 없음";
  // Why something cannot be done with this one; nothing when it can.
  const not = {
    open: first ? "" : "대시보드가 켜진 PC의 화면에서만 가능",
    fetch: !may("admin") ? lacks : sync ? "동기화 백업은 내려받기 없음" : !main || !kept.length ? "백업 기록으로 확인할 수 없음" : "",
    copy: !may("edit") ? lacks : sync ? "동기화 백업은 복사 없음" : !main || !kept.length ? "백업 기록으로 확인할 수 없음" : "",
    drill: !may("edit") ? lacks : sync ? "동기화 백업은 훈련 없음" : !main || !kept.length || !egg.at ? "백업 기록으로 확인할 수 없음" : "",
    drop: !may("delete") ? lacks : stays ?? (busy ? "백업 중에는 백업 파일 삭제 불가" : ""),
  };
  const facts: [string, React.ReactNode, string?][] = fails
    ? [["백업 날짜", egg.at && time(egg.at)], ["실패 이유", <em key="why">{egg.why!.map((text) => <span key={text}>{text}</span>)}</em>], ["실패 횟수", `${n(fails)}번`]]
    : [
      ["파일 이름", egg.name, egg.name],
      ["백업 날짜", egg.at && time(egg.at)],
      ["용량", egg.size === null || egg.size === undefined ? "" : bytes(egg.size)],
      ["파일 종류", egg.kinds.map((k) => <span key={k}><Tiny kind={k} />{KIND[k]}</span>)],
      ["저장 위치", spots.map((s) => <button key={s.id} type="button" title={`${whole(s, job)} · ${web(s) || canOpen(s) ? "열기" : "주소 복사"}`} onClick={() => void open(s)}><Mark drive={s.drive} size={14} /><span>{s.name}</span>{s.copy && <small>복사본</small>}</button>)],
      ["복원 훈련", egg.drill && <em key="drill" data-r={egg.drill}>{DRILL[egg.drill]}</em>],
    ];
  return (
    <section className={styles.stage} data-kind={job.type} aria-label={listed ? [pc, nameOf(job), egg.name].filter(Boolean).join(" · ") : "고른 백업 파일"}>
      <div className={styles.hero}><OneEgg key={egg.id} egg={egg} wide={150} big /></div>
      <div className={styles.about}>
        <header><Who job={job} />{pc && <small>{pc}</small>}<strong>{fails ? "실패한 백업" : egg.nth === 1 ? "가장 최근 백업" : `${egg.nth}번째로 최근 백업`}</strong></header>
        <dl data-few={!!fails || undefined}>{facts.map(([name, value, title]) => <div key={name}><dt>{name}</dt><dd title={title}>{value || NONE}</dd></div>)}</dl>
      </div>
      <div className={styles.acts}>
        {fails ? <button type="button" className={base.primary} onClick={() => onLog(job)}><Sign of="log" />백업 기록 보기</button> : <>
          <button type="button" className={base.primary} disabled={!!not.open} title={not.open} onClick={() => first && void open(first)}><Sign of="folder" />저장된 곳 열기</button>
          <button type="button" disabled={!!not.fetch} title={not.fetch} onClick={() => void fetchIt()}><Sign of="down" />내려받기</button>
          <button type="button" disabled={!!not.copy} title={not.copy} onClick={() => { setAll(false); setPopup("copy"); }}><Sign of="copy" />파일 복사</button>
          <button type="button" disabled={!!not.drill} title={not.drill} onClick={() => onDrill(job, egg.at!)}><Sign of="restore" />복원 훈련</button>
          <button type="button" className={styles.drop} disabled={!!not.drop} title={not.drop} onClick={() => setPopup("drop")}><Sign of="remove" />삭제</button>
        </>}
        <p role="status">{said || (fails ? NONE : not.drop) || NONE}</p>
      </div>
      {popup === "copy" && main && <Popup kept title={`${nameOf(job)} 백업 파일 복사`} sign="copy" onClose={() => setPopup("")}><p className={styles.what}><Tiny kind={egg.kinds[0]} />{all ? `백업 파일 ${n(names.length)}개` : egg.name}</p><Copies job={job} names={all ? names : [main]} all={all} onAll={setAll} /></Popup>}
      {popup === "drop" && free[0] && <DisksDrop file={(free.find((s) => !s.copy) ?? free[0]).file} at={spots.length > 1 ? spots.map((s) => ({ file: s.file, name: s.copy ? `${s.name} (복사본)` : s.name })) : undefined} spot={spots[0].spot} type={job.type} card={[nameOf(job), pc].filter(Boolean).join(" · ")} on={job.pc ?? ""} onDone={onGone} onClose={() => setPopup("")} />}
    </section>
  );
}

// The eggs of one card stand on a shelf, the newest first. What does not fit is on more shelves below, which are folded away.
const Row = memo(function Row({ shelf: { job, problem }, eggs, line, pc, away, picked, open, onOpen, onPick, onShow }: { shelf: Shelf; eggs: Egg[]; line: number; pc?: string; away: boolean; picked?: string; open: boolean; onOpen: (id: string) => void; onPick: (egg: Egg) => void; onShow: (job: JobView) => void }) {
  const files = eggs.filter(isFile), more = eggs.length - line, rest = Array.from({ length: Math.max(0, Math.ceil(more / line)) }, (_, i) => eggs.slice(line * (i + 1), line * (i + 2)));
  const board = (its: Egg[]) => <div className={styles.board}>{its.map((egg) => <figure key={egg.id} data-bad={!!egg.fails || undefined}><OneEgg egg={egg} wide={44} picked={egg.id === picked} onPick={() => onPick(egg)} /><figcaption>{egg.at ? short(egg.at) : NONE}</figcaption></figure>)}</div>;
  return (
    <li className={styles.shelf} data-away={away || undefined}>
      <div className={styles.first}>
        <div className={styles.name}><Who job={job} onShow={() => onShow(job)} /><p>{pc && <span>{pc}</span>}<b>{`${n(files.length)}개`}</b><span>{files.length ? bytes(sumOf(files)) : NONE}</span></p>{problem && <p className={styles.problem} title={problem}>{problem}</p>}</div>
        {board(eggs.slice(0, line))}
        {more > 0 && <button type="button" className={styles.more} aria-expanded={open} aria-label={open ? "접기" : `${n(more)}개 더 보기`} onClick={() => onOpen(job.id)}><Steady of={[`+${n(more)}개`, "접기"]} now={open ? "접기" : `+${n(more)}개`} /></button>}
      </div>
      <Fold open={open && more > 0} lazy><div className={styles.rest}>{rest.map((its) => <div key={its[0].id}>{board(its)}</div>)}</div></Fold>
    </li>
  );
});

// How many eggs stand next to each other: as many as fit, twelve at most.
function Shelves({ children }: { children: (line: number) => React.ReactNode }) {
  const frame = useRef<HTMLUListElement>(null);
  const [line, setLine] = useState(LINE);
  useEffect(() => {
    const at = frame.current!;
    const seen = new ResizeObserver(() => { const board = parseFloat(getComputedStyle(at).getPropertyValue("--name")) || 0; setLine(Math.max(LEAST, Math.min(LINE, Math.floor((at.clientWidth - 36 - board - BUTTON) / EACH)))); });
    seen.observe(at);
    return () => seen.disconnect();
  }, []);
  return <ul className={styles.shelves} ref={frame}>{children(line)}</ul>;
}

// Every backup file as an egg: a shelf for each backup card.
export default function Files({ filtering, filterPane, list, jobs, pcOf, onShow, onLog, onDrill, label }: { filtering: boolean; filterPane: (bar: React.ReactNode) => React.ReactNode; list: PcView[]; jobs: JobView[]; pcOf?: (job: { pc?: string }) => string; onShow: (job: JobView) => void; onLog: (job: JobView) => void; onDrill: (job: JobView, at: string) => void; label: string }) {
  const { shelves, loaded, problems, again } = useFiles(list, jobs);
  const [picked, setPicked] = useState("");
  const [typed, setTyped] = useState(""), [where, setWhere] = useState(""), [period, setPeriod] = useState("");
  useEffect(() => {
    if (filtering) return;
    // Clear the filters after the closing animation, as on the backup cards.
    const timer = setTimeout(() => { setTyped(""); setWhere(""); setPeriod(""); }, TIME);
    return () => clearTimeout(timer);
  }, [filtering]);
  const [open, setOpen] = useState<string[]>([]);
  const [now] = useState(Date.now);
  const top = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("cards");
  const several = !!pcOf, looked = useDeferredValue(typed), words = looked.normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean);
  const placeOf = (job: JobView, s: Spot) => (s.drive ? s.spot.id : `${job.pc ?? ""} ${s.spot.id}`);
  const placed = [...new Map(shelves.flatMap(({ job, eggs }) => eggs.flatMap((egg) => egg.spots.map((s) => [placeOf(job, s), s.drive ? [cloudName(s.spot.cloud), s.spot.about].filter(Boolean).join(" · ") : [s.spot.name, pcOf?.(job)].filter(Boolean).join(" · ")] as const))))].sort((a, b) => a[1].localeCompare(b[1]));
  const place = several && placed.some(([id]) => id === where) ? where : "", within = PERIODS.find(([id]) => several && id === period) ?? PERIODS[0];
  const showCount = typed === looked && words.length > 0;
  const looks = words.length > 0 || !!place || !!within[0];
  const wanted = words.join(" ");
  const rows = useMemo(() => {
    const isIt = (egg: Egg) => {
      if (within[0] && !(egg.at && within[2]((now - Date.parse(egg.at)) / DAY))) return false;
      if (place && !egg.spots.some((s) => placeOf(egg.job, s) === place)) return false;
      if (!wanted) return true;
      const text = wordsOf(egg, pcOf?.(egg.job) ?? "");
      return wanted.split(" ").every((word) => text.includes(word));
    };
    return shelves.map((shelf) => ({ shelf, eggs: looks ? shelf.eggs.filter(isIt) : shelf.eggs })).filter(({ eggs }) => !looks || eggs.length);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the names of the PCs come with their shelves
  }, [shelves, wanted, place, within, looks, now]);
  const files = shelves.flatMap((shelf) => shelf.eggs.filter(isFile));
  const matches = rows.flatMap((row) => row.eggs), results = matches.filter(isFile);
  const newest = (eggs: Egg[]) => eggs.reduce<Egg | undefined>((best, egg) => (egg.at && egg.at > (best?.at ?? "") ? egg : best), undefined);
  const egg = matches.find((one) => one.id === picked) ?? newest(results) ?? newest(matches);
  const online = new Set(list.filter((p) => p.online).map((p) => p.id));
  const pick = useCallback((one: Egg) => { setPicked(one.id); top.current?.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" }); }, []);
  const turn = useCallback((id: string) => setOpen((ids) => (ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id])), []);
  const showing = useRef(onShow);
  useEffect(() => { showing.current = onShow; });
  const show = useCallback((job: JobView) => showing.current(job), []);
  // Copying all files still uses the entire backup card, regardless of the active filters.
  const live = new Map(jobs.map((job) => [job.id, job]));
  const names = new Map(shelves.map(({ job, eggs }) => [job.id, eggs.filter((one) => one.main && one.spots.some((s) => !s.copy)).map((one) => one.main!)]));
  const detail = (one: Egg) => (
    <Stage key={one.id} egg={one} listed={view === "files"} live={live.get(one.job.id)} pc={pcOf?.(one.job)} names={names.get(one.job.id) ?? []}
      onLog={onLog} onDrill={onDrill} onGone={() => { setPicked((id) => id === one.id ? "" : id); again(); }} />
  );
  const byPc = view === "pcs" ? Map.groupBy(rows, ({ shelf }) => shelf.job.pc ?? "") : undefined;
  const timeline = (group: typeof rows) => (
    <Shelves>{(line) => group.map(({ shelf, eggs }) => (
      <Row key={shelf.job.id} shelf={shelf} eggs={eggs} line={line} pc={byPc ? undefined : pcOf?.(shelf.job)} away={!online.has(shelf.job.pc ?? "")}
        picked={egg?.job.id === shelf.job.id ? egg.id : undefined} open={open.includes(shelf.job.id)} onOpen={turn} onPick={pick} onShow={show} />
    ))}</Shelves>
  );
  const measuring = files.some((one) => one.spots.some((s) => s.file.bytes === null)), last = newest(files);
  return (
    <section className={styles.files} aria-label={label} aria-busy={!loaded}>
      <div role="group" aria-label="보기 방식" className={`${base.tabs} ${styles.views}`}>
        {VIEWS.map(([id, title, sign]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}><Sign of={sign} />{title}</button>)}
      </div>
      {filterPane(
        <div className={styles.tools}>
          <label data-looks={showCount || undefined}><Sign of="search" /><input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="파일 이름, 백업 이름, 날짜 찾기" aria-label="백업 파일 찾기" autoComplete="off" spellCheck={false} /><span role="status">{showCount ? `${n(results.length)}개 찾음` : NONE}</span></label>
          {several && <select className={base.choose} aria-label="저장 위치" value={place} onChange={(e) => setWhere(e.target.value)}><option value="">전체 저장 위치</option>{placed.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
          {several && <select className={base.choose} aria-label="기간" value={within[0]} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
        </div>
      )}
      <section className={styles.sums} aria-labelledby="files-summary">
        <svg viewBox="-22 -20 44 34" width="92" height="71" aria-hidden="true">{[[-9.6, -1.4, -10], [9.6, -1.4, 10], [0, 2.2, 0]].map(([x, y, lean], i) => <g key={x} transform={`translate(${x} ${y}) rotate(${lean}) scale(0.72)`}><Shell kinds={[(["dump", "folder", "zip"] as const)[i]]} /></g>)}</svg>
        <div>
          <h3 id="files-summary">전체 요약</h3>
          <p><small>백업 파일 총</small><b>{loaded ? `${n(files.length)}개` : NONE}</b>{loaded && <span>· {measuring ? "용량 재는 중" : bytes(sumOf(files))}</span>}</p>
        </div>
        <dl>
          <div><dt>총 백업 카드</dt><dd>{`${n(shelves.length)}개`}</dd></div>
          <div><dt>총 저장 위치 수</dt><dd>{loaded ? `${n(placed.length)}곳` : NONE}</dd></div>
          <div><dt>가장 최근 백업</dt><dd>{last?.at ? time(last.at) : NONE}</dd></div>
        </dl>
      </section>
      {problems.map((text) => <p key={text} className={styles.wrong} role="alert">{text}</p>)}
      {loaded && !(view === "files" ? results : matches).length && <p className={base.empty} role="status">{looks ? "검색 결과 없음" : "백업 파일 없음"}</p>}
      {view === "files" ? (
        <div className={styles.stack}>{results.toSorted((a, b) => (b.at ?? "").localeCompare(a.at ?? "")).map(detail)}</div>
      ) : <>
        {egg && <div className={styles.top} ref={top}>{detail(egg)}</div>}
        {byPc ? list.map((pc) => {
          const group = byPc.get(pc.id);
          return group && <section className={styles.group} key={pc.id}>
            <h3><Sign of="pc" />{pc.name || "이 PC"}</h3>
            {timeline(group)}
          </section>;
        }) : rows.length > 0 && timeline(rows)}
      </>}
    </section>
  );
}
