import { useContext, useEffect, useRef, useState } from "react";
import { only, type Place, placesOf } from "@/lib/places";
import type { PreKind } from "@/lib/restore-types";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { Paged } from "./CardPicker";
import look from "./CardPicker.module.css";
import { Depots } from "./depots";
import { buttonState } from "./explain";
import { Keep, Live } from "./keep";
import Mark from "./Mark";
import { at, visit, visited } from "./me";
import { asked } from "./Move";
import own from "./RestoreTab.module.css";
import { PlaceFields } from "./Storage";
import { storeOf } from "./stores";

export const KINDS: [id: PreKind | "card", name: string, about: string][] = [["card", "카드의 저장 위치", "카드가 평소 저장하는 곳 그대로"], ["depot", "공용 저장소", "등록한 공용 백업 저장소 중에서 고르기"], ["copy", "영구 저장소", "등록한 영구 저장소 중에서 고르기"], ["own", "직접 지정", "폴더나 클라우드를 직접 고르기"]];
const pathOf = ({ dest, drive }: Pick<Place, "dest" | "drive">) => drive?.folder ?? dest;
// out: it is just being folded. Which place of the chosen kind the backup before a restore goes to. It stays so for this card until it is changed again.
export default function PreWhere({ job, kind, out, onClose }: { job: JobView; kind: PreKind; out?: boolean; onClose: () => void }) {
  const now = job.preTo, all = useContext(Depots)[job.pc ?? ""] ?? [];
  const [picked, setPicked] = useState(now?.depot ?? "");
  const [made] = useState(() => crypto.randomUUID().slice(0, 8)), [store, setStore] = useState("");
  const [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const form = useRef<HTMLFormElement>(null), box = useRef<HTMLDivElement>(null);
  const list = all.filter((one) => !!one.copy === (kind === "copy")), one = list.find(({ id }) => id === picked) ?? list[0];
  const mine = now?.of === "own" ? placesOf(job).find((p) => p.id === now.place) : undefined, id = mine?.id ?? made; // the one that was typed in before
  const its = only(job, mine ?? { dest: "" }), cloud = (store || storeOf(its)) !== "folder";
  const lender = [...placesOf(job).filter((p) => p.id !== id), ...all].map((p) => p.drive).find((d) => d?.hasSecret && !d.s3);
  useEffect(() => { const before = visited(); visit(job.pc); return () => visit(before); }, [job.pc]); // the folders to choose from are those of the PC that the card is on
  const save = async () => { await ask(at(job.pc, `/api/restores/${job.id}/place`), "PUT", kind === "own" ? { ...asked(form.current!, box.current!), kind, place: id } : { kind, depot: one?.id }); };
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setSaid("");
    try {
      await save();
      if (kind !== "own" || !cloud || mine?.drive?.connection === "ok") { onClose(); return; }
      setSaid("저장 완료. 연결되어 있지 않으면 연결 필요");
    } catch (e) { setSaid((e as Error).message); }
    setBusy(false);
  };
  return (
    <form ref={form} data-in="save" inert={out} className={own.where} noValidate onSubmit={go} onChange={() => setSaid("")} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
      {kind === "own" ? <Keep value={save}><Live value={mine ? job : { ...job, more: [...job.more ?? [], { id, dest: "" }] }}><section className={`${styles.form} ${own.typed}`}><div ref={box} data-place={id} className={styles.extra}>
          <PlaceFields key={id} job={its} place={id} lender={lender} method={job.method ?? ""} connection={mine?.drive?.connection} onStore={setStore} />
        </div></section></Live></Keep>
          : <span className={`${look.field} ${look.file} ${own.pick}`}>
            <span className={look.caption} aria-hidden="true">{one ? <><Mark drive={one.drive} size={18} /><bdi>{one.title}</bdi><span className={look.under}><span data-keep>{pathOf(one)}</span></span></> : <bdi>등록된 저장소 없음</bdi>}</span>
            <Paged label="저장소" least={320} quiet no={!list.length && "등록된 저장소 없음"} title={one?.title ?? ""} value={one?.id ?? ""} onPick={setPicked}
              cards={list.map((d) => ({ id: d.id, name: d.title, icon: <Mark drive={d.drive} size={18} />, more: <span className={look.under}><span data-keep>{pathOf(d)}</span></span> }))} />
          </span>}
      <div className={own.choose}><p role="status">{said}</p><button type="button" onClick={onClose}>닫기</button><button className={own.yes} {...buttonState(busy ? "진행 중" : kind !== "own" && !one ? "등록된 저장소 없음" : "", busy ? "busy" : "unavailable")}>이 위치로 변경</button></div>
    </form>
  );
}