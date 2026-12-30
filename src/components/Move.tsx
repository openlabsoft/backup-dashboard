import { missing, buttonState } from "./explain";
import { useEffect, useRef, useState } from "react";
import { type Place, titleOf } from "@/lib/places";
import type { JobView } from "@/lib/types";
import { ask } from "./ask";
import styles from "./Backups.module.css";
import CheckField from "./CheckField";
import look from "./Copies.module.css";
import { Going } from "./Copies";
import { nameOf } from "./kinds";
import { visit, visited } from "./me";
import Popup from "./Popup";

const HOW = [
  ["move", "옮기기"],
  ["copy", "복사"],
  ["leave", "안 옮기기"],
] as const;

// Another folder for one place of a backup, and what becomes of the backups that are there.
export default function Move({ job, place, onClose }: { job: JobView; place: Place; onClose: () => void }) {
  const [how, setHow] = useState<(typeof HOW)[number][0]>("move");
  const [said, setSaid] = useState<{ text: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // The folders to choose from are those of the PC that the backup is on.
  useEffect(() => { const before = visited(); visit(job.pc); return () => visit(before); }, [job.pc]);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (busy || under) return;
    const field = form.current!.querySelector<HTMLInputElement>("[name=newDest]");
    if (!field?.value.trim()) return missing(field);
    setBusy(true);
    setSaid(null);
    try {
      await ask(`/api/jobs/${job.id}/place`, "POST", { place: place.id, dest: new FormData(form.current!).get("newDest"), files: how });
      setSaid({ text: how === "leave" ? "저장 위치 변경 완료" : "시작", good: true });
    } catch (e) {
      setSaid({ text: (e as Error).message, good: false });
    }
    setBusy(false);
  }
  const under = !!job.copying && !job.copying.ended;
  return (
    <Popup kept title={`${nameOf(job)} 저장 위치 변경`} sign="folder" onClose={onClose}>
      <form ref={form} className={styles.stack} onSubmit={go}>
        <dl className={look.now}><dt data-keep>{titleOf(job, place.id)}</dt><dd data-keep>{place.dest}</dd></dl>
        <CheckField name="newDest" text="새 저장 위치" use="save" job={job.id} disabled={under} />
        <fieldset className={look.how} disabled={under}>
          <legend>있던 백업 파일</legend>
          {HOW.map(([id, name]) => <label key={id}><input type="radio" name="how" checked={how === id} onChange={() => setHow(id)} /><b>{name}</b></label>)}
        </fieldset>
        <Going job={job} kind="move" said={said} />
        <div className={styles.actions}><button className={styles.primary} {...buttonState(under && job.copying?.waiting ? "차례 기다림" : (busy || under) && "이동 중", "busy")}>변경</button></div>
      </form>
    </Popup>
  );
}
