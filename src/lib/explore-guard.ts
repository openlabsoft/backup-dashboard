import fs from "node:fs/promises";
import path from "node:path";
import { key } from "./depot-place";
import { HOMES, SYSTEM } from "./explore-empty";
import { soon } from "./explore-lines";
import { placesOf } from "./places";
import { windows } from "./platform";
import { dataDir, type Data, tempOf } from "./store";

// What can never be changed outside of the stores, whoever asks for it: see explore-free.ts, and disk-moves.ts for backup files that go there.
const DENIED = windows ? /^[a-z]:\\(\$[^\\]+|system volume information|config\.msi|perflogs|documents and settings|(pagefile|hiberfil|swapfile)\.sys|bootmgr|bootnxt|dumpstack\.log(\.tmp)?)(\\|$)/i : /^\/(lost\+found|\.Trashes)(\/|$)/;
const TOPS = windows ? /^[a-z]:\\users\\?$/i : /^\/(home|Users|mnt|media|Volumes)?\/?$/;
const PROGRAM = "시스템이나 프로그램 폴더라 불가";
type Kind = "store" | "source" | "temp";
const IN: Record<Kind, string> = { store: "저장소 안에서는 백업 파일만 편집 가능", source: "백업 카드의 원본 안에 있어 불가", temp: "중간 저장 폴더라 불가" };
const HOLDS: Record<Kind, string> = { store: "안에 저장소가 있는 폴더", source: "안에 백업 카드의 원본이 있는 폴더", temp: "안에 중간 저장 폴더가 있는 폴더" };
const isIn = (at: string, top: string) => key(at).startsWith(key(top)); // or the same

// Where it really is, when a folder above it is a link. What is not there yet is told by the folders that are.
export async function realNear(at: string): Promise<string> {
  for (let top = at, rest = ""; ;) {
    const real = await fs.realpath(top).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
    if (real !== undefined) return rest ? path.join(real, rest) : real;
    const up = path.dirname(top);
    if (up === top) return at;
    rest = path.join(path.basename(top), rest);
    top = up;
  }
}
// The same for a thing itself: one that is a link stays that link.
export const realOne = async (at: string) => (path.dirname(at) === at ? at : path.join(await realNear(path.dirname(at)), path.basename(at)));

// Each answers with why not, empty: it can. touch: to move, rename or delete it, or to put another in its place; into: to put something into that folder.
// real: the same place as realNear tells it. Both have to be fine.
export type Guard = { touch: (at: string, real?: string) => string; into: (at: string, real?: string) => string };
export async function guardOf(data: Data): Promise<Guard> {
  const jobs = [...data.jobs, ...(data.trash ?? []).map((t) => t.job)], named: [string | undefined, Kind][] = [
    ...(data.depots ?? []).filter((d) => !d.drive).map((d): [string, Kind] => [d.dest, "store"]),
    ...jobs.flatMap((job): [string | undefined, Kind][] => [
      ...placesOf(job).filter((p) => !p.drive).map((p): [string, Kind] => [p.dest, "store"]), ...(job.stores ?? []).map((s): [string, Kind] => [s.dest, "store"]),
      ...[job.source, ...job.also ?? []].map((at): [string, Kind] => [at, "source"]), [tempOf(job), "temp"], [job.drill?.dir, "temp"],
    ]),
  ];
  const all = [...new Map(named.flatMap(([at, kind]) => (at && path.isAbsolute(at) ? [[`${kind} ${key(at)}`, { at, kind }] as const] : []))).values()];
  const real = await Promise.all(all.map(async ({ at, kind }) => ({ at: await soon(realNear(at)) ?? at, kind }))), spots = [...all, ...real], own = [process.cwd(), dataDir].map((at) => path.resolve(at));
  const touch = (at: string) => {
    if (path.dirname(at) === at) return "드라이브 맨 위는 불가";
    if (SYSTEM.test(at) || HOMES.test(at) || DENIED.test(at) || own.some((one) => isIn(at, one) || isIn(one, at))) return PROGRAM;
    const over = spots.find((one) => isIn(at, one.at)), below = spots.find((one) => isIn(one.at, at));
    return over ? IN[over.kind] : below ? HOLDS[below.kind] : "";
  };
  const into = (at: string) => {
    if (SYSTEM.test(at) || TOPS.test(at) || DENIED.test(at) || own.some((one) => isIn(at, one))) return PROGRAM;
    const over = spots.find((one) => isIn(at, one.at));
    return over ? IN[over.kind] : "";
  };
  return { touch: (at, its = at) => touch(at) || touch(its), into: (at, its = at) => into(at) || into(its) };
}
