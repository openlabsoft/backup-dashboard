import type { DisksView, Row, TaskView } from "@/lib/disks";
import { goes, type Rule, whereOf } from "@/lib/keep";
import type { Card, Listed, Preview } from "@/lib/retention";
import type { JobView } from "@/lib/types";
import { FIRST_PLACE, STORE_PLACE } from "@/lib/places";
import { cloudName, fileOf, needsTemp } from "@/lib/steps";
import { COPIES, copiesOf, depotsOf, removeCopy, removeKept, stopBringing } from "./pretend-stores";
import { diskOf, freeOf, isBusy, isLost, keptOf, MAKES, now, type Pc, sumOf, withRooms } from "./pretend-state";

// The disks and backup files that are only drawn: looked at and deleted as on the page for the real ones, see disks.ts. A file here is a line in the log of a card. There is no other one.
const TURN = [60, 350]; // ms for a file: at least, at most
const WHOLE = 4000; // ms for all of them, when there are many

// Standalone virtual cards have no PC inventory. Their files exist only in the drawn log.
export function virtualView(job: JobView): DisksView {
  const pc = now.pcs.find((p) => p.id === job.pc);
  if (pc) return disksView(pc);
  const spot = diskOf(job);
  return {
    kept: keptOf(job).map((e, i) => ({ job: job.id, place: FIRST_PLACE, spot, name: fileOf(e.message)!, at: e.at, bytes: e.size ?? 0, state: "ok", last: !i, others: 0 })),
    spots: [{ id: spot, name: "가상", total: null, free: null, days: null }], cards: [], files: [], others: [],
  };
}

export function disksView(pc: Pc): DisksView {
  const jobs = withRooms(pc, now.jobs.filter((j) => j.pc === pc.id));
  const lost = new Set(jobs.filter(isLost).map((j) => j.depot?.id));
  return {
    checkedDepots: depotsOf(pc, jobs).flatMap(({ id }) => (lost.has(id) ? [] : id)),
    kept: jobs.flatMap((j) => copiesOf(j).flatMap(({ store, place, files }) => files.map((e) => ({ depot: store.depot!.id, spot: COPIES, job: j.id, place, name: fileOf(e.message)!, at: e.at, bytes: e.size ?? 0, state: "ok" as const, last: false, others: 0 })))).concat(jobs.filter((j) => !isLost(j)).flatMap((j) => { const { result, file } = j.drilled ?? {}; return keptOf(j).map((e, i) => { const name = fileOf(e.message)!; return { depot: j.depot!.id, spot: diskOf(j), job: j.id, place: FIRST_PLACE, name, at: e.at, bytes: e.size ?? 0, state: "ok" as const, last: !i, others: 0, ...(file === name && { drill: result }) }; }); })),
    spots: pc.disks.map((d) => ({ id: d.id, name: d.name, ...(d.cloud && { cloud: d.cloud }), about: "가상", total: d.total, free: freeOf(d, jobs), days: null })),
    cards: jobs.map((j) => {
      const kept = keptOf(j), room = j.rooms?.[FIRST_PLACE], lost = isLost(j);
      return { id: j.id, name: j.name, type: j.type, keep: j.keep, sync: false, trashed: false, places: [{ id: FIRST_PLACE, spot: diskOf(j), at: j.drive ? j.drive.folder : j.dest, bytes: sumOf(kept), count: kept.length, short: room?.short ?? 0, more: room?.more ?? 0, ...(lost && { problem: `${cloudName(j.drive)} 연결 안 됨` }) }, ...copiesOf(j).filter(({ files }) => files.length).map(({ store, place, files }) => ({ id: place, spot: COPIES, at: `${store.dest}\\${j.depot!.sub}`, bytes: sumOf(files), count: files.length, short: 0 as const, more: 0, store: store.title }))] };
    }),
    files: [],
    others: jobs.filter(needsTemp).map((j) => ({ what: "temp" as const, job: j.id, spot: MAKES, at: j.tempDir!, bytes: 0, short: j.rooms?.temp?.short ?? 0, more: j.rooms?.temp?.more ?? 0 })),
  };
}

// Takes one away: from the log of its card, and with it from the disk that is only drawn.
function stopForDelete(id: string, transfer?: string) {
  const active = now.jobs.find(j => j.id === id)?.copying;
  if (!active || active.ended) return;
  if (!transfer || transfer !== active.transfer) throw new Error("진행 중인 작업이 바뀜");
  stopBringing(id);
}

export function removeFile(id: string, name: string, transfer?: string) {
  const job = now.jobs.find((j) => j.id === id);
  if (!job || !keptOf(job).some((e) => fileOf(e.message) === name)) throw new Error("없는 백업 파일");
  if (isBusy(job)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  stopForDelete(id, transfer);
  removeKept(job, name);
}

// What it takes, when it is there and can be deleted now.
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
  return kept[i].size ?? 0;
}

const tasks = new Map<string, { task: TaskView; timer?: ReturnType<typeof setInterval> }>(); // by the PC
let made = 0;
export function stopTasks() { for (const { timer } of tasks.values()) clearInterval(timer); tasks.clear(); }

const gone = (row: Row) => { row.bytes = look(row); if (row.place?.startsWith(STORE_PLACE)) removeCopy(now.jobs.find((j) => j.id === row.job)!, row.place, row.name); else removeFile(row.job, row.name); row.state = "gone"; };
function begin(pc: string, rows: Row[], work: (row: Row) => void) {
  if (!rows.length) throw new Error("삭제할 백업 파일 선택 필요");
  if (tasks.get(pc)?.task.over === false) throw new Error("다른 백업 파일 삭제 중. 끝난 뒤 가능");
  const task: TaskView = { id: `virtual-task-${++made}`, over: false, rows }, mine: { task: TaskView; timer?: ReturnType<typeof setInterval> } = { task };
  mine.timer = setInterval(() => {
    const row = rows.find((r) => r.state === "waits");
    if (row) try { work(row); } catch (e) { row.state = "failed"; row.why = (e as Error).message; }
    if (rows.some((r) => r.state === "waits")) return;
    task.over = true;
    clearInterval(mine.timer);
  }, Math.max(TURN[0], Math.min(TURN[1], WHOLE / rows.length)));
  tasks.set(pc, mine);
  return structuredClone(task);
}

// What goes of each card, as in retention.ts: at the place of the backups, or in each of the copy stores.
const plans = new Map<string, { pc: string; plan: Preview }>();
function preview(pc: Pc, rule: Rule, copies: boolean, free: boolean, listed?: Listed[], spot?: string): Preview {
  const cards = now.jobs.filter((j) => j.pc === pc.id).flatMap((job): (Pick<Card, "id" | "name" | "store" | "reason"> & { files: { name: string; at: string; place?: string; bytes: number }[] })[] => {
    const its = { id: job.id, name: job.name };
    if (spot && !copies && diskOf(job) !== spot) return [];
    if (copies) return copiesOf(job).filter(({ files }) => files.length).map(({ store, place, files }) => ({ ...its, store: store.title, files: files.map((e) => ({ name: fileOf(e.message)!, at: e.at, place, bytes: e.size ?? 0 })) }));
    return [{ ...its, ...(isLost(job) ? { reason: "저장 위치나 백업 파일 확인 불가. 정리 제외", files: [] } : { files: keptOf(job).map((e) => ({ name: fileOf(e.message)!, at: e.at, bytes: e.size ?? 0 })) }) }];
  });
  const shown = listed && new Map(listed.map((one) => [`${one.job} ${one.place}`, new Set(one.names)]));
  if (shown) for (const card of cards) card.files = card.files.filter((f) => shown.get(`${card.id} ${f.place ?? FIRST_PLACE}`)?.has(f.name));
  const where = spot ? "spot" : copies ? "copies" : "main";
  const plan: Preview = { token: `${where}:virtual-plan-${++made}`, where, spot, ...(free && { free }), ...(listed && { listed: true }), cards: cards.filter(({ files }) => !listed || files.length).map(({ files, ...card }) => ({ ...card, keep: files.filter((f, i) => !goes(f.at, i, rule)), remove: files.filter((f, i) => goes(f.at, i, rule)) })) };
  if (plans.size >= 64) plans.delete(plans.keys().next().value!);
  plans.set(plan.token, { pc: pc.id, plan });
  return plan;
}

// What the page for the disks asks of a PC that is only drawn. Undefined: it asked for something else.
export function disksAnswer(pc: Pc, url: string, body?: unknown): unknown {
  if (/^\/api\/disks(\?|$)/.test(url)) return disksView(pc);
  const known = (id: string) => { const it = tasks.get(pc.id)?.task; if (!it || it.id !== id) throw new Error("없는 작업"); return it; };
  const { transfer, transfers } = (body ?? {}) as { transfer?: string; transfers?: { id: string; transfer: string }[] };
  const remove = (row: Row) => {
    stopForDelete(row.job, transfer ?? transfers?.find(t => t.id === row.job)?.transfer);
    gone(row);
  };
  if (url === "/api/disks/drop") { const { id, name, place } = body as { id: string; name: string; place: string }; return begin(pc.id, [{ job: id, name, place, bytes: 0, state: "waits" }], remove); }
  if (url === "/api/disks/retention/preview") {
    const { n, before, where, free, listed, spot } = body as { n: number; before?: string; where?: string; free?: boolean; listed?: Listed[]; spot?: string };
    if (whereOf(where) === "spot") {
      if (!spot || !pc.disks.some((d) => d.id === spot) || !listed?.length || !free) throw new Error("디스크 확인 불가");
      if (!before && (!Number.isSafeInteger(n) || n < 1)) throw new Error("1 이상의 정수 입력 필요");
      return preview(pc, before ? { before } : { n }, spot === COPIES, true, listed, spot);
    }
    return preview(pc, before ? { before } : { n }, where === "copies", !!free, listed);
  }
  if (url === "/api/disks/retention/apply") {
    const { token, where, spot, confirmed } = body as { spot?: string; token: string; where: unknown; confirmed: boolean };
    const ticket = plans.get(token);
    plans.delete(token);
    if (!ticket || ticket.pc !== pc.id || ticket.plan.where !== whereOf(where) || ticket.plan.spot !== spot || confirmed !== true) throw new Error("백업이나 선택 범위가 변경됨. 다시 확인 필요");
    return begin(pc.id, ticket.plan.cards.flatMap(({ id: job, remove }) => remove.map(({ name, place }) => ({ job, name, ...(place && { place }), bytes: 0, state: "waits" as const }))), remove);
  }
  const id = /^\/api\/disks\/task\/([\w-]+)$/.exec(url)?.[1];
  return id && structuredClone(known(id));
}
