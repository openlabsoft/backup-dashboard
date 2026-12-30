import type { DisksView, Row, TaskView } from "@/lib/disks";
import { FIRST_PLACE } from "@/lib/places";
import { cloudName, fileOf, needsTemp } from "@/lib/steps";
import { change, diskOf, freeOf, isBusy, isLost, keepLog, keptOf, logs, MAKES, now, type Pc, sumOf, withRooms } from "./pretend-state";

// The disks and backup files that are only drawn: looked at and deleted as on the page for the real ones, see disks.ts. A file here is a line in the log of a card. There is no other one.
const TURN = [60, 350]; // ms for a file: at least, at most
const LAST = "마지막 성공 백업은 삭제 불가";
const WHOLE = 4000; // ms for all of them, when there are many

export function disksView(pc: Pc): DisksView {
  const jobs = withRooms(pc, now.jobs.filter((j) => j.pc === pc.id));
  return {
    kept: jobs.filter((j) => !isLost(j)).flatMap((j) => { const { result, file } = j.drilled ?? {}; return keptOf(j).map((e, i) => { const name = fileOf(e.message)!; return { spot: diskOf(j), job: j.id, place: FIRST_PLACE, name, at: e.at, bytes: e.size ?? 0, state: "ok" as const, last: !i, others: 0, ...(file === name && { drill: result }), ...(!i && { no: LAST }) }; }); }),
    spots: pc.disks.map((d) => ({ id: d.id, name: d.name, ...(d.cloud && { cloud: d.cloud }), about: "가상", total: d.total, free: freeOf(d, jobs), days: null })),
    cards: jobs.map((j) => {
      const kept = keptOf(j), room = j.rooms?.[FIRST_PLACE], lost = isLost(j);
      return { id: j.id, name: j.name, type: j.type, keep: j.keep, sync: false, trashed: false, places: [{ id: FIRST_PLACE, spot: diskOf(j), at: j.drive ? j.drive.folder : j.dest, bytes: sumOf(kept), count: kept.length, short: room?.short ?? 0, more: room?.more ?? 0, ...(lost && { problem: `${cloudName(j.drive)} 연결 안 됨` }) }] };
    }),
    files: jobs.filter((j) => !isLost(j)).flatMap((j) => keptOf(j).map((e, i) => ({ job: j.id, name: fileOf(e.message)!, at: e.at, places: [{ id: FIRST_PLACE, bytes: e.size ?? 0 }], last: !i }))),
    others: jobs.filter(needsTemp).map((j) => ({ what: "temp" as const, job: j.id, spot: MAKES, at: j.tempDir!, bytes: 0, short: j.rooms?.temp?.short ?? 0, more: j.rooms?.temp?.more ?? 0 })),
  };
}

// Takes one away: from the log of its card, and with it from the disk that is only drawn.
export function removeFile(id: string, name: string) {
  const job = now.jobs.find((j) => j.id === id), log = logs.get(id) ?? [];
  if (!job || !keptOf(job).some((e) => fileOf(e.message) === name)) throw new Error("없는 백업 파일");
  if (isBusy(job)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  change(id, { count: (job.count ?? 1) - 1, log: keepLog(id, log.map((e) => (fileOf(e.message) === name ? { ...e, gone: true } : e))) });
}

// Whether it may be deleted on this page, where the newest one always stays.
function look({ job: id, name }: Row) {
  const job = now.jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (isBusy(job)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  const kept = keptOf(job), i = kept.findIndex((e) => fileOf(e.message) === name);
  if (i < 0) throw new Error("없는 백업 파일");
  if (!i) throw new Error(LAST);
  return kept[i].size ?? 0;
}

const tasks = new Map<string, { task: TaskView; timer?: ReturnType<typeof setInterval> }>(); // by the PC
let made = 0;
export function stopTasks() { for (const { timer } of tasks.values()) clearInterval(timer); tasks.clear(); }

const gone = (row: Row) => { row.bytes = look(row); removeFile(row.job, row.name); row.state = "gone"; };
function begin(pc: string, kind: TaskView["kind"], rows: Row[], work: (row: Row) => void) {
  if (!rows.length) throw new Error("삭제할 백업 파일 선택 필요");
  if (tasks.get(pc)?.task.over === false) throw new Error("다른 청소 진행 중. 끝난 뒤 가능");
  const task: TaskView = { id: `virtual-task-${++made}`, kind, over: false, rows }, mine: { task: TaskView; timer?: ReturnType<typeof setInterval> } = { task };
  mine.timer = setInterval(() => {
    const row = rows.find((r) => r.state === "waits");
    if (row) try { work(row); } catch (e) { row.state = kind === "check" ? "not" : "failed"; row.why = (e as Error).message; }
    if (rows.some((r) => r.state === "waits")) return;
    task.over = true;
    clearInterval(mine.timer);
  }, Math.max(TURN[0], Math.min(TURN[1], WHOLE / rows.length)));
  tasks.set(pc, mine);
  return structuredClone(task);
}

// What the page for the disks asks of a PC that is only drawn. Undefined: it asked for something else.
export function disksAnswer(pc: Pc, url: string, body?: unknown): unknown {
  if (/^\/api\/disks(\?|$)/.test(url)) return disksView(pc);
  const known = (id: string) => { const it = tasks.get(pc.id)?.task; if (!it || it.id !== id) throw new Error("없는 작업"); return it; };
  if (url === "/api/disks/check") return begin(pc.id, "check", ((body as { files?: { job: string; name: string }[] }).files ?? []).map(({ job, name }) => ({ job, name, bytes: 0, state: "waits" })), (row) => { row.bytes = look(row); row.state = "ok"; });
  if (url === "/api/disks/clean") {
    const { rows, kind, over } = known((body as { id: string }).id);
    if (kind !== "check" || !over) throw new Error("다시 확인 필요");
    return begin(pc.id, "clean", rows.filter((r) => r.state === "ok").map((r) => ({ ...r, state: "waits" })), gone);
  }
  if (url === "/api/disks/drop") { const { id, name } = body as { id: string; name: string }; return begin(pc.id, "clean", [{ job: id, name, bytes: 0, state: "waits" }], gone); }
  const id = /^\/api\/disks\/task\/([\w-]+)$/.exec(url)?.[1];
  return id && structuredClone(known(id));
}
