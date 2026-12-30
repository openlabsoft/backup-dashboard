import { tr } from "@/i18n";
import { explain, missing, buttonState } from "./explain";
import { useContext, useRef, useState } from "react";
import { folderFor, storeSub } from "@/lib/places";
import type { Drive, Job, JobView, Store } from "@/lib/types";
import { check } from "./check";
import { useOpeningCheck } from "./opening-check";
import { placeOf } from "./values";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { join, kindOf, offered, useDepots } from "./depots";
import { Sign } from "./Icon";
import { Keep } from "./keep";
import { at, may } from "./me";
import { Road } from "./Lies";
import { cut, filledOf, inDepot, pathOf, pathOfWay, wayIn, wholeOf } from "./folder-names";
import Meter from "./Meter";
import part from "./Part.module.css";
import { resize } from "./resize";
import look from "./StoreTab.module.css";

const WAYS = [[false, "개별 저장소"], [true, "공용 저장소"]] as const;

// Whether a place belongs to this backup alone or is taken from the stores that all backups can use. It stands in the title line of the place. What was typed or chosen for the other one stays.
export function Whose({ share, name, onShare }: { share: boolean; name: string; onShare: (share: boolean) => void }) {
  return (
    <div className={part.whose} role="radiogroup" aria-label="개별 또는 공용">
      {WAYS.map(([is, word]) => <label key={word}><input type="radio" checked={share === is} onChange={(e) => swap(e.currentTarget, () => onShare(is))} />{word}</label>)}
      <input type="hidden" name={name} value={share ? "yes" : "no"} />
    </div>
  );
}
// Both halves are there all the time, and one of them is seen. The box grows or shrinks to what the other one needs.
export const Either = ({ share, own, shared }: { share: boolean; own: React.ReactNode; shared: React.ReactNode }) => <><i hidden data-held /><div><div className={styles.fields} hidden={share}>{own}</div><div className={styles.fields} hidden={!share}>{shared}</div></div></>;
export function swap(at: Element, change: () => void) {
  const part = at.closest<HTMLElement>("section"), held = part?.querySelector<HTMLElement>("[data-held]");
  if (held && !part!.hasAttribute("data-shut")) resize(held, change);
  else change();
}

// Which of them. `copy`: for copies made by hand, which go only to folders. `now`: where it lies there already.
export function Choice({ job, id, name, copy = false, now, onPick }: { job: Job; id: string; name: string; copy?: boolean; now?: { dest: string; drive?: Drive }; onPick: (id: string) => void }) {
  const { pc } = job as JobView, depots = offered(useDepots(pc), copy), depot = depots.find((d) => d.id === id);
  const select = useRef<HTMLSelectElement>(null);
  const [result, setResult] = useState<{ id: string; text: string; good?: boolean }>();
  useOpeningCheck(select, (owner) => {
    if (!now || !id) return;
    const { drive, dest } = now;
    const value = drive?.folder ?? dest;
    if (!value && !drive?.s3) return;
    setResult({ id, text: "확인 중" });
    void check({ preview: true, job: owner, place: placeOf(select.current!), value, use: drive?.s3 ? "s3" : drive ? "drive" : "save" })
      .then((answer) => setResult({ id, ...answer }));
  });
  const why = (d: (typeof depots)[number]) => d.lacks;
  // By the names of the folders, where only an address is known otherwise.
  const google = !!depot?.drive && !depot.drive.s3;
  const way = depot && (now?.drive?.way ?? wayIn(depot, job));
  const folder = google
    ? (way ? pathOfWay(way) : cut(job.depot && job.depot.id === id ? job.depot.sub : folderFor(job)))
    : now ? pathOf(filledOf(now)) : depot && pathOf(inDepot(depot, job));
  const at = (d: (typeof depots)[number]) => pathOf(filledOf(d), d.drive?.way);
  const selected = depot && at(depot);
  const option = (d: (typeof depots)[number]) => {
    const path = at(d);
    return [d.title, tr(kindOf(d)), path && wholeOf(path), tr(why(d))].filter(Boolean).join("\u2002");
  };
  return (
    <>
      <label className={look.checked}>공용 저장소
        {result?.id === id && <span role="status" title={result.text} data-failed={result.good === false || undefined} className={result.good === false ? styles.failed : result.good ? styles.ok : undefined}>{result.text}</span>}
        <span className={look.choice}>
          <select ref={select} title={depot && option(depot)} name={name} value={depot ? id : ""} onChange={(e) => { const next = depots.find((d) => d.id === e.target.value), reason = next && why(next); if (reason) explain(e.currentTarget, reason); else onPick(e.target.value); }}>
            <option value="">{depots.length ? "저장소 선택" : "등록된 공용 저장소 없음"}</option>
            {depots.map((d) => <option key={d.id} value={d.id}>{option(d)}</option>)}
          </select>
          {depot && selected && <span aria-hidden="true"><b>{depot.title} {tr(kindOf(depot))}</b><Road path={selected} /></span>}
        </span>
      </label>
      <div className={look.goes}>
        <p><span>{copy ? "실제 복사 폴더" : "실제 저장 폴더"}</span><b data-keep title={folder && wholeOf(folder)}>{folder ? <Road path={folder} /> : "\u00a0"}</b></p>
        <Meter room={depot?.room} />
      </div>
    </>
  );
}

// Makes a store for all out of a place of this backup, in the list for places or in the one for copies. Nothing moves. `called`: what the place is called now, to start with; there: a store that was there for this folder already.
export function Give({ job, called, what, onDone }: { job: Job; called: string; what: { place: string } | { store: string }; onDone: (id: string, there?: string) => void }) {
  const keep = useContext(Keep);
  const input = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [name, setName] = useState<string | null>(null); // while it is asked for
  const [said, setSaid] = useState(""), [busy, setBusy] = useState(false);
  if (!may("admin")) return null;
  async function go() {
    if (busy) return;
    if (!name?.trim()) return missing(input.current);
    setBusy(true);
    setSaid("");
    try {
      await keep();
      const { id, there } = await ask<{ id: string; there?: string }>(at((job as JobView).pc, "/api/depots"), "POST", { from: job.id, ...what, name: name!.trim() });
      swap(frame.current!, () => onDone(id, there));
      setName(null);
    } catch (e) {
      setSaid((e as Error).message);
    }
    setBusy(false);
  }
  const copy = "store" in what;
  return (
    <div className={look.give} ref={frame}>
      <button type="button" {...buttonState(busy && "등록 중", "busy")} aria-expanded={name !== null} onClick={() => { setSaid(""); setName(name === null ? called : null); }}><Sign of="add" />{copy ? "공용 복사 저장소로 등록" : "공용 백업 저장소로 등록"}</button>
      {name !== null && <Bubble frame={frame} onClose={() => { if (!busy) setName(null); }}><div className={`${styles.sure} ${look.naming}`}>
        <b>{copy ? "공용 복사 저장소로 등록" : "공용 백업 저장소로 등록"}</b>
        <label>저장소 이름<input ref={input} autoFocus value={name} maxLength={40} disabled={busy} onFocus={(e) => e.target.select()} onChange={(e) => { setSaid(""); setName(e.target.value); }} onKeyDown={(e) => { if (e.key !== "Enter" || e.nativeEvent.isComposing) return; e.preventDefault(); void go(); }} /></label>
        <p className={styles.failed} role="status">{said || "\u00a0"}</p>
        <div><button type="button" {...buttonState(busy && "등록 중", "busy")} onClick={() => setName(null)}>취소</button><button type="button" className={styles.primary} {...buttonState(busy && "등록 중", "busy")} onClick={() => void go()}>등록</button></div>
      </div></Bubble>}
    </div>
  );
}
// The folder was among the stores already, so no second one was made.
export const Joined = ({ there }: { there: string }) => there && <p className={styles.ok} role="status">{`이미 등록된 저장소 "${there}"에 연결`}</p>;

export const storeFolder = (job: JobView, store: Store) => join(store.dest, storeSub(job, store), job.pc);
