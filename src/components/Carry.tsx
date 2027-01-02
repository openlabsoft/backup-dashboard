import { isChanged, NO_MOVE } from "@/lib/chain";
import { permanentName } from "@/lib/words";
import { buttonState, explain } from "./explain";
import { useContext, useEffect, useRef, useState } from "react";
import type { Copying, JobView, PcView } from "@/lib/types";
import { ask } from "./ask";
import base from "./Backups.module.css";
import styles from "./Carry.module.css";
import Bubble from "./Bubble";
import { Depots, forJob, isCopy, StorePcs, whereIs } from "./depots";
import shell from "./Eggs.module.css";
import { Tiny } from "./Egg";
import type { Egg, Spot } from "./files-of";
import { bytes, time } from "./format";
import { Sign } from "./Icon";
import { nameOf } from "./kinds";
import Mark from "./Mark";
import { HAS } from "./lines-of";
import { Compare, useStanding } from "./Overwrite";
import CloudAccount from "./CloudAccount";
import { spotAccount, storeAccount, tellsAccount } from "./accounts";
import { at, may } from "./me";
import Popup from "./Popup";
import { OURS } from "@/lib/virtual-id";
import { useVirtual } from "./virtual-line";
import { storeFolder } from "./Shared";
import { activeShip, followShip, useTransferDialog } from "./transfers";
import Steady from "./Steady";

// Copies one backup file to a copy store, or moves it there. Nothing begins before it is chosen here and pressed.
export type Way = "copy" | "move";
const NOT: Record<string, string> = { "백업 기록으로 확인할 수 없어 삭제 불가": "백업 기록으로 확인할 수 없어 이동 불가", "백업할 때와 내용이 달라 삭제 불가": "백업할 때와 내용이 달라 이동 불가" };
// Why this one cannot be taken from there; nothing when it can. `gone`: whether the original would go.
export const stays = (spot: Spot, gone: boolean) => (!gone ? "" : spot.file.no ? NOT[spot.file.no] ?? spot.file.no : "");
const ONLY_DROPS = "이미 있음. 원본만 삭제"; // what a move does then
export const BACKING_UP = "백업 중. 끝난 뒤 가능";
// A file at a place where the card saves to, that no backup in its log made: the program sends none of these.
const unknown = ({ copy, file }: Spot) => !copy && !file.guest && !file.at;
// What keeps the whole backup from it.
export const holds = (egg: Pick<Egg, "sync"> & Partial<Pick<Egg, "spots">>, job: Pick<JobView, "status">) => (!may("edit") ? "권한 없음" : egg.sync ? "동기화 백업은 복사와 이동 불가" : egg.spots?.length && egg.spots.every(unknown) ? "백업 기록이 없어 복사와 이동 불가" : egg.spots?.some((s) => isChanged(s.file.name)) ? NO_MOVE : job.status === "running" || job.status === "queued" ? BACKING_UP : "");

// What keeps a file on one PC from a store of another, or from a cloud.
export function reaches(list: PcView[], job: Pick<JobView, "id">, pc: PcView, from: string, cloud: boolean) {
  if (job.id.startsWith(OURS)) return "";
  if (!pc.online) return "연결 끊김";
  if (pc.id === from && !cloud) return "";
  if ([pc.id, from].some((id) => id.startsWith("virtual-"))) return "가상 PC에서는 안 됨";
  return pc.ships && list.find((item) => item.id === from)?.ships ? "" : "프로그램 버전업 필요";
}

// Whether it is this very file that is on its way: another one can have its name. An older version tells only the name.
const isIts = ({ id, file }: Spot, { file: name, from }: Copying) => file.name === name && (from === undefined || from === id);

// `way`: what was pressed; without it an egg was put on a store, and both can be done from here.
// `route`: on a card, from which of its lines to which; the bubble says so. Without the first the egg stood for all places where the backup lies: which one is moved is chosen there. onDone: with whether it went well; onClose: with whether it goes on or is done.
// `over`: a file with that name lies there already: both are shown, and it is asked whether it is overwritten.
// `there`: the PC of that store. `cannot`: why nothing goes from one PC to a store of another, or into a cloud.
export default function Carry({ egg, live, pc, way, to: put, there = "", anchor, over: overwrites = false, route, onDone, onClose }: { over?: boolean; anchor?: HTMLElement; route?: { from?: string; to: string }; egg: Egg; live?: JobView; pc?: string; way: Way | ""; to?: string; there?: string; onDone: (good: boolean) => void; onClose: (went: boolean) => void }) {
  const frame = useRef(anchor ?? null);
  const list = useContext(StorePcs);
  const virtual = egg.job.id.startsWith(OURS);
  const drawn = useVirtual().held.get(egg.job.id);
  const cannot = (pc: PcView, from: string, cloud: boolean) => reaches(list, egg.job, pc, from, cloud);
  const job = drawn ?? live ?? egg.job, all = useContext(Depots), home = job.pc ?? "", several = list.length > 1;
  const [resume] = useState(() => {
    if (anchor) return drawn?.copying && !drawn.copying.ended ? { now: drawn.copying } : null;
    const same = (copying: Copying) => !copying.ended && (!way || way === copying.kind) && egg.spots.some((spot) => isIts(spot, copying));
    const ship = activeShip(job.id);
    if (ship && same(ship.copying)) return { pc: ship.pc, now: ship.copying };
    return job.copying && same(job.copying) ? { now: job.copying } : null;
  });
  const [goes, setGoes] = useState<Way>(resume?.now.kind ?? "copy"), [said, setSaid] = useState("");
  const [began, setBegan] = useState<string | null>(resume && resume.pc === undefined ? "" : null); // the end of the one before it, while this one goes
  const [file, setFile] = useState(resume?.now.file ?? egg.name);
  const [picked, setPicked] = useState(put ? `${there} ${put}` : ""), [place, setPlace] = useState(""), [only, setOnly] = useState(true); // only: the stores of the card alone
  const [sent, setSent] = useState<{ pc: string; starting?: boolean; now?: Copying } | null>(resume?.pc !== undefined ? { pc: resume.pc, now: resume.now } : null); // it goes to another PC or into a cloud: which PC does that, and how far it is
  const [dropped, setDropped] = useState(false); // the one that goes was there already
  const [taken, setTaken] = useState(""); // where the one that goes is taken from
  const moves = way === "move";
  const sources = [...egg.spots].sort((a, b) => Number(a.copy) - Number(b.copy)), able = may("delete") ? sources.filter((s) => !stays(s, true)) : []; // able: what can go from where it is
  // What is in a store already is not copied there again. A move compares it and then takes away one that lies elsewhere.
  const same = (s: Spot, id: string) => id.startsWith(`${s.pc} `) && !!all[s.pc]?.find((d) => `${s.pc} ${d.id}` === id)?.same?.includes(s.file.depot ?? ""); // another store for the same folder
  const lies = (s: Spot, id: string) => `${s.pc} ${s.file.depot}` === id || same(s, id) || s.id.startsWith(`store ${id} `), holdsIt = (id: string) => [...egg.spots, ...egg.also ?? []].some((s) => lies(s, id));
  const full = (id: string) => !overwrites && holdsIt(id) && (way === "copy" || able.every((s) => lies(s, id)));
  // Those that are registered at the card itself: the others can be chosen too, but only when they are asked for.
  const own = (pc: string, depot: string) => pc === home && (!!job.stores?.some((s) => s.depot?.id === depot) || !!job.cloudStores?.some((s) => s.id === depot));
  // The stores for all, then those of this backup alone.
  const stores = [
    ...[...list].sort((a, b) => Number(b.id === home) - Number(a.id === home)).flatMap((p) => forJob(all[p.id] ?? [], job, p.id).filter(isCopy).map((d) => ({ id: `${p.id} ${d.id}`, own: own(p.id, d.id), pc: p.id, depot: d.id, drive: d.drive, title: d.title, where: [several && p.name, d.drive ? "" : whereIs(d)].filter(Boolean).join("\u2002"), body: { depot: d.id },
      off: full(`${p.id} ${d.id}`) ? "이미 있음" : virtual ? "" : egg.spots.map((s) => cannot(p, s.pc, !!d.drive || !!s.file.guest)).sort((a, b) => a.length - b.length)[0] || d.lacks, fresh: !virtual && p.id === home && egg.spots.some((s) => s.pc === home && !s.file.guest) && !d.drive && !job.stores?.some((s) => s.depot?.id === d.id) }))),
    ...(job.stores ?? []).flatMap((s, i) => (s.depot ? [] : [{ id: s.id, own: true, pc: home, depot: "", drive: undefined, title: permanentName(s.name) || `영구 저장소 ${i + 1}`, where: storeFolder(job, s), body: { store: s.id }, off: full(s.id) ? "이미 있음" : "", fresh: false }])),
  ];
  // A file in a store that the card itself sends to lies there as one of its own: only that PC itself puts another one in its place.
  const mine = (id: string) => overwrites && [...egg.spots, ...egg.also ?? []].some((s) => lies(s, id) && !s.file.guest && s.pc === home);
  // A dropped file must never fall back to another store if its destination changes.
  const listed = way && only ? stores.filter((s) => s.own) : stores, free = listed.filter((s) => !s.off);
  const store = anchor ? stores.find((s) => s.pc === there && (s.depot || s.id) === put) : free.find((s) => s.id === picked) ?? (!way && free.length === 1 ? free[0] : undefined);
  const ships = (spot: Spot) => !!store?.drive || spot.pc !== store?.pc || (!!spot.file.guest && !mine(store.id));
  const movable = able.filter((s) => !store || !lies(s, store.id));
  // Rather one that is on the PC of the store already.
  const from = (one: Way) => (one === "copy" ? sources.find((s) => s.pc === store?.pc) ?? sources[0] : movable.find((s) => s.id === place) ?? movable[0]);
  const no = (one: Way) => {
    if ((one === "move" || overwrites) && !may("delete")) return "삭제 권한 없음";
    if (one === "copy" && store && !overwrites && holdsIt(store.id)) return "이미 있음";
    const spot = from(one);
    if (!spot) return one === "move" && able.length ? "이미 있음" : sources.length ? stays(sources[0], true) : "백업 파일 없음";
    const target = store && list.find((p) => p.id === store.pc);
    if (anchor) {
      if (!target?.online) return "연결 끊김";
      if (!store || !anchor.isConnected) return "조회 불가";
      if (store.off) return store.off;
      const freeBytes = all[there]?.find((d) => d.id === put)?.room?.free;
      if (!virtual && (overwrites || !holdsIt(store.id)) && freeBytes != null && spot.file.bytes !== null && spot.file.bytes > freeBytes) return "용량 부족";
    }
    if (target && store) {
      if (!store.depot && ships(spot)) return "공용 저장소 선택";
      return holds(egg, job) || cannot(target, spot.pc, ships(spot));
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
      const spot = egg.spots.find((s) => isIts(s, copying));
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
  const calm = useRef<HTMLButtonElement>(null);
  useEffect(() => calm.current?.focus({ preventScroll: true }), []); // what Enter does then changes nothing
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => { if (over) done.current(over.good); }, [over]);
  // What is sent for it, and where it is said.
  const wishOf = (spot: Spot) => virtual || ships(spot) ? { id: job.id, from: spot.id, name: spot.file.name, pc: spot.pc, to: store!.pc, depot: store!.depot } : { id: job.id, from: spot.id, name: spot.file.name, ...store!.body };
  const first = overwrites && !resume ? from("copy") : undefined;
  const look = useStanding(first && store && { url: virtual || ships(first) ? "/api/ship/there" : at(job.pc, "/api/disks/there"), body: wishOf(first) }, anchor, () => onClose(false));
  const go = async (one: Way, button: HTMLButtonElement) => {
    const spot = from(one);
    if (!store || !spot || no(one)) return;
    setSaid("");
    setGoes(one);
    setFile(spot.file.name);
    setTaken(spot.name);
    setDropped(one === "move" && !overwrites && holdsIt(store.id));
    const ship = ships(spot), body = { ...wishOf(spot), ...(overwrites && { over: look?.there?.mark }) };
    setSent(null);
    setBegan(ship && !virtual ? null : job.copying?.ended?.at ?? "");
    try {
      if (virtual) return void await ask(`/api/ship/${one}`, "POST", body);
      if (ship) {
        setSent({ pc: spot.pc, starting: true });
        await ask(`/api/ship/${one}`, "POST", body);
        setSent({ pc: spot.pc });
        return;
      }
      await (one === "move" ? ask(at(job.pc, "/api/disks/move"), "POST", body) : ask(`/api/jobs/${job.id}/copies/one`, "POST", body));
    } catch (e) {
      setBegan(null);
      setSent(null);
      explain(button, (e as Error).message);
    }
  };
  const stop = () => { (virtual || sent ? ask("/api/ship/stop", "POST", { id: job.id }) : ask(`/api/jobs/${job.id}/copies/stop`, "POST")).catch((e: Error) => setSaid(e.message)); };
  const now = under && going && !going.ended ? going : undefined, share = now?.share ?? 0;
  const text = said || (under ? (now?.away ? "다시 연결 대기 중" : !now || now.waiting ? "대기 중" : `${Math.floor(share * 100)}%`) : over?.text ?? "");
  const progress = <p role="status" data-good={(!said && (under || over?.good)) || undefined}>{text || "\u00a0"}<i data-on={under || undefined}><u style={{ width: `${share * 100}%` }} /></i></p>;
  const leave = () => onClose(under || !!over?.good);
  const cancel = <button type="button" {...buttonState(sent?.starting && "진행 중", "busy")} onClick={under ? stop : leave}><Steady of={["취소", "닫기"]} now={over ? "닫기" : "취소"} /></button>;
  useEffect(() => { if (virtual && !drawn) onClose(false); }, [virtual, drawn, onClose]);
  if (virtual && !drawn) return null;
  const lying = (some: typeof able, still?: boolean) => some.map((s) => <label key={s.id}><input type="radio" name={still ? undefined : "from"} disabled={still} readOnly={still} checked={!still && from("move") === s} onChange={() => setPlace(s.id)} /><Mark drive={s.drive} size={18} /><b>{s.name}</b><span>{[several && list.find((p) => p.id === s.pc)?.name, s.copy && "복사본"].filter(Boolean).join("\u2002") || (tellsAccount(s.drive) ? "" : "\u00a0")}<CloudAccount pc={s.pc} drive={s.drive} of={spotAccount(job.id, s)} /></span></label>);
  if (anchor) {
    const choice = !!route && route.from === undefined && !under && !over && movable.length > 1, lay = route?.from ?? (under || over ? taken : choice ? "" : (movable[0] ?? sources[0])?.name);
    const action = (one: Way) => {
      const reason = no(one) || (overwrites && !look ? "확인 중" : "");
      return <button key={one} type="button" className={reason ? shell.unavailable : !overwrites && one === (route ? "move" : "copy") ? base.primary : undefined} {...buttonState(reason, reason === BACKING_UP || reason === "확인 중" ? "busy" : "unavailable")} onClick={(e) => void go(one, e.currentTarget)}>{overwrites ? (one === "copy" ? "덮어쓰고 복사" : "덮어쓰고 이동") : one === "copy" ? "복사" : "이동"}</button>;
    };
    if (overwrites) return (
      <Bubble frame={frame} at="" followSize onClose={leave}>
        <div className={`${styles.carry} ${styles.quick}`} data-over={!over && !under || undefined} data-route="yes" role="group" aria-label={HAS}>
          <div className={styles.route}><strong>{HAS}</strong><b title={egg.name}>{egg.name}</b></div>
          <Compare look={look} from={route?.from ?? sources[0]?.name} to={route?.to ?? store?.title ?? ""} />
          <footer>{under || over ? <>{progress}{cancel}</> : <><small>이동하면 원본 삭제</small><button ref={calm} type="button" className={base.primary} onClick={leave}>취소</button>{action("move")}{action("copy")}</>}</footer>
        </div>
      </Bubble>
    );
    return (
      <Bubble frame={frame} at="" onClose={leave}>
        <div className={`${styles.carry} ${styles.quick}`} data-route={!!route || undefined}>
          {route && <div className={styles.route}><b title={egg.name}>{egg.name}</b><p>{lay && <span>{lay}</span>}<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg><span>{route.to}</span></p>{(under || over ? dropped : !!store && !!from("move") && holdsIt(store.id)) && <small>이미 있음. 이동하면 원본만 삭제</small>}</div>}
          {choice && <fieldset><legend>옮길 원본</legend><div className={styles.list}>{lying(movable)}</div></fieldset>}
          <footer>{under || over ? progress : <>{route ? [action("move"), action("copy")] : [action("copy"), action("move")]}</>}{cancel}</footer>
        </div>
      </Bubble>
    );
  }
  const button = (one: Way) => {
    const reason = over?.good ? "완료" : no(one) || (!store && (free.length ? "저장소 선택" : listed.find((s) => s.off === "프로그램 버전업 필요")?.off || "놓을 수 있는 저장소 없음"));
    return <button type="button" className={under || reason ? shell.unavailable : one === (way || "copy") ? base.primary : undefined} {...buttonState(under ? "진행 중" : reason, under || reason === BACKING_UP ? "busy" : "unavailable")} onClick={(e) => void go(one, e.currentTarget)}><Sign of={one === "move" ? "open" : "copy"} /><Steady of={one === "move" ? ["이동", "이동 중"] : ["복사", "복사 중"]} now={under && (now?.kind ?? goes) === one ? (one === "move" ? "이동 중" : "복사 중") : one === "move" ? "이동" : "복사"} /></button>;
  };
  const line = (s: typeof stores[number], still?: boolean) => <label key={s.id} data-off={!!s.off || undefined}><input type="radio" name={still ? undefined : "to"} disabled={still} readOnly={still} checked={!still && store?.id === s.id} onChange={(e) => { if (s.off) return explain(e.currentTarget, s.off); setPicked(s.id); setSaid(""); }} /><Mark drive={s.drive} size={18} /><b>{s.title}</b><span title={s.drive ? undefined : s.where}>{s.where}<CloudAccount bucket pc={s.pc} drive={s.drive} of={storeAccount(s.depot)} /></span><em>{s.off || (moves && holdsIt(s.id) ? ONLY_DROPS : holdsIt(s.id) ? "이미 있음" : s.fresh ? "새로 연결" : "\u00a0")}</em></label>;
  // Those of the card first. While only they are listed the checkbox says so already.
  const rows = (some: typeof stores, still?: boolean) => <>
    {([["내 백업 카드에 있는 저장소", true], ["다른 저장소", false]] as const).map(([name, mine]) => { const its = some.filter((s) => s.own === mine); return its.length > 0 && <div key={name} role="group" aria-label={name}>{(still || !way || !only) && <h4>{name}</h4>}{its.map((s) => line(s, still))}</div>; })}
    {!some.length && <p>{way && only ? "이 카드에 영구 저장소 없음" : "등록된 영구 저장소 없음"}</p>}
  </>;
  return (
    <Popup kept title={moves ? "영구 저장소로 이동" : way ? "영구 저장소에 복사" : "복사, 이동"} sign={moves ? "open" : "copy"} onClose={leave}>
      <div className={styles.carry}>
        <div className={styles.which}><Tiny of={egg.shapes[0]} /><b title={egg.name}>{egg.name}</b><small>{[nameOf(job), pc, egg.at && time(egg.at), typeof egg.size === "number" && bytes(egg.size)].filter(Boolean).join("\u2002")}</small></div>
        <fieldset disabled={under} aria-label="영구 저장소">
          <div className={styles.title}>
            <h3>영구 저장소</h3>
            {way && <label className={styles.only}><input type="checkbox" checked={only} disabled={under} onChange={(e) => {
              setOnly(e.target.checked);
              setSaid("");
              if (e.target.checked && !stores.find((s) => s.id === picked)?.own) setPicked("");
            }} />내 백업 카드에 있는 것만</label>}
          </div>
          {/* As high as with all of them, whatever is listed. */}
          <div className={styles.frame}>
            <div className={styles.list} aria-hidden="true" inert>{rows(stores, true)}</div>
            <div className={styles.list} data-none={!listed.length || undefined}>{rows(listed)}</div>
          </div>
        </fieldset>
        {moves && able.length > 1 && <fieldset disabled={under}>
          <legend>옮길 원본</legend>
          <div className={styles.frame}>
            <div className={styles.list} aria-hidden="true" inert>{lying(able, true)}</div>
            <div className={styles.list}>{lying(movable)}</div>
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
