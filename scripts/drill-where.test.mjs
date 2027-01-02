// After build: node --test scripts/drill-where.test.mjs
// Which store a restore test takes its backup file from: one where the file really lies, also when the log names others.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const home = await mkdtemp(join(import.meta.dirname, "fake-where-"));
after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
process.env.BACKUP_DATA_DIR = join(home, "data");
await mkdir(process.env.BACKUP_DATA_DIR);
const require = createRequire(import.meta.url);
const { update, read, addLog } = require("../dist/lib/store.js");
const { drillNow, drillReady, scheduleDrills, drillsLeft, drilling } = require("../dist/lib/drill.js");
const { readDrills } = require("../dist/lib/drill-log.js");
const { saveMarker } = require("../dist/lib/marker.js");

const OLD = "mock-20260105-070000", NEW = "mock-20260106-070000", LOST = "백업 파일이 저장 위치에 없음";
let nth = 0, job;
const when = (name) => new Date(Date.UTC(2026, 0, +name.slice(11, 13), 7)).toISOString();
const dest = (place) => (place === "first" ? job.dest : job.more.find((p) => p.id === place).dest);
const put = async (place, ...names) => { // lies there, and the list of that folder knows it
  const at = dest(place);
  for (const name of names) { await mkdir(join(at, name), { recursive: true }); await writeFile(join(at, name, "sample.txt"), "mock"); }
  await saveMarker({ ...job, dest: at, more: undefined }, { jobId: job.id, type: job.type, source: job.source, snapshots: names });
};
const made = (...names) => update((d) => { for (const name of names) addLog(d, job.id, { ok: true, at: when(name), message: name, names: { first: name, b: name, c: name } }); });
const over = async () => { for (let i = 0; i < 200 && (drillsLeft().length || drilling()); i++) await wait(25); return (await readDrills()).find((r) => r.job === job.id); };
const byTime = async () => { scheduleDrills([job], (await read()).state); return over(); };

beforeEach(async () => {
  const id = `mock${++nth}`, folder = (name) => join(home, id, name);
  job = { id, keep: 4, name: "mock", type: "folder", method: "copy", source: folder("original"), dest: folder("a"), more: [{ id: "b", dest: folder("b") }, { id: "c", dest: folder("c") }],
    drill: { days: 7, time: "00:00", from: new Date(Date.now() - 9 * 864e5).toISOString(), dir: folder("tests"), skipTested: false } };
  for (const name of ["a", "b", "c", "tests"]) await mkdir(folder(name), { recursive: true });
  await update((d) => { d.jobs.push(job); d.state[id] = { lastSuccess: when(NEW) }; });
});

test("the store that is taken by itself is one where the newest file lies", async () => {
  await made(OLD, NEW);
  await put("b", NEW);
  const ready = await drillReady(job.id, {});
  assert.equal(ready.problem, undefined);
  assert.equal(ready.place, "b");
  assert.deepEqual(ready.files[0].places, ["first", "b", "c"]);
  // With a file chosen, the other line still tells the right store.
  const chosen = await drillReady(job.id, { at: when(NEW), source: { place: "b", name: NEW } });
  assert.deepEqual([chosen.place, chosen.auto, chosen.problem], ["b", "b", undefined]);
});

test("what is pressed and what comes by itself take it from there too", async () => {
  await made(NEW);
  await put("b", NEW);
  await drillNow(job.id);
  const pressed = await over();
  assert.deepEqual([pressed.result, pressed.place, pressed.file], ["ok", "b", NEW]);
  const timed = await byTime();
  assert.notEqual(timed.id, pressed.id);
  assert.deepEqual([timed.result, timed.place], ["ok", "b"]);
});

test("of those where it lies, the one that was tested the longest ago", async () => {
  await made(NEW);
  await put("b", NEW);
  await put("c", NEW);
  const places = [];
  for (let i = 0; i < 3; i++) { await drillNow(job.id); places.push((await over()).place); }
  assert.deepEqual(places, ["b", "c", "b"]);
  assert.equal((await drillReady(job.id, {})).place, "c");
});

test("a file that somebody deleted by hand is not there, although the list of its folder names it", async () => {
  await made(NEW);
  await put("first", NEW);
  await put("c", NEW);
  await rm(join(job.dest, NEW), { recursive: true });
  assert.equal((await drillReady(job.id, {})).place, "c");
  assert.equal((await byTime()).place, "c");
});

test("a store that cannot be read is passed over, and told when the file lies nowhere else", async () => {
  await made(NEW);
  await writeFile(join(job.dest, "backup-dashboard.json"), "broken");
  assert.match((await drillReady(job.id, {})).problem, /JSON/);
  const failed = await byTime();
  assert.deepEqual([failed.result, failed.place], ["failed", "first"]);
  await put("c", NEW);
  assert.equal((await drillReady(job.id, {})).place, "c");
  await drillNow(job.id);
  assert.deepEqual([(await over()).result, (await over()).place], ["ok", "c"]);
});

test("a chosen store is never exchanged for another one, and a newest file that is gone not for an older one when it is pressed", async () => {
  await made(OLD, NEW);
  await put("b", OLD);
  const pick = { at: when(OLD), source: { place: "c", name: OLD } };
  assert.equal((await drillReady(job.id, pick)).problem, LOST);
  await drillNow(job.id, pick);
  const chosen = await over();
  assert.deepEqual([chosen.result, chosen.place, chosen.message], ["failed", "c", LOST]);
  assert.equal((await drillReady(job.id, {})).problem, LOST);
  await drillNow(job.id);
  assert.deepEqual([(await over()).result, (await over()).file], ["failed", NEW]);
  const timed = await byTime(); // by itself the older one, as before
  assert.deepEqual([timed.result, timed.place, timed.file], ["ok", "b", OLD]);
});
