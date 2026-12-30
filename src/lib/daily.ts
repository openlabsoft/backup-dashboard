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

export type Space = { key: string; name: string; pc: string; free: number | null; total: number | null; short: 0 | 1 | 2; more: number; cloud: boolean; told: boolean; by: string[] }; // told: a card that has no room there says so already, or its PC is away and that is told; by: the cards it is short for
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
function rowOf(job: JobView, log: LogEntry[], from: number, to: number): DailyRow | null {
  const all = log.filter((e) => !e.cancelled), runs = all.filter((e) => { const when = Date.parse(e.at); return when >= from && when < to; });
  if (!runs.length) return null;
  const beforeOf = (e: LogEntry) => all.slice(all.indexOf(e) + 1).find((o) => o.ok && o.size !== undefined);
  const last = runs[0], before = last.ok ? beforeOf(last) : undefined;
  const by = last.ok && last.size !== undefined && before ? last.size - before.size! : null;
  return { job, runs, last, bad: runs.filter((e) => !e.ok).length, size: runs.reduce((sum, e) => sum + added(job, e, beforeOf(e)), 0), by, less: by !== null && last.size! < before!.size! * LESS };
}

// How a card stands now, and as what it is counted: once only, as in Board.tsx. failed: it was tried and did not work, whatever the reason. The others cannot back up now though nothing failed. space: no room; cut: the original, the place or the cloud cannot be reached; late: its time has passed.
export type Stand = "failed" | "space" | "cut" | "late";
const STAND: Partial<Record<JobStatus, Stand>> = { failed: "failed", retry: "failed", space: "space", disconnected: "cut", late: "late" };
const standOf = (job: JobView): Stand | undefined => (job.draft || !STAND[job.status] ? undefined : job.log.find((e) => !e.cancelled)?.ok === false ? "failed" : STAND[job.status]);
const STAND_WORD: Record<Stand, string> = { failed: "실패", space: "공간 부족", cut: "연결 안 됨", late: "밀림" };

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

// One thing to see to. word and why: in Korean, looked up when they are shown. days: for so long there was no good backup; space: the place that is short; soon: not wrong yet.
export type Need = { key: string; of: DailyPart; on: "job" | "pc" | "disk" | "cloud"; type?: JobView["type"]; name: string; pc: string; word: string; why: string; days?: number; space?: Space; soon?: true };
export type DailyFigures = {
  day: number; today: boolean; ok: number; bad: number; // backup cards, each counted once: how the last try of the day ended
  times: number; size: number; ms: number; // of all runs of that day
  needs: Need[]; spaces: Space[];
  drills: { ok: number; bad: number };
  plan: { at: number; name: string }[];
};
export type Asked = {
  day: number; now: number; jobs: JobView[]; logOf: (job: JobView) => LogEntry[]; drills: (DrillRecord & { pc?: string })[]; pcs: { id: string; name: string; online: boolean }[]; unread: string[]; // unread: PCs whose records of that day could not be read
  nameOf: (job: JobView) => string; pcOf: (job: JobView) => string; language: string;
};
export function figuresOf({ day, now, jobs, logOf, drills, pcs, unread, nameOf, pcOf, language }: Asked) {
  const end = dayBegin(day, 1), today = dayBegin(now), isNew = day >= dayBegin(now, -1); // how things stand now is told with today and the day before only
  const online = (job: JobView) => pcs.find((p) => p.id === (job.pc ?? ""))?.online ?? true;
  const when = (at: number | string) => new Date(at).toLocaleString(language, { month: language === "ko" ? "long" : "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const rows = jobs.flatMap((job) => rowOf(job, logOf(job), day, end) ?? []).sort((a, b) => Date.parse(a.last.at) - Date.parse(b.last.at));
  const drilled = drills.filter((r) => { const at = Date.parse(r.at); return at >= day && at < end; }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const stands = isNew ? jobs.filter((job) => online(job) && standOf(job)) : [], failed = rows.filter((r) => !r.last.ok);
  // It failed on an earlier day, and nothing was better since.
  const still = stands.flatMap((job) => { const last = logOf(job).find((e) => !e.cancelled && Date.parse(e.at) < end); return standOf(job) === "failed" && last && !last.ok && Date.parse(last.at) < day ? [{ job, last }] : []; });

  // What cannot back up now. Also where the try that failed came after that day and is not told of in it.
  const stuck = stands.filter((job) => STAND[job.status] !== "failed" && (standOf(job) !== "failed" || ![...failed, ...still].some((r) => r.job === job)));
  const reason = (e: LogEntry) => [stepText(e), e.message].filter(Boolean).join(": ");
  const card = (job: JobView, of: DailyPart, word: string, why: string): Need => ({ key: `${of} ${job.id}`, of, on: "job", type: job.type, name: nameOf(job), pc: pcOf(job), word, why, days: of === "less" || of === "cut" || !isNew ? 0 : overdue(job, now) });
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
    ...failed.map(({ job, runs, last }) => card(job, "failed", runs.length > 1 ? `실패 ${runs.length}번` : "실패", reason(last))),
    ...still.map(({ job, last }) => card(job, "failed", "실패", `${when(last.at)}, ${reason(last)}`)),
    ...stuck.map((job): Need => ({ ...card(job, "failed", STAND_WORD[STAND[job.status]!], job.detail || (job.next ? `예정 시각 ${when(job.next)}` : "")), key: `stuck ${job.id}`, space: spaces.find((x) => x.short && x.by.includes(job.id)) })),
    // Without them nobody can say that all went well.
    ...pcs.filter((p) => !p.online || unread.includes(p.id)).map((p): Need => ({ key: `pc ${p.id}`, of: "away", on: "pc", name: p.name, pc: "", word: p.online ? "기록 못 읽음" : "PC 연결 끊김", why: "이날 기록이 빠질 수 있음" })),
    ...rows.filter((r) => r.less).map((r) => card(r.job, "less", "용량 줄어듦", `${size(r.last.size! - r.by!, language)} → ${size(r.last.size!, language)}`)),
    ...spaces.filter((x) => x.short && !x.told).map((x): Need => ({ key: `room ${x.key}`, of: "short", on: x.cloud ? "cloud" : "disk", name: x.name, pc: x.pc, space: x, word: x.short === 2 ? "용량 부족" : "용량 얼마 안 남음", why: [`${size(x.free ?? 0, language)} 남음`, x.more ? `약 ${size(x.more, language)} 더 필요` : ""].filter(Boolean).join(", "), ...(x.short === 1 && { soon: true }) })),
    ...drilled.filter((r) => r.result === "failed").map((r): Need => ({ key: `drill ${r.id}`, of: "drills", on: "job", type: r.type, name: r.name, pc: pcs.length > 1 ? pcs.find((p) => p.id === (r.pc ?? ""))?.name ?? "" : "", word: "훈련 실패", why: r.message })),
    ...ends.values(),
    ...old.map((job): Need => ({ ...card(job, "old", "오래된 백업", job.lastSuccess ? `마지막 성공 ${when(job.lastSuccess)}` : "성공한 백업 없음"), soon: true })),
  ];
  const rank = ({ of, key, soon }: Need) => (soon ? 2 : of === "failed" && !key.startsWith("stuck ") ? 0 : 1); // as on the board
  const figures: DailyFigures = {
    day, today: day === today, needs: needs.sort((a, b) => rank(a) - rank(b)), spaces,
    ok: rows.filter((r) => r.last.ok).length, bad: failed.length + still.length,
    times: rows.reduce((n, r) => n + r.runs.length, 0), size: rows.reduce((n, r) => n + r.size, 0), ms: rows.reduce((n, r) => n + r.runs.reduce((ms, e) => ms + e.durationMs, 0), 0),
    drills: { ok: drilled.filter((r) => r.result === "ok").length, bad: drilled.filter((r) => r.result === "failed").length },
    plan: isNew ? jobs.flatMap((job) => { const at = job.enabled && !job.draft && job.next ? Math.max(Date.parse(job.next), now) : 0; return at && at < dayBegin(today, 1) ? [{ at, name: nameOf(job) }] : []; }).sort((a, b) => a.at - b.at) : [],
  };
  return { ...figures, rows, drilled };
}

// All of it in one line. none: there was no backup, so nothing can be said to have gone well.
export type Verdict = { tone: "bad" | "warn" | "ok" | "none"; text: string };
export function verdictOf({ needs, ok, bad, today }: DailyFigures): Verdict {
  if (needs.length) return { tone: bad ? "bad" : "warn", text: `문제 ${needs.length}개` };
  return ok ? { tone: "ok", text: "모두 정상" } : { tone: "none", text: today ? "오늘 한 백업 없음" : "백업 없던 날" };
}

const diskOf = (dir: string) => /^[a-z]:/i.exec(dir)?.[0].toUpperCase() ?? /^(\\\\[^\\]+\\[^\\]+|\/(Volumes|mnt)\/[^/]+|\/(run\/)?media\/[^/]+\/[^/]+)/.exec(dir)?.[0] ?? "/";
// The disks and clouds that backups are kept on, the fullest first. Each once, also when several backups share it. Where they are made is told only when it gets short there.
export function spacesOf(jobs: JobView[], pcOf: (job: JobView) => string, online: (job: JobView) => boolean): Space[] {
  const all = new Map<string, Space>();
  for (const job of jobs) for (const { id, dest, drive } of [...placesOf(job), { id: "temp", dest: job.tempDir ?? "", drive: undefined }]) {
    const room = job.rooms?.[id], short = job.enabled && !job.draft ? room?.short ?? 0 : 0;
    if (!room?.known || (!drive && !dest) || (id === "temp" && !short)) continue;
    const name = drive ? cloudName(drive) : diskOf(dest), key = `${job.pc ?? ""} ${room.disk ?? name}`, before = all.get(key), by = [...(before?.by ?? []), ...(short ? [job.id] : [])], told = !!before?.told || !online(job) || (short > 0 && job.status === "space");
    if (!before || short > before.short || (short === before.short && room.more > before.more)) all.set(key, { key, name, pc: pcOf(job), free: room.free, total: room.total, short, more: room.more, cloud: !!drive, told, by });
    else Object.assign(before, { told, by });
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

export function lasted(ms: number, language: string) {
  const s = Math.max(1, Math.round(ms / 1000)), m = Math.floor(s / 60);
  if (language === "ko") return s < 60 ? `${s}초` : m < 60 ? `${m}분 ${s % 60}초` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
  const part = (n: number, unit: string) => new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "short" }).format(n);
  return s < 60 ? part(s, "second") : m < 60 ? `${part(m, "minute")} ${part(s % 60, "second")}` : `${part(Math.floor(m / 60), "hour")} ${part(m % 60, "minute")}`;
}

const MARK: Record<Verdict["tone"], string> = { bad: "🔴", warn: "🟠", ok: "✅", none: "⚪" };
// title: of a mail. long: all of it. short: for Kakao. In the same order as on the page: how it went, what to see to and why, the results, what comes next.
export function dailyWords(d: DailyFigures, parts: DailyPart[], tr: (text: string) => string, language: string, pc = ""): { ok: boolean; title: string; long: string; short: string } {
  const day = new Date(d.day).toLocaleDateString(language, { month: "long", day: "numeric", weekday: "short" });
  const has = (part: DailyPart) => parts.includes(part);
  const { tone, text } = verdictOf(d), head = `${MARK[tone]} ${tr(text)}`;
  const about = [tr("백업 일일 보고서"), day, pc].filter(Boolean).join("\u2002"); // pc: when there is only one
  const sums = [tr(`성공 ${d.ok}, 실패 ${d.bad}`), d.size ? `${tr("백업한 용량")} ${size(d.size, language)}` : ""].filter(Boolean).join(", ");
  const told = d.needs.filter((x) => has(x.of)), rest = d.needs.length - told.length;
  const why = (x: Need) => [tr(x.why), x.days ? tr(`${x.days}일째 성공 없음`) : ""].filter(Boolean).join(", ");
  const line = (x: Need) => `- ${tr(x.word)}: ${tr(x.name)}${x.pc ? ` (${x.pc})` : ""}${why(x) ? `. ${why(x)}` : ""}`;
  const room = (s: Space) => `${[s.pc, tr(s.name)].filter(Boolean).join(" ")} ${s.free === null ? "" : `${size(s.free, language)}${s.total ? ` / ${size(s.total, language)}` : ""}`}`.trim();
  const least = told.some((x) => x.space) ? undefined : d.spaces.find((s) => s.free !== null);
  const long = [head, about, sums];
  const part = (name: string, lines: string[]) => { if (lines.length) long.push("", `[${tr(name)}]`, ...lines); };
  part("문제", [...told.map(line), ...(rest ? [`- ${tr(`보고서에서 뺀 내용 ${rest}개`)}`] : [])]);
  if (d.times) part("백업 결과", [`- ${tr(`${d.times}번`)}, ${lasted(d.ms, language)}`]);
  if (has("drills") && d.drills.ok + d.drills.bad) part("복원 훈련", [`- ${tr(`성공 ${d.drills.ok}, 실패 ${d.drills.bad}`)}`]);
  if (has("plan")) part("다음 예정", d.plan.map((p) => `- ${new Date(p.at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} ${p.name}`));
  if (least) part("가장 적게 남은 곳", [`- ${room(least)}`]);
  // As many lines as there is room for. What is alike comes together.
  const small = [head, about, sums], kinds = new Map<string, string[]>();
  for (const x of told) { const word = tr(x.word.replace(/ \d+번$/, "")); kinds.set(word, [...new Set([...(kinds.get(word) ?? []), tr(x.name)])]); }
  const more = [...[...kinds].map(([word, names]) => `${word}: ${cut(names.join(", "), 50)}`), ...(least ? [`${tr("가장 적게 남은 곳")}: ${room(least)}`] : [])];
  for (const one of more) { const left = SHORT - small.join("\n").length - 1; if (left > 12) small.push(cut(one, left)); }
  return { ok: !d.needs.length, title: `${head}\u2002${tr("백업 일일 보고서")} ${day}`, long: long.join("\n"), short: small.join("\n") };
}
