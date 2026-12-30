import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CLOUDS, fileOf } from "@/lib/steps";
import type { Job, JobView, LogEntry, Store, StoreView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import Dim from "./Dim";
import look from "./Copies.module.css";
import { Sign } from "./Icon";
import { bytes, time } from "./format";
import { nameOf } from "./kinds";
import { forPc, most } from "./me";
import Popup from "./Popup";
import { close, open } from "./resize";
import { Choice, Give, Joined, storeFolder, Whose } from "./Shared";
import { travel } from "./travel";

// How far the copying is, or how the last one went. Always as high.
export function Going({ job, kind, said }: { job: JobView; kind: "copy" | "move"; said: { text: string; good: boolean } | null }) {
  const [sure, setSure] = useState("");
  const now = job.copying?.kind === kind ? job.copying : null, ended = now?.ended, under = !!now && !ended;
  const done = ended && (!said || said.good) ? ended : said;
  return (
    <div className={look.going}>
      <p className={under ? undefined : done?.good ? styles.ok : styles.failed} role="status">{under ? (now.waiting ? "앞의 백업이 끝나기를 기다리는 중" : `${now.nth} / ${now.of}  ${Math.floor(now.share * 100)}%`) : (sure || done?.text) ?? "\u00a0"}</p>
      <div className={styles.whole}><span style={{ width: `${under ? now.share * 100 : 0}%` }} /></div>
      <button type="button" disabled={!under} onClick={() => { setSure(""); ask(`/api/jobs/${job.id}/copies/stop`, "POST").catch((e: Error) => setSure(e.message)); }}>취소</button>
    </div>
  );
}

// Copies the backups that are ticked to a copy store. `names`: those that are ticked.
export default function Copies({ job, names, all, onAll }: { job: JobView; names: string[]; all: boolean; onAll: (on: boolean) => void }) {
  const [stores, setStores] = useState<StoreView[] | null>(null);
  const [to, setTo] = useState("");
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  useEffect(() => {
    let left = false;
    ask<{ stores: StoreView[] }>(`/api/jobs/${job.id}/copies`).then((v) => { if (!left) { setStores(v.stores); setTo(v.stores[0]?.id ?? ""); } }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    return () => { left = true; };
  }, [job.id]);
  const under = !!job.copying && !job.copying.ended;
  async function go() {
    setSaid(null);
    try {
      await ask(`/api/jobs/${job.id}/copies`, "POST", { names, store: to });
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
    }
  }
  const chosen = stores?.find((s) => s.id === to);
  return (
    <section className={look.copies}>
      <div>
        <label className={look.tick}><input type="checkbox" checked={all} disabled={under} onChange={(e) => onAll(e.target.checked)} />모두 선택</label>
        <select aria-label="복사 저장소" value={to} disabled={under || !stores?.length} onChange={(e) => setTo(e.target.value)}>{stores?.length ? stores.map((s) => <option key={s.id} value={s.id}>{s.title}</option>) : <option value="">{stores ? "등록한 복사 저장소 없음" : ""}</option>}</select>
        <button type="button" className={styles.primary} disabled={under || !names.length || !to} onClick={() => void go()}><Sign of="copy" />{`복사 (${names.length})`}</button>
      </div>
      <p className={styles.soft} title={chosen && storeFolder(job, chosen)}>{chosen ? storeFolder(job, chosen) : (stores ? "복사 저장소 추가: 백업 카드의 설정 > 복사 저장소 설정" : "\u00a0")}</p>
      <Going job={job} kind="copy" said={said} />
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
          <label className={look.tick}><input type="checkbox" checked={files.length > 0 && names.length === files.length} disabled={under || !files.length} onChange={(e) => setNames(e.target.checked ? files.map((f) => f.name) : [])} />모두 선택</label>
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
        <div className={styles.actions}><button type="button" className={styles.primary} disabled={under || !names.length} onClick={() => void go()}>{`복사 (${names.length})`}</button></div>
      </div>
    </Popup>
  );
}

// One copy store in the settings: from the stores that all backups can use, or a folder for this one alone, as with the places. Other names for the fields, so that they are not taken for those of a place.
export const COPIES = (job: JobView) => forPc("예: F:\\복사. 안에 백업 이름의 폴더 자동 생성", "예: /mnt/copy. 안에 백업 이름의 폴더 자동 생성", job);
function OneStore({ job, store, called }: { job: Job; store: Store; called: string }) {
  const [there, setThere] = useState("");
  const [share, setShare] = useState(!!store.depot);
  const [id, setId] = useState(store.depot?.id ?? "");
  return (
    <>
      <Whose share={share} name="storeShare" onShare={setShare} />
      {share && <Choice copy job={job} id={id} name="storeDepot" now={store.depot?.id && store.depot.id === id ? storeFolder(job as JobView, store) : undefined} onPick={(one) => { setThere(""); setId(one); }} />}
      {share && <Joined there={there} />}
      <div className={styles.fields} hidden={share}>
        <label>복사 저장소 위치
          <select defaultValue="folder"><option value="folder">폴더</option>{["구글 드라이브 API", ...Object.values(CLOUDS)].map((name) => <option key={name} disabled>{`${name} · 복사 저장소로 사용 불가`}</option>)}</select>
        </label>
        <CheckField name="storeDest" text="복사 저장소 폴더" example={COPIES(job as JobView)} defaultValue={store.dest} use="save" />
        <Give job={job} called={called} what={{ store: store.id }} onDone={(one, there = "") => { setThere(there); setId(one); setShare(true); }} />
      </div>
    </>
  );
}
// The copy stores of a backup, a part of the settings by itself. They are saved with the rest of the form. `sync`: has no backup files that could be copied.
export function CopyStores({ job, sync }: { job: Job; sync: boolean }) {
  const all = useRef<HTMLDivElement>(null);
  const [stores, setStores] = useState(job.stores ?? []);
  function add() {
    const id = Math.random().toString(36).slice(2).padEnd(8, "0").slice(0, 8);
    flushSync(() => setStores([...stores, { id, name: "", dest: "" }]));
    const box = all.current!.querySelector<HTMLElement>(`[data-store="${id}"]`)!;
    open(box);
    travel(box);
  }
  return (
    <div className={styles.group} data-copies data-box ref={all}>
      <div className={styles.heading}>
        <h3>복사 저장소 설정</h3>
        <button type="button" disabled={sync || stores.length >= most().places} onClick={add}><Sign of="add" />{`복사 저장소 추가 (${stores.length}/${most().places})`}</button>
      </div>
      <p className={styles.soft}>{sync ? "동기화 백업은 복사 저장소 사용 불가" : "직접 체크한 백업 파일만 복사하는 곳. 자동 복사 없음"}</p>
      {stores.map((store, i) => (
        <Dim key={store.id} off={sync}>
          <section className={styles.extra} data-store={store.id} data-box>
            <header>
              <h4 data-keep={!!store.name || undefined}>{store.name || `복사 저장소 ${i + 1}`}</h4>
              <button type="button" title="복사한 파일은 유지" onClick={(e) => close(e.currentTarget.closest<HTMLElement>("[data-store]")!).then(() => setStores((now) => now.filter((s) => s.id !== store.id)))}><Sign of="remove" />삭제</button>
            </header>
            <OneStore job={job} store={store} called={store.name || `복사 저장소 ${i + 1}`} />
          </section>
        </Dim>
      ))}
    </div>
  );
}
// What is filled in there.
export const storesIn = (form: HTMLFormElement) => [...form.querySelectorAll<HTMLElement>("[data-store]")].map((one) => {
  const value = (name: string) => one.querySelector<HTMLInputElement | HTMLSelectElement>(`[name=${name}]`)?.value;
  return { id: one.dataset.store, share: value("storeShare"), depot: value("storeDepot"), dest: value("storeDest") };
});
