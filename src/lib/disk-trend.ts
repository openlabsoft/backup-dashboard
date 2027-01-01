import fs from "node:fs/promises";
import path from "node:path";
import { FIXED } from "./fixed";
import { TREND } from "./full-in";
import { dataDir } from "./store";

// When a disk will be full, told from its free room as it was each day. Not from the sizes of the backups: old ones are deleted and other things fill a disk too.

const DAY = 24 * 60 * 60 * 1000;
type Day = [day: string, free: number];
type Past = Record<string, Day[]>;
export type Trend = { days: number | null; trend?: "short" | "steady"; have?: number }; // days: until it is full. Without them, short: too few days are on record, have: how many; steady: it is not filling up

export const dayOf = (at: number) => new Date(at).toLocaleDateString("sv-SE");
const noon = (day: string) => Date.parse(`${day}T12:00:00`);

// The middle one of the slopes between every two days: one big copy, or one big clearing, does not turn it around.
export function trendOf(past: Day[] = [], free: number | null, now = Date.now()): Trend {
  if (free === null) return { days: null };
  const today = dayOf(now), all: Day[] = [...past.filter(([day]) => day < today), [today, free]];
  if (all.length < TREND.least) return { days: null, trend: "short", have: all.length };
  const slopes = all.flatMap(([to, now], i) => all.slice(0, i).map(([from, before]) => (now - before) / Math.round((noon(to) - noon(from)) / DAY))).sort((a, b) => a - b);
  const less = -(slopes[(slopes.length - 1) >> 1] + slopes[slopes.length >> 1]) / 2;
  if (less <= 0 || slopes.filter((n) => n < 0).length < slopes.length * TREND.sure) return { days: null, trend: "steady" };
  return { days: Math.floor(free / less) };
}

const file = path.join(dataDir, "disks.json");
let writing: Promise<unknown> = Promise.resolve();

// The free room of every place, once a day.
export function remember(spots: { id: string; total: number | null; free: number | null }[]): Promise<Past> {
  const next = writing.then(async () => {
    const past = await fs.readFile(file, "utf8").then((text) => JSON.parse(text) as Past, () => ({}) as Past);
    const today = dayOf(Date.now()), first = dayOf(Date.now() - TREND.days * DAY);
    let fresh = false;
    for (const { id, free, total } of spots) if (free !== null && total && past[id]?.at(-1)?.[0] !== today) { past[id] = [...(past[id] ?? []), [today, free]]; fresh = true; }
    for (const id of Object.keys(past)) {
      const kept = past[id].filter(([day]) => day >= first);
      if (kept.length !== past[id].length) fresh = true;
      if (kept.length) past[id] = kept; else delete past[id];
    }
    if (fresh) {
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(`${file}.tmp`, JSON.stringify(past));
      await fs.rename(`${file}.tmp`, file);
    }
    return past;
  }).catch((e) => { console.error("free room not remembered", e); return {} as Past; });
  writing = next;
  return next;
}

// Which disks it is time to tell of, and of which it was told. One that was told of is not told of again, until it had clearly more time once.
export function soonFull(told: string[], now: Map<string, Trend>) {
  const fresh = [...now].filter(([id, { days }]) => days !== null && days <= FIXED.fullSoon && !told.includes(id)).map(([id]) => id);
  const calm = ({ days, trend }: Trend) => trend === "steady" || (days !== null && days > FIXED.fullSoon * 2);
  return { fresh, told: [...told.filter((id) => !now.has(id) || !calm(now.get(id)!)), ...fresh] };
}
