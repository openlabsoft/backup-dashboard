import { FIXED } from "./fixed";
import { placesOf } from "./places";
import { cloudName, fileOf, stepText } from "./steps";
import type { DrillRecord, JobStatus, JobView, LogEntry } from "./types";

// The report of one day: what is told in it. The page and the program make the same words from the same figures. Nothing here may need Node.
export const DAILY_PARTS = [["failed", "실패한 백업과 이유"], ["less", "용량이 크게 줄어든 백업"], ["short", "용량 부족한 곳"], ["away", "연결 끊긴 PC"], ["old", "오래된 백업"], ["cut", "곧 끊기는 클라우드 연결"], ["drills", "복원 훈련 결과"], ["plan", "오늘 예정된 백업"]] as const; // besides how many went well or not and the room left, which are always there
export type DailyPart = (typeof DAILY_PARTS)[number][0];
export type DailySettings = { on: boolean; time: string; ways?: string[]; skip?: boolean; parts: DailyPart[] }; // ways: none chosen yet means those that are on; skip: not sent about a day on which nothing was wrong
// Parts that came later are in it for who chose before there were any, until that is chosen again. seen: those there were then.
export type DailyKept = Partial<DailySettings> & { last?: string; seen?: string[] };
const AT_FIRST = ["failed", "less", "short", "away", "drills", "plan"];
export const partsOf = ({ parts, seen = AT_FIRST }: DailyKept = {}): DailyPart[] => DAILY_PARTS.map(([id]) => id).filter((id) => !parts || parts.includes(id) || !seen.includes(id));
export const DAILY: DailySettings = { on: false, time: "08:00", parts: DAILY_PARTS.map(([id]) => id) };

export type Space = { key: string; name: string; pc: string; free: number | null; total: number | null; short: 0 | 1 | 2; more: number; cloud: boolean; told: boolean }; // told: a card that has no room there says so already, or its PC is away and that is told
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

// How a card stands now, and as what it is counted: once only. failed: it was tried and did not work. space, cut: there is no room, or the original, the place or the cloud cannot be reached. late: its time has passed.
export type Stand = "failed" | "space" | "cut" | "late";
const STAND: Partial<Record<JobStatus, Stand>> = { failed: "failed", retry: "failed", space: "space", disconnected: "cut", late: "late" };
export const standOf = (job: JobView): Stand | undefined => (job.draft ? undefined : STAND[job.status]);
export const STAND_WORD: Record<Stand, string> = { failed: "실패", space: "공간 부족", cut: "연결 안 됨", late: "밀림" };

const DAY = 86_400_000;
// The most days there are between two backups as they are set, and for how many days none worked once that is longer. 0: all is as it should be. The same as in Board.tsx.
function pause({ weekdays, days }: JobView) {
  if (!weekdays?.length) return Math.max(1, days);
  const all = [...weekdays].sort((a, b) => a - b);
  return Math.max(...all.map((day, i) => (i + 1 < all.length ? all[i + 1] : all[0] + 7) - day));
}
function overdue(job: JobView, now: number) {
  const since = job.lastSuccess ?? job.scheduledFrom, noon = (at: number | string) => new Date(at).setHours(12, 0, 0, 0);
  if (!job.enabled || job.draft || !since) return 0;
  const days = Math.round((noon(now) - noon(since)) / DAY);
  return days > pause(job) ? days : 0;
}

// One thing that wants to be looked at. word and why: in Korean, looked up when they are shown. soon: not wrong yet.
export type Need = { key: string; of: DailyPart; on: "job" | "pc" | "disk" | "cloud"; job?: JobView; type?: JobView["type"]; name: string; pc: string; word: string; why: string; soon?: true };
export type DailyFigures = {
  day: number; ok: number; bad: number; space: number; cut: number; // backup cards, each counted once: how the last try of the day ended, and what cannot back up now
  needs: Need[]; spaces: Space[];
  drills: { ok: number; bad: number };
  plan: { at: number; name: string }[];
};
export type Asked = {
  day: number; now: number; jobs: JobView[]; logOf: (job: JobView) => LogEntry[]; drills: (DrillRecord & { pc?: string })[]; pcs: { id: string; name: string; online: boolean }[];
  nameOf: (job: JobView) => string; pcOf: (job: JobView) => string; language: string;
};
export function figuresOf({ day, now, jobs, logOf, drills, pcs, nameOf, pcOf, language }: Asked) {
  const end = dayBegin(day, 1), today = dayBegin(now), isNew = day >= dayBegin(now, -1); // how things stand now is told with today and the day before only
  const online = (job: JobView) => pcs.find((p) => p.id === (job.pc ?? ""))?.online ?? true;
  const when = (at: number | string) => new Date(at).toLocaleString(language, { month: language === "ko" ? "long" : "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const rows = jobs.flatMap((job) => rowOf(job, logOf(job), day, end) ?? []).sort((a, b) => Date.parse(a.last.at) - Date.parse(b.last.at));
  const drilled = drills.filter((r) => { const at = Date.parse(r.at); return at >= day && at < end; }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const stands = isNew ? jobs.filter((job) => standOf(job)) : [], stuck = stands.filter((job) => standOf(job) !== "failed");
  // Where the newest try is what left it without room or connection, it is counted as that and not as failed too.
  const other = new Map<JobView, Stand>();
  for (const { job, last } of rows) { const as = standOf(job); if (isNew && !last.ok && (as === "space" || as === "cut") && logOf(job).find((e) => !e.cancelled) === last) other.set(job, as); }
  const failed = rows.filter((r) => !r.last.ok && !other.has(r.job));
  // It failed on an earlier day, and nothing was better since.
  const still = stands.flatMap((job) => { const last = logOf(job).find((e) => !e.cancelled && Date.parse(e.at) < end); return standOf(job) === "failed" && last && !last.ok && Date.parse(last.at) < day ? [{ job, last }] : []; });

  const reason = (e: LogEntry) => [stepText(e), e.message].filter(Boolean).join(": ");
  const long = (job: JobView, why: string) => { const days = isNew ? overdue(job, now) : 0; return [why, days ? `${days}일째 성공 없음` : ""].filter(Boolean).join(" · "); };
  const card = (job: JobView, of: DailyPart, word: string, why: string): Need => ({ key: `${of} ${job.id}`, of, on: "job", job, type: job.type, name: nameOf(job), pc: pcOf(job), word, why });
  const told = new Set([...failed, ...still].map((r) => r.job).concat(stuck));
  const old = isNew ? jobs.filter((job) => online(job) && !told.has(job) && overdue(job, now)) : [];
  const ends = new Map<string, Need>();
  if (isNew) for (const job of jobs) if (!job.draft && online(job)) for (const { drive } of placesOf(job)) {
    if (!drive?.ends || drive.connection !== "ok" || Date.parse(drive.ends) - now >= FIXED.cutSoon) continue;
    const cloud = cloudName(drive), key = `cut ${job.pc ?? ""} ${cloud} ${drive.ends}`;
    if (!ends.has(key)) ends.set(key, { ...card(job, "cut", "곧 연결 끊김", `${cloud} 연결 끊기는 시각 ${when(drive.ends)}`), key, soon: true });
  }
  const spaces = isNew ? spacesOf(jobs, pcOf, online) : []; // how much was left on an earlier day was not written down
  const needs: Need[] = [
    ...failed.map(({ job, runs, last }) => card(job, "failed", runs.length > 1 ? `실패 ${runs.length}번` : "실패", long(job, reason(last)))),
    ...still.map(({ job, last }) => card(job, "failed", "실패", long(job, `${when(last.at)} · ${reason(last)}`))),
    ...stuck.map((job): Need => ({ ...card(job, "failed", STAND_WORD[standOf(job)!], long(job, job.detail || (job.next ? `예정 시각 ${when(job.next)}` : ""))), key: `stuck ${job.id}` })),
    ...(isNew ? pcs.filter((p) => !p.online).map((p): Need => ({ key: `pc ${p.id}`, of: "away", on: "pc", name: p.name, pc: "", word: "PC 연결 끊김", why: "끊긴 동안의 백업 상태는 알 수 없음" })) : []),
    ...rows.filter((r) => r.less).map((r) => card(r.job, "less", "용량 줄어듦", `${size(r.last.size! - r.by!, language)} → ${size(r.last.size!, language)}`)),
    ...spaces.filter((x) => x.short && !x.told).map((x): Need => ({ key: `room ${x.key}`, of: "short", on: x.cloud ? "cloud" : "disk", name: x.name, pc: x.pc, word: x.short === 2 ? "용량 부족" : "용량 얼마 안 남음", why: [`${size(x.free ?? 0, language)} 남음`, x.more ? `약 ${size(x.more, language)} 더 필요` : ""].filter(Boolean).join(" · "), ...(x.short === 1 && { soon: true }) })),
    ...drilled.filter((r) => r.result === "failed").map((r): Need => ({ key: `drill ${r.id}`, of: "drills", on: "job", job: jobs.find((j) => j.id === r.job), type: r.type, name: r.name, pc: pcs.length > 1 ? pcs.find((p) => p.id === (r.pc ?? ""))?.name ?? "" : "", word: "훈련 실패", why: r.message })),
    ...ends.values(),
    ...old.map((job): Need => ({ ...card(job, "old", "오래된 백업", long(job, job.lastSuccess ? `마지막 성공 ${when(job.lastSuccess)}` : "성공한 백업 없음")), soon: true })),
  ];
  const count = (as: Stand) => stands.filter((job) => standOf(job) === as).length;
  const figures: DailyFigures = {
    day, needs: needs.sort((a, b) => Number(!!a.soon) - Number(!!b.soon)), spaces,
    ok: rows.filter((r) => r.last.ok).length, bad: failed.length + still.length, space: count("space"), cut: count("cut"),
    drills: { ok: drilled.filter((r) => r.result === "ok").length, bad: drilled.filter((r) => r.result === "failed").length },
    plan: isNew ? jobs.flatMap((job) => { const at = job.enabled && !job.draft && job.next ? Math.max(Date.parse(job.next), now) : 0; return at && at < dayBegin(today, 1) ? [{ at, name: nameOf(job) }] : []; }).sort((a, b) => a.at - b.at) : [],
  };
  return { ...figures, rows, drilled, other, before: still.length };
}

const diskOf = (dir: string) => /^[a-z]:/i.exec(dir)?.[0].toUpperCase() ?? /^(\\\\[^\\]+\\[^\\]+|\/(Volumes|mnt)\/[^/]+|\/(run\/)?media\/[^/]+\/[^/]+)/.exec(dir)?.[0] ?? "/";
// The disks and clouds that backups are kept on, the fullest first. Each once, also when several backups share it. Where they are made is told only when it gets short there.
export function spacesOf(jobs: JobView[], pcOf: (job: JobView) => string, online: (job: JobView) => boolean): Space[] {
  const all = new Map<string, Space>();
  for (const job of jobs) for (const { id, dest, drive } of [...placesOf(job), { id: "temp", dest: job.tempDir ?? "", drive: undefined }]) {
    const room = job.rooms?.[id], short = job.enabled && !job.draft ? room?.short ?? 0 : 0;
    if (!room?.known || (!drive && !dest) || (id === "temp" && !short)) continue;
    const name = drive ? cloudName(drive) : diskOf(dest), key = `${job.pc ?? ""} ${room.disk ?? name}`, before = all.get(key), told = !!before?.told || !online(job) || (short > 0 && job.status === "space");
    if (!before || short > before.short || (short === before.short && room.more > before.more)) all.set(key, { key, name, pc: pcOf(job), free: room.free, total: room.total, short, more: room.more, cloud: !!drive, told });
    else before.told = told;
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
  const ok = !d.needs.length; // also what is not told in it
  const of = (part: DailyPart) => (has(part) ? d.needs.filter((x) => x.of === part) : []);
  const failed = of("failed").filter((x) => !x.key.startsWith("stuck ")), stuck = of("failed").filter((x) => x.key.startsWith("stuck "));
  const title = `${ok ? "✅" : "🔴"} ${tr("백업 일일 보고서")}: ${day}`;
  const sums = [tr(`성공 ${d.ok}, 실패 ${d.bad}`), d.space && `${tr(STAND_WORD.space)} ${d.space}`, d.cut && `${tr(STAND_WORD.cut)} ${d.cut}`].filter(Boolean).join(", ");
  const count = [pc, sums].filter(Boolean).join(" · "); // pc: when there is only one
  const room = (s: Space) => `${[s.pc, tr(s.name)].filter(Boolean).join(" ")} ${s.free === null ? "" : `${size(s.free, language)}${s.total ? ` / ${size(s.total, language)}` : ""}`}`.trim();
  const mark = (s: Space) => (has("short") && s.short ? ` (${tr(s.short === 2 ? "용량 부족" : "용량 얼마 안 남음")})` : "");
  const long = [title, count];
  const part = (name: string, lines: string[]) => { if (lines.length) long.push("", `[${tr(name)}]`, ...lines); };
  const told = (x: Need) => `- ${x.name}${x.pc ? ` (${x.pc})` : ""}: ${tr(x.why)}`;
  part("실패한 백업", failed.map(told));
  part("지금 백업할 수 없음", stuck.map((x) => `- ${x.name}${x.pc ? ` (${x.pc})` : ""}: ${[tr(x.word), tr(x.why)].filter(Boolean).join(". ")}`));
  part("용량이 크게 줄어든 백업", of("less").map(told));
  part("연결 끊긴 PC", of("away").map((x) => `- ${x.name}`));
  part("곧 끊기는 클라우드 연결", of("cut").map(told));
  part("오래된 백업", of("old").map(told));
  part("남은 용량", d.spaces.map((s) => `- ${room(s)}${mark(s)}`));
  if (has("drills") && d.drills.ok + d.drills.bad) part("복원 훈련", [`- ${tr(`성공 ${d.drills.ok}, 실패 ${d.drills.bad}`)}`]);
  if (has("plan")) part("오늘 예정된 백업", d.plan.map((p) => `- ${new Date(p.at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} ${p.name}`));
  // What matters most comes first, as many lines as there is room for.
  const small = [title, count];
  const names = (word: string, its: Need[], most: number) => (its.length ? `${tr(word)}: ${cut([...new Set(its.map((x) => x.name))].join(", "), most)}` : false);
  const more = [
    names("실패", failed, 60), names("지금 백업할 수 없음", stuck, 40), names("용량 줄어듦", of("less"), 30), names("연결 끊긴 PC", of("away"), 30), names("곧 연결 끊김", of("cut"), 30), names("오래된 백업", of("old"), 30),
    has("drills") && d.drills.bad && `${tr("복원 훈련")}: ${tr(`성공 ${d.drills.ok}, 실패 ${d.drills.bad}`)}`,
    d.spaces.length && `${tr("남은 용량")}: ${d.spaces.map(room).join(", ")}`,
  ].filter((line) => typeof line === "string");
  for (const line of more) { const left = SHORT - small.join("\n").length - 1; if (left > 12) small.push(cut(line, left)); }
  return { ok, title, long: long.join("\n"), short: small.join("\n") };
}
