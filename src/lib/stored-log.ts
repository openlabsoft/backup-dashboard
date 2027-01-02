import fs from "node:fs/promises";
import path from "node:path";
import { dayOf } from "./disk-trend";
import { dataDir } from "./store";

// How many backup files lay in the permanent stores on each day, for the statistics. No log tells it for the days before this was written down: a file can go without the program, so it cannot be reckoned back.

const DAY = 24 * 60 * 60 * 1000;
type Stay = [from: string, to: string, n: number, bytes: number | null]; // the same on all of these days; bytes: null when some of it was not known
type Past = { seen: [from: string, to: string][]; cards: Record<string, Stay[]> }; // seen: on which days it was looked at; cards: also those of other PCs with files here
export type Stored = { n: number; size: number; sure: boolean };
export const joinStored = (a?: Stored | null, b?: Stored | null): Stored | null => (a && b ? { n: a.n + b.n, size: a.size + b.size, sure: a.sure && b.sure } : a ?? b ?? null);

const noon = (day: string) => Date.parse(`${day}T12:00:00`);
const after = (day: string, days = 1) => dayOf(noon(day) + days * DAY);
const file = path.join(dataDir, "stored.json");
const isPast = (past: unknown): past is Past => Array.isArray((past as Past)?.seen) && !!(past as Past).cards && typeof (past as Past).cards === "object";

async function load(): Promise<Past> {
  const text = await fs.readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
  if (text === undefined) return { seen: [], cards: {} };
  const past: unknown = JSON.parse(text);
  if (!isPast(past)) throw new Error("stored.json");
  return past;
}
async function save(past: Past) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(`${file}.tmp`, JSON.stringify(past));
  await fs.rename(`${file}.tmp`, file);
}
let writing: Promise<unknown> = Promise.resolve(), noted = 0;
const alone = <T>(work: () => Promise<T>) => { const next = writing.then(work); writing = next.catch(() => {}); return next; };

// What one look found, as that of today: a later one on the same day counts instead. blind: cards of which a store could not be looked at: what lay there last still does.
export function addDay(past: Past, found: Map<string, { n: number; bytes: number | null }>, blind: Set<string>, today: string): boolean {
  const end = past.seen.at(-1);
  if (end && end[1] > today) return false; // the clock was put back
  let fresh = false;
  if (!end || after(end[1]) < today) { past.seen.push([today, today]); fresh = true; }
  else if (end[1] < today) { end[1] = today; fresh = true; }
  for (const id of new Set([...Object.keys(past.cards), ...found.keys()])) {
    const all = past.cards[id] ?? [], last = all.at(-1);
    if (blind.has(id) && !last) continue;
    const { n, bytes } = blind.has(id) ? { n: last![2], bytes: last![3] } : found.get(id) ?? { n: 0, bytes: 0 }, same = last?.[2] === n && last[3] === bytes;
    if (same && last[1] === today) continue;
    fresh = true;
    past.cards[id] = all;
    if (same && after(last[1]) === today) { last[1] = today; continue; }
    if (last?.[1] === today) { if (last[0] === today) all.pop(); else last[1] = after(today, -1); }
    all.push([today, today, n, bytes]);
  }
  return fresh;
}
export const noteStored = (found: Map<string, { n: number; bytes: number | null }>, blind: Set<string>) => alone(async () => {
  const past = await load();
  if (addDay(past, found, blind, dayOf(Date.now()))) await save(past);
  noted = Date.now();
}).catch((e) => console.error("stored files not written down", e));
export const isOld = (ms: number) => Date.now() - noted > ms;

// What lay there at the end of each span, which is the last day in it that was looked at. Null: on none of its days.
export function spansOf({ seen, cards }: Past, edges: number[], of?: string): (Stored | null)[] {
  const its = of ? [cards[of] ?? []] : Object.values(cards);
  return edges.slice(1).map((to, i) => {
    let last = dayOf(to - 1);
    if (noon(last) >= to) last = after(last, -1);
    const range = seen.findLast(([from]) => from <= last), day = range && (range[1] < last ? range[1] : last);
    if (!day || noon(day) < edges[i]) return null;
    const sum: Stored = { n: 0, size: 0, sure: true };
    for (const all of its) {
      const stay = all.findLast(([from]) => from <= day);
      if (!stay || stay[1] < day) continue;
      sum.n += stay[2];
      sum.size += stay[3] ?? 0;
      sum.sure &&= stay[3] !== null;
    }
    return sum;
  });
}
export async function storedIn(edges: number[], of?: string): Promise<{ stored: (Stored | null)[]; storedSince: number }> {
  await writing;
  const past = await load().catch((e): Past => { console.error("stored files not read", e); return { seen: [], cards: {} }; }), first = past.seen[0]?.[0];
  return { stored: spansOf(past, edges, of), storedSince: first ? Date.parse(`${first}T00:00:00`) : Date.now() };
}

// ---- For the backup of the dashboard itself: the days before the first one here are taken over

export const storedText = () => alone(() => fs.readFile(file, "utf8")).catch(() => "");
export function joinPast(mine: Past, theirs: Past): Past {
  const first = mine.seen[0]?.[0] ?? "9999", end = first === "9999" ? first : after(first, -1);
  const cut = <T extends [string, string, ...unknown[]]>(all: T[]) => all.flatMap(([from, to, ...rest]) => (from < first ? [[from, to < end ? to : end, ...rest] as unknown as T] : []));
  const cards = { ...mine.cards };
  for (const [id, all] of Object.entries(theirs.cards)) cards[id] = [...cut(all), ...(mine.cards[id] ?? [])];
  return { seen: [...cut(theirs.seen), ...mine.seen], cards };
}
export const addStored = (text: unknown) => alone(async () => {
  if (typeof text !== "string" || !text) return;
  const theirs: unknown = JSON.parse(text);
  if (isPast(theirs)) await save(joinPast(await load(), theirs));
}).catch((e) => console.error("stored files not taken over", e));
