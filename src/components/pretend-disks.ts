import type { DisksView, Row, TaskView } from "@/lib/disks";
import type { Card, Preview } from "@/lib/retention";
import { FIRST_PLACE, STORE_PLACE } from "@/lib/places";
import { cloudName, fileOf, needsTemp } from "@/lib/steps";
import { COPIES, copiesOf, depotsOf, removeCopy, removeKept } from "./pretend-stores";
import { diskOf, freeOf, isBusy, isLost, keptOf, MAKES, now, type Pc, sumOf, withRooms } from "./pretend-state";

// The disks and backup files that are only drawn: looked at and deleted as on the page for the real ones, see disks.ts. A file here is a line in the log of a card. There is no other one.
const TURN = [60, 350]; // ms for a file: at least, at most
const LAST = "마지막 성공 백업은 삭제 불가";
const WHOLE = 4000; // ms for all of them, when there are many

export function disksView(pc: Pc): DisksView {
  const jobs = withRooms(pc, now.jobs.filter((j) => j.pc === pc.id));
  const lost = new Set(jobs.filter(isLost).map((j) => j.depot?.id));
  return {
    checkedDepots: depotsOf(pc, jobs).flatMap(({ id }) => (lost.has(id) ? [] : id)),
    kept: jobs.flatMap((j) => copiesOf(j).flatMap(({ store, place, files }) => files.map((e) => ({ depot: store.depot!.id, spot: COPIES, job: j.id, place, name: fileOf(e.message)!, at: e.at, bytes: e.size ?? 0, state: "ok" as const, last: false, others: 0 })))).concat(jobs.filter((j) => !isLost(j)).flatMap((j) => { const { result, file } = j.drilled ?? {}; return keptOf(j).map((e, i) => { const name = fileOf(e.message)!; return { depot: j.depot!.id, spot: diskOf(j), job: j.id, place: FIRST_PLACE, name, at: e.at, bytes: e.size ?? 0, state: "ok" as const, last: !i, others: 0, ...(file === name && { drill: result }), ...(!i && { no: LAST }) }; }); })),
    spots: pc.disks.map((d) => ({ id: d.id, name: d.name, ...(d.cloud && { cloud: d.cloud }), about: "가상", total: d.total, free: freeOf(d, jobs), days: null })),
    cards: jobs.map((j) => {
      const kept = keptOf(j), room = j.rooms?.[FIRST_PLACE], lost = isLost(j);
      return { id: j.id, name: j.name, type: j.type, keep: j.keep, sync: false, trashed: false, places: [{ id: FIRST_PLACE, spot: diskOf(j), at: j.drive ? j.drive.folder : j.dest, bytes: sumOf(kept), count: kept.length, short: room?.short ?? 0, more: room?.more ?? 0, ...(lost && { problem: `${cloudName(j.drive)} 연결 안 됨` }) }, ...copiesOf(j).filter(({ files }) => files.length).map(({ store, place, files }) => ({ id: place, spot: COPIES, at: `${store.dest}\\${j.depot!.sub}`, bytes: sumOf(files), count: files.length, short: 0 as const, more: 0, store: store.title }))] };
    }),
    files: jobs.filter((j) => !isLost(j)).flatMap((j) => keptOf(j).map((e, i) => ({ job: j.id, name: fileOf(e.message)!, at: e.at, places: [{ id: FIRST_PLACE, bytes: e.size ?? 0 }], last: !i }))),
    others: jobs.filter(needsTemp).map((j) => ({ what: "temp" as const, job: j.id, spot: MAKES, at: j.tempDir!, bytes: 0, short: j.rooms?.temp?.short ?? 0, more: j.rooms?.temp?.more ?? 0 })),
  };
}

// Takes one away: from the log of its card, and with it from the disk that is only drawn.
export function removeFile(id: string, name: string) {
  const job = now.jobs.find((j) => j.id === id);
  if (!job || !keptOf(job).some((e) => fileOf(e.message) === name)) throw new Error("없는 백업 파일");
  if (isBusy(job)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  removeKept(job, name);
}

// Whether it may be deleted on this page, where the newest one always stays.
function look({ job: id, name, place }: Row) {
  const job = now.jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (isBusy(job)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  if (place?.startsWith(STORE_PLACE)) {
    const entry = copiesOf(job).find((one) => one.place === place)?.files.find((e) => fileOf(e.message) === name);
    if (!entry) throw new Error("없는 백업 파일");
    return entry.size ?? 0;
  }
  const kept = keptOf(job), i = kept.findIndex((e) => fileOf(e.message) === name);
  if (i < 0) throw new Error("없는 백업 파일");
  if (!i) throw new Error(LAST);
  return kept[i].size ?? 0;
}

const tasks = new Map<string, { task: TaskView; timer?: ReturnType<typeof setInterval> }>(); // by the PC
let made = 0;
export function stopTasks() { for (const { timer } of tasks.values()) clearInterval(timer); tasks.clear(); }

const gone = (row: Row) => { row.bytes = look(row); if (row.place?.startsWith(STORE_PLACE)) removeCopy(now.jobs.find((j) => j.id === row.job)!, row.place, row.name); else removeFile(row.job, row.name); row.state = "gone"; };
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

// Keeps the newest of each card, as in retention.ts: at the place of the backups, or in each of the copy stores.
const plans = new Map<string, Preview>();
function preview(pc: Pc, n: number, copies: boolean): Preview {
  const cards = now.jobs.filter((j) => j.pc === pc.id).flatMap((job): (Pick<Card, "id" | "name" | "store" | "reason"> & { files: { name: string; at: string; place?: string }[] })[] => {
    const its = { id: job.id, name: job.name };
    if (copies) return copiesOf(job).filter(({ files }) => files.length).map(({ store, place, files }) => ({ ...its, store: store.title, files: files.map((e) => ({ name: fileOf(e.message)!, at: e.at, place })) }));
    return [{ ...its, ...(isLost(job) ? { reason: "저장 위치나 백업 파일 확인 불가. 정리 제외", files: [] } : { files: keptOf(job).map((e) => ({ name: fileOf(e.message)!, at: e.at })) }) }];
  });
  const plan: Preview = { token: `virtual-plan-${++made}`, where: copies ? "copies" : "main", cards: cards.map(({ files, ...card }) => ({ ...card, keep: files.slice(0, n), remove: files.slice(n) })) };
  plans.set(pc.id, plan);
  return plan;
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
  if (url === "/api/disks/drop") { const { id, name, place } = body as { id: string; name: string; place: string }; return begin(pc.id, "clean", [{ job: id, name, place, bytes: 0, state: "waits" }], gone); }
  if (url === "/api/disks/retention/preview") { const { n, where } = body as { n: number; where?: string }; return preview(pc, n, where === "copies"); }
  if (url === "/api/disks/retention/apply") {
    const plan = plans.get(pc.id);
    plans.delete(pc.id);
    if (!plan || plan.token !== (body as { token: string }).token) throw new Error("백업이나 선택 범위가 변경됨. 다시 미리보기 필요");
    return begin(pc.id, "clean", plan.cards.flatMap(({ id: job, remove }) => remove.map(({ name, place }) => ({ job, name, ...(place && { place }), bytes: 0, state: "waits" as const }))), gone);
  }
  const id = /^\/api\/disks\/task\/([\w-]+)$/.exec(url)?.[1];
  return id && structuredClone(known(id));
}
