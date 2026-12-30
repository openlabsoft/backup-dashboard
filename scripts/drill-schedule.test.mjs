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
const { drillNow, stopDrill, migrateDrills, drillDue, scheduleDrills, drillsLeft, drilling } = require("../dist/lib/drill.js");
const { nextDrill } = require("../dist/lib/schedule.js");
const { drillOf } = require("../dist/lib/validate.js");
const { drillTime } = require("../dist/lib/limits.js");
const at = (day, hour = 9) => +new Date(2026, 0, day, hour);
const iso = (...args) => new Date(at(...args)).toISOString();
const plan = { days: 7, time: "09:00", from: iso(5, 8), dir: join(home, "tests") };
const job = { id: "mock", keep: 4, name: "mock", type: "folder", method: "copy", source: join(home, "original"), dest: join(home, "copies"), drill: plan };
const state = { lastSuccess: iso(5, 7) };
const done = { at: iso(5), result: "ok" };

test("interval, midnight, repeated files, manual tests and failures", () => {
  assert.equal(drillTime("23:15"), "01:15");
  assert.equal(drillDue(job, state, at(5, 8)), false);
  assert.equal(drillDue(job, state, at(5)), true);
  assert.equal(nextDrill(job, { ...state, drill: done }), at(12));
  assert.equal(drillDue(job, { ...state, drill: done }, at(12)), true);
  assert.equal(nextDrill(job, { drill: { at: iso(10), regular: done } }), at(12));
  const failed = { lastSuccess: iso(6), drill: { at: iso(5), result: "failed" } };
  assert.equal(drillDue(job, failed, at(6)), false);
  assert.equal(nextDrill(job, failed), at(12));
  assert.equal(nextDrill(job, { drill: { at: iso(13), result: "skipped" } }), at(19));
  assert.equal(nextDrill({ ...job, drill: undefined }, state), null);
});

test("weekdays and a single catch-up after several missed days", () => {
  const weekly = { ...job, drill: { ...plan, weekdays: [1, 3, 5] } };
  assert.equal(nextDrill(weekly, { drill: done }), at(7));
  assert.equal(drillDue(weekly, { drill: done }, at(17)), true);
  const woke = { drill: { at: iso(17), result: "ok" } };
  assert.equal(nextDrill(weekly, woke), at(19));
  assert.equal(drillDue(weekly, woke, at(17)), false);
});

test("migration keeps the interval and pins future, overdue and never-tested first dates once", async () => {
  const old = { ...job, time: "23:00", drill: { days: 7, dir: plan.dir } };
  await update((d) => {
    for (const id of ["future", "past", "first"]) d.jobs.push({ ...old, id });
    d.state.future = { drill: { at: iso(5), result: "failed" } };
    d.state.past = { drill: { at: iso(1), result: "ok" } };
  });
  await migrateDrills(at(10, 12));
  await migrateDrills(at(15));
  const data = await read();
  for (const saved of data.jobs) {
    assert.equal(saved.drill.time, "01:00");
    assert.equal(saved.drill.days, 7);
    assert.equal(nextDrill(saved, data.state[saved.id]), at(saved.id === "future" ? 12 : 11, 1));
  }
});

test("invalid times, weekdays and intervals are rejected, unchanged schedules keep their anchor", () => {
  const form = { drillTime: "09:00", drillRepeat: "days", drillDays: "7" };
  assert.equal(drillOf(form, job).from, plan.from);
  for (const bad of [{ drillTime: "24:00" }, { drillDays: 0 }, { drillDays: 366 }, { drillRepeat: "other" }]) assert.throws(() => drillOf({ ...form, ...bad }, job));
  for (const drillWeekdays of [[], [7], [null], [""]]) assert.throws(() => drillOf({ ...form, drillRepeat: "weekdays", drillWeekdays }, job));
});

test("skip defaults on per card and a change preserves the calendar", () => {
  const form = { drillTime: plan.time, drillDays: "7", drillRepeat: "days" };
  assert.equal(drillOf(form, job).skipTested, true);
  const changed = { ...job, drill: drillOf({ ...form, drillSkipTested: "no" }, job) };
  assert.equal(changed.drill.from, plan.from);
  assert.equal(drillOf(form, changed).skipTested, false);
  assert.equal(drillOf({ ...form, drillSkipTested: true }, changed).skipTested, true);
  assert.equal(drillOf(form, job).skipTested, true);
  assert.throws(() => drillOf({ ...form, drillSkipTested: "invalid" }, job));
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
  t.mock.timers.setTime(at(26));
  const again = await read();
  scheduleDrills([job], again.state);
  for (let i = 0; i < 100 && (drillsLeft().length || drilling()); i++) await wait(50);
  const repeated = (await read()).state.mock.drill;
  assert.equal(repeated.at, iso(26));
  assert.equal(repeated.result, "skipped");
  assert.equal(repeated.message, "이미 테스트한 파일");
  assert.equal(nextDrill(job, { drill: repeated }), at(33));
  const { readDrills, addDrill } = require("../dist/lib/drill-log.js");
  const records = async () => (await readDrills()).filter((r) => r.job === job.id);
  assert.equal((await records()).length, 2);
  const finish = async () => {
    for (let i = 0; i < 100 && (drillsLeft().length || drilling()); i++) await wait(50);
    return (await records())[0];
  };
  const run = async (day) => {
    t.mock.timers.setTime(at(day));
    const data = await read();
    scheduleDrills(data.jobs.filter((j) => j.id === job.id), data.state);
    return finish();
  };
  assert.equal((await run(33)).message, "이미 테스트한 파일");
  t.mock.timers.setTime(at(34));
  await drillNow(job.id);
  assert.equal((await finish()).result, "ok");
  assert.equal(nextDrill(job, (await read()).state.mock), at(40));
  assert.equal((await run(40)).result, "skipped");
  const setSkip = (skip) => update((d) => {
    const card = d.jobs.find((j) => j.id === job.id);
    card.drill = drillOf({ drillDays: "7", drillTime: plan.time, drillRepeat: "days", drillDir: plan.dir, drillSkipTested: skip }, card);
  });
  await setSkip("no");
  assert.equal((await run(47)).result, "ok");
  assert.equal((await run(54)).result, "ok");
  await setSkip("yes");
  assert.equal((await run(61)).message, "이미 테스트한 파일");
  for (const [day, outcome] of [[68, "failed"], [75, "stopped"]]) {
    await addDrill({ ...(await records())[0], id: "mock-" + outcome, at: iso(day - 1), result: outcome, message: outcome });
    const retry = await run(day);
    assert.equal(retry.result, "ok");
    assert.equal(retry.file, result.file);
  }
  shared.changed = () => { if (drilling()) void stopDrill(job.id, "직접 중단"); };
  try {
    assert.equal((await run(82)).result, "stopped");
  } finally {
    shared.changed = undefined;
  }
  const data = await read();
  const saved = data.jobs.find((j) => j.id === job.id);
  assert.equal(nextDrill(saved, data.state.mock), at(89));
});

test("no backup file consumes the slot without creating a backup state", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at(5) });
  const empty = { ...job, id: "empty", drill: { ...plan, weekdays: [1, 3] } };
  await update((d) => d.jobs.push(empty));
  scheduleDrills([empty], {});
  for (let i = 0; i < 100 && (drillsLeft().length || drilling()); i++) await wait(50);
  const { readDrills } = require("../dist/lib/drill-log.js");
  const [record] = (await readDrills()).filter((r) => r.job === empty.id);
  assert.equal(record.result, "skipped");
  const data = await read();
  assert.equal(data.state.empty, undefined);
  assert.equal(nextDrill(data.jobs.find((j) => j.id === empty.id)), at(7));
});
