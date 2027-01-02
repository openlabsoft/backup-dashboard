import { finishFiles, log } from "./log";
import { closeCopies } from "./copies";
import { closeDownloads } from "./download";
import { closeParcels } from "./parcels";
import { closeShipments } from "./ship";
import { watch } from "node:fs";
import { onSlept } from "./clock";
import fs from "node:fs/promises";
import path from "node:path";
import { stopDrill } from "./drill";
import { closeWorks } from "./drill-dock";
import { leaveRelay } from "./relay";
import { stopRestore } from "./restore";
import { addAct, dataDir, read, shared, update } from "./store";

// Do not interrupt the final commit of a file. Wait for each worker's cleanup.
export async function closeFiles() {
  shared.updating = true;
  for (const run of shared.runs.values()) if (!run.final) run.abort.abort();
  closeCopies();
  await Promise.allSettled([shared.queue, stopDrill(), stopRestore(), closeDownloads(), closeShipments(), closeWorks()]);
  await closeParcels();
}

// Switches the dashboard off, from its page or with stop.bat and stop.sh. start.mjs does not start it again after this.
export async function stop(from = "the page") {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  shared.updating = true; // no backup begins from here on
  shared.changed?.();
  try {
    // A service that a backup switched off would stay off.
    await stopDrill();
    await closeWorks();
    if (shared.active.size || Object.values((await read()).state).some((s) => s.stoppedService)) throw new Error("백업 중에는 중지 불가. 끝난 뒤 가능");
    await update((d) => addAct(d, null, "대시보드 중지", "off"));
    log(`stop asked for, from ${from}`);
    const farewell = Promise.race([leaveRelay().catch(() => {}), new Promise((done) => setTimeout(done, 4000))]); // without internet it is not waited for
    setTimeout(() => void finishFiles().then(() => farewell).then(() => process.exit(0)), 500); // after the answer has reached the page
  } catch (e) {
    shared.updating = false;
    shared.changed?.();
    if (!shared.reserved) for (const line of shared.parked.splice(0)) line(); // had their turn meanwhile
    throw e;
  }
}

// stop.mjs leaves this file: only someone at this PC can. It is gone at once, so that stop.mjs sees that it was read.
const ASKED = path.join(dataDir, "stop");
// Whoever leaves it can still hold it for a moment.
const asked = async () => {
  for (let left = 10; left; left--) {
    const code = await fs.rm(ASKED).then(() => "", (e: NodeJS.ErrnoException) => e.code);
    if (!code || code === "ENOENT") return !code;
    await new Promise((done) => setTimeout(done, 300));
  }
  return false;
};
const look = async () => { if (await asked()) await stop("stop file").catch((e: Error) => console.log(e.message)); };
export async function watchStop() {
  await asked(); // from before the start
  void told().then((works) => { if (works) onSlept(() => void look()); else setInterval(() => void look(), 1000).unref(); });
}

// The system says when something is written into the folder. Not on every disk, such as some shared folders: so it is tried out once, and where nothing comes it is looked for every second.
const TRIED = "stop.try";
async function told(): Promise<boolean> {
  await fs.mkdir(dataDir, { recursive: true }).catch(() => {});
  return new Promise<boolean>((done) => {
    const end = (works: boolean) => { clearTimeout(late); void writing.then(() => fs.rm(path.join(dataDir, TRIED), { force: true, maxRetries: 5 })).catch(() => {}); done(works); };
    const late = setTimeout(() => { watcher?.close(); end(false); }, 2000);
    let watcher: ReturnType<typeof watch> | undefined, works = false, writing: Promise<unknown> = Promise.resolve();
    try {
      watcher = watch(dataDir, (_, name) => {
        if (!works && name === TRIED) end(works = true);
        if (name === null || name === path.basename(ASKED)) void look();
      });
      watcher.unref();
      watcher.on("error", () => { watcher!.close(); if (works) setInterval(() => void look(), 1000).unref(); else end(false); });
      writing = fs.writeFile(path.join(dataDir, TRIED), "").catch(() => end(false));
    } catch { end(false); }
  });
}
