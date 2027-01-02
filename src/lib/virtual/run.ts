import { noChain } from "../chain";
import { virtualTakes } from "./takes";
import { folderName, folderPath } from "../folder-name";
import { FIRST_PLACE, folderFor, overlaps, placesOf } from "../places";
import { START } from "../limits";
import { missingOf } from "../missing-settings";
import { nextDrill } from "../schedule";
import { fileOf, stepEntry, steps } from "../steps";
import type { JobView, LogEntry, StepId } from "../types";
import { notTop } from "../top";
import { type Ends, OURS } from "../virtual-id";
import { CARDS, type Scene } from "../virtual-scene";
import { Cards, ENDS, QUEUED } from "./cards";
import { removeFile, Tasks } from "./disks";
import { fill, Others } from "./others";
import { Drills, HOME } from "./drills";
import { build, card, failure, good, newPc, next, typeAt } from "./scene";
import { bring, carry, depotsOf, type Real, stopBringing, storesAnswer, Stores } from "./stores";
import { between, cardsOn, change, copiedOf, drop, type Drawn, isBusy, liteOf, logOf, keep, type Line, pcOf, put, recent, roomsOn, stir, w, World } from "./world";

// What becomes of virtual PCs and backup cards while they are there. See world.ts for where they live.
const TICK = 400, STEP = [1200, 4200]; // ms for a step: at least, at most
export function go() { const world = w; world.timer ??= setInterval(() => world.run(tick), TICK); }

// who: the name of the administrator it belongs to.
export function begin(world: World, who: string, real: () => Real) {
  world.drills = new Drills(who);
  world.stores = new Stores(real);
  world.tasks = new Tasks();
  world.others = new Others(world.others ? world.others.rev + 1 : 0);
  return world;
}
// Everything goes. The numbers begin anew with an empty dashboard.
export function clear(who: string, real: () => Real) {
  clearInterval(w.timer);
  w.timer = undefined;
  w.stores.end();
  w.tasks.end();
  for (const pc of w.jobs.pcs()) w.stirred.add(pc);
  for (const pc of w.pcs) w.stirred.add(pc.id);
  w.lines.clear();
  w.revs.clear();
  Object.assign(w, { pcs: [], jobs: new Cards(w.lines, liteOf), logOf: undefined, sizeAfter: undefined, outAfter: undefined, goodOf: undefined, moved: [], logs: new Map(), plan: new Map(), made: { ...w.made, cards: 0, pcs: 0 } });
  begin(w, who, real);
  stir();
}
export function make(world: World, scene: Scene) {
  world.run(() => { build(scene); fill(scene.lists ?? {}); line(scene.lists?.queue); for (const { id } of w.pcs) w.stirred.add(id); stir(); });
}
// So many begin or wait, the first on each PC in turn.
function line(many = 0) {
  if (!many) return;
  const pcs = w.pcs.filter((p) => p.online).map(({ id }) => w.jobs.ids(id));
  for (let left = many; left > 0 && pcs.length;) for (const its of [...pcs]) {
    let card = its.next();
    while (!card.done && w.jobs.get(card.value)!.draft) card = its.next();
    if (card.done) pcs.splice(pcs.indexOf(its), 1);
    else if (left-- > 0) run(card.value, false);
  }
}
export const addPcs = (n: number) => { for (let i = 0; i < n; i++) { const pc = newPc(); w.pcs = [...w.pcs, pc]; stir(pc.id); } };
// One after the other onto the virtual PCs, or without any onto none.
export function addCards() {
  const at = w.jobs.size;
  for (let i = 0; i < CARDS; i++) put(card(typeAt(at + i), w.pcs.length ? w.pcs[(at + i) % w.pcs.length].id : ""));
}
export const setEnds = (ends: Ends) => { w.ends = ends; stir(); };
export const connect = (online: boolean, id?: string) => { w.pcs = w.pcs.map((p) => (id === undefined || p.id === id ? { ...p, online, ...(!online && p.online && { left: ++w.made.left }) } : p)); for (const { id: pc } of w.pcs) if (id === undefined || pc === id) stir(pc); }; // without an id: all of them
export const isOff = (pc?: string) => pcOf(pc)?.online === false;
// All of the rule wait together, without anything kept for each.
export function runAll() {
  for (const { id: pc, online } of w.pcs) {
    if (!online) continue;
    if (w.jobs.pcNumber(pc) >= 0) {
      const line = lineOf(pc);
      if (line.all < w.jobs.rule!.cards) Object.assign(line, { lo: 0, to: line.all }); else line.all = 0; // those that are done already once more
      line.skip.clear();
      stir(pc);
    }
    for (const job of w.jobs.owned(pc).values()) run(job.id, false);
  }
  for (const job of w.jobs.owned("").values()) run(job.id, false);
  for (const id of [...w.drills.live.keys(), ...w.drills.waits.keys()]) if (!isOff(w.jobs.get(id)?.pc)) w.drills.stop(id, YIELDS);
  go();
}
const YIELDS = "같은 백업이 시작되어 양보";
function lineOf(pc: string): Line {
  let line = w.lines.get(pc);
  if (!line) w.lines.set(pc, line = { some: new Map(), all: Infinity, lo: 0, to: 0, skip: new Set() });
  return line;
}

export function run(id: string, trial: boolean) {
  const job = w.jobs.get(id);
  if (!job || job.draft || isBusy(job)) return;
  if (!trial) w.drills.stop(id, YIELDS);
  lineOf(job.pc ?? "").some.set(id, trial);
  w.jobs.busy.set(id, { ...QUEUED, trying: trial });
  stir(job.pc);
  go();
}
// It no longer waits, and is as it was before.
function unwait(job: Drawn) {
  const pc = job.pc ?? "", line = w.lines.get(pc);
  if (!w.jobs.busy.has(job.id)) line?.skip.add(job.id);
  line?.some.delete(job.id);
  w.jobs.busy.delete(job.id);
  stir(pc);
}

function end(job: Drawn, how: "ok" | "failed" | "cancelled") {
  const { progress } = job, at = new Date(), list = steps(job), { trial, why = "" } = w.plan.get(job.id) ?? {}, line = w.lines.get(job.pc ?? "")!;
  w.plan.delete(job.id);
  w.jobs.busy.delete(job.id);
  line.now = undefined;
  const log = logOf(job.id)!, before = log.length ? log.at(0) : undefined;
  if (trial) return change(job.id, { status: before?.ok === false ? "failed" : "ok", detail: before?.message ?? "", trial: how === "cancelled" ? null : { ok: how === "ok", at: at.toISOString(), message: how === "ok" ? "백업 준비 완료. 저장한 것은 없음" : why } });
  const began = new Date(progress?.began ?? at.getTime()), took = at.getTime() - began.getTime(), message = how === "ok" ? good(job, began) : how === "failed" ? why : "취소함", n = w.jobs.plain(job.id);
  // Of a card that goes by the rule only this much is written down.
  if (n >= 0) {
    const { cards } = w.jobs.rule!, p = Math.floor(n / cards), i = n - p * cards, whys = w.jobs.modelOf(n).why, nth = whys.findIndex((one) => one.message === why && (!one.step || one.step === list.find((s) => s.id === progress?.step)?.name));
    if (how !== "failed" || nth >= 0) {
      w.jobs.smallOf(p).add(i, began.getTime(), took, how === "ok" ? ENDS.ok : how === "failed" ? ENDS.why(nth) : ENDS.off);
      return stir(job.pc);
    }
  }
  const size = Math.round((job.size ?? 1e9) * between(1, 1.01));
  const entry: LogEntry = { ok: how === "ok", ...(how === "cancelled" && { cancelled: true }), at: began.toISOString(), message, durationMs: took, ...(how === "ok" ? { size } : how === "failed" ? stepEntry(list, progress?.step) : {}) };
  const file = entry.ok && fileOf(message);
  if (file && (job.more?.length || job.placeId)) entry.names = Object.fromEntries(placesOf(job).filter((p) => !p.placeOff).map((p) => [p.id, file]));
  const full = file ? placesOf(job).filter((p, i) => !p.placeOff && (job.counts?.[p.id] ?? (i ? 0 : job.count) ?? 0) >= job.keep).length : 0, oldest = full ? log.keptPart(job.keep, job.keep - 1, job.keep)[0] : undefined;
  if (oldest) entry.out = { n: full, size: full * (oldest.size ?? 0) };
  if (file && job.more?.length) {
    const counts = Object.fromEntries(placesOf(job).map((p) => [p.id, Math.min(job.keep, (job.counts?.[p.id] ?? 0) + Number(!p.placeOff))]));
    change(job.id, { counts });
  }
  keep(job.id);
  const its = w.logs.get(job.id)!;
  its.add(entry);
  change(job.id, { status: how, detail: message, trial: null, log: recent(its), stopped: how === "ok" ? null : progress?.step ?? null, next: next(job.time ?? "02:00"), ...(how === "ok" && { lastSuccess: began.toISOString(), durationMs: entry.durationMs, size, count: job.placeOff ? job.count : Math.min(job.keep, (job.count ?? 0) + 1) }) });
}

// Whether it goes wrong this time, and where: always without room or connection, else as was chosen.
function fate(job: Drawn): { step: StepId; message: string } | undefined {
  const list = steps(job), busy = w.jobs.busy.get(job.id), pc = pcOf(job.pc), seen = pc && roomsOn(pc, true)({ ...job, ...busy, status: "ok" });
  if (seen?.status === "space") return { step: list[list.length - 1].id, message: seen.rooms?.temp?.short === 2 ? "중간 저장 폴더의 용량이 모자람" : "저장할 위치의 용량이 모자람" };
  if (seen?.status === "disconnected" || w.ends === "failed" || (w.ends === "mixed" && Math.random() < 0.3)) return failure(job);
}

// Which one is next on a PC, by the order of its cards.
function nextOn(pc: string, line: Line): string | undefined {
  const { rule } = w.jobs, p = rule ? w.jobs.pcNumber(pc) : -1;
  let first: string | undefined, at = Infinity;
  if (p >= 0) {
    const own = w.jobs.owned(pc), gone = w.jobs.goneOn(p), free = (i: number) => { const n = p * rule!.cards + i, id = `${OURS}${n + 1}`; return !gone?.has(n) && !own.has(id) && !line.some.has(id) && !line.skip.has(id); };
    while (line.lo < line.to && !free(line.lo)) line.lo++;
    while (line.all < rule!.cards && !free(line.all)) line.all++;
    if (line.all >= rule!.cards) line.all = Infinity;
    const i = line.lo < line.to ? line.lo : line.all;
    if (i !== Infinity) { at = p * rule!.cards + i; first = `${OURS}${at + 1}`; }
  }
  for (const id of line.some.keys()) { const n = Number(id.slice(OURS.length)) - 1; if (n < at) { first = id; at = n; } }
  if (first && !line.some.has(first)) { if (line.lo < line.to) line.lo++; else line.all++; }
  return first;
}

// On every PC one at a time, as for real.
export function tick() {
  const at = Date.now();
  for (const [pc, line] of w.lines) {
    if (!line.now) {
      const id = nextOn(pc, line), job = id && w.jobs.get(id);
      if (!id || !job) { if (id) line.some.delete(id); else { w.lines.delete(pc); stir(pc); } continue; }
      const trial = line.some.get(id) ?? false;
      line.some.delete(id);
      line.now = id;
      w.jobs.busy.set(id, { ...QUEUED, trying: trial });
    }
    const mine = w.jobs.get(line.now);
    if (!mine) { line.now = undefined; continue; }
    const list = steps(mine), p = w.plan.get(mine.id);
    if (mine.cancel === "going") { end(mine, "cancelled"); continue; }
    const set = (next: Partial<Drawn>) => { w.jobs.busy.set(mine.id, { ...w.jobs.busy.get(mine.id), ...next }); stir(pc, true); };
    const step = (i: number, began: number) => {
      w.plan.get(mine.id)!.until = at + between(STEP[0], STEP[1]);
      set({ status: "running", detail: list[i].name, progress: { step: list[i].id, began, since: at, done: 0, total: 100, share: 0 } });
    };
    if (!p || !mine.progress) {
      const wrong = fate(mine);
      w.plan.set(mine.id, { until: 0, fails: wrong ? Math.max(0, list.findIndex((s) => s.id === wrong.step)) : -1, why: wrong?.message ?? "", trial: mine.trying });
      step(0, at);
      continue;
    }
    const here = list.findIndex((s) => s.id === mine.progress!.step);
    if (at < p.until) set({ progress: { ...mine.progress, share: (at - mine.progress.since) / (p.until - mine.progress.since) } });
    else if (here === p.fails) end(mine, "failed");
    else if (here + 1 < list.length) step(here + 1, mine.progress.began);
    else end(mine, "ok");
  }
  if (w.drills.on) w.drills.tick();
  if (!w.lines.size && !w.drills.on) { clearInterval(w.timer); w.timer = undefined; }
}

// Only cards that were added by hand take settings. Passwords are never kept, and what is entered is never looked at on a disk or a server.
function testSettings(job: JobView, values: Record<string, unknown>) {
  if (values.drill === undefined) return {};
  if (!values.drill || values.drill === "no") return { drill: undefined, drillDir: job.drill?.dir ?? job.drillDir, drillSkipTested: true, drillNext: null };
  const since = job.drill?.since ?? new Date().toISOString();
  const weekdays = values.drillRepeat === "weekdays" ? (values.drillWeekdays as string[]).map(Number) : undefined;
  if (!weekdays?.length && weekdays) throw new Error("요일 필요");
  const drill = {
    skipTested: values.drillSkipTested !== "no" && values.drillSkipTested !== false,
    since, dir: String(values.drillDir ?? ""), days: Number(values.drillDays) || START.drillDays,
    time: String(values.drillTime || START.drillTime), weekdays, from: new Date().toISOString(),
  };
  const drillNext = nextDrill({ ...job, drill }, { drill: job.drilled ?? undefined });
  return { drill, drillSkipTested: drill.skipTested, drillNext, drillRemoved: undefined };
}

// Where a card saves and where it is copied to, also in clouds.
const linksIn = (card: JobView) => [...placesOf(card), ...card.stores ?? []].map((p) => p.depot).concat(card.cloudStores?.map((s) => s.tail) ?? []);
// What the folder of a card in a store is called: in a cloud for copies with its PC, as on a real one.
const folderOn = (job: JobView, depot: unknown) => {
  const pc = pcOf(job.pc)!, its = depotsOf(pc).find((d) => d.id === depot);
  return folderFor(its?.copy && its.drive ? { id: job.id, name: `${job.name} (${pc.name})` } : job);
};

export function matchedTail(job: JobView, depot: unknown) {
  const used = new Set<string>();
  for (const card of cardsOn(job.pc)) for (const link of linksIn(card)) {
    if (!link || link.id !== depot) continue;
    if (card.id !== job.id) used.add(link.sub.split("/")[0].toUpperCase());
    for (const p of link.previous ?? []) used.add(p.sub.split("/")[0].toUpperCase());
  }
  const base = folderOn(job, depot);
  for (let n = 1; n < 100; n++) {
    const sub = n === 1 ? base : base + " " + n;
    if (!used.has(sub.toUpperCase())) return sub;
  }
  throw new Error("이미 사용 중인 폴더");
}

function savedCard(job: JobView, values: Record<string, unknown>): JobView {
  const text = (key: string) => String(values[key] ?? "").trim();
  const pc = pcOf(job.pc)!;
  const depots = depotsOf(pc);
  const place = (v: Record<string, unknown>, copy = false, was?: { dest: string; depot?: unknown }) => {
    if (v.share !== "yes") {
      if (v.storage && v.storage !== "folder") throw new Error("가상 백업 카드에서는 안 됨");
      notTop(v.dest, was?.depot ? undefined : was?.dest, "백업 파일 폴더");
      return { dest: String(v.dest ?? "").trim(), depot: undefined, drive: undefined };
    }
    const d = depots.find((item) => !!item.copy === copy && item.id === v.depot);
    if (!d) return { dest: "", depot: undefined, drive: undefined };
    const old = copy ? job.stores?.find((p) => p.depot?.id === d.id)?.depot ?? job.cloudStores?.find((s) => s.link === d.id)?.tail : placesOf(job).find((p) => p.depot?.id === d.id)?.depot;
    const manual = v.tailMode === "manual";
    let sub = old?.sub ?? folderOn(job, d.id);
    try {
      if (manual) sub = folderPath(v.tail);
      else if (v.tailMatch === "yes") {
        sub = folderName(v.tail);
        if ((old?.sub ?? "") !== v.tailWas) throw new Error("저장 위치 변경됨");
      } else if (old?.manual) sub = folderOn(job, d.id);
      if (sub !== old?.sub && cardsOn(job.pc).some((j) => linksIn(j).some((p) => p?.id === d.id && [p, ...p.previous ?? []].some((o) => overlaps(o.sub, sub))))) throw new Error("이미 사용 중인 폴더");
    } catch (e) { throw new Error("끝 폴더:" + d.id + ":" + (e as Error).message); }
    if (old && old.sub !== sub) {
      if (isBusy(job) || w.drills.live.has(job.id) || (job.copying && !job.copying.ended)) throw new Error("백업, 복사 또는 복원 훈련 중");
      if ((copy ? copiedOf(job.id)[String(v.id)]?.length : job.count) && values.tailAction !== "move" && values.tailAction !== "leave") throw new Error("끝 폴더 변경");
    }
    return { dest: d.dest && !copy ? d.dest + "\\" + sub.replaceAll("/", "\\") : d.dest, drive: d.drive, depot: { id: d.id, name: d.name, sub, previous: old && old.sub !== sub && values.tailAction === "leave" ? [...old.previous ?? [], { sub: old.sub }] : old?.previous, ...(manual && { manual: true as const }) } };
  };
  const clouds: NonNullable<JobView["cloudStores"]> = [];
  const updated: JobView = {
    ...job, ...place(values, false, placesOf(job).find((p) => p.id === (values.placeId ?? job.placeId ?? FIRST_PLACE))),
    placeId: String(values.placeId ?? job.placeId ?? "") || undefined,
    placeOff: values.placeOff === "yes" || undefined,
    ...(Array.isArray(values.stores) && { stores: values.stores.flatMap((v, position) => {
      if (v.cloud) throw new Error("가상 백업 카드에서는 안 됨");
      if (v.share !== "yes") return job.stores?.filter((s) => s.id === v.id) ?? [];
      const { depot, dest, drive } = place(v, true);
      if (depot && drive) {
        if (clouds.some((s) => s.link === depot.id)) throw new Error("한 백업에서 같은 공용 저장소는 한 번만 사용 가능");
        clouds.push({ ...depots.find((d) => d.id === depot.id)!, key: String(v.id), position, link: depot.id, tail: depot });
        return [];
      }
      return depot ? [{ id: v.id, name: v.name ?? "", depot, dest }] : [];
    }) }),
    ...(Array.isArray(values.stores) && { cloudStores: clouds.length ? clouds : undefined }),
    more: (values.more as Record<string, unknown>[]).map((v) => ({ id: String(v.id), ...place(v, false, job.more?.find((p) => p.id === v.id)), placeOff: v.placeOff === "yes" || undefined })),
    method: values.method as JobView["method"], chain: values.chain === "yes" && !noChain({ type: job.type, method: values.method as JobView["method"] }) ? { fullDays: Number(values.chainDays) || START.chainDays } : undefined, via: values.via as JobView["via"], gone: values.gone as JobView["gone"],
    goneDays: Number(values.goneDays) || undefined, time: text("time"), days: Number(values.days) || 0,
    weekdays: values.repeat === "weekdays" ? (values.weekdays as string[]).map(Number) : undefined,
    keep: Number(values.keep) || 0, retryMinutes: Number(values.retryMinutes) || 0,
  };
  for (const key of ["prefix", "source", "address", "program", "service", "tempDir", "configFile", "healthUrl", "host", "container", "remotePath"] as const) updated[key] = text(key);
  const nextPlaces = placesOf(updated);
  if (job.more?.length || updated.more?.length || job.placeId) {
    const counts = Object.fromEntries(nextPlaces.map((p) => [p.id, job.counts?.[p.id] ?? (p.id === placesOf(job)[0].id ? job.count : 0)]));
    updated.count = counts[nextPlaces[0].id];
    updated.counts = counts;
  }
  if (nextPlaces.every((p) => p.placeOff)) throw new Error("켜진 저장 위치 한 곳 필요");
  if (placesOf(job).some((p) => !nextPlaces.some((n) => n.id === p.id && n.placeOff === p.placeOff)) && (isBusy(job) || w.drills.live.has(job.id) || (job.copying && !job.copying.ended))) throw new Error("백업, 복사 또는 복원 훈련 중");
  updated.draft = missingOf(updated, String).length > 0;
  if (!isBusy(job) && (job.draft || updated.draft)) updated.status = updated.draft ? "draft" : job.enabled ? "waiting" : "off";
  updated.next = !updated.draft && job.enabled ? next(text("time")) : null;
  return Object.assign(updated, testSettings(updated, values));
}

export function take(id: string) {
  w.stores.forget(id);
  w.drills.forget(id);
  drop(id);
}

// What is pressed on a card. Undefined: it asked for something else.
export function aboutJob(id: string, what: string, method: string, query: URLSearchParams, body: Record<string, unknown> = {}): unknown {
  const job = w.jobs.get(id);
  if (!job) throw new Error("백업을 찾을 수 없음");
  if (isOff(job.pc)) throw new Error("PC와 연결이 끊김");
  if (what === "/run" || what === "/try") run(id, what === "/try");
  else if (what === "/cancel") { if (job.status === "queued") unwait(job); else if (job.status === "running") { w.jobs.busy.set(id, { ...w.jobs.busy.get(id), cancel: "going" }); stir(job.pc); } }
  else if (what === "/takes") return { sizes: virtualTakes(job) };
  else if (what === "/copies" && method === "GET") return storesAnswer(job, query.get("has") === "no");
  else if (what === "/copies") { const { names, store } = body as { names: string[]; store: string }; bring(job, names, store, false, body.overwrite === true); }
  else if (what === "/copies/one") carry(job, body as Parameters<typeof carry>[1], false);
  else if (what === "/copies/stop") stopBringing(id);
  else if (what === "/files" && method === "DELETE") removeFile(id, String(body.name));
  else if (!what && method === "DELETE") take(id);
  else if (!what && method === "PUT") {
    const { enabled, rename, drill } = body as { enabled?: boolean; rename?: string; drill?: boolean };
    if (enabled !== undefined) change(id, { enabled, next: enabled && !job.draft ? next(job.time ?? "02:00") : null });
    else if (rename !== undefined) change(id, { name: rename });
    else if (drill !== undefined && Object.keys(body).every((key) => key.startsWith("drill")) && (!drill || job.pc)) {
      if (!drill) w.drills.stop(id, "테스트가 꺼졌거나 백업이 삭제되어 중단");
      change(id, { ...testSettings(job, body), drillHome: HOME });
    } else if (job.manual && body.loose) change(id, savedCard(job, body));
    else throw new Error("가상 백업 카드는 설정 저장 안 됨");
  } else throw new Error("가상 백업 카드에서는 안 됨");
  return { ok: true };
}
