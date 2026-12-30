import type { Spot } from "./files-of";
import { FIRST_PLACE, STORE_PLACE } from "@/lib/places";
import { cloudName, fileOf } from "@/lib/steps";
import type { DepotView, Drive, JobView, LogEntry, PcView, StoreView } from "@/lib/types";
import { change, type Disk, diskOf, freeOf, isBusy, isLost, keepLog, keptOf, logs, now, OURS, type Pc, set } from "./pretend-state";

// The stores of PCs that are only drawn, what was copied there, and copying and moving. Nothing of it is anywhere but on this page.
export const COPIES = "E:"; // the disk both copy stores are on
const DISK = "백업용 디스크";
const TICK = 80, LASTS = [500, 1500]; // ms: for each file, and at least
const SHELVES = [["copy", "외장 하드", "E:\\copy"], ["archive", "보관함", "E:\\archive"]] as const;
const idOf = (pc: string, which: string) => `${OURS}store-${pc.slice(OURS.length)}-${which.replace(/\W+/g, "-")}`;

const copied = new Map<string, Record<string, string[]>>(); // by the card and the store: the names, the newest first
const timers = new Map<string, ReturnType<typeof setInterval>>();
export function forgetStores() { for (const timer of timers.values()) clearInterval(timer); timers.clear(); copied.clear(); routes.clear(); guests.clear(); targets.clear(); }

// The links a new card gets: to the store it saves to, and to both copy stores.
export const linksOf = (pc: string, name: string, drive?: Drive): Pick<JobView, "depot" | "stores"> => ({
  depot: { id: idOf(pc, diskOf({ drive } as JobView)), sub: name, name: drive ? cloudName(drive) : DISK },
  stores: SHELVES.map(([which, title, dest]) => ({ id: which, name: "", dest, depot: { id: idOf(pc, which), sub: name, name: title } })),
});
// Some of the newest ones are there already.
export function fill(job: JobView, nth: number) {
  const names = keptOf(job).map((e) => fileOf(e.message)!);
  copied.set(job.id, { copy: names.slice(0, 2 + (nth % 3)), ...(nth % 2 === 0 && { archive: names.slice(1, 3) }) });
}

const entryOf = (job: JobView, name: string) => logs.get(job.id)?.find((e) => e.ok && fileOf(e.message) === name);
export const copiesOf = (job: JobView): { store: StoreView; place: string; files: LogEntry[] }[] => (job.stores ?? []).map((store) => ({
  store: { ...store, title: SHELVES.find(([which]) => which === store.id)![1] }, place: `${STORE_PLACE}${store.id} ${job.depot?.sub ?? ""}`,
  files: (copied.get(job.id)?.[store.id] ?? []).flatMap((name) => entryOf(job, name) ?? []),
}));
export function removeCopy(job: JobView, place: string, name: string) {
  const its = copiesOf(job).find((one) => one.place === place), all = copied.get(job.id);
  if (!its?.files.some((e) => fileOf(e.message) === name)) throw new Error("없는 백업 파일");
  copied.set(job.id, { ...all, [its.store.id]: all![its.store.id].filter((one) => one !== name) });
}

export function depotsOf(pc: Pc, jobs: JobView[]): DepotView[] {
  const room = (disk?: Disk) => (disk ? { total: disk.total, free: freeOf(disk, jobs), known: true, need: 0, more: 0, short: 0 as const, cards: 0, disk: `${pc.id} ${disk.id}` } : undefined);
  const uses = (id: string, copy: boolean) => jobs.filter((j) => (copy ? j.stores?.some((s) => s.depot?.id === id) : j.depot?.id === id)).map((j) => ({ job: j.id, name: j.name, type: j.type, copy, at: j.depot!.sub }));
  return [
    ...pc.disks.filter((d) => d.id === "D:" || d.cloud).map((d): DepotView => {
      const id = idOf(pc.id, d.id), drive = d.cloud && jobs.find((j) => j.depot?.id === id)?.drive, name = d.cloud ? cloudName(d.cloud) : DISK;
      return { id, pc: pc.id, name, title: name, copy: false, dest: d.cloud ? "" : "D:\\virtual", ...(d.cloud && { drive: drive ?? { clientId: "", folder: "virtual", connection: "ok" as const, ...d.cloud } as Drive }), lacks: drive && drive.connection !== "ok" ? "연결 필요" : "", room: room(d), uses: uses(id, false) };
    }),
    ...SHELVES.map(([which, name, dest]): DepotView => { const id = idOf(pc.id, which); return { id, pc: pc.id, name, title: name, copy: true, dest, lacks: "", room: room(pc.disks.find((d) => d.id === COPIES)), uses: uses(id, true) }; }),
  ];
}

export const storesAnswer = (job: JobView) => ({ stores: copiesOf(job).map(({ store, files }) => ({ ...store, has: files.map((e) => fileOf(e.message)!) })) });

// Copies these to a store, one after the other. `over`: what follows when all are there.
export function bring(job: JobView, names: string[], store: string, over?: () => void) {
  const to = copiesOf(job).find((one) => one.store.id === store);
  if (!to) throw new Error("없는 복사 저장소");
  if (isBusy(job) || timers.has(job.id)) throw new Error("백업 중. 끝난 뒤 가능");
  if (!names.length || names.some((name) => !entryOf(job, name))) throw new Error("없는 백업 파일");
  const began = Date.now(), lasts = Math.max(LASTS[1], names.length * LASTS[0]), view = { kind: "copy" as const, to: to.store.title, of: names.length, waiting: false };
  const end = (good: boolean, text: string) => { clearInterval(timers.get(job.id)); timers.delete(job.id); change(job.id, { copying: { ...view, nth: names.length, share: 1, ended: { good, text, at: new Date().toISOString() } } }); };
  timers.set(job.id, setInterval(() => {
    const share = Math.min(1, (Date.now() - began) / lasts);
    if (share < 1) return change(job.id, { copying: { ...view, nth: Math.floor(share * names.length) + 1, share } });
    const all = copied.get(job.id) ?? {}, kept = new Set([...(all[store] ?? []), ...names]);
    copied.set(job.id, { ...all, [store]: (logs.get(job.id) ?? []).flatMap((e) => { const name = e.ok && fileOf(e.message); return name && kept.has(name) ? [name] : []; }) });
    try { over?.(); end(true, over ? "백업 파일 이동 완료" : `백업 파일 ${names.length}개 복사 완료`); } catch (e) { end(false, (e as Error).message); }
    set({});
  }, TICK));
  change(job.id, { copying: { ...view, nth: 1, share: 0 } });
}
// One backup file from where it is, to a store. A move takes it away there as soon as it has arrived.
export function carry(job: JobView, { from, name, store, depot }: { from: string; name: string; store?: string; depot?: string }, move: boolean) {
  const to = job.stores?.find((s) => (depot ? s.depot?.id === depot : s.id === store))?.id;
  if (!to) throw new Error("없는 복사 저장소");
  if (copiesOf(job).some((one) => one.store.id === to && one.place === from)) throw new Error("이미 그 저장소에 있음");
  const main = !from.startsWith(STORE_PLACE);
  bring(job, [name], to, move ? () => (main ? removeKept(now.jobs.find((j) => j.id === job.id)!, name) : removeCopy(job, from, name)) : undefined);
}
export function stopBringing(id: string) {
  if (!timers.has(id)) throw new Error("복사 중이 아님");
  clearInterval(timers.get(id));
  timers.delete(id);
  routes.delete(id);
  change(id, { copying: { kind: "copy", to: "", nth: 1, of: 1, share: 0, waiting: false, ended: { good: false, text: "취소됨", at: new Date().toISOString() } } });
}

// Takes a backup away from where it was saved: from the log of its card, and with it from the disk that is only drawn.
export function removeKept(job: JobView, name: string) {
  change(job.id, { count: (job.count ?? 1) - 1, log: keepLog(job.id, (logs.get(job.id) ?? []).map((e) => (fileOf(e.message) === name ? { ...e, gone: true } : e))) });
}

// Foreign copies are drawn only on the file tab. Never put them into a host's disk, log or capacity data.
type Guest = { id: string; pc: string; depot: string; place: string; disk: string; name: string; bytes: number; at: string };
const guests = new Set<Guest>();
const routes = new Map<string, { from: string; to: string }>();
let targets = new Map<string, Pick<DepotView, "title" | "lacks" | "room">>();
const keyOf = (pc: string, depot: string) => JSON.stringify([pc, depot]);
export function copyTargets(list: PcView[], depots: Record<string, DepotView[]>) {
  targets = new Map();
  if (!now.jobs.length) return;
  for (const pc of list) if (pc.online) {
    for (const { id, copy, title, lacks, room } of depots[pc.id] ?? []) {
      if (copy) targets.set(keyOf(pc.id, id), { title, lacks, room });
    }
  }
}
export function forgetTransfers(id?: string, pc?: string) {
  for (const [job, route] of routes) if (job === id || (pc && (route.from === pc || route.to === pc))) stopBringing(job);
  if (id) {
    if (timers.has(id)) stopBringing(id);
    copied.delete(id);
  }
  for (const item of guests) if (item.id === id || item.pc === pc) guests.delete(item);
}

export function visitors(pc: string) {
  return [...guests].flatMap((item) => {
    if (item.pc !== pc) return [];
    const job = now.jobs.find((j) => j.id === item.id), target = targets.get(keyOf(pc, item.depot));
    if (!job || !target || target.lacks) return [];
    const { id, name, bytes, place, at, depot } = item;
    const spot = { id: place, name: target.title, total: null, free: null, days: null };
    const guest = { name: job.name, type: job.type, pc: "가상", title: target.title, dir: "/virtual/copies" };
    return [{ pc, spot, file: { job: id, guest, spot: place, place, depot, name, bytes, at, last: false, others: 0, state: "ok" as const } }];
  });
}

// Even a real-looking destination is only an identifier. Resolve both ends again before committing a move.
export function simulate(id: string, source: Spot, pc: string, depot: string, move: boolean) {
  const key = keyOf(pc, depot), { name } = source.file;
  const check = () => {
    const job = now.jobs.find((j) => j.id === id), target = targets.get(key);
    if (!job || !id.startsWith(OURS) || source.file.job !== id) throw new Error("없는 백업");
    if (job.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
    if (isBusy(job)) throw new Error("백업 중. 끝난 뒤 가능");
    if (!target || target.lacks) throw new Error(target?.lacks || "조회 불가");
    if (move && source.file.no) throw new Error(source.file.no);
    if (now.pcs.some((p) => !p.online && (p.id === source.pc || p.id === pc))) throw new Error("연결 끊김");
    const home = job.pc ?? "", local = copiesOf(job), foreign = [...guests];
    const guest = foreign.find((g) => g.id === id && g.place === source.id && g.pc === source.pc && g.name === name);
    if (guest) {
      const origin = targets.get(keyOf(guest.pc, guest.depot));
      if (!origin || origin.lacks) throw new Error(origin?.lacks || "조회 불가");
    }
    const primary = source.id === FIRST_PLACE;
    const files = primary ? keptOf(job) : local.find((one) => one.place === source.id)?.files;
    const entry = guest ? { size: guest.bytes, at: guest.at } : source.pc === home && files?.find((e) => fileOf(e.message) === name);
    if (!entry || (primary && isLost(job)) || entry.at !== source.file.at) throw new Error("없는 백업 파일");
    const linked = home === pc && local.find((one) => one.store.depot?.id === depot);
    if ((linked && linked.files.some((e) => fileOf(e.message) === name)) || foreign.some((g) => g.id === id && g.pc === pc && g.depot === depot && g.name === name)) throw new Error("이미 있음");
    const disk = keyOf(pc, target.room?.disk || depot), bytes = entry.size ?? 0;
    const used = foreign.reduce((n, g) => g.disk === disk ? n + g.bytes : n, 0);
    if (target.room?.free != null && bytes + used > target.room.free) throw new Error("용량 부족");
    return { job, linked, primary, guest, disk, bytes, at: entry.at, title: target.title };
  };
  if (timers.has(id)) throw new Error("진행 중");
  const { title } = check(), began = Date.now();
  const view = { kind: move ? "move" as const : "copy" as const, to: title, nth: 1, of: 1, waiting: false };
  const timer = setInterval(() => {
    if (timers.get(id) !== timer) return;
    const share = Math.min(1, (Date.now() - began) / LASTS[1]);
    if (share < 1) return change(id, { copying: { ...view, share } });
    clearInterval(timer);
    timers.delete(id);
    routes.delete(id);
    let good = false, text = move ? "백업 파일 이동 완료" : "백업 파일 1개 복사 완료";
    try {
      const { job, linked, primary, guest, disk, bytes, at } = check();
      if (linked) {
        const all = copied.get(id) ?? {}, store = linked.store.id;
        copied.set(id, { ...all, [store]: [name, ...(all[store] ?? [])] });
      } else guests.add({ id, pc, depot, disk, place: `${STORE_PLACE}${OURS}${key}`, name, bytes, at });
      if (move) {
        if (guest) guests.delete(guest);
        else if (primary) removeKept(job, name);
        else removeCopy(job, source.id, name);
      }
      good = true;
    } catch (e) { text = (e as Error).message; }
    change(id, { copying: { ...view, share, ended: { good, text, at: new Date().toISOString() } } });
  }, TICK);
  routes.set(id, { from: source.pc, to: pc });
  timers.set(id, timer);
  change(id, { copying: { ...view, share: 0 } });
}
