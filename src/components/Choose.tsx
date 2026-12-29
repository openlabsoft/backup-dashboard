import { useState } from "react";
import type { CheckUse, JobType } from "@/lib/types";
import form from "./Backups.module.css";
import Popup from "./Popup";
import styles from "./Choose.module.css";

type One = { value: string; text: string };

// The way a person would: what listens to the field hears of it.
export function fill(box: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, value);
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

// A button next to a field that fetches what there is to choose from, so that nothing has to be typed. `into`: the name of the field.
export function Choose({ use, into, title, job, type }: { use: CheckUse; into: string; title: string; job: string; type?: JobType }) {
  const [list, setList] = useState<One[] | null>(null);
  const [said, setSaid] = useState("");
  const [box, setBox] = useState<HTMLInputElement | null>(null);
  async function open(button: HTMLButtonElement) {
    const { form } = button;
    setSaid("가져오는 중");
    try {
      const r = await fetch("/api/check/choices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ use, job, form: { ...Object.fromEntries(new FormData(form!)), type } }) });
      const answer = await r.json();
      if (!r.ok) throw new Error(answer.error);
      setBox(form!.querySelector<HTMLInputElement>(`[name="${into}"]`));
      setList(answer.choices);
      setSaid("");
    } catch (e) {
      setSaid((e as Error).message);
    }
  }
  function take(value: string) {
    if (box) fill(box, value);
    setList(null);
  }
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={(e) => open(e.currentTarget)}>고르기</button>
      {said && <p className={form.failed} role="status">{said}</p>}
      {list && <Popup title={title} sign="folder" onClose={() => setList(null)}><div className={styles.list}>{list.map(({ value, text }) => <button key={value} type="button" onClick={() => take(value)}>{text}</button>)}</div></Popup>}
    </>
  );
}

// Regions by their names. One that is newer than this list can still be typed.
export function Region({ list, saved }: { list: [string, string][]; saved?: string }) {
  const [own, setOwn] = useState(!!saved && !list.some(([id]) => id === saved));
  if (own) return <input name="s3Region" defaultValue={saved} autoComplete="off" spellCheck={false} autoFocus={!saved} />;
  return (
    <select name="s3Region" defaultValue={saved ?? ""} onChange={(e) => { if (e.target.value === "own") setOwn(true); }}>
      <option value="" disabled>고르세요</option>
      {list.map(([id, name]) => <option key={id} value={id}>{name} ({id})</option>)}
      <option value="own">목록에 없음 (직접 입력)</option>
    </select>
  );
}
