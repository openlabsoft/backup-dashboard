import { useEffect, useState } from "react";
import type { JobView, StoreView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import look from "./Copies.module.css";
import { Sign } from "./Icon";
import Label from "./Label";
import { forPc, may, most, visit, visited } from "./me";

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
      <p className={styles.soft} title={chosen?.dest}>{chosen?.dest ?? (stores ? "복사 저장소 등록: 대시보드 설정 > 복사 저장소" : "\u00a0")}</p>
      <Going job={job} kind="copy" said={said} />
    </section>
  );
}

// The copy stores of this PC, in the settings of the dashboard.
export function Stores() {
  const [stores, setStores] = useState<StoreView[] | null>(null);
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  const [round, setRound] = useState(0); // the field for a new one is empty again
  useEffect(() => {
    let left = false;
    ask<{ stores: StoreView[] }>("/api/settings/stores").then((v) => { if (!left) setStores(v.stores); }, (e: Error) => { if (!left) setSaid({ text: e.message, good: false }); });
    const before = visited();
    visit();
    return () => { left = true; visit(before); };
  }, []);
  async function save(next: { id?: string; name: string; dest: string }[], text: string) {
    setSaid(null);
    setStores((await ask<{ stores: StoreView[] }>("/api/settings/stores", "PUT", { stores: next })).stores);
    setSaid({ text, good: true });
  }
  const fail = (e: Error) => setSaid({ text: e.message, good: false });
  const list = stores ?? [];
  return (
    <div className={styles.group}>
      <h3>복사 저장소</h3>
      <p className={styles.soft}>백업 파일을 골라서 한 벌 더 복사해 둘 폴더. 자동으로 복사하지 않고, 복사한 파일은 지우지 않음</p>
      <p className={styles.soft}>백업 목록의 백업 파일 옆 버튼에서 복사. 백업마다 백업 이름의 폴더에 저장. 이 PC의 백업에 적용</p>
      <ul className={look.stores}>
        {list.map((s) => (
          <li key={s.id}>
            <Label name={s.title} own={s.name} about="복사 저장소 이름 변경" onKeep={may("admin") ? (name) => save(list.map((o) => (o.id === s.id ? { ...o, name } : o)), "이름 변경 완료") : undefined} />
            <span title={s.dest} data-keep>{s.dest}</span>
            <button type="button" title="목록에서만 삭제. 복사한 파일은 유지" onClick={() => { save(list.filter((o) => o.id !== s.id), "목록에서 삭제 완료. 복사한 파일은 유지").catch(fail); }}><Sign of="remove" />삭제</button>
          </li>
        ))}
      </ul>
      <form className={styles.stack} onSubmit={(e) => { e.preventDefault(); const dest = String(new FormData(e.currentTarget).get("store") ?? ""); save([...list, { name: "", dest }], "등록 완료").then(() => setRound(round + 1), fail); }}>
        <CheckField key={round} name="store" text="새 복사 저장소 폴더" example={forPc("예: F:\\복사", "예: /mnt/copy")} use="save" />
        <p className={said?.good ? styles.ok : styles.failed} role="status">{said?.text ?? "\u00a0"}</p>
        <div className={styles.actions}><button disabled={!stores || list.length >= most().places}><Sign of="add" />{`등록 (${list.length}/${most().places})`}</button></div>
      </form>
    </div>
  );
}
