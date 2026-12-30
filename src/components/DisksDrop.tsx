import { useEffect, useRef, useState } from "react";
import type { KeptView, SpotView, TaskView } from "@/lib/disks";
import type { JobType } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Disks.module.css";
import { Rule } from "./DisksClean";
import { bytes, time } from "./format";
import Icon from "./Icon";
import { at } from "./me";
import Popup from "./Popup";
import Steady from "./Steady";

const POLL = 500;

// Asks once more before one kept backup is deleted, and where. The newest one goes only where the same is somewhere else.
export default function DisksDrop({ file, spot, type, card, on, onDone, onClose }: { file: KeptView; spot: SpotView; type: JobType; card: string; on: string; onDone: () => void; onClose: () => void }) {
  const [every, setEvery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  const go = async () => {
    setError("");
    setBusy(true);
    try {
      let task = await ask<TaskView>(at(on, "/api/disks/drop"), "POST", { id: file.job, place: file.place, name: file.name, every });
      while (!task.over) {
        await new Promise((done) => setTimeout(done, POLL));
        task = await ask<TaskView>(at(on, `/api/disks/task/${task.id}`));
      }
      onDone();
      const [row] = task.rows;
      if (row.state !== "gone") throw new Error(row.why ?? "처리 실패");
      if (!left.current) onClose();
    } catch (e) {
      if (left.current) return;
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Popup kept title="백업 파일 삭제 확인" sign="remove" danger onClose={onClose}>
      <div className={styles.ask}>
        <Rule />
        <div className={styles.which} data-kind={type}><span className={styles.icon}><Icon type={type} /></span><span className={styles.name}><b>{file.name}</b><small>{[card, file.at && time(file.at), file.bytes !== null && bytes(file.bytes)].filter(Boolean).join(" · ")}</small></span></div>
        {file.last && <p className={styles.warn}><b>마지막 성공 백업</b>다른 곳에 같은 백업이 있어 이곳에서만 삭제 가능</p>}
        {file.others > 0 && <fieldset disabled={busy}><legend>삭제할 곳</legend>
          <label><input type="radio" name="where" checked={!every} onChange={() => setEvery(false)} /><b>이곳에서만</b><small>{`${spot.name}. 다른 ${file.others}곳의 백업은 유지`}</small></label>
          <label data-off={file.last || undefined}><input type="radio" name="where" disabled={file.last} checked={every} onChange={() => setEvery(true)} /><b>모든 곳에서</b><small>{`${file.others + 1}곳 모두 삭제. 복사 저장소의 백업은 유지`}</small></label>
        </fieldset>}
        <footer><p role="status">{error ? <em>{error}</em> : file.bytes === null ? "되돌릴 수 없음" : every ? "모든 곳에서 삭제. 되돌릴 수 없음" : `비는 용량 ${bytes(file.bytes)}. 되돌릴 수 없음`}</p><button type="button" disabled={busy} onClick={onClose}>취소</button><button type="button" className={styles.danger} disabled={busy} onClick={go}><Steady of={["삭제", "삭제 중"]} now={busy ? "삭제 중" : "삭제"} /></button></footer>
      </div>
    </Popup>
  );
}
