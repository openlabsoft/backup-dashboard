import fs from "node:fs/promises";
import path from "node:path";
import { members } from "./login";
import { dataDir, shared } from "./store";
import type { World } from "./virtual/world";

// Which faults each member has seen: those that were there when the window of the faults was open. Kept over a new start, the same for every browser of that member.
// A fault that is gone is forgotten here, so it is new when it comes again.

// The names of faults, see issues.ts. now: what is there; also: there as well, only told by another one of now; unsure: cannot be told just now whether it is still there.
export type Faults = { now: Set<string>; also: Set<string>; unsure: (key: string) => boolean };
type Visit = { who: string; at: number; fresh: Set<string>; virtual: Set<string> };

const file = path.join(dataDir, "issues-seen.json");
const SETTLED = 2 * 60 * 1000; // ms after a start until every place was looked at: nothing is taken for gone before
const OPEN = 10 * 60 * 1000, VISITS = 200; // how long an open window is remembered after it asked last, and how many of them

let loading: Promise<Map<string, Set<string>>> | undefined; // by the id of the member
const all = () => (loading ??= fs.readFile(file, "utf8").then((text) => new Map(Object.entries(JSON.parse(text) as Record<string, string[]>).map(([who, its]) => [who, new Set(its)])), () => new Map()));
let writing: Promise<unknown> = Promise.resolve();
function save(seen: Map<string, Set<string>>) {
  const known = new Set(["", ...members().map(({ id }) => id)]);
  for (const who of seen.keys()) if (!known.has(who)) seen.delete(who);
  const text = JSON.stringify(Object.fromEntries([...seen].map(([who, its]) => [who, [...its]])));
  writing = writing.then(async () => {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(`${file}.tmp`, text);
    await fs.rename(`${file}.tmp`, file);
  }).catch((e) => console.error("seen faults not saved", e));
}

const worlds = new WeakMap<World, Set<string>>(); // each has one administrator, and lasts as long as the program
const visits = new Map<string, Visit>();
function visitOf(id: string, who: string) {
  const now = Date.now();
  for (const [key, one] of visits) if (now - one.at > OPEN) visits.delete(key);
  let visit = visits.get(id);
  if (visit?.who !== who) {
    if (visits.size >= VISITS) visits.delete(visits.keys().next().value!);
    visits.set(id, visit = { who, at: now, fresh: new Set(), virtual: new Set() });
  }
  visit.at = now;
  return visit;
}

function forget(seen: Set<string>, { now, also, unsure }: Faults) {
  let some = false;
  for (const key of seen) if (!now.has(key) && !also.has(key) && !unsure(key)) some = seen.delete(key);
  return some;
}

// What is new to a member. visit: the window is open there; then everything is seen, and what was new when it came stays marked until it is closed.
export async function news(who: string, faults: Faults, world?: { its: World; faults: Faults }, visit?: string): Promise<{ fresh: number; isNew: (key: string, virtual: boolean) => boolean }> {
  const seen = await all(), its = seen.get(who) ?? new Set<string>();
  let changed = false;
  if (Date.now() - shared.started > SETTLED) {
    for (const one of seen.values()) changed = forget(one, faults) || changed;
  }
  const fresh = [...faults.now].filter((key) => !its.has(key));
  const mine = world && (worlds.get(world.its) ?? new Set<string>());
  if (world) forget(mine!, world.faults);
  const made = world ? [...world.faults.now].filter((key) => !mine!.has(key)) : [];
  const open = visit ? visitOf(visit, who) : undefined;
  if (open) {
    for (const key of fresh) open.fresh.add(key);
    for (const key of made) open.virtual.add(key);
    for (const key of [...faults.now, ...faults.also]) if (!its.has(key)) { its.add(key); changed = true; }
    seen.set(who, its);
    if (world) worlds.set(world.its, new Set([...mine!, ...world.faults.now, ...world.faults.also]));
  }
  if (changed) save(seen);
  return { fresh: open ? 0 : fresh.length + made.length, isNew: (key, virtual) => !!open && (virtual ? open.virtual : open.fresh).has(key) };
}
