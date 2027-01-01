import { shipping } from "./ship";
import { actor, as } from "./actor";
import { deleting } from "./disks";
import { drilling, drillsLeft } from "./drill";
import { log } from "./log";
import { addAct, read, shared, update as save } from "./store";
import { canUpdate, update, version } from "./version";

// An update never cuts anything off. Pressed while something runs it is booked: it begins by itself when that has ended, also when no page is open.
// Backups that wait for their turn, and those whose time comes meanwhile, step aside and go on after the update: see inTurn() and startScheduler() in engine.ts.
const LOOK = 1000; // ms between two looks at whether everything has ended

// A backup, a trial, a restore drill, copying or deleting. Not a backup that only waits.
const runs = () => [...shared.active].some((id) => shared.runs.get(id)?.begun !== false) || drilling() || deleting() || shipping();
// A service that a backup switched off would stay off.
const busy = async () => runs() || Object.values((await read()).state).some((s) => s.stoppedService) || runs();

// Written down before the program ends.
const last = () => save((d) => {
  delete d.reserve;
  d.resume = { runs: [...shared.runs].flatMap(([id, { begun, abort, auto, trial, by }]) => (begun || abort.signal.aborted ? [] : [{ id, auto, trial, by }])), drills: drillsLeft() };
});

// It does not come to an update after all: everything gets its turn again.
async function goOn() {
  shared.reserved = false;
  for (const line of shared.parked.splice(0)) line();
  await save((d) => { delete d.reserve; delete d.resume; });
}

let trying = false, watching: NodeJS.Timeout | undefined;
// Only while one is booked.
function watch() { watching ??= setInterval(() => void look(), LOOK).unref(); }
async function look() {
  if (!shared.reserved) { clearInterval(watching); watching = undefined; return; }
  if (trying || shared.updating) return;
  trying = true;
  try {
    if (await busy()) return;
    const { reserve } = await read();
    if (!reserve) return void await goOn();
    log("nothing runs any more: the update that was booked begins");
    await as(reserve.by, () => update(busy, last, true)).catch(goOn);
  } catch (e) {
    console.error("booked update", e);
  } finally {
    trying = false;
  }
}

// Once, with the program: one that was booked before it was closed still counts.
export async function watchReserve() {
  shared.reserved = !!(await read()).reserve;
  if (shared.reserved) watch();
}

// Begins at once, or books it.
export async function press(): Promise<{ reserved: boolean }> {
  canUpdate();
  if (shared.reserved) return { reserved: true };
  if (!(await busy())) {
    await update(busy, last).catch(async (e) => { await goOn(); throw e; });
    return { reserved: false };
  }
  const { behind, error } = await version();
  if (!behind) throw new Error(error || "이미 최신 버전");
  shared.reserved = true; // from here on no other backup begins
  await save((d) => {
    d.reserve = { by: actor(), at: new Date().toISOString() };
    addAct(d, null, "버전업 예약");
  }).catch(async (e) => { shared.reserved = false; throw e; });
  watch();
  return { reserved: true };
}

export async function cancelReserve() {
  if (shared.updating) throw new Error("이미 버전업 중");
  if (!shared.reserved) return;
  await goOn();
  await save((d) => addAct(d, null, "버전업 예약 취소"));
}
