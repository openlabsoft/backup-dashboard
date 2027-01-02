import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tr } from "@/i18n";
import type { ExploreAbout, ExploreAsk, ExploreEntry, ExplorePage, ExploreRole, ExploreSet, ExploreStep } from "@/lib/explore-types";
import { freeName, TAKEN } from "@/lib/free-name";
import { ask } from "../ask";
import shell from "../Backups.module.css";
import { Tiny } from "../Egg";
import { block, explain, invalid } from "../explain";
import { bytes, time } from "../format";
import Icon, { Sign } from "../Icon";
import { nameOf, TYPE_NAME } from "../kinds";
import Popup from "../Popup";
import StoreRole from "../StoreRole";
import { Bar } from "./Drives";
import { aboutOf } from "./own";
import { Folder, Glyph } from "./signs";
import type { Explorer } from "./state";
import { made as keepMade } from "./steps";
import styles from "./Windows.module.css";
import Picture from "./Picture";
import { countWord, insideWord, kindWord, sizeWord, sumOf } from "./words";

// The windows of the menus. They stand outside of the page, with the buttons and fields of the dashboard.
export const Outside = ({ children }: { children: React.ReactNode }) => createPortal(<div className={shell.main} style={{ display: "contents" }}>{children}</div>, document.body);

// What is there already with this word in its name.
const PAGES = 20; // that are read for it at most
async function namesLike(pc: string, path: string, word: string) {
  const names: string[] = [];
  for (let after: string | undefined, i = 0; i < PAGES; i++) {
    const page = await ask<ExplorePage>("/api/explore/list", "POST", { path, word, after } satisfies ExploreAsk, pc);
    names.push(...page.entries.map((one) => one.name));
    if (!(after = page.next)) break;
  }
  return names;
}

// A new folder in the folder `into`. It begins with a name that is not there yet.
export function NewFolder({ x, pc, into, onMade, onClose }: { x: Explorer; pc: string; into: ExploreStep; onMade: (made: ExploreStep) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [usual] = useState(() => tr("새 폴더")), box = useRef<HTMLInputElement>(null), { path } = into;
  useEffect(() => {
    let gone = false;
    box.current!.select();
    namesLike(pc, path, usual).then((taken) => {
      const field = box.current;
      if (gone || !field || field.value !== usual) return; // somebody typed meanwhile
      field.value = freeName(usual, taken);
      field.select();
    }, () => { /* it is told when the folder is made */ });
    return () => { gone = true; };
  }, [pc, path, usual]);
  async function make(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const field = e.currentTarget.elements.namedItem("name") as HTMLInputElement, name = field.value.trim();
    if (!name) return explain(field, "빈칸");
    setBusy(true);
    try {
      const made = await ask<ExploreStep>("/api/explore/folder", "POST", { path, name }, pc);
      await keepMade(pc, made.path, made.name);
      onMade(made);
      onClose();
      x.refresh();
    } catch (e) { const { message } = e as Error; setBusy(false); field.select(); explain(field, message, message === TAKEN ? 60_000 : undefined); } // until the name is changed
  }
  return (
    <Outside>
      <Popup title="새 폴더" sign="folder" onClose={onClose}>
        <form onSubmit={(e) => void make(e)} onInvalid={invalid}>
          <p className={styles.into}><Folder size={20} /><b data-keep>{into.name}</b><small data-keep>{x.pcName(pc)}</small></p>
          <label>폴더 이름<input ref={box} name="name" defaultValue={usual} required maxLength={200} autoComplete="off" spellCheck={false} autoFocus /></label>
          <div className={styles.end}><button type="button" onClick={onClose}>취소</button><button className="primary" data-go {...block(busy && "만드는 중", true)}>만들기</button></div>
        </form>
      </Popup>
    </Outside>
  );
}

// What lies inside may still be looked at: it is asked for again a few times.
const AGAIN = 2000, TIMES = 10;
function useAbout(pc: string, path?: string) {
  const [got, setGot] = useState<{ about?: ExploreAbout; problem?: string }>({});
  useEffect(() => {
    if (!path) return;
    let gone = false, left = TIMES, timer: ReturnType<typeof setTimeout>;
    const look = () => aboutOf(pc, path).then((about) => {
      if (gone) return;
      setGot({ about });
      if (about.bytes !== null && about.entry.inside === "looks" && --left > 0) timer = setTimeout(() => void look(), AGAIN);
    }, (e: Error) => { if (!gone) setGot((was) => ({ ...was, problem: e.message })); });
    void look();
    return () => { gone = true; clearTimeout(timer); };
  }, [pc, path]);
  return got;
}
const Head = ({ sign, name, sub, role }: { sign: React.ReactNode; name: React.ReactNode; sub?: string; role?: React.ReactNode }) => <div className={styles.head}>{sign}<span><b>{name}</b>{sub && <small data-keep>{sub}</small>}{role}</span></div>;
const Roominess = ({ of: { total, free } }: { of: { total: number | null; free: number | null } }) => (total && free !== null ? <div className={styles.room}><Bar share={1 - free / total} /><p><span>{`사용 중 ${bytes(total - free)}`}</span><span>{`남은 용량 ${bytes(free)}`}</span><span>{`전체 ${bytes(total)}`}</span></p></div> : null);
const DRILL = { ok: "성공", failed: "실패", skipped: "건너뜀" };
const two = (folders: number | null, files: number | null) => (folders === null || files === null ? "확인 불가" : `폴더 ${folders}개, 파일 ${files}개`);

// The properties of one file or folder, or of all that are chosen. way: the folders that it lies in.
export function About({ x, pc, path, its, way, onClose }: { x: Explorer; pc: string; path: string; its: ExploreEntry[]; way: string; onClose: () => void }) {
  const many = its.length > 1, { about, problem } = useAbout(pc, many ? undefined : path), one = about?.entry ?? its[0], file = one?.file;
  const unknown = many && its.some((each) => each.bytes === null);
  const rows: [string, React.ReactNode][] = many ? [["안에 있는 것", countWord(its)], ["용량", unknown ? "확인 중" : bytes(sumOf(its))]] : !one ? [] : [
    ["종류", kindWord(one)],
    ...(file ? [["백업 카드", <span key="card" data-keep>{file.card.name}</span>], ["백업한 날짜", file.at ? time(file.at) : ""], ["나눈 파일", file.parts ? `${file.parts}개` : ""], ["복원 테스트", file.drill ? DRILL[file.drill] : ""], ["메모", file.note ?? ""], ["잠금", file.lock ? "잠김" : ""]] as [string, React.ReactNode][] : []),
    ...(one.folder ? [["안에 있는 것", insideWord(one.inside)], ["하위 폴더까지", about ? two(about.folders, about.files) : problem ? "" : "확인 중"]] as [string, React.ReactNode][] : []),
    ["용량", about ? (about.bytes === null ? "확인 불가" : bytes(about.bytes)) : one.folder && one.bytes === null ? (problem ? "" : "확인 중") : sizeWord(one.bytes)],
    ["만든 날짜", about?.made ? time(about.made) : ""], ["바뀐 날짜", one.at ? time(one.at) : ""],
  ];
  const reason = !many && one && (!one.folder && !file ? "" : one.no?.move || one.no?.delete);
  return (
    <Outside>
      <Popup title="속성" sign="report" onClose={onClose}>
        <div className={styles.about}>
          {many ? <Head sign={<span className={styles.eggs}>{its.slice(0, 3).map((each) => (each.file ? <Tiny key={each.path} of={each.file.shape} /> : <Picture key={each.path} of={each} size={34} />))}</span>} name={`${its.length}개 선택`} sub={way} />
            : one && <Head sign={file ? <span className={styles.eggs}><Tiny of={file.shape} /></span> : <Picture of={one} size={52} />} name={<span data-keep>{one.name}</span>} sub={way} role={one.store && <StoreRole copy={one.store.role === "permanent"} shared={one.store.shared} />} />}
          <dl>
            <div><dt>위치</dt><dd className={styles.pc}><Sign of="pc" /><span data-keep>{x.pcName(pc)}</span></dd></div>
            {rows.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
          </dl>
          {reason && <p className={styles.reason}>{reason}</p>}
          {problem && <p className={styles.wrong} role="alert">{problem}</p>}
          {!one && !problem && <p className={styles.wait}>여는 중</p>}
          {about?.drive && <Roominess of={about.drive} />}
          {!!about?.cards.length && <><h3>사용하는 백업 카드</h3><ul className={styles.chips}>{about.cards.map((card) => <li key={card.id} data-kind={card.type}><i><Icon type={card.type} /></i><span data-keep>{card.name}</span></li>)}</ul></>}
          <div className={styles.end}><button type="button" data-go className="primary" onClick={onClose}>닫기</button></div>
        </div>
      </Popup>
    </Outside>
  );
}

// A folder becomes a store: which kind, and for which backups.
export function SetStore({ x, pc, folder, onClose }: { x: Explorer; pc: string; folder: ExploreStep; onClose: () => void }) {
  const [role, setRole] = useState<ExploreRole>("permanent"), [shared, setShared] = useState(false), [cards, setCards] = useState<string[]>([]), [busy, setBusy] = useState(false);
  const [page, setPage] = useState<ExplorePage>(), [problem, setProblem] = useState(""), { about } = useAbout(pc, folder.path);
  useEffect(() => {
    let gone = false;
    ask<ExplorePage>("/api/explore/list", "POST", { path: folder.path }, pc).then((got) => { if (!gone) setPage(got); }, (e: Error) => { if (!gone) setProblem(e.message); });
    return () => { gone = true; };
  }, [pc, folder.path]);
  const jobs = x.jobs.filter((job) => (job.pc ?? "") === pc && !job.draft), why = problem || (!page ? "여는 중" : page.into || (!shared && !cards.length ? "백업 카드 선택 필요" : ""));
  // One that is only for a card is the store of backups of that card alone.
  const alone = role === "backup", turn = (id: string) => setCards((was) => (alone ? [id] : was.includes(id) ? was.filter((one) => one !== id) : [...was, id]));
  async function keep(at: HTMLElement) {
    setBusy(true);
    try {
      await ask("/api/explore/store", "POST", { path: folder.path, role, name: folder.name, shared, cards: shared ? [] : cards } satisfies ExploreSet, pc);
      onClose();
      x.refresh();
    } catch (e) { setBusy(false); explain(at, (e as Error).message, 4000); }
  }
  return (
    <Outside>
      <Popup title="저장소로 설정" sign="folder" kept onClose={onClose}>
        <div className={styles.about}>
          <Head sign={<Folder size={52} />} name={<span data-keep>{folder.name}</span>} sub={[page?.way.map((step) => step.name).join(" › "), x.pcName(pc)].filter(Boolean).join(", ")} />
          {(problem || page?.into) && <p className={styles.reason} role="alert">{problem || page?.into}</p>}
          <fieldset><legend>저장소 종류</legend><div className={styles.kinds}>{(["backup", "permanent"] as const).map((one) => <label key={one}><input type="radio" name="role" checked={role === one} onChange={() => { setRole(one); if (one === "backup") setCards((was) => was.slice(0, 1)); }} /><StoreRole copy={one === "permanent"} /></label>)}</div></fieldset>
          <fieldset><legend>사용할 곳</legend>
            <div className={styles.scope}>{[false, true].map((all) => <button key={String(all)} type="button" aria-pressed={shared === all} onClick={() => setShared(all)}>{all ? <Glyph of="cloud" size={16} /> : <Sign of="cards" />}{all ? "공용" : "백업 카드 선택"}</button>)}</div>
            {!shared && (jobs.length ? <ul className={styles.cards}>{jobs.map((job) => <li key={job.id} data-kind={job.type}><label><input type={alone ? "radio" : "checkbox"} name="card" checked={cards.includes(job.id)} onChange={() => turn(job.id)} /><i><Icon type={job.type} /></i><b data-keep>{nameOf(job)}</b><small>{TYPE_NAME[job.type]}</small></label></li>)}</ul> : <p className={styles.wait}>이 PC에 백업 카드 없음</p>)}
          </fieldset>
          {about?.drive && <Roominess of={about.drive} />}
          <div className={styles.end}><button type="button" onClick={onClose}>취소</button><button type="button" data-go className="primary" {...block(busy ? "저장 중" : why, busy)} onClick={(e) => void keep(e.currentTarget)}>저장소로 설정</button></div>
        </div>
      </Popup>
    </Outside>
  );
}
