import { useEffect, useRef, useState } from "react";
import { FIXED } from "@/lib/fixed";
import type { JobView, UpdateView, VersionView } from "@/lib/types";
import styles from "./Backups.module.css";
import Bubble from "./Bubble";
import { buttonState } from "./explain";
import { percentOf, useClock } from "./Going";
import { nameOf } from "./kinds";
import { may } from "./me";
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
type Wait = { id: string; what: string; name: string; share: number };
const waitsOf = (jobs: JobView[], at: number) => jobs.flatMap((job): Wait[] => {
  const { drilling, copying } = job, name = nameOf(job), one = (what: string, share: number) => ({ id: `${what} ${job.id}`, what, name, share });
  return [
    ...(job.status === "running" ? [one(job.trying ? "백업 테스트 중" : "백업 중", percentOf(job, at))] : []),
    ...(drilling ? [one("복원 훈련 중", Math.floor(drilling.share * 100))] : []),
    ...(copying && !copying.ended ? [one(copying.kind === "move" ? "파일 이동 중" : "파일 복사 중", Math.floor(copying.share * 100))] : []),
  ];
});

// The version, and in its place a button when the repository has a newer one. Nothing is taken without the button.
// While something runs on this PC the button has a dot, and a press books the update; another one calls that off.
export default function Version({ jobs, pc, update: told, updating, onUpdating }: { jobs: JobView[]; pc: string; update: UpdateView; updating: boolean; onUpdating: (on: boolean) => void }) {
  const { reserve, going } = told, booked = !!reserve && !going;
  const [open, setOpen] = useState(false); // what is said over the button
  const frame = useRef<HTMLDivElement>(null), started = useRef(0);
  const waits = waitsOf(jobs, useClock(open));
  const [seen, setSeen] = useState<VersionView | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (updating) return;
    let turn = 0, every: number = FIXED.version;
    let timer: ReturnType<typeof setTimeout>;
    // Looks, and then again after a while. Only the newest round goes on.
    const look = async () => {
      const mine = ++turn;
      clearTimeout(timer);
      const v = await ask();
      if (mine !== turn) return;
      if (v && started.current && v.started !== started.current) return location.reload(); // another page updated it, or a booked one began
      if (v) { started.current = v.started; setSeen(v); every = v.every ?? every; }
      timer = setTimeout(look, Date.now() - since < FIXED.versionDevFor ? every : FIXED.version);
    };
    const again = () => { since = Date.now(); void look(); };
    void look();
    window.addEventListener(PACE, again);
    return () => { turn++; clearTimeout(timer); window.removeEventListener(PACE, again); };
  }, [updating, booked]);
  // It was begun from another page, or by itself, or it did not come to it.
  const under = useRef(false);
  useEffect(() => {
    if (going !== under.current) onUpdating(going);
    under.current = going;
  }, [going, onUpdating]);

  // The program is back once it reports another start than before.
  useEffect(() => {
    if (!updating || !seen) return;
    const began = Date.now();
    const timer = setInterval(async () => {
      const v = await ask();
      if (v && v.started !== seen.started) return location.reload();
      if (Date.now() - began < LONG) return;
      clearInterval(timer);
      setNote("프로그램이 다시 켜지지 않음. 켜 둔 PC의 프로그램 창 확인 필요");
    }, 2000);
    return () => clearInterval(timer);
  }, [updating, seen]);

  useEffect(() => {
    if (!note || updating) return;
    const timer = setTimeout(() => setNote(""), 7000);
    return () => clearTimeout(timer);
  }, [note, updating]);

  const send = (method: string) => fetch("/api/version", { method, headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
  async function press() {
    setNote("");
    if (!booked && !waits.length) onUpdating(true);
    const r = await send(booked ? "DELETE" : "POST"), said = r?.ok ? await r.json().catch(() => null) as { reserved?: boolean } | null : null;
    setOpen(!!said?.reserved);
    if (r?.ok) return booked || said?.reserved ? onUpdating(false) : onUpdating(true);
    onUpdating(false);
    setNote((await r?.json().catch(() => null))?.error ?? "프로그램에 연결할 수 없음");
  }

  async function checkNow() {
    setNote("확인 중");
    const v = await ask(true);
    if (v) setSeen(v);
    setNote(!v ? "프로그램에 연결할 수 없음" : v.error || (v.behind ? "" : "방금 확인함"));
  }

  if (!seen) return null;
  const said = note || (booked ? "" : seen.failed); // why the repository could not be asked is told when the version is pressed
  return (
    <div ref={frame} className={styles.version}>
      {/* While it is updated the button stays as it is, only with a wheel on it, so that nothing around it moves. */}
      {updating || ((seen.behind > 0 || booked) && may("admin"))
          ? <button className={updating ? styles.turning : booked ? look.booked : styles.newer} {...buttonState(updating && "버전업 중", "busy")} data-button-state={updating || booked || waits.length ? "busy" : undefined} aria-label={updating ? "버전업 중" : undefined} aria-expanded={open} title={updating ? undefined : booked ? "예약 취소" : seen.commits.join("\n")} onClick={press}>
            <span className={look.both}>
              <span data-now={!booked}>버전업 ({seen.behind})</span>
              <span data-now={booked}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.500" /><path d="M12 7.500V12l3 2" /></svg>버전업 예약됨</span>
            </span>
            {!updating && !booked && waits.length > 0 && <i className={look.dot} role="img" aria-label={waits[0].what} />}
          </button>
          : <button className={`${styles.quiet} ${styles.chip}`} title="새 버전 확인" {...buttonState(note === "확인 중" && note, "busy")} onClick={checkNow}><span>버전 {seen.number ?? "모름"}</span><span className={seen.error ? styles.off : styles.ok}>{seen.error ? "오류" : "최신"}</span></button>}
      {open && booked && <Bubble frame={frame} below onClose={() => setOpen(false)}>
        <div className={look.says}>
          <b>버전업 예약됨</b>
          <p>{waits.length && waits.every(({ id }) => id.startsWith("백업 중")) ? "백업이 끝나면 시작" : "모두 끝나면 시작"}</p>
          {waits.length > 0 && <ul>{waits.map(({ id, what, name, share }) => <li key={id}><span>{what}</span><b>{name}</b>{pc && <span>[<bdi>{pc}</bdi>]</span>}<em>{share}%</em></li>)}</ul>}
        </div>
      </Bubble>}
      {(updating ? note : said) && <p className={styles.note} role="status">{updating ? note : said}</p>}
    </div>
  );
}
