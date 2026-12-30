import { useContext, useState } from "react";
import { folderFor, storeSub } from "@/lib/places";
import type { Job, JobView, Store } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import { join, kindOf, useDepots, whereIs } from "./depots";
import { Sign } from "./Icon";
import { Keep } from "./keep";
import { at, may } from "./me";
import Meter from "./Meter";
import { resize } from "./resize";
import look from "./StoreTab.module.css";

const WAYS = [[true, "공용", "저장소 설정 탭에 등록한 저장소에서 선택"], [false, "개별", "여기서 직접 입력. 이 백업만 사용"]] as const;

// Whether a place is taken from the stores that all backups can use, or belongs to this backup alone.
export function Whose({ share, name, onShare }: { share: boolean; name: string; onShare: (share: boolean) => void }) {
  return (
    <div className={look.whose} role="radiogroup" aria-label="공용 또는 개별">
      {WAYS.map(([is, word, about]) => <label key={word}><input type="radio" checked={share === is} onChange={(e) => resize(e.currentTarget, () => onShare(is))} /><span><b>{word}</b>{about}</span></label>)}
      <input type="hidden" name={name} value={share ? "yes" : "no"} />
    </div>
  );
}

// Which of them. `copy`: for copies made by hand, which go only to folders. `now`: the folder it has there already.
export function Choice({ job, id, name, copy, now, onPick }: { job: Job; id: string; name: string; copy?: boolean; now?: string; onPick: (id: string) => void }) {
  const { pc } = job as JobView, depots = useDepots(pc), depot = depots.find((d) => d.id === id);
  const why = (d: (typeof depots)[number]) => (copy && d.drive ? "복사 저장소로 사용 불가" : d.lacks);
  const folder = now ?? (depot && (depot.drive && !depot.drive.s3 ? folderFor(job) : join(whereIs(depot), folderFor(job), pc, !!depot.drive)));
  return (
    <>
      <label>공용 저장소
        <select name={name} value={depot ? id : ""} onChange={(e) => onPick(e.target.value)}>
          <option value="">{depots.length ? "저장소 선택" : "등록된 공용 저장소 없음"}</option>
          {depots.map((d) => <option key={d.id} value={d.id} disabled={!!why(d) && d.id !== id}>{[d.title, kindOf(d), whereIs(d), why(d)].filter(Boolean).join(" · ")}</option>)}
        </select>
      </label>
      <div className={look.goes}>
        <p><span>{copy ? "실제 복사 폴더" : "실제 저장 폴더"}</span><b data-keep title={folder}>{folder ?? "\u00a0"}</b></p>
        <Meter room={depot?.room} />
      </div>
    </>
  );
}

// Makes a store for all out of a place of this backup. Nothing moves.
export function Give({ job, what, onDone }: { job: Job; what: { place: string } | { store: string }; onDone: (id: string) => void }) {
  const keep = useContext(Keep);
  const [said, setSaid] = useState(""), [busy, setBusy] = useState(false);
  if (!may("admin")) return null;
  async function go() {
    setBusy(true);
    setSaid("");
    try {
      await keep();
      onDone((await ask<{ id: string }>(at((job as JobView).pc, "/api/depots"), "POST", { from: job.id, ...what })).id);
    } catch (e) {
      setSaid((e as Error).message);
    }
    setBusy(false);
  }
  return <div className={look.give}><p className={styles.failed} role="status">{said || "\u00a0"}</p><button type="button" disabled={busy} title="위 폴더가 공용 저장소가 되고, 이 백업은 지금 폴더를 그대로 사용. 파일은 옮기지 않음" onClick={() => void go()}><Sign of="add" />이 위치를 공용으로 등록</button></div>;
}

export const storeFolder = (job: JobView, store: Store) => join(store.dest, storeSub(job, store), job.pc);
