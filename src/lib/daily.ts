import { placesOf } from "./places";
import { cloudName, fileOf, stepText } from "./steps";
import type { DrillRecord, JobStatus, JobView, LogEntry } from "./types";

// The report of one day: what is told in it. The page and the program make the same words from the same figures. Nothing here may need Node.
export const DAILY_PARTS = [["failed", "실패한 백업과 이유"], ["less", "용량이 크게 줄어든 백업"], ["short", "용량 부족한 곳"], ["away", "연결 끊긴 PC"], ["drills", "복원 훈련 결과"], ["plan", "오늘 예정된 백업"]] as const; // besides how many went well or not and the room left, which are always there
export type DailyPart = (typeof DAILY_PARTS)[number][0];
export type DailySettings = { on: boolean; time: string; ways?: string[]; skip?: boolean; parts: DailyPart[] }; // ways: none chosen yet means those that are on; skip: not sent about a day on which nothing was wrong
export const DAILY: DailySettings = { on: false, time: "08:00", parts: DAILY_PARTS.map(([id]) => id) };

export type Space = { key: string; name: string; pc: string; free: number | null; total: number | null; short: 0 | 1 | 2 };
export const DAILY_WAIT = 2 * 60 * 1000; // ms after the program started or the PC woke up: the other PCs connect first
const LESS = 0.5; // a backup smaller than this share of the one before wants to be looked at

export const dayBegin = (when: number, away = 0) => { const d = new Date(when); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + away).getTime(); };

// What one run added to the places it is kept at. Counted as in Stats.tsx, so that both tell the same.
function added(job: JobView, e: LogEntry, before?: LogEntry) {
  if (!e.ok || !e.size) return 0;
  const size = job.method === "sync" && !fileOf(e.message) ? Math.max(0, e.size - (before?.size ?? 0)) : e.size;
  return size * (e.names ? Object.keys(e.names).length || placesOf(job).length : 1);
}

// How one backup card did on that day. A cancelled run does not count, as in the statistics. log: newest first; by: how much bigger the last one is than the good one before it.
export type DailyRow = { job: JobView; runs: LogEntry[]; last: LogEntry; bad: number; size: number; by: number | null; less: boolean };
export function rowOf(job: JobView, log: LogEntry[], from: number, to: number): DailyRow | null {
  const all = log.filter((e) => !e.cancelled), runs = all.filter((e) => { const when = Date.parse(e.at); return when >= from && when < to; });
  if (!runs.length) return null;
  const beforeOf = (e: LogEntry) => all.slice(all.indexOf(e) + 1).find((o) => o.ok && o.size !== undefined);
  const last = runs[0], before = last.ok ? beforeOf(last) : undefined;
  const by = last.ok && last.size !== undefined && before ? last.size - before.size! : null;
  return { job, runs, last, bad: runs.filter((e) => !e.ok).length, size: runs.reduce((sum, e) => sum + added(job, e, beforeOf(e)), 0), by, less: by !== null && last.size! < before!.size! * LESS };
}

// It cannot back up right now, though nothing failed.
const STUCK: Partial<Record<JobStatus, string>> = { disconnected: "연결 안 됨", space: "공간 부족", late: "밀림" };
type Line = { name: string; pc: string; why: string };
export type Asked = {
  day: number; now: number; jobs: JobView[]; logOf: (job: JobView) => LogEntry[]; drills: DrillRecord[]; away: string[];
  nameOf: (job: JobView) => string; pcOf: (job: JobView) => string; tr: (text: string) => string; language: string;
};
export function figuresOf({ day, now, jobs, logOf, drills, away, nameOf, pcOf, tr, language }: Asked): DailyFigures & { rows: DailyRow[]; stuckJobs: JobView[]; drilled: DrillRecord[] } {
  const end = dayBegin(day, 1), today = dayBegin(now), isNew = day >= dayBegin(now, -1); // how things stand now is told with today and the day before only
  const rows = jobs.flatMap((job) => rowOf(job, logOf(job), day, end) ?? []).sort((a, b) => Date.parse(a.last.at) - Date.parse(b.last.at));
  const drilled = drills.filter((r) => { const when = Date.parse(r.at); return when >= day && when < end; }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const failed = rows.filter((r) => !r.last.ok), line = (job: JobView, why: string): Line => ({ name: nameOf(job), pc: pcOf(job), why });
  const stuckJobs = isNew ? jobs.filter((job) => !job.draft && STUCK[job.status] && !failed.some((r) => r.job === job)) : [];
  const reason = (e: LogEntry) => { const step = stepText(e); return step ? `${tr(step)}: ${tr(e.message)}` : tr(e.message); };
  return {
    day, rows, stuckJobs, drilled, ok: rows.length - failed.length, bad: failed.length, away: isNew ? away : [],
    failed: failed.map((r) => line(r.job, reason(r.last))),
    stuck: stuckJobs.map((job) => line(job, [tr(STUCK[job.status]!), tr(job.detail)].filter(Boolean).join(". "))),
    less: rows.filter((r) => r.less).map((r) => line(r.job, `${size(r.last.size! - r.by!, language)} → ${size(r.last.size!, language)}`)),
    spaces: isNew ? spacesOf(jobs, pcOf) : [], // how much was left on an earlier day was not written down
    drills: { ok: drilled.filter((r) => r.result === "ok").length, bad: drilled.filter((r) => r.result === "failed").length },
    plan: isNew ? jobs.flatMap((job) => { const at = job.enabled && !job.draft && job.next ? Math.max(Date.parse(job.next), now) : 0; return at && at < dayBegin(today, 1) ? [{ at, name: nameOf(job) }] : []; }).sort((a, b) => a.at - b.at) : [],
  };
}

export type DailyFigures = {
  day: number; ok: number; bad: number; // backup cards, by how the last try of the day ended
  failed: Line[]; // those that had no good backup after it on that day
  stuck: Line[]; // not failed, but cannot back up now
  less: Line[];
  spaces: Space[]; away: string[];
  drills: { ok: number; bad: number };
  plan: { at: number; name: string }[];
};

const diskOf = (dir: string) => /^[a-z]:/i.exec(dir)?.[0].toUpperCase() ?? /^(\\\\[^\\]+\\[^\\]+|\/(Volumes|mnt)\/[^/]+|\/(run\/)?media\/[^/]+\/[^/]+)/.exec(dir)?.[0] ?? "/";
// The disks and clouds that backups are kept on, the fullest first. Each once, also when several backups share it.
export function spacesOf(jobs: JobView[], pcOf: (job: JobView) => string): Space[] {
  const all = new Map<string, Space>();
  for (const job of jobs) for (const { id, dest, drive } of placesOf(job)) {
    const room = job.rooms?.[id];
    if (!room?.known || (!drive && !dest)) continue;
    const name = drive ? cloudName(drive) : diskOf(dest), key = `${job.pc ?? ""} ${room.disk ?? name}`, before = all.get(key), short = job.enabled ? room.short : 0;
    if (!before || short > before.short) all.set(key, { key, name, pc: pcOf(job), free: room.free, total: room.total, short });
  }
  const left = ({ free, total }: Space) => (total && free !== null ? free / total : 1);
  return [...all.values()].sort((a, b) => b.short - a.short || left(a) - left(b));
}

const SHORT = 200; // letters, all that Kakao takes
const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, Math.max(0, most - 1))}…` : s);
export function size(n: number, language: string) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  for (; n >= 1024 && i < units.length - 1; i++) n /= 1024;
  return `${n.toLocaleString(language, { maximumFractionDigits: n < 10 && i > 0 ? 1 : 0 })}${units[i]}`;
}

// title: of a mail. long: all of it. short: for Kakao.
export function dailyWords(d: DailyFigures, parts: DailyPart[], tr: (text: string) => string, language: string, pc = ""): { ok: boolean; title: string; long: string; short: string } {
  const day = new Date(d.day).toLocaleDateString(language, { month: "long", day: "numeric", weekday: "short" });
  const has = (part: DailyPart) => parts.includes(part);
  const low = d.spaces.filter((s) => s.short);
  const ok = !d.bad && !d.stuck.length && !d.less.length && !low.length && !d.away.length && !d.drills.bad; // also what is not told in it
  const title = `${ok ? "✅" : "🔴"} ${tr("백업 일일 보고서")}: ${day}`;
  const count = [pc, tr(`성공 ${d.ok}, 실패 ${d.bad}`)].filter(Boolean).join(" · "); // pc: when there is only one
  const room = (s: Space) => `${[s.pc, tr(s.name)].filter(Boolean).join(" ")} ${s.free === null ? "" : `${size(s.free, language)}${s.total ? ` / ${size(s.total, language)}` : ""}`}`.trim();
  const mark = (s: Space) => (has("short") && s.short ? ` (${tr(s.short === 2 ? "용량 부족" : "용량 얼마 안 남음")})` : "");
  const long = [title, count];
  const part = (name: string, lines: string[]) => { if (lines.length) long.push("", `[${tr(name)}]`, ...lines); };
  const told = (f: Line) => `- ${f.name}${f.pc ? ` (${f.pc})` : ""}: ${f.why}`;
  if (has("failed")) part("실패한 백업", d.failed.map(told));
  if (has("failed")) part("지금 백업할 수 없음", d.stuck.map(told));
  if (has("less")) part("용량이 크게 줄어든 백업", d.less.map(told));
  part("남은 용량", d.spaces.map((s) => `- ${room(s)}${mark(s)}`));
  if (has("away")) part("연결 끊긴 PC", d.away.map((name) => `- ${name}`));
  if (has("drills") && d.drills.ok + d.drills.bad) part("복원 훈련", [`- ${tr(`성공 ${d.drills.ok}, 실패 ${d.drills.bad}`)}`]);
  if (has("plan")) part("오늘 예정된 백업", d.plan.map((p) => `- ${new Date(p.at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} ${p.name}`));
  // What matters most comes first, as many lines as there is room for.
  const small = [title, count];
  const more = [
    has("failed") && d.failed.length && `${tr("실패")}: ${cut(d.failed.map((f) => f.name).join(", "), 60)}`,
    has("failed") && d.stuck.length && `${tr("지금 백업할 수 없음")}: ${cut(d.stuck.map((f) => f.name).join(", "), 40)}`,
    has("less") && d.less.length && `${tr("용량 줄어듦")}: ${cut(d.less.map((f) => f.name).join(", "), 30)}`,
    has("away") && d.away.length && `${tr("연결 끊긴 PC")}: ${cut(d.away.join(", "), 30)}`,
    has("drills") && d.drills.bad && `${tr("복원 훈련")}: ${tr(`성공 ${d.drills.ok}, 실패 ${d.drills.bad}`)}`,
    d.spaces.length && `${tr("남은 용량")}: ${d.spaces.map(room).join(", ")}`,
  ].filter((line) => typeof line === "string");
  for (const line of more) { const left = SHORT - small.join("\n").length - 1; if (left > 12) small.push(cut(line, left)); }
  return { ok, title, long: long.join("\n"), short: small.join("\n") };
}
