import { permanentName } from "@/lib/words";
import { buttonState, explain } from "./explain";
import { useContext, useEffect, useRef, useState } from "react";
import type { Copying, JobView, PcView } from "@/lib/types";
import { ask } from "./ask";
import base from "./Backups.module.css";
import styles from "./Carry.module.css";
import Bubble from "./Bubble";
import { Depots, isCopy, StorePcs, whereIs } from "./depots";
import shell from "./Eggs.module.css";
import { Tiny } from "./Egg";
import type { Egg, Spot } from "./files-of";
import { bytes, time } from "./format";
import { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Mark from "./Mark";
import { at, may } from "./me";
import Popup from "./Popup";
import { OURS, useVirtual } from "./pretend-state";
import { simulate, stopBringing } from "./pretend-stores";
import { storeFolder } from "./Shared";
import { activeShip, followShip, useTransferDialog } from "./transfers";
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
// `there`: the PC of that store. `cannot`: why nothing goes from one PC to a store of another, or into a cloud.
export default function Carry({ egg, live, pc, way, to: put, there = "", anchor, onDone, onClose }: { anchor?: HTMLElement; egg: Egg; live?: JobView; pc?: string; way: Way | ""; to?: string; there?: string; onDone: () => void; onClose: () => void }) {
  const frame = useRef(anchor ?? null);
  const list = useContext(StorePcs);
  const virtual = egg.job.id.startsWith(OURS);
  const drawn = useVirtual().jobs.find((j) => j.id === egg.job.id);
  const cannot = (pc: PcView, from: string, cloud: boolean) => {
    if (virtual) return "";
    if (!pc.online) return "연결 끊김";
    if (pc.id === from && !cloud) return "";
    if ([pc.id, from].some((id) => id.startsWith("virtual-"))) return "가상 PC에서는 안 됨";
    return pc.ships && list.find((item) => item.id === from)?.ships ? "" : "프로그램 버전업 필요";
  };
  const job = drawn ?? live ?? egg.job, all = useContext(Depots), home = job.pc ?? "", several = list.length > 1;
  const [resume] = useState(() => {
    if (anchor) return drawn?.copying && !drawn.copying.ended ? { now: drawn.copying } : null;
    const same = (copying: Copying) => !copying.ended && (!way || way === copying.kind) && egg.spots.some((spot) => spot.file.name === copying.file);
    const ship = activeShip(job.id);
    if (ship && same(ship.copying)) return { pc: ship.pc, now: ship.copying };
    return job.copying && same(job.copying) ? { now: job.copying } : null;
  });
  const [goes, setGoes] = useState<Way>(resume?.now.kind ?? "copy"), [said, setSaid] = useState("");
  const [began, setBegan] = useState<string | null>(resume && resume.pc === undefined ? "" : null); // the end of the one before it, while this one goes
  const [file, setFile] = useState(resume?.now.file ?? egg.name);
  const [picked, setPicked] = useState(put ? `${there} ${put}` : ""), [place, setPlace] = useState("");
  const [sent, setSent] = useState<{ pc: string; starting?: boolean; now?: Copying } | null>(resume?.pc !== undefined ? { pc: resume.pc, now: resume.now } : null); // it goes to another PC or into a cloud: which PC does that, and how far it is
  const moves = way === "move";
  const sources = [...egg.spots].sort((a, b) => Number(a.copy) - Number(b.copy)), able = may("delete") ? sources.filter((s) => !stays(s, true)) : []; // able: what can go from where it is
  // What is in a store already is not copied there again. A move compares it and then takes away one that lies elsewhere.
  const lies = (s: Spot, id: string) => `${s.pc} ${s.file.depot}` === id || s.id.startsWith(`store ${id} `), has = (id: string) => !virtual && egg.spots.some((s) => lies(s, id));
  const full = (id: string) => has(id) && (way === "copy" || able.every((s) => lies(s, id)));
  // The stores for all, then those of this backup alone.
  const stores = [
    ...[...list].sort((a, b) => Number(b.id === home) - Number(a.id === home)).flatMap((p) => (all[p.id] ?? []).filter(isCopy).map((d) => ({ id: `${p.id} ${d.id}`, pc: p.id, depot: d.id, drive: d.drive, title: d.title, where: [several && p.name, d.drive ? "" : whereIs(d)].filter(Boolean).join("\u2002"), body: { depot: d.id },
      off: virtual ? "" : full(`${p.id} ${d.id}`) ? "이미 있음" : egg.spots.map((s) => cannot(p, s.pc, !!d.drive || !!s.file.guest)).sort((a, b) => a.length - b.length)[0] || d.lacks, fresh: !virtual && p.id === home && egg.spots.some((s) => s.pc === home && !s.file.guest) && !d.drive && !job.stores?.some((s) => s.depot?.id === d.id) }))),
    ...(job.stores ?? []).flatMap((s, i) => (s.depot ? [] : [{ id: s.id, pc: home, depot: "", drive: undefined, title: permanentName(s.name) || `영구 저장소 ${i + 1}`, where: storeFolder(job, s), body: { store: s.id }, off: full(s.id) ? "이미 있음" : "", fresh: false }])),
  ];
  // A dropped file must never fall back to another store if its destination changes.
  const free = stores.filter((s) => !s.off);
  const store = anchor ? stores.find((s) => s.pc === there && s.depot === put) : free.find((s) => s.id === picked) ?? (free.length === 1 ? free[0] : undefined);
  const movable = able.filter((s) => !store || !lies(s, store.id));
  // Rather one that is on the PC of the store already.
  const from = (one: Way) => (one === "copy" ? sources.find((s) => s.pc === store?.pc) ?? sources[0] : movable.find((s) => s.id === place) ?? movable[0]);
  const no = (one: Way) => {
    if (one === "move" && !may("delete")) return "삭제 권한 없음";
    if (one === "copy" && store && has(store.id)) return "이미 있음";
    const spot = from(one);
    if (!spot) return one === "move" && able.length ? "이미 있음" : sources.length ? stays(sources[0], true) : "백업 파일 없음";
    const target = store && list.find((p) => p.id === store.pc);
    if (anchor) {
      if (!target?.online) return "연결 끊김";
      if (!store || !anchor.isConnected) return "조회 불가";
      if (store.off) return store.off;
      const freeBytes = all[there]?.find((d) => d.id === put)?.room?.free;
      if (!virtual && !has(store.id) && freeBytes != null && spot.file.bytes !== null && spot.file.bytes > freeBytes) return "용량 부족";
    }
    if (target && store) {
      if (!store.depot && (spot.pc !== store.pc || spot.file.guest)) return "공용 저장소 선택";
      return holds(egg, job) || cannot(target, spot.pc, !!store.drive || !!spot.file.guest);
    }
    return holds(egg, job);
  };
  const going = sent ? sent.now : job.copying, ended = going?.ended, over = sent ? ended : began !== null && ended && ended.at !== began ? ended : undefined, under = (!!sent || began !== null) && !over;
  const source = anchor || (over && !over.good) ? null : sent ? "ship" : began === null ? null : virtual ? "virtual" : "card";
  useTransferDialog(source, job.id, sent?.pc ?? home, goes, file, over?.at);
  // Closed and opened again: one that is still on its way is shown.
  useEffect(() => {
    if (virtual || sent || began !== null) return;
    let left = false;
    ask<{ copying: Copying | null }>(`/api/ship/state/${job.id}`).then(({ copying }) => {
      if (left || !copying || copying.ended || (way && way !== copying.kind)) return;
      if (anchor) return setSent((was) => was ?? { pc: home, now: copying });
      const spot = egg.spots.find((s) => s.file.name === copying.file);
      if (spot) { setFile(spot.file.name); setGoes(copying.kind); setSent({ pc: spot.pc, now: copying }); }
    }, () => { /* nothing is */ });
    return () => { left = true; };
  }, [job.id, virtual, sent, began, egg, way, anchor, home]);
  const origin = sent?.pc;
  const runs = !virtual && !!sent && !sent.starting && !sent.now?.ended;
  useEffect(() => {
    if (!runs) return;
    return followShip(job.id, origin!, 500, (copying) => setSent({ pc: origin!, now: copying ?? { kind: "copy", to: "", nth: 1, of: 1, share: 0, waiting: false, ended: { good: false, text: "대시보드가 다시 켜져 중단", at: "" } } }));
  }, [runs, job.id, origin]);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => { if (over) done.current(); }, [over]);
  const go = async (one: Way, button: HTMLButtonElement) => {
    const spot = from(one);
    if (!store || !spot || no(one)) return;
    setSaid("");
    setGoes(one);
    setFile(spot.file.name);
    const ship = !!store.drive || spot.pc !== store.pc || !!spot.file.guest;
    setSent(null);
    setBegan(ship && !virtual ? null : job.copying?.ended?.at ?? "");
    try {
      if (virtual) return simulate(job.id, spot, store.pc, store.depot, one === "move");
      if (ship) {
        setSent({ pc: spot.pc, starting: true });
        await ask(`/api/ship/${one}`, "POST", { id: job.id, from: spot.id, name: spot.file.name, pc: spot.pc, to: store.pc, depot: store.depot });
        setSent({ pc: spot.pc });
        return;
      }
      const body = { id: job.id, from: spot.id, name: spot.file.name, ...store.body };
      await (one === "move" ? ask(at(job.pc, "/api/disks/move"), "POST", body) : ask(`/api/jobs/${job.id}/copies/one`, "POST", body));
    } catch (e) {
      setBegan(null);
      setSent(null);
      explain(button, (e as Error).message);
    }
  };
  const stop = () => { (virtual ? Promise.resolve().then(() => stopBringing(job.id)) : sent ? ask("/api/ship/stop", "POST", { id: job.id }) : ask(`/api/jobs/${job.id}/copies/stop`, "POST")).catch((e: Error) => setSaid(e.message)); };
  const now = under && going && !going.ended ? going : undefined, share = now?.share ?? 0;
  const text = said || (under ? (now?.away ? "다시 연결 대기 중" : !now || now.waiting ? "대기 중" : `${Math.floor(share * 100)}%`) : over?.text ?? "");
  const progress = <p role="status" data-good={(!said && (under || over?.good)) || undefined}>{text || "\u00a0"}<i data-on={under || undefined}><u style={{ width: `${share * 100}%` }} /></i></p>;
  const cancel = <button type="button" {...buttonState(sent?.starting && "진행 중", "busy")} onClick={under ? stop : onClose}><Steady of={["취소", "닫기"]} now={over ? "닫기" : "취소"} /></button>;
  useEffect(() => { if (virtual && !drawn) onClose(); }, [virtual, drawn, onClose]);
  if (virtual && !drawn) return null;
  if (anchor) {
    const action = (one: Way) => {
      const reason = no(one);
      return <button type="button" className={reason ? shell.unavailable : one === "copy" ? base.primary : undefined} {...buttonState(reason, reason === BACKING_UP ? "busy" : "unavailable")} onClick={(e) => void go(one, e.currentTarget)}>{one === "copy" ? "복사" : "이동"}</button>;
    };
    return (
      <Bubble frame={frame} at="" onClose={onClose}>
        <div className={`${styles.carry} ${styles.quick}`}>
          <footer>{under || over ? progress : <>{action("copy")}{action("move")}</>}{cancel}</footer>
        </div>
      </Bubble>
    );
  }
  const button = (one: Way) => {
    const reason = over?.good ? "완료" : no(one) || (!store && (free.length ? "저장소 선택" : stores.find((s) => s.off === "프로그램 버전업 필요")?.off || "놓을 수 있는 저장소 없음"));
    return <button type="button" className={under || reason ? shell.unavailable : one === (way || "copy") ? base.primary : undefined} {...buttonState(under ? "진행 중" : reason, under || reason === BACKING_UP ? "busy" : "unavailable")} onClick={(e) => void go(one, e.currentTarget)}><Sign of={one === "move" ? "open" : "copy"} /><Steady of={one === "move" ? ["이동", "이동 중"] : ["복사", "복사 중"]} now={under && (now?.kind ?? goes) === one ? (one === "move" ? "이동 중" : "복사 중") : one === "move" ? "이동" : "복사"} /></button>;
  };
  return (
    <Popup kept title={moves ? "영구 저장소로 이동" : way ? "영구 저장소에 복사" : "복사, 이동"} sign={moves ? "open" : "copy"} onClose={onClose}>
      <div className={styles.carry}>
        <div className={styles.which}><Tiny of={egg.shapes[0]} /><b title={egg.name}>{egg.name}</b><small>{[nameOf(job), pc, egg.at && time(egg.at), typeof egg.size === "number" && bytes(egg.size)].filter(Boolean).join("\u2002")}</small></div>
        <fieldset disabled={under}>
          <legend>영구 저장소</legend>
          <div className={styles.list}>
            {stores.map((s) => <label key={s.id} data-off={!!s.off || undefined}><input type="radio" name="to" checked={store?.id === s.id} onChange={(e) => { if (s.off) return explain(e.currentTarget, s.off); setPicked(s.id); setSaid(""); }} /><Mark drive={s.drive} size={18} /><b>{s.title}</b><span title={s.where}>{s.where}</span><em>{s.off || (has(s.id) ? "이미 있음" : s.fresh ? "새로 연결" : "\u00a0")}</em></label>)}
            {!stores.length && <p>등록된 영구 저장소 없음</p>}
          </div>
        </fieldset>
        {moves && movable.length > 1 && <fieldset disabled={under}>
          <legend>옮길 원본</legend>
          <div className={styles.list}>
            {movable.map((s) => <label key={s.id}><input type="radio" name="from" checked={from("move") === s} onChange={() => setPlace(s.id)} /><Mark drive={s.drive} size={18} /><b>{s.name}</b><span>{[several && list.find((p) => p.id === s.pc)?.name, s.copy && "복사본"].filter(Boolean).join("\u2002") || "\u00a0"}</span></label>)}
          </div>
        </fieldset>}
        <footer data-both={!way || undefined}>
          {progress}
          {cancel}
          {!way && button("move")}
          {button(way || "copy")}
        </footer>
      </div>
    </Popup>
  );
}
