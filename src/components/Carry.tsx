import { useContext, useEffect, useRef, useState } from "react";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import base from "./Backups.module.css";
import styles from "./Carry.module.css";
import { Going } from "./Copies";
import { Depots, isCopy } from "./depots";
import { Tiny } from "./Egg";
import type { Egg, Spot } from "./files-of";
import { bytes, time } from "./format";
import { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Mark from "./Mark";
import { at, may } from "./me";
import Popup from "./Popup";
import { storeFolder } from "./Shared";
import Steady from "./Steady";

// Copies one backup file to a copy store, or moves it there. Nothing begins before it is chosen here and pressed.
export type Way = "copy" | "move";
export const LAST = "마지막 성공 백업은 이동 불가";
const NOT: Record<string, string> = { "백업 기록으로 확인할 수 없어 삭제 불가": "백업 기록으로 확인할 수 없어 이동 불가", "백업할 때와 내용이 달라 삭제 불가": "백업할 때와 내용이 달라 이동 불가" };
// Why this one cannot be taken from there; nothing when it can. `gone`: whether the original would go.
export const stays = (spot: Spot, gone: boolean) => (!gone ? "" : spot.file.last && !spot.file.others ? LAST : spot.file.no ? NOT[spot.file.no] ?? spot.file.no : "");
// What keeps the whole backup from it.
export const holds = (egg: Egg, job: JobView) => (egg.sync ? "동기화 백업은 복사와 이동 불가" : !may("edit") ? "권한 없음" : job.status === "running" || job.status === "queued" ? "백업 중. 끝난 뒤 가능" : "");

const HOW: [Way, string, string][] = [["copy", "복사", "원본 유지"], ["move", "이동", "원본 삭제"]];

export default function Carry({ egg, live, pc, way: first, to: put, onDone, onClose }: { egg: Egg; live?: JobView; pc?: string; way: Way | ""; to?: string; onDone: () => void; onClose: () => void }) {
  const job = live ?? egg.job, depots = useContext(Depots)[job.pc ?? ""] ?? [];
  const [way, setWay] = useState(first), [said, setSaid] = useState<{ text: string; good: boolean } | null>(null), [began, setBegan] = useState<string | null>(null); // the end of the one before it, while this one goes
  const [picked, setPicked] = useState(put ?? ""), [place, setPlace] = useState("");
  const here = new Set(egg.spots.map((s) => s.file.depot).filter(Boolean)), alone = egg.spots.length === 1;
  // The stores for all, then those of this backup alone.
  const stores = [
    ...depots.filter(isCopy).map((d) => ({ id: d.id, title: d.title, where: d.dest, body: { depot: d.id }, off: here.has(d.id) ? "이미 있음" : d.lacks, fresh: !job.stores?.some((s) => s.depot?.id === d.id) })),
    ...(job.stores ?? []).flatMap((s, i) => (s.depot ? [] : [{ id: s.id, title: s.name || `복사 저장소 ${i + 1}`, where: storeFolder(job, s), body: { store: s.id }, off: egg.spots.some((one) => one.id.startsWith(`store ${s.id} `)) ? "이미 있음" : "", fresh: false }])),
  ];
  const free = stores.filter((s) => !s.off), store = stores.find((s) => s.id === picked && !s.off) ?? (free.length === 1 ? free[0] : undefined);
  const takes = (s: Spot) => stays(s, way === "move") || (way === "move" && !may("delete") ? "권한 없음" : "");
  const sources = [...egg.spots].sort((a, b) => Number(a.copy) - Number(b.copy)), able = sources.filter((s) => !takes(s));
  const from = able.find((s) => s.id === place) ?? able[0];
  const ended = job.copying?.ended, over = began !== null && ended && ended.at !== began ? ended : undefined, under = began !== null && !over;
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => { if (over) done.current(); }, [over]);
  const no = holds(egg, job) || (way && !from ? takes(sources[0]) : "");
  const go = async () => {
    if (!way || !store || !from || no) return;
    setSaid(null);
    setBegan(ended?.at ?? "");
    try {
      const body = { id: job.id, from: from.id, name: from.file.name, ...store.body };
      await (way === "move" ? ask(at(job.pc, "/api/disks/move"), "POST", body) : ask(`/api/jobs/${job.id}/copies/one`, "POST", body));
    } catch (e) {
      setBegan(null);
      setSaid({ text: (e as Error).message, good: false });
    }
  };
  const label = under ? (way === "move" ? "이동 중" : "복사 중") : way === "move" ? "이동" : "복사";
  return (
    <Popup kept title={way === "move" ? "복사 저장소로 이동" : way ? "복사 저장소로 복사" : "복사, 이동"} sign="copy" onClose={onClose}>
      <div className={styles.carry}>
        <div className={styles.which}><Tiny of={egg.shapes[0]} /><b title={egg.name}>{egg.name}</b><small>{[nameOf(job), pc, egg.at && time(egg.at), typeof egg.size === "number" && bytes(egg.size)].filter(Boolean).join(" · ")}</small></div>
        <fieldset className={styles.ways} disabled={under || !!over?.good}>
          {HOW.map(([id, name, about]) => <label key={id}><input type="radio" name="way" checked={way === id} onChange={() => { setWay(id); setSaid(null); }} /><span><b>{name}</b>{about}</span></label>)}
        </fieldset>
        <fieldset disabled={under || !!over?.good}>
          <legend>복사 저장소</legend>
          <div className={styles.list}>
            {stores.map((s) => <label key={s.id} data-off={!!s.off || undefined}><input type="radio" name="to" disabled={!!s.off} checked={store?.id === s.id} onChange={() => { setPicked(s.id); setSaid(null); }} /><Mark size={18} /><b>{s.title}</b><span title={s.where}>{s.where}</span><em>{s.off || (s.fresh ? "새로 연결" : "\u00a0")}</em></label>)}
            {!stores.length && <p>등록된 복사 저장소 없음</p>}
          </div>
        </fieldset>
        {!alone && way === "move" && <fieldset disabled={under || !!over?.good}>
          <legend>옮길 원본</legend>
          <div className={styles.list}>
            {sources.map((s) => <label key={s.id} data-off={!!takes(s) || undefined}><input type="radio" name="from" disabled={!!takes(s)} checked={from?.id === s.id} onChange={() => setPlace(s.id)} /><Mark drive={s.drive} size={18} /><b>{s.name}</b><span>{s.copy ? "복사본" : "\u00a0"}</span><em>{takes(s) || "\u00a0"}</em></label>)}
          </div>
        </fieldset>}
        {under || over ? <Going job={job} kind="copy" said={said} /> : <p className={styles.said} role="status">{said?.text ?? (no || "\u00a0")}</p>}
        <footer>
          <button type="button" onClick={onClose}>{over || under ? "닫기" : "취소"}</button>
          <button type="button" className={base.primary} disabled={!way || !store || !from || !!no || under || !!over?.good} onClick={() => void go()}><Sign of={way === "move" ? "open" : "copy"} /><Steady of={["복사", "이동", "복사 중", "이동 중"]} now={label} /></button>
        </footer>
      </div>
    </Popup>
  );
}
