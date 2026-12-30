import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileSource, JobStatus, JobType, JobView } from "@/lib/types";
import Activity from "./Activity";
import Add from "./Add";
import { ask, Unreachable } from "./ask";
import { placesOf } from "@/lib/places";
import styles from "./Backups.module.css";
import CardList from "./CardList";
import { check } from "./check";
import { type Checked, Checks } from "./Checkup";
import { Depots, StorePcs } from "./depots";
import Disks from "./Disks";
import DrillLog from "./DrillLog";
import DrillWindow from "./DrillWindow";
import Guide from "./Guide";
import { Sign } from "./Icon";
import JobCard, { type Telling } from "./JobCard";
import JobForm from "./JobForm";
import { useFolds } from "./folds";
import { Live } from "./keep";
import { finds, isA, ONLY, type Only } from "./list-only";
import ListBar from "./ListBar";
import { nameOf } from "./kinds";
import { useFull, useNews } from "./news";
import TransferToast from "./TransferToast";
import { useLive } from "./live";
import { All, History } from "./Log";
import Logs from "./Logs";
import Machine from "./Machine";
import { at, may, visit } from "./me";
import Pcs, { canView, Pick, Tabs, useView, useWhich } from "./Pcs";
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
const SCHEDULE = "backup-schedule-visible";
const AWAY = "backup-list-folded"; // the PCs whose cards are folded away
const ISSUES = "https://github.com/openlabsoft/backup-dashboard/issues/new";
const HINT = 8000; // ms
const LEAVE = 650; // ms, the same as .leaving in the styles
const UNFOLD = TIME + 120, FOLD = TIME + 120; // ms, a little longer than the settings take to open and close

const saved = <T,>(key: string, read: (text: string) => T, or: T): T => { try { const text = localStorage.getItem(key); return text === null ? or : read(text); } catch { return or; } };
const keep = (key: string, text: string) => { try { localStorage.setItem(key, text); } catch { /* until the page closes */ } };

const isRunning = (status?: JobStatus) => status === "running" || status === "queued";

export default function Backups() {
  const { pcs: real, jobs: known, depots: stores, acts, trash, notify, waiting, update, problem } = useLive();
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
  const byId = useMemo(() => new Map(list.map((p) => [p.id, p])), [list]);
  const one = which.one !== null && byId.has(which.one) ? which.one : null; // null: all of them
  const off = useMemo(() => new Set(which.off), [which.off]);
  const shown = useCallback((id = "") => !several || (one === null ? !off.has(id) : id === one), [several, one, off]);
  const pcName = useCallback((of: { pc?: string }) => byId.get(of.pc ?? "")?.name ?? "", [byId]);
  const shownPcs = useMemo(() => list.filter((p) => shown(p.id)), [list, shown]);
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
  const { defaultOpen, isOpen, setOne, setAll } = useFolds("cards");
  const [telling, setTelling] = useState<{ what: Telling; job: JobView } | null>(null); // the popup of a card
  const [checks, setChecks] = useState<Record<string, Checked>>({});
  // Which cards of the list are looked for. They do not jump while one looks: one that has turned into something else stays until something else is looked for.
  const wrongOne = useCallback((id: string) => !!checks[id]?.problems?.length, [checks]);
  const [sifting, setSifting] = useState(false); // whether what looks for them is shown; without it nothing is looked for
  const [scheduled, setScheduled] = useState(() => saved(SCHEDULE, (value) => value === "yes", false));
  const siftTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(siftTimer.current), []);
  const [typed, setTyped] = useState("");
  const [only, setOnly] = useState<Only>("all");
  const [met, setMet] = useState(() => new Set<string>());
  const newly = only === "all" ? [] : (jobs ?? []).filter((j) => isA(j, only, wrongOne(j.id)) && !met.has(j.id));
  if (newly.length) setMet(new Set([...met, ...newly.map((j) => j.id)]));
  const [tucks, setTucks] = useState<string[]>(() => saved(AWAY, (text) => JSON.parse(text) as string[], []));
  const tuck = (next: string[]) => { setTucks(next); keep(AWAY, JSON.stringify(next)); };
  const found = useCallback((job: JobView) => finds(job, typed, pcName(job)) && (only === "all" || met.has(job.id) || isA(job, only, wrongOne(job.id))), [typed, pcName, only, met, wrongOne]);
  const sift = (next: Only) => { setMet(new Set()); setOnly(next); };

  // Lets a card be one line, or all of it again. Open settings go out of sight with it and stay as they are.
  const fold = (id: string, here: boolean) => {
    setHint(null);
    if (here) setTucked(!tucked);
    setOne(id, here ? tucked : hint?.id !== id && !isOpen(id));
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

  const adding = useRef<() => void>(null);
  const [added, setAdded] = useState<string[]>([]); // marked as new until the page is left
  const [popping, setPopping] = useState(""); // the one that is just appearing

  const [notice, setNotice] = useState<{ id: string; file?: string; source?: FileSource } | null>(null);
  const target = notice && jobs?.find((job) => job.id === notice.id);

  // Added without settings: they are filled in from the settings button of the card. A new card goes to the end of the list, which can be out of sight.
  async function add(type: JobType, onto: string) {
    setError("");
    try {
      const { id } = await ask<{ id: string }>(at(onto, "/api/jobs"), "POST", { type, draft: true });
      setAdded((ids) => [...ids, id]);
      if (view === "all") showNew(id, onto);
      else setNotice({ id });
    } catch (e) {
      wrong(e);
    }
  }

  function showNew(id: string, pc: string) {
    show(null);
    setTyped("");
    sift("all");
    if (!shown(pc)) setWhich({ one: null, off: which.off.filter((one) => one !== pc) });
    if (tucks.includes(pc)) tuck(tucks.filter((one) => one !== pc));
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

  const onChecked = useCallback((all: Record<string, Checked>) => setChecks((had) => ({ ...had, ...all })), []);

  const [hint, setHint] = useState<{ id: string; text: string } | null>(null);
  // Shows a folder of a backup in a window on this PC.
  async function openPlace(job: JobView, which: Place, at: string) {
    const folder = { save: at, source: at, store: at, temp: job.tempDir ?? "" }[which];
    const { good, text } = await check({ value: folder, use: which === "source" ? "folder" : "save", open: true, job: job.id });
    if (!good) setHint({ id: job.id, text: which === "save" && text === "폴더 없음" ? "저장 위치는 첫 백업 때 자동 생성" : which === "store" && text === "폴더 없음" ? "복사 저장소 폴더는 처음 복사할 때 자동 생성" : `폴더를 열지 못함. ${text}` });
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

  const told = telling && (jobs?.find((j) => j.id === telling.job.id) ?? (telling.what === "log" ? undefined : telling.job)); // as it is now
  const close = () => setTelling(null);
  // What can be backed up right now, on every PC that is there.
  const ready = useMemo(() => jobs?.filter((j) => !j.draft && !isRunning(j.status) && !leaving.includes(j.id) && byId.get(j.pc ?? "")?.online) ?? [], [jobs, leaving, byId]);
  // For the tabs that tell of the backups in another way.
  const stayed = useMemo(() => (leaving.length ? jobs?.filter((j) => !leaving.includes(j.id)) : jobs) ?? [], [jobs, leaving]);
  const seenJobs = useMemo(() => stayed.filter((j) => shown(j.pc)), [stayed, shown]);

  const news = useNews({ list: pcs.list, jobs, acts, view }), full = useFull(shownPcs, seenJobs);
  const counts = useMemo(() => {
    const listed = seenJobs.filter((j) => finds(j, typed, pcName(j)));
    return Object.fromEntries(ONLY.map(([id]) => [id, listed.filter((j) => isA(j, id, wrongOne(j.id))).length])) as Record<Only, number>;
  }, [seenJobs, typed, pcName, wrongOne]);
  const sections = useMemo(() => {
    if (!jobs) return [];
    const on = Map.groupBy(jobs, (job) => job.pc ?? ""), all = !typed.trim() && only === "all";
    return list.map((pc) => { const mine = on.get(pc.id) ?? []; return { pc, jobs: mine, here: view === "all" && shown(pc.id) && (all || mine.some(found)), folded: several && tucks.includes(pc.id) }; });
  }, [list, jobs, typed, only, view, shown, found, several, tucks]);
  const isShort = useCallback((job: JobView) => (editing?.id === job.id ? tucked : !isOpen(job.id) && hint?.id !== job.id), [editing, tucked, isOpen, hint]);
  const brief = useMemo(() => {
    if (view !== "all") return !defaultOpen;
    let empty = true;
    for (const job of seenJobs) {
      if (!found(job)) continue;
      if (!isShort(job)) return false;
      empty = false;
    }
    return empty ? !defaultOpen : true;
  }, [view, defaultOpen, seenJobs, found, isShort]);
  const isOnline = useCallback((job: JobView) => !several || !!byId.get(job.pc ?? "")?.online, [several, byId]);
  const stays = [editing?.id ?? "", popping, ...leaving].filter(Boolean);
  const editingNow = jobs?.find((j) => j.id === editing?.id);
  const form = editing && (
    <Live.Provider value={editingNow}>
    <JobForm
      key={editing.id}
      job={editing}
      live={editingNow}
      lender={[...(jobs ?? []).filter((j) => j.id !== editing.id && j.pc === editing.pc), ...(depots[editing.pc ?? ""] ?? [])].filter((j) => j.drive?.hasSecret).sort((a, b) => Number(b.drive!.connection === "ok") - Number(a.drive!.connection === "ok"))[0]?.drive}
      connections={Object.fromEntries(placesOf(editingNow ?? editing).map((p) => [p.id, p.drive?.connection]))}
      later={editingNow?.status === "running" && !editingNow.trying}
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
  const [fileBar, setFileBar] = useState<HTMLDivElement | null>(null);
  const [diskManage, setDiskManage] = useState(false);
  const siftBox = view === "disks" ? <Sift management={{ on: diskManage, onChange: setDiskManage, disks: true }} /> : view === "files"
    ? <Sift on={fileFilter} onChange={setFileFilter} summary={{ on: fileSummary, onChange: setFileSummary }} management={{ on: fileManage, onChange: setFileManage }} barRef={setFileBar} />
    : view === "all" && !!jobs?.length && <Sift on={sifting} brief={!defaultOpen} onBrief={() => { setAll(!defaultOpen); setHint(null); if (editing) setTucked(defaultOpen); }} onChange={setLooking} schedule={{ on: scheduled, onChange: (on) => { setScheduled(on); keep(SCHEDULE, on ? "yes" : "no"); } }} onAdd={may("edit") ? () => adding.current?.() : undefined} />
    || view === "all" && jobs?.length === 0 && may("edit") && <Sift onAdd={() => adding.current?.()} />;
  const siftOpen = view === "files" ? fileFilter : sifting && view === "all" && !!jobs?.length;
  const filterPane = (bar: React.ReactNode) => <Fold open={siftOpen} lazy><div className={look.pane}>{bar}</div></Fold>;
  const siftBar = <ListBar typed={typed} only={only} counts={counts} onType={setTyped} onOnly={(next) => morph(() => sift(next))} />;

  return (
    <StorePcs.Provider value={list}><Depots.Provider value={depots}>
    <TransferToast />
    <main className={styles.main}>
      <header className={styles.header}>
        <div className={styles.top}>
          <Title dev={dev} busy={!!jobs?.some((j) => j.status === "running")} onPress={() => location.reload()} />
          <div className={look.home}><Machine name={pcName({})} className={look.here}><Sign of="pc" /><span data-keep>{pcName({}) || "\u00a0"}</span></Machine></div>
          {jobs && <Activity jobs={jobs} acts={acts} pcName={pcName} />}
        </div>
        <Together notify={notify}>
          <Version jobs={known?.filter((j) => !j.pc) ?? []} pc={real.list[0]?.name ?? ""} update={update} updating={updating} onUpdating={setUpdating} />
        </Together>
        <div className={styles.tools}>
          <div className={styles.bar}>
            {jobs && may("delete") && <Trash trash={trash} pcOf={pcName} onRestore={(id) => { setLeaving((ids) => ids.filter((one) => one !== id)); return quietly("POST", `/api/jobs/${id}/restore`); }} onErase={(id) => quietly("DELETE", `/api/jobs/${id}/trash`)} onEmpty={async () => (await Promise.all([...new Set(trash.map((t) => t.pc))].map((one) => quietly("DELETE", at(one, "/api/jobs/trash/all"))))).find(Boolean) ?? ""} />}
            <Preferences notify={notify} waiting={waiting} />
            <Guide onTour={setTour} />
            <a className={`${styles.quiet} ${styles.bin}`} href={ISSUES} target="_blank" rel="noopener noreferrer" title="깃허브에 공개로 등록. 비밀번호나 주소가 들어가면 안 됨"><Sign of="tell" />문제 알리기</a>
          </div>
          <div className={styles.pushed}>
          {jobs && <History jobs={jobs} pcOf={several ? pcName : undefined} />}
          {may("edit") && <Add pcs={pcs.list} first={one} opener={adding} onPick={add} />}
          </div>
        </div>
      </header>
      {((problem && !updating) || error) && <p className={styles.alert} role="alert">{(!updating && problem) || error}</p>}
      {may("admin") && <Stay />}
      {dev && <Virtual />}
      <Tabs pcs={pcs} view={view} dev={dev} news={news} full={full} onView={(next) => morph(() => setView(next))} />
      <Pick list={pcs.list} fixed={view === "logs" || view === "connections"} one={one} off={which.off} onOne={(next) => morph(() => setWhich({ one: next }))} onOff={(off) => setWhich({ off })} sift={siftBox} />
      {view !== "logs" && view !== "files" && view !== "connections" && filterPane(siftBar)}
      {view === "connections" && <Pcs pcs={pcs} />}

      {jobs && view === "stores" && <Stores list={real.list.filter((p) => shown(p.id))} jobs={jobs} several={several} />}
      {jobs && view === "month" && <Month jobs={seenJobs} pcOf={several ? pcName : undefined} />}
      {jobs && view === "drills" && <DrillLog list={shownPcs} jobs={seenJobs} pcOf={several ? pcName : undefined} label="복원 테스트" />}
      {jobs && view === "files" && <Files management={fileManage} bar={fileBar} summary={fileSummary} filtering={fileFilter} filterPane={filterPane} list={shownPcs} jobs={seenJobs} pcOf={several ? pcName : undefined} onDrill={(job, file, source) => setNotice({ id: job.id, file, source })} label="백업 파일" />}
      {jobs && view === "disks" && <Disks management={diskManage} list={shownPcs} jobs={seenJobs} pcOf={several ? pcName : undefined} label="디스크 관리" />}
      {jobs && view === "stats" && <Stats list={shownPcs} jobs={seenJobs} pcOf={several ? pcName : undefined} label="통계" />}
      {view === "logs" && <Logs list={pcs.list} label="기록 화면" />}
      {jobs && view === "all" && <Fold open={scheduled}><Queue jobs={stayed} pcOf={several ? pcName : undefined} onAll={may("edit") ? () => { for (const job of ready) void act("POST", `/api/jobs/${job.id}/run`); } : undefined} ready={ready.length} /></Fold>}
      {jobs?.length === 0 && !several && view === "all" && <p className={styles.empty}>등록된 백업 없음</p>}
      {/* PC by PC. With one there is no title over them: its name stands at the top and on every card. Those that are not shown are not in the page, but open settings always are and keep what was typed. */}
      {jobs && may("edit") && <Checks jobs={jobs} online={isOnline} onChecked={onChecked} />}
      <CardList sections={sections} several={several} brief={brief} isFound={found} isShort={isShort} stays={stays} onTuck={(id, folded) => tuck(folded ? [...tucks, id] : tucks.filter((one) => one !== id))} card={(job, pc, isFound) => {
        const here = editing?.id === job.id;
        return (
          <JobCard
            key={job.id}
            job={job}
            pc={pc.name}
            online={several ? pc.online : undefined}
            checked={checks[job.id]}
            hint={hint?.id === job.id ? hint.text : undefined}
            form={here && form}
            open={here && !folding}
            short={isShort(job)}
            added={added.includes(job.id)}
            popping={popping === job.id}
            leaving={leaving.includes(job.id)}
            hidden={!isFound}
            onAct={(method, what, body) => void act(method, `/api/jobs/${job.id}${what}`, body)}
            onChecked={onChecked}
            onSettings={() => show(here ? editing : job)}
            onFold={() => fold(job.id, here)}
            onPlace={(which, at) => void openPlace(job, which, at)}
            onTell={(what) => setTelling({ what, job })}
            onRemove={() => void remove(job.id)}
          />
        );
      }} />
      {mistakes && (
        <Popup title="잘못된 설정" sign="settings" onClose={() => setMistakes(null)}>
          <div className={styles.stack}>
          <p><b>{mistakes.name}</b></p>
          <ul className={styles.mistakes}>{mistakes.wrong.map((one) => <li key={one}>{one}</li>)}</ul>
          <p className={styles.soft}>설정 오류 (백업 불가)</p>
          </div>
        </Popup>
      )}
      {notice && notice.file === undefined && <Popup title="백업 추가 완료" sign="cards" onClose={() => setNotice(null)}>
        {target && <p className={styles.caption}><b>{nameOf(target)}</b>{several && <small>{`[${pcName(target)}]`}</small>}</p>}
        <div className={styles.actions}><button type="button" onClick={() => setNotice(null)}>닫기</button></div>
      </Popup>}
      {notice?.file !== undefined && target && <DrillWindow job={target} list={pcs.list.filter((p) => p.id === (target.pc ?? ""))} pcOf={several ? pcName : undefined} file={notice.file} source={notice.source} onWrong={wrong} onClose={() => setNotice(null)} />}
      {told && telling.what === "log" && <All job={told} onClose={close} />}
      {told && telling.what === "restore" && <Restore job={told} onClose={close} />}
      {told && telling.what === "process" && <Process job={told} onClose={close} />}
    </main>
    {tour.length > 0 && <Tour key={tour.join()} names={tour} scheduled={scheduled} onClose={() => setTour([])} />}
    </Depots.Provider></StorePcs.Provider>
  );
}
