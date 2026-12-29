import { useState } from "react";
import type { CheckUse, JobType } from "@/lib/types";
import form from "./Backups.module.css";
import { Sign } from "./Icon";
import Popup from "./Popup";
import styles from "./Choose.module.css";

type One = { value: string; text: string; note?: string; best?: boolean };

// The way a person would: what listens to the field hears of it.
export function fill(box: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, value);
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

// A button next to a field that fetches what there is to choose from, so that nothing has to be typed. `into`: the name of the field.
export function Choose({ use, into, title, job, type }: { use: CheckUse; into: string; title: string; job: string; type?: JobType }) {
  const [list, setList] = useState<One[] | null>(null);
  const [said, setSaid] = useState("");
  const [word, setWord] = useState("");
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
      setWord("");
      setSaid("");
    } catch (e) {
      setSaid((e as Error).message);
    }
  }
  function take(value: string) {
    if (box) fill(box, value);
    setList(null);
  }
  const plain = (s = "") => s.normalize("NFC").toLowerCase();
  const shown = list?.filter((o) => plain(`${o.text} ${o.note}`).includes(plain(word.trim())));
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={(e) => open(e.currentTarget)}>찾아보기</button>
      {said && <p className={form.failed} role="status">{said}</p>}
      {list && <Popup title={title} sign="folder" onClose={() => setList(null)}><div className={form.stack}>
        {list.length > 8 && <div className={styles.bar}><label className={styles.search}><input type="search" autoFocus value={word} onChange={(e) => setWord(e.target.value)} placeholder="이름으로 검색" aria-label="이름으로 검색" /><Sign of="search" /></label></div>}
        <div className={styles.list}>{shown!.map(({ value, text, note, best }) => <button key={value} type="button" className={best ? styles.best : undefined} onClick={() => take(value)}>{text}{best && <em>추천</em>}{note && <small data-keep>{note}</small>}</button>)}</div>
        {!shown!.length && <p className={form.soft}>그런 이름이 없습니다.</p>}
      </div></Popup>}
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
