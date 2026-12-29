import { useCallback, useEffect, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { TYPE_NAME } from "./kinds";
import { firstForm, Form } from "./Method";
import Bubble from "./Bubble";
import { Sign } from "./Icon";
import Schedule from "./Schedule";
import Page from "./Page";
import Wrong from "./Wrong";
import { only, placesOf } from "@/lib/places";
import { storeOf } from "./stores";
import { valuesIn } from "./values";
import styles from "./Backups.module.css";

type Props = { job: Job; lender?: Drive; connections: Record<string, Drive["connection"]>; locked?: boolean; wrong: string[]; onClose: () => void; onSave: (values: Record<string, unknown>) => Promise<void> };

export default function JobForm({ job, lender, connections, locked, wrong, onClose, onSave }: Props) {
  const { type } = job;
  const untouched = job.draft && job.time === undefined; // never saved from this form
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState("");
  const [sync, setSync] = useState(job.method === "sync"); // always exactly one
  const [shape, setShape] = useState<string>((job.method !== "sync" && job.method) || (type === "folder" && !untouched ? "copy" : firstForm(type)!));
  const method = sync ? "sync" : shape;
  const [places, setPlaces] = useState(() => placesOf(job).map((p) => ({ id: p.id, job: only(job, p), store: storeOf(p) })));
  const added = useRef(0);
  function add() {
    const id = `new${++added.current}`;
    setPlaces((all) => [...all, { id, job: only(job, { dest: "" }), store: "folder" }]);
    return id;
  }
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const more = [...form.querySelectorAll<HTMLElement>("[data-place]")].map((box) => ({ id: box.dataset.place, ...valuesIn(form, box) }));
    const values = { ...valuesIn(form, null), weekdays: new FormData(form).getAll("weekdays"), more };
    setSaving(true);
    setError("");
    try {
      await onSave(values);
    } catch (problem) {
      setError((problem as Error).message);
      setSaving(false);
    }
  }

  // Closing does not throw away what was changed without a word: it asks first.
  const top = useRef<HTMLElement>(null);
  const before = useRef("");
  const [asks, setAsks] = useState(false);
  const filled = () => JSON.stringify([...new FormData(form.current!)]);
  useEffect(() => { before.current = filled(); }, []);
  const leave = () => (locked || filled() === before.current ? onClose() : setAsks(!asks));

  // Presses the test button of every field that is in use; each shows its own result. `fresh`: only of those that show none yet.
  function testAll(blanks: boolean, fresh = false) {
    for (const button of form.current!.querySelectorAll<HTMLButtonElement>("button[data-test]")) {
      const input = button.closest(`.${styles.field}`)!.querySelector("input")!;
      const blank = !input.value && !input.placeholder; // a saved secret shows only a placeholder
      if (button.offsetParent && !button.closest("[inert]") && (blanks || !blank) && !(fresh && button.parentElement!.querySelector("[role=status]")?.textContent)) button.click();
    }
  }
  useEffect(() => testAll(false), []); // once, when the settings open
  const tested = useCallback(() => { setTimeout(() => testAll(false)); }, []); // after the fields have their new values

  return (
    <section className={styles.form} aria-labelledby="form-title">
      {/* Enter in a field does not save and close: only the button does. */}
      <form noValidate onSubmit={submit} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }} ref={form}>
        <header ref={top} className={styles.cap}>
          <Sign of="settings" />
          <h2 id="form-title">{TYPE_NAME[type]} 백업 설정</h2>
          <p>클로드나 코덱스로도 설정 가능</p>
          <button type="button" data-close aria-expanded={asks} onClick={leave}><Sign of="close" />닫기</button>
        </header>
        {asks && (
          <Bubble frame={top} onClose={() => setAsks(false)}>
            <div className={styles.sure}>
              <b>바꾼 내용 저장</b>
              <p>저장하지 않은 내용 있음</p>
              <div>
                <button type="button" onClick={onClose}>저장 안 함</button>
                <button type="button" className={styles.primary} onClick={() => { setAsks(false); form.current!.requestSubmit(); }}>저장</button>
              </div>
            </div>
          </Bubble>
        )}
        {locked && <p className={styles.locked} role="status">백업 중에는 설정 변경 불가</p>}
        {wrong.length > 0 && <Wrong form={form} problems={wrong} />}
        <fieldset className={styles.lock} disabled={locked}>
        {/* The same four parts in the same order for every kind: when and how many, what the files are like, what is backed up, where it goes. When and how many come first: they are what is changed most. Kept in the page for a synced one too, which always has exactly one. */}
        <Schedule job={job} untouched={!!untouched} sync={sync} onSync={setSync} drive={places.every((p) => p.store === "drive")} />
        <Page job={job} lender={lender} method={method} untouched={!!untouched} connections={connections} places={places} onStore={(id, store) => setPlaces((all) => all.map((p) => (p.id === id ? { ...p, store } : p)))} onAdd={add} onRemove={(id) => setPlaces((all) => all.filter((p) => p.id !== id))} onAll={() => testAll(true)} onFilled={tested}>
          <Form type={type} form={shape} one={sync} onForm={(way) => { setShape(way); setTimeout(() => testAll(false, true)); }} />
          <input type="hidden" name="method" value={method ?? ""} />
        </Page>
        </fieldset>
        {error && <p className={styles.alert} role="alert">{error}</p>}
        <div className={styles.actions}>
          <button type="submit" className={styles.primary} disabled={saving || locked}>저장</button>
          <button type="button" className={styles.quiet} onClick={onClose}>{locked ? "닫기" : "취소"}</button>
        </div>
      </form>
    </section>
  );
}
