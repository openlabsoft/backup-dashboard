import { useEffect, useRef, useState } from "react";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import { buttonState } from "./explain";
import { at, visit, visited } from "./me";
import own from "./RestoreTab.module.css";

// The folder that the backup before a restore is made in first. It stays so for this card until it is changed again, and the card itself keeps its own. out: it is just being folded.
export default function PreTemp({ job, out, onClose }: { job: JobView; out?: boolean; onClose: () => void }) {
  const form = useRef<HTMLFormElement>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  useEffect(() => { const before = visited(); visit(job.pc); return () => visit(before); }, [job.pc]); // the folders to choose from are those of the PC that the card is on
  const save = async (dir: string) => {
    if (busy) return;
    setBusy(true); setSaid("");
    try { await ask(at(job.pc, `/api/restores/${job.id}/temp`), "PUT", { dir }); onClose(); } catch (e) { setSaid((e as Error).message); }
    setBusy(false);
  };
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const dir = String(new FormData(form.current!).get("tempDir") ?? "").trim();
    if (dir) void save(dir); else setSaid("폴더 선택 필요");
  };
  return (
    <form ref={form} data-in="temp" inert={out} className={own.where} noValidate onSubmit={go} onChange={() => setSaid("")}>
      <section className={`${styles.form} ${own.typed}`}><div className={styles.extra}>
        <div>
          <CheckField name="tempDir" text="중간 저장 폴더" defaultValue={job.preTemp ?? job.tempDir} use="save" />
          <p className={own.only}>복원 전 백업에만 사용. 카드의 중간 저장 폴더는 그대로</p>
        </div>
      </div></section>
      <div className={own.choose}>{job.preTemp && <button type="button" className={own.back} {...buttonState(busy ? "진행 중" : "", "busy")} onClick={() => void save("")}>카드의 폴더로 되돌리기</button>}<p role="status">{said}</p><button type="button" onClick={onClose}>닫기</button><button className={own.yes} {...buttonState(busy ? "진행 중" : "", "busy")}>이 위치로 변경</button></div>
    </form>
  );
}