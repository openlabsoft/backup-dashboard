import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { check } from "./cancel";
import { key } from "./depot-place";
import { readIni, unfit } from "./drill-pack";
import { exec } from "./exec";
import { partsOf, TOLD } from "./extra";
import { system } from "./platform";
import type { Put } from "./restore-log";
import { isIn, there } from "./restore-place";
import { type RestoreInto, UNPACKS } from "./restore-types";
import { loadSqlite } from "./restore-sql";
import type { Job } from "./types";

// Gitea and Perforce: what has to be made of an unpacked backup before it can take the place of their folders.
// A dump of Gitea holds its parts under names of their own, and its settings say where each of them belongs. A checkpoint of Perforce is not a database yet.
const DB = "gitea-db.sql", CHECKPOINT = "checkpoint.gz";
export type Spot = { as: string; at: string; file?: true }; // as: its name in the dump; at: where it belongs

const strictly = (at: string, top: string) => key(at) !== key(top) && isIn(at, top);
const dumps = (job: Job) => (job.method ?? "dump") === "dump";

// What a dump holds, and where Gitea has it. Read from the settings as Gitea reads them.
export function spotsOf(job: Job, text: string): Spot[] {
  const ini = readIni(text), get = (section: string, name: string) => ini.get(section)?.get(name) ?? "";
  for (const [section, its] of ini) {
    if (!/^(|local)$/i.test(its.get("STORAGE_TYPE") ?? "") || (section.startsWith("storage") && its.size)) throw new Error("Gitea의 일부 파일이 다른 저장소에 있어 아직 복원 불가");
  }
  const work = get("", "WORK_PATH") || job.source;
  const full = (value: string, usual: string) => {
    if (value.includes("%(")) throw new Error("Gitea 설정에서 폴더 위치를 읽을 수 없음");
    return path.resolve(work, value || usual);
  };
  const data = full(get("server", "APP_DATA_PATH"), "data"), config = path.resolve(job.configFile!);
  const own = path.dirname(path.dirname(config)), named = path.basename(path.dirname(config)).toLowerCase() === "conf" && path.basename(own).toLowerCase() === "custom";
  return [
    { as: "data", at: data },
    { as: "repos", at: full(get("repository", "ROOT"), path.join(data, "gitea-repositories")) },
    { as: "data/lfs", at: full(get("lfs", "PATH") || get("server", "LFS_CONTENT_PATH"), path.join(data, "lfs")) },
    { as: "data/attachments", at: full(get("attachment", "PATH"), path.join(data, "attachments")) },
    { as: "data/packages", at: full(get("packages", "PATH"), path.join(data, "packages")) },
    { as: "custom", at: named ? own : path.resolve(job.source, "custom") },
    { as: DB, at: full(get("database", "PATH"), path.join(data, "gitea.db")), file: true },
    { as: "app.ini", at: config, file: true },
  ];
}
// Those that are in none of the others: each of them is exchanged once, with all that lies in it.
const topsOf = <T extends Spot>(spots: T[]) => spots.filter((one) => !spots.some((other) => !other.file && strictly(one.at, other.at)));

// The folders that a restore exchanges, before anything is unpacked, and what each of them is called in the backup.
export async function spotsFor(job: Job): Promise<Spot[]> {
  if (job.type !== "gitea") return [{ as: "", at: path.resolve(job.source) }];
  const no = await unfit(job);
  if (no) throw new Error(no);
  if (!dumps(job)) return partsOf(job).map(({ from, as }) => ({ as, at: path.resolve(from) }));
  const text = await fs.readFile(job.configFile!, "utf8").catch(() => { throw new Error(`Gitea 설정 파일을 읽을 수 없음: ${job.configFile}`); });
  return topsOf(spotsOf(job, text)).filter(({ as }) => as !== "app.ini");
}
export const placesFor = async (job: Job) => (await spotsFor(job)).map(({ at }) => at);
// Where each of them is unpacked, when there are several: all of it in one folder beside the one of the card. work: that folder, once it is made.
export const intoFor = (job: Job, spots: Spot[], work = `${path.resolve(job.source)}${UNPACKS}…`): RestoreInto[] | undefined => (spots.length > 1 ? spots.map(({ as, at }) => ({ at, path: path.join(work, "files", ...as.split("/")) })) : undefined);

// The parts of a dump, moved to where they lie in each other. own: a folder beside them for what is made here.
async function layDump(job: Job, into: string, own: string): Promise<Put[]> {
  const text = await fs.readFile(path.join(into, "app.ini"), "utf8").catch(() => { throw new Error("백업에 app.ini가 없음"); });
  const spots = spotsOf(job, text), config = spots.at(-1)!.at;
  // Gitea goes on with one file of settings: when its folders were moved since, the two would not fit.
  const now = await fs.readFile(config, "utf8").catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return null; throw new Error(`Gitea 설정 파일을 읽을 수 없음: ${config}`); });
  if (now !== null) for (const [i, one] of spotsOf(job, now).entries()) if (key(one.at) !== key(spots[i].at)) throw new Error(`백업할 때와 지금의 Gitea 폴더 위치가 다름: ${one.at}`);
  await fs.mkdir(own, { recursive: true });
  const base = path.join(own, "made.db");
  await loadSqlite(path.join(into, DB), base, ["user", "repository"]);
  await fs.mkdir(path.join(into, "data"), { recursive: true });
  // Every part for itself first, the inner ones before those that they lie in.
  const parts: (Spot & { from: string })[] = [];
  for (const spot of spots.toReversed().sort((a, b) => b.as.split("/").length - a.as.split("/").length)) {
    const from = spot.as === DB ? base : path.join(into, ...spot.as.split("/")), to = path.join(own, String(parts.length));
    if (!(await there(from)) || (spot.as === "app.ini" && now === text)) continue;
    await move(from, to);
    parts.push({ ...spot, from: to });
  }
  const tops = topsOf(parts), twice = parts.find((one) => parts.some((other) => other !== one && key(other.at) === key(one.at)));
  if (twice) throw new Error(`Gitea의 두 폴더가 같은 위치라 아직 복원 불가: ${twice.at}`);
  for (const one of parts.filter((one) => !tops.includes(one)).sort((a, b) => a.at.length - b.at.length)) {
    const top = tops.find(({ at, file }) => !file && strictly(one.at, at))!, to = path.join(top.from, path.relative(top.at, one.at));
    await fs.rm(to, { recursive: true, force: true, maxRetries: 5 });
    await move(one.from, to);
  }
  // What the database file left beside it while Gitea ran does not belong to the new one.
  const made = spots.find(({ as }) => as === DB)!.at, home = tops.find(({ at, file }) => !file && strictly(made, at));
  if (home) for (const end of ["-wal", "-shm", "-journal"]) await fs.rm(path.join(home.from, path.relative(home.at, made)) + end, { force: true });
  return spots.flatMap((spot) => tops.filter(({ as }) => as === spot.as)).map(({ at, from }) => ({ at, from }));
}
async function move(from: string, to: string) {
  check();
  await fs.mkdir(path.dirname(to), { recursive: true });
  for (let n = 0; ; n++) {
    try { return await fs.rename(from, to); } catch (e) { // a file that was just written is often held for a moment
      if (n > 20 || !["EPERM", "EACCES", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      await new Promise((done) => setTimeout(done, 250));
    }
  }
}

const fault = (text: string) => text.trim().split(/\r?\n/).at(-1)?.trim().slice(0, 200) ?? "";
// The database of Perforce out of its checkpoint, brought to the version of the program that is there, and looked at. Nothing of this touches the server.
async function makePerforce(job: Job, root: string, own: string, checkpoint?: string) {
  if (!job.program || !existsSync(job.program)) {
    if (checkpoint) throw new Error(`퍼포스 서버 프로그램이 없음: ${job.program}`);
    return;
  }
  await fs.mkdir(own, { recursive: true });
  // A journal of its own: without one nothing can be brought to a newer version.
  const flags: string[] = [], p4d = (...args: string[]) => exec(job.program, ["-r", root, "-J", path.join(own, "journal"), "-L", path.join(own, "p4d.log"), ...flags, ...args], { cwd: own });
  const empty = async () => { for (const name of await fs.readdir(root)) if (/^db\./i.test(name)) await fs.rm(path.join(root, name), { recursive: true, force: true }); };
  // A server can have been told to treat capital letters otherwise than its system does. What was backed up says so.
  const cased = async (before: () => Promise<void>, ...args: string[]) => {
    const first = await p4d(...args), other = first.code === 0 || flags.length ? undefined : /flags are [^(]*\((-C[01])\)/.exec(first.output)?.[1] ?? (/Case Order Mismatch/i.test(first.output) ? (system === "linux" ? "-C1" : "-C0") : undefined);
    if (!other) return first;
    flags.push(other);
    await before();
    return p4d(...args);
  };
  if (checkpoint) {
    await empty();
    const { code, output } = await cased(empty, "-z", "-jr", checkpoint);
    if (code !== 0) throw new Error(`체크포인트를 되살리지 못함. ${fault(output)}`);
  }
  const up = await cased(async () => {}, "-xu");
  if (up.code !== 0) throw new Error(`데이터베이스를 열지 못함. ${fault(up.output)}`);
  const sound = await p4d("-xv");
  if (sound.code !== 0) throw new Error(`데이터베이스가 깨짐. ${fault(sound.output)}`);
  await fs.rm(path.join(root, "server.locks"), { recursive: true, force: true });
}

// What takes the place of what. What the backup is made of says it, for the way of the card can have been changed since.
export async function readyServer(job: Job, into: string): Promise<Put[]> {
  const own = path.join(path.dirname(into), "made"), names = new Set(await fs.readdir(into));
  let puts: Put[];
  if (job.type === "perforce") {
    const from = names.has(CHECKPOINT) ? path.join(into, "files") : into;
    if (!(await there(from))) throw new Error("백업에 서버 폴더가 없음");
    await makePerforce(job, from, own, names.has(CHECKPOINT) ? path.join(into, CHECKPOINT) : undefined);
    if (!existsSync(path.join(from, "db.user"))) throw new Error("백업에 체크포인트나 데이터베이스가 없음");
    puts = [{ at: path.resolve(job.source), from }];
  } else if (names.has(DB)) puts = await layDump(job, into, own);
  else {
    const parts = partsOf(job);
    if (!!parts[0].as !== names.has(TOLD) || parts.some(({ as }) => as && !names.has(as))) throw new Error("백업할 때와 지금의 추가할 폴더가 다름");
    puts = parts.map(({ from, as }) => ({ at: path.resolve(from), from: path.join(into, as) }));
  }
  const [one, two] = puts.flatMap((a) => puts.filter((b) => a !== b && isIn(a.at, b.at)).map((b) => [a.at, b.at]))[0] ?? [];
  if (one) throw new Error(`서로 겹치는 폴더라 복원 불가: ${one}, ${two}`);
  // The program itself can lie in a folder that is exchanged.
  const home = job.program && puts.find(({ at }) => isIn(job.program, at));
  if (home && !(await there(path.join(home.from, path.relative(home.at, job.program))))) throw new Error(`서버 프로그램이 바꿀 폴더 안에 있지만 백업에 없음: ${job.program}`);
  return puts;
}

// A name can only be changed on the same drive. What belongs on another one is brought there first, into a folder of its own beside its place.
export async function beside(puts: Put[], made: (work: string) => Promise<void>, room: (dir: string, from: string) => Promise<void>) {
  for (const put of puts) {
    let up = path.dirname(put.at);
    while (!(await there(up)) && path.dirname(up) !== up) up = path.dirname(up);
    if ((await fs.stat(up)).dev === (await fs.stat(put.from)).dev) continue;
    await room(up, put.from);
    const work = `${put.at}_복원중_${randomUUID().slice(0, 8)}`, to = path.join(work, "files");
    await fs.mkdir(path.dirname(work), { recursive: true });
    await fs.mkdir(work);
    await made(work);
    await fs.cp(put.from, to, { recursive: true, preserveTimestamps: true, errorOnExist: true, filter: () => { check(); return true; } });
    await fs.rm(put.from, { recursive: true, force: true, maxRetries: 5 });
    put.from = to;
  }
}