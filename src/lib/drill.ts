import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { always, check, count, isCancel, newRun, type Run, signal, watch, within } from "./cancel";
import { type Bit, locate } from "./download";
import { FIXED } from "./fixed";
import { limitsNow } from "./limits";
import { log } from "./log";
import { tellDrill } from "./notify";
import { only, placesOf } from "./places";
import { cloudName, fileOf } from "./steps";
import { addAct, dataDir, read, readHistory, shared, update } from "./store";
import type { Drilled, Job, RunState } from "./types";
import { readZip, sizeInZip } from "./zip";

// The restore drill: every so many days the newest backup is unpacked into a folder of its own, to see that it can be, and taken away again at once.
// Nothing is ever put back to where it came from. It is not a backup: it waits until none runs, and gives way to the next one of the same.
const DAY = 24 * 60 * 60 * 1000;
export const drillHome = path.resolve(dataDir, "restore-drill"); // when nobody chose another folder
const homeOf = (job: Job) => job.drill?.dir || drillHome;
const ownOf = (job: Job) => path.join(homeOf(job), `restore-drill-${job.id}`); // only this one is ever taken away

class Little extends Error {}
let now: { id: string; run: Run; ended: Promise<void> } | undefined;
let line: Promise<unknown> = Promise.resolve();

export const drillView = (id: string) => (now?.id === id ? { share: now.run.progress.share ?? 0 } : null);

// Ends the one that is under way, or only that of one backup, and waits until its files are gone.
export async function stopDrill(id?: string) {
  if (!now || (id && now.id !== id)) return;
  now.run.abort.abort();
  await now.ended;
}

// Half a day less, so that a backup that ran a little earlier than the last time is not passed over. One that failed is tried again after the next backup.
export const drillDue = (job: Job, state: RunState | undefined, at = Date.now()) =>
  !!job.drill && !job.draft && job.method !== "sync" && (!state?.drill || state.drill.result === "failed" || at - Date.parse(state.drill.at) >= (job.drill.days - 0.5) * DAY);

async function enough(dir: string, bytes: number) {
  const disk = await fs.statfs(dir);
  if (disk.bavail * disk.bsize < bytes * (1 + FIXED.spare)) throw new Little("훈련 폴더의 빈 용량이 모자라 건너뜀");
}

// The newest backup that is still kept, at the first place that has it.
async function newest(job: Job) {
  const failed: string[] = [];
  for (const entry of await readHistory(job.id)) {
    const name = entry.ok && !entry.gone && fileOf(entry.message);
    if (!name && !(entry.ok && !entry.gone && entry.names)) continue;
    for (const place of placesOf(job)) {
      const called = entry.names ? entry.names[place.id] : name;
      if (!called) continue;
      try {
        const found = await locate(only(job, place), called);
        if (found) return found;
      } catch (e) {
        check();
        failed.push(`${place.drive ? cloudName(place.drive) : place.dest}: ${(e as Error).message}`);
      }
    }
    break; // an older one would only hide that the newest cannot be found
  }
  throw new Error(failed.join(". ") || "백업 파일이 저장 위치에 없음");
}

async function unpack(job: Job): Promise<Pick<Drilled, "file" | "files" | "size">> {
  const found = await newest(job);
  const own = ownOf(job), into = path.join(own, "files");
  const whole = found.files.reduce((n, { bit }) => n + (bit?.size ?? 0), 0);
  let done = 0;
  const save = async (bits: Bit[], to: string, part: number) => {
    const size = bits.reduce((n, b) => n + b.size, 0);
    const seen = new Transform({ transform(chunk: Buffer, _, go) { done += chunk.length; count(done, whole, "bytes", { share: (done / (whole || 1)) * part }); go(null, chunk); } });
    await pipeline(Readable.from((async function* () { for (const bit of bits) { check(); yield* await bit.open(); } })(), { objectMode: false }), seen, createWriteStream(to), { signal: signal() });
    if ((await fs.stat(to)).size !== size) throw new Error(`크기가 다른 파일: ${path.basename(to)}`);
  };
  await enough(homeOf(job), found.folder || found.files.length > 1 || !found.files[0]?.bit?.at ? whole : 0);
  await fs.mkdir(into, { recursive: true });
  if (found.folder) {
    let files = 0;
    for (const { name, bit } of found.files) {
      check();
      const to = path.join(into, name);
      if (!to.startsWith(into + path.sep)) throw new Error(`백업 파일 안의 이름이 올바르지 않음: ${name}`);
      await fs.mkdir(bit ? path.dirname(to) : to, { recursive: true });
      if (bit) { await save([bit], to, 1); files++; }
    }
    if (!files) throw new Error("백업 파일 안에 아무것도 없음");
    return { file: found.name, files, size: whole };
  }
  // One zip: read where it is when it is on a disk, and else fetched first.
  const bits = found.files.flatMap(({ bit }) => bit ?? []);
  const here = bits.length === 1 && bits[0].at;
  const zip = here || path.join(own, "backup.zip");
  if (!here) await save(bits, zip, 0.5);
  const inside = await sizeInZip(zip);
  await enough(homeOf(job), inside.size);
  if (!inside.files) throw new Error("백업 파일 안에 아무것도 없음");
  const from = here ? 0 : 0.5;
  await readZip(zip, { count: inside.all }, into, (part) => count(part * inside.size, inside.size, "bytes", { share: from + part * (1 - from) }));
  return { file: found.name, files: inside.files, size: inside.size };
}

async function drill(id: string) {
  const { jobs, state } = await read();
  const job = jobs.find((j) => j.id === id);
  if (!job || shared.updating || shared.active.size || !drillDue(job, state[id])) return;
  const run = newRun(), began = Date.now();
  run.name = `${job.name || id} (restore drill)`;
  run.tell = () => shared.changed?.();
  let over = () => {};
  now = { id, run, ended: new Promise((done) => { over = done; }) };
  const unwatch = watch(run, limitsNow().hours);
  shared.changed?.();
  let result: Drilled | undefined;
  const own = ownOf(job);
  try {
    log(`${run.name}: begins in ${homeOf(job)}`);
    await fs.mkdir(homeOf(job), { recursive: true });
    await fs.rm(own, { recursive: true, force: true, maxRetries: 3 }); // from one that was cut short
    result = { result: "ok", at: new Date(began).toISOString(), message: "", ...(await within(run, () => unpack(job))), durationMs: Date.now() - began };
  } catch (e) {
    if (isCancel(e) && !run.late) log(`${run.name}: gave way`);
    else {
      const little = e instanceof Little || (e as NodeJS.ErrnoException).code === "ENOSPC";
      result = { result: little ? "skipped" : "failed", at: new Date(began).toISOString(), message: run.late ? "최대 시간을 넘어서 중단" : little ? "훈련 폴더의 빈 용량이 모자라 건너뜀" : (e as Error).message, durationMs: Date.now() - began };
      console.error("restore drill", result.result, run.name, e);
    }
  } finally {
    unwatch();
    await always(() => fs.rm(own, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })).catch((e) => console.error("restore drill not tidied up", own, e));
    if (result) await update((d) => {
      const mine = d.jobs.find((j) => j.id === id);
      if (!mine || !d.state[id]) return;
      d.state[id].drill = result;
      addAct(d, mine, result!.result === "ok" ? `복원 훈련 성공 · ${result!.file}` : result!.result === "skipped" ? `복원 훈련 건너뜀 · ${result!.message}` : `복원 훈련 실패 · ${result!.message}`, result!.result === "ok" ? "ok" : result!.result === "failed" ? "failed" : "off", "");
    }).catch(console.error);
    if (result?.result === "failed") tellDrill(job, result.message, result.durationMs);
    now = undefined;
    over();
    shared.changed?.();
  }
}

// A backup went well: its drill follows when it is time, as soon as no backup runs.
export function drillLater(id: string) {
  line = line.then(async () => {
    while (shared.active.size) await new Promise((done) => setTimeout(done, 5000));
    await drill(id);
  }).catch((e) => console.error("restore drill", id, e));
}

// What one left behind that was cut off with the program.
export async function tidyDrills() {
  for (const job of (await read()).jobs) if (job.drill) await fs.rm(ownOf(job), { recursive: true, force: true, maxRetries: 3 }).catch((e) => console.error("restore drill not tidied up", e));
}
