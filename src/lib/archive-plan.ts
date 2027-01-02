import type { Archive, Archived, ArchivedView, Job, LogEntry } from "./types";
import { isChanged } from "./chain";
import { isPre } from "./pre";
import { fileOf } from "./steps";

// Which backup is the one to keep for a week, a month or a year. Nothing here may need Node.
export const EVERY: Archive["every"][] = ["week", "month", "year"];
export const EVERY_NAME: Record<Archive["every"], string> = { week: "매주", month: "매달", year: "매년" };
export const MOST_KEPT = 999;

// Called after the day it begins with, so that a later one is always greater. A week begins on Monday.
export function periodOf(every: Archive["every"], time: number) {
  const at = new Date(time);
  if (every === "week") at.setDate(at.getDate() - (at.getDay() + 6) % 7);
  const two = (n: number) => String(n).padStart(2, "0");
  return [at.getFullYear(), ...(every === "year" ? [] : [two(at.getMonth() + 1)]), ...(every === "week" ? [two(at.getDate())] : [])].join("-");
}

// Up to where it is done there. With another rhythm or at another place it begins anew.
export const doneUntil = (rule: Archive, to: string, state?: Archived) => (state?.last && state.last.to === to && state.last.every === rule.every ? state.last.period : "");

// The first good backup of the newest week, month or year there is one of. A run that found nothing changed stands for the file before it. One that holds only what changed is of no use without the others, so the first full one is taken.
// log: the newest first; until: from then on they wait for somebody to say that they are all right, see odd.ts.
export function choose(rule: Archive, done: string, log: LogEntry[], until = Infinity): { entry: LogEntry; period: string } | undefined {
  const good = log.filter((e) => e.ok && Date.parse(e.at) < until && !isPre(fileOf(e.message))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (!good.length) return;
  const of = (e: LogEntry) => periodOf(rule.every, Date.parse(e.at)), period = of(good.at(-1)!);
  if (period <= done || period < periodOf(rule.every, Date.parse(rule.since))) return;
  for (const [i, its] of good.entries()) {
    if (of(its) !== period) continue;
    const entry = fileOf(its.message) ? its : good.slice(0, i).findLast((e) => fileOf(e.message));
    if (entry && !entry.gone && !isChanged(fileOf(entry.message)!)) return { entry, period };
  }
}

// What a card tells of it, by the ids of the lines.
export const archivedOf = (job: Job, state: Record<string, Archived> = {}): Record<string, ArchivedView> => Object.fromEntries(Object.entries(state).filter(([key]) => job.archive?.[key]).map(([key, { last, files, fail, stuck }]) => {
  const why = fail?.why ?? stuck;
  return [key, { ...(last && { name: last.name, made: last.made }), count: files.length, ...(why && { why }) }];
}));

// What the page sent for the stores of a card. What it did not tell of stays as it was.
export function archiveFrom(sent: unknown, ids: string[], old: Job["archive"] = {}, now = new Date().toISOString()): Job["archive"] {
  const rows = new Map(Array.isArray(sent) ? sent.map((one) => [String(one?.id), one?.archive] as const) : []);
  const all = ids.flatMap((id): [string, Archive][] => {
    const asked = rows.get(id) as { on?: unknown; every?: unknown; keep?: unknown } | undefined, known = old[id];
    if (!asked) return known ? [[id, known]] : [];
    if (asked.on !== true) return [];
    const every = EVERY.find((one) => one === asked.every);
    if (!every) throw new Error("자동 보관 주기 필요");
    const keep = asked.keep ? Number(asked.keep) : undefined;
    if (keep !== undefined && !(Number.isInteger(keep) && keep >= 1 && keep <= MOST_KEPT)) throw new Error(`자동 보관 개수는 1부터 ${MOST_KEPT}까지`);
    return [[id, { every, ...(keep && { keep }), since: known?.every === every ? known.since : now }]];
  });
  return all.length ? Object.fromEntries(all) : undefined;
}
