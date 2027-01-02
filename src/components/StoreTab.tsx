import { OURS } from "@/lib/virtual-id";
import { askAll, useCrowd } from "./virtual-line";
import PageNumbers from "./PageNumbers";
import { Near } from "./near";
import { permanentName } from "@/lib/words";
import { useOpeningChecks } from "./opening-check";
import Tip from "./Tip";
import Guard from "./Guard";
import { tr } from "@/i18n";
import { Caution } from "./Wrong";
import { nameOf } from "./kinds";
import { block, buttonState, explain, explainText, notSaved } from "./explain";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { DepotView, Job, JobView, PcView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { Depots, isCopy, join, Pc, useDepots } from "./depots";
import Sift from "./Sift";
import StoreRole from "./StoreRole";
import { readFolds, rememberFolds, unfold, type useFolds, useUnfold } from "./folds";
import Arrow from "./Arrow";
import Fold from "./Fold";
import Icon, { Sign } from "./Icon";
import { Keep } from "./keep";
import Label from "./Label";
import Lies from "./Lies";
import CloudAccount from "./CloudAccount";
import { storeAccount } from "./accounts";
import { filledIn, filledOf, EMPTY, useWay } from "./folder-names";
import { at, belongs, may, visit, visited } from "./me";
import Meter from "./Meter";
import { arrive, New } from "./New";
import State from "./Online";
import Part from "./Part";
import { resize } from "./resize";
import { TIME } from "./slide";
import { PlaceFields } from "./Storage";
import look from "./StoreTab.module.css";
import { valuesIn } from "./values";

const PCS_PER_PAGE = 10, STORES_PER_PAGE = 10;

// Virtual boxes can change height after the page turns. Follow the bottom until the next interaction.
function usePageTurn<T extends HTMLElement>(onPage: (page: number) => void, key: string | number) {
  const box = useRef<T>(null);
  const release = useRef<() => void>(() => {});
  useEffect(() => {
    const node = box.current!;
    return () => { release.current(); node.style.paddingTop = ""; };
  }, [key]);
  const turn = (page: number) => {
    release.current();
    const node = box.current!;
    const bottom = node.getBoundingClientRect().bottom;
    flushSync(() => onPage(page));
    const align = () => {
      if (!node.getClientRects().length) return;
      const offset = node.getBoundingClientRect().bottom - bottom;
      const padding = parseFloat(node.style.paddingTop) || 0;
      const needed = Math.max(0, padding - offset - window.scrollY);
      if (needed !== padding) node.style.paddingTop = needed ? needed + "px" : "";
      const delta = offset + needed - padding;
      if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, behavior: "instant" });
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(node);
    const events = ["wheel", "touchstart", "pointerdown", "keydown", "resize"];
    const stop = () => {
      observer.disconnect();
      events.forEach(event => window.removeEventListener(event, stop, true));
    };
    release.current = stop;
    events.forEach(event => window.addEventListener(event, stop, { capture: true, passive: true }));
  };
  return [box, turn] as const;
}

// Keep an unsaved virtual form mounted if the user scrolls to another PC.
const Drafts = createContext<React.Dispatch<React.SetStateAction<number>> | null>(null);
function PageGroup({ active, virtual, children }: { active: boolean; virtual: boolean; children: React.ReactNode }) {
  const [drafts, setDrafts] = useState(0);
  if (!active && !drafts) return null;
  const group = <Drafts.Provider value={setDrafts}>{children}</Drafts.Provider>;
  return <div style={{ display: active ? "contents" : "none" }}>
    {virtual ? <Near like="virtual-stores" first={520} keep={drafts > 0}>{group}</Near> : group}
  </div>;
}

const NONE = "\u00a0";
const HOW = [["move", "백업 파일 옮기기"], ["copy", "백업 파일 복사하기"], ["leave", "백업 파일 안 옮기기"]] as const;
type Way = (typeof HOW)[number][0];
type Along = DepotView["uses"][number] & { to: string };

// What is typed that says where the store is.
const PLACE = ["storage", "dest", "driveFolder", "s3Region", "s3Bucket", "s3Prefix"];
const spot = (values: Record<string, unknown>) => { const { storage } = values; return JSON.stringify(PLACE.filter((name) => (name === "dest" ? storage === "folder" : name === "driveFolder" ? storage === "drive" : name === "storage" || (storage !== "folder" && storage !== "drive"))).map((name) => String(values[name] ?? "").trim())); };

// One store, with the same fields as a place of a backup. `depot`: none while it is only on the page; copy: for copies.
function One({ open, setOpen, shown, id, pc, copy, isNew, depot, title, jobs, lender, onGone }: { open: boolean; setOpen: (open: boolean, keep?: boolean) => void; shown: boolean; id: string; pc: string; copy: boolean; isNew?: boolean; depot?: DepotView; title: string; jobs: JobView[]; lender?: DepotView["drive"]; onGone: () => void }) {
  const protect = (event: React.MouseEvent) => {
    const button = (event.target as Element).closest<HTMLElement>('a, button[aria-haspopup="dialog"]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    explain(button, "가상 PC에서는 안 됨");
  };
  const form = useRef<HTMLFormElement>(null), head = useRef<HTMLSpanElement>(null);
  const before = useRef({ all: "", spot: "" });
  const [state, setState] = useState({ dirty: false, moved: false, dest: "" });
  const drafts = useContext(Drafts), dirty = !depot || state.dirty;
  useEffect(() => {
    if (!drafts || !dirty) return;
    drafts(n => n + 1);
    return () => drafts(n => n - 1);
  }, [drafts, dirty]);
  const [filled, setFilled] = useState<ReturnType<typeof filledIn>>();
  const [how, setHow] = useState<Way>("move");
  const [going, setGoing] = useState<Along[]>([]); // the backups that are on their way to the new folder
  const saveButton = useRef<HTMLButtonElement>(null);
  const [called, setCalled] = useState(""); // of one that is not saved yet; the program has the others
  const name = depot ? title : called || title, own = depot ? depot.name : called;
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  const uses = depot?.uses ?? [], admin = may("admin");
  const inUse = uses.length ? [tr("쓰는 백업이 있어 삭제 불가"), uses.map(nameOf).join(", ")].join("\n") : undefined;
  const job = { id: `depot-${id}`, pc: pc || undefined, type: "folder", method: "zip", name: "", source: "", address: "", program: "", dest: depot?.dest ?? "", drive: depot?.drive, days: 0, keep: 0, enabled: false } as Job;
  useOpeningChecks(form, job.id, shown && open && admin);
  const values = () => valuesIn(form.current!, form.current!.querySelector("[data-place]"));
  const rest = () => { const now = values(); before.current = { all: JSON.stringify(now), spot: spot(now) }; setState({ dirty: false, moved: false, dest: "" }); };
  useEffect(() => { const now = valuesIn(form.current!, form.current!.querySelector("[data-place]")); before.current = { all: JSON.stringify(now), spot: spot(now) }; }, []);
  const look_ = () => { if (!form.current) return; setFilled(filledIn(form.current)); const now = values(), next = { dirty: JSON.stringify(now) !== before.current.all, moved: spot(now) !== before.current.spot, dest: now.storage === "folder" ? String(now.dest ?? "").trim() : "" }; if (JSON.stringify(next) !== JSON.stringify(state)) { if (next.moved !== state.moved && uses.length) resize(form.current!.querySelector<HTMLElement>("[data-more]")!, () => setState(next)); else setState(next); } };
  const lies = filled ?? (depot ? filledOf(depot) : EMPTY), way = useWay(job.id, lies.address, depot?.drive); // what is filled in now, or what is saved
  const cloud = !!depot?.drive, moves = state.moved && uses.length > 0 && depot?.lacks !== "설정 필요";
  const along: Along[] = uses.map((u) => ({ ...u, to: state.dest ? join(state.dest, u.at.split(/[\\/]/).pop()!, pc) : "" }));

  async function save(fold = true) {
    const list = moves && !cloud ? along : [];
    const { wrong, failed, lacks, same } = await ask<{ wrong?: string[]; failed?: string[]; lacks?: string; same?: true }>(at(pc, `/api/depots/${id}`), "PUT", { ...values(), ...(copy && { copy }), ...(!depot && { name: called }), ...(moves && { files: cloud ? "leave" : how }) });
    for (const box of form.current!.querySelectorAll<HTMLInputElement>("[name=clientSecret], [name=s3SecretKey]")) box.value = ""; // saved, and never shown again
    rest();
    setFilled(undefined);
    if (!pc.startsWith(OURS) && how !== "leave") setGoing(list);
    const reason = wrong?.join(". ") || failed?.join(". ") || lacks;
    if (saveButton.current) explain(saveButton.current, reason || "저장됨", reason ? 3500 : 2000, 420);
    if (fold && !reason && !same) setOpen(false); // open while there is something to see
  }
  async function run(what: () => Promise<unknown>) {
    setBusy(true);
    await what().catch((e: Error) => {
      if (what === save) return notSaved(saveButton.current, e.message);
      const button = head.current?.querySelector("button");
      if (button) explain(button, e.message, 3500, 420);
    });
    setBusy(false);
  }
  const gone = async () => { setSure(false); if (depot) await ask(at(pc, `/api/depots/${id}`), "DELETE"); else onGone(); }; // a saved one goes when the program says so
  const others = useDepots(pc), twins = others.filter((one) => depot?.same?.includes(one.id));
  const rows = going.length ? going : moves && !cloud ? along : [];
  const word = !depot ? "" : depot.lacks === "연결 필요" ? "연결 필요" : depot.lacks ? "설정 필요" : depot.drive && depot.drive.connection ? "연결됨" : "사용 가능";

  return (
    <form ref={form} noValidate onInput={() => setTimeout(look_)} onSubmit={(e) => {
      e.preventDefault();
      if (!admin || busy) return;
      if (depot && !state.dirty) setOpen(false);
      else void run(save);
    }} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
      <Part arrow data-place={id} open={open} onOpen={setOpen}
        title={<h4 className={look.name}><Label name={copy ? permanentName(name) : name} own={copy ? permanentName(own) : own} about="공용 저장소 이름 변경" onKeep={!admin ? undefined : depot ? (called) => ask(at(pc, `/api/depots/${id}`), "PUT", { called }) : async (called) => setCalled(called)} />{isNew && <New />}{depot?.lacks && depot.lacks !== word ? <Tip className={look.pill} data-bad head={depot.lacks}>{word}</Tip> : <span className={look.pill} data-bad={!!depot?.lacks || undefined} data-none={!word || undefined}>{word || NONE}</span>}</h4>}
        brief={<Lies account={depot && lies.storage === filledOf(depot).storage && <CloudAccount pc={pc} drive={depot.drive} of={storeAccount(id)} />} filled={lies} way={way} room={depot?.room} note={(!depot || state.dirty) && <em>저장 안 됨</em>} />}
        tools={admin && <span ref={head}>
          <button type="button" aria-description={inUse} {...block(busy && "저장하는 중", busy)}
            aria-expanded={sure || undefined} onClick={(e) => {
              if (inUse) return explainText(e.currentTarget, inUse, 3500, 420);
              if (depot) setSure(!sure);
              else void run(gone);
            }}><Sign of="remove" />삭제</button>
        </span>}>
        <div className={look.facts}>
          <div><small>남은 용량</small><Meter room={depot?.room} /></div>
          <div><small>{`쓰는 백업 ${uses.length}개`}</small><ul>{uses.map((u) => <Tip as="li" key={`${u.job} ${u.copy}`} head={u.at}><Icon type={u.type} /><span data-keep>{u.name}</span>{u.copy && !copy && <StoreRole copy />}</Tip>)}</ul></div>
        </div>
        <Guard busy={admin && busy} reason={!admin ? "권한 없음" : busy && "저장하는 중"}><fieldset className={look.lock} {...(pc.startsWith(OURS) && { onClickCapture: protect, onAuxClickCapture: protect })}>
          <Keep value={() => save(!copy)}><PlaceFields copy={copy} job={job} place={id} lender={lender} method="zip" connection={depot?.drive?.connection} onStore={() => setTimeout(look_)} /></Keep>
          <div data-more hidden={!moves && !going.length} className={look.more}>
            <h5>{going.length ? "옮기는 백업" : `함께 바뀌는 백업 ${uses.length}개`}</h5>
            {rows.length > 0 && <ul>{rows.map((u) => {
              const now = going.length ? jobs.find((j) => j.id === u.job)?.copying : undefined, end = now?.ended;
              return <li key={`${u.job} ${u.copy}`}><Icon type={u.type} /><b data-keep>{u.name}</b><span data-keep title={`${u.at} → ${u.to}`}>{`${u.at} → ${u.to || NONE}`}</span>{going.length > 0 && <em data-bad={(end && !end.good) || undefined}><i style={{ width: `${end ? 100 : (now?.share ?? 0) * 100}%` }} />{end ? (end.good ? "완료" : "실패") : now ? now.waiting ? "대기" : `${Math.floor(now.share * 100)}%` : NONE}</em>}</li>;
            })}</ul>}
            {!going.length && (cloud
              ? <p className={styles.soft}>클라우드는 백업 파일 옮기기 불가</p>
              : <div className={look.how} role="radiogroup" aria-label="있던 백업 파일">{HOW.map(([one, name]) => <label key={one}><input type="radio" checked={how === one} onChange={() => setHow(one)} /><span><b>{name}</b></span></label>)}</div>)}
          </div>
        </fieldset></Guard>
        {twins.length > 0 && <div className={styles.caution} role="status"><Caution /><div><b>같은 폴더를 쓰는 저장소</b><ul>{twins.map((one) => <li key={one.id} data-keep>{copy ? permanentName(one.title) : one.title}</li>)}</ul></div></div>}
        {admin && <footer className={look.foot}><p className={styles.soft} role="status">{state.dirty ? "저장하지 않은 내용 있음" : NONE}</p>{going.length > 0 && going.every((u) => jobs.find((j) => j.id === u.job)?.copying?.ended ?? true) && <button type="button" onClick={() => setGoing([])}>목록 닫기</button>}<button ref={saveButton} className={styles.primary} {...buttonState(busy && "저장하는 중", "busy")}>저장</button></footer>}
      </Part>
      {sure && !inUse && admin && <Bubble frame={head} onClose={() => setSure(false)}>
        <div className={styles.sure}>
          <b>{copy ? "공용 영구 저장소 삭제" : "공용 백업 저장소 삭제"}</b>
          <div>
            <button type="button" onClick={() => setSure(false)}>취소</button>
            <button type="button" className={styles.primary} onClick={() => void run(gone)}>확인</button>
          </div>
        </div>
      </Bubble>}
    </form>
  );
}

// What stands in the list. gone: it is folding away; enter: it came while the list was there, so it unfolds; isNew: it was added here, and says so until another page is opened.
type Row = { id: string; open: boolean; depot?: DepotView; gone?: true; enter?: true; isNew?: true };
const rowOf = (pc: string, enter?: true) => {
  const saved = readFolds();
  return (depot: DepotView): Row => ({ id: depot.id, depot, enter, open: saved[`depot ${pc} ${depot.id}`] ?? !!depot.lacks });
};
const merge = (rows: Row[], depots: DepotView[], pc: string): Row[] => [
  ...rows.map((row): Row => { const depot = depots.find((d) => d.id === row.id); return depot && !row.gone ? { ...row, depot } : row.depot ? { ...row, gone: true } : row; }),
  ...depots.filter((d) => !rows.some((row) => row.id === d.id)).map(rowOf(pc, true)),
];

// Mount each form on its first visit and keep its unsaved fields across pages.
function StoreSlot({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [visited, setVisited] = useState(active);
  if (!visited && active) setVisited(true);
  return visited ? <div hidden={!active}>{children}</div> : null;
}

// One of the two lists of a PC: the stores for places, or those for copies. They never mix.
function Side({ shown, pc, copy, told, jobs }: { shown: boolean; pc: PcView; copy: boolean; told?: DepotView[]; jobs: JobView[] }) {
  const mine = (all: DepotView[] = []) => all.filter((one) => isCopy(one) === copy);
  const [rows, setRows] = useState<Row[]>(() => mine(told).map(rowOf(pc.id)));
  const [last, setLast] = useState(told);
  if (told !== last) { setLast(told); setRows(merge(rows, mine(told), pc.id)); }
  const stay = rows.filter((row) => !row.gone), going = rows.length > stay.length;
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(stay.length / STORES_PER_PAGE));
  const [all, turn] = usePageTurn<HTMLElement>(setPage, pages);
  if (page > pages) setPage(pages);
  const positions = new Map(stay.map(({ id }, i) => [id, i]));
  // A new store may also arrive while the PC is folded. Initial loads and reconnects keep its saved state.
  const seen = useRef<Set<string> | undefined>(undefined);
  useEffect(() => {
    const before = seen.current, side = all.current;
    seen.current = pc.online && told ? new Set(rows.map((row) => row.id)) : undefined;
    if (!before || !seen.current || !side?.closest("[inert]")) return;
    const added = rows.find((row) => row.depot && !row.gone && !before.has(row.id));
    if (!added) return;
    setPage(Math.floor(rows.filter(row => !row.gone).indexOf(added) / STORES_PER_PAGE) + 1);
    requestAnimationFrame(() => {
      const target = side.querySelector<HTMLElement>(`[data-place="${CSS.escape(added.id)}"]`);
      if (!target?.isConnected) return;
      flushSync(() => unfold(side));
      arrive(target);
    });
  }, [all, pc.online, told, rows]);
  // Out of the page once it has folded away: then it takes no room any more, so nothing moves.
  useEffect(() => {
    if (!going) return;
    const timer = setTimeout(() => setRows((now) => now.filter((row) => !row.gone)), TIME * 2);
    return () => clearTimeout(timer);
  }, [going, rows]);
  const lender = [...jobs, ...(told ?? [])].map((one) => one.drive).filter((d) => d?.hasSecret && !d.s3).sort((a, b) => Number(b!.connection === "ok") - Number(a!.connection === "ok"))[0];
  const old = !told || told.some((one) => one.copy === undefined); // an older version has one list for both
  const called = (n: number) => (copy ? `영구 저장소 ${n}` : `백업 저장소 ${n}`);
  function setOpen(ids: string[], open: boolean, keep = true) {
    const wanted = new Set(ids);
    setRows(now => now.map(row => wanted.has(row.id) ? { ...row, open } : row));
    if (keep) rememberFolds(ids.map(id => `depot ${pc.id} ${id}`), open);
  }
  function turnStores(open: boolean) {
    const panel = all.current?.closest<HTMLElement>(`.${look.all}`);
    if (panel) panel.style.minHeight = Math.max(0, window.innerHeight - panel.getBoundingClientRect().top) + "px";
    setOpen(stay.map(row => row.id), open);
  }
  function add() {
    const id = (pc.id.startsWith(OURS) ? OURS + "store-" : "") + Math.random().toString(36).slice(2).padEnd(8, "0").slice(0, 8);
    belongs(`depot-${id}`, pc.id);
    flushSync(() => {
      if (all.current) unfold(all.current);
      setPage(Math.floor(stay.length / STORES_PER_PAGE) + 1);
      setRows([...rows, { id, open: true, enter: true, isNew: true }]);
    });
    arrive(all.current?.querySelector<HTMLElement>(`[data-place="${id}"]`));
  }
  return (
    <section ref={all} className={look.side} data-storage data-side={copy ? "copy" : "backup"}>
      <header className={look.top}>
        <h3><Sign of={copy ? "copy" : "disk"} /><StoreRole big copy={copy} /><span>설정</span></h3>
        <div className={look.actions}>
          {stay.length > 0 && <Sift fold={{ on: stay.some(row => row.open), onChange: turnStores }} />}
          {may("admin") && <button type="button" {...block(old && (pc.online ? "이 PC의 프로그램 버전업 필요" : "연결 끊김"))} onClick={add}><Sign of="add" />{`저장소 추가 (${stay.length}개)`}</button>}
        </div>
      </header>
      {/* The room between the boxes is inside of what folds, so that it goes with them. */}
      <div className={look.rows}>
        <Fold open={!stay.length}><p className={look.empty}>{!old ? "등록된 저장소 없음" : pc.online ? "이 PC의 프로그램 버전업 필요" : NONE}</p></Fold>
        {rows.map(({ id, open, depot, gone, enter, isNew }, i) => {
          const position = positions.get(id) ?? i;
          const active = Math.floor(position / STORES_PER_PAGE) + 1 === page;
          return <StoreSlot key={id} active={active}>
            <Fold open={!gone} enter={enter}><div className={look.row}><One open={open} setOpen={(next, keep) => setOpen([id], next, keep)} shown={shown && active && !gone} id={id} pc={pc.id} copy={copy} isNew={isNew} depot={depot} title={depot?.title ?? called(position + 1)} jobs={jobs} lender={lender !== depot?.drive ? lender : undefined} onGone={() => setRows((now) => now.map((row) => (row.id === id ? { ...row, gone: true } : row)))} /></div></Fold>
          </StoreSlot>;
        })}
      </div>
      <PageNumbers page={page} pages={pages} onPage={turn} />
    </section>
  );
}

// What goes to the stores of a virtual PC: its cards are not here.
type Uses = Record<string, DepotView["uses"]>;
function useUses(pc: PcView, active: boolean): Uses {
  const { id } = pc, [uses, setUses] = useState<Uses>({}), only = useMemo(() => [pc], [pc]), key = useCrowd(only, false)?.key ?? "";
  useEffect(() => {
    if (!active || !key) return;
    let left = false;
    void (async () => {
      const all: Uses = {};
      for (let at: number | undefined = 0; at !== undefined && !left;) {
        const page: { uses: Uses; next?: number } = await askAll(`/api/cards/uses?pc=${id}&at=${at}`, { hide: "" });
        for (const [depot, its] of Object.entries(page.uses)) all[depot] = [...all[depot] ?? [], ...its];
        at = page.next;
      }
      if (!left) setUses(all);
    })().catch(() => { /* asked again with the next change */ });
    return () => { left = true; };
  }, [id, key, active]);
  return key ? uses : NO_USES;
}
const NO_USES: Uses = {};

// The stores of one PC, in the frame that the settings of a card have.
type StoreFolds = Pick<ReturnType<typeof useFolds>, "isOpen" | "setOne">;
function Group({ pc, several, jobs, active, folds }: { folds: StoreFolds; active: boolean; pc: PcView; several: boolean; jobs: JobView[] }) {
  const depots = useContext(Depots)[pc.id];
  const uses = useUses(pc, active), told = useMemo(() => pc.id.startsWith(OURS) ? depots?.map((d) => ({ ...d, uses: uses[d.id] ?? [] })) : depots, [depots, pc.id, uses]);
  const its = { pc, told, jobs };
  const box = useRef<HTMLElement>(null);
  const id = `stores pc ${pc.id}`, open = folds.isOpen(id);
  const setOpen = (next: boolean) => folds.setOne(id, next);
  useUnfold(box, () => { if (!open) setOpen(true); });
  const here = () => visit(pc.id);
  return (
    <Pc.Provider value={{ pc: pc.id }}>
      <div className={`${styles.settings} ${look.pc}`} onPointerDownCapture={here} onFocusCapture={here}>
        <section ref={box} className={styles.form} aria-label={pc.name}>
          <h2 className={look.heading}>
            <button type="button" className={styles.cap} aria-expanded={open} onClick={() => setOpen(!open)}>
              <Sign of={several ? "pc" : "folder"} /><span>{several ? pc.name : "공용 저장소"}</span>
              {several && <State online={pc.online} />}
              <Arrow open={open} />
            </button>
          </h2>
          <Fold open={open}>
            <div className={look.sides}>
              <Guard reason={!pc.online && "연결 끊김"}>
                <Side shown={active && open && pc.online} copy={false} {...its} />
                <hr className={styles.storeDivider} />
                <Side shown={active && open && pc.online} copy {...its} />
              </Guard>
            </div>
          </Fold>
        </section>
      </div>
    </Pc.Provider>
  );
}

// The page "공용 저장소 설정": folders and clouds that are set up once, for all backups of a PC.
export default function Stores({ list, panel, folds, ...its }: { panel: React.RefObject<HTMLDivElement | null>; folds: StoreFolds; list: PcView[]; several: boolean; jobs: JobView[] }) {
  useEffect(() => { const before = visited(); return () => visit(before); }, []);
  const byPc = useMemo(() => Map.groupBy(its.jobs, (job) => job.pc ?? ""), [its.jobs]);
  const selection = JSON.stringify(list.map(pc => pc.id));
  const [current, setCurrent] = useState({ selection, page: 1, height: 0 });
  if (current.selection !== selection) setCurrent({ selection, page: 1, height: 0 });
  const pages = Math.ceil(list.length / PCS_PER_PAGE);
  const changePage = (page: number) => {
    const height = Math.max(0, window.innerHeight - panel.current!.getBoundingClientRect().top);
    setCurrent({ selection, page, height });
  };
  return (
    <div ref={panel} className={look.all} aria-label="공용 저장소 설정"
      style={its.several ? { overflowAnchor: "none", alignContent: "start", minHeight: current.height } : undefined}>
      <PageNumbers boxed page={current.page} pages={pages} onPage={changePage} />
      {list.map((pc, i) => {
        const active = Math.floor(i / PCS_PER_PAGE) + 1 === current.page;
        return <PageGroup key={pc.id} active={active} virtual={pc.id.startsWith(OURS)}>
          <Group folds={folds} pc={pc} several={its.several} jobs={byPc.get(pc.id) ?? []} active={active} />
        </PageGroup>;
      })}
    </div>
  );
}
