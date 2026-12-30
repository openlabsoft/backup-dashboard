import { START } from "@/lib/limits";
import { FIRST_PLACE } from "@/lib/places";
import { cloudName, fileOf } from "@/lib/steps";
import type { Drilled, DrillReady, DrillRecord, DrillStep, DrillStepId, JobView, LogEntry } from "@/lib/types";
import { me } from "./me";
import { change, freeOf, isBusy, isLost, keptOf, logs, lostText, MAKES, now, one, OURS, type Pc } from "./pretend-state";

// Restore drills that are only drawn: those there were, and one right now. Nothing is unpacked anywhere.
type Result = DrillRecord["result"];
type End = { result: Result; message: string; at?: DrillStepId }; // at: the step it ends at
const PACE: Record<DrillStepId, number> = { find: 700, fetch: 4000, room: 700, unpack: 6000, clear: 700 }; // ms for a step of one that is drawn right now
export const HOME = `${MAKES}\\virtual\\drill`;
const GROWS = 2.4, SPARE = 1.2; // how much bigger one is when it is unpacked, and what is wanted besides
const OK: End = { result: "ok", message: "" };
const hidden = new Set<string>();
export function hideVirtualTests(ids: string[]) { for (const id of ids) hidden.add(id); }
const records = new Map<string, DrillRecord[]>(); // by the PC, the newest first
const waits = new Map<string, string | undefined>(); // and which kept backup, by when it was made: else the newest one
const live = new Map<string, { plan: DrillRecord; began: number; since: number; i: number; steps: DrillStep[] }>(); // by the backup
let made = 0;

export function forgetDrills() { records.clear(); hidden.clear(); waits.clear(); live.clear(); made = 0; }
export const forgetDrill = (id: string) => { waits.delete(id); live.delete(id); };
export const drillsOn = () => waits.size + live.size > 0;

const failure = (job: JobView): End => one<End>([{ result: "failed", message: "압축 파일이 깨짐", at: "unpack" }, { result: "failed", message: "백업 파일이 저장 위치에 없음", at: "find" }, ...(job.drive ? [{ result: "failed", message: job.drive.s3 ? `${cloudName(job.drive)}에 연결할 수 없음. 인터넷 문제` : "구글에 연결할 수 없음. 인터넷 문제", at: "fetch" } as End] : [])]);
const SKIPPED: End = { result: "skipped", message: "테스트 폴더의 빈 용량이 모자라 건너뜀", at: "room" };
const stopped = (): End => ({ result: "stopped", message: one(["같은 백업이 시작되어 양보", "버전업 또는 대시보드 중지로 중단", "직접 중단"]), at: "unpack" });

// All there is to tell about one, from its beginning to its end.
function record(job: JobView, entry: LogEntry | undefined, began: number, { result, message, at: stop }: End, by?: string): DrillRecord {
  const packed = entry?.size ?? 0, size = Math.round(packed * GROWS), files = Math.max(1, Math.round(size / 2.5e6)), cloud = !!job.drive, need = Math.round(size * SPARE);
  const took: Record<DrillStepId, number> = { find: 900, fetch: cloud ? packed / 4e4 : 0, room: 400, unpack: size / 2.5e5, clear: 1500 };
  const steps: DrillStep[] = [];
  let at = began, over = false;
  for (const id of ["find", "fetch", "room", "unpack", "clear"] as const) {
    if (over && id !== "clear") continue;
    const none = id === "fetch" && !cloud, here = id === stop, ms = none ? 0 : Math.max(1, Math.round(took[id] * (here ? 0.4 : 1)));
    steps.push({ id, at: new Date(at).toISOString(), ms, result: none ? "none" : here ? result : "ok" });
    at += ms;
    over ||= here;
  }
  const part = stop === "unpack" ? 0.4 : 1, open = steps.some((s) => s.id === "unpack"), got = cloud && steps.some((s) => s.id === "fetch") ? Math.round(packed * (stop === "fetch" ? 0.4 : 1)) : 0;
  return {
    id: `${OURS}drill-${++made}`, job: job.id, name: job.name, type: job.type, result, at: new Date(began).toISOString(), durationMs: at - began, message, ...(by !== undefined && { by }),
    place: FIRST_PLACE, where: job.drive ? cloudName(job.drive) : job.dest, dir: HOME, file: entry && fileOf(entry.message),
    ...(stop !== "find" && { parts: 1, packed }), ...(open && { files: Math.round(files * part), size: Math.round(size * part) }), most: got + (open ? Math.round(size * part) : 0), ...(open && stop === "unpack" && { last: "virtual/data-0042.bin" }),
    ...(steps.some((s) => s.id === "room") && { need, free: result === "skipped" ? Math.round(need * 0.55) : need * 4 }), steps,
  };
}
const drilled = ({ result, at, message, file, files, size, durationMs }: DrillRecord): Drilled => ({ result: result as Drilled["result"], at, message, file, files, size, durationMs });
function add(pc: string, all: DrillRecord[]) { records.set(pc, [...all, ...(records.get(pc) ?? [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))); }

// Those there were of one card, every so many days, each after a backup that went well. With what its card says of the last one.
export function pastDrills(job: JobView, days: number): Partial<JobView> {
  const good = (logs.get(job.id) ?? []).filter((e) => e.ok), all: DrillRecord[] = [];
  let before = Infinity;
  for (const entry of good) {
    const at = Date.parse(entry.at) + entry.durationMs + 60_000;
    if (before - at < days * 86_400_000 - 3_600_000 || at + (entry.size ?? 0) / 1e4 > Date.now()) continue; // none that would still run now
    before = at;
    const chance = Math.random(), end = now.ends === "ok" ? OK : now.ends === "failed" && !all.length ? failure(job) : chance < 0.1 ? failure(job) : chance < 0.17 ? SKIPPED : chance < 0.24 ? stopped() : OK;
    all.push(record(job, entry, at, end));
  }
  add(job.pc!, all);
  const last = all.find((r) => r.result !== "stopped");
  return { drill: { days, dir: "", time: START.drillTime, from: new Date().toISOString() }, drillHome: HOME, drilled: last ? drilled(last) : null };
}

const roomOf = (job: JobView) => { const pc = now.pcs.find((p) => p.id === job.pc)!; return freeOf(pc.disks.find((d) => d.id === MAKES)!, now.jobs.filter((j) => j.pc === pc.id)); };
const pick = (job: JobView, at?: string) => { const kept = keptOf(job); return kept.find((e) => e.at === at) ?? kept[0]; };
function needOf(job: JobView, entry: LogEntry) { const packed = entry.size ?? 0; return Math.round(packed * GROWS * SPARE + (job.drive ? packed : 0)); }

function begin(job: JobView) {
  const entry = pick(job, waits.get(job.id));
  waits.delete(job.id);
  if (!entry) return; // deleted meanwhile
  const little = roomOf(job) < needOf(job, entry);
  const lost = isLost(job), chance = Math.random();
  const end: End = lost ? { result: "failed", message: lostText(job), at: "find" } : little ? SKIPPED : now.ends === "ok" ? OK : now.ends === "failed" || chance < 0.2 ? failure(job) : chance < 0.3 ? SKIPPED : OK;
  const at = Date.now();
  live.set(job.id, { plan: record(job, entry, at, end, me.name), began: at, since: at, i: -1, steps: [] });
}

// One more moment of all that run. On every PC one at a time, and only while no backup runs there.
export function drillTick() {
  const at = Date.now();
  for (const id of [...waits.keys()]) {
    const job = now.jobs.find((j) => j.id === id);
    if (!job) waits.delete(id);
    else if (!now.jobs.some((j) => j.pc === job.pc && (isBusy(j) || live.has(j.id)))) begin(job);
  }
  for (const [id, it] of [...live]) {
    const job = now.jobs.find((j) => j.id === id), { plan } = it;
    if (!job) { live.delete(id); continue; }
    const here = plan.steps[it.i], pace = here && (here.result === "none" ? 0 : PACE[here.id] * (here.id !== "clear" && here.result !== "ok" ? 0.4 : 1));
    if (!here || at - it.since >= pace) {
      const last = it.steps.at(-1);
      if (last && here.result !== "none") Object.assign(last, { ms: Math.max(1, at - it.since), result: here.result });
      const next = plan.steps[++it.i];
      it.since = at;
      if (!next) { finish(job, { ...plan, durationMs: at - it.began, steps: it.steps }); continue; }
      it.steps.push({ id: next.id, at: new Date(at).toISOString(), ms: 0, result: next.result === "none" ? "none" : "ok" });
    }
    const step = plan.steps[it.i], part = Math.min(1, (at - it.since) / PACE[step.id]), packed = plan.packed ?? 0, whole = packed * GROWS;
    const cloud = !!job.drive, from = cloud ? 0.5 : 0, moves = step.id === "fetch" && cloud ? packed : step.id === "unpack" ? whole : 0;
    const share = step.id === "find" ? 0 : step.id === "fetch" ? part * from : step.id === "room" ? from : step.id === "unpack" ? from + part * (1 - from) : 1;
    change(id, { drilling: { share, at: plan.at, where: plan.where, steps: structuredClone(it.steps), packed, done: moves * part, total: moves } });
  }
}
// The next regular one is not counted from this one, which a person asked for: as in drill.ts.
function finish(job: JobView, record: DrillRecord) {
  const before = job.drilled;
  live.delete(job.id);
  add(job.pc!, [record]);
  change(job.id, { drilling: null, ...(record.result !== "stopped" && { drilled: { ...drilled(record), regular: before ? (before.regular === undefined ? { at: before.at, result: before.result } : before.regular) : null } }) });
}
// Also when its own backup begins: that comes first.
export function stopDrill(id: string, message = "직접 중단") {
  waits.delete(id);
  const it = live.get(id), job = now.jobs.find((j) => j.id === id);
  if (!it || !job) return;
  const at = Date.now(), last = it.steps.at(-1);
  if (last && last.result !== "none" && !last.ms) Object.assign(last, { ms: Math.max(1, at - it.since), result: "stopped" });
  const open = it.steps.some((s) => s.id === "unpack"), { files, size, most, last: file, ...rest } = it.plan;
  finish(job, { ...rest, result: "stopped", message, durationMs: at - it.began, ...(open && { files, size, most, last: file ?? "virtual/data-0042.bin" }), steps: [...it.steps.filter((s) => s.id !== "clear"), { id: "clear", at: new Date(at).toISOString(), ms: 300, result: "ok" }] });
}

// What the page for the drills asks. Undefined: it asked for something else.
export function drillsAnswer(pc: Pc | undefined, url: string, body?: unknown): unknown {
  if (pc && /^\/api\/drills(\?|$)/.test(url)) return { records: (records.get(pc.id) ?? []).filter((r) => !url.includes("tests=1") || !hidden.has(r.id)), more: false, waits: now.jobs.filter((j) => j.pc === pc.id && waits.has(j.id)).map((j) => j.id) };
  const [, id, what, query] = /^\/api\/drills\/([\w-]+)\/(now|stop|remove|ready)(?:\?(.*))?$/.exec(url) ?? [];
  if (!id) return;
  const job = now.jobs.find((j) => j.id === id);
  if (!job) throw new Error("백업을 찾을 수 없음");
  if (!job.pc) throw new Error("가상 백업 카드에서는 안 됨");
  if (what === "ready") {
    const entry = pick(job, new URLSearchParams(query).get("at") ?? undefined), files = keptOf(job).map((e) => ({ at: e.at, name: fileOf(e.message)!, size: e.size, places: [FIRST_PLACE] }));
    if (!entry) return { files, dir: HOME, problem: "테스트할 백업 파일 없음" } satisfies DrillReady;
    const scoped = new URLSearchParams(query).has("place");
    const ready: DrillReady = { scoped, files: scoped ? files.filter((f) => f.at === entry.at) : files, file: entry.at, place: FIRST_PLACE, dir: HOME, free: roomOf(job) };
    return isLost(job) ? { ...ready, problem: lostText(job) } : { ...ready, packed: entry.size, need: needOf(job, entry), exact: !job.drive };
  }
  if (what === "remove") { stopDrill(id, "복원 테스트 제거로 중단"); change(id, { drill: undefined, drillRemoved: true }); }
  else if (what === "stop") stopDrill(id);
  else if (live.has(id) || waits.has(id)) throw new Error("이미 테스트 중이거나 차례를 기다리는 중");
  else if (!keptOf(job).length) throw new Error("테스트할 백업 파일 없음");
  else {
    change(id, { drillRemoved: undefined });
    waits.set(id, (body as { at?: string } | undefined)?.at);
  }
  return { ok: true };
}
