import fs from "node:fs/promises";
import path from "node:path";
import { check } from "./cancel";
import { type Part, TOLD } from "./extra";
import { fold } from "./platform";
import type { Job } from "./types";
import { left } from "./zip";

// One folder that is kept the same as the original, instead of one folder for each backup.
export const MIRROR = "동기화";
export const GONE = "지운 파일"; // what is no longer in the original, in a folder for each time
const DATED = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)(\d\d)(\d\d)$/;
const DAY = 24 * 60 * 60 * 1000;

type Kind = "folder" | "file" | "link";
type Names = Map<string, { name: string; kind: Kind }>; // by the name as fold() writes it

// Links are named as well: what they lead to was perhaps copied, and is not gone.
export async function names(root: string, skip: string[] = []): Promise<Names> {
  const all: Names = new Map();
  const folders = [""];
  while (folders.length) {
    check();
    const folder = folders.pop()!;
    for (const e of await fs.readdir(path.join(root, folder), { withFileTypes: true })) {
      const name = folder + e.name;
      const kind = e.isDirectory() ? "folder" : e.isSymbolicLink() ? "link" : "file";
      if (kind !== "file" && left(skip, name)) continue;
      if (kind === "folder") folders.push(`${name}/`);
      all.set(fold(name), { name, kind });
    }
  }
  return all;
}

// The same for several folders that stand beside each other in the copy, with the text that says where they belong.
export async function namesOf(parts: Part[]): Promise<Names> {
  if (!parts[0].as) return names(parts[0].from);
  const all: Names = new Map([[fold(TOLD), { name: TOLD, kind: "file" }]]);
  for (const { from, as } of parts) {
    all.set(fold(as), { name: as, kind: "folder" });
    for (const { name, kind } of (await names(from)).values()) all.set(fold(`${as}/${name}`), { name: `${as}/${name}`, kind });
  }
  return all;
}

const remove = (p: string) => fs.rm(p, { recursive: true, force: true, maxRetries: 3 });

// Takes away what is gone from the original, the way the settings say. `must`: it is in the way of something else by that name.
export type Drop = (name: string, must?: boolean) => Promise<void>;

export function dropper(job: Job, stamp: string): Drop {
  return async (name, must) => {
    check();
    if (job.gone === "keep" && !must) return;
    const from = path.join(job.dest, MIRROR, name);
    if (job.gone === "delete") return remove(from);
    const to = path.join(job.dest, GONE, stamp, name);
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.rename(from, to).catch((e: NodeJS.ErrnoException) => {
      throw new Error(`지운 파일을 옮기지 못함: ${name} (${e.code})`);
    });
  };
}

// What the copy has and the original does not, a whole folder as one. With `clashes` only what is a file on one side and a folder on the other.
export async function clear(original: Names, mirror: string, drop: Drop, clashes = false): Promise<number> {
  const copy = await names(mirror);
  const taken: string[] = [];
  let files = 0;
  for (const [key, { name, kind }] of [...copy].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const now = original.get(key);
    const there = now?.kind;
    if (there && (there === kind || there === "link" || kind === "link")) {
      // Only capital letters changed: the copy tool does not see that.
      if (!clashes && path.posix.basename(now.name) !== path.posix.basename(name)) await fs.rename(path.join(mirror, name), path.join(mirror, now.name)).catch(console.error);
      continue;
    }
    if (!there && clashes) continue;
    // Something above it was in the way or is gone: it went along.
    const above = key.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/"));
    if (kind !== "folder") files++;
    if (above.some((a) => taken.includes(a))) continue;
    taken.push(key);
    await drop(name, !!there);
  }
  return files;
}

// Folders of what was gone longer ago than the settings say. Only those this program named.
export async function tidy(job: Job) {
  if (job.gone === "keep") return;
  const root = path.join(job.dest, GONE);
  for (const name of await fs.readdir(root).catch(() => [])) {
    const [, y, m, d, h, min, s] = name.match(DATED)?.map(Number) ?? [];
    if (y && Date.now() - new Date(y, m - 1, d, h, min, s).getTime() > (job.goneDays || 30) * DAY) await remove(path.join(root, name));
  }
}
