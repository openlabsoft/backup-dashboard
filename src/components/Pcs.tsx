import { explain, buttonState } from "./explain";
import { useEffect, useRef, useState } from "react";
import type { PcsView, PcView } from "@/lib/types";
import { language, tr } from "@/i18n";
import { useArrange } from "./arrange";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import Arrow from "./Arrow";
import Fold from "./Fold";
import Machine from "./Machine";
import { exact, fewer } from "./tab-counts";
import TabMark, { useWaves } from "./TabMark";
import { Sign } from "./Icon";
import list from "./ListBar.module.css";
import { may } from "./me";
import State from "./Online";
import look from "./Pcs.module.css";
import Connections from "./Connections";
import { PcPicker } from "./CardPicker";
import PageNumbers from "./PageNumbers";
import Steady from "./Steady";

const BOSSES_PER_PAGE = 10;
const VIEW = "backup-pc-view";
const WHICH = "backup-pc-which";
const FOLDED = "backup-pc-list-folded";
// In the order they are shown, each with its picture. Those that belong together stand in one part.
const PARTS = [
  [["all", "백업 목록", "cards"], ["stores", "공용 저장소 설정", "folder"], ["files", "백업 파일", "egg"], ["connections", "PC 연결", "pc"]],
  [["restores", "복원", "bring"], ["drills", "복원 테스트", "restore"]],
  [["disks", "디스크 관리", "disk"]],
  [["month", "월별 계획", "month"], ["stats", "통계", "stats"], ["logs", "기록", "log"]],
] as const;
const VIEWS = PARTS.flat(), IDS = VIEWS.map(([id]) => id), partOf = (id: View) => PARTS.findIndex((part) => part.some(([one]) => one === id));
export type View = (typeof VIEWS)[number][0];
const SHORT: Partial<Record<View, string>> = { stores: "저장소", month: "월별", drills: "테스트", files: "파일" };
const MAKING: View[] = []; // not finished: only in developer mode

// How several PCs are shown, as it was the last time in this browser.
export function useView(): [View, (next: View) => void] {
  const [view, setView] = useState<View>(() => { try { return VIEWS.find(([id]) => id === localStorage.getItem(VIEW))?.[0] ?? "all"; } catch { return "all"; } });
  return [view, (next) => { setView(next); try { localStorage.setItem(VIEW, next); } catch { /* only for now then */ } }];
}

// Which PCs' backups are shown, as it was the last time in this browser: one, or all but those that are off. A new PC is shown.
type Which = { one: string | null; off: string[] };
export function useWhich(): [Which, (next: Partial<Which>) => void] {
  const [which, setWhich] = useState<Which>(() => { try { return { one: null, off: [], ...JSON.parse(localStorage.getItem(WHICH) ?? "{}") as Partial<Which> }; } catch { return { one: null, off: [] }; } });
  return [which, (part) => { const next = { ...which, ...part }; setWhich(next); try { localStorage.setItem(WHICH, JSON.stringify(next)); } catch { /* only for now then */ } }];
}

// Which of them there are: the log only for who may do everything.
export const canView = (id: View, dev: boolean) => (id !== "logs" || may("admin")) && (dev || !MAKING.includes(id));

function TabCount({ many }: { many?: number }) {
  if (many === undefined) return null;
  const text = fewer(many);
  return <small className={look.tabCount} style={{ "--letters": text.length } as React.CSSProperties} aria-hidden="true" data-keep>{text}</small>;
}

// Above the backups.
// news: the tabs with something new; full: the disks and clouds without enough room, one line for each.
// counts: how many there are in a tab, only where that is known.
export function Tabs({ view, dev, onView, news, full, counts }: { counts: Partial<Record<View, number>>; view: View; dev: boolean; onView: (view: View) => void; news: string[]; full: string[] }) {
  useWaves(news, full.length > 0);
  const short = language === "de" ? SHORT : undefined;
  const { order, frame, on } = useArrange("backup-tabs-order", IDS, (id) => canView(id, dev), "button");
  // Side by side those of one part stand together, with a line to the next ones.
  const runs: (typeof VIEWS)[number][][] = [];
  for (const id of order) { const tab = VIEWS.find(([one]) => one === id)!, last = runs.at(-1); if (last && partOf(last[0][0]) === partOf(id)) last.push(tab); else runs.push([tab]); }
  return (
    <div className={look.top}>
      <div ref={frame} className={`${styles.tabs} ${look.views}`} role="group" aria-label="보기" {...on}>{runs.map((part) => <span key={part[0][0]}>{part.map(([id, name, sign]) => <button key={id} type="button" title={id === "connections" || (id === "disks" && full.length) || (view !== id && news.includes(id)) ? undefined : name} aria-label={counts[id] === undefined ? name : `${tr(name)} ${exact(counts[id])}`} aria-pressed={view === id} data-full={(id === "disks" && full.length > 0) || undefined} onClick={() => onView(id)}><Sign of={sign} /><span className={look.tabText}><span className={look.tabName}>{short?.[id] ?? name}</span><TabCount many={counts[id]} /></span><TabMark full={id === "disks" ? full : undefined} news={view !== id && news.includes(id)} /></button>)}</span>)}</div>
    </div>
  );
}

const PCS_PER_PAGE = 10;
function Rows({ list, row }: { list: PcView[]; row: (pc: PcView) => React.ReactNode }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(list.length / PCS_PER_PAGE));
  if (page > pages) setPage(pages);
  const from = (page - 1) * PCS_PER_PAGE;
  return (
    <>
      <div className={look.rows} style={pages > 1 ? { gridTemplateRows: `repeat(${PCS_PER_PAGE}, var(--pc-row))` } : undefined}>
        {list.slice(from, from + PCS_PER_PAGE).map(row)}
      </div>
      <PageNumbers page={page} pages={pages} onPage={setPage} />
    </>
  );
}

// Keep the PC and view controls in one row, independent of the selected tab.
type Picking = { list: PcView[]; one: string | null; off: string[]; onOne: (one: string | null) => void; onOff: (off: string[]) => void; fixed: boolean; middle: boolean; sift: React.ReactNode };
export function Pick({ list, one, off: chosen, onOne, onOff, fixed, middle, sift }: Picking) {
  const choose = !fixed && list.length > 1;
  // A tick shows at once. What it changes on the page follows after that was painted, the last one only. Not by morph.ts: while its pictures lie over the page, presses get lost.
  const [ticked, setTicked] = useState<string[] | null>(null), asked = useRef<string[]>(null), off = ticked ?? chosen;
  if (ticked && ticked === chosen) setTicked(null);
  const tick = (next: string[]) => { asked.current = next; setTicked(next); requestAnimationFrame(() => setTimeout(() => { if (asked.current === next) onOff(next); })); };
  const [folded, setFolded] = useState(() => { try { return localStorage.getItem(FOLDED) === "yes"; } catch { return false; } });
  if (!choose && !sift) return null;
  const listed = choose && one === null, hidden = new Set(off);
  const row = (pc: PcView) => <div key={pc.id} className={look.one} data-pc-row title={pc.name}><input type="checkbox" aria-label={pc.name} checked={!hidden.has(pc.id)} onChange={(e) => tick(e.target.checked ? off.filter((id) => id !== pc.id) : [...off, pc.id])} /><Machine pc={pc.id} name={pc.name} className={look.rest}><b>{pc.name}</b>{!pc.id && <span>(이 PC)</span>}<State online={pc.online} /></Machine></div>;
  const shown = listed ? list.filter((p) => !hidden.has(p.id)).length : 0;
  return (
    <div className={middle && !choose ? look.alone : `${look.pane} ${look.pick}`}>
      <div className={look.controls}>
        {choose && (
          <div className={look.toolbar}>
            <PcPicker className={styles.choose} list={list} value={one} onPick={onOne} />
            {listed && (
              <div className={look.list}>
                <div className={look.every}>
                  <label><input type="checkbox" checked={shown === list.length} ref={(box) => { if (box) box.indeterminate = shown > 0 && shown < list.length; }} onChange={() => tick(shown === list.length ? list.map((p) => p.id) : [])} /><b>전체 PC 선택</b></label>
                  <button type="button" aria-expanded={!folded}
                    onPointerDown={(e) => { e.currentTarget.dataset.pointer = "yes"; }}
                    onBlur={(e) => { delete e.currentTarget.dataset.pointer; }}
                    onKeyDown={(e) => { delete e.currentTarget.dataset.pointer; }}
                    aria-label={`${list.length}대 중 ${shown}대 표시. ${folded ? "펼치기" : "접기"}`} title={folded ? "펼치기" : "접기"}
                    onClick={() => { setFolded(!folded); try { localStorage.setItem(FOLDED, folded ? "no" : "yes"); } catch { /* until the page closes */ } }}
                  >
                    <span>{`${list.length}대 중 ${shown}대 표시`}</span><span className={look.count}>{shown}/{list.length}</span><Arrow open={!folded} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {sift}
      </div>
      {listed && <Fold open={!folded}><div className={look.list}><Rows list={list} row={row} /></div></Fold>}
    </div>
  );
}

export function Group({ pc, count, open, onFold }: { pc: PcView; count: number; open: boolean; onFold: () => void }) {
  const [label, unit] = tr("백업 카드 {0}개").split("{0}");
  return (
    <div className={list.group} data-pc={pc.id}>
      <Named pc={pc} />
      <span className={list.total}>{label}<b>{count}</b>{unit}</span>
      <Arrow open={open} onTurn={onFold} />
    </div>
  );
}
const Named = ({ pc }: { pc: PcView }) => <h2 className={look.group}><Machine pc={pc.id} name={pc.name} className={look.rest}><Sign of="pc" />{pc.name}<State online={pc.online} /></Machine></h2>;

// Show the port and its current firewall status.
function Firewall() {
  const [is, setIs] = useState<{ open: boolean | null; port: number } | null>(null);
  useEffect(() => {
    let left = false;
    ask<{ open: boolean | null; port: number }>("/api/pcs/firewall").then((a) => { if (!left) setIs(a); }, () => { /* then only what is needed is said */ });
    return () => { left = true; };
  }, []);
  const port = is?.port ?? (Number(location.port) || 80);
  const known = is && is.open !== null;
  return (
    <div className={look.wall}>
      <p>{`방화벽 포트 ${port}`}</p>
      <b className={known ? (is.open ? styles.ok : styles.failed) : undefined}>{known ? (is.open ? "열려 있음" : "닫혀 있음") : "\u00a0"}</b>
    </div>
  );
}

const COPIED = "복사 완료: 컨트롤할 다른 PC의 백업 대시보드 PC 연결 일꾼에 붙여 넣기";

// Gives out the text that connects another PC, and takes in the one of another PC. A PC can do both.
export default function Pcs({ pcs }: { pcs: PcsView }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(pcs.bosses.length / BOSSES_PER_PAGE));
  if (page > pages) setPage(pages);
  const bosses = pcs.bosses.slice((page - 1) * BOSSES_PER_PAGE, page * BOSSES_PER_PAGE);
  const copyButton = useRef<HTMLButtonElement>(null);
  const [said, setSaid] = useState<{ at: "give" | "take" | "list"; text: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  async function run(at: "give" | "take" | "list", work: () => Promise<string>) {
    setSaid(null);
    setBusy(true);
    try {
      setSaid({ at, text: await work(), good: true });
    } catch (e) {
      setSaid({ at, text: (e as Error).message, good: false });
    }
    setBusy(false);
  }
  const [text, setText] = useState(""); // shown too, to be copied by hand where the browser does not let the page do it
  const [showText, setShowText] = useState(false);
  const copyArea = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showText) return;
    const outside = (e: Event) => { if (!copyArea.current?.contains(e.target as Node)) setShowText(false); };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (copyArea.current?.contains(document.activeElement)) copyButton.current?.focus();
      setShowText(false);
    };
    document.addEventListener("click", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [showText]);
  const give = () => run("give", async () => {
    const made = (await ask<{ text: string }>("/api/pcs/invite", "POST")).text;
    setText(made);
    setShowText(true);
    if (!(await copy(made))) throw new Error("자동 복사 실패");
    return COPIED;
  });
  const connection = useRef<HTMLInputElement>(null);
  const joinButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (said?.at === "give" && copyButton.current) explain(copyButton.current, said.text, 4000, 340);
    if (said?.at === "take" && joinButton.current) explain(joinButton.current, said.text, 3000, 340);
  }, [said]);
  const take = () => {
    if (!typed.trim()) {
      connection.current?.focus();
      setSaid({ at: "take", text: "빈칸", good: false });
      return;
    }
    return run("take", async () => { await ask("/api/pcs/join", "POST", { text: typed }); setTyped(""); return "연결 완료"; });
  };
  const drop = (url: string, at: "list" | "take") => void run(at, async () => { await ask(url, "DELETE"); return "연결 끊음"; });
  const cut = (url: string, at: "list" | "take") => <button type="button" className={styles.quiet} {...buttonState(busy && "진행 중", "busy")} onClick={() => drop(url, at)}>연결 끊기</button>;
  if (!may("admin")) return <Connections list={pcs.list} />;
  return (
    <div className={`${styles.stack} ${styles.form} ${look.management}`}>
      <div className={styles.group}>
        <div className={styles.heading + " " + look.hubTitle}>
          <h3>본부 (다른 PC 백업 대시보드 컨트롤)</h3>
          <Firewall />
        </div>
        <div className={look.act} ref={copyArea}>
          <button ref={copyButton} type="button" className={styles.primary} {...buttonState(busy && "진행 중", "busy")} onClick={give}><Sign of="copy" />연결 정보 복사</button>
          <Fold open={showText} lazy>
            <div className={look.manual}>
              <input readOnly aria-label="복사할 연결 정보" value={text} onFocus={(e) => e.target.select()} onClick={(e) => e.currentTarget.select()} />
            </div>
          </Fold>
        </div>
        <Connections list={pcs.list} cut={(id) => cut(`/api/pcs/${id}`, "list")} />
        {said?.at === "list" && <p className={said.good ? styles.ok : styles.failed} role="status">{said.text}</p>}
      </div>
      <div className={styles.group}>
        <h3>일꾼 (본부에서 요청한 업무를 수행)</h3>
        <div className={look.take}><input ref={connection} aria-label="연결 정보" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !busy) void take(); }} autoComplete="off" spellCheck={false} placeholder="본부 연결 정보" /><button ref={joinButton} type="button" className={styles.primary} {...buttonState(busy && "진행 중", "busy")} onClick={take}><Steady of={["연결", "연결 중"]} now={busy ? "연결 중" : "연결"} /></button></div>
        <section className={look.linked} data-paged={pages > 1 || undefined} aria-label="연결된 본부">
          <h4><Sign of="link" />연결된 본부</h4>
          <ul>{bosses.map((b) => <li key={b.id}><Sign of="pc" /><b title={b.name}>{b.name}</b><State online={b.online} /><span />{cut(`/api/pcs/join/${b.id}`, "take")}</li>)}</ul>
          <PageNumbers page={page} pages={pages} onPage={setPage} />
        </section>
      </div>
    </div>
  );
}
