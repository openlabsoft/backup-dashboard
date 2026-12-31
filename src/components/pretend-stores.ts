import { sameCopy, type StoredCopy } from "@/lib/copy-identity";
import { TransferResult } from "@/lib/transfer-result";
import { forPc } from "./me";
import { tr } from "@/i18n";
import { clearDrawnTransfers, drawTransfer } from "./transfers";
import type { Rec } from "@/lib/records";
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

const copied = new Map<string, Record<string, LogEntry[]>>(); // by the card and the store: snapshots, the newest first
let sequence = 0;
export function forgetStores() { clearDrawnTransfers(); for (const { timer } of routes.values()) clearInterval(timer); machines.clear(); copied.clear(); routes.clear(); guests.clear(); targets.clear(); }

// The links a new card gets: to the store it saves to, and to both copy stores.
export const linksOf = (pc: string, name: string, drive?: Drive): Pick<JobView, "depot" | "stores"> => ({
  depot: { id: idOf(pc, diskOf({ drive } as JobView)), sub: name, name: drive ? cloudName(drive) : DISK },
  stores: SHELVES.map(([which, title, dest]) => ({ id: which, name: "", dest, depot: { id: idOf(pc, which), sub: name, name: title } })),
});
// Some of the newest ones are there already.
export function fill(job: JobView, nth: number) {
  const names = keptOf(job).map((e) => ({ ...e }));
  copied.set(job.id, { copy: names.slice(0, 2 + (nth % 3)), ...(nth % 2 === 0 && { archive: names.slice(1, 3) }) });
}

export const copiesOf = (job: JobView): { store: StoreView; place: string; files: LogEntry[] }[] => (job.stores ?? []).map((store) => ({
  store: { ...store, title: SHELVES.find(([which]) => which === store.id)![1] }, place: `${STORE_PLACE}${store.id} ${job.depot?.sub ?? ""}`,
  files: copied.get(job.id)?.[store.id] ?? [],
}));
export function removeCopy(job: JobView, place: string, name: string) {
  const its = copiesOf(job).find((one) => one.place === place), all = copied.get(job.id);
  if (!its?.files.some((e) => fileOf(e.message) === name)) throw new Error("없는 백업 파일");
  copied.set(job.id, { ...all, [its.store.id]: all![its.store.id].filter((one) => fileOf(one.message) !== name) });
  window.dispatchEvent(new CustomEvent("copies-changed", { detail: job.id }));
  set({}); // The copy store changed without a change to the original card.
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

// The checkboxes under the card and the single-file chooser use the same destinations.
export function storesAnswer(job: JobView) {
  const own = copiesOf(job);
  return { moveMany: true, overwrite: true, stores: [...targets].map(([key, target]): StoreView => {
    const link = target.pc === (job.pc ?? "") && own.find((s) => s.store.depot?.id === target.id);
    const title = labelOf(target);
    if (link) return { ...link.store, title, has: link.files.map((e) => fileOf(e.message)!) };
    return { id: key, name: title, title, dest: forPc("E:\\virtual\\copies", "/virtual/copies", job), has: [...guests].filter((g) => g.id === job.id && g.pc === target.pc && g.depot === target.id).map((g) => g.name) };
  }) };
}

export function bring(job: JobView, names: string[], store: string, move = false, overwrite = false) {
  const link = job.stores?.find((s) => s.id === store)?.depot;
  const target = targets.get(link ? keyOf(job.pc ?? "", link.id) : store);
  if (!target) throw new Error("없는 영구 저장소");
  transfer(job.id, [...new Set(names)], FIRST_PLACE, job.pc ?? "", target.pc, target.id, move, undefined, overwrite);
}

export function carry(job: JobView, { from, name, store, depot }: { from: string; name: string; store?: string; depot?: string }, move: boolean) {
  const to = depot ?? job.stores?.find((s) => s.id === store)?.depot?.id;
  if (!to) throw new Error("없는 영구 저장소");
  transfer(job.id, [name], from, job.pc ?? "", job.pc ?? "", to, move);
}

export function stopBringing(id: string) {
  const route = routes.get(id);
  if (!route) throw new Error("복사 중이 아님");
  route.stop();
}

// Takes a backup away from where it was saved: from the log of its card, and with it from the disk that is only drawn.
export function removeKept(job: JobView, name: string) {
  change(job.id, { count: (job.count ?? 1) - 1, log: keepLog(job.id, (logs.get(job.id) ?? []).map((e) => (fileOf(e.message) === name ? { ...e, gone: true } : e))) });
}

// Foreign copies are display-only. Never put them into a host's disk, log or capacity data.
type Guest = { id: string; pc: string; depot: string; place: string; disk: string; name: string; bytes: number; at: string };
const guests = new Set<Guest>();
const routes = new Map<string, { from: string; to: string; timer: ReturnType<typeof setInterval>; stop: () => void }>();
const machines = new Map<string, string>();
type Target = Pick<DepotView, "id" | "title" | "lacks" | "room"> & { pc: string; system: PcView["system"]; cloud?: Pick<Drive, "s3"> };
const labelOf = (one: Target) => [machines.get(one.pc), one.title].filter(Boolean).join("  ");
let targets = new Map<string, Target>();
const keyOf = (pc: string, depot: string) => JSON.stringify([pc, depot]);
export function copyTargets(list: PcView[], depots: Record<string, DepotView[]>) {
  targets = new Map();
  machines.clear();
  if (!now.jobs.length) return;
  for (const pc of list) {
    machines.set(pc.id, pc.name);
    for (const { id, copy, title, lacks, room, drive } of depots[pc.id] ?? []) {
      const cloud = drive && (drive.s3 ? { s3: { kind: drive.s3.kind } as Drive["s3"] } : {});
      if (copy) targets.set(keyOf(pc.id, id), { pc: pc.id, system: pc.system, id, title, lacks: pc.online ? lacks : "연결 끊김", room, cloud });
    }
  }
}
export function forgetTransfers(id?: string, pc?: string) {
  for (const [job, route] of routes) if (job === id || (pc && (route.from === pc || route.to === pc))) stopBringing(job);
  if (id) {
    copied.delete(id);
  }
  for (const item of guests) if (item.id === id || item.pc === pc) guests.delete(item);
}

export function removeVisitor(pc: string, id: string, place: string, name: string) {
  const item = [...guests].find((g) => g.pc === pc && g.id === id && g.place === place && g.name === name);
  if (!item) throw new Error("없는 백업 파일");
  guests.delete(item);
  window.dispatchEvent(new CustomEvent("copies-changed", { detail: id }));
  set({});
  return item.bytes;
}

export function visitors(pc: string) {
  return [...guests].flatMap((item) => {
    if (item.pc !== pc) return [];
    const job = now.jobs.find((j) => j.id === item.id), target = targets.get(keyOf(pc, item.depot));
    if (!job || !target || target.lacks) return [];
    const { id, name, bytes, place, at, depot } = item;
    const spot = { id: place, name: target.title, total: null, free: null, days: null };
    const guest = { name: job.name, type: job.type, pc: "가상", title: labelOf(target), dir: target.system === "windows" && !target.cloud ? "E:\\virtual\\copies" : "/virtual/copies", ...(target.cloud && { drive: { ...target.cloud, folder: "/virtual/copies" } }) };
    return [{ pc, spot, file: { job: id, guest, spot: place, place, depot, name, bytes, at, last: false, others: 0, state: "ok" as const } }];
  });
}

export function virtualCopies(job: JobView, pc: string): StoredCopy[] {
  const own = pc === (job.pc ?? "") ? copiesOf(job).flatMap(({ store, files }) =>
    files.map((e) => ({ title: store.title, name: fileOf(e.message)!, made: e.at, bytes: e.size }))) : [];
  const received = [...guests].flatMap((g) => {
    const target = targets.get(keyOf(g.pc, g.depot));
    return g.id === job.id && g.pc === pc && target ? [{ title: target.title, name: g.name, made: g.at, bytes: g.bytes }] : [];
  });
  return [...own, ...received];
}

// A new mark on the card points to the same simulated copy that the file tab shows.
export function copyMarks(job: JobView) {
  const marks = new Map<string, { id: string; drive?: Pick<Drive, "s3">; title: string }[]>();
  if (!job.id.startsWith(OURS)) return marks;
  for (const store of storesAnswer(job).stores) {
    const place = targets.get(store.id);
    for (const name of store.has ?? []) {
      const list = marks.get(name) ?? [];
      list.push({ id: store.id, title: store.title, drive: place?.cloud });
      marks.set(name, list);
    }
  }
  return marks;
}

export function simulate(id: string, source: Spot, pc: string, depot: string, move: boolean) {
  if (source.file.job !== id) throw new Error("없는 백업");
  transfer(id, [source.file.name], source.id, source.pc, pc, depot, move, source);
}

// Keep events in this browser. In particular, never append to a PC's activity or backup log.
function transfer(id: string, names: string[], from: string, origin: string, pc: string, depot: string, move: boolean, spot?: Spot, overwrite = false) {
  const job = now.jobs.find((j) => j.id === id);
  if (!job || !id.startsWith(OURS)) throw new Error("없는 백업");
  if (!names.length) throw new Error("없는 백업 파일");
  if (routes.has(id)) throw new Error("진행 중");
  const key = keyOf(pc, depot), title = targets.get(key)?.title ?? "", began = Date.now();
  const primary = from === FIRST_PLACE, home = job.pc ?? "";
  const destination = targets.get(key), targetName = destination && labelOf(destination);
  const sourceName = [!spot?.file.guest && machines.get(origin), spot?.name || (primary ? tr("백업 파일") : tr("복사본"))].filter(Boolean).join("  ");
  const show = (copying: NonNullable<JobView["copying"]>) => {
    change(id, { copying });
    drawTransfer(job, { ...copying, to: targetName ?? title }, origin ? machines.get(origin) : undefined);
  };
  const action = tr(move ? "이동" : "복사");
  const view = { file: spot?.file.name, kind: move ? "move" as const : "copy" as const, to: title, nth: 1, of: names.length, waiting: false };
  const note = (tone: "ok" | "off" | "failed", reason: string, size?: number) => {
    const at = new Date().toISOString(), key = `${OURS}transfer-${++sequence}`;
    const name = `[${tr("가상")}] ${job.name.replace(/^가상 /, "")}`;
    const text = [action, tr(tone === "ok" ? "완료" : tone === "off" ? "취소됨" : "실패"), tone === "failed" && tr(reason), targetName].filter(Boolean).join("  ");
    const act = { id: key, job: id, name, at, text, tone };
    const rec: Rec = { id: key, at, name, type: job.type, kinds: ["copy"], text, end: tone, ms: Date.now() - began, size,
      facts: [["파일 이름", names.join(", ")], [primary ? "원본 파일" : "복사본", sourceName], ["영구 저장소", targetName ?? title]] };
    set({ transfers: [{ pc: home, act, rec }, ...now.transfers] });
    return at;
  };
  // Recheck the live source and destination for each file, including after a move.
  const result = new TransferResult();
  let size = 0, next = 0;
  const send = (name: string) => {
    const live = now.jobs.find((j) => j.id === id), target = targets.get(key);
    if (!live) throw new Error("없는 백업");
    if (live.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
    if (isBusy(live)) throw new Error("백업 중. 끝난 뒤 가능");
    if (!target || target.lacks) throw new Error(target?.lacks || "조회 불가");
    if (move && spot?.file.no) throw new Error(spot.file.no);
    if (now.pcs.some((p) => !p.online && (p.id === origin || p.id === pc))) throw new Error("연결 끊김");
    const local = copiesOf(live), foreign = [...guests];
    const linked = home === pc && local.find((one) => one.store.depot?.id === depot);
    const files = primary ? keptOf(live) : local.find((one) => one.place === from)?.files;
    const guest = foreign.find((g) => g.id === id && g.place === from && g.pc === origin && g.name === name);
    if (guest) {
      const originStore = targets.get(keyOf(guest.pc, guest.depot));
      if (!originStore || originStore.lacks) throw new Error(originStore?.lacks || "조회 불가");
    }
    const entry = guest ? { size: guest.bytes, at: guest.at } : origin === home && files?.find((e) => fileOf(e.message) === name);
    if (!entry || (primary && isLost(live)) || (spot && entry.at !== spot.file.at)) throw new Error("없는 백업 파일");
    const bytes = entry.size ?? 0, at = entry.at;
    const other = linked && linked.files.find((e) => fileOf(e.message) === name);
    const there = other ? { bytes: other.size ?? 0, at: other.at } : foreign.find((g) => g.id === id && g.pc === pc && g.depot === depot && g.name === name);
    const leave = () => {
      if (guest) guests.delete(guest);
      else if (primary) removeKept(live, name);
      else removeCopy(live, from, name);
    };
    if (there) {
      if (!sameCopy({ bytes: there.bytes, made: there.at }, { bytes, made: at })) throw new Error("같은 이름의 다른 파일");
      if (!overwrite) {
        if (!move || there === guest || (linked && linked.place === from)) { result.present++; return; }
        leave();
        result.done++;
        return;
      }
    }
    const disk = keyOf(pc, target.room?.disk || depot);
    const used = foreign.reduce((n, g) => g.disk === disk ? n + g.bytes : n, 0);
    if (target.room?.free != null && bytes + used + (linked ? size : 0) > target.room.free) throw new Error("용량 부족");
    if (linked) {
      const all = copied.get(id) ?? {}, store = linked.store.id;
      const saved = { ...entry, ok: true, message: name, durationMs: "durationMs" in entry ? entry.durationMs : 0 };
      copied.set(id, { ...all, [store]: [saved, ...(all[store] ?? []).filter((e) => fileOf(e.message) !== name)] });
    } else {
      if (there && "depot" in there) guests.delete(there);
      guests.add({ id, pc, depot, disk, place: `${STORE_PLACE}${OURS}${key}`, name, bytes, at });
    }
    if (move) leave();
    if (there) result.replaced++;
    else result.done++;
    size += bytes;
  };
  const lasts = Math.max(LASTS[1], names.length * LASTS[0]);
  const finish = (tone: "ok" | "off" | "failed", text: string, size?: number) => {
    clearInterval(timer);
    routes.delete(id);
    const at = note(tone, text, size);
    show({ ...view, share: tone === "ok" ? 1 : 0, ended: { good: tone === "ok", text, at } });
  };
  const timer = setInterval(() => {
    if (routes.get(id)?.timer !== timer) return;
    const share = Math.min(1, (Date.now() - began) / lasts);
    while (next < Math.floor(share * names.length)) {
      try { send(names[next]); } catch (e) { result.fail(e); }
      next++;
    }
    view.nth = Math.min(names.length, next + 1);
    if (share < 1) return show({ ...view, share });
    finish(result.failed ? "failed" : "ok", result.text(move), size);
  }, TICK);
  routes.set(id, { from: origin, to: pc, timer, stop: () => finish("off", "취소됨") });
  show({ ...view, share: 0 });
}
