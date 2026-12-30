import { useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { DepotView, Job, JobView, PcView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { Depots, isCopy, join, kindOf, Pc } from "./depots";
import { useFold } from "./folds";
import Fold from "./Fold";
import { bytes } from "./format";
import Icon, { Sign } from "./Icon";
import { Keep } from "./keep";
import Label from "./Label";
import Mark from "./Mark";
import { at, belongs, may, visit, visited } from "./me";
import Meter from "./Meter";
import State from "./Online";
import Part from "./Part";
import { resize } from "./resize";
import { TIME } from "./slide";
import { PlaceFields } from "./Storage";
import look from "./StoreTab.module.css";
import { travel } from "./travel";
import { valuesIn } from "./values";

const NONE = "\u00a0";
const LONG = 14; // letters of a name in a button
const HOW = [["move", "백업 파일 옮기기", "새 위치로 옮기고 원래 위치에서 삭제"], ["copy", "백업 파일 복사하기", "새 위치로 복사하고 원래 위치에도 유지"], ["leave", "백업 파일 안 옮기기", "새 위치에서 처음부터 시작"]] as const;
type Way = (typeof HOW)[number][0];
type Along = DepotView["uses"][number] & { to: string };

// What is typed that says where the store is.
const PLACE = ["storage", "dest", "driveFolder", "s3Region", "s3Bucket", "s3Prefix"];
const spot = (values: Record<string, unknown>) => { const { storage } = values; return JSON.stringify(PLACE.filter((name) => (name === "dest" ? storage === "folder" : name === "driveFolder" ? storage === "drive" : name === "storage" || (storage !== "folder" && storage !== "drive"))).map((name) => String(values[name] ?? "").trim())); };

// One store, with the same fields as a place of a backup. `depot`: none while it is only on the page; copy: for copies.
function One({ id, pc, copy, depot, title, jobs, lender, onGone, onShow }: { id: string; pc: string; copy: boolean; depot?: DepotView; title: string; jobs: JobView[]; lender?: DepotView["drive"]; onGone: () => void; onShow: (job: JobView) => void }) {
  const form = useRef<HTMLFormElement>(null), head = useRef<HTMLSpanElement>(null);
  // One that is new or still lacks something starts open, the others folded.
  const [open, setOpen] = useFold(`depot ${pc} ${id}`, !depot || !!depot.lacks);
  const before = useRef({ all: "", spot: "" });
  const [state, setState] = useState({ dirty: false, moved: false, dest: "" });
  const [how, setHow] = useState<Way>("move");
  const [going, setGoing] = useState<Along[]>([]); // the backups that are on their way to the new folder
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  const [called, setCalled] = useState(""); // of one that is not saved yet; the program has the others
  const name = depot ? title : called || title;
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  const uses = depot?.uses ?? [], admin = may("admin");
  const job = { id: `depot-${id}`, pc: pc || undefined, type: "folder", method: "zip", name: "", source: "", address: "", program: "", dest: depot?.dest ?? "", drive: depot?.drive, days: 0, keep: 0, enabled: false } as Job;
  const values = () => valuesIn(form.current!, form.current!.querySelector("[data-place]"));
  const rest = () => { const now = values(); before.current = { all: JSON.stringify(now), spot: spot(now) }; setState({ dirty: false, moved: false, dest: "" }); };
  useEffect(() => { const now = valuesIn(form.current!, form.current!.querySelector("[data-place]")); before.current = { all: JSON.stringify(now), spot: spot(now) }; }, []);
  const look_ = () => { setSaid((was) => (was && !was.good ? null : was)); const now = values(), next = { dirty: JSON.stringify(now) !== before.current.all, moved: spot(now) !== before.current.spot, dest: now.storage === "folder" ? String(now.dest ?? "").trim() : "" }; if (JSON.stringify(next) !== JSON.stringify(state)) { if (next.moved !== state.moved && uses.length) resize(form.current!.querySelector<HTMLElement>("[data-more]")!, () => setState(next)); else setState(next); } };
  const cloud = !!depot?.drive, moves = state.moved && uses.length > 0;
  const along: Along[] = uses.map((u) => ({ ...u, to: state.dest ? join(state.dest, u.at.split(/[\\/]/).pop()!, pc) : "" }));

  async function save() {
    const list = moves && !cloud ? along : [];
    const { wrong, failed, lacks } = await ask<{ wrong?: string[]; failed?: string[]; lacks?: string }>(at(pc, `/api/depots/${id}`), "PUT", { ...values(), ...(copy && { copy }), ...(!depot && { name: called }), ...(moves && { files: cloud ? "leave" : how }) });
    for (const box of form.current!.querySelectorAll<HTMLInputElement>("[name=clientSecret], [name=s3SecretKey]")) box.value = ""; // saved, and never shown again
    rest();
    if (how !== "leave") setGoing(list);
    setSaid(wrong ? { text: wrong.join(". "), good: false } : failed ? { text: failed.join(". "), good: false } : { text: lacks ? `저장 완료. ${lacks}` : "저장 완료", good: true });
  }
  async function run(what: () => Promise<unknown>) {
    setBusy(true);
    setSaid(null);
    await what().catch((e: Error) => setSaid({ text: e.message, good: false }));
    setBusy(false);
  }
  const gone = async () => { setSure(false); if (depot) await ask(at(pc, `/api/depots/${id}`), "DELETE"); else onGone(); }; // a saved one goes when the program says so
  const rows = going.length ? going : moves && !cloud ? along : [];
  const word = !depot ? "" : depot.lacks === "연결 필요" ? "연결 필요" : depot.lacks ? "설정 필요" : depot.drive && depot.drive.connection ? "연결됨" : "사용 가능";

  return (
    <form ref={form} noValidate onInput={() => setTimeout(look_)} onSubmit={(e) => { e.preventDefault(); void run(save); }} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
      <Part arrow data-place={id} open={open} onOpen={setOpen}
        title={<h4 className={look.name}><Mark drive={depot?.drive} size={20} /><Label name={name} own={depot ? depot.name : called} about="공용 저장소 이름 변경" onKeep={!admin ? undefined : depot ? (called) => ask(at(pc, `/api/depots/${id}`), "PUT", { called }) : async (called) => setCalled(called)} /><span className={look.pill} data-bad={!!depot?.lacks || undefined} data-none={!word || undefined} title={depot?.lacks || undefined}>{word || NONE}</span></h4>}
        brief={<>{(!depot || state.dirty) && <em>저장 안 됨</em>}{depot && <span data-keep title={depot.drive ? undefined : depot.dest}>{depot.drive ? kindOf(depot) : depot.dest}</span>}{!!depot?.room?.total && <b>{`남은 용량 ${bytes(depot.room.free!)}`}</b>}</>}
        tools={admin && <span ref={head}><button type="button" disabled={busy || uses.length > 0} aria-expanded={sure || undefined} title={uses.length ? "쓰는 백업이 있어 삭제 불가" : undefined} onClick={() => (depot ? setSure(!sure) : void run(gone))}><Sign of="remove" />삭제</button></span>}>
        {sure && <Bubble frame={head} onClose={() => setSure(false)}><div className={styles.sure}><b>{copy ? "공용 복사 저장소 삭제" : "공용 백업 저장소 삭제"}</b><p>목록에서만 삭제. 폴더와 클라우드의 파일은 유지</p><div><button type="button" onClick={() => setSure(false)}>취소</button><button type="button" className={styles.danger} onClick={() => void run(gone)}>삭제</button></div></div></Bubble>}
        <div className={look.facts}>
          <div><small>남은 용량</small><Meter room={depot?.room} /></div>
          <div><small>{`쓰는 백업 ${uses.length}개`}</small><ul>{uses.map((u) => { const its = jobs.find((j) => j.id === u.job); return <li key={`${u.job} ${u.copy}`}><button type="button" title={u.at} disabled={!its} onClick={() => its && onShow(its)}><Icon type={u.type} /><span data-keep>{u.name}</span>{u.copy && !copy && <i>복사 저장소</i>}</button></li>; })}</ul></div>
        </div>
        <fieldset className={look.lock} disabled={!admin || busy}>
          <Keep value={save}><PlaceFields root copy={copy} job={job} place={id} lender={lender} method="zip" connection={depot?.drive?.connection} onStore={() => setTimeout(look_)} /></Keep>
          <div data-more hidden={!moves && !going.length} className={look.more}>
            <h5>{going.length ? "옮기는 백업" : `함께 바뀌는 백업 ${uses.length}개`}</h5>
            {rows.length > 0 && <ul>{rows.map((u) => {
              const now = going.length ? jobs.find((j) => j.id === u.job)?.copying : undefined, end = now?.ended;
              return <li key={`${u.job} ${u.copy}`}><Icon type={u.type} /><b data-keep>{u.name}</b><span data-keep title={`${u.at} → ${u.to}`}>{`${u.at} → ${u.to || NONE}`}</span>{going.length > 0 && <em data-bad={(end && !end.good) || undefined}><i style={{ width: `${end ? 100 : (now?.share ?? 0) * 100}%` }} />{end ? (end.good ? "완료" : "실패") : now ? now.waiting ? "대기" : `${Math.floor(now.share * 100)}%` : NONE}</em>}</li>;
            })}</ul>}
            {!going.length && (cloud
              ? <p className={styles.soft}>있던 백업 파일은 원래 위치에 남고, 새 위치에는 다음 백업부터 저장. 클라우드는 백업 파일 옮기기 불가</p>
              : <><div className={look.how} role="radiogroup" aria-label="있던 백업 파일">{HOW.map(([one, name, about]) => <label key={one}><input type="radio" checked={how === one} onChange={() => setHow(one)} /><span><b>{name}</b>{about}</span></label>)}</div><p className={styles.soft}>백업 하나씩 차례로 진행. 실패한 백업은 원래 위치를 개별로 계속 사용</p></>)}
          </div>
        </fieldset>
        {admin && <footer className={look.foot}><p className={state.dirty && said?.good !== false ? styles.soft : said?.good ? styles.ok : styles.failed} role="status">{(said?.good === false && said.text) || (state.dirty ? "저장하지 않은 내용 있음" : said?.text) || NONE}</p>{going.length > 0 && going.every((u) => jobs.find((j) => j.id === u.job)?.copying?.ended ?? true) && <button type="button" onClick={() => setGoing([])}>목록 닫기</button>}<button className={styles.primary} title={name} disabled={busy || (!!depot && !state.dirty)}>{`${name.length > LONG ? `${name.slice(0, LONG).trimEnd()}…` : name} 저장`}</button></footer>}
      </Part>
    </form>
  );
}

// What stands in the list. gone: it is folding away; enter: it came while the list was there, so it unfolds.
type Row = { id: string; depot?: DepotView; gone?: true; enter?: true };
const merge = (rows: Row[], depots: DepotView[]): Row[] => [
  ...rows.map((row): Row => { const depot = depots.find((d) => d.id === row.id); return depot && !row.gone ? { ...row, depot } : row.depot ? { ...row, gone: true } : row; }),
  ...depots.filter((d) => !rows.some((row) => row.id === d.id)).map((depot): Row => ({ id: depot.id, depot, enter: true })),
];

// One of the two lists of a PC: the stores for places, or those for copies. They never mix.
function Side({ pc, copy, told, jobs, onShow }: { pc: PcView; copy: boolean; told?: DepotView[]; jobs: JobView[]; onShow: (job: JobView) => void }) {
  const mine = (all: DepotView[] = []) => all.filter((one) => isCopy(one) === copy);
  const [rows, setRows] = useState<Row[]>(() => mine(told).map((depot) => ({ id: depot.id, depot })));
  const [last, setLast] = useState(told);
  if (told !== last) { setLast(told); setRows(merge(rows, mine(told))); }
  const all = useRef<HTMLElement>(null);
  const stay = rows.filter((row) => !row.gone), going = rows.length > stay.length;
  // Out of the page once it has folded away: then it takes no room any more, so nothing moves.
  useEffect(() => {
    if (!going) return;
    const timer = setTimeout(() => setRows((now) => now.filter((row) => !row.gone)), TIME * 2);
    return () => clearTimeout(timer);
  }, [going, rows]);
  const lender = [...jobs, ...(told ?? [])].map((one) => one.drive).filter((d) => d?.hasSecret && !d.s3).sort((a, b) => Number(b!.connection === "ok") - Number(a!.connection === "ok"))[0];
  const old = !told || told.some((one) => one.copy === undefined); // an older version has one list for both
  const called = (n: number) => (copy ? `복사 저장소 ${n}` : `백업 저장소 ${n}`);
  function add() {
    const id = Math.random().toString(36).slice(2).padEnd(8, "0").slice(0, 8);
    belongs(`depot-${id}`, pc.id);
    flushSync(() => setRows([...rows, { id, enter: true }]));
    const box = all.current?.querySelector<HTMLElement>(`[data-place="${id}"]`);
    if (box) travel(box);
  }
  return (
    <section ref={all} className={look.side} data-storage data-side={copy ? "copy" : "backup"}>
      <header className={look.top}>
        <h3><Sign of={copy ? "copy" : "disk"} />{copy ? "복사 저장소 설정" : "백업 저장소 설정"}</h3>
        <p>{copy ? "백업 설정의 복사 저장소에서만 선택. 폴더만 가능" : "백업 설정의 백업 저장소에서만 선택"}</p>
        {may("admin") && <button type="button" disabled={old} onClick={add}><Sign of="add" />{`저장소 추가 (${stay.length}개)`}</button>}
      </header>
      {/* The room between the boxes is inside of what folds, so that it goes with them. */}
      <div className={look.rows}>
        <Fold open={!stay.length}><p className={look.empty}>{!old ? "등록된 저장소 없음" : pc.online ? "이 PC의 프로그램 버전업 필요" : NONE}</p></Fold>
        {rows.map(({ id, depot, gone, enter }) => (
          <Fold key={id} open={!gone} enter={enter}><div className={look.row}><One id={id} pc={pc.id} copy={copy} depot={depot} title={depot?.title ?? called(stay.findIndex((row) => row.id === id) + 1 || rows.length)} jobs={jobs} lender={lender !== depot?.drive ? lender : undefined} onGone={() => setRows((now) => now.map((row) => (row.id === id ? { ...row, gone: true } : row)))} onShow={onShow} /></div></Fold>
        ))}
      </div>
    </section>
  );
}

// The stores of one PC, in the frame that the settings of a card have.
function Group({ pc, several, jobs, onShow }: { pc: PcView; several: boolean; jobs: JobView[]; onShow: (job: JobView) => void }) {
  const its = { pc, told: useContext(Depots)[pc.id], jobs: jobs.filter((j) => (j.pc ?? "") === pc.id), onShow };
  const here = () => visit(pc.id);
  return (
    <Pc.Provider value={{ pc: pc.id }}>
      <div className={`${styles.settings} ${look.pc}`} inert={!pc.online} data-away={!pc.online || undefined} onPointerDownCapture={here} onFocusCapture={here}>
        <section className={styles.form} aria-label={pc.name}>
          <header className={styles.cap}><Sign of={several ? "pc" : "folder"} /><h2>{several ? pc.name : "공용 저장소"}</h2><p>등록한 저장소는 모두 공용. 같은 PC의 모든 백업에서 선택 가능</p>{several && <State online={pc.online} />}</header>
          <Side copy={false} {...its} />
          <Side copy {...its} />
        </section>
      </div>
    </Pc.Provider>
  );
}

// The page "공용 저장소 설정": folders and clouds that are set up once, for all backups of a PC.
export default function Stores({ list, ...its }: { list: PcView[]; several: boolean; jobs: JobView[]; onShow: (job: JobView) => void }) {
  useEffect(() => { const before = visited(); return () => visit(before); }, []);
  return <div className={look.all} aria-label="공용 저장소 설정">{list.map((pc) => <Group key={pc.id} pc={pc} {...its} />)}</div>;
}
