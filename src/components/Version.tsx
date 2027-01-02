import { pollAfter } from "./poll";
import { useClock } from "./visible-clock";
import { useEffect, useRef, useState } from "react";
import { FIXED } from "@/lib/fixed";
import type { JobView, UpdateView, VersionView } from "@/lib/types";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { buttonState, statusProps } from "./explain";
import { estimates, percentOf } from "./Going";
import { nameOf } from "./kinds";
import { may, me } from "./me";
import look from "./Version.module.css";

// Developer mode asks often only for a while after the page was opened, which an update does too, or after the mode was switched on.
let since = Date.now();
export const PACE = "backup-version-pace"; // developer mode was switched on or off
const LONG = 10 * 60 * 1000; // an update that takes longer went wrong

async function ask(now = false): Promise<VersionView | null> {
  try {
    const r = await fetch(`/api/version${now ? "?now=1" : ""}`);
    return r.ok ? await r.json() : null;
  } catch {
    return null; // not running, or being updated
  }
}

// What an update waits for on this PC. What only waits for its turn goes on after the update.
type Wait = { id: string; what: string; name: string; share?: number };
const waitsOf = (jobs: JobView[], at: number) => jobs.flatMap((job): Wait[] => {
  const { drilling, copying } = job, name = nameOf(job), one = (what: string, share: number) => ({ id: `${what} ${job.id}`, what, name, share });
  return [
    ...(job.status === "running" ? [one(job.trying ? "백업 테스트 중" : "백업 중", percentOf(job, at))] : []),
    ...(drilling ? [one("복원 테스트 중", Math.floor(drilling.share * 100))] : []),
    ...(copying && !copying.ended ? [one(copying.kind === "move" ? "파일 이동 중" : "파일 복사 중", Math.floor(copying.share * 100))] : []),
  ];
});

// The version, and in its place a button when the repository has a newer one. Nothing is taken without the button.
// While something runs on this PC a press books the update; another one calls that off.
export default function Version({ jobs, pc, update: told, updating, onUpdating }: { jobs: JobView[]; pc: string; update: UpdateView; updating: boolean; onUpdating: (on: boolean) => void }) {
  // A response can reach this page before the live announcement, or after it.
  const [receipt, setReceipt] = useState<{ before: UpdateView; reserved: boolean }>();
  const { reserve, going } = told;
  const booked = !going && (receipt?.before === told ? receipt.reserved : !!reserve);
  const [open, setOpen] = useState(0); // what is said over the button
  const frame = useRef<HTMLDivElement>(null), started = useRef(0);
  const waits = waitsOf(jobs, useClock(frame, !!open && jobs.some(estimates), (t) => jobs.filter(estimates).map((j) => percentOf(j, t)).join()));
  for (const [what, ids] of [["백업 파일 삭제 중", told.removing], ["서비스 중지 상태", told.stopped]] as const) {
    for (const id of ids ?? []) {
      const job = jobs.find((j) => j.id === id);
      waits.push({ id: what + id, what, name: job ? nameOf(job) : "" });
    }
  }
  const [seen, setSeen] = useState<VersionView | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (updating && started.current) return;
    let turn = 0, every: number = FIXED.version;
    let timer: (() => void) | undefined;
    // Looks, and then again after a while. Only the newest round goes on.
    const look = async () => {
      const mine = ++turn;
      timer?.();
      if (document.hidden) { timer = pollAfter(look, 0); return; }
      const v = await ask();
      if (mine !== turn) return;
      if (v && started.current && v.started !== started.current) return location.reload(); // another page updated it, or a booked one began
      if (v) { started.current = v.started; setSeen(v); every = v.every ?? every; }
      timer = pollAfter(look, Date.now() - since < FIXED.versionDevFor ? every : FIXED.version);
    };
    const again = () => { since = Date.now(); void look(); };
    void look();
    window.addEventListener(PACE, again);
    return () => { turn++; timer?.(); window.removeEventListener(PACE, again); };
  }, [updating, booked]);
  // It was begun from another page, or by itself. Once it is no longer under way the program is a new one, or it did not come to it.
  // Until the program has said which, what was seen of the old one does not count and the wheel goes on.
  const under = useRef(false);
  useEffect(() => {
    if (going) { under.current = true; onUpdating(true); return; }
    if (!under.current) return;
    let over = false, timer: (() => void) | undefined;
    const settle = async () => {
      const v = await ask();
      if (over) return;
      if (!v) { timer = pollAfter(settle, 1000); return; }
      if (started.current && v.started !== started.current) return location.reload();
      under.current = false;
      started.current = v.started;
      setSeen(v);
      onUpdating(false);
    };
    void settle();
    return () => { over = true; timer?.(); };
  }, [going, onUpdating]);

  // The program is back once it reports another start than before.
  useEffect(() => {
    if (!updating || !seen) return;
    const began = Date.now();
    const stop = pollAfter(async () => {
      const v = await ask();
      if (v && v.started !== seen.started) return location.reload();
      if (Date.now() - began < LONG) return;
      stop();
      setNote("프로그램이 다시 켜지지 않음. 켜 둔 PC의 프로그램 창 확인 필요");
    }, 2000, true);
    return stop;
  }, [updating, seen]);

  useEffect(() => {
    if (!note || updating) return;
    const timer = setTimeout(() => setNote(""), 7000);
    return () => clearTimeout(timer);
  }, [note, updating]);

  const active = going || updating;
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const other = going && told.by && told.by !== me.name;
  const blocked = active ? other ? "다른 회원이 버전업 중" : "버전업 중"
    : told.offline ? "PC 연결 끊김" : !may("admin") ? "권한 없음" : booked ? "" : told.blocked || "";
  const reason = failure || blocked;
  const show = () => setOpen((n) => n + 1);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setOpen(0), 2300);
    return () => clearTimeout(timer);
  }, [open]);

  async function press() {
    setFailure("");
    if (blocked || pending) return show();
    setPending(true);
    if (!booked && waits.length) show();
    const r = await fetch("/api/version", { method: booked ? "DELETE" : "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
    const reply = await r?.json().catch(() => null);
    setPending(false);
    if (!r?.ok || !reply?.ok) {
      setFailure(reply?.error || reply?.message || "프로그램에 연결할 수 없음");
      return show();
    }
    setReceipt({ before: told, reserved: !!reply.reserved });
    if (reply.reserved) return show();
    setOpen(0);
    if (!booked) onUpdating(true);
  }

  async function checkNow() {
    setNote("확인 중");
    const v = await ask(true);
    if (v) setSeen(v);
    setNote(!v ? "프로그램에 연결할 수 없음" : v.error || (v.behind ? "" : "방금 확인함"));
  }

  if (!seen && !active && !booked) return null; // not known yet
  const rows: Wait[] = reason || !waits.length ? [{ id: "status", what: reason || (booked ? "버전업 예약됨" : "확인 중"), name: "" }] : waits;
  const state = blocked || (booked ? "버전업 예약됨" : waits[0]?.what || (pending && "확인 중"));
  const said = note || (booked ? "" : seen?.failed); // why the repository could not be asked is told when the version is pressed
  return (
    <div ref={frame} className={styles.version}>
      {/* While it is updated the button stays as it is, only with a wheel on it, so that nothing around it moves. */}
      {active || booked || !seen || seen.behind > 0
          ? <button className={active ? styles.turning : booked ? undefined : styles.newer}
            {...statusProps(state, other || (!active && (blocked || (!booked && waits.length))) ? "unavailable" : "busy")}
            aria-label={active ? "버전업 중" : undefined} aria-expanded={!!open}
            title={active ? undefined : booked ? "예약 취소" : seen?.commits.join("\n")} onClick={press}>
            <span className={look.both}>
              <span data-now={!booked}>버전업 ({seen?.behind ?? "?"})</span>
              <span data-now={booked}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.500" /><path d="M12 7.500V12l3 2" /></svg>버전업 예약됨</span>
            </span>
          </button>
          : <button className={`${styles.quiet} ${styles.chip}`} title="새 버전 확인" {...buttonState(note === "확인 중" && note, "busy")} onClick={checkNow}>{seen.number ? <span data-keep>{`v${seen.number}`}</span> : <span>버전 모름</span>}<span className={seen.error ? styles.off : styles.ok}>{seen.error ? "오류" : "최신"}</span></button>}
      {!!open && <Bubble key={open} frame={frame} onClose={() => setOpen(0)}>
        <div className={look.says}>
          <b>지금 버전업 못 함</b>
          <ul>{rows.slice(0, 2).map(({ id, what, name, share }) => <li key={id}>
            <span>{what}</span>{name && <b>{name}</b>}{pc && <bdi>[{pc}]</bdi>}{share !== undefined && <em>{share}%</em>}
          </li>)}</ul>
          {rows.length > 2 && <p>{`외 ${rows.length - 2}개`}</p>}
          {booked && !active && waits.length > 0 && <p><span>버전업 예약됨</span> (<span>모두 끝나면 시작</span>)</p>}
        </div>
      </Bubble>}
      {(updating ? note : said) && <p className={styles.note} role="status">{updating ? note : said}</p>}
    </div>
  );
}
