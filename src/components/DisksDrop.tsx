import { activeTransfer, deleting } from "./transfer-delete";
import { explain, buttonState } from "./explain";
import { useEffect, useRef, useState } from "react";
import type { KeptView, SpotView, TaskView } from "@/lib/disks";
import type { Copying, JobType } from "@/lib/types";
import { ask } from "./ask";
import base from "./Backups.module.css";
import styles from "./Disks.module.css";
import { bytes, time } from "./format";
import Icon from "./Icon";
import { at } from "./me";
import Bubble from "./Bubble";
import Popup from "./Popup";
import Steady from "./Steady";

const POLL = 500;

// Asks once more before one kept backup is deleted, and where.
// `at`: all the places it is at, to choose from; without them it is only asked whether it goes from the others too.
type Target = Pick<KeptView, "job" | "place" | "name" | "bytes" | "others"> & Partial<KeptView>;
export type DropPlace = { file: Target; name: string; pc?: string }; // pc: where it is, when that is not `on`
export default function DisksDrop({ frame, copying, egg, file: first, spot, at: spots, type, card, on, onDone, onClose }: { copying?: Copying | null; frame?: React.RefObject<HTMLElement | null>; egg?: { main: string; blocked?: string | false }; file: Target; spot?: SpotView; at?: DropPlace[]; type: JobType; card: string; on: string; onDone: (place?: string) => void; onClose: () => void }) {
  const [file, setFile] = useState(first), pcOf = (one: Target) => (spots?.find((s) => s.file === one)?.pc ?? on);
  const [every, setEvery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  const active = pcOf(file) === on && !file.guest ? activeTransfer(copying) : undefined;
  const stop = active && deleting([active]), label = stop?.label ?? "삭제";
  const transfer = active?.transfer;
  const go = async () => {
    setError("");
    setBusy(true);
    try {
      // An egg still uses its original all-destinations operation. Only an explicit location uses disk deletion.
      if (egg && (every || !spots || spots.length < 2)) {
        await ask(at(on, `/api/jobs/${file.job}/files`), "DELETE", { name: egg.main, transfer });
        onDone();
        return;
      }
      let task = await ask<TaskView>(at(pcOf(file), "/api/disks/drop"), "POST", { id: file.job, place: file.place, name: file.name, every, transfer });
      while (!task.over) {
        await new Promise((done) => setTimeout(done, POLL));
        task = await ask<TaskView>(at(pcOf(file), `/api/disks/task/${task.id}`));
      }
      if (!egg) onDone();
      const [row] = task.rows;
      if (row.state !== "gone") throw new Error(row.why ?? "처리 실패");
      if (egg) onDone(file.place);
      else if (!left.current) onClose();
    } catch (e) {
      if (left.current) return;
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const blocked = busy ? "삭제 중" : egg && (egg.blocked || file.no);
  const content = (
      <div className={styles.ask}>
        {!egg && <div className={styles.which} data-kind={type}><span className={styles.icon}><Icon type={type} /></span><span className={styles.name}><b>{file.name}</b><small>{[card, file.at && time(file.at), file.bytes !== null && bytes(file.bytes)].filter(Boolean).join("\u2002")}</small></span></div>}
        {spots && spots.length > 1 && <fieldset disabled={busy}><legend>삭제할 곳</legend>
          {spots.map((one) => <label key={one.file.place} data-off={!!one.file.no || undefined} title={one.file.no}><input type="radio" name="where" checked={!every && one.file === file} onChange={(e) => { if (one.file.no) return explain(e.currentTarget, one.file.no); setEvery(false); setFile(one.file); }} /><b>{one.name}</b><small>{one.file.no ?? (one.file.bytes === null ? "\u00a0" : bytes(one.file.bytes))}</small></label>)}
          {first.others > 0 && (!egg || spots.every((s) => !s.file.no)) && <label><input type="radio" name="where" checked={every} onChange={() => { setEvery(true); setFile(first); }} /><b>모든 곳에서</b><small>{`저장 위치 ${first.others + 1}곳`}</small></label>}
        </fieldset>}
        {!spots && spot && file.others > 0 && <fieldset disabled={busy}><legend>삭제할 곳</legend>
          <label><input type="radio" name="where" checked={!every} onChange={() => setEvery(false)} /><b>이곳에서만</b><small>{spot.name}</small></label>
          <label><input type="radio" name="where" checked={every} onChange={() => setEvery(true)} /><b>모든 곳에서</b><small>{`저장 위치 ${file.others + 1}곳`}</small></label>
        </fieldset>}
        <footer><p role="status">{error ? <em>{error}</em> : "\u00a0"}</p><button type="button" {...buttonState(busy && "삭제 중", "busy")} onClick={onClose}>{stop ? "닫기" : "취소"}</button><button type="button" className={base.primary} {...buttonState(blocked, busy ? "busy" : "unavailable")} onClick={go}><Steady of={[label, "삭제 중"]} now={busy ? "삭제 중" : label} /></button></footer>
      </div>
  );
  const title = stop?.progress ?? (egg ? "백업 파일 삭제?" : "백업 파일 삭제 확인");
  return frame ? (
    <Bubble frame={frame} confirm={egg || stop ? title : undefined} onClose={(egg || stop) && busy ? () => {} : onClose}>
      <div className={styles.confirm} data-egg={egg ? true : undefined} data-stop={stop ? true : undefined}><strong>{title}</strong>{content}</div>
    </Bubble>
  ) : <Popup kept title={title} sign="remove" onClose={onClose}>{content}</Popup>;
}
