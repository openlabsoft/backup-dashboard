import { useCallback, useEffect, useRef, useState } from "react";
import type { JobStatus, JobType, JobView } from "@/lib/types";
import Activity from "./Activity";
import Add from "./Add";
import styles from "./Backups.module.css";
import { type Checked, Checkup, Faults, Todo } from "./Checkup";
import { Heading, Info, Switch } from "./Card";
import { check } from "./check";
import Guide from "./Guide";
import { Sign } from "./Icon";
import { ask, Unreachable } from "./ask";
import JobForm from "./JobForm";
import { nameOf } from "./kinds";
import { useLive } from "./live";
import Log, { All } from "./Log";
import { may } from "./me";
import Popup from "./Popup";
import { TRAVEL, travel } from "./travel";
import Preferences from "./Preferences";
import { morph } from "./morph";
import { hold } from "./still";
import Eggs from "./Eggs";
import { trouble } from "./trouble";
import Process from "./Process";
import Progress, { Brief, News } from "./Progress";
import Queue from "./Queue";
import Remove from "./Remove";
import Restore from "./Restore";
import Title from "./Title";
import Stay from "./Stay";
import Together from "./Together";
import Tour, { seen, type TourName } from "./Tour";
import Trash from "./Trash";
import Where, { type Place } from "./Where";
import Version from "./Version";
import Steady from "./Steady";

const POP = 900; // ms, a little longer than .pop in the styles
const BRIEF = "backup-brief";
const ISSUES = "https://github.com/openlabsoft/backup-dashboard/issues/new";
const HINT = 8000; // ms
const LEAVE = 650; // ms, the same as .leaving in the styles
const FOLD = 300; // ms, the same as .unfold in the styles

export default function Backups() {
  const { jobs, acts, trash, notify, waiting, problem } = useLive();
  const [error, setError] = useState("");
  // What could not be reached for a moment is told for a moment: the page connects again by itself.
  const away = useRef<ReturnType<typeof setTimeout>>(undefined);
  function wrong(e: unknown) {
    clearTimeout(away.current);
    setError((e as Error).message);
    if (e instanceof Unreachable) away.current = setTimeout(() => setError(""), HINT);
  }
  const [editing, setEditing] = useState<JobView | null>(null); // its form is open at the bottom of its card
  const [folding, setFolding] = useState(false); // settings on their way out: still there until folded
  const [tucked, setTucked] = useState(false); // the card with the open settings is folded: they stay as they are, out of sight
  const foldTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(foldTimer.current), []);

  function show(next: typeof editing) {
    clearTimeout(foldTimer.current);
    setFolding(false);
    setTucked(false);
    setEditing(next);
  }
  // The settings open at the bottom of the card: go there once they have unfolded.
  const opened = editing?.id;
  useEffect(() => {
    if (!opened) return;
    const timer = setTimeout(() => document.getElementById(opened)?.querySelector("[data-form]")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }), FOLD);
    return () => clearTimeout(timer);
  }, [opened]);
  // What lies above the settings stays where it is, or, when only their end is seen, what lies below them.
  function hide() {
    const card = editing && document.getElementById(editing.id);
    hold();
    if (card && !tucked && card.querySelector("[data-form]")!.getBoundingClientRect().top < 0) return morph(() => show(null), () => card.getBoundingClientRect().bottom, true);
    if (!editing || matchMedia("(prefers-reduced-motion: reduce)").matches) return show(null);
    clearTimeout(foldTimer.current);
    setFolding(true);
    foldTimer.current = setTimeout(() => show(null), FOLD);
  }

  const [showProcess, setShowProcess] = useState<JobView | null>(null);

  const [mistakes, setMistakes] = useState<{ name: string; wrong: string[] } | null>(null); // what was wrong in the settings that were just saved
  const [restoring, setRestoring] = useState<JobView | null>(null); // only told how
  const [brief, setBrief] = useState(() => localStorage.getItem(BRIEF) === "yes"); // one line for each card
  const [turned, setTurned] = useState<string[]>([]); // the ones that are the other way than the rest
  const [logOf, setLogOf] = useState<string | null>(null);

  const [updating, setUpdating] = useState(false);
  // The first time in this browser, only the guide and the button to add a backup are pointed at.
  const [tour, setTour] = useState<TourName[]>([]);
  const loaded = !!jobs;
  useEffect(() => {
    if (!loaded || seen("hello")) return;
    const timer = setTimeout(() => { if (!document.querySelector("dialog[open]")) setTour(["hello"]); }, POP + 300);
    return () => clearTimeout(timer);
  }, [loaded]);
  async function act(method: string, url: string, body?: unknown) {
    setError("");
    try {
      await ask(url, method, body);
      return true;
    } catch (e) {
      wrong(e);
      return false;
    }
  }

  const [added, setAdded] = useState<string[]>([]); // marked as new until the page is left
  const [popping, setPopping] = useState(""); // the one that is just appearing

  // Added without settings: they are filled in from the settings button of the card. A new card goes to the end of the list, which can be out of sight.
  async function add(type: JobType) {
    show(null);
    setError("");
    try {
      const { id } = await ask<{ id: string }>("/api/jobs", "POST", { type, draft: true });
      setAdded((ids) => [...ids, id]);
      setPopping(id);
      setTimeout(() => setPopping((now) => (now === id ? "" : now)), TRAVEL + POP);
    } catch (e) {
      wrong(e);
    }
  }

  // The card leaves first, then it is removed. It comes back when that fails.
  const [leaving, setLeaving] = useState<string[]>([]);
  async function remove(id: string) {
    if (editing?.id === id) show(null);
    const card = document.getElementById(id);
    if (card && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      card.style.setProperty("--tall", `${card.offsetHeight}px`);
      setLeaving((ids) => [...ids, id]);
      await new Promise((done) => setTimeout(done, LEAVE));
    }
    if (!(await act("DELETE", `/api/jobs/${id}`))) setLeaving((ids) => ids.filter((one) => one !== id));
  }

  const [checks, setChecks] = useState<Record<string, Checked>>({});
  const onChecked = useCallback((id: string, checked: Checked) => {
    setChecks((all) => ({ ...all, [id]: checked }));
  }, []);

  // Something was pressed on a card that still has empty settings.
  const [hint, setHint] = useState<{ id: string; text: string; draft: boolean } | null>(null);
  function needsSettings(job: JobView, what: string) {
    const text = `설정에 빈칸이 있어서 ${what} 수 없음`;
    setHint({ id: job.id, text, draft: true });
  }
  // Shows a folder of a backup in a window on this PC.
  async function openPlace(job: JobView, which: Place) {
    const folder = { save: job.dest, source: job.source, temp: job.tempDir ?? "" }[which];
    const { good, text } = await check({ value: folder, use: which === "source" ? "folder" : "save", open: true });
    if (!good) setHint({ id: job.id, text: which === "save" && text === "폴더 없음" ? "저장 위치는 첫 백업 때 자동 생성" : `폴더를 열지 못함. ${text}`, draft: false });
  }
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), HINT);
    return () => clearTimeout(timer);
  }, [hint]);

  // For the trash, which shows what went wrong itself.
  const quietly = (method: string, url: string) => ask(url, method).then(() => "", (e: Error) => e.message);

  const there = !!jobs?.some((j) => j.id === popping);
  useEffect(() => {
    const card = there && document.getElementById(popping);
    if (card) travel(card);
  }, [there, popping]);

  const running = (status?: JobStatus) => status === "running" || status === "queued";
  const logged = jobs?.find((j) => j.id === logOf);
  const editingNow = jobs?.find((j) => j.id === editing?.id);
  const form = editing && (
    <JobForm
      key={editing.id}
      job={editing}
      lender={jobs?.filter((j) => j.id !== editing.id && j.drive?.hasSecret).sort((a, b) => Number(b.drive!.connection === "ok") - Number(a.drive!.connection === "ok"))[0]?.drive}
      connection={editingNow?.drive?.connection}
      locked={running(editingNow?.status)}
      onClose={hide}
      onSave={async (values) => {
        const { wrong } = await ask<{ wrong?: string[] }>(`/api/jobs/${editing.id}`, "PUT", { ...values, loose: true });
        hide();
        if (wrong) setMistakes({ name: nameOf(editing), wrong });
      }}
    />
  );

  return (
    <>
    <main className={styles.main}>
      <header className={styles.header}>
        <div className={styles.top}>
          <Title />
          {jobs && <Activity jobs={jobs} acts={acts} />}
        </div>
        <Together notify={notify}>
          <Version busy={!!jobs?.some((j) => running(j.status))} updating={updating} onUpdating={setUpdating} />
        </Together>
        <div className={styles.tools}>
          <div className={styles.bar}>
            {jobs && may("delete") && <Trash trash={trash} onRestore={(id) => { setLeaving((ids) => ids.filter((one) => one !== id)); return quietly("POST", `/api/jobs/${id}/restore`); }} onErase={(id) => quietly("DELETE", `/api/jobs/${id}/trash`)} onEmpty={() => quietly("DELETE", "/api/jobs/trash/all")} />}
            <Preferences notify={notify} waiting={waiting} />
            <button type="button" className={`${styles.quiet} ${styles.bin}`} aria-pressed={brief} onClick={() => { morph(() => { setBrief(!brief); setTurned([]); }); try { localStorage.setItem(BRIEF, brief ? "no" : "yes"); } catch { /* until the page closes */ } }}><Sign of={brief ? "cards" : "lines"} />{brief ? "모두 펼치기" : "간략히 보기"}</button>
            <Guide onTour={setTour} />
            <a className={`${styles.quiet} ${styles.bin}`} href={ISSUES} target="_blank" rel="noopener noreferrer" title="깃허브에 공개로 등록. 비밀번호나 주소가 들어가면 안 됨"><Sign of="tell" />문제 알리기</a>
          </div>
          {may("edit") && <Add onPick={add} />}
        </div>
      </header>
      {((problem && !updating) || error) && <p className={styles.alert} role="alert">{(!updating && problem) || error}</p>}
      {may("admin") && <Stay />}
      {jobs && <Queue jobs={jobs.filter((j) => !leaving.includes(j.id))} />}
      {jobs?.length === 0 && <p className={styles.empty}>등록된 백업 없음</p>}
      <ul className={styles.list}>
        {jobs?.map((job) => {
          const busy = running(job.status);
          const bad = !busy && !!checks[job.id]?.problems?.length;
          const card = `${styles.job} ${bad ? styles.wrong : job.draft ? styles.unset : ""} ${trouble(job) ? styles.trouble : ""} ${popping === job.id ? styles.pop : ""} ${leaving.includes(job.id) ? styles.leaving : ""}`;
          const url = `/api/jobs/${job.id}`;
          const cancel = job.cancel && may("edit") && <button disabled={job.cancel === "going"} onClick={() => act("POST", `${url}/cancel`)}><Sign of="stop" /><Steady of={["지금 백업", "취소", "취소 중"]} now={job.cancel === "going" ? "취소 중" : "취소"} /></button>;
          const here = editing?.id === job.id;
          const open = here && !folding;
          const short = here ? tucked : brief !== turned.includes(job.id) && hint?.id !== job.id;
          const fresh = job.draft && !job.log.length;
          return (
            <li key={job.id} id={job.id} data-kind={job.type} className={card} inert={leaving.includes(job.id)}>
              <div className={styles.badges}>
                {added.includes(job.id) && <span className={styles.new}>NEW</span>}
                {(bad || job.draft) && (may("edit")
                  ? <button type="button" className={`${styles.new} ${bad ? styles.bad : styles.need}`} title="설정 열기" onClick={() => show(here ? editing : job)}>{bad ? "BAD" : "설정 필요"}</button>
                  : <span className={`${styles.new} ${bad ? styles.bad : styles.need}`}>{bad ? "BAD" : "설정 필요"}</span>)}
              </div>
              {may("edit") && <Checkup job={job} busy={busy} onChecked={onChecked} />}
              <div className={`${styles.title} ${short ? styles.line : ""}`}>
                <Heading job={job} checked={checks[job.id]} short={short} />
                {short && <Brief job={job} />}
                {short && (cancel || (may("edit") && !job.draft && <button className={styles.once} disabled={busy} onClick={() => act("POST", `${url}/run`)}><Sign of="run" />지금 백업</button>))}
                {!short && <Switch job={job} off={!may("edit")} onChange={(enabled) => act("PUT", url, { enabled })} />}
                {!short && may("edit") && <button data-settings data-tour="settings" disabled={busy && !open} aria-expanded={open} className={(job.draft || bad) && !open ? styles.point : undefined} onClick={(e) => (open ? e.currentTarget.closest("li")!.querySelector<HTMLButtonElement>("[data-close]")!.click() : show(here ? editing : job))}><Sign of="settings" />설정</button>}
                <button type="button" className={`${styles.quiet} ${styles.spread}`} aria-expanded={!short} aria-label={short ? "펼치기" : "접기"} title={short ? "펼치기" : "접기"} onClick={({ currentTarget }) => morph(() => { setHint(null); if (here) setTucked(!tucked); else setTurned((ids) => (ids.includes(job.id) ? ids.filter((id) => id !== job.id) : [...ids, job.id])); }, () => currentTarget.getBoundingClientRect().top)}><Sign of="down" /></button>
              </div>
              {!short && <>
              {/* Everything there is to press stands here; what comes below is only to look at. */}
              <div className={styles.corner}>
                <News job={job} hint={hint?.id === job.id && (!hint.draft || (job.draft && !open)) ? hint.text : undefined} hidden={job.status === "disconnected" && !!checks[job.id]?.problems?.length} />
                <div className={styles.row}>
                  <Eggs job={job} />
                  {/* What starts something, and what only shows something. */}
                  <div className={styles.sets}>
                    {(cancel || may("edit")) && (
                      <div className={styles.set}>
                        {cancel || (may("edit") && <button data-tour="run" className={styles.go} disabled={busy} aria-disabled={job.draft} onClick={() => (job.draft ? needsSettings(job, "백업할") : act("POST", `${url}/run`))}><Sign of="run" />지금 백업</button>)}
                        {may("edit") && <button data-tour="try" disabled={busy} aria-disabled={job.draft} title="저장 없이 단계별 동작만 확인" onClick={() => (job.draft ? needsSettings(job, "테스트할") : act("POST", `${url}/try`))}><Sign of="try" />백업 테스트</button>}
                      </div>
                    )}
                    <div className={styles.set}>
                      <button aria-haspopup="dialog" onClick={() => setShowProcess(job)}><Sign of="steps" />백업 프로세스</button>
                      {!fresh && <button aria-haspopup="dialog" onClick={() => setLogOf(job.id)}><Sign of="log" />백업 로그</button>}
                      {!fresh && <button aria-haspopup="dialog" onClick={() => setRestoring(job)}><Sign of="restore" />되살리는 방법</button>}
                    </div>
                  </div>
                </div>
              </div>
              <Info job={job} />
              <Where job={job} onOpen={(which) => openPlace(job, which)} />
              {bad && <Faults problems={checks[job.id].problems!} onOpen={open ? undefined : () => show(job)} />}
              <Progress job={job} />
              {fresh ? <Todo job={job} /> : <Log job={job} />}
              </>}
              {here && <div className={`${styles.unfold} ${open ? "" : styles.fold}`} hidden={short} inert={!open}><div><div className={styles.settings} data-form>{form}</div></div></div>}
              {!short && may("delete") && <Remove name={nameOf(job)} disabled={busy} onRemove={() => remove(job.id)} />}
            </li>
          );
        })}
      </ul>
      {logged && <All job={logged} onClose={() => setLogOf(null)} />}
      {mistakes && (
        <Popup title="잘못된 설정" sign="settings" onClose={() => setMistakes(null)}>
          <div className={styles.stack}>
          <p><b>{mistakes.name}</b></p>
          <ul className={styles.mistakes}>{mistakes.wrong.map((one) => <li key={one}>{one}</li>)}</ul>
          <p className={styles.soft}>저장 완료. 바르게 바꾸기 전에는 백업 실행 안 됨</p>
          </div>
        </Popup>
      )}
      {restoring && <Restore job={restoring} onClose={() => setRestoring(null)} />}
      {showProcess && <Process job={showProcess} onClose={() => setShowProcess(null)} />}
    </main>
    {tour.length > 0 && <Tour key={tour.join()} names={tour} onClose={() => setTour([])} />}
    </>
  );
}
