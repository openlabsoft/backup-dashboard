import { tr } from "@/i18n";
import type { DisksView } from "@/lib/disks";
import { stepEntry, steps } from "@/lib/steps";
import type { DrillRecord, JobView, LogEntry } from "@/lib/types";
import { answer, clear, type Ends, make, setEnds, type Trouble } from "./pretend";
import { isBusy, logs, now, withRooms } from "./pretend-state";

// What a program such as Claude asks of developer mode over MCP: the server hands it on to this page, see server/pretend-mcp.ts. Only what is drawn is ever looked at or changed here.
type Order = { id: number; what: string; input: Record<string, unknown> };
const LIST = 100; // backups in one answer
const DRILLS = 10;
const TROUBLE: Record<string, Trouble> = { low_space: "full", cloud_disconnected: "cloud", old_version: "old", overdue: "late" };

const all = () => [...now.jobs.filter((j) => !j.pc), ...now.pcs.flatMap((pc) => withRooms(pc, now.jobs.filter((j) => j.pc === pc.id)))]; // as on the page
const pcOf = (job: JobView) => now.pcs.find((p) => p.id === job.pc);
const at = (job: JobView, url: string) => (job.pc ? `/api/pc/${job.pc}${url}` : url);

// By the same way as a press on the page. Never on to the program: what is not about something virtual is refused.
function press<T>(url: string, method = "GET", body?: unknown): T {
  const said = answer(url, method, body);
  if (!said) throw new Error("가상 백업 카드에서는 안 됨");
  if ("error" in said) throw new Error(said.error);
  return said.answer as T;
}
function find(wanted: unknown): JobView {
  const name = String(wanted).trim().normalize("NFC").toLowerCase(), list = all();
  const found = list.filter((j) => j.id === wanted), named = found.length ? found : list.filter((j) => [j.name, tr(j.name)].some((one) => one.normalize("NFC").toLowerCase() === name));
  if (named.length !== 1) throw new Error(named.length ? "같은 이름의 가상 백업이 여러 개. 번호(id) 필요" : "그런 가상 백업 없음");
  return named[0];
}

const run = (e: LogEntry) => ({ at: e.at, result: e.cancelled ? "cancelled" : e.ok ? "succeeded" : "failed", message: e.message, ...(e.step && { stoppedAt: e.step }), bytes: e.size, durationMs: e.durationMs, ...(e.gone && { deleted: true }) });
const drill = (r: Pick<DrillRecord, "at" | "message" | "durationMs"> & { result: string }) => ({ at: r.at, result: r.result, ...(r.message && { message: r.message }), durationMs: r.durationMs });
const brief = (j: JobView) => ({
  id: j.id, name: j.name, pc: pcOf(j)?.name, kind: j.type, status: j.status, ...(j.detail && { detail: j.detail }), lastSuccess: j.lastSuccess, kept: j.count, bytes: j.size,
  ...(j.progress && { runningStep: stepEntry(steps(j), j.progress.step).step }), ...(j.drilling ? { drill: "running", drillPercent: Math.floor(j.drilling.share * 100) } : j.drilled ? { lastDrill: drill(j.drilled) } : {}),
});
const states = (list: JobView[]) => ({ backups: list.length, busy: list.filter(isBusy).length, ok: list.filter((j) => j.status === "ok").length, failed: list.filter((j) => ["failed", "disconnected", "space"].includes(j.status)).length });

function results(input: Order["input"]) {
  if (input.backup !== undefined) {
    const job = find(input.backup), log = logs.get(job.id) ?? [];
    const drills = job.pc && pcOf(job)?.online ? press<{ records: DrillRecord[]; waits: string[] }>(at(job, "/api/drills")) : undefined;
    return { backup: brief(job), runs: log.length, latest: log.slice(0, Number(input.limit)).map(run), ...(drills && { drillWaits: drills.waits.includes(job.id), drills: drills.records.filter((r) => r.job === job.id).slice(0, DRILLS).map(drill) }) };
  }
  const list = all(), reasons = new Map<string, number>();
  for (const e of [...logs.values()].flat()) if (!e.ok && !e.cancelled) reasons.set(e.message, (reasons.get(e.message) ?? 0) + 1);
  return {
    total: states(list), resultsChosen: now.ends,
    pcs: now.pcs.map((pc) => ({ name: pc.name, connected: pc.online, ...(pc.behind > 0 && { versionsBehind: pc.behind }), ...(pc.online && { disks: press<DisksView>(`/api/pc/${pc.id}/api/disks`).spots.map(({ name, total, free }) => ({ name, total, free: Math.round(free ?? 0) })) }) })),
    backups: list.slice(0, LIST).map(brief), ...(list.length > LIST && { notShown: list.length - LIST }),
    failures: [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([reason, times]) => ({ reason, times })),
  };
}

const WORK: Record<string, (input: Order["input"]) => object> = {
  make(input) {
    setEnds(input.results as Ends);
    make({ pcs: Number(input.pcs), runs: Number(input.runs), files: Number(input.files), drills: !!input.drills, troubles: (input.problems as string[]).map((one) => TROUBLE[one]).filter((one, i, list) => list.indexOf(one) === i) });
    return { made: { pcs: now.pcs.length, ...states(all()) }, backups: all().map(({ id, name, status }) => ({ id, name, status })) };
  },
  run_backup(input) {
    const list = input.backup === undefined ? all().filter((j) => !isBusy(j) && pcOf(j)?.online !== false) : [find(input.backup)];
    if (!list.length) throw new Error("시작할 가상 백업 없음");
    if (isBusy(list[0])) throw new Error("이미 백업 중이거나 차례를 기다리는 중");
    if (input.results) setEnds(input.results as Ends);
    for (const job of list) press(`/api/jobs/${job.id}/run`, "POST");
    return { started: list.map(({ id, name }) => ({ id, name })) };
  },
  drill(input) {
    const job = find(input.backup), stop = input.action === "stop";
    if (stop && !job.drilling && !press<{ waits: string[] }>(at(job, "/api/drills")).waits.includes(job.id)) throw new Error("테스트 중이 아님");
    press(at(job, `/api/drills/${job.id}/${stop ? "stop" : "now"}`), "POST");
    return { [stop ? "stopped" : "started"]: "restore drill", backup: { id: job.id, name: job.name } };
  },
  results,
  clear() {
    const cleared = { pcs: now.pcs.length, backups: now.jobs.length };
    clear();
    return { cleared };
  },
};

let socket: WebSocket | undefined;
let shown = false; // whether developer mode is on in this page
const say = (news: object) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ virtual: news })); };
const told = () => say({ ready: shown, seen: document.visibilityState === "visible" && document.hasFocus() });

// The line to the program, each time it is a new one.
export function attend(line: WebSocket) {
  socket = line;
  line.addEventListener("open", () => { if (shown) told(); });
  line.addEventListener("message", (e) => {
    const { virtual } = JSON.parse(e.data as string) as { virtual?: Order };
    if (!virtual) return;
    const { id, what, input } = virtual;
    try {
      if (!shown || !Object.hasOwn(WORK, what)) throw new Error("개발 모드가 꺼져 있음. 켜는 곳은 대시보드 설정");
      say({ id, result: WORK[what](input) });
    } catch (e) {
      say({ id, error: (e as Error).message });
    }
  });
}
// As long as the window of developer mode is there. The page that was looked at last is the one that is asked.
export function offer() {
  shown = true;
  told();
  window.addEventListener("focus", told);
  document.addEventListener("visibilitychange", told);
  return () => {
    window.removeEventListener("focus", told);
    document.removeEventListener("visibilitychange", told);
    shown = false;
    told();
  };
}
