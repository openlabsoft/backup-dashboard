import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { dayOf, type LogFile, older, oldest, YEARS } from "@/lib/logs-files";
import type { PcView } from "@/lib/types";
import { ask } from "./ask";
import form from "./Backups.module.css";
import { bytes } from "./format";
import { type Entry, Lines, type Place } from "./logs-lines";
import { at } from "./me";
import Popup from "./Popup";
import styles from "./Logs.module.css";

type Info = { files: LogFile[]; years: number; today: string }; // years: 0 for good
type Where = { day: string; place: Place | null; end: boolean; size: number };
const NOWHERE: Where = { day: "", place: null, end: true, size: 0 };
const PAUSE = 400; // ms after the last letter, before it is looked for
const KEPT = (years: number) => (years ? `최근 ${years}년치만 남김` : "지우지 않음");

// The log files of a PC, line by line.
export default function Logs({ list, label }: { list: PcView[]; label: string }) {
  const [chosen, setChosen] = useState("");
  const pc = list.find((p) => p.id === chosen) ?? list[0];
  const [errors, setErrors] = useState(false);
  const [typed, setTyped] = useState("");
  const [find, setFind] = useState("");
  const [start, setStart] = useState<{ n: number; place: Place | null }>({ n: 0, place: null }); // another number reads anew, from there or from the end
  const [where, setWhere] = useState<Where>(NOWHERE);
  const [date, setDate] = useState<string | null>(null); // while it is typed
  const [open, setOpen] = useState<"keep" | "clear" | null>(null);
  const [info, setInfo] = useState<{ pc: string; is: Info } | null>(null);
  const frame = useRef<HTMLElement>(null);
  const id = pc?.id ?? "", online = !!pc?.online;
  const go = (place: Place | null) => setStart(({ n }) => ({ n: n + 1, place }));

  useEffect(() => {
    let left = false;
    if (online) ask<Info>(at(id, "/api/logs")).then((is) => { if (!left) setInfo({ pc: id, is }); }, () => { /* the lines say it */ });
    return () => { left = true; };
  }, [id, online, open, where.end, start.n]);
  // The rest of the window belongs to the lines.
  useLayoutEffect(() => {
    const at = frame.current!;
    const fit = () => at.style.setProperty("--room", `${Math.round(window.innerHeight - at.getBoundingClientRect().top - window.scrollY)}px`);
    fit();
    const seen = new ResizeObserver(fit);
    seen.observe(document.body);
    window.addEventListener("resize", fit);
    return () => { seen.disconnect(); window.removeEventListener("resize", fit); };
  }, []);
  // With everything shown again the place stays, to read what was around it.
  const want = (next: { errors: boolean; find: string }) => {
    if (next.errors === errors && next.find === find) return;
    go(!next.errors && !next.find && !where.end ? where.place : null);
    setErrors(next.errors);
    setFind(next.find);
  };
  const wanting = useRef(want);
  useEffect(() => { wanting.current = want; });
  useEffect(() => {
    const timer = setTimeout(() => wanting.current({ errors, find: typed.trim() }), PAUSE);
    return () => clearTimeout(timer);
  }, [typed, errors]);

  const is = info?.pc === id && online ? info.is : null;
  const first = is?.files[0] ? dayOf(is.files[0].name) : "", last = is?.files.length ? dayOf(is.files.at(-1)!.name) : "";
  const known = is && where.size ? where.size : null;
  return (
    <section ref={frame} className={styles.logs} aria-label={label}>
      <div className={styles.band}>
        {list.length > 1 && <select className={form.choose} aria-label="PC" value={id} onChange={(e) => { setChosen(e.target.value); setWhere(NOWHERE); go(null); }}>
          {list.map((p) => <option key={p.id} value={p.id}>{p.id ? p.name : `${p.name} (이 PC)`}</option>)}
        </select>}
        <label>날짜<input type="date" min={first} max={last} disabled={!is} value={date ?? where.day} onBlur={() => setDate(null)} onChange={(e) => {
          const day = e.target.value;
          if (!day || day < first || day > last) return setDate(day);
          setDate(null);
          setWhere({ ...where, day });
          go({ file: `${day}.log`, at: 0 });
        }} /></label>
        <label className={styles.check}><input type="checkbox" checked={errors} onChange={(e) => want({ errors: e.target.checked, find })} />오류만 보기</label>
        <input type="search" aria-label="찾기" placeholder="찾기" maxLength={200} value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button type="button" className={styles.down} disabled={where.end} onClick={() => go(null)}>맨 아래로</button>
      </div>
      <div className={`${styles.band} ${styles.room}`}>
        <span>로그 용량<b>{known === null ? "\u00a0" : bytes(known)}</b></span>
        <span className={styles.days}>기간<b>{first ? `${first} ~ ${last}` : "\u00a0"}</b></span>
        <span>보관<b>{is ? KEPT(is.years) : "\u00a0"}</b></span>
        <div><button type="button" aria-haspopup="dialog" disabled={!is} onClick={() => setOpen("keep")}>보관 설정</button><button type="button" aria-haspopup="dialog" disabled={!is} onClick={() => setOpen("clear")}>오래된 로그 지우기</button></div>
      </div>
      {online ? <View key={`${id} ${start.n}`} pc={id} errors={errors} find={find} from={start.place} onWhere={setWhere} /> : <div className={styles.box}><p className={styles.said}>PC와 연결이 끊김</p></div>}
      {open && is && <Settle what={open} pc={id} name={list.length > 1 ? pc.name : ""} is={is} onDone={(next) => { setInfo({ pc: id, is: next }); setOpen(null); go(null); }} onClose={() => setOpen(null)} />}
    </section>
  );
}

const ROW = 21, MORE = 30; // px of a line, and how many are drawn above and below those that are seen
const NEAR = 1200; // px to an end, when what comes after it is read
type Row = { entry: Entry; n: number; line: number; text: string }; // n: which entry; line: of the entry, 0 is the one with the time
const HEAD = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} (info|warn|error) */;
const LEVELS: Record<string, string> = { info: "정보", warn: "주의", error: "오류" };
const same = (a: Place, b: Place) => a.file === b.file && a.at === b.at;

// As many letters as fit in a line; Korean and the like take the room of two. So every line is as high as the others, and only those that are seen have to be drawn.
function* cut(text: string, wide: number): Generator<string, void> {
  if (text.length <= wide && !/[^\x00-\x7f]/.test(text)) { yield text; return; }
  let from = 0, at = 0, room = 0;
  for (const letter of text) {
    const its = letter < "\x7f" ? 1 : letter.length > 1 ? 3 : 2;
    if (room + its > wide) { yield text.slice(from, at); from = at; room = 0; }
    room += its;
    at += letter.length;
  }
  yield text.slice(from);
}
function rowsOf(entries: Entry[], wide: number, before: WeakMap<Entry, string[]>): Row[] {
  const all: Row[] = [];
  entries.forEach((entry, n) => {
    let lines = before.get(entry);
    if (!lines) before.set(entry, lines = entry.text.replace(HEAD, "").replaceAll("\t", "    ").split(/\r?\n/).flatMap((line) => [...cut(line, wide)]));
    lines.forEach((text, line) => all.push({ entry, n, line, text }));
  });
  return all;
}

// What was logged is shown as it is, in every language: React's own way to make a part does not translate.
function raw(text: string, find: string) {
  if (!find) return createElement("span", null, text);
  const parts: React.ReactNode[] = [], low = text.toLowerCase(), word = find.toLowerCase();
  let from = 0;
  for (let i = low.indexOf(word); i >= 0; i = low.indexOf(word, from)) { parts.push(text.slice(from, i), createElement("mark", { key: i }, text.slice(i, i + word.length))); from = i + word.length; }
  return createElement("span", null, ...parts, text.slice(from));
}

function View({ pc, errors, find, from, onWhere }: { pc: string; errors: boolean; find: string; from: Place | null; onWhere: (where: Where) => void }) {
  const [lines] = useState(() => new Lines(pc, { errors, find }, from));
  const seen = useSyncExternalStore(lines.listen, lines.now);
  const box = useRef<HTMLDivElement>(null), letter = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ wide: 0, high: 0 }); // letters in a line, px
  const [top, setTop] = useState(0);
  const cuts = useMemo(() => ({ wide: size.wide, of: new WeakMap<Entry, string[]>() }), [size.wide]);
  const rows = useMemo(() => (cuts.wide ? rowsOf(seen.entries, cuts.wide, cuts.of) : []), [seen.entries, cuts]);
  const held = useRef<{ row: Row; off: number } | null>(null); // the first line that is seen: it stays where it is, whatever comes before it
  const stuck = useRef(!from); // at the very end: goes along with what is new

  useLayoutEffect(() => {
    const at = box.current!, one = letter.current!;
    const measure = () => {
      const style = getComputedStyle(at);
      setSize({ wide: Math.max(20, Math.floor((at.clientWidth - parseFloat(style.getPropertyValue("--side"))) / (one.getBoundingClientRect().width / 100)) - 1), high: at.clientHeight });
    };
    measure();
    const looks = new ResizeObserver(measure);
    looks.observe(at);
    looks.observe(one); // the letters can come later
    return () => looks.disconnect();
  }, []);

  const look = useCallback(() => {
    const at = box.current!, i = Math.min(rows.length - 1, Math.floor(at.scrollTop / ROW)), row = rows[i];
    const end = at.scrollHeight - at.scrollTop - at.clientHeight;
    if (!size.wide) return; // not measured yet
    if (rows.length) stuck.current = seen.live && end < ROW;
    held.current = row ? { row, off: at.scrollTop - i * ROW } : null;
    lines.looksAt(row?.n ?? 0);
    setTop(Math.max(0, i));
    onWhere({ day: row ? dayOf(row.entry.file) : "", place: row ? { file: row.entry.file, at: row.entry.at } : null, end: stuck.current, size: seen.size });
    if (seen.busy || seen.error) return;
    if (at.scrollTop < NEAR && !seen.top) void lines.older();
    else if (end < NEAR && !seen.live) void lines.newer();
  }, [rows, seen, lines, size.wide, onWhere]);

  useLayoutEffect(() => {
    const at = box.current!, was = held.current;
    if (stuck.current) at.scrollTop = at.scrollHeight;
    else if (was) {
      let i = rows.findIndex((r) => same(r.entry, was.row.entry));
      while (i >= 0 && rows[i].line < was.row.line && rows[i + 1]?.entry === rows[i].entry) i++;
      if (i >= 0 && Math.abs(at.scrollTop - i * ROW - was.off) >= 1) at.scrollTop = i * ROW + was.off;
    }
    look();
  }, [rows, look, size.high]);

  const shown = rows.slice(Math.max(0, top - MORE), top + Math.ceil(size.high / ROW) + MORE), base = Math.max(0, top - MORE);
  const said = seen.error || (seen.busy ? (errors || find ? "찾는 중" : "불러오는 중") : !rows.length && seen.top && seen.live && (errors || find) ? "맞는 로그 0개" : "");
  return (
    <div className={styles.box}>
      <div ref={box} className={styles.lines} dir="ltr" tabIndex={0} role="log" aria-live="off" aria-label="로그" onScroll={look}>
        <span ref={letter} className={styles.letter} aria-hidden="true">{"0".repeat(100)}</span>
        <div style={{ height: rows.length * ROW }}>
          {shown.map(({ entry, line, text }, i) => {
            const [, level = ""] = HEAD.exec(entry.text) ?? [];
            return (
              <div key={`${entry.file} ${entry.at} ${line}`} className={styles.row} data-level={level} style={{ transform: `translateY(${(base + i) * ROW}px)` }}>
                {line === 0 && level && <><time>{entry.text.slice(0, 23)}</time><b>{LEVELS[level]}</b></>}
                {raw(text, find)}
              </div>
            );
          })}
        </div>
      </div>
      <p className={styles.said} data-wrong={!!seen.error || undefined} role="status">{said}</p>
    </div>
  );
}

const SHARES = [10, 25, 50];
const total = (files: LogFile[]) => files.reduce((sum, f) => sum + f.size, 0);

// What is deleted is shown before: how long the log is kept, or the oldest of it at once.
function Settle({ what, pc, name, is, onDone, onClose }: { what: "keep" | "clear"; pc: string; name: string; is: Info; onDone: (next: Info) => void; onClose: () => void }) {
  const keep = what === "keep";
  const [some, setSome] = useState(is.years > 0); // only the last years
  const [years, setYears] = useState(String(is.years || 1));
  const [share, setShare] = useState<number | null>(SHARES[0]); // null: typed
  const [typed, setTyped] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const n = Number(keep ? years : share ?? typed), good = keep && !some ? true : Number.isInteger(n) && n >= 1 && n <= 100 && (!keep || n <= YEARS);
  const gone = !good ? [] : keep ? (some ? older(is.files, n, is.today) : []) : oldest(is.files, n, is.today);
  const size = total(gone), all = total(is.files);
  async function run() {
    setBusy(true);
    setError("");
    try {
      onDone(keep ? await ask<Info>(at(pc, "/api/logs/keep"), "PUT", { years: some ? n : 0 }) : await ask<Info>(at(pc, "/api/logs/clear"), "POST", { upTo: gone.at(-1)!.name }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const title = keep ? "로그 보관 설정" : "오래된 로그 지우기";
  return (
    <Popup title={title} sign={keep ? "settings" : "remove"} kept danger={!keep} onClose={onClose}>
      <div className={styles.settle}>
        {name && <p>PC<b data-keep>{name}</b></p>}
        {keep ? <div className={styles.ways} role="radiogroup" aria-label={title}>
          <label><input type="radio" name="keep" checked={!some} onChange={() => setSome(false)} />지우지 않음</label>
          <label><input type="radio" name="keep" checked={some} onChange={() => setSome(true)} />최근 몇 년치만 남김</label>
          <label className={styles.number}>{`햇수 (1~${YEARS})`}<input type="number" min={1} max={YEARS} disabled={!some} value={years} onChange={(e) => setYears(e.target.value)} /></label>
        </div> : <div className={styles.ways} role="radiogroup" aria-label={title}>
          {SHARES.map((one) => <label key={one}><input type="radio" name="share" checked={share === one} onChange={() => setShare(one)} />{`${one}%`}</label>)}
          <label><input type="radio" name="share" checked={share === null} onChange={() => setShare(null)} />직접 입력</label>
          <label className={styles.number}>퍼센트 (1~100)<input type="number" min={1} max={100} disabled={share !== null} value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
        </div>}
        <dl>
          <div><dt>지워질 기간</dt><dd>{gone.length ? `${dayOf(gone[0].name)} ~ ${dayOf(gone.at(-1)!.name)}` : "\u00a0"}</dd></div>
          <div><dt>비는 용량</dt><dd>{gone.length ? `${bytes(size)} (전체의 ${Math.round((size / all) * 100)}%)` : "\u00a0"}</dd></div>
          <div><dt>남는 용량</dt><dd>{bytes(all - size)}</dd></div>
        </dl>
        <ul>
          <li>{keep ? "정한 햇수보다 오래된 로그는 날마다 자동 삭제" : "오래된 날짜부터 파일 하나씩, 고른 퍼센트에 가장 가깝게 삭제. 최소 파일 하나"}</li>
          <li>오늘 로그와 백업 기록은 지우지 않음</li>
          <li>지운 로그는 되돌릴 수 없음</li>
        </ul>
        <p className={styles.wrong} role="alert">{error || "\u00a0"}</p>
        <div className={styles.act}>
          <button type="button" onClick={onClose}>취소</button>
          <button type="button" className={gone.length ? form.danger : form.primary} disabled={busy || !good || (!keep && !gone.length)} onClick={() => void run()}>{keep ? (gone.length ? "저장하고 지우기" : "저장") : "지우기"}</button>
        </div>
      </div>
    </Popup>
  );
}
