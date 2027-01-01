import { dayBegin, size, type Space } from "./daily";
import type { LogEntry } from "./types";

// The summary of one week: how many backups went well or not, which cards failed, and how much room is left. Nothing here may need Node: the page uses it too.
export type WeeklySettings = { on: boolean; day: number; time: string; ways?: string[] }; // day: 0 is Sunday; ways: none chosen yet means those that are on
export type WeeklyKept = Partial<WeeklySettings> & { last?: number }; // last: when the one that was sent last was due
export const WEEKLY: WeeklySettings = { on: false, day: 1, time: "09:00" };

// When the newest one was due, and the one after that. Worked out with days of the calendar, as not every day has 24 hours.
const at = (now: number, { day, time }: WeeklySettings, weeks: number) => {
  const [h, m] = time.split(":").map(Number), d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() - day + 7) % 7) + weeks * 7, h, m).getTime();
};
export const dueAt = (now: number, its: WeeklySettings) => { const here = at(now, its, 0); return here <= now ? here : at(now, its, -1); };
export const nextDue = (now: number, its: WeeklySettings) => { const here = at(now, its, 0); return here > now ? here : at(now, its, 1); };

export type WeeklyFigures = { from: number; to: number; ok: number; bad: number; failed: { name: string; pc: string; times: number }[]; spaces: Space[]; unread: string[] }; // to: the first moment after it; unread: PCs whose records are missing
// The seven days before the day it was due. A cancelled run does not count, as in the statistics.
export function weeklyOf(due: number, cards: { name: string; pc: string; log: LogEntry[] }[], spaces: Space[], unread: string[]): WeeklyFigures {
  const from = dayBegin(due, -7), to = dayBegin(due);
  const rows = cards.map(({ name, pc, log }) => {
    const runs = log.filter((e) => { const when = Date.parse(e.at); return !e.cancelled && when >= from && when < to; });
    return { name, pc, ok: runs.filter((e) => e.ok).length, times: runs.filter((e) => !e.ok).length };
  });
  const failed = rows.filter((r) => r.times).sort((a, b) => b.times - a.times).map(({ name, pc, times }) => ({ name, pc, times }));
  return { from, to, ok: rows.reduce((n, r) => n + r.ok, 0), bad: failed.reduce((n, r) => n + r.times, 0), failed, unread, spaces: spaces.filter((s) => s.free !== null) };
}

const SHORT = 200; // letters, all that Kakao takes
// As many of them as there is room for, and how many more there are.
function fit(head: string, all: string[], most: number) {
  for (let n = all.length; n > 0; n--) {
    const line = `${head}: ${all.slice(0, n).join(", ")}${n < all.length ? ` +${all.length - n}` : ""}`;
    if (line.length <= most) return line;
  }
  return most > head.length + 8 ? `${`${head}: ${all[0]}`.slice(0, most - 1)}…` : "";
}
export function weeklyWords(w: WeeklyFigures, tr: (text: string) => string, language: string, pc = ""): { ok: boolean; title: string; long: string; short: string } {
  const day = (when: number) => new Date(when).toLocaleDateString(language, { month: "long", day: "numeric", weekday: "short" });
  const days = `${day(w.from)} ~ ${day(dayBegin(w.to, -1))}`, nothing = !w.ok && !w.bad;
  const head = `${w.bad ? "🔴" : w.unread.length ? "🟠" : nothing ? "⚪" : "✅"} ${tr(nothing ? "백업 없음" : `성공 ${w.ok}, 실패 ${w.bad}`)}`;
  const about = [tr("백업 주간 요약"), days, pc].filter(Boolean).join("\u2002"); // pc: when there is only one
  const of = (name: string, where: string) => `${name}${where ? ` (${where})` : ""}`;
  const failed = w.failed.map((f) => `${of(f.name, f.pc)}${f.times > 1 ? ` ${tr(`${f.times}번`)}` : ""}`);
  const rooms = w.spaces.map((s) => ({ name: of(tr(s.name), s.pc), free: size(s.free!, language), all: s.total ? ` / ${size(s.total, language)}` : "" }));
  const long = [head, about], part = (name: string, lines: string[]) => { if (lines.length) long.push("", `[${tr(name)}]`, ...lines.map((l) => `- ${l}`)); };
  part("실패한 백업", failed);
  part("기록을 못 읽은 PC", w.unread);
  part("남은 용량", rooms.map((r) => `${r.name} ${r.free}${r.all}`));
  const small = [head, about];
  for (const [name, lines] of [["실패한 백업", failed], ["기록을 못 읽은 PC", w.unread], ["남은 용량", rooms.map((r) => `${r.name} ${r.free}`)]] as const) {
    // The room left always gets its line, however many failed.
    const spare = name === "남은 용량" || !rooms.length ? 0 : 45, line = lines.length ? fit(tr(name), [...lines], SHORT - small.join("\n").length - 1 - spare) : "";
    if (line) small.push(line);
  }
  return { ok: !w.bad && !w.unread.length, title: `${head}\u2002${tr("백업 주간 요약")} ${days}`, long: long.join("\n"), short: small.join("\n") };
}
