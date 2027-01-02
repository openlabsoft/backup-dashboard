import { useOpeningChecks } from "./opening-check";
import { buttonState, notSaved } from "./explain";
import { useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import type { DepotView, Drive, Job, JobView, Note } from "@/lib/types";
import { TYPE_NAME } from "./kinds";
import { FolderError } from "./Shared";
import { storesIn } from "./Copies";
import Drill from "./Drill";
import { firstForm, Form } from "./Method";
import Bubble from "./Bubble";
import { Sign } from "./Icon";
import Schedule from "./Schedule";
import { FoldSections } from "./Part";
import Page from "./Page";
import { inUse, unfold } from "./folds";
import Wrong, { about } from "./Wrong";
import { FIRST_PLACE, only, placesOf, titleOf } from "@/lib/places";
import { permanentName } from "@/lib/words";
import { TOP_NOW, topOf } from "@/lib/top";
import { Keep } from "./keep";
import { storeOf } from "./stores";
import { TIME } from "./slide";
import { valuesIn } from "./values";
import { Depots } from "./depots";
import Steady from "./Steady";
import { crossing, crossings, Crossings, MADE, markBlanks } from "./survey";
import styles from "./Backups.module.css";

const NONE: DepotView[] = [];

// `live`: as the program has it now; `job`: as it was when the settings were opened.
type Props = { job: Job; live?: Job; lender?: Drive; connections: Record<string, Drive["connection"]>; later?: boolean; wrong: string[]; onClose: () => void; onSave: (values: Record<string, unknown>) => Promise<{ wrong?: string[]; notes?: Note[] }>; onKeep: (values: Record<string, unknown>) => Promise<unknown> };

// `later`: a backup of it runs, with the settings it began with.
export default function JobForm({ job, live, lender, connections, later, wrong, onClose, onSave, onKeep }: Props) {
  const { type } = job;
  const begun = !!job.draft; // new, or with blanks: in its parts, which all start folded, each place and store is open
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
  const before = useRef(""); // all that is filled in, as it was last saved
  const [fresh, setFresh] = useState(false); // just saved, and nothing was changed since
  const [told, setTold] = useState<Note[]>([]); // what the program said about it
  const [blanks, setBlanks] = useState({ count: 0, stops: false }); // stops: the backup does not run like that. Without a copy store it does

  function values() {
    const { current } = form;
    const more = [...current!.querySelectorAll<HTMLElement>("[data-place]:not([data-store], [data-removing])")].map((box) => ({ id: box.dataset.place, ...valuesIn(current!, box) }));
    const fields = valuesIn(current!, null);
    fields.placeWas = (kept && live ? live : job).placeId ?? FIRST_PLACE;
    if (chosen[0].id !== FIRST_PLACE || current!.querySelector('[data-place="first"][data-removing]')) {
      const primary = more.shift()!;
      Object.assign(fields, primary, { placeId: primary.id });
      delete fields.id;
    }
    if (fields.drillRepeat === "weekdays") fields.drillWeekdays = new FormData(current!).getAll("drillWeekdays");
    else delete fields.drillWeekdays;
    return { ...fields, weekdays: new FormData(current!).getAll("weekdays"), extras: new FormData(current!).getAll("extras"), more, ...(!sync && { stores: storesIn(current!), cardClouds: (job as JobView).cloudStores !== undefined }) };
  }
  // It is saved and the form stays open. snapshot: as it was sent.
  function stay(snapshot: string) {
    const rest = (all: string) => JSON.stringify((JSON.parse(all) as [string, string][]).filter(([name]) => !/^lock(Pass|Again)$/.test(name))); // those go once they are saved
    const same = rest(snapshot) === rest(filled());
    setKept(true);
    for (const box of form.current!.querySelectorAll<HTMLInputElement>("[name=clientSecret], [name=s3SecretKey], [name=password], [name=lockPass], [name=lockAgain]")) box.value = ""; // saved, and never shown again
    before.current = same ? filled() : snapshot;
    form.current!.dispatchEvent(new Event(MADE));
    return same;
  }
  async function keep() {
    const snapshot = filled();
    await onKeep(values());
    stay(snapshot);
  }
  const saveButton = useRef<HTMLButtonElement>(null);
  const [move, setMove] = useState("");
  const [folderError, setFolderError] = useState<{ id: string; why: string }>();
  const pressed = useRef<HTMLElement>(null); // at the top, where it asks before it closes
  const failed = (why: string) => notSaved(pressed.current ?? saveButton.current, why);
  async function submit(action?: "move" | "leave") {
    if (saving || fresh) return;
    const snapshot = filled(), sent = values(), [found] = Object.entries(sync ? {} : crossings(sent, live ?? job, depots));
    if (found) {
      const at = form.current!.querySelector<HTMLElement>(`[data-store="${found[0]}"]`)!, field = at.querySelector<HTMLElement>("[aria-invalid]") ?? at;
      setError(crossing(found[1]));
      failed(crossing(found[1]));
      unfold(field);
      setTimeout(() => field.scrollIntoView({ block: "center", behavior: "smooth" }), field.offsetParent ? 0 : TIME * 1.5);
      return;
    }
    setMove("");
    setFolderError(undefined);
    setSaving(true);
    setError("");
    try {
      const { wrong = [], notes = [] } = await onSave({ ...sent, ...(action && move === snapshot && { tailAction: action }) });
      if (!form.current) return;
      if (!wrong.length && !notes.length && !dockFault && !markBlanks(form.current, type).length) return onClose();
      setTold(notes);
      setFresh(stay(snapshot));
      setSaving(false);
    } catch (problem) {
      if (!form.current) return;
      const message = (problem as Error).message;
      if (message === "끝 폴더 변경") {
        if (snapshot === filled()) setMove(snapshot);
        setSaving(false);
        return;
      }
      const failure = /^끝 폴더:([^:]+):(.+)$/.exec(message);
      if (failure) {
        const field = [...form.current!.querySelectorAll<HTMLElement>("[data-end]")].find((one) => one.dataset.end === failure[1]);
        if (field) {
          unfold(field);
          setFolderError({ id: failure[1], why: failure[2] });
          failed(failure[2]);
          setSaving(false);
          return;
        }
      }
      setError((problem as Error).message);
      failed((problem as Error).message);
      const at = about(form.current!, (problem as Error).message);
      if (at) unfold(at);
      setSaving(false);
    }
  }

  // Closing does not throw away what was changed without a word: it asks first.
  const top = useRef<HTMLElement>(null);
  const [asks, setAsks] = useState(false);
  // What can be changed here. The restore test is switched by itself, a password that is not typed changes nothing, and what the program chooses can change with every answer of it.
  const filled = () => JSON.stringify(([...form.current!.elements] as HTMLInputElement[]).flatMap((f) => (f.name && f.name !== "drill" && !f.name.endsWith("Was") && !(/^lock(Pass|Again)$/.test(f.name) && !f.value) && !f.readOnly && !f.matches(":disabled, :is([type=checkbox], [type=radio]):not(:checked)") ? [[f.name, f.value]] : [])));
  // Looks over the form after every change: what is blank, which folders are in the way, and whether it is still as it was saved.
  const depots = useContext(Depots)[(job as JobView).pc ?? ""] ?? NONE;
  const [crossed, setCrossed] = useState<Record<string, string>>({});
  const opened = useRef(0);
  const survey = useEffectEvent(() => {
    const at = form.current;
    if (!at) return;
    const left = markBlanks(at, type), stops = left.some((field) => !field.closest("[data-store]"));
    const age = Date.now() - opened.current; // as the window opens, and never again, the boxes with blanks call
    for (const box of at.querySelectorAll(age < 1000 ? "[data-numbered][data-blank]" : "[data-call]")) box.toggleAttribute("data-call", age < 3500);
    setBlanks((had) => (had.count === left.length && had.stops === stops ? had : { count: left.length, stops }));
    const next = sync ? {} : crossings(values(), live ?? job, depots);
    setCrossed((had) => (JSON.stringify(had) === JSON.stringify(next) ? had : next));
    if (fresh && filled() !== before.current) setFresh(false);
    if (error.startsWith(crossing("")) && !Object.keys(next).length) setError("");
  });
  useEffect(() => {
    const at = form.current!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    opened.current = Date.now();
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => survey()); };
    for (const what of ["input", "change", "click"]) at.addEventListener(what, soon);
    const watcher = new MutationObserver(soon);
    watcher.observe(at, { childList: true, subtree: true, attributeFilter: ["hidden", "inert", "data-guard", "data-removing", "placeholder", "disabled"] });
    soon();
    return () => { clearTimeout(timer); watcher.disconnect(); for (const what of ["input", "change", "click"]) at.removeEventListener(what, soon); };
  }, []);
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

  // At the top as long as nothing was saved, and then beside the button that was pressed.
  // Folders of this card alone that are the top of a drive already: it goes on with them.
  const kin = live ?? job, tops = [...placesOf(kin).flatMap((p) => (!p.depot && topOf(p.dest) ? [titleOf(kin, p.id)] : [])), ...(sync ? [] : kin.stores ?? []).flatMap((s, i) => (!s.depot && topOf(s.dest) ? [permanentName(s.name) || `영구 저장소 ${i + 1}`] : []))];
  const [dockFault, setDockFault] = useState(""); // the restore test is set to be held in Docker, and that cannot be used now
  const notes = [...new Map([...(dockFault ? [{ text: `복원 테스트: ${dockFault}` }] : []), ...tops.map((title) => ({ text: `${title}: ${TOP_NOW}` })), ...(live as JobView | undefined)?.notes ?? [], ...told].map((n) => [n.text, n])).values()];
  const warning = (wrong.length > 0 || notes.length > 0 || (fresh && blanks.count > 0)) && <Wrong form={form} problems={wrong} notes={notes} blanks={fresh ? blanks : undefined} show={kept} />;

  return (
    <section className={styles.form} aria-labelledby="form-title">
      {/* Enter in a field does not save and close: only the button does. */}
      <form noValidate onSubmit={(e) => { e.preventDefault(); void submit().finally(() => { pressed.current = null; }); }} onChange={() => { setMove(""); setFolderError(undefined); }} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }} ref={form}>
        <header ref={top} className={styles.cap}>
          <Sign of="settings" />
          <div><h2 id="form-title">{TYPE_NAME[type]} 백업 설정</h2><p>클로드나 코덱스에 부탁해 편리하게 설정 가능</p></div>
          <FoldSections />
          <button type="button" data-close aria-expanded={asks} onClick={leave}><Sign of="close" />닫기</button>
        </header>
        {asks && (
          <Bubble frame={top} onClose={() => setAsks(false)}>
            <div className={styles.sure}>
              <b>바꾼 내용 저장</b>
              <p>저장하지 않은 내용 있음</p>
              <div>
                <button type="button" onClick={onClose}>저장 안 함</button>
                <button type="button" className={styles.primary} onClick={() => { setAsks(false); pressed.current = top.current!.querySelector("[data-close]"); form.current!.requestSubmit(); }}>저장</button>
              </div>
            </div>
          </Bubble>
        )}
        {!kept && warning}
        <Crossings.Provider value={crossed}><FolderError value={folderError}><Keep value={keep}><fieldset className={styles.lock}>
        {/* The same four parts in the same order for every kind: when and how many, what the files are like, what is backed up, where it goes. When and how many come first: they are what is changed most. Kept in the page for a synced one too, which always has exactly one. */}
        <Schedule job={job} untouched={!!untouched} sync={sync} onSync={setSync} drive={places.every((p) => p.store === "drive")} />
        <Page begun={begun} kept={kept} job={job} lender={lender} method={method} untouched={!!untouched} connections={connections} places={places} onStore={(id, store) => setPlaces((all) => all.map((p) => (p.id === id ? { ...p, store } : p)))} onAdd={add} onRemove={(id) => setPlaces((all) => all.filter((p) => p.id !== id))} onAll={() => testAll(true)} onFilled={tested}>
          <Form type={type} form={shape} one={sync} onForm={(way) => { setShape(way); setTimeout(() => testAll(false, true)); }} />
          <input type="hidden" name="method" value={method ?? ""} />
        </Page>
        {!sync && <Drill job={job} onDock={setDockFault} />}
        </fieldset></Keep></FolderError></Crossings.Provider>
        {kept && warning}
        {error && <p className={styles.alert} role="alert">{error}</p>}
        <div className={styles.actions}>
          <span className={styles.later} role="status">{later ? "다음 백업부터 적용" : ""}</span>
          {move && <Bubble frame={saveButton} at="" onClose={() => setMove("")}>
            <div className={styles.sure}>
              <b>끝 폴더 변경</b>
              <div>
                <button type="button" onClick={() => void submit("move")}>함께 옮기기</button>
                <button type="button" onClick={() => void submit("leave")}>그대로 두기</button>
              </div>
            </div>
          </Bubble>}
          <button ref={saveButton} type="submit" className={styles.primary} data-saved={fresh || undefined} {...buttonState(saving ? "저장하는 중" : later && "백업 중 (다음 백업부터 적용)", "busy", !saving)}><Steady of={["저장", "저장됨"]} now={fresh ? "저장됨" : "저장"} /></button>
          <button type="button" className={styles.quiet} onClick={onClose}>취소</button>
        </div>
      </form>
    </section>
  );
}
