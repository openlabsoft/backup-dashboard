import { storePath } from "./store-path";
import fs from "node:fs/promises";
import path from "node:path";
import { dropUnfinished as fromBucket } from "./bucket";
import { newRun, within } from "./cancel";
import { storeDir, storesOf } from "./copies";
import { dropUnfinished as fromDrive } from "./drive";
import { connection } from "./google";
import { log, warn } from "./log";
import { dropLeft } from "./marker";
import { only, placesOf } from "./places";
import { fileOf } from "./steps";
import { read, readHistory, shared, tempOf } from "./store";
import type { Job } from "./types";

// Only finished backups stay where they are kept. A backup that fails takes away what it left. This is for one that could not, because the program was closed or the place was away: once, when the program begins.
// Never of a backup that is kept equal to its original: what is there is the backup itself.
const LONG = 60_000; // ms for the clouds of one backup. What is not done by then is done by its next one

async function tidy(job: Job, failed: boolean) {
  const attempt = async (what: string, work: () => Promise<unknown>) => { await work().catch((e) => warn(`${job.name || job.id}: ${what} not tidied`, (e as Error).message)); };
  for (const at of new Set([tempOf(job), job.preTemp ?? tempOf(job)])) await attempt("the folder for work in progress", () => fs.rm(path.join(at, `backup-dashboard-${job.id}`), { recursive: true, force: true, maxRetries: 3 }));
  if (job.method === "sync") return;
  const history = await readHistory(job.id);
  if (!history.some((e) => !e.ok) && !job.stores?.length) return;
  if (history.some((e) => !e.ok)) for (const place of placesOf(job)) {
    if (place.placeOff) continue;
    const one = only(job, place);
    if (!place.drive) await attempt(place.dest, () => dropLeft(one));
    else if (failed && (place.drive.s3 ? place.drive.s3.secretKey && !place.drive.s3.expired : connection(place.drive) === "ok")) {
      const run = newRun(), timer = setTimeout(() => run.abort.abort(), LONG);
      await attempt("a cloud", () => within(run, () => (place.drive!.s3 ? fromBucket : fromDrive)(one)));
      clearTimeout(timer);
    }
  }
  // A copy has this ending until it is finished.
  const known = new Set(history.flatMap((e) => (e.ok ? [fileOf(e.message), ...Object.values(e.names ?? {})] : [])));
  for (const store of storesOf(job.stores)) await attempt(store.dest, async () => {
    if (store.depot?.sub.includes("/")) await storePath(store.dest, store.depot.sub);
    const dir = storeDir(job, store);
    for (const name of await fs.readdir(dir).catch(() => [])) if (name.endsWith(".copying") && known.has(name.slice(0, -".copying".length))) await fs.rm(path.join(dir, name), { recursive: true, force: true, maxRetries: 3 });
  });
}

// `ran`: the settings of those that were cut off, when others were saved while they ran.
export async function tidyFailed(ran: Job[] = []) {
  const { jobs, state } = await read();
  await Promise.all(jobs.filter((j) => !j.draft && !j.returned && !shared.active.has(j.id)).map(async (job) => {
    shared.active.add(job.id); // no backup of it begins meanwhile
    try {
      await tidy(job, ["failed", "cancelled"].includes(state[job.id]?.status));
      for (const one of ran) if (one.id === job.id) await tidy(one, true);
    } catch (e) {
      warn(`${job.name || job.id}: not tidied`, (e as Error).message);
    } finally {
      shared.active.delete(job.id);
    }
  }));
  log("what unfinished backups left was looked for");
}
