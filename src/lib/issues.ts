import { FIXED } from "./fixed";
import { type Faults, news } from "./issue-news";
import { placesOf } from "./places";
import { alsoOf, cloudName, gb } from "./steps";
import { shared } from "./store";
import type { DepotView, JobView, PcView, RoomView } from "./types";
import { long } from "./virtual/crowd";
import { faultOf, roomsOn, type Pc, type World } from "./virtual/world";

export const kinds = ["디스크", "백업 실패", "잘못된 설정", "용량 부족", "PC 연결 끊김", "복원 테스트 실패", "알림 전송 실패"] as const;
type Kind = typeof kinds[number];
type Failure = { name: string; reason: string; since: number; began?: number };
// key: what tells it from all others, for as long as it is the same fault. It never leaves the program.
export type Issue = { key: string; virtual?: true; names?: string; name: string; type?: JobView["type"]; pc: string; kind: Kind; place?: string; reason: string; since?: number };
export type IssuePage = { count: number; page: number; pages: number; rows: (Omit<Issue, "key" | "virtual"> & { isNew?: true })[]; kinds: Kind[]; fresh: number }; // fresh: how many the member has not seen

const STARTING = 60 * 1000; // ms after a start in which the other PCs come back
const time = (at?: string) => at ? Date.parse(at) : undefined;
type Of = { rows: Issue[]; also: string[]; unsure: string[]; until: number }; // also, unsure: keys, see issue-news.ts
const virtual = new WeakMap<Pc, { rev: number } & Of>();
const keyOf = (pc: string, ...what: unknown[]) => JSON.stringify([pc, ...what]);

// A shared disk or connection can put the same warning on several cards.
// at: which PC, as it is in the keys.
export function onPc(at: string, pc: string, jobs: Iterable<JobView>, now: number, created?: number, depots: DepotView[] = []): Of {
  const rows: Issue[] = [], also: string[] = [], unsure: string[] = [], causes = new Set<string>();
  let until = Infinity;
  const stores = new Map(depots.map(d => [d.id, d]));
  const used = new Set<string>();
  const paths = new Map<string, { reason: string; place?: string; since: number; cards: Map<string, string>; label: string }>();
  function report(dir: string, fault: RoomView["pathFault"], job?: JobView, label = "") {
    if (!fault || fault.reason === "checking") return;
    const { drive, since } = fault;
    const key = keyOf(at, "디스크", drive ? "drive" : "folder", drive || (/^[a-z]:|^\\\\/i.test(dir) ? dir.toLowerCase() : dir));
    let row = paths.get(key);
    if (!row) {
      const reason = drive ? drive + " 드라이브 없음" : fault.reason === "missing" ? "폴더 없음" : "폴더를 읽을 수 없음";
      paths.set(key, row = { reason, place: drive ? undefined : dir, since, cards: new Map(), label });
    }
    row.since = Math.min(row.since, since);
    if (job) row.cards.set(job.id, job.name);
  }
  for (const job of jobs) {
    if (!job.enabled || job.returned) continue;
    const { name, type, drilled, status, detail } = job;
    // of: what the fault is of, when not of the card itself.
    const own = (kind: Kind, ...of: unknown[]) => keyOf(at, kind, ...(of.length ? of : [job.id]));
    function add(kind: Kind, key: string, reason: string, since?: number, place?: string, cause?: string) {
      if (cause && causes.has(cause)) return;
      if (cause) causes.add(cause);
      rows.push({ key, name, type, pc, kind, reason, since, place });
    }
    if (job.wrong?.length) add("잘못된 설정", own("잘못된 설정"), job.wrong.join(", "), created);
    if (job.draft || job.wrong?.length) continue;

    const places = placesOf(job), failed = job.log[0];
    const message = status === "failed" || status === "retry" ? detail || failed?.message || "" : failed?.message || detail;
    let covered = false, space = false;
    function check(id: string, dir: string, depot?: string) {
      const store = depot && stores.get(depot);
      if (depot) used.add(depot);
      const root = store && store.room?.pathFault;
      const fault = root || job.rooms?.[id]?.pathFault;
      if (!fault) return false;
      report(store && root ? store.dest : dir, fault, job);
      if (dir && message.includes(dir)) covered = true;
      return true;
    }
    if (faultOf(job).noSource) {
      report(job.source, { reason: "drive", drive: job.source.slice(0, 2), since: created ?? now }, job);
    } else if (job.source) check("source", job.source);
    alsoOf(job).forEach((dir, i) => check("also" + (i + 1), dir));
    if (job.tempDir) check("temp", job.tempDir);
    for (const store of job.stores ?? []) check("store " + store.id, store.dest, store.depot?.id);
    for (const cloud of job.cloudStores ?? []) {
      used.add(cloud.id);
      if (!stores.has(cloud.id)) stores.set(cloud.id, cloud);
    }
    for (const [i, one] of places.entries()) {
      const { id, drive, dest } = one;
      const step = job.stopped === "to" + i;
      if (one.placeOff) {
        if (step || (dest && message.includes(dest)) || (drive && message.includes(cloudName(drive)))) covered = true;
        continue;
      }
      const reported = !drive && check(id, dest, one.depot?.id);
      if (drive && one.depot) used.add(one.depot.id);
      const cloud = drive && cloudName(drive);
      const label = one.depot?.name || job.called?.[id] || cloud;
      const place = [label, drive ? drive.folder : dest].filter(Boolean).join(" ");
      const issue = job.placeIssues?.find((p) => p.id === id);
      const cut = drive && drive.connection !== "ok";
      const missing = !drive && ((!i && faultOf(job).noDest) || (status === "disconnected" && detail === "저장할 위치를 열 수 없음: " + dest));
      const problem = issue?.reason || (cut ? cloud + " 연결 안 됨" : missing ? "저장할 위치를 열 수 없음" : "");
      if (problem) {
        const key = cut ? "cloud " + (one.depot?.id || cloud + " " + (drive.joined ?? job.id)) : "place " + place + " " + problem;
        if (!reported) add("디스크", cut ? own("디스크", key, drive.joined ?? "") : own("디스크", drive ? "cloud" : "", one.depot?.id ?? "", drive ? drive.folder : dest), problem, issue?.since ?? created, place, key);
        if (step || message.includes(problem) || (dest && message.includes(dest)) ||
          (cloud && message.includes(cloud)) || (cut && (job.stopped === "drive" || job.stopped === "upload")) ||
          (!drive && message.includes("저장할 위치를 열 수 없음"))) covered = true;
      } else if (drive?.ends && drive.connection === "ok") {
        const soon = Date.parse(drive.ends) - FIXED.cutSoon;
        if (now > soon) add("디스크", own("디스크", "ends", cloud, drive.ends), "클라우드 연결 곧 끊김", soon, place, "ends " + cloud + drive.ends);
        else until = Math.min(until, soon);
      }
    }
    const busy = status === "running" || status === "queued"; // then its own files are in the way, and no room is told to be short
    const roomKey = (id: string) => {
      const one = places.find((p) => p.id === id);
      return own("용량 부족", ...(one ? [one.drive ? "cloud" : "", one.drive ? one.depot?.id ?? one.drive.folder : one.dest] : ["", job.tempDir ?? ""]));
    };
    for (const id of [...places.map((p) => p.id), "temp"]) if (busy || !job.rooms?.[id]?.known) unsure.push(roomKey(id));
    if (busy) unsure.push(own("용량 부족"));
    for (const [id, room] of Object.entries(job.rooms ?? {})) {
      if (room.short !== 2) continue;
      const one = places.find((p) => p.id === id);
      if (one?.placeOff || (!one && id !== "temp")) continue;
      const place = one ? (one.drive ? cloudName(one.drive) : one.dest) : job.tempDir || "중간 저장 폴더";
      add("용량 부족", roomKey(id), "약 " + gb(room.more) + " 더 필요", created, place, "space " + (room.disk || place));
      space = true;
    }
    if (!space && status === "space" && !covered && places.some((p) => !p.placeOff)) add("용량 부족", own("용량 부족"), detail, time(failed?.at));
    if (drilled?.result === "failed") add("복원 테스트 실패", own("복원 테스트 실패"), drilled.message, time(drilled.at));
    const lastFailed = !failed?.cancelled && (status === "failed" || status === "retry" || failed?.ok === false);
    const failing = own("백업 실패", job.id, job.lastSuccess ?? ""); // the same until a backup goes well
    if (lastFailed && covered) also.push(failing);
    if (lastFailed && !covered && status !== "cancelled" && !(status === "space" && (message === detail || message.includes("용량 부족")))) {
      add("백업 실패", failing, message, time(failed?.at));
    }
  }
  for (const store of stores.values()) {
    if (store.pending || (store.uses.length && !used.has(store.id))) continue;
    const { drive, title, dest } = store;
    if (!drive) {
      report(dest, store.room?.pathFault, undefined, title);
      continue;
    }
    const cloud = cloudName(drive), cut = drive.connection !== "ok";
    const soon = drive.ends ? Date.parse(drive.ends) - FIXED.cutSoon : Infinity;
    if (!cut && now <= soon) { until = Math.min(until, soon); continue; }
    const cause = cut ? "cloud " + store.id : "ends " + cloud + drive.ends;
    if (causes.has(cause)) continue;
    causes.add(cause);
    rows.push({ key: keyOf(at, "디스크", cause, drive.joined ?? ""), name: title, pc, kind: "디스크",
      reason: cut ? cloud + " 연결 안 됨" : "클라우드 연결 곧 끊김", since: cut ? created : soon });
  }
  for (const [key, { reason, place, since, cards, label }] of paths) {
    const name = !place || cards.size > 1 ? "백업 카드 " + cards.size + "개" : cards.values().next().value || label;
    const names = !place || cards.size > 1 ? [...cards.values()].join(", ") : undefined;
    rows.push({ key, name, names, pc, kind: "디스크", reason, place, since });
  }
  return { rows, also, unsure, until };
}

function simulated(world: World, pc: Pc, now: number) {
  const rev = world.revs.get(pc.id) ?? 0, known = virtual.get(pc);
  if (known && known.rev === rev && now <= known.until) return known;
  const show = roomsOn(pc);
  function* cards() {
    for (const id of world.jobs.ids(pc.id)) yield show(world.jobs.get(id)!);
  }
  const made = world.jobs.rule?.now, result = onPc(`${pc.id} ${made ?? ""}`, pc.name, cards(), now, made); // made: another situation has the same ids
  for (const row of result.rows) row.virtual = true;
  virtual.set(pc, { rev, ...result });
  return result;
}

export async function issuePage(pcs: PcView[], jobs: JobView[], world: World | undefined, wanted: number, filter = "", notices: (id: string) => Failure[] = () => [], who = "", visit = "", depots: Record<string, DepotView[]> = {}): Promise<IssuePage> {
  const rows: Issue[] = [], by = new Map<string, JobView[]>(), now = Date.now();
  for (const job of jobs) {
    const id = job.pc ?? "", group = by.get(id);
    if (group) group.push(job);
    else by.set(id, [job]);
  }
  const also = new Set<string>(), madeAlso = new Set<string>(), unsure = new Set<string>(), away = new Set<string>(); // made: of the virtual ones
  const take = (its: Of, made = false) => { for (const row of its.rows) rows.push(row); for (const key of its.also) (made ? madeAlso : also).add(key); for (const key of its.unsure) unsure.add(key); };
  function offline(at: string, pc: string, since?: number, left?: number) {
    away.add(at);
    const row: Issue = { key: keyOf(at, "PC 연결 끊김", left ?? since ?? ""), pc, name: pc, kind: "PC 연결 끊김", reason: "연결 끊김", since };
    rows.push(row);
    return row;
  }
  for (const pc of pcs) {
    if (!pc.online) { offline(pc.id, pc.name, time(pc.disconnectedAt)); continue; }
    take(onPc(pc.id, pc.name, by.get(pc.id) ?? [], now, undefined, depots[pc.id]));
    for (const { began, ...failure } of notices(pc.id)) rows.push({ ...failure, key: keyOf(pc.id, "알림 전송 실패", failure.name, began ?? ""), pc: pc.name, kind: "알림 전송 실패" });
  }
  if (world) await long(world, (function* () {
    for (const pc of world.pcs) {
      if (!pc.online) offline(`${pc.id} ${world.jobs.rule?.now ?? ""}`, pc.name, undefined, pc.left).virtual = true;
      else take(simulated(world, pc, now), true);
      yield;
    }
    const local = pcs.find((p) => !p.id);
    if (local) { const its = onPc("virtual", local.name, world.jobs.owned("").values(), now); for (const row of its.rows) row.virtual = true; take(its, true); }
  })());

  // What cannot be asked now is as it was. Without the time of its end nobody knows since when a PC is away: just after a start it may only not have come back yet.
  const starting = now - shared.started < STARTING;
  const faults = (made: boolean): Faults => ({
    now: new Set(rows.flatMap((r) => (!!r.virtual === made && !(starting && r.kind === "PC 연결 끊김" && r.since === undefined && !made) ? r.key : []))), also: made ? madeAlso : also,
    unsure: (key) => { if (unsure.has(key)) return true; const [pc, kind] = JSON.parse(key) as string[]; return kind !== "PC 연결 끊김" && away.has(pc); },
  });
  const { fresh, isNew } = await news(who, faults(false), world && { its: world, faults: faults(true) }, visit);

  const present = kinds.filter((kind) => kind === "디스크" || rows.some((r) => r.kind === kind));
  const selected = new Set(typeof filter === "string" ? filter.split(",") : []);
  const shown = filter ? rows.filter((r) => selected.has(r.kind)) : rows;
  shown.sort((a, b) => (b.since ?? 0) - (a.since ?? 0));
  const pages = Math.max(1, Math.ceil(shown.length / 10));
  const page = Number.isInteger(wanted) ? Math.max(1, Math.min(pages, wanted)) : 1;
  return { count: shown.length, page, pages, rows: shown.slice((page - 1) * 10, page * 10).map(({ key, virtual, ...row }) => ({ ...row, ...(isNew(key, !!virtual) && { isNew: true as const }) })), kinds: present, fresh };
}
