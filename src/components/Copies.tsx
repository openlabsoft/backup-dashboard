import { permanentName } from "@/lib/words";
import { block, explain, buttonState } from "./explain";
import Bubble from "./Bubble";
import { useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CLOUDS, fileOf } from "@/lib/steps";
import type { Job, JobView, LogEntry, Store, StoreView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import { useComing } from "./coming";
import part from "./Part.module.css";
import { OURS } from "./pretend-state";
import { Depots, startsShared, StorePcs, useDepots } from "./depots";
import Dim from "./Dim";
import { unfold, useFold } from "./folds";
import look from "./Copies.module.css";
import { Sign } from "./Icon";
import { bytes, time } from "./format";
import { nameOf } from "./kinds";
import { at, may, most } from "./me";
import Lies from "./Lies";
import { EMPTY, inDepot } from "./folder-names";
import { arrive, New } from "./New";
import Part, { Numbered, Row, Rows } from "./Part";
import { partOf } from "./parts";
import Popup from "./Popup";
import { Choice, Either, Give, Joined, storeFolder, Whose } from "./Shared";

const activity = (job: JobView) => job.copying?.waiting ? "차례 기다림" : job.copying?.kind === "move" ? "이동 중" : "복사 중";

// How far the copying is, or how the last one went. Always as high.
export function Going({ job, kind, said }: { job: JobView; kind: "copy" | "move"; said: { text: string; good: boolean } | null }) {
  const [sure, setSure] = useState("");
  const now = job.copying?.kind === kind ? job.copying : null, ended = now?.ended, under = !!now && !ended;
  const done = ended && (!said || said.good) ? ended : said;
  return (
    <div className={look.going}>
      <p className={under || !done || done.text === "취소됨" ? undefined : done.good ? styles.ok : styles.failed} role="status">{under ? (now.waiting ? "앞의 백업이 끝나기를 기다리는 중" : `${now.nth} / ${now.of}  ${Math.floor(now.share * 100)}%`) : (sure || done?.text) ?? "\u00a0"}</p>
      <div className={styles.whole}><span style={{ width: `${under ? now.share * 100 : 0}%` }} /></div>
      <button type="button" {...buttonState(under ? activity(job) : "복사 중이 아님", under ? "busy" : "unavailable", under)} onClick={() => { setSure(""); ask(`/api/jobs/${job.id}/copies/stop`, "POST").catch((e: Error) => setSure(e.message)); }}>취소</button>
    </div>
  );
}

// The copy and move actions share a fixed-height row with their progress.
export default function Copies({ job, source, names, all, onAll }: { source: (name: string) => { from: string; name: string }; job: JobView; names: string[]; all: boolean; onAll: (on: boolean) => void }) {
  const [local, setStores] = useState<StoreView[] | null>(null);
  const [supported, setSupported] = useState(false);
  const [overwrite, choose] = useState(() => {
    try { return localStorage.getItem("copy-overwrite") === "yes"; } catch { return false; }
  });
  const [shipped, setShipped] = useState<JobView["copying"]>();
  const [shipping, setShipping] = useState(false);
  const depots = useContext(Depots), pcs = useContext(StorePcs);
  const clouds = job.id.startsWith(OURS) ? [] : pcs.flatMap((pc) =>
    (depots[pc.id] ?? []).filter((d) => d.copy && d.drive).map((d) =>
      ({ id: JSON.stringify([pc.id, d.id]), title: [pc.name, d.title].filter(Boolean).join(" "), pc: pc.id, depot: d.id })));
  const stores = local && [...local, ...clouds];
  const cloudKey = clouds[0]?.id ?? "";
  const cloud = clouds.find((s) => s.id === to);
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  const [moves, setMoves] = useState(false);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [sent, setSent] = useState<{ move: boolean; previous: string; count: number } | null>(null);
  const [stopping, setStopping] = useState(false);
  const copy = useRef<HTMLButtonElement>(null), move = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let left = false;
    ask<{ stores: StoreView[]; moveMany?: boolean; overwrite?: boolean }>(`/api/jobs/${job.id}/copies`).then((v) => {
      if (left) return;
      setStores(v.stores);
      setMoves(!!v.moveMany);
      setSupported(!!v.overwrite);
      setTo(v.stores[0]?.id ?? cloudKey);
    }, (e: Error) => { if (!left) setError(e.message); });
    return () => { left = true; };
  }, [job.id, cloudKey]);
  const current = shipping ? shipped : job.copying;
  const running = current && !current.ended ? current : null;
  const ended = current?.ended;
  const under = !!running || !!sent;
  const chosen = stores?.find((s) => s.id === to);
  const selected = [...new Set(names)];
  const why = (moving: boolean) => {
    if (under) return activity(job);
    if (!selected.length) return moving ? "이동할 백업 파일 선택 필요" : "복사할 백업 파일 선택 필요";
    if (!chosen) return error || (stores ? "등록한 영구 저장소 없음" : "불러오는 중");
    if (overwrite && !supported) return "프로그램 버전업 필요";
    if ((moving || overwrite) && !may("delete")) return "삭제 권한 없음";
    return moving && !moves && "프로그램 버전업 필요";
  };
  function finish(moving: boolean, text: string, good: boolean) {
    setShipping(false);
    if (shipping) window.dispatchEvent(new CustomEvent("copies-changed", { detail: job.id }));
    setSent(null);
    setStopping(false);
    if (moving && good) onAll(false);
    const button = moving ? move.current : copy.current;
    if (button) requestAnimationFrame(() => {
      const failed = !good && text !== "취소됨" && text !== "이미 있음";
      if (button.isConnected) explain(button, text, failed ? 3500 : 2000, 560, failed);
    });
  }
  const report = useEffectEvent(finish);
  useEffect(() => {
    if (!shipping) return;
    let left = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const { copying } = await ask<{ copying: JobView["copying"] }>(`/api/ship/state/${job.id}`);
        if (left) return;
        if (!copying) throw new Error("대시보드가 다시 켜져 중단");
        setShipped(copying);
        if (copying.ended) return;
      } catch (e) {
        if (!left) report(!!sent?.move, (e as Error).message, false);
        return;
      }
      timer = setTimeout(poll, 400);
    }
    void poll();
    return () => { left = true; clearTimeout(timer); };
  }, [shipping, job.id, sent]);
  useEffect(() => {
    if (!sent || !ended || ended.at === sent.previous) return;
    const frame = requestAnimationFrame(() => report(sent.move, ended.text, ended.good));
    return () => cancelAnimationFrame(frame);
  }, [ended, sent]);
  async function go(moving: boolean) {
    if (under || !chosen) return;
    setConfirm(null);
    setStopping(false);
    setSent({ move: moving, count: selected.length, previous: ended?.at ?? "" });
    try {
      if (cloud) {
        await ask(moving ? "/api/ship/move" : "/api/ship/copy", "POST", {
          id: job.id, items: selected.map(source), pc: job.pc ?? "", to: cloud.pc, depot: cloud.depot, overwrite,
        });
        setShipped(undefined);
        setShipping(true);
      } else if (moving) await ask(at(job.pc, "/api/disks/move-many"), "POST", { id: job.id, names: selected, store: to, overwrite });
      else await ask(`/api/jobs/${job.id}/copies`, "POST", { names: selected, store: to, overwrite });
    } catch (e) {
      finish(moving, (e as Error).message, false);
    }
  }
  async function stop(button: HTMLButtonElement) {
    setStopping(true);
    try { await (shipping ? ask("/api/ship/stop", "POST", { id: job.id }) : ask(`/api/jobs/${job.id}/copies/stop`, "POST")); }
    catch (e) { explain(button, (e as Error).message); }
    finally { setStopping(false); }
  }
  const share = Math.floor((running?.share ?? 0) * 100);
  const count = sent?.count ?? running?.of ?? 0;
  return (
    <section className={look.copies}>
      <label className={look.tick}><input type="checkbox" checked={all} disabled={under} onChange={(e) => onAll(e.target.checked)} />모두 선택</label>
      <div className={look.box}>
        <div className={look.heading}>
          <h3>선택한 파일을 영구 저장소에 복사 또는 이동</h3>
          <div className={look.policy} inert={under}>
            있는 파일
            <div className={part.whose} role="radiogroup" aria-label="있는 파일">
              {[false, true].map((value) => <label key={String(value)}>
                <input type="radio" name="existing-copy" checked={value === overwrite} onChange={() => {
                  choose(value);
                  try { localStorage.setItem("copy-overwrite", value ? "yes" : "no"); } catch { /* session only */ }
                }} />{value ? "덮어쓰기" : "건너뜀"}
              </label>)}
            </div>
          </div>
        </div>
        <div className={look.switcher}>
          <div className={look.actions} inert={under}>
            <select aria-label="영구 저장소" value={to} onChange={(e) => setTo(e.target.value)}>{stores?.length ? stores.map((s) => <option key={s.id} value={s.id}>{s.title}</option>) : <option value="">{error || (stores ? "등록한 영구 저장소 없음" : "불러오는 중")}</option>}</select>
            <button type="button" ref={copy} className={styles.primary} {...block(why(false))} onClick={() => void go(false)}><Sign of="copy" />{`복사 (${selected.length})`}</button>
            <button type="button" ref={move} className={styles.primary} aria-haspopup="dialog" aria-expanded={!!confirm} {...block(why(true))} onClick={() => setConfirm(selected)}><Sign of="open" />{`이동 (${selected.length})`}</button>
          </div>
          <div className={look.progress} inert={!under}>
            <div role="status"><b>{running?.to || chosen?.title}</b><span>{running?.waiting ? "차례 기다림" : `${running?.nth ?? 1} / ${count}`}</span><strong>{share}%</strong></div>
            <div className={look.track}><span style={{ width: `${share}%` }} /></div>
            <button type="button" {...block(stopping || !running ? "진행 중" : "", true)} onClick={(e) => void stop(e.currentTarget)}>취소</button>
          </div>
        </div>
      </div>
      {confirm && <Bubble frame={move} at="" confirm="영구 저장소로 이동" onClose={() => setConfirm(null)}>
        <div className={look.confirm}>
          <strong>{`${confirm.length}개 이동?`}</strong>
          <button type="button" onClick={() => setConfirm(null)}>취소</button>
          <button type="button" className={styles.primary} {...block(why(true) || (confirm.length !== selected.length || confirm.some((name, i) => selected[i] !== name)) && "백업 파일 확인 불가")} onClick={() => void go(true)}>확인</button>
        </div>
      </Bubble>}
    </section>
  );
}

// The backups that are kept, to be ticked and copied to one copy store: opened from its line on the card.
export function CopyTo({ job, store, onClose }: { job: JobView; store: StoreView; onClose: () => void }) {
  const [log, setLog] = useState<LogEntry[]>(job.log);
  const [has, setHas] = useState<string[]>([]);
  const [names, setNames] = useState<string[]>([]);
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  const over = job.copying?.ended?.at;
  useEffect(() => {
    let left = false;
    ask<{ log?: LogEntry[] }>(`/api/jobs/${job.id}/log`).then((v) => { if (!left && v.log) setLog(v.log); }, () => { /* the latest ones are known anyway */ });
    ask<{ stores: StoreView[] }>(`/api/jobs/${job.id}/copies`).then((v) => { if (!left) setHas(v.stores.find((s) => s.id === store.id)?.has ?? []); }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    return () => { left = true; };
  }, [job.id, store.id, over]);
  const count = Math.max(0, job.count ?? 0, ...Object.values(job.counts ?? {}).map((n) => n ?? 0));
  const files = log.flatMap((e, i) => { const name = e.ok && !e.gone && fileOf(e.message); return name && log.findIndex((o) => o.message === e.message) === i ? [{ name, at: e.at, size: e.size }] : []; }).slice(0, Math.min(count, job.keep));
  const under = !!job.copying && !job.copying.ended;
  async function go() {
    setSaid(null);
    try {
      await ask(`/api/jobs/${job.id}/copies`, "POST", { names, store: store.id });
      setNames([]);
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
    }
  }
  return (
    <Popup title={`${nameOf(job)} 백업 파일 복사`} sign="copy" onClose={onClose}>
      <div className={styles.stack}>
        <div className={look.to}>
          <p data-keep><b>{store.title}</b> <span>{storeFolder(job, store)}</span></p>
          <label className={look.tick}><input type="checkbox" checked={files.length > 0 && names.length === files.length} disabled={under} onChange={(e) => setNames(e.target.checked ? files.map((f) => f.name) : [])} />모두 선택</label>
        </div>
        <div className={look.files}>
          {files.map(({ name, at, size }) => (
            <label key={name}>
              <input type="checkbox" checked={names.includes(name)} disabled={under} onChange={(e) => setNames(e.target.checked ? [...names, name] : names.filter((one) => one !== name))} />
              <b>{time(at)}</b><span data-keep title={name}>{name}</span><i>{size === undefined ? "\u00a0" : bytes(size)}</i><em>{has.includes(name) ? "복사됨" : "\u00a0"}</em>
            </label>
          ))}
        </div>
        <Going job={job} kind="copy" said={said} />
        <div className={styles.actions}><button type="button" className={styles.primary} {...block(under ? activity(job) : !names.length && "복사할 백업 파일 선택 필요", under)} onClick={() => void go()}>{`복사 (${names.length})`}</button></div>
      </div>
    </Popup>
  );
}

// One copy store in the settings: a folder for this backup alone, or one of the stores that all can use, as with the places. Other names for the fields, so that they are not taken for those of a place.
function OneStore({ job, store, called, first, isNew, onRemove }: { job: Job; store: Store; called: string; first: boolean; isNew: boolean; onRemove: () => void }) {
  const { pc, rooms, id: jobId } = job as JobView, depots = useDepots(pc);
  const [open, setOpen] = useFold(`set ${pc ?? ""} ${jobId} ${store.id}`, first, first);
  const [there, setThere] = useState("");
  const [share, setShare] = useState(() => !!store.depot || (isNew && startsShared(depots, true)));
  const [id, setId] = useState(store.depot?.id ?? "");
  const [typed, setTyped] = useState(store.depot ? "" : store.dest);
  const depot = depots.find((d) => d.id === id);
  return (
    <Part data-store={store.id} open={open} onOpen={setOpen} title={<h4><span data-keep={!!store.name || undefined}>{called}</span>{isNew && <New />}</h4>}
      brief={<Lies filled={{ ...EMPTY, dest: !share ? typed : !depot ? "" : store.depot?.id === id ? storeFolder(job as JobView, store) : inDepot(depot, job).dest }} called={share ? depot?.title : undefined} room={share ? depot?.room : !store.depot && typed === store.dest ? rooms?.[`store ${store.id}`] : undefined} />}
      tools={<><Whose share={share} name="storeShare" onShare={(next) => { setShare(next); if (!open) setOpen(true); }} /><button type="button" title="복사한 파일은 유지" onClick={onRemove}><Sign of="remove" />삭제</button></>}>
      <Either share={share}
        own={<>
          <label>영구 저장소 위치
            <select value="folder" onChange={(e) => explain(e.currentTarget, "클라우드는 영구 저장소로 사용 불가")}><option value="folder">폴더</option>{["구글 드라이브 API", ...Object.values(CLOUDS)].map((name) => <option key={name}>{`${name} (영구 저장소로 사용 불가)`}</option>)}</select>
          </label>
          <CheckField name="storeDest" text="영구 저장소 폴더" defaultValue={store.dest} use="save" onChange={(e) => setTyped(e.target.value.trim())} />
          <Give job={job} called={called} what={{ store: store.id }} onDone={(one, there = "") => { setThere(there); setId(one); setShare(true); }} />
        </>}
        shared={<>
          <Choice copy job={job} id={id} name="storeDepot" now={store.depot?.id && store.depot.id === id ? { dest: storeFolder(job as JobView, store) } : undefined} onPick={(one) => { setThere(""); setId(one); }} />
          <Joined there={there} />
        </>} />
    </Part>
  );
}
// The copy stores of a backup, a part of the settings by itself. They are saved with the rest of the form. `sync`: has no backup files that could be copied; begun: every part starts open.
export function CopyStores({ job, sync, begun }: { job: Job; sync: boolean; begun: boolean }) {
  const [stores, setStores] = useState(job.stores ?? []);
  const { list, isNew, drop } = useComing(stores, (id) => setStores((now) => now.filter((s) => s.id !== id)));
  function add(e: React.MouseEvent<HTMLElement>) {
    const id = Math.random().toString(36).slice(2).padEnd(8, "0").slice(0, 8), all = e.currentTarget.closest<HTMLElement>("[data-copies]")!;
    unfold(all);
    flushSync(() => setStores([...stores, { id, name: "", dest: "" }]));
    arrive(all.querySelector<HTMLElement>(`[data-store="${id}"]`));
  }
  return (
    <Numbered data-copies id={partOf(job, "copies")} first={begun} must={begun} title="영구 저장소 설정"
      brief={() => (sync ? ["동기화 백업은 영구 저장소 사용 불가"] : stores.length ? [permanentName(stores[0].name) || `영구 저장소 ${1}`, ...(stores.length > 1 ? [`외 ${stores.length - 1}곳`] : [])] : [])}
      tools={<button type="button" {...block(sync ? "동기화 백업은 영구 저장소 사용 불가" : stores.length >= most().places && `최대 ${most().places}개`)} onClick={add}><Sign of="add" />{`영구 저장소 추가 (${stores.length}/${most().places})`}</button>}>
      {sync && <p className={styles.soft}>동기화 백업은 영구 저장소 사용 불가</p>}
      <Rows>
        {list.map(({ gone, ...store }, i) => (
          <Row key={store.id} gone={gone} fresh={isNew(store.id)}><Dim off={sync}><OneStore job={job} store={store} first={begun || isNew(store.id)} isNew={isNew(store.id)} called={permanentName(store.name) || `영구 저장소 ${i + 1}`} onRemove={() => drop(store.id)} /></Dim></Row>
        ))}
      </Rows>
    </Numbered>
  );
}
// What is filled in there.
export const storesIn = (form: HTMLFormElement) => [...form.querySelectorAll<HTMLElement>("[data-store]")].map((one) => {
  const value = (name: string) => one.querySelector<HTMLInputElement | HTMLSelectElement>(`[name=${name}]`)?.value;
  return { id: one.dataset.store, share: value("storeShare"), depot: value("storeDepot"), dest: value("storeDest") };
});
