import fs from "node:fs/promises";
import path from "node:path";
import { members } from "./login";
import { dataDir } from "./store";
import type { World } from "./virtual/world";

// Up to which backup each member has seen the recent ones: the end of the last one when their window was closed. Kept over a new start, the same for every browser of that member, as the faults in issue-news.ts.
export type BackupsSeen = { real: Record<string, number>; virtual: number }; // real: by the PC, as each has a clock of its own, empty for this one

const file = path.join(dataDir, "backups-seen.json");
let loading: Promise<Map<string, Record<string, number>>> | undefined; // by the id of the member
const all = () => (loading ??= fs.readFile(file, "utf8").then((text) => new Map(Object.entries(JSON.parse(text) as Record<string, Record<string, number>>)), () => new Map()));
const worlds = new WeakMap<World, { of: World["stores"]; at: number }>(); // each has one administrator; of: another one with every new situation

let writing: Promise<unknown> = Promise.resolve();
function save(seen: Map<string, Record<string, number>>) {
  const known = new Set(["", ...members().map(({ id }) => id)]);
  for (const who of seen.keys()) if (!known.has(who)) seen.delete(who);
  const text = JSON.stringify(Object.fromEntries(seen));
  writing = writing.then(async () => {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, text);
    await fs.rename(`${file}.tmp`, file);
  }).catch((e) => console.error("seen backups not saved", e));
}

export async function backupsSeen(who = "", world?: World): Promise<BackupsSeen> {
  const its = world && worlds.get(world);
  return { real: (await all()).get(who) ?? {}, virtual: its && its.of === world.stores ? its.at : 0 };
}

const time = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
// pcs: those there are, all others are forgotten. Undefined just after a start.
export async function seeBackups(who = "", pcs: string[] | undefined, told: { real?: unknown; virtual?: unknown }, world?: World) {
  const seen = await all(), had = seen.get(who) ?? {}, now: Record<string, number> = {};
  const real = new Map(Object.entries((told.real ?? {}) as Record<string, unknown>));
  for (const pc of new Set(["", ...pcs ?? Object.keys(had)])) {
    const at = real.get(pc), last = Math.max(had[pc] ?? 0, time(at) ? at : 0);
    if (last) now[pc] = last;
  }
  if (JSON.stringify(now) !== JSON.stringify(had)) { seen.set(who, now); save(seen); }
  if (world && time(told.virtual)) worlds.set(world, { of: world.stores, at: Math.max((await backupsSeen(who, world)).virtual, told.virtual) });
}
