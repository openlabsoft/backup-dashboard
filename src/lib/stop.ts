import { log } from "./log";
import fs from "node:fs/promises";
import path from "node:path";
import { stopDrill } from "./drill";
import { addAct, dataDir, read, shared, update } from "./store";

// Switches the dashboard off, from its page or with stop.bat and stop.sh. start.mjs does not start it again after this.
export async function stop(from = "the page") {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  shared.updating = true; // no backup begins from here on
  try {
    // A service that a backup switched off would stay off.
    await stopDrill();
    if (shared.active.size || Object.values((await read()).state).some((s) => s.stoppedService)) throw new Error("백업 중에는 중지 불가. 끝난 뒤 가능");
    await update((d) => addAct(d, null, "대시보드 중지", "off"));
    log(`stop asked for, from ${from}`);
    setTimeout(() => process.exit(0), 500); // after the answer has reached the page
  } catch (e) {
    shared.updating = false;
    if (!shared.reserved) for (const line of shared.parked.splice(0)) line(); // had their turn meanwhile
    throw e;
  }
}

// stop.mjs leaves this file: only someone at this PC can. It is gone at once, so that stop.mjs sees that it was read.
const ASKED = path.join(dataDir, "stop");
const asked = () => fs.rm(ASKED).then(() => true, () => false);
export async function watchStop() {
  await asked(); // from before the start
  setInterval(async () => { if (await asked()) await stop("stop file").catch((e: Error) => console.log(e.message)); }, 1000).unref();
}
