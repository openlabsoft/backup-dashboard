// After build: node --test scripts/drill-schedule.test.mjs
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const home = await mkdtemp(join(import.meta.dirname, "fake-drill-"));
after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
process.env.BACKUP_DATA_DIR = home;
const require = createRequire(import.meta.url);
const { shared, update, read, addLog, dataDir } = require("../dist/lib/store.js");
assert.equal(dataDir, home);
const { drillDue, scheduleDrills, drillsLeft, drilling } = require("../dist/lib/drill.js");
const { drillDate, nextDrill } = require("../dist/lib/schedule.js");
const { drillOf } = require("../dist/lib/validate.js");
const { drillTime } = require("../dist/lib/limits.js");
const at = (day, hour = 9) => +new Date(2026, 0, day, hour);
const iso = (...args) => new Date(at(...args)).toISOString();
const plan = { days: 7, time: "09:00", from: iso(5, 8), dir: join(home, "tests") };
const job = { id: "mock", name: "mock", type: "folder", method: "copy", source: join(home, "original"), dest: join(home, "copies"), drill: plan };
const state = { lastSuccess: iso(5, 7) };
const done = { at: iso(5), result: "ok" };

test("interval, midnight, no new backup, manual and legacy tests", () => {
  assert.equal(drillTime("23:15"), "01:15");
  assert.equal(drillDue(job, state, at(5, 8)), false);
  assert.equal(drillDue(job, state, at(5)), true);
  assert.equal(nextDrill(job, { ...state, drill: done }, at(12)), null);
  const newer = { lastSuccess: iso(6), drill: { at: iso(10), regular: done } };
  assert.equal(nextDrill(job, newer, at(11)), at(12));
  const old = { ...job, drill: { days: 7 } };
  assert.equal(drillDue(old, newer, at(11)), false);
  assert.equal(drillDue(old, newer, at(12, 1)), true);
});

test("weekdays and a single catch-up after several missed days", () => {
  const weekly = { ...job, drill: { ...plan, weekdays: [1, 3, 5] } };
  const newer = { lastSuccess: iso(6), drill: done };
  assert.equal(nextDrill(weekly, newer, at(6)), at(7));
  assert.equal(drillDue(weekly, newer, at(17)), true);
  newer.drill = { at: iso(17), result: "ok" };
  assert.equal(nextDrill(weekly, newer, at(17)), at(19));
  assert.equal(drillDue(weekly, newer, at(17)), false);
});

test("the next date follows the saved clock or the first eligible legacy backup", () => {
  const old = { ...job, enabled: true, days: 3, time: "04:00", drill: { days: 7 } };
  const previous = { drill: done };
  const now = at(6, 1);
  assert.equal(drillDate(old, previous, at(6, 4), now), at(15, 4));
  assert.equal(drillDate({ ...old, weekdays: [2, 5] }, previous, at(6, 4), now), at(13, 4));
  assert.equal(drillDate(old, {}, at(6, 4), now), at(6, 4));
  assert.equal(drillDate(old, previous, null, now), null);
  assert.equal(drillDate({ ...old, enabled: false }, previous, at(6, 4), now), null);
  assert.equal(drillDate({ ...old, drill: undefined }, previous, at(6, 4), now), null);
  const timed = { ...job, enabled: true };
  assert.equal(drillDate(timed, previous, null, now), at(12));
  assert.equal(drillDate(timed, previous, null, at(12, 10)), at(19));
  assert.equal(drillDate({ ...timed, drill: { ...plan, weekdays: [3, 5] } }, previous, null, now), at(7));
});

test("invalid times, weekdays and intervals are rejected, unchanged schedules keep their anchor", () => {
  const form = { drillTime: "09:00", drillRepeat: "days", drillDays: "7" };
  assert.equal(drillOf(form, job).from, plan.from);
  for (const bad of [{ drillTime: "24:00" }, { drillDays: 0 }, { drillDays: 366 }, { drillRepeat: "other" }]) assert.throws(() => drillOf({ ...form, ...bad }, job));
  for (const drillWeekdays of [[], [7], [null], [""]]) assert.throws(() => drillOf({ ...form, drillRepeat: "weekdays", drillWeekdays }, job));
});

test("a busy backup delays one queued test which reads the latest file after release", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at(19) });
  const { saveMarker, readDest } = require("../dist/lib/marker.js");
  await update((d) => { d.jobs.push(job); d.state.mock = state; });
  shared.active.add(job.id);
  try {
    for (let i = 0; i < 2; i++) scheduleDrills([job], { mock: state });
    await wait(20);
    assert.equal(drilling(), false);
    assert.equal(drillsLeft().length, 1);
    const marker = await readDest(job);
    for (const name of ["mock-20260105-070000", "mock-20260119-090000"]) {
      await mkdir(join(job.dest, name), { recursive: true });
      await writeFile(join(job.dest, name, "sample.txt"), "mock");
      marker.snapshots.push(name);
      await update((d) => addLog(d, job.id, { ok: true, at: iso(19), message: name }));
    }
    await saveMarker(job, marker);
  } finally {
    shared.active.delete(job.id);
  }
  for (let i = 0; i < 100 && (drillsLeft().length || drilling()); i++) await wait(50);
  const result = (await read()).state.mock.drill;
  assert.equal(result?.result, "ok", result?.message);
  assert.equal(result.file, "mock-20260119-090000");
  assert.equal(drillDue(job, (await read()).state.mock), false);
});
