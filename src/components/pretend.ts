import { useMemo, useSyncExternalStore } from "react";
import { HELD } from "@/lib/held";
import { stepEntry, steps } from "@/lib/steps";
import type { JobType, JobView, LogEntry, PcView } from "@/lib/types";
import { TYPE_NAME } from "./kinds";

// Developer mode: PCs and backup cards that are only drawn. They live in this page until it is closed or read again: the program, the disk and the real backups never hear of them.
const OURS = "virtual-";
export type Ends = "ok" | "failed" | "mixed"; // how their backups end
const CARDS = 5, TICK = 400, STEP = [1200, 4200]; // ms for a step: at least, at most
const TYPES: JobType[] = ["gitea", "postgres", "docker", "folder", "jenkins", "mysql", "perforce", "mongodb", "gitlab", "redis", "teamcity", "oracle", "svn", "mariadb", "mssql"];

type Pc = { id: string; name: string; online: boolean };
type State = { pcs: Pc[]; jobs: JobView[]; ends: Ends };
let now: State = { pcs: [], jobs: [], ends: "mixed" };
let made = 0, madePcs = 0, timer: ReturnType<typeof setInterval> | undefined;
const plan = new Map<string, { until: number; fails: number; trial: boolean }>(); // of what runs: when its step ends, and at which step it goes wrong
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => { now = { ...now, ...next }; for (const tell of listeners) tell(); };
const change = (id: string, next: Partial<JobView>) => set({ jobs: now.jobs.map((j) => (j.id === id ? { ...j, ...next } : j)) });
export const useVirtual = () => useSyncExternalStore((tell) => { listeners.add(tell); return () => listeners.delete(tell); }, () => now);

const between = (from: number, to: number) => from + Math.random() * (to - from);
const no2 = (n: number) => String(n).padStart(2, "0");
const nameAt = (type: string, at: Date) => `${type}-${at.getFullYear()}${no2(at.getMonth() + 1)}${no2(at.getDate())}-${no2(at.getHours())}${no2(at.getMinutes())}${no2(at.getSeconds())}`;
const GOOD = (type: string, at: Date) => `${nameAt(type, at)} 폴더에 저장 완료`, BAD = "가상 실패";
const next = (time: string) => { const at = new Date(); at.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0); if (at.getTime() < Date.now()) at.setDate(at.getDate() + 1); return at.toISOString(); };

function card(type: JobType, pc: string): JobView {
  const n = ++made, time = `${no2(Math.floor(between(0, 24)))}:${n % 2 ? "30" : "00"}`, size = Math.round(between(2e7, 9e10));
  const log: LogEntry[] = Array.from({ length: 6 }, (_, i) => {
    const at = new Date(Date.now() - (i + Math.random()) * 86_400_000), ok = (n + i) % 5 !== 0;
    return { ok, at: at.toISOString(), message: ok ? GOOD(type, at) : BAD, durationMs: Math.round(between(4e3, 9e5)), ...(ok && { size: Math.round(size * (1 - i * 0.01)) }) };
  });
  const last = log.find((e) => e.ok)!;
  const held = Object.hasOwn(HELD, type) || type === "forgejo" || type === "gitlab";
  return {
    id: `${OURS}${n}`, pc: pc || undefined, type, name: `가상 ${TYPE_NAME[type]} ${n}`, source: held ? "" : "/virtual", address: "", program: "", dest: "/virtual/backup", tempDir: "/virtual/temp", ...(held && { via: "docker", container: "virtual" }),
    prefix: type, time, days: 1, keep: 3, retryMinutes: 30, enabled: true,
    status: log[0].ok ? "ok" : "failed", detail: log[0].message, calm: null, next: next(time), lastSuccess: last.at, count: 3, size, durationMs: last.durationMs,
    progress: null, trying: false, trial: null, stopped: null, laps: null, cancel: null, saved: null, rooms: {}, log,
  };
}

export const addPc = () => set({ pcs: [...now.pcs, { id: `${OURS}pc-${++madePcs}`, name: `가상 PC ${madePcs}`, online: true }] });
// One after the other onto the PCs that are only drawn, or without any onto this one.
export const addCards = () => { const at = now.jobs.length; set({ jobs: [...now.jobs, ...Array.from({ length: CARDS }, (_, i) => card(TYPES[(at + i) % TYPES.length], now.pcs.length ? now.pcs[(at + i) % now.pcs.length].id : ""))] }); };
export const setEnds = (ends: Ends) => set({ ends });
export const connect = (online: boolean) => set({ pcs: now.pcs.map((p) => ({ ...p, online })) });
export const runAll = () => { for (const j of now.jobs) run(j.id, false); };
export const clear = () => { clearInterval(timer); timer = undefined; plan.clear(); made = madePcs = 0; if (now.jobs.length || now.pcs.length) set({ pcs: [], jobs: [] }); };

function run(id: string, trial: boolean) {
  const job = now.jobs.find((j) => j.id === id);
  if (!job || job.status === "running" || job.status === "queued") return;
  change(id, { status: "queued", detail: "", trying: trial, cancel: "can", stopped: null });
  timer ??= setInterval(tick, TICK);
}

function end(job: JobView, how: "ok" | "failed" | "cancelled") {
  const { progress } = job, at = new Date(), list = steps(job), trial = plan.get(job.id)?.trial;
  plan.delete(job.id);
  const over = { progress: null, trying: false, cancel: null };
  const [before] = job.log;
  if (trial) return change(job.id, { ...over, status: before.ok ? "ok" : "failed", detail: before.message, trial: how === "cancelled" ? null : { ok: how === "ok", at: at.toISOString(), message: how === "ok" ? "백업 준비 완료. 저장한 것은 없음" : BAD } });
  const began = new Date(progress?.began ?? at.getTime()), message = how === "ok" ? GOOD(job.type, began) : how === "failed" ? BAD : "취소함";
  const entry: LogEntry = { ok: how === "ok", ...(how === "cancelled" && { cancelled: true }), at: began.toISOString(), message, durationMs: at.getTime() - began.getTime(), ...(how === "ok" ? { size: job.size ?? 1e9 } : how === "failed" ? stepEntry(list, progress?.step) : {}) };
  change(job.id, { ...over, status: how, detail: message, log: [entry, ...job.log], stopped: how === "ok" ? null : progress?.step ?? null, next: next(job.time ?? "02:00"), ...(how === "ok" && { lastSuccess: began.toISOString(), durationMs: entry.durationMs }) });
}

// On every PC one at a time, as for real.
function tick() {
  const at = Date.now();
  for (const pc of new Set(now.jobs.map((j) => j.pc))) {
    const mine = now.jobs.filter((j) => j.pc === pc), job = mine.find((j) => j.status === "running") ?? mine.find((j) => j.status === "queued");
    if (!job) continue;
    const list = steps(job), p = plan.get(job.id);
    if (job.cancel === "going") { end(job, "cancelled"); continue; }
    const go = (i: number, began: number) => {
      plan.get(job.id)!.until = at + between(STEP[0], STEP[1]);
      change(job.id, { status: "running", detail: list[i].name, progress: { step: list[i].id, began, since: at, done: 0, total: 100, share: 0 } });
    };
    if (!p || !job.progress) {
      const fails = now.ends === "failed" || (now.ends === "mixed" && Math.random() < 0.3) ? Math.floor(between(1, list.length)) : -1;
      plan.set(job.id, { until: 0, fails, trial: job.trying });
      go(0, at);
      continue;
    }
    const here = list.findIndex((s) => s.id === job.progress!.step);
    if (at < p.until) change(job.id, { progress: { ...job.progress, share: (at - job.progress.since) / (p.until - job.progress.since) } });
    else if (here === p.fails) end(job, "failed");
    else if (here + 1 < list.length) go(here + 1, job.progress.began);
    else end(job, "ok");
  }
  if (!now.jobs.some((j) => j.status === "running" || j.status === "queued")) { clearInterval(timer); timer = undefined; }
}

// What the page asks about them is answered here. Undefined: it is about something real.
export function answer(url: string, method: string, body?: unknown): { answer: unknown } | { error: string } | undefined {
  const [, id, what = ""] = /\/api\/jobs\/(virtual-\d+)(\/[^?]*)?/.exec(url) ?? [];
  if (id) {
    const job = now.jobs.find((j) => j.id === id);
    if (!job) return { error: "백업을 찾을 수 없음" };
    if (what === "/log") return { answer: { log: job.log } };
    if (what === "/run" || what === "/try") run(id, what === "/try");
    else if (what === "/cancel") change(id, job.status === "queued" ? { status: job.log[0].ok ? "ok" : "failed", cancel: null, trying: false } : { cancel: "going" });
    else if (!what && method === "DELETE") { plan.delete(id); set({ jobs: now.jobs.filter((j) => j.id !== id) }); }
    else if (!what && method === "PUT") {
      const { enabled, rename } = body as { enabled?: boolean; rename?: string };
      if (enabled !== undefined) change(id, { enabled, next: enabled ? next(job.time ?? "02:00") : null });
      else if (rename !== undefined) change(id, { name: rename });
      else return { error: "가상 백업 카드는 설정 저장 안 됨" };
    } else return { error: "가상 백업 카드에서는 안 됨" };
    return { answer: { ok: true } };
  }
  const [, pc, rest] = /^\/api\/pc\/(virtual-pc-\d+)(\/.*)$/.exec(url) ?? [];
  if (pc) {
    if (rest === "/api/settings/pc") return { answer: { system: "가상", cpu: "가상 CPU", cores: 8, memory: { total: 32e9, free: 12e9 }, disks: [{ name: "C:", total: 1e12, free: 4e11 }, { name: "D:", total: 4e12, free: 2e11 }], addresses: [], since: new Date().toISOString(), folder: "/virtual", node: "" } };
    if (rest !== "/api/jobs" || method !== "POST") return { error: "가상 PC에서는 안 됨" };
    const one = card((body as { type: JobType }).type, pc);
    set({ jobs: [...now.jobs, one] });
    return { answer: { id: one.id } };
  }
  if ((body as { job?: string } | undefined)?.job?.startsWith(OURS)) return { answer: { message: "정상" } };
}

// The PCs and cards of the page with those that are only drawn behind them.
export function useWith(pcs: PcView[], jobs: JobView[] | null): { list: PcView[]; jobs: JobView[] | null } {
  const more = useVirtual();
  return useMemo(() => {
    if (!jobs || (!more.jobs.length && !more.pcs.length)) return { list: pcs, jobs };
    return {
      jobs: [...jobs, ...more.jobs],
      list: [...pcs, ...more.pcs.map((p): PcView => {
        const own = more.jobs.filter((j) => j.pc === p.id), bad = own.filter((j) => j.status === "failed").length;
        return { ...p, system: "linux", version: pcs[0]?.version ?? null, count: own.length, ok: own.length - bad, bad, busy: own.filter((j) => j.status === "running" || j.status === "queued").length, next: own.map((j) => j.next).filter((n) => n !== null).sort()[0] ?? null };
      })],
    };
  }, [pcs, jobs, more]);
}
