import { useState } from "react";
import { NOTE_MOST } from "@/lib/mark-words";
import type { Look } from "@/lib/types";
import { ask } from "./ask";
import base from "./Backups.module.css";
import Bubble from "./Bubble";
import disks from "./Disks.module.css";
import styles from "./EggMark.module.css";
import eggs from "./Eggs.module.css";
import { buttonState, notSaved } from "./explain";
import { Sign } from "./Icon";

// The one file that a note or a lock is for. no: why it can have none.
export type Marking = Look & { pc: string; job: string; place: string; name: string; no?: string };
export async function putLook({ pc, job, place, name }: Marking, its: { note?: string; lock?: boolean }): Promise<Look> {
  const look = await ask<Look>("/api/disks/mark", "POST", { id: job, place, name, ...its }, pc).catch((e: Error) => { throw e.message.startsWith("Cannot ") ? new Error("프로그램 버전업 필요") : e; });
  window.dispatchEvent(new CustomEvent("copies-changed", { detail: job }));
  window.dispatchEvent(new Event("files-marked")); // the page with all files
  return look;
}

// How many files of a card or a store are locked.
export const Locks = ({ n }: { n?: number }) => (n ? <span className={eggs.locks} title="잠긴 백업 파일"><Sign of="lock" />{n}</span> : null);

// self: the frame is the egg, and not something with the button in it.
export default function NoteBox({ of, frame, self, onDone, onClose }: { of: Marking; frame: React.RefObject<HTMLElement | null>; self?: boolean; onDone: (look: Look) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const button = e.currentTarget.querySelector<HTMLElement>("[type=submit]"), note = String(new FormData(e.currentTarget).get("note") ?? "");
    setBusy(true);
    setError("");
    try { onDone(await putLook(of, { note })); onClose(); } catch (e) { setError((e as Error).message); notSaved(button, (e as Error).message); setBusy(false); }
  };
  return (
    <Bubble frame={frame} at={self ? "" : undefined} confirm="백업 파일 메모" onClose={onClose}>
      <form className={`${disks.confirm} ${styles.note}`} data-egg onSubmit={(e) => void save(e)}>
        <strong>백업 파일 메모</strong>
        <div className={disks.ask}>
          <input className={styles.note} name="note" aria-label="메모" maxLength={NOTE_MOST} defaultValue={of.note} autoComplete="off" autoFocus />
          <footer><p role="status">{error ? <em>{error}</em> : "\u00a0"}</p><button type="button" onClick={onClose}>취소</button><button type="submit" className={base.primary} {...buttonState(busy && "저장 중", "busy")}>저장</button></footer>
        </div>
      </form>
    </Bubble>
  );
}
