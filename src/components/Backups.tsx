import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { JobStatus, JobType, JobView } from "@/lib/types";
import Activity from "./Activity";
import Add from "./Add";
import { ask, Unreachable } from "./ask";
import { placesOf } from "@/lib/places";
import styles from "./Backups.module.css";
import Board from "./Board";
import { check } from "./check";
import type { Checked } from "./Checkup";
import Daily from "./Daily";
import { Depots } from "./depots";
import Disks from "./Disks";
import DrillLog from "./DrillLog";
import { wish } from "./drill-wish";
import Guide from "./Guide";
import { Sign } from "./Icon";
import JobCard, { type Hint, type Telling } from "./JobCard";
import JobForm from "./JobForm";
import { Live } from "./keep";
import { finds, isA, ONLY, type Only } from "./list-only";
import ListBar from "./ListBar";
import { nameOf } from "./kinds";
import { useFull, useNews } from "./news";
import { useLive } from "./live";
import { All, History } from "./Log";
import Logs from "./Logs";
import Machine from "./Machine";
import { at, may, visit } from "./me";
import Pcs, { canView, Group, Pick, Tabs, useView, useWhich } from "./Pcs";
import look from "./Pcs.module.css";
import Month from "./Month";
import { morph } from "./morph";
import Popup from "./Popup";
import Preferences from "./Preferences";
import Process from "./Process";
import Queue from "./Queue";
import Restore from "./Restore";
import Stats from "./Stats";
import Stay from "./Stay";
import Stores from "./StoreTab";
import { hold } from "./still";
import Sift from "./Sift";
import Title from "./Title";
import Together from "./Together";
import Tour, { seen, type TourName } from "./Tour";
import Trash from "./Trash";
import { TIME } from "./slide";
import Files from "./Files";
import Fold from "./Fold";
import { showCard } from "./show-card";
import { TRAVEL } from "./travel";
import Version from "./Version";
import Virtual, { useDev } from "./Virtual";
import { useWith } from "./pretend";
import type { Place } from "./Where";

const POP = 900; // ms, a little longer than .pop in the styles
const BRIEF = "backup-brief";
const AWAY = "backup-list-folded"; // the PCs whose cards are folded away
const ISSUES = "https://github.com/openlabsoft/backup-dashboard/issues/new";
const HINT = 8000; // ms
const LEAVE = 650; // ms, the same as .leaving in the styles
const UNFOLD = TIME + 120, FOLD = TIME + 120; // ms, a little longer than the settings take to open and close

const saved = <T,>(key: string, read: (text: string) => T, or: T): T => { try { const text = localStorage.getItem(key); return text === null ? or : read(text); } catch { return or; } };
const keep = (key: string, text: string) => { try { localStorage.setItem(key, text); } catch { /* until the page closes */ } };

export default function Backups() {
  const { pcs: real, jobs: known, depots: stores, acts, trash, notify, waiting, problem } = useLive();
  const dev = useDev();
  const { list, jobs, depots } = useWith(real.list, known, stores);
  const pcs = { ...real, list };
  const [error, setError] = useState("");
  // What could not be reached for a moment is told for a moment: the page connects again by itself.
  const away = useRef<ReturnType<typeof setTimeout>>(undefined);
  function wrong(e: unknown) {
    clearTimeout(away.current);
    setError((e as Error).message);
    if (e instanceof Unreachable) away.current = setTimeout(() => setError(""), HINT);
  }
  const several = pcs.list.length > 1;
  const [chosen, setView] = useView();
  const view = canView(chosen, dev) ? chosen : "all";
  const [which, setWhich] = useWhich();
  const one = pcs.list.some((p) => p.id === which.one) ? which.one : null; // null: all of them
  const shown = (id = "") => !several || (one === null ? !which.off.includes(id) : id === one);
  const pcName = (of: { pc?: string }) => pcs.list.find((p) => p.id === (of.pc ?? ""))?.name ?? "";
  const [editing, setEditing] = useState<JobView | null>(null); // its form is open at the bottom of its card
  const [folding, setFolding] = useState(false); // settings on their way out: still there until folded
  const [tucked, setTucked] = useState(false); // the card with the open settings is folded: they stay as they are, out of sight
  const foldTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(foldTimer.current), []);

  function show(next: typeof editing) {
    clearTimeout(foldTimer.current);
    setFolding(false);
    setTucked(false);
    visit(next?.pc);
    setEditing(next);
  }
  // The settings open at the bottom of the card: go there once they have unfolded.
  const opened = editing?.id;
  useEffect(() => {
    if (!opened) return;
    const timer = setTimeout(() => document.getElementById(opened)?.querySelector("[data-form]")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }), UNFOLD);
    return () => clearTimeout(timer);
  }, [opened]);
  // What lies above the settings stays where it is, or, when only their end is seen, what lies below them.
  function hide() {
    const card = editing && document.getElementById(editing.id);
    hold();
    if (card && !tucked && card.querySelector("[data-form]")!.getBoundingClientRect().top < 0) return morph(() => show(null), () => card.getBoundingClientRect().bottom);
    if (!editing || matchMedia("(prefers-reduced-motion: reduce)").matches) return show(null);
    clearTimeout(foldTimer.current);
    setFolding(true);
    foldTimer.current = setTimeout(() => show(null), FOLD);
  }

  const [mistakes, setMistakes] = useState<{ name: string; wrong: string[] } | null>(null); // what was wrong in the settings that were just saved
  const [brief, setBrief] = useState(() => localStorage.getItem(BRIEF) === "yes"); // one line for each card
  const [turned, setTurned] = useState<string[]>([]); // the ones that are the other way than the rest
  const [telling, setTelling] = useState<{ what: Telling; job: JobView } | null>(null); // the popup of a card
  const [checks, setChecks] = useState<Record<string, Checked>>({});
  // Which cards of the list are looked for. They do not jump while one looks: one that has turned into something else stays until something else is looked for.
  const wrongOne = (id: string) => !!checks[id]?.problems?.length;
  const [sifting, setSifting] = useState(false); // whether what looks for them is shown; without it nothing is looked for
  const siftTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(siftTimer.current), []);
  const [typed, setTyped] = useState("");
  const [only, setOnly] = useState<Only>("all");
  const [met, setMet] = useState<string[]>([]);
  const newly = only === "all" ? [] : (jobs ?? []).filter((j) => isA(j, only, wrongOne(j.id)) && !met.includes(j.id));
  if (newly.length) setMet([...met, ...newly.map((j) => j.id)]);
  const [tucks, setTucks] = useState<string[]>(() => saved(AWAY, (text) => JSON.parse(text) as string[], []));
  const tuck = (next: string[]) => { setTucks(next); keep(AWAY, JSON.stringify(next)); };
  const found = (job: JobView) => finds(job, typed, pcName(job)) && (only === "all" || met.includes(job.id) || isA(job, only, wrongOne(job.id)));
  const sift = (next: Only) => { setMet([]); setOnly(next); };

  // Lets a card be one line, or all of it again. Open settings go out of sight with it and stay as they are.
  const fold = (id: string, here: boolean) => {
    setHint(null);
    if (here) setTucked(!tucked);
    else setTurned((ids) => (ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id]));
  };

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

  const [destination, setDestination] = useState<{ id: string; pc: string; file?: string } | null>(null);
  const target = destination && jobs?.find((job) => job.id === destination.id);

  // Added without settings: they are filled in from the settings button of the card. A new card goes to the end of the list, which can be out of sight.
  async function add(type: JobType, onto: string) {
    setError("");
    try {
      const { id } = await ask<{ id: string }>(at(onto, "/api/jobs"), "POST", { type, draft: true });
      setAdded((ids) => [...ids, id]);
      if (view === "all") showNew(id, onto);
      else setDestination({ id, pc: onto });
    } catch (e) {
      wrong(e);
    }
  }

  function showNew(id: string, pc: string) {
    show(null);
    setTyped("");
    sift("all");
    uncover(pc);
    setPopping(id);
    setTimeout(() => setPopping((now) => (now === id ? "" : now)), TRAVEL + POP);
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

  const onChecked = useCallback((id: string, checked: Checked) => {
    setChecks((all) => ({ ...all, [id]: checked }));
  }, []);

  // Something was pressed on a card that still has empty settings.
  const [hint, setHint] = useState<(Hint & { id: string }) | null>(null);
  // Shows a folder of a backup in a window on this PC.
  async function openPlace(job: JobView, which: Place, at: string) {
    const folder = { save: at, source: at, store: at, temp: job.tempDir ?? "" }[which];
    const { good, text } = await check({ value: folder, use: which === "source" ? "folder" : "save", open: true, job: job.id });
    if (!good) setHint({ id: job.id, text: which === "save" && text === "폴더 없음" ? "저장 위치는 첫 백업 때 자동 생성" : which === "store" && text === "폴더 없음" ? "복사 저장소 폴더는 처음 복사할 때 자동 생성" : `폴더를 열지 못함. ${text}`, draft: false });
  }
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), HINT);
    return () => clearTimeout(timer);
  }, [hint]);

  // For the trash, which shows what went wrong itself.
  const quietly = (method: string, url: string) => ask(url, method).then(() => "", (e: Error) => e.message);

  const there = view === "all" && !!jobs?.some((j) => j.id === popping);
  useEffect(() => {
    if (there) showCard(popping);
  }, [there, popping]);

  const running = (status?: JobStatus) => status === "running" || status === "queued";
  const told = telling && (jobs?.find((j) => j.id === telling.job.id) ?? (telling.what === "log" ? undefined : telling.job)); // as it is now
  const close = () => setTelling(null);
  // What can be backed up right now, on every PC that is there.
  const ready = jobs?.filter((j) => !j.draft && !running(j.status) && !leaving.includes(j.id) && pcs.list.some((p) => p.id === (j.pc ?? "") && p.online)) ?? [];
  // For the tabs that tell of the backups in another way.
  const seenJobs = jobs?.filter((j) => !leaving.includes(j.id) && shown(j.pc)) ?? [];

  const news = useNews({ list: pcs.list, jobs, acts, view }), full = useFull(pcs.list.filter((p) => shown(p.id)), seenJobs);
  // Scrolling to a card never changes tabs. Only a labelled navigation button does.
  function uncover(pc: string) {
    if (!shown(pc)) setWhich({ one: null, off: which.off.filter((one) => one !== pc) });
    if (tucks.includes(pc)) tuck(tucks.filter((one) => one !== pc));
  }
  function toCard(job: JobView) {
    setView("all");
    uncover(job.pc ?? "");
    if (!found(job)) { setTyped(""); sift("all"); }
    showCard(job.id);
  }
  function goToTarget() {
    if (!destination) return;
    const { id, pc, file } = destination;
    setDestination(null);
    if (file !== undefined) {
      wish({ job: id, file });
      morph(() => setView("drills"));
    } else {
      setView("all");
      showNew(id, pc);
    }
  }
  const listed = seenJobs.filter((j) => finds(j, typed, pcName(j)));
  const counts = Object.fromEntries(ONLY.map(([id]) => [id, listed.filter((j) => isA(j, id, wrongOne(j.id))).length])) as Record<Only, number>;
  const editingNow = jobs?.find((j) => j.id === editing?.id);
  const form = editing && (
    <Live.Provider value={editingNow}>
    <JobForm
      key={editing.id}
      job={editing}
      live={editingNow}
      lender={[...(jobs ?? []).filter((j) => j.id !== editing.id && j.pc === editing.pc), ...(depots[editing.pc ?? ""] ?? [])].filter((j) => j.drive?.hasSecret).sort((a, b) => Number(b.drive!.connection === "ok") - Number(a.drive!.connection === "ok"))[0]?.drive}
      connections={Object.fromEntries(placesOf(editingNow ?? editing).map((p) => [p.id, p.drive?.connection]))}
      locked={running(editingNow?.status)}
      wrong={[...new Set([...(editingNow?.wrong ?? []), ...(checks[editing.id]?.problems ?? [])])]}
      onClose={hide}
      onKeep={(values) => ask(`/api/jobs/${editing.id}`, "PUT", { ...values, loose: true })}
      onSave={async (values) => {
        const { wrong } = await ask<{ wrong?: string[] }>(`/api/jobs/${editing.id}`, "PUT", { ...values, loose: true });
        hide();
        if (wrong) setMistakes({ name: nameOf(editing), wrong });
      }}
    />
    </Live.Provider>
  );

  // First the line folds away, then the cards that were not looked for come back.
  const setLooking = (on: boolean) => {
    clearTimeout(siftTimer.current);
    setSifting(on);
    if (!on && (typed.trim() || only !== "all")) siftTimer.current = setTimeout(() => morph(() => { setTyped(""); sift("all"); }), TIME);
  };
  const [fileFilter, setFileFilter] = useState(false);
  const [fileSummary, setFileSummary] = useState(true);
  const [fileManage, setFileManage] = useState(false);
  const [fileTools, setFileTools] = useState(false);
  const [diskManage, setDiskManage] = useState(false);
  const siftBox = view === "disks" ? <Sift management={{ on: diskManage, onChange: setDiskManage, disks: true }} /> : view === "files"
    ? <Sift on={fileFilter} onChange={setFileFilter} summary={{ on: fileSummary, onChange: setFileSummary }} management={{ on: fileManage, onChange: setFileManage }} tools={{ on: fileTools, onChange: setFileTools }} />
    : view === "all" && !!jobs?.length && <Sift on={sifting} brief={brief} onBrief={() => { setBrief(!brief); setTurned([]); keep(BRIEF, brief ? "no" : "yes"); }} onChange={setLooking} />;
  const siftOpen = view === "files" ? fileFilter : sifting && view === "all" && !!jobs?.length;
  const filterPane = (bar: React.ReactNode) => <Fold open={siftOpen} lazy><div className={look.pane}>{bar}</div></Fold>;
  const siftBar = <ListBar typed={typed} only={only} counts={counts} onType={setTyped} onOnly={(next) => morph(() => sift(next))} />;

  return (
    <Depots.Provider value={depots}>
    <main className={styles.main}>
      <header className={styles.header}>
        <div className={styles.top}>
          <Title dev={dev} busy={!!jobs?.some((j) => j.status === "running")} onPress={() => location.reload()} />
          <div className={look.home}><Machine name={pcName({})} className={look.here}><Sign of="pc" /><span data-keep>{pcName({}) || "\u00a0"}</span></Machine></div>
          {jobs && <Activity jobs={jobs} acts={acts} />}
        </div>
        <Together notify={notify}>
          <Version busy={!!jobs?.some((j) => !j.pc && running(j.status))} updating={updating} onUpdating={setUpdating} />
        </Together>
        <div className={styles.tools}>
          <div className={styles.bar}>
            {jobs && may("delete") && <Trash trash={trash} pcOf={pcName} onRestore={(id) => { setLeaving((ids) => ids.filter((one) => one !== id)); return quietly("POST", `/api/jobs/${id}/restore`); }} onErase={(id) => quietly("DELETE", `/api/jobs/${id}/trash`)} onEmpty={async () => (await Promise.all([...new Set(trash.map((t) => t.pc))].map((one) => quietly("DELETE", at(one, "/api/jobs/trash/all"))))).find(Boolean) ?? ""} />}
            {may("admin") && <Pcs pcs={real} />}
            <Preferences notify={notify} waiting={waiting} />
            <Guide onTour={setTour} />
            <a className={`${styles.quiet} ${styles.bin}`} href={ISSUES} target="_blank" rel="noopener noreferrer" title="깃허브에 공개로 등록. 비밀번호나 주소가 들어가면 안 됨"><Sign of="tell" />문제 알리기</a>
          </div>
          <div className={styles.pushed}>
          {jobs && <History jobs={jobs} pcOf={several ? pcName : undefined} />}
          {may("edit") && <Add pcs={pcs.list} first={one} onPick={add} />}
          </div>
        </div>
      </header>
      {((problem && !updating) || error) && <p className={styles.alert} role="alert">{(!updating && problem) || error}</p>}
      {may("admin") && <Stay />}
      {dev && <Virtual />}
      <Tabs pcs={pcs} view={view} dev={dev} news={news} full={full} onView={(next) => morph(() => setView(next))} />
      <Pick list={pcs.list} fixed={view === "board" || view === "logs"} one={one} off={which.off} onOne={(next) => morph(() => setWhich({ one: next }))} onOff={(off) => morph(() => setWhich({ off }))} sift={siftBox} />
      {view !== "board" && view !== "logs" && view !== "files" && filterPane(siftBar)}
      {view === "board" && <Board list={pcs.list} jobs={jobs ?? []} />}

      {jobs && view === "daily" && <Daily notify={notify} list={pcs.list.filter((p) => shown(p.id))} jobs={seenJobs} pcOf={several ? pcName : undefined} label="일일 보고서" />}
      {jobs && view === "stores" && <Stores list={real.list.filter((p) => shown(p.id))} jobs={jobs} several={several} />}
      {jobs && view === "month" && <Month jobs={seenJobs} pcOf={several ? pcName : undefined} onShow={toCard} />}
      {jobs && view === "drills" && <DrillLog list={pcs.list.filter((p) => shown(p.id))} jobs={seenJobs} pcOf={several ? pcName : undefined} label="복원 훈련" />}
      {jobs && view === "files" && <Files management={fileManage} tools={fileTools} summary={fileSummary} filtering={fileFilter} filterPane={filterPane} list={pcs.list.filter((p) => shown(p.id))} jobs={seenJobs} pcOf={several ? pcName : undefined} onDrill={(job, file) => setDestination({ id: job.id, pc: job.pc ?? "", file })} label="백업 파일" />}
      {jobs && view === "disks" && <Disks management={diskManage} list={pcs.list.filter((p) => shown(p.id))} jobs={seenJobs} pcOf={several ? pcName : undefined} label="디스크 관리" />}
      {jobs && view === "stats" && <Stats list={pcs.list.filter((p) => shown(p.id))} jobs={seenJobs} pcOf={several ? pcName : undefined} label="통계" />}
      {view === "logs" && <Logs list={pcs.list} label="기록 화면" />}
      {jobs && view === "all" && <Queue jobs={jobs.filter((j) => !leaving.includes(j.id))} pcOf={several ? pcName : undefined} onAll={may("edit") ? () => { for (const job of ready) void act("POST", `/api/jobs/${job.id}/run`); } : undefined} ready={ready.length} onShow={toCard} />}
      {jobs?.length === 0 && !several && view === "all" && <p className={styles.empty}>등록된 백업 없음</p>}
      {/* PC by PC. With one there is no title over them: its name stands at the top and on every card. Those not shown stay in the page, so that open settings keep what was typed. */}
      {pcs.list.map((one) => { const mine = jobs?.filter((job) => (job.pc ?? "") === one.id) ?? [], here = view === "all" && shown(one.id) && ((!typed.trim() && only === "all") || mine.some(found)), folded = several && tucks.includes(one.id); return (
      <Fragment key={one.id}>
      {several && here && <Group pc={one} open={!folded} onFold={() => tuck(folded ? tucks.filter((id) => id !== one.id) : [...tucks, one.id])} />}
      {several && here && !folded && jobs && !mine.length && <p className={styles.empty}>등록된 백업 없음</p>}
      <Fold open={!folded}>
      <ul className={`${styles.list} ${one.online ? "" : look.away}`} inert={!one.online} hidden={!here} data-brief={brief || undefined}>
        {mine.map((job) => {
          const here = editing?.id === job.id;
          return (
            <JobCard
              key={job.id}
              job={job}
              pc={one.name}
              online={several ? one.online : undefined}
              checked={checks[job.id]}
              hint={hint?.id === job.id ? hint : undefined}
              form={here && form}
              open={here && !folding}
              short={here ? tucked : brief !== turned.includes(job.id) && hint?.id !== job.id}
              added={added.includes(job.id)}
              popping={popping === job.id}
              leaving={leaving.includes(job.id)}
              hidden={!found(job)}
              onAct={(method, what, body) => void act(method, `/api/jobs/${job.id}${what}`, body)}
              onChecked={onChecked}
              onSettings={() => show(here ? editing : job)}
              onFold={() => fold(job.id, here)}
              onNeeds={(what) => setHint({ id: job.id, text: `${job.wrong?.length ? "잘못된 설정이 있어서" : "설정에 빈칸이 있어서"} ${what} 수 없음`, draft: true })}
              onPlace={(which, at) => void openPlace(job, which, at)}
              onTell={(what) => setTelling({ what, job })}
              onRemove={() => void remove(job.id)}
            />
          );
        })}
      </ul>
      </Fold>
      </Fragment>
      ); })}
      {mistakes && (
        <Popup title="잘못된 설정" sign="settings" onClose={() => setMistakes(null)}>
          <div className={styles.stack}>
          <p><b>{mistakes.name}</b></p>
          <ul className={styles.mistakes}>{mistakes.wrong.map((one) => <li key={one}>{one}</li>)}</ul>
          <p className={styles.soft}>저장 완료. 바르게 바꾸기 전에는 백업 실행 안 됨</p>
          </div>
        </Popup>
      )}
      {destination && <Popup title={destination.file !== undefined ? "복원 훈련" : "백업 추가 완료"} sign={destination.file !== undefined ? "restore" : "cards"} onClose={() => setDestination(null)}>
        {target && <p className={styles.caption}><b>{nameOf(target)}</b>{several && <small>{`[${pcName(target)}]`}</small>}</p>}
        <div className={styles.actions}>
          <button type="button" onClick={() => setDestination(null)}>닫기</button>
          <button type="button" className={styles.primary} onClick={goToTarget}>{destination.file !== undefined ? "복원 훈련 탭으로 이동" : "백업 카드로 이동"}</button>
        </div>
      </Popup>}
      {told && telling.what === "log" && <All job={told} onClose={close} />}
      {told && telling.what === "restore" && <Restore job={told} onClose={close} />}
      {told && telling.what === "process" && <Process job={told} onClose={close} />}
    </main>
    {tour.length > 0 && <Tour key={tour.join()} names={tour} onClose={() => setTour([])} />}
    </Depots.Provider>
  );
}
