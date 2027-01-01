import { useEffect, useRef, useState } from "react";
import type { ExploreCheck, ExploreStep } from "@/lib/explore-types";
import { ask } from "../ask";
import base from "../Backups.module.css";
import carry from "../Carry.module.css";
import shell from "../Eggs.module.css";
import { buttonState } from "../explain";
import Popup from "../Popup";
import styles from "./Acts.module.css";
import { inspect, type Party, remove } from "./moves";
import { named } from "./steps";
import { Cards, Kept, Left, What } from "./What";

type Its = { party: Party; onDone: () => void; onClose: () => void };
// Another name for a folder. The cards that use it find it under the new one.
// free: of anything that lies outside of the stores.
export function Rename({ party: { pc, entries: [one] }, free, onDone, onClose }: Its & { free: boolean }) {
  const [name, setName] = useState(one.name), [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), field = useRef<HTMLInputElement>(null);
  useEffect(() => { const turn = requestAnimationFrame(() => { field.current?.focus(); field.current?.select(); }); return () => cancelAnimationFrame(turn); }, []); // the window takes it first
  const why = busy ? "변경 중" : !name.trim() ? "이름 없음" : name.trim() === one.name ? "지금 이름과 같음" : "";
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (why) return;
    setBusy(true);
    try { const { path } = await ask<ExploreStep>(free ? "/api/explore/free/rename" : "/api/explore/rename", "POST", { path: one.path, name: name.trim(), ...(free && { edit: true }) }, pc); await named(pc, one.path, path, free); onDone(); onClose(); } catch (e) { setProblem((e as Error).message); setBusy(false); }
  };
  return (
    <Popup kept title="이름 바꾸기" sign="folder" onClose={onClose}>
      <form className={`${carry.carry} ${styles.put}`} onSubmit={go}>
        <input className={styles.field} aria-label="새 이름" value={name} ref={field} onChange={(e) => { setName(e.target.value); setProblem(""); }} />
        <Cards of={one.cards ?? []} />
        <footer><p role="alert">{problem}</p><button type="submit" data-first={!why || undefined} className={why ? shell.unavailable : base.primary} {...buttonState(why, busy ? "busy" : "unavailable")}>변경</button><button type="button" onClick={onClose}>취소</button></footer>
      </form>
    </Popup>
  );
}

// Asks before files and folders are deleted. Only those go that lie here; what is the same in another store stays.
export function Remove({ party, pcName, onDone, onClose }: Its & { pcName: string }) {
  const [its, setIts] = useState<ExploreCheck>(), [problem, setProblem] = useState("");
  useEffect(() => { let left = false; inspect(party).then((got) => { if (!left) setIts(got); }, (e: Error) => { if (!left) setProblem(e.message); }); return () => { left = true; }; }, [party]);
  const shut = new Map(its?.folders.map((one) => [one.path, one.no.delete])), whyOf = ({ entry, of }: ExploreCheck["items"][number]) => (of && shut.get(of)) || entry.no?.delete || "";
  const files = its?.items.filter((one) => !whyOf(one)).map((one) => one.entry) ?? [], folders = its?.folders.filter((one) => !one.no.delete) ?? [];
  const empties = folders.filter((one) => !one.files), count = files.length + empties.length, stores = empties.flatMap((one) => one.store ?? []);
  const left = its ? [...its.folders.filter((one) => one.no.delete && !one.files).map((one) => one.no.delete!), ...its.items.map(whyOf).filter(Boolean)] : [];
  const why = problem || (!its ? "확인 중" : files.length || folders.length ? "" : left[0] ?? "백업 파일 없음");
  const go = () => {
    if (why) return;
    void remove({ pc: party.pc, pcName, title: party.entries[0].name, files, folders }, onDone);
    onClose();
  };
  return (
    <Popup kept title="삭제" sign="remove" onClose={onClose}>
      <div className={`${carry.carry} ${styles.put}`}>
        <What entries={party.entries} count={its && count} size={its && files.reduce((n, one) => n + (one.bytes ?? 0), 0)} />
        <Cards of={[...new Map(folders.flatMap((one) => one.cards).map((card) => [card.id, card])).values()]} />
        {stores.length > 0 && <Kept of={stores.map((one) => one.name)} />}
        <Left whys={left} />
        <footer><p role="alert">{problem}</p><button type="button" data-first={!why || undefined} className={why ? shell.unavailable : base.primary} {...buttonState(why, its || problem ? "unavailable" : "busy")} onClick={go}>{its ? `삭제 (${count})` : "삭제"}</button><button type="button" autoFocus onClick={onClose}>취소</button></footer>
      </div>
    </Popup>
  );
}
