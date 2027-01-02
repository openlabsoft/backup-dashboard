import { PAGE } from "./pages";
import { depotViews } from "./depots";
import { readLog } from "./read-log";
import { createHash } from "node:crypto";
import os from "node:os";
import { as } from "./actor";
import { allStores, titled } from "./depot-place";
import { fills } from "./disk-full";
import type { Trend } from "./disk-trend";
import { FIXED } from "./fixed";
import { TREND } from "./full-in";
import { connection } from "./google";
import { type HoldView, holdOf } from "./hold";
import { kinds, onPc, type Issue } from "./issues";
import { list } from "./job-list";
import { mask } from "./log";
import { disks } from "./machine";
import { noticeFailures } from "./notify";
import { bossesView, contactOf, farView, stateOf, through, type Known } from "./pcs";
import { operations } from "./operations";
import { placesOf, titleOf } from "./places";
import { cardEggs, cardQuestion, peerCard, type CardAnswer } from "./relay-card";
import { type Counts, localCounts, peerCounts, together, virtualCounts } from "./relay-counts";
import { ownDrills } from "./relay-drill";
import { eggDetails, eggQuestion } from "./relay-egg";
import { filesState, knownEggs, peerEggs, readSums, viewEggs, withStored } from "./relay-eggs";
import { fileTotals, olderFiles, part, phoneRead, phoneStats, rowsIn, safe, sideIn, virtualList } from "./relay-read";
import { byCard, ownSafety, peerTold, phoneSafety, virtualOthers, virtualTold } from "./relay-safety";
import { peerTakes, phoneTakes, type TakesAnswer } from "./relay-takes";
import { combined, origin, partial, requestedIds, NoSides } from "./relay-selection";
import { virtualId, virtualPart, virtualPcs } from "./relay-virtual";
import { spotsOn } from "./virtual/disks";
import { depotsOf } from "./virtual/stores";
import { roomsOn, type World } from "./virtual/world";
import { system } from "./platform";
import { running } from "./version";
import { knownCapacity } from "./room";
import { nextTime } from "./schedule";
import { QUEUED } from "./status";
import { cloudName, outlook, steps } from "./steps";
import { shared, type Data } from "./store";
import type { DepotView, Drive, Job, JobView, Room } from "./types";

const label = (s: string, fallback: string) => /[\\/:@]|\b\d+(?:\.\d+){3}\b|\w+\.\w+\./.test(s) ? fallback : mask(s);
type Peer = Known["list"][number];
export const publicId = (p: Peer) => {
  const id = stateOf(p.id)?.phone?.id;
  return id && /^[0-9a-f-]{36}$/.test(id) ? id : p.id;
};
export const upgrade = "연결된 PC 버전업 필요";
export const offline = "PC 연결 끊김";
export class Unavailable extends Error {}
export function target(d: Data, pc: unknown) {
  if (pc === undefined || pc === d.relay?.pc) return;
  const matches = d.pcs?.list.filter(p => publicId(p) === pc);
  if (matches?.length !== 1 || !farView(matches[0]).online) throw new Unavailable(offline);
  return matches[0].id;
}

let measured = 0;
type Volume = { name: string; free: number; size: number; full?: Full };
let volumes: Volume[] = [], filling: Record<string, Trend> = {}; // filling: the clouds of this PC
// When it is full, as the page tells it: in how many days, or why that is not known. Never more than that from another PC.
export type Full = { days: number } | { state: "short"; have: number; of: number } | { state: "steady" };
export function fullOf(its?: Trend): Full | undefined {
  if (typeof its?.days === "number" && its.days >= 0) return { days: Math.floor(its.days) };
  if (its?.trend === "short") return { state: "short", have: Number(its.have) || 0, of: TREND.least };
  if (its?.trend === "steady") return { state: "steady" };
}
const withFull = (its?: Trend) => { const full = fullOf(its); return full && { full }; };
let holds = new Map<string, HoldView>(); // of the cards of this PC
let version: number | null = null; // of this dashboard
// When a backup last went well, null when none ever did. Missing for a card that is not set up yet, and when its PC does not say.
const withSuccess = ({ draft }: { draft?: unknown }, at?: string | null) => {
  if (draft || at === undefined) return;
  if (at === null) return { success: null };
  return Number.isFinite(Date.parse(at)) ? { success: new Date(at).toISOString() } : undefined;
};
const withHold = (hold?: HoldView) => hold && { hold };
let safety: Awaited<ReturnType<typeof ownSafety>> = {};
export async function relayPeer(d: Data, refresh = false) {
  if (refresh || Date.now() - measured >= FIXED.disk) {
    const its = await fills(d);
    volumes = (await disks()).map(({ name, total, free }, i) => ({
      name: /^[A-Z]:$/.test(name) ? name : "Disk " + (i + 1), size: total, free, ...withFull(its.disks[name]),
    }));
    filling = its.clouds;
    measured = Date.now();
  }
  await readSums(d);
  version = (await running)?.number ?? null;
  safety = await ownSafety(d).catch(() => safety);
  holds = new Map(d.jobs.some(job => d.usual?.[job.id]?.hold) ? (await list(d)).flatMap(job => { const hold = holdOf(job); return hold ? [[job.id, hold] as const] : []; }) : []);
  return { counts: await localCounts(d).catch(() => undefined), id: d.relay?.pc ?? d.bosses?.[0]?.id, ...safety, drills: await ownDrills(d), disks: volumes, filling, transfers: operations(), eggs: Object.fromEntries(d.jobs.map(job => [job.id, knownEggs(d, job)])) };
}

type Cloud = { id: string; pc: string; name: string; kind: string; state: "ok" | "soon" | "cut"; until?: string; free?: number; size?: number; full?: Full };
function clouds(pc: string, filling: Record<string, Trend> = {}) {
  const all = new Map<string, Cloud>();
  function add(key: string, name: string, drive?: Drive, room?: Room) {
    if (!drive) return;
    const id = createHash("sha256").update(pc + ":" + key).digest("hex").slice(0, 32);
    const old = all.get(id);
    const until = drive.ends && Number.isFinite(Date.parse(drive.ends)) ? new Date(drive.ends).toISOString() : undefined;
    const left = until ? Date.parse(until) - Date.now() : Infinity;
    const state = (drive.connection ?? connection(drive)) !== "ok" || left <= 0 ? "cut" : left <= FIXED.cutSoon ? "soon" : "ok";
    const kind = drive.s3?.kind ?? "google";
    const capacity = room ?? knownCapacity(drive);
    const entry: Cloud = old ?? { id, pc, name: label(name || cloudName(drive), cloudName(drive)), kind, state, until };
    if (typeof capacity?.free === "number") entry.free = capacity.free;
    if (typeof capacity?.total === "number") entry.size = capacity.total;
    Object.assign(entry, withFull(filling[key]));
    all.set(id, entry);
  }
  return { add, all, depot: (s: DepotView) => add(s.id, s.title, s.drive, s.room) };
}

type Translate = (text: string) => string;

// Same order and wording as the folded period in Schedule, without retention.
function cycleOf({ weekdays, days, time }: Job, tr: Translate) {
  let period: string;
  if (weekdays) {
    const picked = [1, 2, 3, 4, 5, 6, 0].filter(day => weekdays.includes(day));
    if (!picked.length) return;
    period = picked.length === 7 ? tr("매일") : picked.map(day => tr("일월화수목금토"[day])).join(" ");
  } else {
    if (!Number.isInteger(days) || days < 1) return;
    period = tr(days === 1 ? "매일" : `${days}일마다`);
  }
  const clock = time && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? " " + time : "";
  return Array.from(period + clock).slice(0, 80).join("");
}

function remoteCard(j: JobView, tr: Translate, virtual = false) {
  const last = j.log?.[0];
  const state = j.status === "queued" || j.status === "waiting" ? "waiting" : j.status === "running" ? "running"
    : last ? last.ok ? "ok" : "failed" : j.lastSuccess ? "ok" : "idle";
  return { ...viewEggs(j, virtual), ...withHold(holdOf(j)), ...withSuccess(j, j.lastSuccess), id: j.id, name: label(j.name, "Backup"), kind: j.type, on: j.enabled, state, cycle: cycleOf(j, tr),
    last: last && Number.isFinite(Date.parse(last.at) + last.durationMs) ? new Date(Date.parse(last.at) + last.durationMs).toISOString() : j.lastSuccess, next: j.next, size: j.size,
    error: state === "failed" ? last?.cancelled ? "백업 취소" : j.status === "space" ? "공간 부족" : "백업 실패" : "" };
}

export function summary(d: Data, tr: Translate) {
  const id = d.relay!.pc;
  const local = clouds(id, filling);
  const shelves = [{ id, name: label(os.hostname(), "PC"), lodgers: byCard(safety.lodgers) }, ...(d.pcs?.list ?? []).map(p => ({ id: p.id, name: label(p.name, "PC"), lodgers: byCard(stateOf(p.id)?.phone?.lodgers) }))];
  const safetyFor = (pc: string, card: string, its?: Record<string, import("./relay-safety").Told>) => phoneSafety(card, peerTold(its?.[card]), shelves.filter(one => one.id !== pc));
  for (const depot of allStores(d)) local.add(depot.id, titled(d.depots ?? [], depot), depot.drive);
  const cards = d.jobs.map(j => {
    for (const p of placesOf(j)) local.add(p.depot?.id ?? j.id + ":" + p.id, titleOf(j, p.id), p.drive);
    const last = d.state[j.id], due = nextTime(j, last);
    const state = last?.status === "running" ? last.phase === QUEUED ? "waiting" : "running"
      : last?.status === "ok" ? "ok" : last ? "failed" : j.enabled && !j.draft ? "waiting" : "idle";
    const error = state === "failed" ? (last.status === "cancelled" ? "백업 취소" : last.noSpace ? "공간 부족" : "백업 실패") : "";
    return { ...knownEggs(d, j), ...(!j.draft && safetyFor(id, j.id, safety.safety)), ...withHold(holds.get(j.id)), ...withSuccess(j, d.state[j.id]?.lastSuccess ?? null), id: j.id, name: label(j.name, "Backup"), kind: j.type, on: j.enabled, state, cycle: cycleOf(j, tr),
      last: last?.finishedAt ?? last?.lastSuccess ?? null, next: due ? new Date(due).toISOString() : null, size: last?.size ?? null, error };
  });
  const connections = [...local.all.values()];
  const others = (d.pcs?.list ?? []).map(p => {
    const peer = farView(p), known = stateOf(p.id), jobs = known?.jobs ?? [], id = publicId(p);
    const remote = clouds(id, known?.phone?.filling);
    known?.depots?.forEach(remote.depot);
    for (const j of jobs) {
      j.cloudStores?.forEach(remote.depot);
      for (const place of placesOf(j)) remote.add(place.depot?.id ?? j.id + ":" + place.id, titleOf(j, place.id), place.drive, j.rooms?.[place.id]);
    }
    connections.push(...remote.all.values());
    const disks = (known?.phone?.disks ?? []).map(({ name, free, size, full }, i) => ({ name: /^[A-Z]:$/.test(name) ? name : "Disk " + (i + 1), free, size, ...withFull(full && { days: "days" in full ? full.days : null, ...("state" in full && { trend: full.state, ...(full.state === "short" && { have: full.have }) }) }) }));
    return { id, name: label(p.name, "PC"), self: false, system: p.system, version: peer.version ?? null, connected: peer.online, seen: contactOf(p.id) ?? peer.disconnectedAt ?? p.away ?? null, disks, cards: jobs.map(j => ({ ...remoteCard(j, tr), ...withStored(j.id, peerEggs(known?.phone?.eggs?.[j.id])), ...(!j.draft && safetyFor(p.id, j.id, known?.phone?.safety)) })) };
  });
  const self = { id, name: label(os.hostname(), "PC"), self: true, system, version, connected: true, seen: null, disks: volumes, cards };
  // Those that look after this PC. Never how they are reached.
  const bosses = bossesView(d.bosses).slice(0, PAGE).map(({ id, name, online }) => ({ id, name: label(name, "PC"), online }));
  return { v: 2, bosses, files: !!d.notify?.phone?.files, add: !!d.notify?.phone?.add, plan: !!d.notify?.phone?.plan, unlink: !!d.notify?.phone?.unlink, pcs: [self, ...others], clouds: connections };
}

export function virtualSummary(d: Data, world: World, tr: Translate) {
  return world.run(() => {
    const others = virtualOthers(world, name => label(name, "PC"));
    const cards = (pc: string) => { const part = virtualPart(world, pc); return part.jobs.map(j => ({ ...remoteCard(j, tr, true), ...filesState(virtualList(d, part, j)), ...phoneSafety(j.id, virtualTold(pc, j), others(pc)), virtual: true })); };
    const connections: Cloud[] = [];
    const pcs = virtualPcs(world).map(pc => {
      const remote = clouds(pc.id);
      depotsOf(pc).filter(s => s.room).forEach(remote.depot);
      connections.push(...remote.all.values());
      const disks = spotsOn(pc).flatMap(({ cloud, name, total, free }, i) => cloud || total === null || free === null ? [] :
        [{ name: /^[A-Z]:$/.test(name) ? name : "Disk " + (i + 1), size: total, free }]);
      return { id: pc.id, name: label(pc.name, "PC"), virtual: true, self: false, system: "windows", version: version && Math.max(1, version - pc.behind), connected: pc.online, seen: null, disks, cards: cards(pc.id) };
    });
    return { pcs, local: cards(""), clouds: connections };
  });
}

// Only active work and the queue, never the wait for the next scheduled backup.
function progressOf(d: Data, pc: unknown, world?: World) {
  const cards: { id: string; state: "running" | "waiting"; step: string; percent?: number }[] = [];
  const at = Date.now();
  function add(job: Job, queued: boolean, progress: JobView["progress"], laps: JobView["laps"], detail?: string) {
    const id = job.id;
    if (queued) return void cards.push({ id, state: "waiting", step: "차례 기다림" });
    const list = steps(job), seen = progress && outlook(list, progress, laps ?? null, at);
    const step = seen && list[seen.here]?.name || detail || "백업 중";
    cards.push({ id, state: "running", step: label(step, "백업 중"), ...(seen && { percent: seen.percent }) });
  }
  function views(jobs: JobView[]) {
    for (const job of jobs) if (!job.trying && (job.status === "queued" || job.status === "running")) {
      add(job, job.status === "queued", job.progress, job.laps, job.detail);
    }
  }
  if (virtualId(pc)) {
    const chosen = world && virtualPcs(world).find(p => p.id === pc);
    if (!world || !chosen?.online) throw new Unavailable(offline);
    views(world.run(() => virtualPart(world, chosen.id).jobs));
  } else {
    const peer = target(d, pc);
    if (peer) views(stateOf(peer)?.jobs ?? []);
    else {
      for (const job of d.jobs) {
        const state = d.state[job.id], run = shared.runs.get(job.id);
        if (state?.status !== "running" || run?.trial) continue;
        add(state.ran ?? job, state.phase === QUEUED, run?.begun ? run.progress : null, state.laps ?? null, state.phase);
      }
      if (world) views(world.run(() => virtualPart(world, "").jobs));
    }
  }
  return { page: 1, pages: 1, total: cards.length, data: { cards } };
}

export const busyOn = (d: Data, pc: string, world?: World) => { try { return progressOf(d, pc, world).data.cards.slice(0, PAGE).map(({ id }) => id); } catch { return []; } };
// How many backups run or wait for their turn there.
export const busyCount = (d: Data, pc: string, world?: World) => { try { return progressOf(d, pc, world).total; } catch { return 0; } };

export function selection(d: Data, request: Record<string, unknown>, world?: World) {
  const ids = requestedIds(request);
  const pcs = [{ id: d.relay!.pc, name: label(os.hostname(), "PC"), connected: true },
    ...(d.pcs?.list ?? []).map(p => ({ id: publicId(p), name: label(p.name, "PC"), connected: farView(p).online })),
    ...(world ? virtualPcs(world).map(p => ({ id: p.id, name: label(p.name, "PC"), connected: p.online })) : [])];
  // Older apps used a single pc but always listed all PCs in the PC file view.
  if (ids === undefined || request.pc !== undefined && request.what === "files" && request.by === "pc") return pcs;
  const listed = new Set(ids);
  const matches = pcs.filter(p => listed.has(p.id));
  if (matches.length !== listed.size) throw new Unavailable(offline);
  const chosen = request.not === undefined ? matches : pcs.filter(p => !listed.has(p.id));
  if (!chosen.length) throw Error();
  if (request.what !== "faults" && request.pc !== undefined && !chosen[0].connected) throw new Unavailable(offline);
  return chosen;
}

export function phoneProgress(d: Data, request: Record<string, unknown>, world?: World) {
  const pcs = selection(d, request, world);
  const cards = pcs.filter(pc => pc.connected).flatMap(pc =>
    progressOf(d, pc.id, world).data.cards.map(card => ({ ...card, ...origin(pc) })));
  const page = typeof request.page === "number" && Number.isSafeInteger(request.page) && request.page > 0 ? request.page : 1;
  const result = part(cards, page, PAGE);
  return { ...result, data: { cards: result.data }, ...partial(pcs) };
}

// All that is under way on the PCs that are connected, without what is virtual, for the notice on the phones.
export function runningNow(d: Data) {
  return selection(d, {}).filter(pc => pc.connected).flatMap(pc => {
    const peer = target(d, pc.id), jobs: Pick<Job, "id" | "name">[] = peer ? stateOf(peer)?.jobs ?? [] : d.jobs;
    return progressOf(d, pc.id).data.cards.map(({ id, state, percent }) => ({
      pc: pc.id, pcName: pc.name, card: id, name: label(jobs.find(j => j.id === id)?.name ?? "", "Backup"), state, ...(percent !== undefined && { percent }),
    }));
  });
}

// Faults may contain free-form messages from a provider. Never send its address or login.
export function faultText(text: string, fallback: string) {
  if (/\b(?:user(?:name)?|account|login|password|token|secret|authorization)\b|계정|사용자명|아이디|비밀번호|::|(?:[\da-f]{1,4}:){2}/i.test(text)) return fallback;
  return Array.from(safe(text, fallback).replace(/\s+/g, " ").trim() || fallback).slice(0, 80).join("");
}

type Chosen = ReturnType<typeof selection>;
async function faultsOn(d: Data, pcs: Chosen, world?: World) {
  const peers = new Map(d.pcs?.list.map(peer => [publicId(peer), peer]));
  const simulated = new Map(world && virtualPcs(world).map(pc => [pc.id, pc]));
  const now = Date.now();
  const rows: { issue: Issue; pc: Chosen[number] }[] = [];
  for (const pc of pcs) {
    const peer = peers.get(pc.id), virtual = simulated.get(pc.id);
    const add = (issue: Issue) => { rows.push({ issue, pc }); };
    if (!pc.connected) {
      const at = peer && farView(peer).disconnectedAt;
      add({ key: JSON.stringify([pc.id, offline, at ?? virtual?.left]), pc: pc.name, name: pc.name, kind: offline,
        reason: "연결 끊김", since: at ? Date.parse(at) : undefined });
      continue;
    }
    if (!virtual) {
      const state = peer && stateOf(peer.id);
      const jobs = peer ? state?.jobs ?? [] : await list(d);
      onPc(pc.id, pc.name, jobs, now, undefined, peer ? state?.depots : depotViews(d)).rows.forEach(add);
      for (const { name, reason, since, began } of peer ? state?.noticeFailures ?? [] : noticeFailures()) {
        add({ key: JSON.stringify([pc.id, "알림 전송 실패", name, began]), pc: pc.name, name, kind: "알림 전송 실패", reason, since });
      }
    }
    if (world && !peer) world.run(() => {
      const { jobs } = virtualPart(world, virtual?.id ?? "");
      const made = world.jobs.rule?.now;
      onPc(`${pc.id} ${made ?? ""}`, pc.name, virtual ? jobs.map(roomsOn(virtual)) : jobs, now, made).rows.forEach(add);
    });
  }
  return rows;
}

// How many there are in the tabs of the phone, for each PC that is in its choice. The cards and the disks are in the state themselves.
export async function tabCounts(d: Data, world?: World) {
  const pcs = selection(d, {}, world);
  const faults = await faultsOn(d, pcs, world).catch(() => undefined);
  const each = await Promise.all(pcs.map(async pc => {
    let counts: Counts = {};
    if (pc.connected) {
      const part = world && (pc.id === d.relay!.pc || virtualId(pc.id)) ? world.run(() => virtualPart(world, virtualId(pc.id) ? pc.id : "")) : undefined;
      const peer = virtualId(pc.id) || pc.id === d.relay!.pc ? undefined : d.pcs?.list.find(p => publicId(p) === pc.id);
      try {
        counts = part?.pc ? await virtualCounts(d, part) : peer ? peerCounts(stateOf(peer.id)?.phone?.counts) : await localCounts(d, true);
        if (part && !part.pc) counts = together(counts, await virtualCounts(d, part));
      } catch { /* Not known then. */ }
    }
    return [pc.id, { ...counts, faults: faults?.filter(row => row.pc === pc).length }] as const;
  }));
  return new Map(each);
}

async function phoneFaults(d: Data, pcs: Chosen, { page, fault, rows: size }: Record<string, unknown>, world?: World) {
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1 ||
      fault !== undefined && !kinds.some(kind => kind === fault)) throw Error();
  const all = await faultsOn(d, pcs, world), counts = new Map<string, number>();
  for (const { issue: { kind } } of all) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const rows = all.filter(({ issue }) => fault === undefined || fault === issue.kind);
  rows.sort((a, b) => (b.issue.since ?? 0) - (a.issue.since ?? 0));
  const result = part(rows, page, rowsIn(size));
  const data = result.data.map(({ issue, pc }) => {
    const { name, names, type, kind, reason, since } = issue;
    const card = names ? name + " " + faultText(names, "Backup") : name;
    const id = createHash("sha256").update(issue.key).digest("hex").slice(0, 32);
    return { id, fault: kind, ...((type || kind === "디스크") && { card: faultText(card, "Backup"), cardKind: type }), pc: pc.id, pcName: faultText(pc.name, "PC"),
      reason: faultText(reason, kind), ...(since !== undefined && Number.isFinite(since) && { since: new Date(since).toISOString() }) };
  });
  return { ...result, ...(size !== undefined && { rows: rowsIn(size) }), data, faults: kinds.filter(kind => kind === "디스크" || counts.has(kind)).map(fault => ({ fault, count: counts.get(fault) ?? 0 })) };
}

export async function readTarget(d: Data, request: Record<string, unknown>, world?: World) {
  const byPc = request.what === "files" && request.by === "pc";
  const pcs = selection(d, request, world);
  if (request.what === "egg") {
    if (typeof request.pc !== "string" || pcs.length !== 1 || request.page !== 1) throw Error();
    const [pc] = pcs, question = eggQuestion(request);
    const peer = virtualId(pc.id) ? undefined : target(d, pc.id);
    let detail;
    if (peer) {
      if (virtualId(question.card)) throw Error();
      const query = new URLSearchParams({ what: "egg", page: "1" });
      for (const [key, value] of Object.entries(question)) query.set(key, String(value));
      const reply = await through(peer, "view", "GET", "/api/jobs/phone-read?" + query, undefined, "phone");
      if (reply.status !== 200) throw Error();
      detail = reply.body as Awaited<ReturnType<typeof eggDetails>>;
      if (!detail?.fid || !Array.isArray(detail.places)) throw Error();
    } else {
      const part = world?.run(() => virtualPart(world, virtualId(pc.id) ? pc.id : ""));
      detail = await eggDetails(d, question, part);
    }
    return { page: 1, pages: 1, total: 1, data: { ...detail, ...origin(pc), ...(virtualId(question.card) && { virtual: true }), files: !!d.notify?.phone?.files } };
  }
  if (request.what === "eggs") {
    if (typeof request.pc !== "string" || pcs.length !== 1) throw Error();
    const [pc] = pcs, question = cardQuestion(request);
    const peer = virtualId(pc.id) ? undefined : target(d, pc.id);
    if (!peer) return cardEggs(d, question, world?.run(() => virtualPart(world, virtualId(pc.id) ? pc.id : "")));
    if (virtualId(question.card)) throw Error();
    const query = new URLSearchParams({ what: "eggs", card: question.card, page: String(question.page), ...(question.place && { place: question.place }), ...(question.rows && { rows: String(question.rows) }) });
    const reply = await through(peer, "view", "GET", "/api/jobs/phone-read?" + query, undefined, "phone");
    if (reply.status !== 200) throw new Unavailable(upgrade);
    return peerCard(reply.body as CardAnswer);
  }
  if (request.what === "takes") {
    if (typeof request.pc !== "string" || pcs.length !== 1 || request.wait !== undefined && typeof request.wait !== "boolean") throw Error();
    const [pc] = pcs, { card, page } = cardQuestion({ card: request.card, page: request.page }), wait = request.wait === true;
    const peer = virtualId(pc.id) ? undefined : target(d, pc.id);
    if (!peer) return phoneTakes(d, { card, page, wait }, world?.run(() => virtualPart(world, virtualId(pc.id) ? pc.id : "")));
    if (virtualId(card)) throw Error();
    const query = new URLSearchParams({ what: "takes", card, page: String(page), ...(wait && { wait: "true" }) });
    const reply = await through(peer, "view", "GET", "/api/jobs/phone-read?" + query, undefined, "phone");
    if (reply.status !== 200) throw new Unavailable(upgrade);
    return peerTakes(reply.body as TakesAnswer);
  }
  if (request.what === "faults") return phoneFaults(d, pcs, request, world);
  if (!byPc) {
    if (!["files", "stats", "recent", "activity"].includes(String(request.what)) ||
      [request.side, request.lines].some(n => n !== undefined) && request.what !== "files") throw Error();
    const ask = (request: Record<string, unknown>) => combined(pcs, request, (pc, page) => readOne(d, { ...request, pc, page }, world));
    try { return await ask(request); } catch (e) {
      // A PC with an older dashboard does not know the two sides. All are told as before then.
      if (!(e instanceof NoSides)) throw e;
      if (request.card !== undefined && request.lines !== undefined) throw new Unavailable(upgrade);
      return ask({ ...request, side: undefined, lines: undefined });
    }
  }
  const { page } = request;
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1 ||
      request.card !== undefined || request.store !== undefined) throw Error();
  const groups = await Promise.all(pcs.map(async pc => {
    if (!pc.connected) return { ...pc, last: null };
    try {
      const answer = await readOne(d, { what: "files", by: "file", page: 1, pc: pc.id }, world);
      if ("count" in answer && typeof answer.count === "number" && answer.size !== undefined && Array.isArray(answer.data)) {
        const first = answer.data[0];
        return { ...pc, count: answer.count, size: answer.size, last: first && "at" in first ? first.at : null };
      }
    } catch (error) {
      if (pc.id === d.relay!.pc) throw error;
      const peer = d.pcs?.list.find(p => publicId(p) === pc.id);
      if (!peer || !farView(peer).online) return { ...pc, connected: false, last: null };
    }
    return { ...pc, count: 0, size: null, last: null };
  }));
  const known = groups.filter(group => "count" in group);
  return { ...part(groups.map(p => ({ ...p, ...origin(p) })), page, rowsIn(request.rows)), ...(request.rows !== undefined && { rows: rowsIn(request.rows) }), ...fileTotals(known), ...partial(groups) };
}

async function readOne(d: Data, request: Record<string, unknown>, world?: World) {
  if (virtualId(request.pc)) {
    const pc = world && virtualPcs(world).find(p => p.id === request.pc);
    if (!world || !pc?.online) throw new Unavailable(offline);
    return phoneRead(d, request, world.run(() => virtualPart(world, pc.id)));
  }
  if (world && (request.pc === undefined || request.pc === d.relay?.pc)) {
    return phoneRead(d, request, world.run(() => virtualPart(world, "")));
  }
  if (virtualId(request.card) || virtualId(request.store)) throw Error();
  const pc = target(d, request.pc);
  if (!pc) return phoneRead(d, request);
  const { what, page, span, running, away = 0, card, by, store, rows, side, lines } = request;
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1 || !["stats", "files", "activity", "recent"].includes(String(what))) throw Error();
  const query = new URLSearchParams({ what: String(what), page: String(page) });
  if (span !== undefined && typeof span !== "string" || card !== undefined && (typeof card !== "string" || what !== "files")) throw Error();
  if (by !== undefined && (what !== "files" || typeof by !== "string" || !["card", "store", "file"].includes(by)) ||
      store !== undefined && (by !== "store" && card === undefined || typeof store !== "string") ||
      card !== undefined && by !== undefined && by !== "card") throw Error();
  if (typeof by === "string") query.set("by", by);
  if (typeof store === "string") query.set("store", store);
  if (rows !== undefined) query.set("rows", String(rowsIn(rows)));
  if (sideIn(side)) query.set("side", String(side));
  if (lines === true || lines === "stores") query.set("lines", String(lines));
  if (what === "stats" && running === true) {
    if (typeof away !== "number" || !Number.isSafeInteger(away) || away < 0) throw Error();
    query.set("running", "true");
    query.set("away", String(away));
  }
  if (typeof span === "string") query.set("span", span);
  if (typeof card === "string") query.set("card", card);
  const reply = await through(pc, "view", "GET", "/api/jobs/phone-read?" + query, undefined, "phone");
  let early: Awaited<ReturnType<typeof phoneStats>> | undefined; // what a version without all charts said
  if (reply.status === 200) {
    const answer = reply.body as Awaited<ReturnType<typeof phoneRead>>;
    const { page, pages, total, data } = answer, sized = typeof answer.rows === "number" && { rows: answer.rows };
    // Older workers ignore away. Recompute from their logs instead of mixing spans.
    const older = what === "stats" && running === true && !("from" in data && "to" in data && "charts" in data);
    if (older && "from" in data && "to" in data) early = { page, pages, total, data } as typeof early;
    if (what !== "files" && !older) return { page, pages, total, data, ...sized };
    if ("count" in answer) return { page, pages, total, data, count: answer.count, size: answer.size, ...sized, ...("sides" in answer && { sides: answer.sides }),
      ...(card !== undefined && store !== undefined && "account" in answer && typeof answer.account === "string" && { account: answer.account.slice(0, 320) }) };
  } else if (reply.status !== 404) throw Error();
  const state = stateOf(pc), jobs = state?.jobs;
  if (what === "files" && jobs && state.depots && !state.depots.some(p => p.drive) &&
      !jobs.some(j => j.cloudStores?.length || placesOf(j).some(p => p.drive)) && !state.trash?.length) {
    return olderFiles(jobs, state.depots, { page, by, card, store, rows, side, lines }, async (id, after) => {
      const args = new URLSearchParams({ card: id });
      if (after) args.set("after", after);
      const { status, body } = await through(pc, "view", "GET", "/api/disks/files?" + args, undefined);
      if (status !== 200) throw new Unavailable(upgrade);
      return body as import("./disk-pages").FilesPage;
    });
  }
  if (what !== "stats" || !jobs) { if (early) return early; throw new Unavailable(upgrade); }
  // What it said itself has ten on a page, so this has too.
  return phoneStats(jobs, page, span, async id => {
    if (!/^[\w-]+$/.test(id)) throw Error();
    return readLog(id, async (url) => {
      const { status, body } = await through(pc, "view", "GET", url, undefined);
      if (status !== 200) throw new Error((body as { error?: string })?.error);
      return body;
    }).catch(() => { throw new Unavailable(upgrade); });
  }, undefined, running === true, away).catch((e) => { if (early) return early; throw e; });
}

export const BUSY = "이미 백업 중";
export async function startThere(pc: string, card: string, name: string, tell = false) {
  const job = stateOf(pc)?.jobs?.find(j => j.id === card);
  if (!job || !/^[\w-]+$/.test(card) || card.startsWith("depot-")) throw new Unavailable("없는 백업");
  if (tell && (job.status === "queued" || job.status === "running")) throw new Unavailable(BUSY);
  const reply = await as("폰 (" + name + ")", () => through(pc, "edit", "POST", "/api/jobs/" + card + "/run", {}));
  if (reply.status !== 200) throw new Unavailable(reply.status === 404 ? upgrade : tell && (reply.body as { error?: string } | null)?.error === BUSY ? BUSY : "백업 불가");
  return job.log?.[0]?.at ?? "";
}
