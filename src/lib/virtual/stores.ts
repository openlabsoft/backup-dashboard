import { sameCopy, type StoredCopy } from "../copy-identity";
import { Operations } from "../operations";
import { FIRST_PLACE, STORE_PLACE, titleOf } from "../places";
import type { Standing } from "../disk-moves";
import type { Rec } from "../records";
import type { Shelved } from "../shelves";
import { cloudName, fileOf } from "../steps";
import { CHANGED } from "../swap";
import { TransferResult } from "../transfer-result";
import type { Copying, Depot, DepotView, Drive, JobType, JobView, LogEntry, PcView, StoreView } from "../types";
import { OURS } from "../virtual-id";
import { sameFolder } from "../validate";
import { DROPBOX, GOOGLE } from "./scene";
import { change, copiedOf, type Disk, diskOf, freeOf, isBusy, isLost, keep, logOf, type Pc, pcOf, stir, subOf, w } from "./world";

// The stores of virtual PCs, what was copied there, and copying and moving. The copy stores of real PCs can be chosen too: nothing is ever written there, that a copy lies in them is known only here.
export const COPIES = "E:"; // the disk both copy stores are on
const DISK = "백업용 디스크";
const TICK = 80, LASTS = [500, 1500]; // ms: for each file, and at least
const SHELVES = [["copy", "외장 하드", "E:\\copy"], ["archive", "보관함", "E:\\archive"]] as const;
export const idOf = (pc: string, which: string) => `${OURS}store-${pc.slice(OURS.length)}-${which.replace(/\W+/g, "-")}`;

// Copies on another PC than the one of their card. They are only shown there: never part of what is on its disks.
type Guest = { id: string; pc: string; depot: string; place: string; disk: string; name: string; bytes: number; at: string };
type Target = Pick<DepotView, "id" | "title" | "lacks" | "room"> & { pc: string; system: PcView["system"]; cloud?: Pick<Drive, "s3"> };
type Route = { from: string; to: string; timer: NodeJS.Timeout; stop: () => void };
export type Going = { job: { id: string; name: string; type: JobType; pc?: string }; copying: Copying; origin?: string };
// The PCs there really are, with their copy stores: only names and how much room there is. Told by whoever knows them, see answer.ts.
export type Real = { list: PcView[]; depots: Record<string, DepotView[]> };

export class Stores {
  readonly edits = new Map<string, Map<string, DepotView | null>>();
  readonly copied = new Map<string, Record<string, LogEntry[]>>(); // by the card and the store, the newest first
  readonly guests = new Set<Guest>();
  readonly routes = new Map<string, Route>();
  readonly operations = new Operations();
  readonly going = new Map<string, Going>(); // the last one of each card
  private readonly real: () => Real;
  constructor(real: () => Real) { this.real = real; }

  names() { return new Map([...this.real().list, ...w.pcs].map(({ id, name }) => [id, name])); }
  private offered(pc: string, system: PcView["system"], online: boolean, stores: DepotView[]): [string, Target][] {
    return stores.flatMap(({ id, copy, title, lacks, room, drive }) => {
      if (!copy) return [];
      const cloud = drive && (drive.s3 ? { s3: { kind: drive.s3.kind } as Drive["s3"] } : {});
      return [[keyOf(pc, id), { pc, system, id, title, lacks: online ? lacks : "연결 끊김", room, cloud }]];
    });
  }
  targets() {
    const { list, depots } = this.real();
    return new Map([...list.flatMap((pc) => this.offered(pc.id, pc.system, pc.online, depots[pc.id] ?? [])), ...w.pcs.flatMap((pc) => this.offered(pc.id, "windows", pc.online, depotsOf(pc)))]);
  }
  target(key: string) {
    let id = "";
    try { [id] = JSON.parse(key) as [string]; } catch { return undefined; }
    const pc = pcOf(id), { list, depots } = this.real(), its = pc ? undefined : list.find((one) => one.id === id);
    return new Map(pc ? this.offered(id, "windows", pc.online, depotsOf(pc)) : its ? this.offered(id, its.system, its.online, depots[id] ?? []) : []).get(key);
  }
  label(one: Target) { return [this.names().get(one.pc), one.title].filter(Boolean).join("  "); }
  forget(id?: string, pc?: string) {
    for (const [job, route] of this.routes) if (job === id || (pc && (route.from === pc || route.to === pc))) route.stop();
    if (pc) this.edits.delete(pc);
    if (id) { this.copied.delete(id); this.going.delete(id); }
    for (const item of this.guests) if (item.id === id || item.pc === pc) this.guests.delete(item);
  }
  end() { for (const { timer } of this.routes.values()) clearInterval(timer); this.routes.clear(); }
}
// Some of the newest ones are there already.
export const copiesFor = (nth: number, names: LogEntry[]) => ({ copy: names.slice(0, 2 + (nth % 3)), ...(nth % 2 === 0 && { archive: names.slice(1, 3) }) });
const keyOf = (pc: string, depot: string) => JSON.stringify([pc, depot]);
// The copies of a card are others without a change to the card itself.
const recopied = (id: string) => { const job = w.jobs.get(id); if (job) change(id, { copies: (job.copies ?? 0) + 1 }); };

// The links a new card gets: to the store it saves to, and to both copy stores.
export const linksOf = (pc: string, name: string, drive?: Drive): Pick<JobView, "depot" | "stores"> => ({
  depot: { id: idOf(pc, diskOf({ drive } as JobView)), sub: name, name: drive ? cloudName(drive) : DISK },
  stores: SHELVES.map(([which, title, dest]) => ({ id: which, name: "", dest, depot: { id: idOf(pc, which), sub: name, name: title } })),
});

export const copiesOf = (job: JobView): { store: StoreView; place: string; files: LogEntry[] }[] => (job.stores ?? []).map((store) => ({
  store: { ...store, title: store.depot?.name || SHELVES.find(([which]) => which === store.id)![1] }, place: `${STORE_PLACE}${store.id} ${store.depot?.sub ?? subOf(job)}`,
  files: copiedOf(job.id)[store.id] ?? [],
}));
export function removeCopy(job: JobView, place: string, name: string) {
  keep(job.id);
  const its = copiesOf(job).find((one) => one.place === place), all = w.stores.copied.get(job.id);
  if (!its?.files.some((e) => fileOf(e.message) === name)) throw new Error("없는 백업 파일");
  w.stores.copied.set(job.id, { ...all, [its.store.id]: all![its.store.id].filter((one) => fileOf(one.message) !== name) });
  recopied(job.id);
}

// Their ids alone, without how much room there is.
export function depotIds(pc: Pc): string[] {
  const all = new Set([...pc.disks.filter((d) => d.id === "D:" || d.cloud).map((d) => idOf(pc.id, d.id)), ...SHELVES.map(([which]) => idOf(pc.id, which))]);
  for (const [id, edit] of w.stores.edits.get(pc.id) ?? []) if (edit) all.add(id); else all.delete(id);
  return [...all];
}
// The cloud of a store is that of the first card with it.
export function depotsOf(pc: Pc): DepotView[] {
  const room = (disk?: Disk) => (disk ? { total: disk.total, free: freeOf(disk, pc.id), known: true, need: 0, more: 0, short: 0 as const, cards: 0, disk: `${pc.id} ${disk.id}` } : undefined);
  const driveOf = (id: string) => { for (const job of w.jobs.owned(pc.id).values()) if (job.depot?.id === id && job.drive) return job.drive; };
  const defaults = [
    ...pc.disks.filter((d) => d.id === "D:" || d.cloud).map((d): DepotView => {
      const id = idOf(pc.id, d.id), drive = d.cloud && driveOf(id), name = d.cloud ? cloudName(d.cloud) : DISK;
      return { id, pc: pc.id, name, title: name, copy: false, dest: d.cloud ? "" : "D:\\virtual", ...(d.cloud && { drive: drive ?? (d.cloud.s3 ? DROPBOX : GOOGLE) }), lacks: drive && drive.connection !== "ok" ? "연결 필요" : "", room: room(d), uses: [] };
    }),
    ...SHELVES.map(([which, name, dest]): DepotView => { const id = idOf(pc.id, which); return { id, pc: pc.id, name, title: name, copy: true, dest, lacks: "", room: room(pc.disks.find((d) => d.id === COPIES)), uses: [] }; }),
  ];
  const edits = w.stores.edits.get(pc.id);
  if (!edits) return defaults;
  const all = new Map(defaults.map(d => [d.id, d]));
  for (const [id, edit] of edits) {
    if (!edit) all.delete(id);
    else all.set(id, { ...edit, room: room(pc.disks.find(d => d.id === (edit.drive ? "cloud " + (edit.drive.s3?.kind ?? "google") : edit.copy ? COPIES : "D:"))) });
  }
  const list = [...all.values()];
  return list.map((one) => ({ ...one, same: sameFolder(list as Depot[], one as Depot).map((d) => d.id) }));
}

// The checkboxes under the card and the single-file chooser use the same destinations.
export function storesFor(job: JobView): (StoreView & { drive?: Pick<Drive, "s3"> })[] {
  const own = copiesOf(job), stores = w.stores;
  return [...stores.targets()].map(([key, target]) => {
    const link = target.pc === (job.pc ?? "") && own.find((s) => s.store.depot?.id === target.id);
    const title = stores.label(target);
    if (link) return { ...link.store, title, drive: target.cloud, has: link.files.map((e) => fileOf(e.message)!) };
    return { id: key, name: title, title, drive: target.cloud, dest: job.pc ? "E:\\virtual\\copies" : "/virtual/copies", has: [...stores.guests].filter((g) => g.id === job.id && g.pc === target.pc && g.depot === target.id).map((g) => g.name) };
  });
}
export function storesAnswer(job: JobView, few: boolean) {
  const all = storesFor(job);
  return { moveMany: true, overwrite: true, stores: few ? all.map(({ has, ...store }) => ({ ...store, many: has?.length ?? 0 })) : all };
}

export function bring(job: JobView, names: string[], store: string, move = false, overwrite = false) {
  const link = job.stores?.find((s) => s.id === store)?.depot;
  const target = w.stores.target(link ? keyOf(job.pc ?? "", link.id) : store);
  if (!target) throw new Error("없는 영구 저장소");
  transfer(job.id, [...new Set(names)], FIRST_PLACE, job.pc ?? "", target.pc, target.id, move, false, overwrite);
}

type One = { from: string; name: string; store?: string; depot?: string; over?: string };
const depotOf = (job: JobView, { store, depot }: One) => {
  const to = depot ?? job.stores?.find((s) => s.id === store)?.depot?.id;
  if (!to) throw new Error("없는 영구 저장소");
  return to;
};
export const carry = (job: JobView, one: One, move: boolean) => transfer(job.id, [one.name], one.from, job.pc ?? "", job.pc ?? "", depotOf(job, one), move, false, false, one.over);
export const carried = (job: JobView, one: One) => standing(job.id, { ...one, pc: job.pc ?? "", to: job.pc ?? "", depot: depotOf(job, one) });
// One file from the very place it lies at to a store of any PC.
type Sent = { from: string; name: string; pc: string; to: string; depot: string; over?: string };
export const send = (id: string, { from, name, pc, to, depot, over }: Sent, move: boolean) => transfer(id, [name], from, pc, to, depot, move, true, false, over);

// A file, and what lies in that store already under its name.
function pairOf(job: JobView, { from, name, pc: origin, to: pc, depot }: Sent) {
  const primary = from === FIRST_PLACE, home = job.pc ?? "", local = copiesOf(job), foreign = [...w.stores.guests];
  const linked = home === pc && local.find((one) => one.store.depot?.id === depot);
  const guest = foreign.find((g) => g.id === job.id && g.place === from && g.pc === origin && g.name === name);
  const own = () => { if (!primary) return local.find((one) => one.place === from)?.files.find((e) => fileOf(e.message) === name); const e = logOf(job.id)?.file(name); return e && !e.gone && isKept(job, e) ? e : undefined; };
  const entry = guest ? { size: guest.bytes, at: guest.at } : origin === home ? own() : undefined;
  const other = linked ? linked.files.find((e) => fileOf(e.message) === name) : undefined;
  const there = other ? { bytes: other.size ?? 0, at: other.at } : foreign.find((g) => g.id === job.id && g.pc === pc && g.depot === depot && g.name === name);
  return { primary, foreign, linked, guest, entry, there, same: !!there && (there === guest || (!!linked && linked.place === from)) };
}
const markOf = ({ bytes, at }: { bytes: number; at: string }) => `${bytes} ${at}`;
export function standing(id: string, one: Sent): Standing {
  const job = w.jobs.get(id), { entry, there, same } = job ? pairOf(job, one) : {};
  if (!entry) throw new Error("없는 백업 파일");
  return there ? { sent: { bytes: entry.size ?? 0, at: entry.at }, there: { bytes: there.bytes, at: there.at, mark: markOf(there) }, ...(same && { same }) } : { there: null };
}

export function stopBringing(id: string) {
  const route = w.stores.routes.get(id);
  if (!route) throw new Error("복사 중이 아님");
  route.stop();
}

// Takes a backup away from where it was saved: from the log of its card, and with it from its virtual disk.
export function removeKept(job: JobView, name: string) {
  keep(job.id);
  const log = w.logs.get(job.id);
  if (!log?.remove(name)) throw new Error("없는 백업 파일");
  change(job.id, { count: (w.jobs.get(job.id)!.count ?? 1) - 1, log: log.latest(job.log.length) });
}

export function removeVisitor(pc: string, id: string, place: string, name: string) {
  const item = [...w.stores.guests].find((g) => g.pc === pc && g.id === id && g.place === place && g.name === name);
  if (!item) throw new Error("없는 백업 파일");
  w.stores.guests.delete(item);
  recopied(id);
  return item.bytes;
}

// on: the PC where it lies, which can be a real one.
export function visitors(): { files: (Shelved & { on: string })[]; spots: { id: string; name: string; total: null; free: null; days: null }[] } {
  const spots = new Map<string, { id: string; name: string; total: null; free: null; days: null }>();
  const files = [...w.stores.guests].flatMap((item) => {
    const job = w.jobs.get(item.id), target = w.stores.target(keyOf(item.pc, item.depot));
    if (!job || !target || target.lacks) return [];
    const { id, name, bytes, place, at, depot, pc } = item;
    spots.set(place, { id: place, name: target.title, total: null, free: null, days: null });
    const guest = { name: job.name, type: job.type, pc: "가상", title: w.stores.label(target), dir: target.system === "windows" && !target.cloud ? "E:\\virtual\\copies" : "/virtual/copies", ...(target.cloud && { drive: { ...target.cloud, folder: "/virtual/copies" } }) };
    return [{ job: id, on: pc, guest, spot: place, place, depot, name, bytes, at, last: false, others: 0, state: "ok" as const }];
  });
  return { files, spots: [...spots.values()] };
}

export function copiesOn(job: JobView, pc: string): StoredCopy[] {
  const own = pc === (job.pc ?? "") ? copiesOf(job).flatMap(({ store, files }) =>
    files.map((e) => ({ title: store.title, name: fileOf(e.message)!, made: e.at, bytes: e.size }))) : [];
  const received = [...w.stores.guests].flatMap((g) => {
    const target = w.stores.target(keyOf(g.pc, g.depot));
    return g.id === job.id && g.pc === pc && target ? [{ title: target.title, name: g.name, made: g.at, bytes: g.bytes }] : [];
  });
  return [...own, ...received];
}

// What happened is told only here: never in the activity or the log of a PC.
function transfer(id: string, names: string[], from: string, origin: string, pc: string, depot: string, move: boolean, single = false, overwrite = false, over?: string) {
  const job = w.jobs.get(id), world = w, { stores } = w, tr = w.tr.now;
  if (!job) throw new Error("없는 백업");
  if (!names.length) throw new Error("없는 백업 파일");
  if (stores.routes.has(id)) throw new Error("진행 중");
  const key = keyOf(pc, depot), destination = stores.target(key), title = destination?.title ?? "", began = Date.now();
  const primary = from === FIRST_PLACE, home = job.pc ?? "", machines = stores.names();
  const targetName = destination && stores.label(destination);
  const lodger = [...stores.guests].find((g) => g.id === id && g.place === from && g.pc === origin);
  const source = lodger ? stores.target(keyOf(lodger.pc, lodger.depot))?.title : primary ? job.drive ? cloudName(job.drive) : job.dest : copiesOf(job).find((one) => one.place === from)?.store.title;
  const sourceName = [!(single && lodger) && machines.get(origin), (single && source) || (primary ? tr("백업 파일") : tr("복사본"))].filter(Boolean).join("  ");
  let now: Copying;
  const show = (copying: Copying) => {
    now = copying;
    stores.going.set(id, { job: { id, name: job.name, type: job.type, pc: job.pc }, copying: { ...copying, to: targetName ?? title }, ...(origin && machines.get(origin) && { origin: machines.get(origin) }) });
    change(id, { copying });
  };
  const action = tr(move ? "이동" : "복사");
  const view = { file: single ? names[0] : undefined, from: single ? from : undefined, kind: move ? "move" as const : "copy" as const, to: title, nth: 1, of: names.length, waiting: false };
  const note = (tone: "ok" | "off" | "failed", reason: string, size?: number) => {
    const at = new Date().toISOString(), key = `${OURS}transfer-${++w.made.moves}`;
    const name = `[${tr("가상")}] ${job.name.replace(/^가상 /, "")}`;
    const text = [action, tr(tone === "ok" ? "완료" : tone === "off" ? "취소됨" : "실패"), tone === "failed" && tr(reason), targetName].filter(Boolean).join("  ");
    const act = { id: key, job: id, name, at, text, tone };
    const rec: Rec = { id: key, at, name, type: job.type, kinds: ["copy"], text, end: tone, ms: Date.now() - began, size,
      facts: [["파일 이름", names.join(", ")], [primary ? "원본 파일" : "복사본", sourceName], ["영구 저장소", targetName ?? title]] };
    w.moved = [{ pc: home, act, rec }, ...w.moved];
    stir(home);
    return at;
  };
  // The live source and destination are looked at again for each file, also after a move.
  const result = new TransferResult();
  let size = 0, next = 0;
  const send = (name: string) => {
    const live = keep(id) && w.jobs.get(id), target = stores.target(key);
    if (!live) throw new Error("없는 백업");
    if (live.method === "sync") throw new Error("동기화 백업은 복사와 이동 불가");
    if (isBusy(live)) throw new Error("백업 중. 끝난 뒤 가능");
    if (!target || target.lacks) throw new Error(target?.lacks || "조회 불가");
    if (move && primary && live.fault?.changed?.includes(name)) throw new Error("백업할 때와 내용이 달라 삭제 불가");
    if (w.pcs.some((p) => !p.online && (p.id === origin || p.id === pc))) throw new Error("연결 끊김");
    const { foreign, linked, guest, entry, there, same } = pairOf(live, { from, name, pc: origin, to: pc, depot });
    if (guest) {
      const originStore = stores.target(keyOf(guest.pc, guest.depot));
      if (!originStore || originStore.lacks) throw new Error(originStore?.lacks || "조회 불가");
    }
    if (!entry || (primary && isLost(live))) throw new Error("없는 백업 파일");
    const bytes = entry.size ?? 0, at = entry.at;
    const leave = () => {
      if (guest) stores.guests.delete(guest);
      else if (primary) removeKept(live, name);
      else removeCopy(live, from, name);
    };
    if (over) {
      if (same) throw new Error("이미 그 저장소에 있음");
      if (!there || markOf(there) !== over) throw new Error(CHANGED);
    } else if (there) {
      if (!sameCopy({ bytes: there.bytes, made: there.at }, { bytes, made: at })) throw new Error("같은 이름의 다른 파일");
      if (!overwrite) {
        if (!move || same) { result.present++; return; }
        leave();
        result.dropped++;
        return;
      }
    }
    const disk = keyOf(pc, target.room?.disk || depot);
    const used = foreign.reduce((n, g) => g.disk === disk ? n + g.bytes : n, 0);
    if (target.room?.free != null && bytes + used + (linked ? size : 0) > target.room.free) throw new Error("용량 부족");
    if (linked) {
      const all = copiedOf(id), store = linked.store.id;
      const saved = { ...entry, ok: true, message: name, durationMs: "durationMs" in entry ? entry.durationMs : 0 };
      stores.copied.set(id, { ...all, [store]: [saved, ...(all[store] ?? []).filter((e) => fileOf(e.message) !== name)] });
    } else {
      if (there && "depot" in there) stores.guests.delete(there);
      stores.guests.add({ id, pc, depot, disk, place: `${STORE_PLACE}${OURS}${key}`, name, bytes, at });
    }
    if (move) leave();
    if (there) result.replaced++;
    else result.done++;
    size += bytes;
  };
  // Nothing to copy when all of them are there: it is over at once, as on a real card.
  const at = home === pc ? copiesOf(job).find((one) => one.store.depot?.id === depot)?.files ?? [] : [];
  const idle = !move && !overwrite && !over && names.every((name) => at.some((e) => fileOf(e.message) === name) || [...stores.guests].some((g) => g.id === id && g.pc === pc && g.depot === depot && g.name === name));
  const lasts = Math.max(LASTS[1], names.length * LASTS[0]);
  const finish = (tone: "ok" | "off" | "failed", text: string, size?: number) => {
    clearInterval(timer);
    stores.routes.delete(id);
    const at = note(tone, text, size);
    show({ ...view, share: tone === "ok" ? 1 : 0, ended: { good: tone === "ok", text, at } });
    recopied(id);
  };
  const step = () => world.run(() => {
    if (stores.routes.get(id)?.timer !== timer) return;
    const share = idle ? 1 : Math.min(1, (Date.now() - began) / lasts);
    while (next < Math.floor(share * names.length)) {
      try { send(names[next]); } catch (e) { result.fail(e); }
      next++;
    }
    view.nth = Math.min(names.length, next + 1);
    if (share < 1) return show({ ...view, share });
    finish(result.failed ? "failed" : "ok", result.text(move), size);
  });
  const timer: NodeJS.Timeout = setInterval(step, TICK);
  stores.routes.set(id, { from: origin, to: pc, timer, stop: () => finish("off", "취소됨") });
  show({ ...view, share: 0 });
  const cross = pc !== origin, lies = lodger ? source : primary ? titleOf(job, job.placeId ?? FIRST_PLACE) : source;
  stores.operations.add({ pc: origin, act: view.kind, name: names.length === 1 ? names[0] : undefined,
    from: [cross && machines.get(origin), lies].filter(Boolean).join(" "), to: [cross && machines.get(pc), title].filter(Boolean).join(" ") },
  () => ({ count: names.length, share: now.share, ended: now.ended }));
  if (idle) step();
}
// Whether it is one of those that are still there: the older ones went to make room.
export const isKept = (job: JobView, { at }: Pick<LogEntry, "at">) => Date.parse(at) >= (logOf(job.id)?.keptSince(job.count ?? 0) ?? Infinity);
