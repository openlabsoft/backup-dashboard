import { checkNested } from "./store-path";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { isPre } from "./pre";
import { MARKER } from "./status";
import { diskThere, fold } from "./platform";
import { read } from "./store";
import { MIRROR } from "./sync";
import type { Job } from "./types";

// The file in the place of a backup that says which backups there are its own. Only those are ever changed or removed.
export const WORK = "_updating";
export const WORK_ZIP = "_updating.zip"; // Gitea: the copy that is not checked yet
const SNAPSHOT = /^(\d{4}-\d\d-\d\d_\d{6}|[^\\/:*?"<>|]+-\d{8}-\d{6}(\.zip)?)$/;

// Oldest first by the time in the name: the start of a name can change between backups.
const madeAt = (name: string) => (name.match(/\d{8}-\d{6}(?=(\.zip)?$)/)?.[0] ?? name).replace(/\D/g, "");
export type Marker = { jobId: string; type: string; source: string; snapshots: string[]; synced?: boolean; print?: string; of?: string; from?: string }; // from: the backup that is being brought up to date in WORK, or empty when that began with nothing; synced: there is a finished one that is kept equal; print: what the folder looked like for the backup named in `of`

export async function openDest(job: Job): Promise<Marker> {
  if (!diskThere(job.dest)) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
  await checkNested(job);
  await fs.mkdir(job.dest, { recursive: true }).catch((e: NodeJS.ErrnoException) => {
    throw new Error(`저장할 위치를 열 수 없음: ${job.dest} (${e.code})`);
  });
  return readDest(job);
}

// Only looks.
export async function readDest(job: Job, strict = false): Promise<Marker> {
  await checkNested(job);
  const file = path.join(job.dest, MARKER);
  const text = await fs.readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (text === null) {
    if (existsSync(path.join(job.dest, WORK))) throw new Error(`저장할 위치에 ${WORK} 폴더가 이미 있음`);
    if (existsSync(path.join(job.dest, MIRROR))) throw new Error(`저장할 위치에 ${MIRROR} 폴더가 이미 있음`);
    if (existsSync(path.join(job.dest, WORK_ZIP))) throw new Error(`저장할 위치에 ${WORK_ZIP} 파일이 이미 있음`);
    return { jobId: job.id, type: job.type, source: job.source, snapshots: [] };
  }
  const marker = JSON.parse(text) as Marker;
  if (marker.jobId !== job.id) {
    // A deleted and re-added backup may take over its own old folders, nobody else's.
    const same = marker.type === job.type && fold(marker.source) === fold(job.source);
    if (!same || (await read()).jobs.some((j) => j.id === marker.jobId)) throw new Error("저장할 위치를 다른 백업이 쓰고 있음");
  }
  if (strict && (marker.jobId !== job.id || marker.snapshots.some((s) => !SNAPSHOT.test(s) || !existsSync(path.join(job.dest, s))))) throw new Error("백업 파일 확인 불가");
  // One look at the folder, not one for each backup.
  const there = new Set(marker.snapshots.length ? await fs.readdir(job.dest).catch(() => []) : []);
  marker.snapshots = marker.snapshots.filter((s) => SNAPSHOT.test(s) && (there.has(s) || existsSync(path.join(job.dest, s)))).sort((a, b) => (madeAt(a) < madeAt(b) ? -1 : 1));
  return { ...marker, jobId: job.id, type: job.type, source: job.source };
}

// Takes away what a backup that did not finish left at its place. Not when it was made of the only backup there was: what is left of that is better than nothing, and the next backup goes on with it.
export async function dropWork(job: Job, { snapshots, from }: Marker) {
  const at = (name: string) => path.join(job.dest, name);
  await fs.rm(at(WORK_ZIP), { force: true, maxRetries: 3 });
  if (snapshots.length || from === "") await fs.rm(at(WORK), { recursive: true, force: true, maxRetries: 3 });
}
// The same of a backup that was cut off when this program was closed. The place has to say that it is this one's.
export async function dropLeft(job: Job) {
  await checkNested(job);
  const text = await fs.readFile(path.join(job.dest, MARKER), "utf8").catch(() => "");
  if (!text || (JSON.parse(text) as Marker).jobId !== job.id) return;
  if (existsSync(path.join(job.dest, WORK)) || existsSync(path.join(job.dest, WORK_ZIP))) await dropWork(job, await readDest(job));
}

// Nothing changed since the newest backup.
export const isSame = (m: Marker, print: string) => m.print === print && m.of !== undefined && m.of === m.snapshots.findLast((name) => !isPre(name));
export const saveMarker = (job: Job, m: Marker) => fs.writeFile(path.join(job.dest, MARKER), JSON.stringify(m, null, 2));

// Those of its own that lie there now.
export const onDiskNames = async (job: Job) => (await readDest(job)).snapshots;
