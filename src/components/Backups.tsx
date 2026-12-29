import { useCallback, useEffect, useRef, useState } from "react";
import type { JobStatus, JobType, JobView } from "@/lib/types";
import Activity from "./Activity";
import Add from "./Add";
import styles from "./Backups.module.css";
import { type Checked, CheckMark, Checkup, Faults, Todo } from "./Checkup";
import { check } from "./check";
import { bytes, time, took } from "./format";
import Garden from "./Garden";
import Icon, { Sign } from "./Icon";
import JobForm, { TYPE_NAME } from "./JobForm";
import { useLive } from "./live";
import Log from "./Log";
import { may } from "./me";
import Popup from "./Popup";
import Preferences from "./Preferences";
import Process from "./Process";
import Progress from "./Progress";
import Remove from "./Remove";
import Restore from "./Restore";
import { tori } from "./fairy";
import Title from "./Title";
import Tori from "./Tori";
import Trash from "./Trash";
import Version from "./Version";

const POP = 900; // ms, a little longer than .pop in the styles
const HINT = 8000; // ms
const LEAVE = 650; // ms, the same as .leaving in the styles
const FOLD = 300; // ms, the same as .unfold in the styles

async function call(method: string, url: string, body: unknown = {}) {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? "처리하지 못했습니다.");
  return r.json();
}

const STATUS: Record<JobStatus, { text: string; tone: string }> = {
  draft: { text: "설정 전", tone: styles.off },
  waiting: { text: "대기 중", tone: styles.running },
  queued: { text: "차례 기다림", tone: styles.running },
  running: { text: "백업 중", tone: `${styles.running} ${styles.busy}` },
  ok: { text: "성공", tone: styles.ok },
  failed: { text: "실패", tone: styles.failed },
  cancelled: { text: "취소됨", tone: styles.off },
  retry: { text: "다시 시도 예정", tone: styles.failed },
  late: { text: "밀림", tone: styles.failed },
  off: { text: "꺼짐", tone: styles.off },
  disconnected: { text: "연결 안 됨", tone: styles.failed },
  space: { text: "공간 부족", tone: styles.failed },
};

// What came of the last one, at the very top. When it stopped on the way the steps tell that, and while one runs its progress does.
function Result({ job }: { job: JobView }) {
  if (!job.detail || job.progress || job.status === "queued" || (job.stopped && job.status !== "cancelled")) return null;
  const last = job.log[0];
  const bad = STATUS[job.status].tone === styles.failed;
  return <p className={`${styles.result} ${bad ? styles.failed : ""}`} title={job.detail}>{job.detail}{last?.message === job.detail && <time dateTime={last.at}>{time(last.at)}</time>}</p>;
}

// How the backups stand, in one line right under the buttons.
function Info({ job }: { job: JobView }) {
  const info: [string, string | false | null][] = [
    ["마지막 성공", job.lastSuccess && time(job.lastSuccess)],
    ["다음 백업", job.next && time(job.next)],
    ["보관 중", job.count !== null && `${job.count}개`],
    ["용량", job.size !== null && bytes(job.size)],
    ["걸린 시간", job.durationMs !== null && took(job.durationMs)],
  ];
  return (
    <dl className={styles.info} data-keep>
      {info.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className={value ? undefined : styles.none}>{value || "아직 없음"}</dd></div>)}
    </dl>
  );
}

function Heading({ job, checked }: { job: JobView; checked?: Checked }) {
  // A wrong setting comes before how the last backup went.
  const wrong = !!checked?.problems?.length && job.status !== "running" && job.status !== "queued";
  return (
    <>
      <span className={styles.icon}>
        <Icon type={job.type} />
        {job.status === "running" && <span className={styles.ring} />}
        {(wrong || job.draft) && <span className={styles.warn} aria-hidden="true">!</span>}
      </span>
      <div className={styles.name}>
        <h2>{job.name || TYPE_NAME[job.type]}</h2>
        {job.name && job.name !== TYPE_NAME[job.type] && <p className={styles.soft}>{TYPE_NAME[job.type]}</p>}
      </div>
      {/* A draft says so with the mark on its corner. */}
      {!job.draft && <p className={`${styles.pill} ${wrong ? styles.failed : STATUS[job.status].tone}`}>{wrong ? "설정 잘못됨" : job.trying && job.status === "running" ? "시험 중" : job.status === "queued" && job.calm ? "예약됨" : STATUS[job.status].text}</p>}
      {!job.draft && <CheckMark checked={checked} />}
    </>
  );
}

// Without settings it cannot be switched on: pressing it says why.
function Switch({ job, busy, onChange, onDraft }: { job: JobView; busy: boolean; onChange: (enabled: boolean) => void; onDraft: () => void }) {
  return (
    <label className={styles.toggle}>
      <input type="checkbox" role="switch" checked={job.enabled} aria-disabled={job.draft} disabled={busy} onChange={(e) => (job.draft ? onDraft() : onChange(e.target.checked))} />
      자동 백업 {job.enabled ? "켜짐" : "꺼짐"}
    </label>
  );
}

export default function Backups() {
  const { jobs, acts, trash, notify, waiting, problem } = useLive();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<JobView | null>(null); // its form is open at the bottom of its card
  const [folding, setFolding] = useState(false); // settings on their way out: still there until folded
  const foldTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(foldTimer.current), []);

  function show(next: typeof editing) {
    clearTimeout(foldTimer.current);
    setFolding(false);
    setEditing(next);
  }
  function hide() {
    if (!editing || matchMedia("(prefers-reduced-motion: reduce)").matches) return show(null);
    clearTimeout(foldTimer.current);
    setFolding(true);
    foldTimer.current = setTimeout(() => show(null), FOLD);
  }

  const [removing, setRemoving] = useState<JobView | null>(null);
  const [showProcess, setShowProcess] = useState<JobView | null>(null);

  const [restoring, setRestoring] = useState<JobView | null>(null); // only told how

  const [updating, setUpdating] = useState(false);
  async function act(method: string, url: string, body?: unknown) {
    setError("");
    try {
      await call(method, url, body);
      return true;
    } catch (e) {
      setError((e as Error).message);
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
      const { id } = await call("POST", "/api/jobs", { type, draft: true });
      setAdded((ids) => [...ids, id]);
      setPopping(id);
      setTimeout(() => setPopping((now) => (now === id ? "" : now)), POP);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // The card leaves first, then it is removed. It comes back when that fails.
  const [leaving, setLeaving] = useState<string[]>([]);
  async function remove(id: string) {
    setRemoving(null);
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
    tori.checked(id, checked.problems ?? []);
  }, []);

  // Something was pressed on a card that still has empty settings.
  const [hint, setHint] = useState<{ id: string; text: string; draft: boolean } | null>(null);
  function needsSettings(job: JobView, what: string) {
    const text = `설정에 빈칸이 있어서 ${what} 수 없습니다. 설정을 먼저 채워 주세요.`;
    setHint({ id: job.id, text, draft: true });
    tori.hint(document.querySelector(`[id="${job.id}"] [data-settings]`));
  }
  // Shows where the backups are kept, in Windows Explorer on this PC. Google Drive is a link instead.
  async function openPlace(job: JobView) {
    if (!job.dest) return needsSettings(job, "저장 위치를 열");
    const { good, text } = await check({ value: job.dest, use: "save", open: true });
    if (!good) setHint({ id: job.id, text: text === "폴더가 아직 없습니다." ? "저장 위치가 아직 없습니다. 첫 백업 때 만들어집니다." : `저장 위치를 열지 못했습니다. ${text}`, draft: false });
  }
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), HINT);
    return () => clearTimeout(timer);
  }, [hint]);

  // For the trash, which shows what went wrong itself.
  const quietly = (method: string, url: string) => call(method, url).then(() => "", (e: Error) => e.message);

  const there = !!jobs?.some((j) => j.id === popping);
  useEffect(() => {
    if (there) document.getElementById(popping)?.scrollIntoView({ block: "center" });
  }, [there, popping]);

  const running = (status?: JobStatus) => status === "running" || status === "queued";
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
        await call("PUT", `/api/jobs/${editing.id}`, values);
        hide();
      }}
    />
  );

  return (
    <>
    <main className={styles.main}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <div>
            <Title />
            <Version busy={!!jobs?.some((j) => running(j.status))} updating={updating} onUpdating={setUpdating} />
          </div>
          <div>
            {jobs && may("delete") && <Trash trash={trash} onRestore={(id) => { setLeaving((ids) => ids.filter((one) => one !== id)); return quietly("POST", `/api/jobs/${id}/restore`); }} onErase={(id) => quietly("DELETE", `/api/jobs/${id}/trash`)} />}
            <Preferences notify={notify} waiting={waiting} />
          </div>
        </div>
        {jobs && <Activity jobs={jobs} acts={acts} />}
        {may("edit") && <Add onPick={add} />}
      </header>
      {((problem && !updating) || error) && <p className={styles.alert} role="alert">{(!updating && problem) || error}</p>}
      {jobs?.length === 0 && <p className={styles.empty}>등록된 백업이 없습니다. + 추가를 눌러 등록하세요.</p>}
      <ul className={styles.list}>
        {jobs?.map((job) => {
          const busy = running(job.status);
          const bad = !busy && !!checks[job.id]?.problems?.length;
          const card = `${styles.job} ${bad ? styles.wrong : job.draft ? styles.unset : ""} ${popping === job.id ? styles.pop : ""} ${leaving.includes(job.id) ? styles.leaving : ""}`;
          const url = `/api/jobs/${job.id}`;
          const cancel = job.cancel && may("edit") && <button disabled={job.cancel === "going"} onClick={() => act("POST", `${url}/cancel`)}><Sign of="stop" />{job.cancel === "going" ? "취소하는 중" : "취소"}</button>;
          const here = editing?.id === job.id;
          const open = here && !folding;
          const remover = may("delete") && <button className={`${styles.quiet} ${styles.remove}`} disabled={busy} onClick={() => setRemoving(job)}>삭제</button>;
          const place = job.drive?.folder.startsWith("https://")
            ? <a href={job.drive.folder} target="_blank" rel="noopener noreferrer"><Sign of="open" />구글 드라이브 열기</a>
            : may("edit") && <button type="button" aria-disabled={!job.dest} onClick={() => openPlace(job)}><Sign of="open" />{job.drive ? "구글 드라이브 열기" : "저장 위치 열기"}</button>;
          return (
            <li key={job.id} id={job.id} className={card} inert={leaving.includes(job.id)}>
              <div className={styles.badges}>
                {added.includes(job.id) && <span className={styles.new}>NEW</span>}
                {bad ? <span className={`${styles.new} ${styles.bad}`}>BAD</span> : job.draft && <span className={`${styles.new} ${styles.need}`}>설정 필요</span>}
              </div>
              {!(job.status === "disconnected" && checks[job.id]?.problems?.length) && <Result job={job} />}
              {may("edit") && <Checkup job={job} busy={busy} onChecked={onChecked} />}
              <div className={styles.title}>
                <Heading job={job} checked={checks[job.id]} />
                <div className={styles.corner}>
                  <Switch job={job} busy={busy || !may("edit")} onChange={(enabled) => act("PUT", url, { enabled })} onDraft={() => needsSettings(job, "자동 백업을 켤")} />
                  {cancel}
                  {may("edit") && <button disabled={busy} aria-disabled={job.draft} onClick={() => (job.draft ? needsSettings(job, "백업할") : act("POST", `${url}/run`))}><Sign of="run" />지금 백업</button>}
                  {may("edit") && <button disabled={busy} aria-disabled={job.draft} title="저장하지 않고 단계마다 잘 되는지만 확인합니다" onClick={() => (job.draft ? needsSettings(job, "시험할") : act("POST", `${url}/try`))}><Sign of="try" />시험 백업</button>}
                  <button onClick={() => setShowProcess(job)}><Sign of="steps" />백업 프로세스</button>
                  {place}
                  {may("edit") && <button data-settings disabled={busy && !open} aria-expanded={open} className={hint?.id === job.id && hint.draft && !open ? styles.point : undefined} onClick={() => (open ? hide() : show(here ? editing : job))}><Sign of="settings" />설정</button>}
                </div>
              </div>
              <Info job={job} />
              {hint?.id === job.id && (!hint.draft || (job.draft && !open)) && <p className={styles.hint} role="status">{hint.text}</p>}
              {bad && <Faults problems={checks[job.id].problems!} onOpen={open ? undefined : () => show(job)} />}
              <Progress job={job} />
              {job.draft && !job.log.length ? <Todo job={job} onOpen={open || !may("edit") ? undefined : () => show(job)}>{remover}</Todo> : <Log job={job}><button type="button" aria-haspopup="dialog" onClick={() => setRestoring(job)}><Sign of="restore" />되살리는 방법</button>{remover}</Log>}
              {here && <div className={`${styles.unfold} ${open ? "" : styles.fold}`} inert={!open}><div><div className={styles.settings}>{form}</div></div></div>}
              <Garden job={job.id} />
            </li>
          );
        })}
      </ul>
      {removing && <Remove name={removing.name || TYPE_NAME[removing.type]} onClose={() => setRemoving(null)} onRemove={() => remove(removing.id)} />}
      {restoring && <Popup labelledBy="restore-title" onClose={() => setRestoring(null)}><Restore job={restoring} onClose={() => setRestoring(null)} /></Popup>}
      {showProcess && <Popup labelledBy="process-title" onClose={() => setShowProcess(null)}><Process job={showProcess} onClose={() => setShowProcess(null)} /></Popup>}
    </main>
    {jobs && <Tori jobs={jobs} problem={updating ? "" : problem} />}
    </>
  );
}
