// Run after build. Only made-up folders and backups of its own. A restore may never lose what was there before, whatever goes wrong.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, watch } from "node:fs";
import { copyFile, mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { player } from "./play.mjs";

const home = process.cwd(), root = await mkdtemp(join(import.meta.dirname, "fake-restore-")), at = (...names) => join(root, ...names);
after(async () => { process.chdir(home); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
Object.assign(process.env, { BACKUP_DATA_DIR: at("data"), BACKUP_QUIET_MS: "0", PORT: "3999" });
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);

// A service that is only played.
const service = { state: "RUNNING", did: [], bad: false };
player(require, "../dist/lib")("gitea", {
  serviceState: async () => service.state,
  stopService: async () => { service.did.push("stop"); service.state = "STOPPED"; },
  startService: async () => { service.did.push("start"); if (service.bad && (await readFile(at("live", "serve", "a.txt"), "utf8")) === "first") throw new Error("서비스가 켜지지 않음"); service.state = "RUNNING"; } });

const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", prefix: id, source: at("live", id), tempDir: at("temp"), address: "", program: "", dest: at("places", id), days: 1, keep: 3, time: "02:00", retryMinutes: 10, enabled: false, ...more });
const all = [card("plain", { keep: 1 }), card("copy", { method: "copy" }), card("fails"), card("two", { placeId: "one", more: [{ id: "second", dest: at("places", "second") }] }), card("apart", { keep: 2, chain: { days: 7 } }), card("apartcopy", { method: "copy", keep: 2 }), card("used"), card("alone"), card("turned"), card("whole"), card("again"), card("halt"), card("away"), card("else"), card("lost"), card("named"), card("cut"), card("broken"), card("serve", { service: "made-up" }),
  card("tea", { type: "gitea" }), card("over", { source: at("places") }), card("sync", { method: "sync" })];
for (const dir of ["data", "program", ...all.map(({ id }) => `live/${id}`)]) await mkdir(at(...dir.split("/")), { recursive: true });
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, jobs: all, depots: [{ id: "shared-1", name: "S", dest: at("depots", "s") }, { id: "copies-1", name: "C", dest: at("depots", "c"), copy: true }] }));
require("../dist/server/jobs.controller.js");
process.chdir(at("program"));
const { read, readHistory, shared, update } = lib("store"), { start } = lib("engine"), { restoreNow, restoreGo, stopRestore, restoreView, tidyRestores, restoring } = lib("restore"), { restoreReady } = lib("restore-unpack"), { holdersOf } = lib("restore-hold"), { markRestore, clearRestores } = lib("restore-log"), { lookAt } = lib("file-marks"), { putsOf, whyNotPut } = lib("restore-place"), { FIRST_PLACE } = lib("places"), { isPre } = lib("pre"), { kept: keptFiles, drillReady, drillNow } = lib("drill"), { readDrills } = lib("drill-log"), { drilling } = lib("drill"), { choose } = lib("archive-plan"), { isOver } = lib("odd"), { checkPrefix } = lib("validate");

const back = async (id) => {
  assert.ok(await start(id));
  while (shared.active.has(id)) await wait(20);
  const [last] = await readHistory(id);
  assert.ok(last.ok, last.message);
  await wait(1050); // the names tell the seconds
  return last;
};
const put = async (id, name, text) => { const to = at("live", id, name); await mkdir(join(to, ".."), { recursive: true }); await writeFile(to, text); };
const zips = async (id) => (await readdir(at("places", id))).filter((name) => name.endsWith(".zip"));
const text = (...names) => readFile(at(...names), "utf8");
const now = async () => (await restoreView()).now;
const asked = async () => { for (let i = 0; i < 1500; i++) { const its = await now(); if (!its) assert.fail((await restoreView()).records[0].message); if (its.asks) return its; await wait(20); } assert.fail("never ready"); };
const ended = async () => { for (let i = 0; i < 1500; i++) { if (!(await now())) return (await restoreView()).records[0]; await wait(20); } assert.fail("never over"); };
const around = async () => (await readdir(at("live"))).sort();
const nothingLeft = async (id) => assert.deepEqual((await around()).filter((name) => name.startsWith(`${id}_`)), []);
const stand = async (id) => { await put(id, "a.txt", "first"); await put(id, "sub/깊은 폴더/b.txt", "first"); await back(id); await put(id, "a.txt", "second"); await put(id, "new.txt", "second"); };
const icacls = (dir) => execFileSync("icacls", [dir], { encoding: "latin1" }).split(/\r?\n/).filter((line) => line.includes(":(")).map((line) => line.trim().split(" ").at(-1)).sort();

test("it comes back, what was there is backed up and stays beside it", async () => {
  await put("plain", "old.txt", "x");
  const old = new Date("2020-02-03T04:05:06Z");
  await utimes(at("live", "plain", "old.txt"), old, old);
  await stand("plain");
  const windows = process.platform === "win32";
  if (windows) { execFileSync("icacls", [at("live", "plain"), "/grant", "*S-1-5-32-546:(OI)(CI)R"]); execFileSync("icacls", [at("live", "plain", "sub"), "/inheritance:d"]); execFileSync("icacls", [at("live", "plain", "sub"), "/grant", "*S-1-5-7:R"]); }
  const rights = windows && [icacls(at("live", "plain")), icacls(at("live", "plain", "sub"))];
  const ready = await restoreReady("plain");
  assert.equal(ready.problem, undefined);
  assert.ok(ready.there && ready.exact && ready.need && ready.free > ready.need);
  const [kept] = await zips("plain");
  await restoreNow("plain", ready.files[0].at);
  await assert.rejects(restoreNow("copy"), /다른 백업 복원 중/);
  const its = await asked();
  assert.equal(await text("live", "plain", "a.txt"), "second"); // nothing was changed yet
  assert.match(its.puts[0].old, /plain_before-restore_\d{8}-\d{6}$/);
  assert.ok(its.saved && (await zips("plain")).includes(its.saved)); // backed up before anything else
  await restoreGo("plain");
  const r = await ended();
  assert.equal(r.result, "ok", r.message);
  assert.deepEqual([await text("live", "plain", "a.txt"), await text("live", "plain", "sub", "깊은 폴더", "b.txt"), existsSync(at("live", "plain", "new.txt"))], ["first", "first", false]);
  assert.ok(Math.abs((await stat(at("live", "plain", "old.txt"))).mtimeMs - old) < 3000);
  assert.equal(await readFile(join(r.puts[0].old, "new.txt"), "utf8"), "second");
  assert.ok(r.puts[0].bytes > 0);
  if (rights) { assert.ok(rights[1].length > 1); assert.deepEqual([icacls(at("live", "plain")), icacls(at("live", "plain", "sub"))], rights); }
  assert.equal((await around()).filter((name) => name.startsWith("plain")).length, 2); // the new one and the old one, no working folder
  // One is kept, and there are two: neither the one that was restored nor the new one went away.
  const names = await zips("plain"), data = await read(), marks = Object.fromEntries(names.map((name) => [name, lookAt(data, { job: "plain", place: FIRST_PLACE, name })]));
  assert.ok(names.includes(kept) && names.includes(r.saved) && r.saved !== kept, names.join());
  assert.deepEqual([marks[r.saved].lock, marks[r.saved].note, !!marks[kept].lock], [true, "복원 전 백업", false]);
  assert.deepEqual(r.steps.map((s) => s.id), ["save", "find", "fetch", "test", "put"]);
  assert.ok(!shared.active.has("plain"));
});

// keep: 2 in both. One of them makes zips with only what changed, the other one folders.
for (const id of ["apart", "apartcopy"]) test(`the backup before a restore is none of the others (${id})`, async () => {
  const lies = async () => (await readdir(at("places", id))).filter((name) => /\d{6}(\.zip)?$/.test(name)), again = async (text) => { await put(id, "a.txt", text); return back(id); };
  await put(id, "big.txt", randomBytes(9000).toString("hex"));
  await again("first");
  await again("second");
  await put(id, "a.txt", "third");
  const ordinary = await lies(), was = (await read()).state[id], plans = JSON.stringify((await read()).jobs.find((j) => j.id === id));
  await restoreNow(id);
  const { saved, file } = await asked();
  assert.ok(isPre(saved), saved);
  await stopRestore(id, "직접 중단");
  await ended();
  assert.deepEqual((await lies()).filter((name) => !isPre(name)), ordinary); // nothing older went
  const data = await read(), now = data.state[id], log = await readHistory(id);
  for (const key of ["status", "message", "startedAt", "finishedAt", "lastSuccess", "lastSuccessStart", "size", "same"]) assert.deepEqual(now[key], was[key], key);
  assert.equal(JSON.stringify(data.jobs.find((j) => j.id === id)), plans);
  assert.ok(isPre(log[0].message.split(" ")[0]) && log[0].ok);
  // It is the newest file, but is never the one that is taken unasked.
  const ready = await restoreReady(id), { files } = await keptFiles(data.jobs.find((j) => j.id === id), {});
  assert.equal(files.at(-1).name, saved);
  assert.equal(ready.file, log[1].at);
  assert.equal((await drillReady(id, {})).file, log[1].at);
  assert.equal((await restoreReady(id, log[0].at)).file, log[0].at); // by hand it can be
  assert.notEqual(file, saved);
  assert.ok(!isPre(choose({ every: "week", keep: 1, since: "2020-01-01T00:00:00Z" }, "", log)?.entry.message.split(" ")[0]));
  // An unlocked one is still not counted and stays; the original as it is now is no backup that is there already.
  await update((d) => { d.marks = d.marks.filter((one) => one.job !== id); });
  await back(id);
  const last = await lies();
  assert.ok(last.includes(saved));
  assert.ok(last.filter((name) => !isPre(name)).length >= 2, last.join());
  await again("fourth"); await again("fifth");
  assert.ok((await lies()).includes(saved));
  if (id === "apartcopy") { assert.equal((await lies()).filter((name) => !isPre(name)).length, 2); assert.equal(await text("places", id, saved, "a.txt"), "third"); }
});

test("its name and its count", async () => {
  assert.ok(isPre("a.pre-restore-20270102-030405.zip") && isPre("a.pre-restore-20270102-030405") && isPre("a.pre-restore-20270102-030405.zip.age.001"));
  assert.ok(!isPre("pre-restore-20270102-030405.zip") && !isPre("a-20270102-030405.zip") && !isPre("a.pre-restore") && !isPre(undefined));
  assert.throws(() => checkPrefix("game.pre-restore", []), /사용 불가/);
  assert.ok(isOver({ marks: [{ job: "x", place: "one", name: "a.pre-restore-20270102-030405.zip", note: "n" }] }, "x"));
});

test("a folder backup, to a place that is gone, without a backup before", async () => {
  await stand("copy");
  await rm(at("live", "copy"), { recursive: true });
  await restoreNow("copy");
  const its = await asked();
  assert.equal(its.puts[0].old, undefined);
  await restoreGo("copy");
  const r = await ended();
  assert.equal(r.result, "ok", r.message);
  assert.equal(await text("live", "copy", "a.txt"), "first");
  assert.equal(r.steps.find((s) => s.id === "save").result, "none");
  await nothingLeft("copy");
});

test("from the place that is chosen, and from no other one", async () => {
  await stand("two");
  const [{ at: when, places }] = (await restoreReady("two")).files;
  assert.deepEqual(places, ["one", "second"]);
  assert.equal((await restoreReady("two", when, "second")).place, "second");
  await assert.rejects(restoreNow("two", when, "third"), /백업 파일 없음/);
  for (const name of await readdir(at("places", "second"))) if (name.endsWith(".zip")) await rm(at("places", "second", name));
  await restoreNow("two", when, "second");
  assert.equal((await ended()).result, "failed");
  await restoreNow("two", when, "one");
  assert.equal((await asked()).where, at("places", "two"));
  await stopRestore("two", "직접 중단");
  assert.equal(await text("live", "two", "a.txt"), "second");
});

test("when the backup before fails nothing is restored, and it can be done without", async () => {
  await stand("fails");
  await writeFile(at("file"), "");
  await update((d) => { d.jobs.find((j) => j.id === "fails").tempDir = at("file", "temp"); });
  await restoreNow("fails");
  const no = await ended();
  assert.equal(no.result, "failed");
  assert.match(no.message, /현재 데이터 백업 실패\. 복원하지 않음/);
  assert.deepEqual(no.steps.map((s) => s.id), ["save"]); // it ended there
  await nothingLeft("fails");
  assert.equal(await text("live", "fails", "a.txt"), "second");
  const [name] = await zips("fails");
  assert.ok(!lookAt(await read(), { job: "fails", place: FIRST_PLACE, name }).lock);
  await restoreNow("fails", undefined, undefined, false);
  await asked();
  await restoreGo("fails");
  const r = await ended();
  assert.equal(r.result, "ok", r.message);
  assert.equal(await text("live", "fails", "a.txt"), "first");
});

test("a folder that is in use stays as it is, and it can be tried again", { skip: process.platform !== "win32" }, async () => {
  await stand("used");
  await restoreNow("used", undefined, undefined, false);
  await asked();
  const holder = spawn(process.execPath, ["-e", "process.stdin.on('data', () => process.exit())"], { cwd: at("live", "used", "sub"), stdio: ["pipe", "ignore", "ignore"] });
  await wait(700);
  const free = { at: at("live", "plain"), state: "free", by: [] }, [held, other] = await holdersOf([at("live", "used"), at("live", "plain"), at("live", "not there")]);
  assert.deepEqual([held.state, held.by.map(({ pid, program, at: its }) => [pid, program, its])], ["used", [[holder.pid, "node.exe", at("live", "used", "sub")]]]);
  assert.deepEqual(other, free);
  await restoreGo("used");
  const its = await asked();
  assert.match(its.said, /사용 중.*Node/); // told by its name, and before the service would have been stopped
  assert.equal(await text("live", "used", "a.txt"), "second");
  const gone = new Promise((done) => holder.on("exit", done));
  holder.stdin.write("x");
  await gone;
  await restoreGo("used");
  assert.equal((await ended()).result, "ok");
  assert.equal(await text("live", "used", "a.txt"), "first");
});

// A file that others may read, write and delete is in the way as well. A program that only runs from there is not.
test("which programs use a folder", { skip: process.platform !== "win32" }, async () => {
  const dir = at("live", "holding"), deep = join(dir, "가 [1]", "b"), ping = join(dir, "ping.exe");
  await mkdir(deep, { recursive: true });
  for (let i = 0; i < 200; i++) await writeFile(join(deep, `${i}.txt`), "x");
  await copyFile(join(process.env.SystemRoot, "System32", "PING.EXE"), ping);
  const look = async () => (await holdersOf([dir]))[0], runs = spawn(ping, ["-n", "60", "127.0.0.1"], { cwd: root, stdio: "ignore", windowsHide: true });
  await wait(500);
  assert.deepEqual(await look(), { at: dir, state: "free", by: [] });
  const file = await open(join(deep, "150.txt"), "r+");
  const { state, by } = await look();
  assert.deepEqual([state, by.map(({ pid, at }) => [pid, at])], ["used", [[process.pid, join(deep, "150.txt")]]]);
  await file.close();
  const own = watch(dir), below = watch(deep); // as a window that shows the folder. Of the folder itself it does no harm
  assert.deepEqual((await look()).by.map(({ at }) => at), [deep]);
  below.close();
  await wait(300);
  assert.equal((await look()).state, "free");
  own.close();
  const gone = new Promise((done) => runs.on("exit", done));
  runs.kill();
  await gone;
  await rm(dir, { recursive: true });
});

test("stopped before the yes, and cut off in the middle", async () => {
  await stand("halt");
  await restoreNow("halt");
  assert.ok(restoring("halt"));
  await asked();
  assert.ok(!restoring("halt"));
  await stopRestore("halt", "직접 중단");
  const r = (await restoreView()).records[0];
  assert.deepEqual([r.result, r.message, await text("live", "halt", "a.txt")], ["stopped", "직접 중단", "second"]);
  await nothingLeft("halt");

  await stand("cut");
  const record = { ...r, id: "cut-1", job: "cut", name: "cut", steps: [{ id: "put", at: r.at, ms: 0, result: "ok" }] }, work = at("live", "cut_복원중_0123abcd"), old = at("live", "cut_복원전_x");
  const half = async () => { await mkdir(join(work, "files"), { recursive: true }); await writeFile(join(work, "files", "a.txt"), "first"); await markRestore({ record, work, puts: [{ at: at("live", "cut"), from: join(work, "files"), old }], putting: true }); await rename(at("live", "cut"), old); };
  const result = async () => (await restoreView()).records.find(({ id }) => id === record.id).result;
  await half(); // the old one is away, the new one not there yet
  await tidyRestores();
  assert.deepEqual([await text("live", "cut", "a.txt"), await result()], ["second", "stopped"]);
  await nothingLeft("cut");
  record.id = "cut-2";
  await half();
  await rename(join(work, "files"), at("live", "cut")); // all in place, only not written down
  await tidyRestores();
  assert.deepEqual([await text("live", "cut", "a.txt"), await readFile(join(old, "a.txt"), "utf8"), await result(), existsSync(work)], ["first", "second", "ok", false]);
});

// Nothing runs on by itself: each part is asked for.
const rests = async () => { for (let i = 0; i < 1500; i++) { const its = await now(); if (!its) assert.fail((await restoreView()).records[0].message); if (its.asks || its.rests) return its; await wait(20); } assert.fail("never at rest"); };
const part = (id, which, when) => restoreNow(id, when, undefined, true, which);
const did = (its) => its.steps.map((s) => `${s.id} ${s.result}`);
test("each part alone, and the last one only after both", async () => {
  await stand("alone");
  await part("alone", "save");
  let its = await rests();
  assert.ok(its.rests && !its.asks && isPre(its.saved));
  assert.deepEqual(did(its), ["save ok"]);
  await nothingLeft("alone"); // nothing was unpacked
  assert.equal(its.works, undefined);
  assert.ok(!restoring("alone"));
  await assert.rejects(restoreGo("alone"), /복원 테스트 먼저/);
  const first = its.saved;
  await wait(1050);
  await part("alone", "unpack", its.pick.at);
  its = await rests();
  assert.ok(its.asks && its.saved === first);
  assert.deepEqual(did(its), ["save ok", "find ok", "fetch none", "test ok"]);
  await part("alone", "unpack"); // once more: what was unpacked before is gone
  its = await rests();
  assert.deepEqual(did(its), ["save ok", "find ok", "fetch none", "test ok"]);
  assert.deepEqual((await around()).filter((name) => name.startsWith("alone_restoring")).map((name) => at("live", name)), its.works);
  await restoreGo("alone");
  const r = await ended();
  assert.equal(r.result, "ok", r.message);
  assert.deepEqual([r.saved, await text("live", "alone", "a.txt"), await readFile(join(r.puts[0].old, "a.txt"), "utf8")], [first, "first", "second"]);
});

test("the test first, a backup that fails does not lose it", async () => {
  await stand("turned");
  await part("turned", "unpack");
  const { pick } = await rests();
  await assert.rejects(restoreGo("turned"), /현재 데이터 백업 먼저/);
  const temp = (to) => update((d) => { d.jobs.find((j) => j.id === "turned").tempDir = to; });
  await temp(at("file", "temp"));
  await part("turned", "save");
  let its = await rests();
  assert.ok(its.asks);
  assert.match(its.said, /현재 데이터 백업 실패/);
  assert.equal(did(its).at(-1), "save failed");
  await assert.rejects(restoreGo("turned"), /현재 데이터 백업 먼저/);
  await assert.rejects(restoreGo("turned", false), /현재 데이터 백업 먼저/); // one that failed is not passed over
  await temp(at("temp"));
  await part("turned", "save");
  its = await rests();
  assert.deepEqual([its.said, did(its).at(-1), did(its).filter((s) => s.startsWith("save")).length], [undefined, "save ok", 1]);
  // Another card: what rests is given up.
  await part("alone", "unpack");
  assert.equal((await now()).job, "alone");
  assert.equal((await restoreView()).records.find((r) => r.job === "turned").result, "stopped");
  await nothingLeft("turned");
  await rests();
  await stopRestore("alone", "직접 중단");
  // Skipped only when it is said so.
  await part("turned", "unpack", pick.at);
  assert.ok(!did(await rests()).some((s) => s.startsWith("save"))); // given up with the other one
  await restoreGo("turned", false);
  const r = await ended();
  assert.deepEqual([r.result, r.steps.find((s) => s.id === "save").result], ["ok", "none"]);
});

// As the page does it: the test is one of the restore tests, and one yes does all the rest.
const tested = async (id, file, place) => {
  const last = (await readDrills())[0]?.id;
  await drillNow(id, { at: file.at, source: { place, name: file.names?.[place] ?? file.name } });
  for (let i = 0; i < 1500; i++) { const [r] = await readDrills(); if (r && r.id !== last && !drilling()) return r; await wait(20); }
  assert.fail("no test");
};
test("a restore test counts, and then it is unpacked, checked and put in place at once", async () => {
  await put("whole", "a-first.bin", randomBytes(5000));
  await stand("whole");
  await back("whole"); // a newer one, which is not tested
  const { files: [other, file], place } = await restoreReady("whole"), go = (save, one = file) => restoreGo("whole", save, one.at, place);
  await assert.rejects(go(false), /복원 테스트 먼저/);
  const t = await tested("whole", file, place);
  assert.deepEqual([t.result, t.file, t.place], ["ok", file.name, place]);
  assert.ok((await restoreView()).tests.some(({ id }) => id === t.id));
  await nothingLeft("whole"); // not beside the original
  assert.ok(!existsSync(join(t.dir, "restore-drill-whole"))); // and nothing in the folder for tests
  await assert.rejects(go(false, other), /복원 테스트 먼저/);
  await assert.rejects(go(true), /현재 데이터 백업 먼저/);
  assert.equal(await now(), null);
  await restoreNow("whole", file.at, place, true, "save");
  const { saved } = await rests();
  // It went bad after its test: that is seen before anything is changed.
  const zip = at("places", "whole", file.name), good = await readFile(zip), bad = Buffer.from(good);
  bad.fill(7, 30, 300);
  await writeFile(zip, bad);
  await go(true);
  let r = await ended();
  assert.deepEqual([r.result, r.saved, await text("live", "whole", "a.txt")], ["failed", saved, "second"]);
  await nothingLeft("whole");
  await writeFile(zip, good);
  // One that is in use is not even unpacked.
  const holder = process.platform === "win32" && spawn(process.execPath, ["-e", "process.stdin.on('data', () => process.exit())"], { cwd: at("live", "whole", "sub"), stdio: ["pipe", "ignore", "ignore"] });
  if (holder) {
    await wait(700);
    await assert.rejects(go(true), /사용 중.*Node/);
    await nothingLeft("whole");
    const gone = new Promise((done) => holder.on("exit", done));
    holder.stdin.write("x");
    await gone;
  }
  await go(true);
  r = await ended();
  assert.equal(r.result, "ok", r.message);
  assert.deepEqual(r.steps.map((s) => s.id), ["save", "tried", "find", "fetch", "test", "put"]);
  assert.deepEqual([r.saved, r.how, await text("live", "whole", "a.txt"), await readFile(join(r.puts[0].old, "a.txt"), "utf8")], [saved, undefined, "first", "second"]);
  // Without a backup of what is there now, when that was said.
  await put("whole", "a.txt", "third");
  await go(false);
  r = await ended();
  assert.deepEqual([r.result, r.steps[0].result, await text("live", "whole", "a.txt")], ["ok", "none", "first"]);
  // A later test that failed counts more than the one before.
  await writeFile(zip, bad);
  assert.equal((await tested("whole", file, place)).result, "failed");
  await assert.rejects(go(false), /복원 테스트 먼저/);
});

test("a test that fails leaves the backup of now good for the next try", async () => {
  await stand("again");
  const [name] = await zips("again"), zip = at("places", "again", name);
  await part("again", "save");
  const { saved } = await rests();
  await rename(zip, zip + "x");
  await part("again", "unpack");
  assert.equal((await ended()).result, "failed");
  await nothingLeft("again");
  await rename(zip + "x", zip);
  await part("again", "unpack");
  const its = await rests();
  assert.ok(its.asks && its.saved === saved);
  await restoreGo("again");
  assert.equal((await ended()).result, "ok");
});

test("a broken backup changes nothing", async () => {
  await put("broken", "a-first.bin", randomBytes(5000));
  await stand("broken");
  const [name] = await zips("broken"), zip = at("places", "broken", name), data = await readFile(zip);
  data.fill(7, 30, 300);
  await writeFile(zip, data);
  await restoreNow("broken", undefined, undefined, false);
  assert.equal((await ended()).result, "failed");
  assert.equal(await text("live", "broken", "a.txt"), "second");
  await nothingLeft("broken");
});

test("the service is off meanwhile, and when it does not start all is as before", async () => {
  await stand("serve");
  service.bad = true;
  const go = async () => { service.did = []; await restoreNow("serve", undefined, undefined, false); await asked(); await restoreGo("serve"); return ended(); };
  let r = await go();
  assert.equal(r.result, "failed");
  assert.match(r.message, /켜지지 않음/);
  assert.deepEqual([await text("live", "serve", "a.txt"), service.state], ["second", "RUNNING"]);
  await nothingLeft("serve");
  service.bad = false;
  r = await go();
  assert.equal(r.result, "ok", r.message);
  assert.deepEqual([service.did, service.state, (await read()).state.serve.stoppedService], [["stop", "start"], "RUNNING", undefined]);
  assert.equal(await text("live", "serve", "a.txt"), "first");
});

test("what cannot be restored says why", async () => {
  for (const [id, why] of [["tea", /Gitea 설정 파일|백업 파일 없음/], ["sync", /동기화/], ["over", /백업 파일 없음/], ["nobody", /없는 백업/]]) await assert.rejects(restoreNow(id), why);
  shared.active.add("plain");
  await assert.rejects(restoreNow("plain"), /백업 중/);
  shared.active.delete("plain");
  await assert.rejects(restoreGo("plain"), /확인할 복원 없음/);
  const over = (await read()).jobs.find((j) => j.id === "over");
  assert.match(await whyNotPut(over, over.source), /겹쳐/);
  assert.match(await whyNotPut(over, at("data")), /불가/);
  // One SVN repository lies in its backup under its own name.
  const repo = at("unpacked", "game");
  await mkdir(join(repo, "db"), { recursive: true }); await writeFile(join(repo, "format"), "5"); await writeFile(join(repo, "db", "format"), "8");
  assert.equal((await putsOf({ type: "svn", source: at("svn", "game") }, at("unpacked")))[0].from, repo);
  assert.equal((await putsOf({ type: "svn", source: at("svn") }, at("unpacked")))[0].from, at("unpacked"));
});

test("records can be taken away", async () => {
  const { records } = await restoreView(), mine = records.filter(({ job }) => job === "plain").length;
  assert.ok(records.length >= 9 && mine);
  await clearRestores({ card: "plain", result: "", until: Date.now() });
  assert.equal((await restoreView()).records.length, records.length - mine);
});

test("the backup of now goes to the place that was chosen for it, and only there", async () => {
  const { setPrePlace } = lib("pre-place"), { list } = lib("job-list"), { parseJob, placeForm } = lib("validate"), { formOf } = lib("job-form");
  const job = async () => (await read()).jobs.find((j) => j.id === "away"), before = structuredClone(await job());
  await mkdir(at("depots", "s"), { recursive: true }); await mkdir(at("depots", "c"), { recursive: true });
  await stand("away");
  const ordinary = await zips("away");
  const { titleOf, isMany, FIRST_PLACE } = lib("places"), { steps, needsTemp } = lib("steps"), calm = async () => { const its = await job(); return [titleOf(its, FIRST_PLACE), isMany(its), needsTemp(its), steps(its)]; }, alone = await calm(), said = (await readHistory("away")).find((e) => e.ok && !isPre(e.message)).message.replace(/\d{8}-\d{6}/g, "");
  assert.equal(alone[0], "최종 저장 위치");
  for (const [body, why] of [[{ kind: "own", storage: "folder", dest: at("live", "away", "in") }, /원본 폴더/], [{ kind: "own", storage: "folder", dest: at("live") }, /원본 폴더/], [{ kind: "own", storage: "folder", dest: at("places", "plain") }, /이미 쓰는 저장 위치/],
    [{ kind: "own", storage: "folder", dest: "" }, /모두 필요/], [{ kind: "own", storage: "folder", dest: "C:\\" }, /./], [{ kind: "depot", depot: "copies-1" }, /저장소 선택/], [{ kind: "copy", depot: "none" }, /저장소 선택/], [{ kind: "odd" }, /저장 위치 선택/]]) await assert.rejects(setPrePlace("away", body), why, JSON.stringify(body));
  assert.deepEqual(await job(), before); // refused: nothing changed
  const saves = async (body) => {
    await setPrePlace("away", body);
    await wait(1050);
    const its = await job(), place = its.more.find((p) => p.id === its.preTo.place);
    assert.deepEqual([place.placeOff, place.aside, its.preTo.of, titleOf(its, place.id)], [true, true, body.kind, "복원 전 백업 위치"]);
    assert.deepEqual(await calm(), alone); // the card's own place is called as before, and its backups run as before
    await part("away", "save");
    const { saved } = await rests(), [last] = await readHistory("away");
    assert.ok(isPre(saved));
    assert.deepEqual(Object.keys(last.names), [place.id]);
    assert.ok((await readdir(place.dest)).includes(saved), place.dest);
    assert.deepEqual(await zips("away"), ordinary); // nothing beside the ordinary ones
    return { place, saved, at: last.at };
  };
  const shared = await saves({ kind: "depot", depot: "shared-1" }), copy = await saves({ kind: "copy", depot: "copies-1" }), own = await saves({ kind: "own", storage: "folder", dest: at("own", "new folder") });
  assert.equal(shared.place.dest, at("depots", "s", "away"));
  assert.equal(copy.place.dest, at("depots", "c", "away pre-restore"));
  const its = await job();
  assert.equal(its.more.length, 3); // each has a backup, so each stays in sight
  const { files } = await restoreReady("away");
  for (const one of [shared, copy, own]) assert.deepEqual(files.find((f) => f.at === one.at)?.places, [one.place.id]);
  assert.deepEqual(files.find((f) => !isPre(f.name)).places, ["first"]); // the ordinary one is not said to lie there
  // The phone is told of them as of any other, and can take one.
  const { inventory } = lib("relay-read"), { phoneFile } = lib("relay-files"), { phoneTakes } = lib("relay-takes"), known = [];
  await inventory(await read(), { page: 1, by: "file" }, undefined, undefined, (f) => { if (f.id === "away") known.push(f); });
  for (const one of [shared, copy, own]) { const its = known.filter((f) => f.from === one.place.id); assert.deepEqual(its.map((f) => f.name), [one.saved]); assert.ok(await phoneFile(await read(), its[0].fid)); }
  assert.deepEqual((await phoneTakes(await read(), { card: "away", page: 1, wait: true })).data.map((line) => line.path).filter((to) => to !== at("temp")), [at("places", "away"), shared.place.dest, copy.place.dest, own.place.dest]);
  // The same one again is the same place, and one without a backup is not kept.
  await setPrePlace("away", { kind: "depot", depot: "shared-1" });
  assert.deepEqual([(await job()).preTo.place, (await job()).more.length], [shared.place.id, 3]);
  await setPrePlace("away", { kind: "own", storage: "folder", dest: at("own", "never used") });
  assert.equal((await job()).more.length, 4);
  // Saving the settings keeps the choice.
  const now = await job(), kept = parseJob({ ...formOf(now), type: now.type }, (await read()).jobs.filter((j) => j.id !== "away"), now, undefined, { depots: (await read()).depots });
  assert.deepEqual([kept.preTo, kept.more.map((p) => [p.id, p.placeOff, p.aside, p.dest])], [now.preTo, now.more.map((p) => [p.id, p.placeOff, p.aside, p.dest])]);
  // Switched on in the settings, it is a place like the others.
  const on = { ...formOf(now), type: now.type }; on.more = now.more.map((p, i) => ({ id: p.id, ...placeForm(p), placeOff: i ? "yes" : "no" }));
  const grown = parseJob(on, (await read()).jobs.filter((j) => j.id !== "away"), now, undefined, { depots: (await read()).depots });
  assert.deepEqual([grown.more[0].aside, grown.more[1].aside, titleOf(grown, FIRST_PLACE)], [undefined, true, "저장 위치 1"]);
  // The folder that it is made in can be another one as well, for that backup only.
  const { setPreTemp } = lib("pre-place"), { preJob } = lib("pre"), cardsOwn = (await job()).tempDir;
  for (const dir of [at("live", "away", "t"), at("live"), at("places", "away"), its.more[0].dest, "odd"]) await assert.rejects(setPreTemp("away", { dir }), /중간 저장 폴더/, dir);
  assert.equal((await job()).preTemp, undefined);
  await setPreTemp("away", { dir: at("other temp") });
  const made = await job();
  assert.deepEqual([made.preTemp, made.tempDir, preJob(made).tempDir], [at("other temp"), cardsOwn, at("other temp")]);
  await assert.rejects(setPrePlace("away", { kind: "own", storage: "folder", dest: at("other temp", "in") }), /중간 저장 폴더/);
  assert.equal(parseJob({ ...formOf(made), type: made.type }, (await read()).jobs.filter((j) => j.id !== "away"), made, undefined, { depots: (await read()).depots }).preTemp, at("other temp"));
  const usedIn = new Set(), looks = ["temp", "other temp"].filter((dir) => existsSync(at(dir))).map((dir) => watch(at(dir), (_, name) => { if (name === "backup-dashboard-away") usedIn.add(dir); }));
  await wait(1050); await part("away", "save"); const { saved: latest } = await rests(); for (const one of looks) one.close();
  assert.deepEqual([...usedIn], ["other temp"]); assert.ok(isPre(latest));
  await setPreTemp("away", {});
  assert.deepEqual([(await job()).preTemp, (await job()).tempDir], [undefined, cardsOwn]);
  await setPrePlace("away", { kind: "card" });
  assert.deepEqual([(await job()).preTo, (await job()).more.length], [undefined, 4]);
  // An ordinary backup goes only to the card's own place, and the card stands well.
  await back("away");
  const [last] = await readHistory("away");
  assert.deepEqual(Object.keys(last.names), ["first"]);
  assert.equal(last.message.replace(/\d{8}-\d{6}/g, ""), said);
  const view = (await list()).find((j) => j.id === "away");
  assert.ok(["ok", "off"].includes(view.status), `${view.status} ${view.detail}`);
  assert.deepEqual([view.counts.first, shared.place.id in view.counts, view.saved], [view.count, true, null]);
  // One of them can be put back.
  await stopRestore("away", "직접 중단").catch(() => {});
  await put("away", "a.txt", "third");
  await restoreNow("away", own.at, own.place.id, false);
  await asked();
  await restoreGo("away", false);
  assert.equal((await ended()).result, "ok");
  assert.equal(await text("live", "away", "a.txt"), "second");
});

test("into another folder: a new one, and what is there stays", async () => {
  await stand("else");
  const { files: [file], place } = await restoreReady("else"), to = at("other", "deep"), before = async () => [await text("live", "else", "a.txt"), await text("live", "else", "new.txt"), (await zips("else")).length];
  const was = await before(), go = (dir) => restoreGo("else", false, file.at, place, dir);
  const ready = await restoreReady("else", file.at, place, to);
  assert.deepEqual([ready.problem, ready.to], [undefined, join(to, "else")]);
  assert.ok(ready.exact && ready.need > 0 && ready.free > ready.need && !existsSync(to)); // looking makes nothing
  // Neither tested nor backed up before, and the original is in use.
  const held = await open(at("live", "else", "a.txt"), "r+");
  await go(to);
  const r = await ended();
  await held.close();
  assert.equal(r.result, "ok", r.message);
  assert.deepEqual([r.to, r.puts, r.saved], [join(to, "else"), [{ at: join(to, "else") }], undefined]);
  assert.deepEqual(r.steps.map((s) => `${s.id} ${s.result}`), ["save none", "tried none", "find ok", "fetch none", "test ok"]);
  assert.deepEqual([await text("other", "deep", "else", "a.txt"), await text("other", "deep", "else", "sub", "깊은 폴더", "b.txt"), existsSync(join(to, "else", "new.txt"))], ["first", "first", false]);
  assert.deepEqual(await before(), was);
  await nothingLeft("else");
  // Once more: the first one is not written over.
  await writeFile(join(to, "else", "a.txt"), "mine");
  await go(to);
  assert.equal((await ended()).to, join(to, "else (2)"));
  assert.deepEqual([await text("other", "deep", "else", "a.txt"), await text("other", "deep", "else (2)", "a.txt")], ["mine", "first"]);
  assert.deepEqual((await readdir(to)).sort(), ["else", "else (2)"]);
  // Where it may not go.
  for (const [dir, why] of [[at("live", "else"), /원본 폴더와 그 안/], [at("live", "else", "sub", "none yet"), /원본 폴더와 그 안/], [at("places", "else"), /저장소/], [at("depots", "s"), /저장소/], [at("data"), /시스템이나/], [join(to, "else", "a.txt"), /폴더가 아님/], ["odd", /전체 경로/]]) {
    await assert.rejects(go(dir), why, dir);
    const not = await restoreReady("else", file.at, place, dir);
    assert.match(not.problem, why); assert.equal(not.no, not.problem);
    assert.deepEqual([not.place, not.need > 0, not.free > 0], [place, true, dir !== "odd"], dir); // all else is still told
  }
  // The original by its name in the network is the original too.
  if (process.platform === "win32") for (const dir of [at("live", "else"), at("live", "else", "sub")]) { const far = `\\\\localhost\\${dir[0]}$${dir.slice(2)}`; if (existsSync(far)) await assert.rejects(go(far), /원본 폴더와 그 안/, far); }
  // Right above it there is a new one beside it.
  await go(at("live"));
  const near = await ended();
  assert.deepEqual([near.result, near.to], ["ok", at("live", "else (2)")]);
  await rm(near.to, { recursive: true });
  assert.equal(await now(), null);
  assert.deepEqual(await before(), was);
  // To the original place it still takes its test.
  await assert.rejects(restoreGo("else", false, file.at, place), /복원 테스트 먼저/);
});

test("into another folder: stopped, cut off and taken meanwhile", async () => {
  await put("lost", "big.bin", randomBytes(60_000_000));
  await stand("lost");
  const { files: [file], place } = await restoreReady("lost"), to = at("other", "lost");
  await restoreGo("lost", false, file.at, place, to);
  while (!(await now())?.works) await wait(1);
  const its = await now();
  assert.deepEqual([its.to, its.dir, its.works], [join(to, "lost"), to, [`${join(to, "lost")}_restoring`]]);
  await stopRestore("lost", "직접 중단");
  const r = await ended();
  assert.deepEqual([r.result, r.puts, await readdir(to)], ["stopped", [], []]);
  // Somebody makes a folder of that name while it is unpacked.
  await restoreGo("lost", false, file.at, place, to);
  while (!(await now())?.works) await wait(1);
  await mkdir(join(to, "lost")); await writeFile(join(to, "lost", "mine.txt"), "mine");
  const taken = await ended();
  assert.equal(taken.result, "failed"); assert.match(taken.message, /이미 있음/);
  assert.deepEqual([await readdir(to), await readdir(join(to, "lost"))], [["lost"], ["mine.txt"]]);
  await rm(join(to, "lost"), { recursive: true });
  // The program is cut off: before the new name what was unpacked goes, after it the folder stays.
  for (const whole of [false, true]) {
    const work = join(to, "lost_복원중_0123abcd"), from = join(work, "files"), goal = join(to, "lost");
    await mkdir(whole ? goal : from, { recursive: true }); await mkdir(work, { recursive: true });
    await writeFile(join(whole ? goal : from, "a.txt"), "first");
    await markRestore({ record: { id: `cut ${whole}`, job: "lost", name: "lost", type: "folder", result: "stopped", at: new Date().toISOString(), durationMs: 0, message: "", by: "", to: goal, puts: [{ at: goal }], steps: [] }, work, puts: [{ at: goal, from }], putting: true });
    await tidyRestores();
    const [last] = (await restoreView()).records.filter(({ id }) => id === `cut ${whole}`);
    assert.deepEqual([last.result, await readdir(to)], whole ? ["ok", ["lost"]] : ["stopped", []]);
  }
  assert.equal(await text("live", "lost", "a.txt"), "second");
});

test("a folder of the same name is left alone, and only what was made itself goes", async () => {
  await stand("named");
  const mine = at("live", "named_restoring"), third = at("live", "named_restoring_3");
  await mkdir(mine); await writeFile(join(mine, "mine.txt"), "mine");
  assert.equal((await restoreReady("named")).work, at("live", "named_restoring_2"));
  // One more comes between the look and the start: on to the next number.
  await mkdir(at("live", "named_restoring_2")); await writeFile(at("live", "named_restoring_2", "mine.txt"), "mine");
  await part("named", "unpack");
  const its = await rests();
  assert.deepEqual(its.works, [third]);
  await stopRestore("named", "직접 중단");
  const mines = async () => { assert.deepEqual([await text("live", "named_restoring", "mine.txt"), await text("live", "named_restoring_2", "mine.txt"), await text("live", "named", "a.txt"), existsSync(third)], ["mine", "mine", "second", false]); };
  await mines();
  // All of them at once: each gets its own.
  const { makeWork } = lib("restore-place"), made = await Promise.all([1, 2, 3].map(() => makeWork(at("live", "named"))));
  assert.deepEqual(made.map(({ work }) => work).sort(), [3, 4, 5].map((n) => at("live", `named_restoring_${n}`)));
  assert.ok(existsSync(third));
  // Cut off. What was written down goes, unless it is not the same folder any more.
  const [last] = (await restoreView()).records, cut = async (id, its) => { await markRestore({ record: { ...last, id, steps: [] }, ...its }); await tidyRestores(); };
  await cut("named-1", made.find(({ work }) => work === third));
  await mines();
  const fourth = made.find(({ work }) => work.endsWith("_4")), fifth = made.find(({ work }) => work.endsWith("_5"));
  await rename(fourth.work, at("live", "named elsewhere")); await mkdir(fourth.work); await writeFile(join(fourth.work, "mine.txt"), "mine");
  await cut("named-2", fourth);
  assert.equal(await readFile(join(fourth.work, "mine.txt"), "utf8"), "mine");
  await cut("named-3", { work: fifth.work }); // by its name alone nothing goes
  assert.ok(existsSync(fifth.work));
});
