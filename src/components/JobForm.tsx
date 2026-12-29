import { useCallback, useEffect, useRef, useState } from "react";
import type { Drive, Job } from "@/lib/types";
import { TYPE_NAME } from "./kinds";
import { firstForm, Form, formsOf } from "./Method";
import Bubble from "./Bubble";
import { Sign } from "./Icon";
import Schedule from "./Schedule";
import Page, { type Place } from "./Page";
import { startsAsFiles, startsOnDrive } from "./Storage";
import styles from "./Backups.module.css";

type Props = { job: Job; lender?: Drive; connection?: Drive["connection"]; locked?: boolean; onClose: () => void; onSave: (values: Record<string, unknown>) => Promise<void> };

export default function JobForm({ job, lender, connection, locked, onClose, onSave }: Props) {
  const { type } = job;
  const untouched = job.draft && job.time === undefined; // never saved from this form
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState("");
  const [sync, setSync] = useState(job.method === "sync"); // always exactly one
  const [shape, setShape] = useState<string>((job.method !== "sync" && job.method) || (type === "folder" && !untouched ? "copy" : firstForm(type)!));
  const method = sync ? "sync" : shape;
  const pages = formsOf(type);
  const start: Place = { store: job.drive?.s3?.kind ?? (startsOnDrive(job) ? "drive" : "folder"), files: startsAsFiles(job) };
  const [places, setPlaces] = useState<Record<string, Place>>({}); // where each page saves to
  const placeOf = (way?: string) => places[way ?? ""] ?? start;
  const { store } = placeOf(shape);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const values = { ...Object.fromEntries(data), weekdays: data.getAll("weekdays") };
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

  // Presses the test button of every field in sight; each shows its own result.
  function testAll(blanks: boolean) {
    for (const button of form.current!.querySelectorAll<HTMLButtonElement>("button[data-test]")) {
      const input = button.closest(`.${styles.field}`)!.querySelector("input")!;
      const blank = !input.value && !input.placeholder; // a saved secret shows only a placeholder
      if (button.offsetParent && !button.closest("[inert]") && (blanks || !blank)) button.click();
    }
  }
  useEffect(() => testAll(false), []); // once, when the settings open
  const tested = useCallback(() => { setTimeout(() => testAll(false)); }, []); // after the fields have their new values

  return (
    <section className={styles.form} aria-labelledby="form-title">
      {/* Enter in a field does not save and close: only the button does. */}
      <form onSubmit={submit} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }} ref={form}>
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
        <fieldset className={styles.lock} disabled={locked}>
        {/* The same four parts in the same order for every kind: when and how many, what the files are like, what is backed up, where it goes. When and how many come first: they are what is changed most. Kept in the page for a synced one too, which always has exactly one. */}
        <Schedule job={job} untouched={!!untouched} sync={sync} onSync={setSync} drive={store === "drive"} />
        {/* Up here because the rest of the form follows from it. */}
        <div className={`${styles.group} ${styles.lead}`}>
          <h3>백업 파일 양식</h3>
          <Form type={type} form={shape} one={sync} onForm={(way) => { setShape(way); tested(); }} />
          <input type="hidden" name="method" value={method ?? ""} />
          {/* Every form has a page of its own with everything that belongs to it, and shares nothing with the others. They lie on each other, so that the box is always as tall as the tallest. Only the one in front is saved. */}
          <div className={styles.pages}>
            {pages.map((way) => {
              const front = way === shape;
              return (
                <fieldset key={way ?? ""} data-page disabled={!front} inert={!front}>
                  <Page job={job} lender={lender} method={sync && way === "copy" ? "sync" : sync && way === "hotcopy" ? "sync" : way} untouched={!!untouched} connection={connection} place={placeOf(way)} onPlace={(place) => setPlaces((all) => ({ ...all, [way ?? ""]: place }))} onAll={() => testAll(true)} onFilled={tested} />
                </fieldset>
              );
            })}
          </div>
        </div>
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
