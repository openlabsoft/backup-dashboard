import { PAGE } from "@/lib/pages";
import { PcPicker } from "./CardPicker";
import PageNumbers from "./PageNumbers";
import { oldWords, recordLine } from "@/lib/record-text";
import { block, buttonState, explain, notSaved } from "./explain";
import { language, tr } from "@/i18n";
import { type RefObject, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Kind, KINDS, MAXES, YEARS, yearsAgo } from "@/lib/records";
import type { PcView } from "@/lib/types";
import Arrow from "./Arrow";
import { ask } from "./ask";
import form from "./Backups.module.css";
import { bytes, hour, mostWord, timestamp, took } from "./format";
import Icon, { Sign } from "./Icon";
import { type Counts, countsOf, type Row, say, shareOut, useRecordPages } from "./log-pages";
import { at } from "./me";
import Bubble from "./Bubble";
import InlineCount from "./InlineCount";
import styles from "./Logs.module.css";
import tidy from "./Tidy.module.css";
import { OURS } from "@/lib/virtual-id";
import { useCrowd, useVirtual } from "./virtual-line";

const ROW = 36, MORE = 12; // px of a line, and how many are drawn above and below those that are seen
const CHECKED = "backup-records-kinds";
const NAMES = Object.fromEntries(KINDS) as Record<Kind, string>;
const SIGNS: Partial<Record<Kind, React.ComponentProps<typeof Sign>["of"]>> = { pc: "pc", job: "cards", trash: "remove", settings: "settings", version: "restore" };
const END = { ok: "성공", failed: "실패", off: "취소됨", skipped: "건너뜀", stopped: "중단" };
const dayOf = (iso: string) => say.date(Date.parse(iso));
const clock = (iso: string) => `${dayOf(iso)} ${hour(iso)}`;

// Which kinds are shown, as it was the last time in this browser. A kind that is new is shown.
function useKinds() {
  const [off, setOff] = useState<Kind[]>(() => { try { return JSON.parse(localStorage.getItem(CHECKED) ?? "[]") as Kind[]; } catch { return []; } });
  return [off, (next: Kind[]) => { setOff(next); try { localStorage.setItem(CHECKED, JSON.stringify(next)); } catch { /* only for now then */ } }] as const;
}

// What was done, the newest first, one line for each. However many there are: only the lines that are seen are drawn.
export default function Logs({ list }: { list: PcView[]; label: string }) {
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
  const { moved: transfers } = useVirtual();
  const results = useMemo(() => new Map([...Map.groupBy(transfers, (t) => t.pc)].map(([id, its]) => [id, its.map((t) => t.rec)])), [transfers]);
  // One that is chosen but not known any more is not looked for.
  const [known, setKnown] = useState<string[]>([]);
  const card = known.includes(of) ? of : "", word = find.trim().toLowerCase();
  const { rows, total, page, selectedPage, setPage, asked, by, names: found, done, wrong, again, refreshing, round } = useRecordPages(list, place, { off: off.join(), card, bad: bad ? "yes" : "", find: word }, results, useCrowd(list, false));
  const cards = useMemo(() => [...new Set([...found, ...[...results].flatMap(([id, recs]) => (place === "all" || id === place ? recs.filter((one) => one.type).map((one) => one.name) : []))])].sort(), [found, results, place]);
  if (cards.length !== known.length || cards.some((name, i) => name !== known[i])) setKnown(cards);

  // Retention settings follow the PC selector. One-time deletion always spans all connected PCs.
  const reach = list.filter((p) => (place === "all" || p.id === place) && p.online), out = list.filter((p) => (place === "all" || p.id === place) && !p.online);
  const offline = !reach.length && out.length > 0;
  const real = (all: PcView[]) => all.filter((p) => !p.id.startsWith(OURS));
  const mine: Reach = { pcs: real(reach), out: real(out), several };
  const connected = real(list.filter((p) => p.online));
  const scope: Reach = { pcs: connected, out: real(list.filter((p) => !p.online)), several };
  const removal = useEach(scope, again);
  const saving = useEach(mine, again, () => {
    setOpened(null);
    if (keepButton.current) explain(keepButton.current, "저장됨");
  });
  const working = saving.busy ? "저장하는 중" : removal.busy && "삭제 중";
  const kept = [...new Set(mine.pcs.map((p) => by.get(p.id)?.keep?.years ?? 0))], keepNow = kept.length === 1 ? kept[0] : null;
  const maxes = new Map(mine.pcs.map((p) => [p.id, by.get(p.id)?.keep?.max]));

  return (
    <section className={styles.logs} aria-label="기록" aria-busy={!done}>
      <div className={styles.band}>
        {several && <PcPicker className={form.choose} list={list} value={place === "all" ? null : place} onPick={(id) => setPc(id ?? "all")} />}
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
        <span role="status">기록<b data-offline={offline || undefined}>{offline ? "조회 불가" : done ? `${total.toLocaleString(language)}개` : "\u00a0"}</b></span>
        <div ref={frame}>
          <button type="button" ref={keepButton} aria-haspopup="dialog" aria-expanded={keeping} {...block(working || (!done ? "불러오는 중" : !reach.length ? "연결 끊김" : !mine.pcs.length && "가상 PC에서는 안 됨"), !!working || !done)} onClick={() => { saving.reset(); setOpened(keeping ? null : "keep"); }}><Sign of="settings" />보관 기간 설정</button>
          <button type="button" aria-haspopup="dialog" aria-expanded={clearing} {...block(working || (!done ? "불러오는 중" : !connected.length ? "연결 끊김" : connected.every((p) => by.get(p.id)?.of === 0) && "지울 기록 없음"), !!working || !done)} onClick={() => { if (!clearing) removal.reset(); setOpened(clearing ? null : "clear"); }}><Sign of="remove" />기록 지우기</button>
        </div>
      </div>
      <Lines key={JSON.stringify([asked, page])} items={rows} several={several} />
      {total > PAGE && <div className={styles.pages}><PageNumbers page={selectedPage} pages={Math.ceil(total / PAGE)} onPage={setPage} /></div>}
      {wrong && <p className={styles.wrong} role="alert">{wrong}</p>}
      {keeping && <Keep frame={frame} of={mine} round={round} was={keepNow} maxes={maxes} saving={saving} onClose={() => setOpened(null)} />}
      {clearing && <Clear frame={frame} of={scope} round={round} removal={removal} refreshing={refreshing} onClose={() => setOpened(null)} />}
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
          const rec = oldWords(r.rec), what = recordLine(rec, tr), sign = SIGNS[rec.kinds[0]], id = idOf(r), expanded = open === id;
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
                <span className={styles.what} title={what}>{what}</span>
                {rec.size === undefined && !rec.ms && rec.by !== undefined ? <span className={`${styles.size} ${styles.by}`} title="작업자">{rec.by || "자동"}</span> : <>
                  <span className={styles.size}>{rec.size === undefined ? "" : bytes(rec.size)}</span>
                  <span className={styles.size}>{rec.ms ? took(rec.ms) : ""}</span>
                </>}
                <Arrow open={expanded} />
              </button>
              <div id={panel} role="region" aria-labelledby={panel + "-row"} className={styles.panel} data-detail={mounted ? id : undefined} inert={!expanded}>
                <div>{mounted && <Told row={{ ...r, rec }} />}</div>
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

const FIRST = 1000, MOST = 10; // how many stay, before another number is entered, and the most years
type Reach = { pcs: PcView[]; out: PcView[]; several: boolean }; // out: those that do not answer now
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

// How many records each of these PCs has now, and how many of them by the times that are asked for. What was counted before stays until it is counted again; null: not all of them could be asked.
function useCounts(pcs: PcView[], round: number, from: number[], old: number[]) {
  const [known, setKnown] = useState<{ key: string; by: Map<string, Counts> | null }>();
  const key = JSON.stringify([pcs.map((p) => p.id), from, old]);
  useEffect(() => {
    let left = false;
    const [ids, from, old] = JSON.parse(key) as [string[], number[], number[]];
    void Promise.all(ids.map((id) => countsOf(id, round, from, old).then((its) => [id, its] as const))).then((all) => new Map(all), () => null).then((by) => {
      if (!left) setKnown((was) => (by && was?.by && was.key === key && [...by].every(([id, its]) => was.by!.get(id)?.revision === its.revision) ? was : { key, by }));
    });
    return () => { left = true; };
  }, [key, round]);
  return { by: known?.by ?? null, current: known?.key === key };
}
const sum = (all: Iterable<number>) => [...all].reduce((n, one) => n + one, 0);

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

function Clear({ frame, of, round, removal, refreshing, onClose }: {
  frame: RefObject<HTMLDivElement | null>;
  of: Reach; round: number; removal: ReturnType<typeof useEach>; refreshing: boolean; onClose: () => void;
}) {
  const { pcs } = of;
  const [count, setCount] = useState(String(FIRST));
  const [years, setYears] = useState("1");
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState<Rule | null>(null);
  const [notice, setNotice] = useState<Rule | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [deleted, setDeleted] = useState<{ rule: Rule; count: number; offline?: string } | null>(null);
  // For each number of years that can be entered.
  const { by: counts, current: counted } = useCounts(pcs, round, Array.from({ length: MOST }, (_, i) => yearsAgo(i + 1, now)), []);
  const complete = !!counts, total = counts ? sum([...counts.values()].map((its) => its.total)) : 0;
  const { wrong, go, reset } = removal, reading = refreshing || (!counts && !counted), busy = removal.busy || reading;
  const failure = wrong || (attempted && !complete ? "삭제 대상 확인 불가" : "");
  const hint = useId();
  const source = counts ? JSON.stringify([...counts].map(([id, { revision }]) => [id, revision])) : "";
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
  const n = integer(count, Number.MAX_SAFE_INTEGER), y = integer(years, MOST);
  const retain = {
    year: y === null ? null : sum([...counts?.values() ?? []].map((its) => its.from[y - 1])),
    last: n === null ? null : Math.min(n, total),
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
    name={rule === "last" ? "남길 개수" : "남길 햇수"} disabled={busy} limit={rule === "year" ? MOST : Number.MAX_SAFE_INTEGER}
    error={notice === rule && retain[rule] === null ? hint + rule + "-status" : undefined}
    onChange={(value) => { cancel(); if (rule === "last") setCount(value); else setYears(value); }} />;
  const titles = { year: title("year"), last: title("last"), all: "모두 지우기" };
  const line = (rule: Rule) => {
    const kept = retain[rule], invalid = kept === null, amount = invalid ? 0 : total - kept;
    const error = rule === "year" ? "1~10년" : "1 이상의 정수";
    const asking = pending === rule;
    const wait = removal.busy ? "삭제 중" : reading && "불러오는 중";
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
      const plans = new Map<string, { revision: string; keep: number; gone: number }>();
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
        // What stays on each PC. It has to be the very same records there as were counted here: the revision is looked at again by each PC when it deletes.
        const ask = async (id: string, from: number[]) => {
          const its = await countsOf(id, round, from);
          if (its.revision !== counts!.get(id)!.revision) throw new Error("삭제 대상 확인 불가");
          return its.from;
        };
        await Promise.all(pcs.map((p) => ask(p.id, [])));
        const stays = rule === "year" ? new Map([...counts!].map(([id, its]) => [id, its.from[y! - 1]])) : await shareOut(kept, new Map([...counts!].map(([id, its]) => [id, its.total])), ask);
        for (const [id, { revision, total }] of counts!) { const keep = stays.get(id)!; if (keep < total) plans.set(id, { revision, keep, gone: total - keep }); }
        return current.current === source && sum([...plans.values()].map((one) => one.gone)) === amount;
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
            남은 기록 <b>{complete ? many(total) : "—"}</b>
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

// For good, or for how many years from now on. was: null where the PCs do not have the same. maxes: how many at most on each PC now, none where the version does not know of it.
function Keep({ frame, of, round, was, maxes, saving, onClose }: {
  frame: RefObject<HTMLDivElement | null>; of: Reach; round: number; was: number | null; maxes: Map<string, number | undefined>; saving: ReturnType<typeof useEach>; onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  usePanel(frame, panel);
  const title = useId();
  const [some, setSome] = useState(was === null ? null : was > 0);
  const [years, setYears] = useState(String(was || 3));
  const [now] = useState(Date.now);
  const [set] = useState(() => [...new Set([...maxes.values()].filter((one) => one !== undefined))]); // as it was when this was opened
  const had = set.length === 1 ? set[0] : null, [max, setMax] = useState(had);
  const limited = useRef<HTMLInputElement>(null);
  const { busy, wrong, go } = saving, button = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (wrong) notSaved(button.current, wrong); }, [wrong]);
  const choice = useRef<HTMLInputElement>(null), field = useRef<HTMLInputElement>(null);
  const n = some === false ? 0 : some ? wholeNumber(years, YEARS) : null;
  const invalid = some === null ? "설정 필요" : !years ? "빈칸" : `햇수는 1에서 ${YEARS} 사이`;
  const save = () => {
    if (busy) return;
    if (n === null) {
      const target = some === null ? choice.current : field.current;
      target?.focus();
      notSaved(target, invalid);
      return;
    }
    if (max === null && set.length) {
      limited.current?.focus();
      notSaved(limited.current, "설정 필요");
      return;
    }
    void go(async (id) => {
      const knows = maxes.get(id) !== undefined;
      if (!knows && max !== had) throw new Error("프로그램 버전업 필요");
      await ask(at(id, "/api/logs/keep"), "PUT", knows ? { years: n, max } : { years: n });
    });
  };
  const [before, after] = (years === "1" ? tr("1년까지 보관").replace("1", "{0}") : tr("{0}년까지 보관")).split("{0}");
  const { by: counts, current } = useCounts(of.pcs, round, [], n ? [yearsAgo(n, now)] : []);
  const total = sum([...counts?.values() ?? []].map((its) => its.total)), gone = current ? sum([...counts ?? []].map(([id, its]) => Math.max(n ? its.old[0] ?? 0 : 0, max && maxes.get(id) !== undefined ? its.total - max : 0))) : 0;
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
          <span className={styles.remaining} role="status" aria-atomic="true">보관 기록 <b>{counts ? many(total - gone) : "—"}</b></span>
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
        <div className={styles.most}>
          <strong id={`${title} most`}>기록 최대 개수</strong>
          <div role="radiogroup" aria-labelledby={`${title} most`}>
            {MAXES.map((one, i) => <label key={one}><input ref={i ? undefined : limited} type="radio" name="most" disabled={busy} checked={max === one} onChange={() => setMax(one)} /><b>{mostWord(one)}</b></label>)}
          </div>
        </div>
        {wrong && <p className={styles.bad} role="alert">{wrong}</p>}
        <div className={styles.act} data-keep><button type="button" {...buttonState(busy && "저장하는 중", "busy")} onClick={onClose}>취소</button><button ref={button} type="button" className={gone ? form.danger : form.primary} {...buttonState(busy && "저장하는 중", "busy")} onClick={save}>{gone ? `저장하고 ${many(gone)} 지우기` : "저장"}</button></div>
      </div>
    </Bubble>
  );
}
