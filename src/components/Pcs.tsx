import { useEffect, useRef, useState } from "react";
import type { PcsView, PcView } from "@/lib/types";
import { language } from "@/i18n";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { copy } from "./copy";
import Arrow from "./Arrow";
import Fold from "./Fold";
import Machine from "./Machine";
import TabMark, { useWaves } from "./TabMark";
import { time } from "./format";
import { Sign } from "./Icon";
import list from "./ListBar.module.css";
import { may, me } from "./me";
import State from "./Online";
import look from "./Pcs.module.css";
import Popup from "./Popup";
import Steady from "./Steady";

const VIEW = "backup-pc-view";
const WHICH = "backup-pc-which";
const FOLDED = "backup-pc-list-folded";
// In the order they are shown, each with its picture. Those that belong together stand in one part.
const PARTS = [
  [["all", "백업 목록", "cards"], ["stores", "공용 저장소 설정", "folder"], ["board", "상황판", "board"]],
  [["month", "월별 계획", "month"], ["drills", "복원 훈련", "restore"]],
  [["files", "백업 파일", "egg"], ["disks", "디스크 관리", "disk"]],
  [["daily", "일일 보고서", "report"], ["stats", "통계", "stats"], ["logs", "기록", "log"]],
] as const;
const VIEWS = PARTS.flat();
export type View = (typeof VIEWS)[number][0];
const SHORT: Partial<Record<View, string>> = { stores: "저장소", month: "월별", drills: "훈련", files: "파일", daily: "보고서" };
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

// Above the backups. A PC that is looked after says from where.
// news: the tabs with something new; full: the disks and clouds without enough room, one line for each.
export function Tabs({ pcs: { bosses }, view, dev, onView, sift, news, full }: { pcs: PcsView; view: View; dev: boolean; onView: (view: View) => void; sift?: React.ReactNode; news: string[]; full: string[] }) {
  useWaves(news, full.length > 0);
  const short = language === "de" ? SHORT : undefined;
  return (
    <div className={look.top}>
      <div className={`${styles.tabs} ${look.views}`} role="group" aria-label="보기">{PARTS.map((part) => part.filter(([id]) => canView(id, dev))).filter((part) => part.length).map((part) => <span key={part[0][0]}>{part.map(([id, name, sign]) => <button key={id} type="button" title={short?.[id] && name} aria-label={short?.[id] && name} aria-pressed={view === id} data-full={(id === "disks" && full.length > 0) || undefined} onClick={() => onView(id)}><Sign of={sign} />{short?.[id] ?? name}<TabMark full={id === "disks" ? full : undefined} news={view !== id && news.includes(id)} /></button>)}</span>)}{sift}</div>
      {bosses.length > 0 && <p className={look.boss}><Sign of="link" />연결된 본부 {bosses.map((b) => <span key={b.id}><b>{b.name}</b><State online={b.online} /></span>)}</p>}
    </div>
  );
}

// All PCs or one of them. Of all, those that are checked are shown: beside the choice, or in a list below it when they do not fit in one line.
type Picking = { list: PcView[]; one: string | null; off: string[]; onOne: (one: string | null) => void; onOff: (off: string[]) => void; sift?: React.ReactNode; children?: React.ReactNode }; // sift: stands at the end of the line; children: another line, in the same box
export const Pick = (its: Picking) => <Picks key={its.list.map((p) => `${p.id} ${p.name}`).join()} {...its} />; // another list is measured anew
function Picks({ list, one, off, onOne, onOff, sift, children }: Picking) {
  const frame = useRef<HTMLDivElement>(null);
  const need = useRef(0); // how wide it all is in one line
  const [long, setLong] = useState(false);
  const sifts = !!sift;
  const [folded, setFolded] = useState(() => { try { return localStorage.getItem(FOLDED) === "yes"; } catch { return false; } });
  useEffect(() => {
    const at = frame.current!;
    const seen = new ResizeObserver(() => {
      const all = [...at.children] as HTMLElement[], parts = all.filter((part) => !part.dataset.sift), more = all.find((part) => part.dataset.sift);
      if (parts.length > 1 && !at.dataset.long) need.current = parts.reduce((sum, part) => sum + part.offsetWidth + 8, -8);
      setLong(need.current + (more ? more.offsetWidth + 8 : 0) > at.clientWidth);
    });
    seen.observe(at);
    return () => seen.disconnect();
  }, [one, sifts]);
  const checks = list.map((pc) => <div key={pc.id} className={look.one} title={pc.name}><input type="checkbox" aria-label={pc.name} checked={!off.includes(pc.id)} onChange={(e) => onOff(e.target.checked ? off.filter((id) => id !== pc.id) : [...off, pc.id])} /><Machine pc={pc.id} name={pc.name} className={look.rest}><b>{pc.name}</b>{!pc.id && <span>(이 PC)</span>}<State online={pc.online} /></Machine></div>);
  const shown = list.filter((p) => !off.includes(p.id)).length;
  return (
    <div className={look.pane}>
    <div ref={frame} className={look.pick} data-long={(long && one === null) || undefined}>
      <select className={styles.choose} aria-label="PC" value={one === null ? "all" : `pc:${one}`} onChange={(e) => onOne(e.target.value === "all" ? null : e.target.value.slice(3))}>
        <option value="all">전체 PC</option>
        {list.map((pc) => <option key={pc.id} value={`pc:${pc.id}`}>{pc.id ? pc.name : `${pc.name} (이 PC)`}</option>)}
      </select>
      {one === null && (long ? (
        <div className={look.list}>
          <div className={look.every}><label><input type="checkbox" checked={shown === list.length} ref={(box) => { if (box) box.indeterminate = shown > 0 && shown < list.length; }} onChange={() => onOff(shown === list.length ? list.map((p) => p.id) : [])} /><b>전체 PC 선택</b></label><button type="button" aria-expanded={!folded} aria-label={`${list.length}대 중 ${shown}대 표시. ${folded ? "펼치기" : "접기"}`} title={folded ? "펼치기" : "접기"} onClick={() => { setFolded(!folded); try { localStorage.setItem(FOLDED, folded ? "no" : "yes"); } catch { /* until the page closes */ } }}><span>{`${list.length}대 중 ${shown}대 표시`}</span><Arrow open={!folded} /></button></div>
          <Fold open={!folded}><div className={look.rows}>{checks}</div></Fold>
        </div>
      ) : checks)}
      {sift}
    </div>
    {children}
    </div>
  );
}

// The title over the backups of one PC: how they stand, and a button that folds them away.
export const Group = ({ pc, open, onFold }: { pc: PcView; open: boolean; onFold: () => void }) => (
  <div className={list.group}>
    <Named pc={pc} />
    <span>성공 <b>{pc.ok}</b></span>
    <span className={pc.bad ? list.bad : undefined}>실패 <b>{pc.bad}</b></span>
    <span>백업 중 <b>{pc.busy}</b></span>
    <span className={list.next}>다음 백업 <b>{pc.next ? time(pc.next) : "\u00a0"}</b></span>
    <Arrow open={open} onTurn={onFold} />
  </div>
);
const Named = ({ pc }: { pc: PcView }) => <h2 className={look.group}><Machine pc={pc.id} name={pc.name} className={look.rest}><Sign of="pc" />{pc.name}<State online={pc.online} /></Machine></h2>;

// The other PCs come in through one port of this one. Whether Windows lets them, and a button that sees to it, on this PC itself.
function Firewall() {
  const [is, setIs] = useState<{ open: boolean | null; port: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  useEffect(() => {
    let left = false;
    ask<{ open: boolean | null; port: number }>("/api/pcs/firewall").then((a) => { if (!left) setIs(a); }, () => { /* then only what is needed is said */ });
    return () => { left = true; };
  }, []);
  async function open() {
    setBusy(true);
    setWrong("");
    try {
      await ask("/api/pcs/firewall", "POST");
      setIs({ ...is!, open: true });
    } catch (e) {
      setWrong((e as Error).message);
    }
    setBusy(false);
  }
  const port = is?.port ?? (Number(location.port) || 80);
  const known = is && is.open !== null;
  return (
    <div className={look.wall}>
      <p>{`이 PC의 방화벽에서 ${port} 포트가 열려 있어야 함`}</p>
      <b className={known ? (is.open ? styles.ok : styles.failed) : undefined}>{known ? (is.open ? "열려 있음" : "닫혀 있음") : "\u00a0"}</b>
      {me.system === "windows" && <button type="button" disabled={!known || !!is.open || busy || !me.here} title={me.here ? undefined : "대시보드가 켜진 PC의 화면에서만 가능"} onClick={open}>포트 열기</button>}
      {(busy || wrong) && <p className={busy ? styles.soft : styles.failed} role="status">{busy ? "윈도우 허용 창에서 \"예\" 대기 중" : wrong}</p>}
    </div>
  );
}

// Gives out the text that connects another PC, and takes in the one of another PC. A PC can do both.
export default function Pcs({ pcs }: { pcs: PcsView }) {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<{ at: "give" | "take" | "list"; text: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const others = pcs.list.filter((p) => p.id);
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
  const give = () => run("give", async () => {
    const made = (await ask<{ text: string }>("/api/pcs/invite", "POST")).text;
    setText(made);
    if (!(await copy(made))) throw new Error("자동 복사 실패. 아래 연결 정보 직접 복사 필요");
    return "복사 완료. 다른 PC의 \"여러 PC 관리\"에 붙여넣기";
  });
  const take = () => run("take", async () => { await ask("/api/pcs/join", "POST", { text: typed }); setTyped(""); return "연결 완료"; });
  const drop = (url: string, at: "list" | "take") => void run(at, async () => { await ask(url, "DELETE"); return "연결 끊음"; });
  const note = (at: string) => <p className={said?.good ? styles.ok : styles.failed} role="status">{said?.at === at ? said.text : "\u00a0"}</p>;
  const cut = (url: string, at: "list" | "take") => <button type="button" className={styles.quiet} disabled={busy} onClick={() => drop(url, at)}>연결 끊기</button>;
  return (
    <>
      <button type="button" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="pc" />여러 PC 관리</button>
      {open && (
        <Popup wide title="여러 PC 관리" sign="pc" onClose={() => { setOpen(false); setSaid(null); setText(""); }}>
          <div className={styles.stack}>
          <p>다른 PC에 있는 백업 대시보드를 한 곳에서 관리 가능. PC 사이의 내용은 암호화</p>
          <div className={styles.group}>
            <h3>이 화면에서 다른 PC 관리 (본부)</h3>
            <p className={styles.soft}>연결 정보를 다른 PC의 백업 대시보드에 붙여 넣으면 연결. 여러 PC에 같은 연결 정보 사용 가능</p>
            <Firewall />
            <div className={look.act}><button type="button" className={styles.primary} disabled={busy} onClick={give}><Sign of="copy" />연결 정보 복사</button>{note("give")}</div>
            {text && <input readOnly aria-label="복사할 연결 정보" value={text} onFocus={(e) => e.target.select()} />}
            <section className={look.linked} aria-label="연결된 PC">
              <h4><Sign of="link" />연결된 PC<span>{others.length ? `${others.length}대` : "\u00a0"}</span></h4>
              <ul>{others.map((p) => <li key={p.id}><Sign of="pc" /><b title={p.name}>{p.name}</b><State online={p.online} /><span>{p.version !== null ? `버전 ${p.version}` : "\u00a0"}</span>{cut(`/api/pcs/${p.id}`, "list")}</li>)}</ul>
            </section>
            {said?.at === "list" && note("list")}
          </div>
          <div className={styles.group}>
            <h3>다른 PC에서 이 PC 관리 (일꾼)</h3>
            <p className={styles.soft}>본부 PC에서 복사한 연결 정보 붙여넣기. 본부 PC의 회원이 자기 권한만큼 이 PC의 백업을 보고 바꿀 수 있음. 여러 본부에 연결 가능</p>
            <div className={look.take}><input aria-label="연결 정보" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && typed.trim() && !busy) void take(); }} autoComplete="off" spellCheck={false} placeholder="연결 정보 붙여넣기" /><button type="button" className={styles.primary} disabled={busy || !typed.trim()} onClick={take}><Steady of={["연결", "연결 중"]} now={busy ? "연결 중" : "연결"} /></button></div>
            {note("take")}
            <section className={look.linked} aria-label="연결된 본부">
              <h4><Sign of="link" />연결된 본부<span>{pcs.bosses.length ? `${pcs.bosses.length}대` : "\u00a0"}</span></h4>
              <ul>{pcs.bosses.map((b) => <li key={b.id}><Sign of="pc" /><b title={b.name}>{b.name}</b><State online={b.online} /><span />{cut(`/api/pcs/join/${b.id}`, "take")}</li>)}</ul>
            </section>
          </div>
          </div>
        </Popup>
      )}
    </>
  );
}
