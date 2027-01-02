import fs from "node:fs/promises";
import path from "node:path";
import { key } from "./depot-place";
import { running, RUNS } from "./explore-lines";
import { placesOf, storeSubs } from "./places";
import { windows } from "./platform";
import { dataDir, type Data, tempOf } from "./store";
import type { Job } from "./types";

// What is no backup file can only be looked at, but for a folder with nothing at all in it: that can be deleted, in a store and outside of one.
export const SYSTEM = windows ? /^[a-z]:\\(windows|program files( \(x86\))?|programdata|recovery|boot|users\\[^\\]+\\appdata)(\\|$)/i : /^\/(bin|boot|dev|etc|lib|lib64|proc|run|sbin|sys|usr|System|Library|private)(\/|$)/;
export const HOMES = windows ? /^[a-z]:\\(users(\\[^\\]+)?|\$[^\\]*|system volume information)\\?$/i : /^\/((home|Users)(\/[^/]+)?|mnt|media|Volumes|opt|root|srv|tmp|var)\/?$/;
const WORKS = /^\.receiving-|\.copying$|^_updating$|^\.backup-dashboard/i; // made by the program, and empty for a moment
const isIn = (at: string, top: string) => key(at).startsWith(key(top)); // or the same
const isAt = (a: string, b: string) => key(a) === key(b);

const DEEP = 20; // folders that are looked into at most: one with so many is not taken for a hollow one
// folders: in it there is nothing but folders without files. Hidden files and links are something.
export async function hollow(top: string): Promise<"empty" | "folders" | "full"> {
  const all = [top];
  for (let i = 0; i < all.length; i++) {
    if (i >= DEEP) return "full";
    for await (const one of await fs.opendir(all[i])) if (one.isDirectory()) all.push(path.join(all[i], one.name)); else return "full";
  }
  return all.length > 1 ? "folders" : "empty";
}

const copiesOf = (job: Job) => (job.stores ?? []).flatMap((s) => (s.dest ? storeSubs(job, s).map((sub) => path.join(s.dest, sub)) : []));
// Why an empty folder has to stay. Empty: it can go. Where a card saves to, the next backup makes it again: see openDest and bring.
export function whyStays({ jobs, depots = [] }: Data, at: string): string {
  if (path.dirname(at) === at) return "드라이브 맨 위는 삭제 불가";
  if (SYSTEM.test(at) || HOMES.test(at) || WORKS.test(path.basename(at)) || [process.cwd(), dataDir].some((one) => isIn(at, one) || isIn(one, at))) return "시스템이나 프로그램 폴더는 삭제 불가";
  for (const job of jobs) {
    if ([job.source, ...job.also ?? []].some((one) => one && path.isAbsolute(one) && isAt(one, at))) return "백업 카드의 원본 폴더는 삭제 불가";
    const temp = tempOf(job);
    if (temp && !(job.dest && isAt(job.dest, temp)) && isIn(at, temp)) return "중간 저장 폴더는 삭제 불가";
    if (running(job.id) && [...placesOf(job).map((p) => p.dest), ...copiesOf(job), job.drill?.dir].some((one) => one && (isIn(at, one) || isIn(one, at)))) return RUNS;
  }
  for (const depot of depots) {
    if (depot.drive || !depot.dest || !isAt(depot.dest, at)) continue;
    if (depot.copy) return "공용 영구 저장소 폴더는 자동으로 다시 만들어지지 않아 삭제 불가"; // what other PCs send is refused without it, see parcels.ts
    if (jobs.some((job) => placesOf(job).some((p) => p.depot?.id === depot.id && p.depot.sub.includes("/")))) return "다음 백업이 실패하게 되어 삭제 불가"; // see checkNested
  }
  return "";
}

export const FILLED = "비어 있지 않아 삭제 불가";
// Only ever takes what is empty at that very moment: the system itself refuses anything else.
export async function dropEmpty(at: string) {
  const stat = await fs.lstat(at).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
  if (!stat) return;
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(FILLED);
  await fs.rmdir(at).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return;
    throw new Error(["ENOTEMPTY", "EEXIST"].includes(e.code ?? "") ? FILLED : ["EBUSY", "EPERM", "EACCES"].includes(e.code ?? "") ? "다른 프로그램이 사용 중이거나 권한이 없어 삭제 불가" : `폴더를 삭제하지 못함. (${e.code})`);
  });
}
