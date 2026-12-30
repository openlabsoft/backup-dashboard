import { tr } from "@/i18n";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Diff, drillRec, type Kind, KINDS, type Rec } from "@/lib/records";
import { FIXED } from "@/lib/fixed";
import type { DrillRecord, PcView } from "@/lib/types";
import { ask } from "./ask";
import form from "./Backups.module.css";
import { bytes, took } from "./format";
import Icon, { Sign } from "./Icon";
import { at } from "./me";
import Popup from "./Popup";
import styles from "./Logs.module.css";

type Row = { rec: Rec; pc: string; at: string; what: string; text: string }; // at: on the clock of this browser; what: said in the line; text: all that is looked through
const ROW = 36, MORE = 12; // px of a line, and how many are drawn above and below those that are seen
const CHECKED = "backup-records-kinds";
const NAMES = Object.fromEntries(KINDS) as Record<Kind, string>;
const SIGNS: Partial<Record<Kind, React.ComponentProps<typeof Sign>["of"]>> = { pc: "pc", job: "cards", trash: "remove", settings: "settings", version: "restore" };
const END = { ok: "성공", failed: "실패", off: "취소됨", skipped: "건너뜀", stopped: "중단" };
const no2 = (n: number) => String(n).padStart(2, "0");
const clock = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${no2(d.getMonth() + 1)}-${no2(d.getDate())} ${no2(d.getHours())}:${no2(d.getMinutes())}`; };
const told = ([what, before, after]: Diff) => (before === null || after === null ? tr(`${what} 변경 (값은 남기지 않음)`) : `${tr(what)}: ${tr(before || "빈칸")} → ${tr(after || "빈칸")}`);
const lineOf = ({ diff, step, text }: Rec) => (diff?.length ? diff.map(told).join(", ") : step ? `${step}에서 멈춤 · ${text}` : text);

// All drills of a PC: they come in parts, the newest first.
async function drillsOf(id: string) {
  const all: DrillRecord[] = [];
  for (;;) {
    const { records, more } = await ask<{ records: DrillRecord[]; more: boolean }>(at(id, `/api/drills?from=${all.length}`));
    all.push(...records);
    if (!more || !records.length) return all.map((one) => drillRec(one, bytes));
  }
}

// Everything on every PC, read anew when one of them begins or ends a backup, or something else was done there. Of a PC that cannot be asked it is told what was read before.
function useAll(list: PcView[]) {
  const [all, setAll] = useState<Record<string, Rec[]>>({}); // by PC and where it was read from
  const [done, setDone] = useState(false);
  const [wrong, setWrong] = useState("");
  const [state, setState] = useState(0); // another number reads anew
  const now = useRef(list), last = useRef(0);
  // The list comes anew with whatever happens anywhere, many times a second while a backup runs.
  useEffect(() => {
    now.current = list;
    if (!list.length) return; // the page does not know them yet
    const timer = setTimeout(() => { last.current = Date.now(); setState((n) => n + 1); }, Math.max(last.current ? 700 : 0, last.current + FIXED.records - Date.now()));
    return () => clearTimeout(timer);
  }, [list]);
  useEffect(() => {
    if (!state) return;
    let left = false;
    void Promise.all(now.current.filter((p) => p.online).flatMap(({ id, name }) => [
      { key: `${id} records`, read: async () => (await ask<{ records: Rec[] }>(at(id, "/api/logs/records"))).records },
      { key: `${id} drills`, read: () => drillsOf(id) },
    ].map(({ key, read }) => read().then((recs) => ({ key, recs, wrong: undefined }), (e: Error) => ({ key, recs: undefined, wrong: `${name}: ${e.message}` }))))).then((read) => {
      if (left) return;
      setAll((before) => ({ ...before, ...Object.fromEntries(read.flatMap((one) => (one.recs ? [[one.key, one.recs]] : []))) }));
      setWrong([...new Set(read.flatMap((one) => one.wrong ?? []))].join(" · "));
      setDone(true);
    });
    return () => { left = true; };
  }, [state]);
  return { all, done, wrong };
}

// Which kinds are shown, as it was the last time in this browser. A kind that is new is shown.
function useKinds() {
  const [off, setOff] = useState<Kind[]>(() => { try { return JSON.parse(localStorage.getItem(CHECKED) ?? "[]") as Kind[]; } catch { return []; } });
  return [off, (next: Kind[]) => { setOff(next); try { localStorage.setItem(CHECKED, JSON.stringify(next)); } catch { /* only for now then */ } }] as const;
}

// What was done, the newest first, one line for each. However many there are: only the lines that are seen are drawn.
export default function Logs({ list }: { list: PcView[]; label: string }) {
  const { all, done, wrong } = useAll(list);
  const several = list.length > 1;
  const [off, setOff] = useKinds();
  const [pc, setPc] = useState("all");
  const [of, setOf] = useState("");
  const [day, setDay] = useState("");
  const [bad, setBad] = useState(false);
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<Row | null>(null);
  const [top, setTop] = useState(0);
  const [high, setHigh] = useState(0);
  const frame = useRef<HTMLElement>(null), box = useRef<HTMLDivElement>(null);

  const names = useMemo(() => new Map(list.map((p) => [p.id, p.name])), [list]);
  const place = names.has(pc) ? pc : "all";
  const rows = useMemo(() => [...names].filter(([id]) => place === "all" || id === place).flatMap(([id, name]) => [...(all[`${id} records`] ?? []), ...(all[`${id} drills`] ?? [])].map((rec): Row => {
    const when = clock(rec.at), what = lineOf(rec);
    return { rec, pc: name, at: when, what, text: [when, ...rec.kinds.map((kind) => NAMES[kind]), rec.name, name, rec.end && END[rec.end], what, rec.text, rec.by].join(" ").toLowerCase() };
  })).sort((a, b) => Date.parse(b.rec.at) - Date.parse(a.rec.at)), [names, place, all]);
  const cards = useMemo(() => [...new Set(rows.filter((r) => r.rec.type).map((r) => r.rec.name))].sort(), [rows]);
  const card = cards.includes(of) ? of : "", word = find.trim().toLowerCase();
  const shown = rows.filter((r) => r.rec.kinds.some((kind) => !off.includes(kind)) && (!card || r.rec.name === card) && (!day || r.at.startsWith(day)) && (!bad || r.rec.end === "failed") && (!word || r.text.includes(word)));

  // The rest of the window belongs to the lines.
  useLayoutEffect(() => {
    const at = frame.current!, inner = box.current!;
    const fit = () => { at.style.setProperty("--room", `${Math.round(window.innerHeight - at.getBoundingClientRect().top - window.scrollY)}px`); setHigh(inner.clientHeight); };
    fit();
    const seen = new ResizeObserver(fit);
    seen.observe(document.body);
    seen.observe(inner);
    window.addEventListener("resize", fit);
    return () => { seen.disconnect(); window.removeEventListener("resize", fit); };
  }, []);
  // Another choice is told from its newest one on.
  useLayoutEffect(() => { box.current!.scrollTop = 0; }, [off, place, card, day, bad, word]);

  const from = Math.max(0, Math.min(top, shown.length) - MORE);
  return (
    <section ref={frame} className={styles.logs} aria-label="기록" aria-busy={!done}>
      <div className={styles.band}>
        {several && <select className={form.choose} aria-label="PC" value={place} onChange={(e) => setPc(e.target.value)}>
          <option value="all">전체 PC</option>
          {list.map((p) => <option key={p.id} value={p.id}>{p.id ? p.name : `${p.name} (이 PC)`}</option>)}
        </select>}
        <select className={form.choose} aria-label="백업 카드" value={card} onChange={(e) => setOf(e.target.value)}>
          <option value="">모든 백업 카드</option>
          {cards.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <label>날짜<input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <label className={styles.check}><input type="checkbox" checked={bad} onChange={(e) => setBad(e.target.checked)} />실패만 보기</label>
        <input type="search" aria-label="찾기" placeholder="찾기" value={find} onChange={(e) => setFind(e.target.value)} />
        <b className={styles.count}>{done ? `${shown.length}개` : "\u00a0"}</b>
      </div>
      <div className={`${styles.band} ${styles.kinds}`} role="group" aria-label="주제">
        <label className={styles.check}><input type="checkbox" checked={!off.length} ref={(box) => { if (box) box.indeterminate = off.length > 0 && off.length < KINDS.length; }} onChange={() => setOff(off.length ? [] : KINDS.map(([id]) => id))} />모두</label>
        {KINDS.map(([id, name]) => <label key={id} className={styles.check}><input type="checkbox" checked={!off.includes(id)} onChange={(e) => setOff(e.target.checked ? off.filter((one) => one !== id) : [...off, id])} />{name}</label>)}
      </div>
      <div ref={box} className={styles.lines} tabIndex={0} onScroll={(e) => setTop(Math.floor(e.currentTarget.scrollTop / ROW))}>
        <ol data-pcs={several || undefined} style={{ height: shown.length * ROW }}>
          {shown.slice(from, top + Math.ceil(high / ROW) + MORE).map((r, i) => {
            const { rec } = r, sign = SIGNS[rec.kinds[0]];
            return (
              <li key={`${r.pc} ${rec.id}`} style={{ top: (from + i) * ROW }}>
                <button type="button" aria-haspopup="dialog" onClick={() => setOpen(r)}>
                  <time dateTime={rec.at}>{r.at}</time>
                  <span className={styles.kind}>{NAMES[rec.kinds[0]]}</span>
                  <em data-end={rec.end}>{rec.end ? END[rec.end] : ""}</em>
                  <span className={styles.who} data-kind={rec.type} title={rec.name}>{rec.type ? <Icon type={rec.type} /> : <Sign of={sign ?? "settings"} />}<b>{rec.name}</b></span>
                  {several && <span className={styles.pc} title={r.pc} data-keep>{r.pc}</span>}
                  <span className={styles.what} title={r.what}>{r.what}</span>
                  {rec.size === undefined && !rec.ms && rec.by !== undefined ? <span className={`${styles.size} ${styles.by}`} title="한 사람">{rec.by || "자동"}</span> : <>
                    <span className={styles.size}>{rec.size === undefined ? "" : bytes(rec.size)}</span>
                    <span className={styles.size}>{rec.ms ? took(rec.ms) : ""}</span>
                  </>}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      {wrong && <p className={styles.wrong} role="alert">{wrong}</p>}
      {open && <Told row={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

// All that is known of one of them.
function Told({ row: { rec, pc }, onClose }: { row: Row; onClose: () => void }) {
  const { kinds, end, at, ms, size, by, step, text, facts = [], diff } = rec;
  // How long it took is known: a backup and a drill are told with when they began, the others with when they were done.
  const began = kinds[0] === "backup" || kinds[0] === "drill" ? Date.parse(at) : ms ? Date.parse(at) - ms : null;
  const rows: [string, string | undefined][] = [
    ["주제", kinds.map((kind) => NAMES[kind]).join(", ")],
    ["PC", pc],
    ["결과", end && END[end]],
    ...(began === null ? [["시각", clock(at)] as [string, string]] : [["시작 시각", clock(new Date(began).toISOString())], ["끝난 시각", ms ? clock(new Date(began + ms).toISOString()) : undefined]] as [string, string | undefined][]),
    ["걸린 시간", ms ? took(ms) : undefined],
    [kinds[0] === "drill" ? "푼 용량" : "용량", size === undefined ? undefined : bytes(size)],
    ["한 사람", by === undefined || kinds[0] === "backup" ? undefined : by || "자동"],
    ["멈춘 단계", step],
    ...facts,
    [end === "failed" ? "이유" : "내용", facts.some(([name]) => name === "이유" || name === "내용") ? undefined : text],
  ];
  return (
    <Popup title={rec.name} sign="log" broad={!!diff?.length} danger={end === "failed"} onClose={onClose}>
      <div className={styles.told}>
        <dl>{rows.map(([name, value], i) => value && <div key={`${name} ${i}`}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        {!!diff?.length && <table>
          <thead><tr><th>설정</th><th>바꾸기 전</th><th>바꾼 뒤</th></tr></thead>
          <tbody>{diff.map(([what, before, after]) => <tr key={what}><th>{what}</th>{before === null || after === null ? <td colSpan={2}>변경함. 값은 남기지 않음</td> : <><td>{before}</td><td>{after}</td></>}</tr>)}</tbody>
        </table>}
      </div>
    </Popup>
  );
}
