import { useOpeningChecks } from "./opening-check";
import { buttonState } from "./explain";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { TYPE_NAME } from "./kinds";
import { storesIn } from "./Copies";
import Drill from "./Drill";
import { firstForm, Form } from "./Method";
import Bubble from "./Bubble";
import { Sign } from "./Icon";
import Schedule from "./Schedule";
import Page from "./Page";
import { inUse, unfold } from "./folds";
import Wrong, { about } from "./Wrong";
import { only, placesOf } from "@/lib/places";
import { Keep } from "./keep";
import { storeOf } from "./stores";
import { valuesIn } from "./values";
import styles from "./Backups.module.css";

// `live`: as the program has it now; `job`: as it was when the settings were opened.
type Props = { job: Job; live?: Job; lender?: Drive; connections: Record<string, Drive["connection"]>; later?: boolean; wrong: string[]; onClose: () => void; onSave: (values: Record<string, unknown>) => Promise<void>; onKeep: (values: Record<string, unknown>) => Promise<unknown> };

// `later`: a backup of it runs, with the settings it began with.
export default function JobForm({ job, live, lender, connections, later, wrong, onClose, onSave, onKeep }: Props) {
  const { type } = job;
  const begun = !!job.draft; // new, or with blanks: all its parts are open. The others start folded, or as they were left
  const untouched = job.draft && job.time === undefined; // never saved from this form
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState("");
  const [sync, setSync] = useState(job.method === "sync"); // always exactly one
  const [shape, setShape] = useState<string>((job.method !== "sync" && job.method) || (type === "folder" && !untouched ? "copy" : firstForm(type)!));
  const method = sync ? "sync" : shape;
  const [kept, setKept] = useState(false); // something was saved with the form still open
  const [chosen, setPlaces] = useState(() => placesOf(job).map((p) => ({ id: p.id, job: only(job, p), store: storeOf(p) })));
  const now = kept && live ? placesOf(live) : [];
  const places = chosen.map((p) => { const own = now.find((one) => one.id === p.id); return own ? { ...p, job: only(live!, own) } : p; });
  function add() {
    const id = Math.random().toString(36).slice(2).padEnd(8, "0").slice(0, 8); // the program keeps it
    setPlaces((all) => [...all, { id, job: only(job, { dest: "" }), store: "folder" }]);
    return id;
  }
  const [saving, setSaving] = useState(false);

  const editedDrill = useRef(false);
  function values(submit = false) {
    const { current } = form;
    const more = [...current!.querySelectorAll<HTMLElement>("[data-place]")].map((box) => ({ id: box.dataset.place, ...valuesIn(current!, box) }));
    const fields = valuesIn(current!, null);
    // Leave an existing backup-triggered test alone on unrelated saves.
    if (job.drill && !job.drill.time && !editedDrill.current && !(submit && current!.querySelector("[data-drill]:not([data-shut])"))) {
      delete fields.drillRepeat;
      delete fields.drillTime;
    }
    if (fields.drillRepeat === "weekdays") fields.drillWeekdays = new FormData(current!).getAll("drillWeekdays");
    else delete fields.drillWeekdays;
    return { ...fields, weekdays: new FormData(current!).getAll("weekdays"), extras: new FormData(current!).getAll("extras"), more, ...(!sync && { stores: storesIn(current!) }) };
  }
  async function keep() {
    await onKeep(values());
    setKept(true);
    for (const box of form.current!.querySelectorAll<HTMLInputElement>("[name=clientSecret], [name=s3SecretKey], [name=password]")) box.value = ""; // saved, and never shown again
    before.current = filled();
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(values(true));
    } catch (problem) {
      setError((problem as Error).message);
      const at = about(form.current!, (problem as Error).message);
      if (at) unfold(at);
      setSaving(false);
    }
  }

  // Closing does not throw away what was changed without a word: it asks first.
  const top = useRef<HTMLElement>(null);
  const before = useRef("");
  const [asks, setAsks] = useState(false);
  const filled = () => JSON.stringify([...new FormData(form.current!)].filter(([name]) => name !== "drill")); // that one is saved by itself
  useEffect(() => { before.current = filled(); }, []);
  const leave = () => (filled() === before.current ? onClose() : setAsks(!asks));

  // Presses the test button of every field that is in use; each shows its own result. `fresh`: only of those that show none yet.
  function testAll(blanks: boolean, fresh = false) {
    for (const button of form.current!.querySelectorAll<HTMLButtonElement>("button[data-test]")) {
      const input = button.closest(`.${styles.field}`)!.querySelector("input")!;
      const blank = !input.value && !input.placeholder; // a saved secret shows only a placeholder
      if (inUse(button) && (blanks || !blank) && !(fresh && button.parentElement!.querySelector("[role=status]")?.textContent)) button.click();
    }
  }
  useOpeningChecks(form, job.id);
  const tested = useCallback(() => { setTimeout(() => testAll(false)); }, []); // after the fields have their new values

  return (
    <section className={styles.form} aria-labelledby="form-title">
      {/* Enter in a field does not save and close: only the button does. */}
      <form noValidate onChangeCapture={(e) => { if ((e.target as Element).closest("[data-drill]")) editedDrill.current = true; }} onSubmit={submit} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }} ref={form}>
        <header ref={top} className={styles.cap}>
          <Sign of="settings" />
          <h2 id="form-title">{TYPE_NAME[type]} 백업 설정</h2>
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
        {wrong.length > 0 && <Wrong form={form} problems={wrong} />}
        <Keep value={keep}><fieldset className={styles.lock}>
        {/* The same four parts in the same order for every kind: when and how many, what the files are like, what is backed up, where it goes. When and how many come first: they are what is changed most. Kept in the page for a synced one too, which always has exactly one. */}
        <Schedule begun={begun} job={job} untouched={!!untouched} sync={sync} onSync={setSync} drive={places.every((p) => p.store === "drive")} />
        <Page begun={begun} job={job} lender={lender} method={method} untouched={!!untouched} connections={connections} places={places} onStore={(id, store) => setPlaces((all) => all.map((p) => (p.id === id ? { ...p, store } : p)))} onAdd={add} onRemove={(id) => setPlaces((all) => all.filter((p) => p.id !== id))} onAll={() => testAll(true)} onFilled={tested}>
          <Form type={type} form={shape} one={sync} onForm={(way) => { setShape(way); setTimeout(() => testAll(false, true)); }} />
          <input type="hidden" name="method" value={method ?? ""} />
        </Page>
        {!sync && <Drill begun={begun} job={job} />}
        </fieldset></Keep>
        {error && <p className={styles.alert} role="alert">{error}</p>}
        <div className={styles.actions}>
          <span className={styles.later} role="status">{later ? "다음 백업부터 적용" : ""}</span>
          <button type="submit" className={styles.primary} {...buttonState(saving ? "저장하는 중" : later && "백업 중 (다음 백업부터 적용)", "busy", !saving)}>저장</button>
          <button type="button" className={styles.quiet} onClick={onClose}>취소</button>
        </div>
      </form>
    </section>
  );
}
