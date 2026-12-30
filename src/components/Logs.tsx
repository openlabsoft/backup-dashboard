import { permanentName, restoreText } from "@/lib/words";
import { block, buttonState, explain } from "./explain";
import { language, tr } from "@/i18n";
import { type RefObject, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Diff, drillRec, isGone, newest, type Selection, visibleDrills, type Keeping, type Kind, KINDS, type Rec, YEARS, yearsAgo } from "@/lib/records";
import { FIXED } from "@/lib/fixed";
import type { DrillRecord, PcView } from "@/lib/types";
import Arrow from "./Arrow";
import { ask } from "./ask";
import form from "./Backups.module.css";
import { bytes, date, dayKey, hour, timestamp, took } from "./format";
import Icon, { Sign } from "./Icon";
import { at } from "./me";
import Bubble from "./Bubble";
import InlineCount from "./InlineCount";
import styles from "./Logs.module.css";
import tidy from "./Tidy.module.css";
import { OURS, useVirtual } from "./pretend-state";

type Row = { rec: Rec; pc: string; on: string; what: string; text: string }; // on: the id of that PC; what: said in the line; text: all that is looked through
const ROW = 36, MORE = 12; // px of a line, and how many are drawn above and below those that are seen
const CHECKED = "backup-records-kinds";
const NAMES = Object.fromEntries(KINDS) as Record<Kind, string>;
const SIGNS: Partial<Record<Kind, React.ComponentProps<typeof Sign>["of"]>> = { pc: "pc", job: "cards", trash: "remove", settings: "settings", version: "restore" };
const END = { ok: "성공", failed: "실패", off: "취소됨", skipped: "건너뜀", stopped: "중단" };
// The year only where it is not this one.
const dayOf = (iso: string) => date(Date.parse(iso), new Date(iso).getFullYear() !== new Date().getFullYear());
const clock = (iso: string) => `${dayOf(iso)} ${hour(iso)}`;
const told = ([what, before, after]: Diff) => (before === null || after === null ? tr(`${what} 변경`) : `${tr(what)}: ${tr(before || "빈칸")} → ${tr(after || "빈칸")}`);
const lineOf = ({ diff, step, text }: Rec) => (diff?.length ? diff.map(told).join(", ") : step ? `${step}에서 멈춤 ${text}` : text);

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
  const [keeps, setKeeps] = useState<Record<string, Keeping | undefined>>({}); // by PC. None: its version is older
  const [done, setDone] = useState(false);
  const [verified, setVerified] = useState(new Set<string>());
  const [refreshing, setRefreshing] = useState(false);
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
      { key: `${id} records`, read: async () => {
        const { records, keep } = await ask<{ records: Rec[]; keep?: Keeping }>(at(id, "/api/logs/records"));
        if (!left) setKeeps((before) => ({ ...before, [id]: keep }));
        return records;
      } },
      { key: `${id} drills`, read: () => drillsOf(id) },
    ].map(({ key, read }) => read().then((recs) => ({ key, recs, wrong: undefined }), (e: Error) => ({ key, recs: undefined, wrong: `${name}: ${e.message}` }))))).then((read) => {
      if (left) return;
      setVerified(new Set(read.filter((one) => one.recs).map((one) => one.key)));
      setAll((before) => ({ ...before, ...Object.fromEntries(read.flatMap((one) => (one.recs ? [[one.key, one.recs]] : []))) }));
      setWrong([...new Set(read.flatMap((one) => one.wrong ?? []))].join(", "));
      setDone(true);
      setRefreshing(false);
    });
    return () => { left = true; };
  }, [state]);
  const again = () => { setRefreshing(true); last.current = Date.now(); setState((n) => n + 1); };
  return { all, keeps, done, wrong, again, refreshing, verified };
}

// Which kinds are shown, as it was the last time in this browser. A kind that is new is shown.
function useKinds() {
  const [off, setOff] = useState<Kind[]>(() => { try { return JSON.parse(localStorage.getItem(CHECKED) ?? "[]") as Kind[]; } catch { return []; } });
  return [off, (next: Kind[]) => { setOff(next); try { localStorage.setItem(CHECKED, JSON.stringify(next)); } catch { /* only for now then */ } }] as const;
}

// What was done, the newest first, one line for each. However many there are: only the lines that are seen are drawn.
export default function Logs({ list }: { list: PcView[]; label: string }) {
  const { all, keeps, done, wrong, again, refreshing, verified } = useAll(list);
  const several = list.length > 1;
  const [off, setOff] = useKinds();
  const [pc, setPc] = useState("all");
  const [of, setOf] = useState("");
  const [bad, setBad] = useState(false);
  const [find, setFind] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState<"clear" | "keep" | null>(null);
  const clearing = opened === "clear", keeping = opened === "keep";
  const names = useMemo(() => new Map(list.map((p) => [p.id, p.name])), [list]);
  const place = names.has(pc) ? pc : "all";
  const { transfers } = useVirtual();
  const results = useMemo(() => Map.groupBy(transfers, (t) => t.pc), [transfers]);
  const allRows = useMemo(() => [...names].flatMap(([id, name]) => [...(results.get(id) ?? []).map((t) => t.rec), ...(all[`${id} records`] ?? []), ...visibleDrills(all[`${id} drills`] ?? [], keeps[id])].map((raw): Row => {
    const rec: Rec = {
      ...raw, text: restoreText(raw.text),
      diff: raw.diff?.map(([label, a, b]) => [restoreText(label), a, b]),
      facts: raw.facts?.map(([label, value]) => {
        const name = restoreText(label);
        return [name, name === "영구 저장소" ? permanentName(value) : value];
      }),
    };
    const day = dayKey(rec.at), what = lineOf(rec);
    return { rec, pc: name, on: id, what, text: [day, clock(rec.at), ...rec.kinds.map((kind) => NAMES[kind]), rec.name, name, rec.end && END[rec.end], what, rec.text, rec.by].join(" ").toLowerCase() };
  })).sort((a, b) => newest(a.rec, b.rec, a.on, b.on)), [names, all, keeps, results]);
  const rows = useMemo(() => place === "all" ? allRows : allRows.filter((r) => r.on === place), [allRows, place]);
  const cards = useMemo(() => [...new Set(rows.filter((r) => r.rec.type).map((r) => r.rec.name))].sort(), [rows]);
  const card = cards.includes(of) ? of : "", word = find.trim().toLowerCase();
  const shown = rows.filter((r) => r.rec.kinds.some((kind) => !off.includes(kind)) && (!card || r.rec.name === card) && (!bad || r.rec.end === "failed") && (!word || r.text.includes(word)));

  // Retention settings follow the PC selector. One-time deletion always spans all connected PCs.
  const reach = list.filter((p) => (place === "all" || p.id === place) && p.online), out = list.filter((p) => (place === "all" || p.id === place) && !p.online);
  const offline = !reach.length && out.length > 0;
  // A virtual card may share the local PC's id. Its events never enter a server plan.
  const simulated = new Set(transfers.map((t) => t.rec));
  const stored = (row: Row) => !simulated.has(row.rec) && !row.on.startsWith(OURS);
  const mine: Reach = { rows: rows.filter((r) => stored(r) && reach.some((p) => p.id === r.on)), pcs: reach.filter((p) => !p.id.startsWith(OURS)), out: out.filter((p) => !p.id.startsWith(OURS)), several };
  const connected = list.filter((p) => p.online && !p.id.startsWith(OURS)), ids = new Set(connected.map((p) => p.id));
  const complete = connected.every(({ id }) => verified.has(`${id} records`) && verified.has(`${id} drills`));
  const scope: Reach = { rows: clearing ? allRows.filter((r) => stored(r) && ids.has(r.on)) : [], pcs: connected, out: list.filter((p) => !p.online && !p.id.startsWith(OURS)), several };
  const removal = useEach(scope, again);
  const saving = useEach(mine, again, () => {
    setOpened(null);
    if (keepButton.current) explain(keepButton.current, "저장됨");
  });
  const working = saving.busy ? "저장하는 중" : removal.busy && "삭제 중";
  const kept = [...new Set(mine.pcs.map((p) => keeps[p.id]?.years ?? 0))], keepNow = kept.length === 1 ? kept[0] : null;

  return (
    <section className={styles.logs} aria-label="기록" aria-busy={!done}>
      <div className={styles.band}>
        {several && <select className={form.choose} aria-label="PC" value={place} onChange={(e) => setPc(e.target.value)}>
          <option value="all">전체 PC</option>
          {list.map((p) => <option key={p.id} value={p.id}>{p.id ? p.name : `${p.name} (이 PC)`}</option>)}
        </select>}
        <select className={form.choose} aria-label="백업 카드" value={card} onChange={(e) => setOf(e.target.value)}>
          <option value="">모든 백업 카드</option>
          {cards.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <label className={styles.check}><input type="checkbox" checked={bad} onChange={(e) => setBad(e.target.checked)} />실패만 보기</label>
        <input type="search" aria-label="찾기" placeholder="찾기" value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      <div className={`${styles.band} ${styles.kinds}`} role="group" aria-label="주제">
        <label className={styles.check}><input type="checkbox" checked={!off.length} ref={(box) => { if (box) box.indeterminate = off.length > 0 && off.length < KINDS.length; }} onChange={() => setOff(off.length ? [] : KINDS.map(([id]) => id))} />모두</label>
        {KINDS.map(([id, name]) => <label key={id} className={styles.check}><input type="checkbox" checked={!off.includes(id)} onChange={(e) => setOff(e.target.checked ? off.filter((one) => one !== id) : [...off, id])} />{name}</label>)}
      </div>
      <div className={`${styles.band} ${styles.room}`}>
        <span role="status">기록<b data-offline={offline || undefined}>{offline ? "조회 불가" : done ? `${shown.length.toLocaleString(language)}개` : "\u00a0"}</b></span>
        <div ref={frame}>
          <button type="button" ref={keepButton} aria-haspopup="dialog" aria-expanded={keeping} {...block(working || (!done ? "불러오는 중" : !reach.length ? "연결 끊김" : !mine.pcs.length && "가상 PC에서는 안 됨"), !!working || !done)} onClick={() => { saving.reset(); setOpened(keeping ? null : "keep"); }}><Sign of="settings" />보관 기간 설정</button>
          <button type="button" aria-haspopup="dialog" aria-expanded={clearing} {...block(working || (!done ? "불러오는 중" : !connected.length ? "연결 끊김" : complete && !allRows.some((row) => stored(row) && ids.has(row.on)) && "지울 기록 없음"), !!working || !done)} onClick={() => { if (!clearing) removal.reset(); setOpened(clearing ? null : "clear"); }}><Sign of="remove" />기록 지우기</button>
        </div>
      </div>
      <Lines key={JSON.stringify([off, place, card, bad, word])} items={shown} several={several} />
      {wrong && <p className={styles.wrong} role="alert">{wrong}</p>}
      {keeping && <Keep frame={frame} of={mine} was={keepNow} saving={saving} onClose={() => setOpened(null)} />}
      {clearing && <Clear frame={frame} of={scope} complete={complete} removal={removal} refreshing={refreshing} onClose={() => setOpened(null)} />}
    </section>
  );
}

const idOf = (row: Row) => JSON.stringify([row.on, row.rec.id]);

// All summaries are one ROW. Keep open and closing rows mounted even when
// scrolled out of view. Normal flow moves their neighbours as the detail grids animate.
function Lines({ items, several }: { items: Row[]; several: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0), [high, setHigh] = useState(0);
  const [open, setOpen] = useState("");
  const [closing, setClosing] = useState<string[]>([]);
  const anchor = useRef<{ button: HTMLElement; y: number } | null>(null);
  const prefix = useId();
  const pinned = useMemo(() => {
    if (!open && !closing.length) return [];
    const ids = new Set([...closing, open]);
    return items.flatMap((item, i) => ids.has(idOf(item)) ? [i] : []);
  }, [items, open, closing]);

  // Subtract only the extra height above the viewport. Inside a tall panel the
  // first visible record is still its owner.
  const locate = () => {
    const inner = box.current!;
    let offset = inner.scrollTop;
    for (const panel of inner.querySelectorAll<HTMLElement>("[data-detail]")) {
      const start = panel.offsetTop;
      if (inner.scrollTop < start) break;
      offset -= Math.min(panel.offsetHeight, inner.scrollTop - start + 1);
    }
    setTop(Math.max(0, Math.floor(offset / ROW)));
  };

  useLayoutEffect(() => {
    const inner = box.current!, at = inner.parentElement!;
    const fit = () => {
      const frame = at.getBoundingClientRect();
      const controls = inner.getBoundingClientRect().top - frame.top;
      const room = Math.max(window.innerHeight - frame.top - window.scrollY, controls + 5 * ROW + 20);
      at.style.setProperty("--room", `${Math.round(room)}px`);
      setHigh(inner.clientHeight);
    };
    fit();
    const seen = new ResizeObserver(fit);
    seen.observe(document.body);
    seen.observe(inner);
    window.addEventListener("resize", fit);
    return () => { seen.disconnect(); window.removeEventListener("resize", fit); };
  }, []);

  useLayoutEffect(() => {
    const inner = box.current!;
    const panels = [...inner.querySelectorAll<HTMLElement>("[data-detail]")];
    // A width change can rewrap a long error above the visible rows.
    const active = panels.find((panel) => !panel.inert);
    let width = inner.clientWidth, height = active?.offsetHeight ?? 0;
    const measure = () => {
      const pin = anchor.current;
      if (pin && pin.button.isConnected) inner.scrollTop = pin.button.offsetTop - pin.y;
      else if (active && width !== inner.clientWidth && inner.scrollTop >= active.offsetTop + height) {
        inner.scrollTop += active.offsetHeight - height;
      }
      width = inner.clientWidth;
      height = active?.offsetHeight ?? 0;
      locate();
      if (!closing.length) return;
      const left = panels.filter((p) => p.inert && p.getBoundingClientRect().height > 0).map((p) => p.dataset.detail!);
      if (!left.length) anchor.current = null;
      if (left.length !== closing.length) setClosing(left);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const panel of panels) observer.observe(panel);
    return () => observer.disconnect();
  }, [pinned, closing]);

  const release = () => { anchor.current = null; };
  const toggle = (id: string, button: HTMLButtonElement) => {
    const next = open === id ? "" : id;
    const leaving = [...closing, open].filter((key) => key && key !== next);
    anchor.current = leaving.length ? { button, y: button.offsetTop - box.current!.scrollTop } : null;
    setClosing(leaving);
    setOpen(next);
  };
  const from = Math.max(0, Math.min(top, items.length) - MORE);
  const to = Math.min(items.length, top + Math.ceil(high / ROW) + MORE);
  const indices = [...pinned.filter((i) => i < from), ...Array.from({ length: to - from }, (_, i) => from + i), ...pinned.filter((i) => i >= to)];
  return (
    <div ref={box} className={styles.lines} tabIndex={0} onScroll={locate} onWheel={release} onTouchStart={release} onKeyDown={release}>
      <ol data-pcs={several || undefined} style={{ paddingBottom: (items.length - (indices.at(-1) ?? -1) - 1) * ROW }}>
        {indices.map((index, i) => {
          const r = items[index], marginTop = (index - (indices[i - 1] ?? -1) - 1) * ROW;
          const { rec } = r, sign = SIGNS[rec.kinds[0]], id = idOf(r), expanded = open === id;
          const panel = `${prefix}-${index}`, mounted = expanded || closing.includes(id);
          return (
            <li key={id} style={{ marginTop }}>
              <button type="button" id={panel + "-row"} aria-expanded={expanded} aria-controls={panel}
                onClick={(e) => {
                  const selection = window.getSelection();
                  if (e.detail && selection && !selection.isCollapsed && selection.containsNode(e.currentTarget, true)) return;
                  toggle(id, e.currentTarget);
                }}>
                <time dateTime={rec.at}>{timestamp(rec.at)}</time>
                <span className={styles.kind}>{NAMES[rec.kinds[0]]}</span>
                <em data-end={rec.end}>{rec.end ? END[rec.end] : ""}</em>
                <span className={styles.who} data-kind={rec.type} title={rec.name}>{rec.type ? <Icon type={rec.type} /> : <Sign of={sign ?? "settings"} />}<b>{rec.name}</b></span>
                {several && <span className={styles.pc} title={r.pc} data-keep>{r.pc}</span>}
                <span className={styles.what} title={r.what}>{r.what}</span>
                {rec.size === undefined && !rec.ms && rec.by !== undefined ? <span className={`${styles.size} ${styles.by}`} title="작업자">{rec.by || "자동"}</span> : <>
                  <span className={styles.size}>{rec.size === undefined ? "" : bytes(rec.size)}</span>
                  <span className={styles.size}>{rec.ms ? took(rec.ms) : ""}</span>
                </>}
                <Arrow open={expanded} />
              </button>
              <div id={panel} role="region" aria-labelledby={panel + "-row"} className={styles.panel} data-detail={mounted ? id : undefined} inert={!expanded}>
                <div>{mounted && <Told row={r} />}</div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// All that is known of one of them.
function Told({ row: { rec, pc } }: { row: Row }) {
  const { kinds, end, at, ms, size, by, step, text, facts = [], diff } = rec;
  // How long it took is known: a backup and a drill are told with when they began, the others with when they were done.
  const began = kinds[0] === "backup" || kinds[0] === "drill" ? Date.parse(at) : ms ? Date.parse(at) - ms : null;
  const rows: [string, string | undefined][] = [
    ["주제", kinds.map((kind) => NAMES[kind]).join(", ")],
    ["PC", pc],
    ["백업 카드", rec.card || rec.type ? rec.name : undefined],
    ["결과", end && END[end]],
    ...(began === null ? [["시각", clock(at)] as [string, string]] : [["시작 시각", clock(new Date(began).toISOString())], ["끝난 시각", ms ? clock(new Date(began + ms).toISOString()) : undefined]] as [string, string | undefined][]),
    ["걸린 시간", ms ? took(ms) : undefined],
    [kinds[0] === "drill" ? "푼 용량" : "용량", size === undefined ? undefined : bytes(size)],
    ["작업자", by === undefined || kinds[0] === "backup" ? undefined : by || "자동"],
    ["멈춘 단계", step],
    ...facts,
    [end === "failed" ? "이유" : "내용", facts.some(([name]) => name === "이유" || name === "내용") ? undefined : text],
  ];
  return (
    <div className={styles.told} data-failed={end === "failed" || undefined}>
      <h3><Sign of="log" />{rec.name}</h3>
      <dl>{rows.map(([name, value], i) => value && <div key={`${name} ${i}`}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {!!diff?.length && <table>
        <thead><tr><th>설정</th><th>바꾸기 전</th><th>바꾼 뒤</th></tr></thead>
        <tbody>{diff.map(([what, before, after]) => <tr key={what}><th>{what}</th>{before === null || after === null ? <td colSpan={2}>변경</td> : <><td>{before}</td><td>{after}</td></>}</tr>)}</tbody>
      </table>}
    </div>
  );
}

// ---- Taking records away

const FIRST = 1000; // how many stay, before another number is entered
type Reach = { rows: Row[]; pcs: PcView[]; out: PcView[]; several: boolean }; // out: those that do not answer now
const many = (n: number) => `${n.toLocaleString(language)}개`;
const wholeNumber = (text: string, most = Infinity) => { const n = Number(text); return Number.isInteger(n) && n > 0 && n <= most ? n : null; };

// Keep the inline result short, including when a remote server returns a long error.
function deletionError(error: unknown, verifying: boolean) {
  const reason = error instanceof Error ? error.message : "";
  if (/권한|로그인/.test(reason)) return "권한 없음";
  if (/연결|오프라인/.test(reason)) return "PC 연결 끊김";
  if (verifying || reason === "삭제 대상 확인 불가") return "삭제 대상 확인 불가";
  return "기록 삭제 실패";
}

// Asks each of these PCs. What went wrong is told by the PC it was on; those that did it are done.
function useEach({ pcs, several }: Reach, again: () => void, onClose?: () => void) {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const go = async (send: (id: string) => Promise<unknown>, verify?: () => Promise<boolean>) => {
    setBusy(true);
    setWrong("");
    if (verify) {
      try {
        if (!await verify()) throw new Error("삭제 대상 확인 불가");
      } catch (error) {
        setWrong(deletionError(error, true));
        again();
        setBusy(false);
        return false;
      }
    }
    // A PC with no deletion plan is skipped, not a successful deletion.
    const results = await Promise.all(pcs.map((p) => send(p.id).then(
      (result) => result === false ? null : "",
      (e: Error) => verify ? deletionError(e, false) : several ? `${p.name}: ${e.message}` : e.message,
    )));
    const bad = results.filter((message): message is string => !!message);
    again();
    setBusy(false);
    if (bad.length && verify) setWrong(results.includes("") ? `일부 실패 ${bad[0]}` : bad[0]);
    else if (bad.length) setWrong(bad.join(", "));
    else onClose?.();
    return !bad.length;
  };
  return { busy, wrong, go, reset: () => setWrong("") };
}

const Whose = ({ of: { pcs, out, several } }: { of: Reach }) => several && (
  <dl className={styles.whose}>
    <div><dt>대상 PC</dt><dd>{pcs.map((p) => p.name).join(", ")}</dd></div>
    {out.length > 0 && <div><dt>연결이 끊겨 제외</dt><dd>{out.map((p) => p.name).join(", ")}</dd></div>}
  </dl>
);

type Rule = "year" | "last" | "all";

// A prefix of the merged order is also a prefix on each individual PC.
const inventory = (pcs: PcView[], rows: Row[]) => JSON.stringify([
  pcs.map((p) => p.id).sort(), rows.map(({ on, rec }) => [on, rec.id, rec.at]),
]);

async function checkSelection(pcs: PcView[], rows: Row[], retain: number) {
  const plans = new Map<string, { revision: string; keep: number; gone: number }>();
  // All PCs must support exact selection, even those with nothing to remove.
  await Promise.all(pcs.map(async ({ id }) => {
    const { entries, revision } = await ask<Selection>(at(id, "/api/logs/selection"));
    const local = rows.filter((r) => r.on === id);
    if (!revision || entries.length !== local.length || entries.some((e, i) => e.id !== local[i].rec.id || e.at !== local[i].rec.at)) {
      throw new Error("삭제 대상 확인 불가");
    }
    const keep = rows.slice(0, retain).filter((r) => r.on === id).length;
    if (keep < local.length) plans.set(id, { revision, keep, gone: local.length - keep });
  }));
  return plans;
}

function usePanel(frame: RefObject<HTMLDivElement | null>, panel: RefObject<HTMLDivElement | null>) {
  // Keep the tail clear of the button even when the confirmation is taller than either side.
  useLayoutEffect(() => {
    const fit = () => {
      const anchor = frame.current?.querySelector('[aria-expanded="true"]')?.getBoundingClientRect();
      const box = panel.current;
      if (!anchor || !box) return;
      const room = Math.max(anchor.top, window.innerHeight - anchor.bottom);
      box.style.setProperty("max-height", `${Math.max(0, Math.min(window.innerHeight, room) - 52)}px`);
    };
    fit();
    window.addEventListener("resize", fit);
    document.addEventListener("scroll", fit, true);
    return () => {
      window.removeEventListener("resize", fit);
      document.removeEventListener("scroll", fit, true);
    };
  }, [frame, panel]);
}

function Clear({ frame, of, complete, removal, refreshing, onClose }: {
  frame: RefObject<HTMLDivElement | null>;
  of: Reach; complete: boolean; removal: ReturnType<typeof useEach>; refreshing: boolean; onClose: () => void;
}) {
  const { rows, pcs } = of;
  const [count, setCount] = useState(String(FIRST));
  const [years, setYears] = useState("1");
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState<Rule | null>(null);
  const [notice, setNotice] = useState<Rule | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [deleted, setDeleted] = useState<{ rule: Rule; count: number; offline?: string } | null>(null);
  const { wrong, go, reset } = removal, busy = removal.busy || refreshing;
  const failure = wrong || (attempted && !complete ? "삭제 대상 확인 불가" : "");
  const hint = useId();
  const source = complete ? inventory(pcs, rows) : "";
  const [previous, setPrevious] = useState(source);
  if (previous !== source) {
    setPrevious(source);
    setNow(Date.now);
    setPending(null);
    setNotice(null);
  }
  const current = useRef("");
  useLayoutEffect(() => {
    current.current = source;
    return () => { current.current = ""; };
  }, [source]);

  const integer = (value: string, max: number) => /^\d+$/.test(value) ? wholeNumber(value, max) : null;
  const n = integer(count, Number.MAX_SAFE_INTEGER), y = integer(years, 10);
  const cutoff = y === null ? 0 : yearsAgo(y, now);
  const retain = {
    year: y === null ? null : rows.filter((r) => Date.parse(r.rec.at) >= cutoff).length,
    last: n === null ? null : Math.min(n, rows.length),
    all: 0,
  };
  const cancel = () => {
    setAttempted(false);
    setDeleted(null);
    setNotice(null);
    setPending(null);
    reset();
  };
  const actions = {
    year: y === 1 ? tr("1년보다 오래된 기록 모두 삭제").replace("1", "{0}") : tr("{0}년보다 오래된 기록 모두 삭제"),
    last: n === 1 ? tr("최근 기록 1개만 남기고 모두 삭제").replace("1", "{0}") : tr("최근 기록 {0}개만 남기고 모두 삭제"),
  };
  const title = (rule: "last" | "year") => <InlineCount sentence={actions[rule]} rule={rule === "last" ? "records" : "years"} value={rule === "last" ? count : years}
    name={rule === "last" ? "남길 개수" : "남길 햇수"} disabled={busy} limit={rule === "year" ? 10 : Number.MAX_SAFE_INTEGER}
    error={notice === rule && retain[rule] === null ? hint + rule + "-status" : undefined}
    onChange={(value) => { cancel(); if (rule === "last") setCount(value); else setYears(value); }} />;
  const titles = { year: title("year"), last: title("last"), all: "모두 지우기" };
  const line = (rule: Rule) => {
    const kept = retain[rule], invalid = kept === null, amount = invalid ? 0 : rows.length - kept;
    const error = rule === "year" ? "1~10년" : "1 이상의 정수";
    const asking = pending === rule;
    const wait = removal.busy ? "삭제 중" : refreshing && "불러오는 중";
    const noDelete = wait || (!complete ? "삭제 대상 확인 불가" : invalid ? error : !amount && "지울 기록 없음");
    const press = () => {
      if (busy) return;
      cancel();
      if (invalid) {
        setNotice(rule);
        document.getElementById(hint + rule)?.querySelector("input")?.focus();
      } else if (!complete) setAttempted(true);
      else if (amount) setPending(rule);
      else setDeleted({ rule, count: 0 });
    };
    const confirm = async () => {
      if (busy || !complete || !asking || invalid || !amount) return;
      setPending(null);
      let plans: Awaited<ReturnType<typeof checkSelection>>;
      setAttempted(true);
      // The refreshed total may also include new records. Only count confirmed removals.
      let removed = 0;
      const success = await go(async (id) => {
        const plan = plans.get(id);
        if (!plan) return false;
        const answer = await ask<{ gone: number }>(at(id, "/api/logs/clear-selection"), "POST", { revision: plan.revision, keep: plan.keep });
        if (answer?.gone !== plan.gone) throw new Error("삭제 대상 확인 불가");
        removed += answer.gone;
        return true;
      }, async () => {
        plans = await checkSelection(pcs, rows, kept);
        return current.current === source;
      });
      if (success) setDeleted({ rule, count: removed, offline: of.out.map((p) => p.name).join(", ") });
      setNow(Date.now());
    };
    return (
      <div role="group" aria-labelledby={hint + rule} data-asking={asking || undefined}
        onClickCapture={() => { if (pending && !asking) setPending(null); }}>
        <div id={hint + rule} className={asking ? styles.ruleName : tidy.action}>
          {rule === "all" ? <span>{titles.all}</span> : titles[rule]}
          {!asking && <button type="button" aria-label={rule === "all" ? titles.all : actions[rule].replace("{0}", rule === "year" ? years : count)}
            {...buttonState(noDelete, busy ? "busy" : "unavailable", !busy && complete && invalid)} onClick={press} />}
        </div>
        <div className={styles.ruleResult}>
          <b role="status" id={hint + rule + "-status"} data-error={notice === rule || undefined}>
            {notice === rule ? error : asking ? `${many(amount)} 삭제?`
              : !busy && !failure && deleted?.rule === rule ? `${many(deleted.count)} 삭제됨` : null}
          </b>
          {asking && <div className={styles.rowActions}>
            <button type="button" {...buttonState(wait, "busy")} onClick={cancel}>취소</button>
            <button type="button" {...block(noDelete, busy)} className={form.primary} onClick={(e) => { if (e.detail <= 1) void confirm(); }}>확인</button>
          </div>}
        </div>
      </div>
    );
  };
  const offline = !busy && deleted?.offline;
  const panel = useRef<HTMLDivElement>(null);
  usePanel(frame, panel);
  useLayoutEffect(() => {
    const box = panel.current, row = box?.querySelector("[data-asking]");
    if (box && row) box.scrollTop += Math.max(0, row.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom);
  }, [pending]);
  const dismiss = () => {
    if (busy) return;
    const field = document.activeElement;
    if (field instanceof HTMLInputElement && panel.current?.contains(field)) field.blur();
    else if (pending) cancel();
    else onClose();
  };
  return (
    <Bubble frame={frame} followSize onClose={dismiss}>
      <div ref={panel} className={`${tidy.group} ${tidy.manage} ${styles.clear}`} data-removal role="dialog" aria-labelledby={hint} aria-busy={busy}>
        <header className={styles.clearHead}>
          <Sign of="remove" />
          <strong id={hint}>기록 지우기</strong>
          <span className={styles.remaining} role="status" aria-atomic="true">
            남은 기록 <b>{complete ? many(rows.length) : "—"}</b>
          </span>
          <button type="button" className={form.quiet} aria-label="닫기" title="닫기" onClick={onClose}><Sign of="close" /></button>
        </header>
        <div className={styles.rules}>
          {line("year")}
          {line("last")}
          {line("all")}
        </div>
        <div className={styles.finish}>
          <span role="status" aria-atomic="true" className={failure ? styles.bad : undefined}>
            {failure || (offline && <><b data-keep title={offline}>{offline}</b>연결 끊김</>)}
          </span>
          <button type="button" onClick={onClose}>닫기</button>
        </div>
      </div>
    </Bubble>
  );
}

// For good, or for how many years from now on. was: null where the PCs do not have the same.
function Keep({ frame, of, was, saving, onClose }: {
  frame: RefObject<HTMLDivElement | null>; of: Reach; was: number | null; saving: ReturnType<typeof useEach>; onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  usePanel(frame, panel);
  const title = useId();
  const { rows } = of;
  const [some, setSome] = useState(was === null ? null : was > 0);
  const [years, setYears] = useState(String(was || 3));
  const [now] = useState(Date.now);
  const { busy, wrong, go } = saving;
  const choice = useRef<HTMLInputElement>(null), field = useRef<HTMLInputElement>(null);
  const n = some === false ? 0 : some ? wholeNumber(years, YEARS) : null;
  const invalid = some === null ? "설정 필요" : !years ? "빈칸" : `햇수는 1에서 ${YEARS} 사이`;
  const save = () => {
    if (busy) return;
    if (n === null) {
      const target = some === null ? choice.current : field.current;
      target?.focus();
      if (target) explain(target, invalid);
      return;
    }
    void go((id) => ask(at(id, "/api/logs/keep"), "PUT", { years: n }));
  };
  const [before, after] = (years === "1" ? tr("1년까지 보관").replace("1", "{0}") : tr("{0}년까지 보관")).split("{0}");
  const gone = n ? rows.filter((r) => isGone(r.rec, yearsAgo(n, now), now)) : [];
  const dismiss = () => {
    if (busy) return;
    if (field.current === document.activeElement) field.current?.blur();
    else onClose();
  };
  return (
    <Bubble frame={frame} followSize onClose={dismiss}>
      <div ref={panel} className={`${tidy.group} ${tidy.manage} ${styles.clear}`} role="dialog" aria-labelledby={title} aria-busy={busy}>
        <header className={styles.clearHead}>
          <Sign of="settings" />
          <strong id={title}>기록 보관 기간 설정</strong>
          <span className={styles.remaining} role="status" aria-atomic="true">보관 기록 <b>{many(rows.length - gone.length)}</b></span>
          <button type="button" className={form.quiet} aria-label="닫기" title="닫기" {...buttonState(busy && "저장하는 중", "busy")} onClick={onClose}><Sign of="close" /></button>
        </header>
        <Whose of={of} />
        <div className={styles.ways} role="radiogroup" aria-label="기록 보관 기간 설정">
          <label><input ref={choice} type="radio" name="keep" disabled={busy} checked={some === false} onChange={() => setSome(false)} /><b>삭제 안 함</b></label>
          <label>
            <input type="radio" name="keep" disabled={busy} checked={some === true} onChange={() => setSome(true)} />
            <b>{before}<input ref={field} type="number" inputMode="numeric" min={1} max={YEARS} disabled={busy} aria-label="보관할 햇수"
              value={years} onFocus={(e) => { setSome(true); e.currentTarget.select(); }} onChange={(e) => setYears(e.target.value)} />{after}</b>
          </label>
        </div>
        {wrong && <p className={styles.bad} role="alert">{wrong}</p>}
        <div className={styles.act}><button type="button" {...buttonState(busy && "저장하는 중", "busy")} onClick={onClose}>취소</button><button type="button" className={gone.length ? form.danger : form.primary} {...buttonState(busy && "저장하는 중", "busy")} onClick={save}>{gone.length ? `저장하고 ${many(gone.length)} 지우기` : "저장"}</button></div>
      </div>
    </Bubble>
  );
}
