import { FIRST_PLACE } from "../places";
import type { Rec } from "../records";
import { cloudName, gb, needsTemp, placeName } from "../steps";
import type { Act, JobView, LogEntry, RoomView, S3 } from "../types";
import type { Ends } from "../virtual-id";
import type { Drills } from "./drills";
import type { Others } from "./others";
import { Cards, pcId, QUEUED } from "./cards";
import type { Log } from "./log";
import type { Stores } from "./stores";
import type { Tasks } from "./disks";

// Developer mode: what there is only virtually. It lives in the memory of the program, one world for each administrator, until it is taken away, developer mode is switched off or the program ends. It is never written down, and nothing in this folder knows of a real backup, a disk or a cloud.

// A disk, or an account in a cloud. rest: what is on it that is no backup; copies: where copies lie.
export type Disk = { id: string; name: string; cloud?: { s3?: Pick<S3, "kind"> }; total: number; rest: number; copies?: true };
export type Pc = { id: string; name: string; online: boolean; behind: number; disks: Disk[]; left?: number }; // left: another number each time it went away; behind: by how many versions it is older
// What is wrong with one as it was asked for. noSource, noDest: the folder that cannot be opened, in the words of the card; changed: backup files that are not as the backup left them.
export type Fault = { noSource?: string; noDest?: string; changed?: string[] };
export type Drawn = JobView & { manual?: boolean; fault?: Fault; copies?: number }; // copies: another number when what was copied of it is different
export type Moved = { pc: string; act: Act; rec: Rec };

// all: from this number on every card of the rule waits for its turn, and so do those from lo to to, but not those of skip. some: those that wait besides, and whether only a test was asked for.
export type Line = { now?: string; some: Map<string, boolean>; all: number; lo: number; to: number; skip: Set<string> };

export class World {
  phone = false;
  pcs: Pc[] = [];
  moved: Moved[] = []; // what was copied and moved
  ends: Ends = "mixed";
  made = { cards: 0, pcs: 0, tasks: 0, moves: 0, left: 0 };
  logs = new Map<string, Log>(); // of the cards that are kept, see cards.ts: those of all others follow from the rule. The cards only have the latest
  logOf?: (n: number) => Log; // of a card by the rule
  goodOf?: (n: number, at: Date) => string; // what is said of a backup of it that went well
  outAfter?: (n: number, times: number) => LogEntry["out"]; // what the last of so many deleted
  sizeAfter?: (n: number, times: number) => number; // how big the next backup of such a card is, after so many
  readonly lines = new Map<string, Line>(); // by the PC: which of its cards run, one after the other
  jobs = new Cards(this.lines, (job) => liteOf(job));
  revs = new Map<string, number>(); // by the PC: another number when something on it is different
  plan = new Map<string, { until: number; fails: number; why: string; trial: boolean }>(); // of what runs: when its step ends, and at which step it goes wrong
  timer?: NodeJS.Timeout;
  drills!: Drills;
  stores!: Stores;
  tasks!: Tasks;
  others!: Others;
  stirred = new Set<string>(); // the PCs of which something is different since the pages were told
  rev = 0;
  done = 0; // another number when more is different than how far one is
  told?: () => void;
  readonly tr: { now: (text: string) => string };
  constructor(tr: { now: (text: string) => string } = { now: (text) => text }) { this.tr = tr; } // tr: into the language of the page, where a text is put together here
  run<T>(work: () => T) { return inside(this, work); }
}

export let w = new World();
// Everything here is done at once, without waiting for anything, so there is only one of them at a time.
export function inside<T>(world: World, work: () => T): T {
  const before = w;
  w = world;
  try { return work(); } finally { w = before; }
}

const RECENT = 3; // the same as LOG_KEEP in store.ts
// quiet: only how far one is.
export const stir = (pc = "", quiet = false) => { if (!quiet) w.done++; w.stirred.add(pc); w.revs.set(pc, (w.revs.get(pc) ?? 0) + 1); w.jobs.changed(pc); w.rev++; w.told?.(); };
export const cardsOn = (pc = ""): Drawn[] => w.jobs.list(pc);
export const logOf = (id: string): Log | undefined => { const own = w.logs.get(id); if (own) return own; const n = w.jobs.plain(id); return n < 0 ? undefined : w.logOf!(n); };
export const copiedOf = (id: string): Record<string, LogEntry[]> => {
  const own = w.stores.copied.get(id), n = own ? -1 : w.jobs.plain(id);
  if (n < 0) return own ?? {};
  const { cards } = w.jobs.rule!, p = Math.floor(n / cards), gone = w.jobs.small.get(p)?.copies?.[n - p * cards] ?? 0, all = w.jobs.modelOf(n).copied;
  return gone ? leftOf(all, gone) : all;
};
// Of the copies those that are not gone: a bit for each, all of one store before those of the next.
export function leftOf(all: Record<string, LogEntry[]>, gone: number) { let bit = 0; return Object.fromEntries(Object.entries(all).map(([store, files]) => [store, files.filter(() => !(gone & (1 << bit++)))])); }
// From here on this card is kept as it is, with its log and its files: something happens to it alone.
export function keep(id: string): Drawn | undefined {
  const n = w.jobs.plain(id);
  if (n < 0) return w.jobs.own.get(id);
  const job = w.jobs.bare(n), log = logOf(id)!.clone(), copied = copiedOf(id), drills = w.drills.ownOf(id);
  if (!w.jobs.busy.has(id) && w.jobs.waits(n)) { w.jobs.busy.set(id, QUEUED); w.lines.get(job.pc!)!.some.set(id, false); }
  w.logs.set(id, log);
  w.stores.copied.set(id, copied);
  if (drills) w.drills.by.set(id, drills);
  w.jobs.set(id, job);
  return job;
}
export function put(job: Drawn) {
  keep(job.id);
  w.jobs.set(job.id, job);
  stir(job.pc);
}
export function drop(id: string) {
  const job = w.jobs.get(id);
  if (!job) return;
  const line = w.lines.get(job.pc ?? "");
  if (line) { line.some.delete(id); if (line.now === id) line.now = undefined; }
  w.jobs.delete(id);
  w.logs.delete(id);
  w.plan.delete(id);
  stir(job.pc);
}
export const change = (id: string, next: Partial<Drawn>) => { const job = keep(id); if (job) put({ ...job, ...next }); };
let known: { of: Pc[]; by: Map<string, Pc> } | undefined;
export const pcOf = (id?: string) => { if (known?.of !== w.pcs) known = { of: w.pcs, by: new Map(w.pcs.map((p) => [p.id, p])) }; return id === undefined ? undefined : known.by.get(id); };
export const recent = (log: Log): LogEntry[] => log.latest(RECENT);

export const between = (from: number, to: number) => from + Math.random() * (to - from);
export const one = <T,>(all: T[]): T => all[Math.floor(Math.random() * all.length)];
export const isBusy = ({ status }: JobView) => status === "running" || status === "queued";
export const faultOf = (job: JobView): Fault => (job as Drawn).fault ?? {};
export const isLost = (job: JobView) => !!faultOf(job).noDest || (!!job.drive && job.drive.connection !== "ok");

// The backups of one that are still kept, the newest first.
export const keptOf = (job: JobView): LogEntry[] => logOf(job.id)?.keptFiles(job.count ?? 0) ?? [];
export const keptSize = (job: JobView) => logOf(job.id)?.keptSize(job.count ?? 0) ?? 0;
export const sumOf = (log: LogEntry[]) => log.reduce((n, e) => n + (e.size ?? 0), 0);

export const SAVES = "D:", MAKES = "C:", SHARE = "\\\\virtual-nas"; // SHARE: a folder in the network that is not there
export const diskOf = (job: JobView) => (faultOf(job).noDest ? SHARE : job.drive ? `cloud ${job.drive.s3?.kind ?? "google"}` : SAVES);
export const subOf = ({ depot, name }: JobView) => depot?.sub ?? name; // its folder in a store

// What a card counts for on the disks of its PC, without all that is told of it.
export type Lite = { disk: string; temp: boolean; size: number; keep: number; count: number; kept: number; copied: number; busy: boolean };
export const liteOf = (job: Drawn): Lite => ({ disk: diskOf(job), temp: needsTemp(job), size: job.size ?? 0, keep: job.keep, count: job.count ?? 0, kept: keptSize(job), copied: Object.values(copiedOf(job.id)).reduce((n, files) => n + sumOf(files), 0), busy: isBusy(job) });
export type Tally = { used: number; stay: number; most: number; cards: number; busy: boolean };
const SPARE = 1.2; // one can be bigger than the last: the same as in room.ts
const tallies = new WeakMap<World, Map<string, { rev: number; by: Map<string, Tally>; copied: number }>>();
// How much is on each disk of a PC. It stays for as long as nothing there is different.
export function tallyOf(pc: string) {
  let known = tallies.get(w);
  if (!known) tallies.set(w, known = new Map());
  const rev = w.revs.get(pc) ?? 0, was = known.get(pc);
  if (was?.rev === rev) return was;
  const by = new Map<string, Tally>(), at = (id: string) => { let its = by.get(id); if (!its) by.set(id, its = { used: 0, stay: 0, most: 0, cards: 0, busy: false }); return its; };
  let copied = 0;
  for (const one of w.jobs.lites(pc)) {
    const size = one.size * SPARE, its = at(one.disk);
    its.used += one.kept; its.stay += Math.max(0, one.keep - one.count) * size; its.most = Math.max(its.most, size); its.cards++; its.busy ||= one.busy;
    if (one.temp) { const temp = at(MAKES); temp.most = Math.max(temp.most, size); temp.cards++; temp.busy ||= one.busy; }
    copied += one.copied;
  }
  const now = { rev, by, copied };
  if (known.size > 2000) known.clear();
  known.set(pc, now);
  return now;
}
export const freeOf = (disk: Disk, pc: string) => { const { by, copied } = tallyOf(pc); return Math.max(0, disk.total - disk.rest - (disk.id === MAKES ? 0 : by.get(disk.id)?.used ?? 0) - (disk.copies ? copied : 0)); };

// How much room there is for each on one PC, and what that makes of them. Counted as room.ts does, from the virtual files: when one is deleted, there is more.
// quiet: as if nothing ran there.
export function roomsOn(pc: Pc, quiet = false): (job: Drawn) => JobView {
  const { by } = tallyOf(pc.id), room = new Map<string, { total: number; free: number; need: number; cards: number; busy: boolean }>();
  for (const disk of pc.disks) { const its = by.get(disk.id); room.set(disk.id, { total: disk.total, free: freeOf(disk, pc.id), need: (its?.stay ?? 0) + (its?.most ?? 0), cards: its?.cards ?? 0, busy: !quiet && !!its?.busy }); }
  const stores = pc.disks.find((d) => d.copies), left = stores && room.get(stores.id);
  const copies = (job: Drawn) => (left ? Object.fromEntries((job.stores ?? []).map(({ id }) => [`store ${id}`, { total: left.total, free: left.free, known: true, need: null, more: 0, short: 0 } satisfies RoomView])) : {});
  return (job) => {
    const at = (id: string): RoomView => {
      const { total, free, need, cards, busy } = room.get(id)!;
      return { total, free, known: true, need, more: Math.max(0, need - free), short: busy ? 0 : free < (job.size ?? 0) * SPARE ? 2 : free < need ? 1 : 0, cards, disk: `${pc.id} ${id}` };
    };
    // A permanent store: only to be seen, as in room.ts.
    const rooms: Record<string, RoomView> = { ...(!job.placeOff && !isLost(job) && { [job.placeId ?? FIRST_PLACE]: at(diskOf(job)) }), ...(needsTemp(job) && { temp: at(MAKES) }), ...copies(job) };
    if (isBusy(job)) return { ...job, rooms };
    if (job.wrong) return { ...job, rooms: {} };
    const { noSource } = faultOf(job);
    if (noSource) return { ...job, rooms, status: "disconnected", detail: noSource };
    if (!job.placeOff && isLost(job)) return { ...job, rooms, status: "disconnected", detail: lostText(job) };
    const full = Object.entries(rooms).find(([, r]) => r.short === 2);
    return full ? { ...job, rooms, status: "space", detail: `${placeName(job, full[0])} 용량 부족. 약 ${gb(full[1].more)} 더 필요` } : { ...job, rooms };
  };
}
export const lostText = (job: JobView) => faultOf(job).noDest ?? (job.drive?.s3 ? `${cloudName(job.drive)} 연결 끊김. 설정에서 다시 연결 필요` : "구글 드라이브 API 연결 끊김. 설정에서 다시 연결 필요");
// The cards of one PC as the page shows them, or one of them. Those that are on none stay as they are.
export const shownOn = (pc: string): JobView[] => { const its = pcOf(pc); return its ? cardsOn(pc).map(roomsOn(its)) : cardsOn(pc); };
export const shown = (id: string): JobView | undefined => { const job = w.jobs.get(id), pc = pcOf(job?.pc); return job && pc ? roomsOn(pc)(job) : job; };
export { pcId };
