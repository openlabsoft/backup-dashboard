import { OWN, placesOf, storeSub } from "@/lib/places";
import { followShip } from "./transfers";
import { keptLog, retained } from "./egg-log";
import { everyPage, paged, query } from "./paged";
import type { Page } from "@/lib/pages";
import { permanentName } from "@/lib/words";
import { block, explain, buttonState } from "./explain";
import { ArchiveFields } from "./Archive";
import Bubble from "./Bubble";
import { useContext, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { fileOf } from "@/lib/steps";
import type { Job, JobView, LogEntry, RoomView, Store, StoreView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import { useComing } from "./coming";
import part from "./Part.module.css";
import { OURS } from "@/lib/virtual-id";
import { Depots, forJob, StorePcs, useDepots } from "./depots";
import Dim from "./Dim";
import { unfold, useFold } from "./folds";
import look from "./Copies.module.css";
import { Sign } from "./Icon";
import { bytes, time } from "./format";
import { nameOf } from "./kinds";
import { at, may, most } from "./me";
import Label from "./Label";
import { Live } from "./keep";
import { PlaceFields } from "./Storage";
import { valuesIn } from "./values";
import { crossing, Crossings } from "./survey";
import Lies, { Road } from "./Lies";
import Meter from "./Meter";
import tabs from "./StoreTab.module.css";
import { cut, EMPTY, filledOf, inDepot, wayIn } from "./folder-names";
import { arrive, New } from "./New";
import Part, { Numbered, Row, Rows } from "./Part";
import { partOf } from "./parts";
import Popup from "./Popup";
import CloudAccount from "./CloudAccount";
import { tr } from "@/i18n";
import { storeAccount, tellsAccount, useAccounts } from "./accounts";
import { Choice, Either, EndFolder, Give, Joined, storeFolder, useEndFolder } from "./Shared";

const activity = (job: JobView) => job.copying?.waiting ? "차례 기다림" : job.copying?.kind === "move" ? "이동 중" : "복사 중";

// How far the copying is, or how the last one went. Always as high. children: the button that begins it, in one line with all of this; the bar is only there then while something goes.
export function Going({ job, kind, said, shipping, children }: { children?: React.ReactNode; job: JobView; shipping?: boolean; kind: "copy" | "move"; said: { text: string; good: boolean } | null }) {
  const [sure, setSure] = useState("");
  const now = job.copying?.kind === kind ? job.copying : null, ended = now?.ended, under = !!now && !ended;
  const done = ended && (!said || said.good) ? ended : said;
  return (
    <div className={children ? look.foot : look.going} data-under={under || undefined}>
      <p className={under || !done || done.text === "취소됨" ? undefined : done.good ? styles.ok : styles.failed} role="status">{under ? (now.waiting ? "앞의 백업이 끝나기를 기다리는 중" : `${now.nth} / ${now.of}  ${Math.floor(now.share * 100)}%`) : (sure || done?.text) ?? "\u00a0"}</p>
      <div className={styles.whole}><span style={{ width: `${under ? now.share * 100 : 0}%` }} /></div>
      <button type="button" {...buttonState(under ? activity(job) : "복사 중이 아님", under ? "busy" : "unavailable", under)} onClick={() => { setSure(""); (shipping ? ask("/api/ship/stop", "POST", { id: job.id }) : ask(`/api/jobs/${job.id}/copies/stop`, "POST")).catch((e: Error) => setSure(e.message)); }}>취소</button>
      {children}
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
  const mailAt = useAccounts(job.id.startsWith(OURS) ? [] : pcs.map((pc) => pc.id));
  const clouds = job.id.startsWith(OURS) ? [] : pcs.flatMap((pc) =>
    forJob(depots[pc.id] ?? [], job, pc.id).filter((d) => d.copy && d.drive).map((d) =>
      ({ id: JSON.stringify([pc.id, d.id]), title: [pc.name, d.title].filter(Boolean).join(" "), about: tellsAccount(d.drive) ? tr(mailAt(pc.id, storeAccount(d.id))) : "", pc: pc.id, depot: d.id, lacks: d.lacks })));
  // The stores of the card itself. Of a real card the program tells no others but the clouds, of a virtual one it tells all there are.
  const own = (s: { id: string }) => {
    const cloud = clouds.find((c) => c.id === s.id);
    return cloud ? cloud.pc === (job.pc ?? "") && !!job.cloudStores?.some((c) => c.id === cloud.depot) : !job.id.startsWith(OURS) || !!job.stores?.some((c) => c.id === s.id);
  };
  const [only, setOnly] = useState(true);
  const every = local && [...local, ...clouds], stores = only && every ? every.filter(own) : every;
  const none = only ? "이 카드에 영구 저장소 없음" : "등록한 영구 저장소 없음";
  const cloudKey = clouds[0]?.id ?? "";
  const [to, setTo] = useState("");
  const cloud = clouds.find((s) => s.id === to);
  const [error, setError] = useState("");
  const [moves, setMoves] = useState(false);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [sent, setSent] = useState<{ move: boolean; previous: string; count: number } | null>(null);
  const [stopping, setStopping] = useState(false);
  const copy = useRef<HTMLButtonElement>(null), move = useRef<HTMLButtonElement>(null);
  const start = useEffectEvent((local: StoreView[]) => setTo([...local, ...clouds].find((s) => !only || own(s))?.id ?? ""));
  useEffect(() => {
    let left = false;
    ask<{ stores: StoreView[]; moveMany?: boolean; overwrite?: boolean }>(`/api/jobs/${job.id}/copies?has=no`).then((v) => {
      if (left) return;
      setStores(v.stores);
      setMoves(!!v.moveMany);
      setSupported(!!v.overwrite);
      start(v.stores);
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
    if (!chosen) return error || (stores ? none : "불러오는 중");
    if (cloud?.lacks) return cloud.lacks;
    if ("dest" in chosen && !chosen.dest) return "설정 필요";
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
    return followShip(job.id, job.pc ?? "", 400, (copying) => {
      if (copying) setShipped(copying);
      else report(!!sent?.move, "대시보드가 다시 켜져 중단", false);
    }, (e) => report(!!sent?.move, e.message, false));
  }, [shipping, job.id, job.pc, sent]);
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
            <label className={look.tick}><input type="checkbox" checked={only} onChange={(e) => {
              const on = e.target.checked, left = every?.filter((s) => !on || own(s)) ?? [];
              setOnly(on);
              if (!left.some((s) => s.id === to)) setTo(left[0]?.id ?? "");
            }} />내 카드 저장소만</label>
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
            <select aria-label="영구 저장소" value={to} onChange={(e) => setTo(e.target.value)}>{stores?.length ? stores.map((s) => <option key={s.id} value={s.id}>{"about" in s && s.about ? `${s.title}\u2002${s.about}` : s.title}</option>) : <option value="">{error || (stores ? none : "불러오는 중")}</option>}</select>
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

// What is in one copy store already, by its names.
export const copiedTo = (job: JobView, store: string) => everyPage((after) => paged<Page<string>>(job.pc ?? "", `/api/jobs/${job.id}/copies/page${query({ store, after })}`, async () => {
  const items = (await ask<{ stores: StoreView[] }>(`/api/jobs/${job.id}/copies`)).stores.find((s) => s.id === store)?.has ?? [];
  return { items, total: items.length };
}), (name) => name);

// The backups that are kept, to be ticked and copied to one copy store: opened from its line on the card.
export function CopyTo({ job, store, onClose }: { job: JobView; store: StoreView; onClose: () => void }) {
  const [log, setLog] = useState<LogEntry[]>(job.log);
  const [has, setHas] = useState<string[]>([]);
  const [names, setNames] = useState<string[]>([]);
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  const cloud = job.cloudStores?.find((s) => s.id === store.id);
  const remote = !!cloud;
  const [shipped, setShipped] = useState<JobView["copying"]>();
  const [shipping, setShipping] = useState(false);
  useEffect(() => {
    if (!shipping) return;
    return followShip(job.id, job.pc ?? "", 400, (now) => {
      setShipped(now);
      if (!now || now.ended) {
        setShipping(false);
        window.dispatchEvent(new CustomEvent("copies-changed", { detail: job.id }));
      }
    }, (e) => { setShipping(false); setSaid({ text: e.message, good: false }); });
  }, [job.id, job.pc, shipping]);
  const over = (cloud ? shipped : job.copying)?.ended?.at;
  const shown = useRef(job);
  useEffect(() => { shown.current = job; });
  useEffect(() => {
    let left = false;
    keptLog(shown.current).then((log) => { if (!left) setLog(log); }, () => { /* the latest ones are known anyway */ });
    if (!remote) copiedTo(shown.current, store.id).then((names) => { if (!left) setHas(names); }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    return () => { left = true; };
  }, [job.id, store.id, over, remote]);
  const count = Math.max(0, job.count ?? 0, ...Object.values(job.counts ?? {}).map((n) => n ?? 0));
  const files = retained(log).flatMap((e) => { const name = fileOf(e.message); return name ? [{ name, at: e.at, size: e.size }] : []; }).slice(0, Math.min(count, job.keep));
  const under = shipping || (!!job.copying && !job.copying.ended);
  async function go() {
    setSaid(null);
    try {
      if (cloud) {
        const items = names.map((name) => {
          const entry = log.find((e) => fileOf(e.message) === name);
          const from = placesOf(job).find((p) => entry?.names?.[p.id])?.id ?? job.placeId ?? "first";
          return { name: entry?.names?.[from] ?? name, from };
        });
        await ask("/api/ship/copy", "POST", { id: job.id, pc: job.pc ?? "", to: job.pc ?? "", depot: cloud.id, items });
        setShipped(undefined);
        setShipping(true);
      } else await ask(`/api/jobs/${job.id}/copies`, "POST", { names, store: store.id });
      setNames([]);
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
    }
  }
  return (
    <Popup title={`${nameOf(job)} 백업 파일 가져오기`} sign="bring" onClose={onClose}>
      <div className={styles.stack}>
        <div className={look.to}>
          <p data-keep><b>{store.title}</b> <span>{cloud?.drive?.folder ?? storeFolder(job, store)}</span><CloudAccount className={styles.beside} pc={job.pc} drive={cloud?.drive} of={storeAccount(cloud?.id)} /></p>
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
        <Going shipping={remote} job={cloud ? { ...job, copying: shipped } : job} kind="copy" said={said} />
        <div className={styles.actions}><button type="button" className={styles.primary} {...block(under ? activity(job) : !names.length && "복사할 백업 파일 선택 필요", under)} onClick={() => void go()}>{`복사 (${names.length})`}</button></div>
      </div>
    </Popup>
  );
}

// One copy store in the settings. Other names for the fields, so that they are not taken for those of a place.
function OneStore({ job, store, called, onName, first, isNew, initialShare, onRemove }: { job: Job; store: Store; called: string; onName?: (name: string) => Promise<void>; first: boolean; isNew: boolean; initialShare?: boolean; onRemove: () => void }) {
  const { pc, rooms, id: jobId } = job as JobView, depots = useDepots(pc);
  const [open, setOpen] = useFold(`set ${pc ?? ""} ${jobId} ${store.id}`, first, first);
  const [there, setThere] = useState("");
  const live = useContext(Live) ?? job as JobView;
  const cloud = live.cloudStores?.find((s) => s.key === store.id);
  const place = "copy_" + store.id;
  const [storage, setStorage] = useState<string>(cloud?.drive?.s3?.kind ?? (cloud ? "drive" : "folder"));
  const [share, setShare] = useState(initialShare ?? !!store.depot);
  const [id, setId] = useState(store.depot?.id ?? "");
  const tail = useEndFolder(job, id, store.depot);
  const ownId = OWN + store.id, ownTail = useEndFolder(job, ownId, { id: ownId, sub: storeSub(job, { ...store, depot: undefined }), ...(store.tail?.sub && { manual: true }) }), tailField = useId();
  const [typed, setTyped] = useState(store.depot ? "" : store.dest);
  const depot = depots.find((d) => d.id === id);
  const [room, setRoom] = useState<RoomView>();
  const folder = typed && storeFolder(job as JobView, { ...store, dest: typed, depot: undefined, tail: ownTail.manual ? { sub: ownTail.sub } : undefined });
  const crossed = useContext(Crossings)[store.id], problem = crossed && crossing(crossed);
  const space = room ?? (!store.depot && typed === store.dest ? rooms?.[`store ${store.id}`] : undefined);
  const where = <CheckField name="storeDest" text="영구 저장소 폴더" defaultValue={store.dest} store={store.depot ? "" : store.dest} use="save" problem={problem} onRoom={setRoom} onChange={(e) => { setRoom(undefined); setTyped(e.target.value.trim().replace(/^"|"$/g, "")); }} />;
  const fields = live.ownTails ? <div className={tabs.endRow}>{where}<EndFolder id={ownId} field={tailField} name="storeOwnTail" tail={ownTail} /></div> : where;
  const custom = !!live.cloudStores && (isNew || !!cloud);
  const drive = cloud?.drive;
  return (
    <Part data-store={store.id} data-called={share && depot ? depot.title : called} data-place={custom ? place : undefined} open={open} onOpen={setOpen} title={<h4><Label name={called} own={permanentName(store.name)} about="영구 저장소 이름 변경" onKeep={may("edit") ? onName ?? ((called) => ask(`/api/jobs/${jobId}`, "PUT", { store: store.id, called })) : undefined} />{isNew && <New />}</h4>}
      brief={cloud && !share && storage !== "folder" ? <Lies account={storage === filledOf(cloud).storage && <CloudAccount pc={pc} drive={drive} of={storeAccount(cloud.id)} />} filled={filledOf(cloud)} way={drive?.way} room={cloud.room} /> : <Lies account={share && depot && <CloudAccount pc={pc} drive={depot.drive} of={storeAccount(depot.id)} />} filled={share && depot ? inDepot(depot, job, tail.sub) : { ...EMPTY, dest: share ? "" : typed }} way={share && depot ? wayIn(depot, job, tail.sub) : undefined} called={share ? depot?.title : undefined} room={share ? depot?.room : !store.depot && typed === store.dest ? rooms?.[`store ${store.id}`] : undefined} />}
      tools={<><input type="hidden" name="storeShare" value={share ? "yes" : "no"} /><button type="button" title="복사한 파일은 유지" onClick={onRemove}><Sign of="remove" />삭제</button></>}>
      {onName && store.name && <input type="hidden" name="storeName" value={store.name} />}
      <Either share={share}
        own={<>
          {custom ? <Live.Provider value={{ ...live, more: [{ id: place, dest: "", drive }] }}>
            <PlaceFields copy job={{ ...job, type: "folder", drive, dest: store.dest }} place={place} method="zip" connection={drive?.connection} onStore={setStorage} folderField={fields} />
          </Live.Provider> : fields}
          {storage !== "folder" ? <Meter room={cloud?.room} /> : <div className={tabs.goes}>
            <p><span>실제 복사 폴더</span><b data-keep title={folder}>{folder ? <Road path={cut(folder)} /> : "\u00a0"}</b></p>
            <Meter room={space} />
          </div>}
          <Give job={job} called={called} what={{ store: store.id, empty: storage === "folder" && !typed }} onDone={(one, there = "") => { setThere(there); setId(one); setShare(true); }} />
        </>}
        shared={<>
          <Choice place={place} tail={tail} problem={problem} copy job={job} id={id} name="storeDepot" now={store.depot?.id && store.depot.id === id ? { dest: storeFolder(job as JobView, store) } : undefined} onPick={(one) => { setThere(""); setId(one); }} />
          <Joined there={there} />
        </>} />
      {live.archived && <ArchiveFields rule={live.archive?.[store.id]} />}
    </Part>
  );
}
// The copy stores of a backup, a part of the settings by itself. They are saved with the rest of the form. `sync`: has no backup files that could be copied; begun: every part starts open.
// kept: saved with the form still open, so they are linked to what the program has now.
export function CopyStores({ job, kept, sync, begun }: { job: Job; kept: boolean; sync: boolean; begun: boolean }) {
  const [local, setStores] = useState(() => {
    const all = [...job.stores ?? []];
    for (const s of (job as JobView).cloudStores ?? []) all.splice(s.position, 0, { id: s.key, name: s.name, dest: "", ...(s.link && { depot: s.tail ?? { id: s.link, sub: "" } }) });
    return all;
  });
  const live = useContext(Live) ?? job;
  const saved = (id: string) => live.stores?.find((s) => s.id === id) ?? (live as JobView).cloudStores?.find((s) => s.key === id);
  const stores = local.map((s) => {
    const own = saved(s.id), link = own && ("key" in own ? own.link && (own.tail ?? { id: own.link, sub: "" }) : own.depot);
    return { ...s, name: own?.name ?? s.name, ...(kept && own && { depot: link || undefined, tail: "tail" in own && !("key" in own) ? own.tail : undefined }) };
  });
  // A cloud for all is called here as on the card.
  const titleOfLink = (id: string) => (live as JobView).cloudStores?.find((s) => s.key === id && s.link)?.title;
  const { list, isNew, drop } = useComing(stores, (id) => setStores((now) => now.filter((s) => s.id !== id)));
  const [initialShares, setInitialShares] = useState<Record<string, boolean>>({});
  const limit = most().places, full = sync ? "동기화 백업은 영구 저장소 사용 불가" : stores.length >= limit && `최대 ${limit}개`;
  function add(e: React.MouseEvent<HTMLElement>, shared: boolean) {
    const id = Math.random().toString(36).slice(2).padEnd(8, "0").slice(0, 8), all = e.currentTarget.closest<HTMLElement>("[data-copies]")!;
    unfold(all);
    flushSync(() => {
      setStores([...stores, { id, name: "", dest: "" }]);
      setInitialShares((all) => ({ ...all, [id]: shared }));
    });
    arrive(all.querySelector<HTMLElement>(`[data-store="${id}"]`));
  }
  return (
    <Numbered data-copies id={partOf(job, "copies")} first={begun} must={begun} title={<>영구 저장소 설정<small>({stores.length}/{limit})</small></>}
      brief={() => (sync ? ["동기화 백업은 영구 저장소 사용 불가"] : stores.length ? [permanentName(stores[0].name) || `영구 저장소 ${1}`, ...(stores.length > 1 ? [`외 ${stores.length - 1}곳`] : [])] : [])}
      tools={<>
        <button type="button" className={styles.primary} {...block(full)} onClick={(e) => add(e, false)}><Sign of="add" /><span data-add>개별 영구 저장소 추가</span><span aria-hidden="true" data-short>개별</span></button>
        <button type="button" className={styles.primary} {...block(full)} onClick={(e) => add(e, true)}><Sign of="add" /><span data-add>공용 영구 저장소 추가</span><span aria-hidden="true" data-short>공용</span></button>
      </>}>
      {sync && <p className={styles.soft}>동기화 백업은 영구 저장소 사용 불가</p>}
      <Rows>
        {list.map(({ gone, ...store }, i) => (
          <Row key={store.id} gone={gone} fresh={isNew(store.id)}><Dim off={sync}><OneStore job={job} store={store} initialShare={initialShares[store.id]} first={begun || isNew(store.id)} isNew={isNew(store.id)} called={permanentName(store.name) || titleOfLink(store.id) || `영구 저장소 ${i + 1}`}
            onName={isNew(store.id) && !saved(store.id) ? async (name) => setStores((all) => all.map((s) => s.id === store.id ? { ...s, name } : s)) : undefined} onRemove={() => drop(store.id)} /></Dim></Row>
        ))}
      </Rows>
    </Numbered>
  );
}
// What is filled in there.
export const storesIn = (form: HTMLFormElement) => [...form.querySelectorAll<HTMLElement>("[data-store]")].map((one) => {
  const value = (name: string) => one.querySelector<HTMLInputElement | HTMLSelectElement>(`[name=${name}]`)?.value;
  const cloud = one.dataset.place && value("storeShare") !== "yes" && value("storage") !== "folder" ? valuesIn(form, one) : undefined;
  const tail = value("storeShare") === "yes" ? "storeTail" : "storeOwnTail", kept = value("storeArchive");
  return { id: one.dataset.store, cloud, name: value("storeName"), share: value("storeShare"), depot: value("storeDepot"), tailMode: value(tail + "Mode"), tail: value(tail), tailWas: value(tail + "Was"), tailMatch: value(tail + "Match"), dest: value("storeDest"), ...(kept && { archive: { on: kept === "yes", every: value("storeEvery"), keep: value("storeKeep") } }) };
});
