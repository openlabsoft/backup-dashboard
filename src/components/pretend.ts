import { nextDrill } from "@/lib/schedule";
import { FIRST_PLACE } from "@/lib/places";
import { START } from "@/lib/limits";
import { useLayoutEffect, useMemo } from "react";
import type { Rec } from "@/lib/records";
import { cloudName, fileOf, stepEntry, steps, stepText } from "@/lib/steps";
import type { DepotView, JobType, JobView, LogEntry, PcView, StepId } from "@/lib/types";
import { missing } from "./missing-settings";
import { disksAnswer, removeFile, stopTasks } from "./pretend-disks";
import { drillsAnswer, drillsOn, drillTick, forgetDrill, forgetDrills, HOME, stopDrill } from "./pretend-drills";
import { blankCard, build, card, CARDS, failure, good, newPc, next, type Scene, startOver, typeAt } from "./pretend-scene";
import { bring, carry, copyTargets, depotsOf, forgetStores, forgetTransfers, removeVisitor, stopBringing, storesAnswer } from "./pretend-stores";
import { between, change, type Ends, isBusy, keepLog, logs, now, OURS, set, useVirtual, withRooms } from "./pretend-state";

// Developer mode: PCs, backup cards, disks and drills that are only drawn, and what becomes of them while the page is open. See pretend-state.ts for where they live.
export { useVirtual } from "./pretend-state";
export { CARDS, type Scene, type Trouble, TROUBLES } from "./pretend-scene";
export type { Ends } from "./pretend-state";
const TICK = 400, STEP = [1200, 4200]; // ms for a step: at least, at most
let timer: ReturnType<typeof setInterval> | undefined;
const plan = new Map<string, { until: number; fails: number; why: string; trial: boolean }>(); // of what runs: when its step ends, and at which step it goes wrong
const go = () => { timer ??= setInterval(tick, TICK); };

export const addPcs = (n: number) => set({ pcs: [...now.pcs, ...Array.from({ length: n }, newPc)] });
// One after the other onto the PCs that are only drawn, or without any onto this one.
export const addCards = () => { const at = now.jobs.length; set({ jobs: [...now.jobs, ...Array.from({ length: CARDS }, (_, i) => card(typeAt(at + i), now.pcs.length ? now.pcs[(at + i) % now.pcs.length].id : ""))] }); };
export const learnVersion = (version: number | null) => set({ version });
export const setEnds = (ends: Ends) => set({ ends });
export const connect = (online: boolean, id?: string) => set({ pcs: now.pcs.map((p) => (id === undefined || p.id === id ? { ...p, online } : p)) }); // without an id: all of them
const isOff = (pc?: string) => now.pcs.some((p) => p.id === pc && !p.online);
export const runAll = () => { for (const j of now.jobs) if (!isOff(j.pc)) run(j.id, false); };
export const clear = () => { clearInterval(timer); timer = undefined; plan.clear(); logs.clear(); forgetStores(); stopTasks(); forgetDrills(); startOver(); if (now.jobs.length || now.pcs.length || now.transfers.length) set({ pcs: [], jobs: [], transfers: [] }); };
export const make = (scene: Scene) => { clear(); build(scene); };

function run(id: string, trial: boolean) {
  const job = now.jobs.find((j) => j.id === id);
  if (!job || job.draft || isBusy(job)) return;
  if (!trial) stopDrill(id, "같은 백업이 시작되어 양보");
  change(id, { status: "queued", detail: "", trying: trial, cancel: "can", stopped: null });
  go();
}

function end(job: JobView, how: "ok" | "failed" | "cancelled") {
  const { progress } = job, at = new Date(), list = steps(job), { trial, why = "" } = plan.get(job.id) ?? {};
  plan.delete(job.id);
  const over = { progress: null, trying: false, cancel: null };
  const log = logs.get(job.id) ?? [], [before] = log;
  if (trial) return change(job.id, { ...over, status: before?.ok === false ? "failed" : "ok", detail: before?.message ?? "", trial: how === "cancelled" ? null : { ok: how === "ok", at: at.toISOString(), message: how === "ok" ? "백업 준비 완료. 저장한 것은 없음" : why } });
  const began = new Date(progress?.began ?? at.getTime()), message = how === "ok" ? good(job, began) : how === "failed" ? why : "취소함", size = Math.round((job.size ?? 1e9) * between(1, 1.01));
  const entry: LogEntry = { ok: how === "ok", ...(how === "cancelled" && { cancelled: true }), at: began.toISOString(), message, durationMs: at.getTime() - began.getTime(), ...(how === "ok" ? { size } : how === "failed" ? stepEntry(list, progress?.step) : {}) };
  change(job.id, { ...over, status: how, detail: message, log: keepLog(job.id, [entry, ...log]), stopped: how === "ok" ? null : progress?.step ?? null, next: next(job.time ?? "02:00"), ...(how === "ok" && { lastSuccess: began.toISOString(), durationMs: entry.durationMs, size, count: Math.min(job.keep, (job.count ?? 0) + 1) }) });
}

// Whether it goes wrong this time, and where: always without room or connection, else as was chosen.
function fate(job: JobView): { step: StepId; message: string } | undefined {
  const pc = now.pcs.find((p) => p.id === job.pc), list = steps(job);
  const [seen] = pc ? withRooms(pc, now.jobs.filter((j) => j.pc === job.pc).map((j) => ({ ...j, status: "ok" as const }))).filter((j) => j.id === job.id) : [];
  if (seen?.status === "space") return { step: list[list.length - 1].id, message: seen.rooms?.temp?.short === 2 ? "중간 저장 폴더의 용량이 모자람" : "저장할 위치의 용량이 모자람" };
  if (seen?.status === "disconnected" || now.ends === "failed" || (now.ends === "mixed" && Math.random() < 0.3)) return failure(job);
}

// On every PC one at a time, as for real.
function tick() {
  const at = Date.now();
  for (const pc of new Set(now.jobs.map((j) => j.pc))) {
    const mine = now.jobs.filter((j) => j.pc === pc), job = mine.find((j) => j.status === "running") ?? mine.find((j) => j.status === "queued");
    if (!job) continue;
    const list = steps(job), p = plan.get(job.id);
    if (job.cancel === "going") { end(job, "cancelled"); continue; }
    const step = (i: number, began: number) => {
      plan.get(job.id)!.until = at + between(STEP[0], STEP[1]);
      change(job.id, { status: "running", detail: list[i].name, progress: { step: list[i].id, began, since: at, done: 0, total: 100, share: 0 } });
    };
    if (!p || !job.progress) {
      const wrong = fate(job);
      plan.set(job.id, { until: 0, fails: wrong ? Math.max(0, list.findIndex((s) => s.id === wrong.step)) : -1, why: wrong?.message ?? "", trial: job.trying });
      step(0, at);
      continue;
    }
    const here = list.findIndex((s) => s.id === job.progress!.step);
    if (at < p.until) change(job.id, { progress: { ...job.progress, share: (at - job.progress.since) / (p.until - job.progress.since) } });
    else if (here === p.fails) end(job, "failed");
    else if (here + 1 < list.length) step(here + 1, job.progress.began);
    else end(job, "ok");
  }
  drillTick();
  if (!now.jobs.some(isBusy) && !drillsOn()) { clearInterval(timer); timer = undefined; }
}

// Only manually added virtual cards take settings. Never keep passwords or send this form to a PC.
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

function savedCard(job: JobView, values: Record<string, unknown>): JobView {
  const text = (key: string) => String(values[key] ?? "").trim();
  const pc = now.pcs.find((p) => p.id === job.pc)!;
  const depots = depotsOf(pc, now.jobs.filter((j) => j.pc === pc.id));
  const place = (v: Record<string, unknown>) => {
    if (v.share !== "yes") {
      if (v.storage && v.storage !== "folder") throw new Error("가상 백업 카드에서는 안 됨");
      return { dest: String(v.dest ?? "").trim(), depot: undefined, drive: undefined };
    }
    const d = depots.find((item) => !item.copy && item.id === v.depot);
    return d ? { dest: d.dest, drive: d.drive, depot: { id: d.id, name: d.name, sub: job.name } } : { dest: "", depot: undefined, drive: undefined };
  };
  const updated: JobView = {
    ...job, ...place(values),
    more: (values.more as Record<string, unknown>[]).map((v) => ({ id: String(v.id), ...place(v) })),
    method: values.method as JobView["method"], via: values.via as JobView["via"], gone: values.gone as JobView["gone"],
    goneDays: Number(values.goneDays) || undefined, time: text("time"), days: Number(values.days) || 0,
    weekdays: values.repeat === "weekdays" ? (values.weekdays as string[]).map(Number) : undefined,
    keep: Number(values.keep) || 0, retryMinutes: Number(values.retryMinutes) || 0,
  };
  for (const key of ["prefix", "source", "address", "program", "service", "tempDir", "configFile", "healthUrl", "host", "container", "remotePath"] as const) updated[key] = text(key);
  updated.draft = missing(updated).length > 0;
  if (!isBusy(job) && (job.draft || updated.draft)) updated.status = updated.draft ? "draft" : job.enabled ? "waiting" : "off";
  updated.next = !updated.draft && job.enabled ? next(text("time")) : null;
  return Object.assign(updated, testSettings(updated, values));
}

function aboutJob(id: string, what: string, method: string, body?: unknown): unknown {
  const job = now.jobs.find((j) => j.id === id);
  if (!job) throw new Error("백업을 찾을 수 없음");
  if (isOff(job.pc)) throw new Error("PC와 연결이 끊김");
  if (what === "/log") return { log: logs.get(id) ?? [] };
  if (what === "/run" || what === "/try") run(id, what === "/try");
  else if (what === "/cancel") change(id, job.status === "queued" ? { status: logs.get(id)?.[0]?.ok === false ? "failed" : "ok", cancel: null, trying: false } : { cancel: "going" });
  else if (what === "/copies" && method === "GET") return storesAnswer(job);
  else if (what === "/copies") { const { names, store } = body as { names: string[]; store: string }; bring(job, names, store, false, (body as { overwrite?: boolean }).overwrite === true); }
  else if (what === "/copies/one") carry(job, body as Parameters<typeof carry>[1], false);
  else if (what === "/copies/stop") stopBringing(id);
  else if (what === "/files" && method === "DELETE") removeFile(id, (body as { name: string }).name);
  else if (!what && method === "DELETE") { plan.delete(id); logs.delete(id); forgetDrill(id); forgetTransfers(id); set({ jobs: now.jobs.filter((j) => j.id !== id) }); }
  else if (!what && method === "PUT") {
    const { enabled, rename, drill } = body as { enabled?: boolean; rename?: string; drill?: boolean };
    if (enabled !== undefined) change(id, { enabled, next: enabled && !job.draft ? next(job.time ?? "02:00") : null });
    else if (rename !== undefined) change(id, { name: rename });
    else if (drill !== undefined && Object.keys(body as object).every((key) => key.startsWith("drill")) && (!drill || job.pc)) {
      if (!drill) stopDrill(id, "테스트가 꺼졌거나 백업이 삭제되어 중단");
      change(id, { ...testSettings(job, body as Record<string, unknown>), drillHome: HOME });
    } else if (job.manual && (body as { loose?: boolean }).loose) {
      change(id, savedCard(job, body as Record<string, unknown>));
    } else throw new Error("가상 백업 카드는 설정 저장 안 됨");
  } else throw new Error("가상 백업 카드에서는 안 됨");
  return { ok: true };
}

// What one did, for the page that lists it. As in records-read.ts.
const recordsOf = (job: JobView): Rec[] => (logs.get(job.id) ?? []).map((e) => {
  const file = e.gone ? "삭제됨" : e.ok ? fileOf(e.message) : undefined, facts: [string, string][] = file ? [["백업 파일", file], ...(e.gone ? [] : [["저장 위치", job.drive ? cloudName(job.drive) : job.dest] as [string, string]])] : [];
  return { id: `${job.id} ${e.at}`, kinds: ["backup"], at: e.at, end: e.ok ? "ok" : e.cancelled ? "off" : "failed", name: job.name, type: job.type, text: e.message, size: e.size, ms: e.durationMs || undefined, step: e.step && stepText(e), facts };
});

function aboutPc(id: string, url: string, method: string, body?: unknown): unknown {
  const pc = now.pcs.find((p) => p.id === id);
  if (!pc) throw new Error("없는 PC");
  if (!pc.online && url.startsWith("/api/drills?") && url.includes("tests=1")) return drillsAnswer(pc, url, body);
  if (!pc.online) throw new Error("PC와 연결이 끊김");
  if (url === "/api/settings/pc") {
    const { spots } = disksAnswer(pc, "/api/disks") as { spots: { name: string; cloud?: unknown; total: number; free: number }[] };
    return { system: "가상", cpu: "가상 CPU", cores: 8, memory: { total: 32e9, free: 12e9 }, disks: spots.filter((s) => !s.cloud).map(({ name, total, free }) => ({ name, total, free })), addresses: [], since: new Date().toISOString(), folder: "/virtual", node: "" };
  }
  if (url === "/api/jobs" && method === "POST") {
    const made = blankCard((body as { type: JobType }).type, id);
    set({ jobs: [...now.jobs, { ...made, manual: true }] });
    return { id: made.id };
  }
  if (url === "/api/logs/records") return { records: now.jobs.filter((j) => j.pc === id).flatMap(recordsOf).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) };
  if (url === "/api/disks/move") {
    carry(now.jobs.find((j) => j.id === (body as { id: string }).id)!, body as Parameters<typeof carry>[1], true);
    return { ok: true };
  }
  const said = disksAnswer(pc, url, body) ?? drillsAnswer(pc, url, body);
  if (!said) throw new Error("가상 PC에서는 안 됨");
  go();
  return said;
}

// What the page asks about them is answered here. Undefined: it is about something real. Whatever names one of them never leaves the page, also when it is gone or nothing here knows what to say.
export function answer(url: string, method: string, body?: unknown): { answer: unknown } | { error: string } | undefined {
  try {
    const removed = method === "DELETE" && /^\/api\/pcs\/(virtual-pc-\d+)$/.exec(url)?.[1];
    if (removed) {
      forgetTransfers(undefined, removed);
      for (const { id, pc } of now.jobs) if (pc === removed) { forgetTransfers(id); plan.delete(id); logs.delete(id); forgetDrill(id); }
      set({ pcs: now.pcs.filter((p) => p.id !== removed), jobs: now.jobs.filter((j) => j.pc !== removed) });
      return { answer: { ok: true } };
    }
    const [, pc, rest] = /^\/api\/pc\/(virtual-pc-\d+)(\/.*)$/.exec(url) ?? [];
    const [, id, what = ""] = /\/api\/jobs\/(virtual-\d+)(\/[^?]*)?/.exec(url) ?? [];
    if (id) return { answer: aboutJob(id, what, method, body) };
    if ((rest ?? url) === "/api/disks/move-many" && String((body as { id?: string })?.id).startsWith(OURS)) {
      const { id: card, names, store } = body as { id: string; names: string[]; store: string };
      const job = now.jobs.find((j) => (j.pc ?? "") === (pc ?? "") && j.id === card);
      if (!job) throw new Error("없는 백업");
      bring(job, names, store, true, (body as { overwrite?: boolean }).overwrite === true);
      return { answer: { ok: true } };
    }
    if ((rest ?? url) === "/api/disks/drop" && (body as { single?: boolean })?.single) {
      const { id, place, name } = body as { id: string; place: string; name: string };
      if (id.startsWith(OURS)) {
        if (isOff(pc)) throw new Error("PC와 연결이 끊김");
        const job = now.jobs.find((j) => j.id === id);
        if (!job) throw new Error("없는 백업");
        if (isBusy(job)) throw new Error("백업 중에는 백업 파일 삭제 불가");
        if (removeVisitor(pc ?? "", id, place, name)) return { answer: { over: true, rows: [{ state: "gone" }] } };
        if ((job.pc ?? "") !== (pc ?? "")) throw new Error("없는 백업 파일");
        if (!pc) {
          if (place !== FIRST_PLACE) throw new Error("없는 백업 파일");
          removeFile(id, name);
          return { answer: { over: true, rows: [{ state: "gone" }] } };
        }
      }
    }
    if (pc) return { answer: aboutPc(pc, rest, method, body) };
    const { job, id: named, files } = (body ?? {}) as { job?: unknown; id?: unknown; files?: unknown };
    if (typeof job === "string" && job.startsWith(OURS)) return { answer: { message: "정상" } };
    if (url.includes(`/${OURS}`) || (typeof named === "string" && named.startsWith(OURS)) || (Array.isArray(files) && files.some((f: { job?: unknown } | null) => typeof f?.job === "string" && f.job.startsWith(OURS)))) return { error: "가상 백업 카드에서는 안 됨" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// The PCs and cards of the page with those that are only drawn behind them.
type Told = Record<string, DepotView[]>; // the stores of each PC
export function useWith(pcs: PcView[], jobs: JobView[] | null, depots: Told): { list: PcView[]; jobs: JobView[] | null; depots: Told } {
  const more = useVirtual();
  const result = useMemo(() => {
    if (!jobs || (!more.jobs.length && !more.pcs.length)) return { list: pcs, jobs, depots };
    const on = more.pcs.map((pc) => ({ pc, own: withRooms(pc, more.jobs.filter((j) => j.pc === pc.id)) }));
    return {
      depots: { ...depots, ...Object.fromEntries(on.map(({ pc, own }) => [pc.id, depotsOf(pc, own)])) },
      jobs: [...jobs, ...more.jobs.filter((j) => !j.pc), ...on.flatMap(({ own }) => own)],
      list: [...pcs, ...on.map(({ pc: { id, name, online, behind }, own }): PcView => {
        const { version } = more;
        return { id, name, online, system: "windows", version: version && Math.max(1, version - behind), count: own.length };
      })],
    };
  }, [pcs, jobs, depots, more]);
  useLayoutEffect(() => { copyTargets(result.list, result.depots); }, [result]);
  return result;
}
