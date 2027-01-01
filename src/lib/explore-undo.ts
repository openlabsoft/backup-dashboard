import fs from "node:fs/promises";
import path from "node:path";
import { key } from "./depot-place";
import { inOrder } from "./disk-files";
import { stale } from "./explore";
import { hollow, whyStays } from "./explore-empty";
import { carryAll } from "./explore-moves";
import { realOf } from "./explore-path";
import type { ExploreMarks } from "./explore-types";
import { storeSubs } from "./places";
import { read, shared } from "./store";
import { markAt } from "./swap";

// Undoing what was just done in the explorer. The page keeps what it did, with a mark of each thing where it came to lie. Files and folders go back the very way they came, under the same rules, see components/explorer/undo.ts.
// What is left for the program here: whether everything is still as it was left, and the folders that came with it.
type Body = Record<string, unknown>;
const MANY = 5000, AWAY = "그 사이에 파일이 바뀜";
const some = (value: unknown) => { if (value === undefined) return []; if (!Array.isArray(value) || value.length > 2 * MANY) throw new Error("선택한 것 없음"); return value as unknown[]; };

// Empty where there is nothing, and "?" where that cannot be told. Of a folder only which one it is: what is in it may change.
async function markOf(raw: unknown): Promise<string> {
  if (typeof raw !== "string" || raw.startsWith("cloud:") || !path.isAbsolute(realOf(raw)) || raw.includes("\0")) return "?";
  try {
    const at = realOf(raw), stat = await fs.lstat(at, { bigint: true });
    if (!stat.ino || stat.isSymbolicLink()) return "?";
    return stat.isDirectory() ? `folder ${stat.dev}:${stat.ino}:${stat.birthtimeNs}` : await markAt(at);
  } catch (e) { return ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "") ? "" : "?"; }
}
// lies: where a backup file is outside of the places that its card saves to, so that one look before and one after moving it tell where it went.
export async function marksOf(body: Body): Promise<ExploreMarks> {
  stale(); // it is asked when something has just come or gone, and how much is in a folder is kept for a while
  const { jobs, outs = [] } = await read(), marks = await inOrder(some(body.paths), markOf);
  const lies = await inOrder(some(body.files), async (one) => {
    const { job: id, name } = (one ?? {}) as { job?: unknown; name?: unknown }, job = jobs.find((j) => j.id === id);
    if (!job || typeof name !== "string" || !name || path.basename(name) !== name) return [];
    const all = [...(job.stores ?? []).flatMap((s) => (s.dest ? storeSubs(job, s).map((sub) => path.join(s.dest, sub, name)) : [])), ...outs.filter((its) => its.job === id && its.name === name).map((its) => its.at)];
    const there = await Promise.all([...new Map(all.map((at) => [key(at), at])).values()].map(async (at) => (await markOf(at) ? at : "")));
    return there.filter(Boolean);
  });
  return { marks, lies };
}

// The new folder goes again, but only the very one and only while nothing at all is in it.
export async function unmake(body: Body): Promise<{ ok: true }> {
  const { path: raw, mark } = body;
  if (typeof raw !== "string" || typeof mark !== "string" || !mark.startsWith("folder ") || await markOf(raw) !== mark) throw new Error("새 폴더가 그 자리에 없음");
  if (await hollow(realOf(raw)) !== "empty") throw new Error("새 폴더가 비어 있지 않음");
  return carryAll({ paths: [raw], move: true }, true);
}

// The folders that were only made for the files that went back. Where anything else came in meanwhile all of them stay.
export async function sweep(body: Body): Promise<{ ok: true }> {
  for (const one of some(body.folders)) {
    const { path: raw, mark } = (one ?? {}) as { path?: unknown; mark?: unknown };
    if (typeof raw !== "string" || typeof mark !== "string" || !mark.startsWith("folder ") || await markOf(raw) !== mark) throw new Error(AWAY);
    const all = [realOf(raw)], data = await read();
    let clear = true;
    for (let i = 0; i < all.length && clear; i++) for (const its of await fs.readdir(all[i], { withFileTypes: true })) if (its.isDirectory() && all.length < MANY) all.push(path.join(all[i], its.name)); else clear = false;
    if (!clear || all.some((dir) => whyStays(data, dir))) continue;
    for (const dir of all.toReversed()) await fs.rmdir(dir).catch((e: NodeJS.ErrnoException) => { if (!["ENOTEMPTY", "EEXIST", "ENOENT"].includes(e.code ?? "")) throw e; });
  }
  stale();
  shared.changed?.();
  return { ok: true };
}
