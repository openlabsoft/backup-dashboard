import { buttonState, explain } from "./explain";
import { useContext, useEffect, useRef, useState } from "react";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import base from "./Backups.module.css";
import styles from "./Carry.module.css";
import { Depots, isCopy } from "./depots";
import shell from "./Eggs.module.css";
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
const NOT: Record<string, string> = { "백업 기록으로 확인할 수 없어 삭제 불가": "백업 기록으로 확인할 수 없어 이동 불가", "백업할 때와 내용이 달라 삭제 불가": "백업할 때와 내용이 달라 이동 불가" };
// Why this one cannot be taken from there; nothing when it can. `gone`: whether the original would go.
export const stays = (spot: Spot, gone: boolean) => (!gone ? "" : spot.file.no ? NOT[spot.file.no] ?? spot.file.no : "");
export const BACKING_UP = "백업 중. 끝난 뒤 가능";
// What keeps the whole backup from it.
export const holds = (egg: Egg, job: JobView) => (!may("edit") ? "권한 없음" : egg.sync ? "동기화 백업은 복사와 이동 불가" : job.status === "running" || job.status === "queued" ? BACKING_UP : "");

// `way`: what was pressed; without it an egg was put on a store, and both can be done from here.
export default function Carry({ egg, live, pc, way, to: put, onDone, onClose }: { egg: Egg; live?: JobView; pc?: string; way: Way | ""; to?: string; onDone: () => void; onClose: () => void }) {
  const job = live ?? egg.job, depots = useContext(Depots)[job.pc ?? ""] ?? [];
  const [goes, setGoes] = useState<Way>("copy"), [said, setSaid] = useState(""), [began, setBegan] = useState<string | null>(null); // the end of the one before it, while this one goes
  const [picked, setPicked] = useState(put ?? ""), [place, setPlace] = useState("");
  const here = new Set(egg.spots.map((s) => s.file.depot).filter(Boolean)), moves = way === "move";
  // The stores for all, then those of this backup alone.
  const stores = [
    ...depots.filter(isCopy).map((d) => ({ id: d.id, title: d.title, where: d.dest, body: { depot: d.id }, off: here.has(d.id) ? "이미 있음" : d.lacks, fresh: !job.stores?.some((s) => s.depot?.id === d.id) })),
    ...(job.stores ?? []).flatMap((s, i) => (s.depot ? [] : [{ id: s.id, title: s.name || `복사 저장소 ${i + 1}`, where: storeFolder(job, s), body: { store: s.id }, off: egg.spots.some((one) => one.id.startsWith(`store ${s.id} `)) ? "이미 있음" : "", fresh: false }])),
  ];
  const free = stores.filter((s) => !s.off), store = stores.find((s) => s.id === picked && !s.off) ?? (free.length === 1 ? free[0] : undefined);
  const sources = [...egg.spots].sort((a, b) => Number(a.copy) - Number(b.copy)), able = may("delete") ? sources.filter((s) => !stays(s, true)) : []; // able: what can go from where it is
  const from = (one: Way) => (one === "copy" ? sources[0] : able.find((s) => s.id === place) ?? able[0]);
  const no = (one: Way) => (one === "move" && !may("delete") && "삭제 권한 없음") || holds(egg, job) || (from(one) ? "" : sources.length ? stays(sources[0], true) : "백업 파일 없음");
  const ended = job.copying?.ended, over = began !== null && ended && ended.at !== began ? ended : undefined, under = began !== null && !over;
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => { if (over) done.current(); }, [over]);
  const go = async (one: Way) => {
    const spot = from(one);
    if (!store || !spot || no(one)) return;
    setSaid("");
    setGoes(one);
    setBegan(ended?.at ?? "");
    try {
      const body = { id: job.id, from: spot.id, name: spot.file.name, ...store.body };
      await (one === "move" ? ask(at(job.pc, "/api/disks/move"), "POST", body) : ask(`/api/jobs/${job.id}/copies/one`, "POST", body));
    } catch (e) {
      setBegan(null);
      setSaid((e as Error).message);
    }
  };
  const stop = () => { ask(`/api/jobs/${job.id}/copies/stop`, "POST").catch((e: Error) => setSaid(e.message)); };
  const now = under && job.copying && !job.copying.ended ? job.copying : undefined, share = now?.share ?? 0;
  const text = said || (under ? (now?.waiting ? "대기 중" : `${Math.floor(share * 100)}%`) : over?.text ?? "");
  const button = (one: Way) => {
    const reason = over?.good ? "완료" : no(one) || (!store && (free.length ? "저장소 선택" : "놓을 수 있는 저장소 없음"));
    return <button type="button" className={under || reason ? shell.unavailable : one === (way || "copy") ? base.primary : undefined} {...buttonState(under ? "진행 중" : reason, under || reason === BACKING_UP ? "busy" : "unavailable")} onClick={() => void go(one)}><Sign of={one === "move" ? "open" : "copy"} /><Steady of={one === "move" ? ["이동", "이동 중"] : ["복사", "복사 중"]} now={under && goes === one ? (one === "move" ? "이동 중" : "복사 중") : one === "move" ? "이동" : "복사"} /></button>;
  };
  return (
    <Popup kept title={moves ? "복사 저장소로 이동" : way ? "복사 저장소로 복사" : "복사, 이동"} sign={moves ? "open" : "copy"} onClose={onClose}>
      <div className={styles.carry}>
        <div className={styles.which}><Tiny of={egg.shapes[0]} /><b title={egg.name}>{egg.name}</b><small>{[nameOf(job), pc, egg.at && time(egg.at), typeof egg.size === "number" && bytes(egg.size)].filter(Boolean).join("\u2002")}</small></div>
        <fieldset disabled={under}>
          <legend>복사 저장소</legend>
          <div className={styles.list}>
            {stores.map((s) => <label key={s.id} data-off={!!s.off || undefined}><input type="radio" name="to" checked={store?.id === s.id} onChange={(e) => { if (s.off) return explain(e.currentTarget, s.off); setPicked(s.id); setSaid(""); }} /><Mark size={18} /><b>{s.title}</b><span title={s.where}>{s.where}</span><em>{s.off || (s.fresh ? "새로 연결" : "\u00a0")}</em></label>)}
            {!stores.length && <p>등록된 복사 저장소 없음</p>}
          </div>
        </fieldset>
        {moves && able.length > 1 && <fieldset disabled={under}>
          <legend>옮길 원본</legend>
          <div className={styles.list}>
            {able.map((s) => <label key={s.id}><input type="radio" name="from" checked={from("move")?.id === s.id} onChange={() => setPlace(s.id)} /><Mark drive={s.drive} size={18} /><b>{s.name}</b><span>{s.copy ? "복사본" : "\u00a0"}</span></label>)}
          </div>
        </fieldset>}
        <footer data-both={!way || undefined}>
          <p role="status" data-good={(!said && (under || over?.good)) || undefined}>{text || "\u00a0"}<i data-on={under || undefined}><u style={{ width: `${share * 100}%` }} /></i></p>
          <button type="button" onClick={under ? stop : onClose}><Steady of={["취소", "닫기"]} now={over ? "닫기" : "취소"} /></button>
          {!way && button("move")}
          {button(way || "copy")}
        </footer>
      </div>
    </Popup>
  );
}
