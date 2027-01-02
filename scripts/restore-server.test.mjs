// Run after build. Gitea and Perforce put back, with made-up folders, a played service and a played Docker. Whatever goes wrong, all has to be as it was before.
// The checkpoint of Perforce is real where there is a p4d: P4D says where, the usual place on Windows else.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { after } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const home = process.cwd(), root = await mkdtemp(join(import.meta.dirname, "fake-restore-server-")), at = (...names) => join(root, ...names);
after(async () => { process.chdir(home); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
Object.assign(process.env, { BACKUP_DATA_DIR: at("data"), BACKUP_QUIET_MS: "0", PORT: "3999" });
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
const play = (name, more) => { const file = require.resolve(`../dist/lib/${name}.js`); require(file); require.cache[file].exports = { ...require.cache[file].exports, ...more }; };

// The server: on or off by its service. stuck: it answers although its service is off; dead: what it has now keeps it from answering.
const server = { state: "RUNNING", did: [], stuck: false, dead: async () => false };
const up = async () => server.stuck || (server.state === "RUNNING" && !(await server.dead()));
const again = async () => { if (!(await up())) throw new Error("켰지만 응답하지 않음"); };
play("gitea", { serviceState: async () => server.state, stopService: async () => { server.did.push("stop"); server.state = "STOPPED"; }, startService: async () => { server.did.push("start"); server.state = "RUNNING"; }, isUp: up, answers: again });
play("perforce", { answers: up, waitForAnswer: again });
play("drill-pack", { makerOf: async ({ type }) => (type === "gitea" ? "1.24.2" : "NTX64/2024.1") });
const docker = { did: [], wrong: "", pc: undefined, got: 0 };
play("drill-dock", { dockName: async () => "도커 PC", dockAt: (pc, spec) => {
  Object.assign(docker, { did: [], pc, got: 0 });
  const does = (what) => async () => { docker.did.push(what); if (docker.wrong === what) throw new Error(`${what} 실패`); };
  return { spec, install: does("install"), put: async (tar) => { for await (const part of tar) docker.got += part.length; await does("put")(); }, boot: does("boot"), look: async () => { await does("look")(); return { repos: 1, users: 2 }; }, close: does("close") };
} });
delete require.cache[require.resolve("../dist/lib/drill.js")]; // it came with the first of them, and knows none of what is played

const P4D = process.env.P4D ?? "C:\\Program Files\\Perforce\\DVCS\\p4d.exe", live = (...names) => at("live", ...names);
const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", prefix: id, source: at("dump", id), tempDir: at("temp"), address: "localhost:1", program: "", dest: at("places", id), days: 1, keep: 3, time: "02:00", retryMinutes: 10, enabled: false, ...more });
const all = [card("tea"), card("torn"), card("many", { source: live("many") }), card("p4", { type: "perforce", method: "checkpoint", program: P4D, source: live("p4"), service: "made-up" })];
for (const dir of ["data", "program", "live", ...all.map(({ id }) => `dump/${id}`)]) await mkdir(at(...dir.split("/")), { recursive: true });
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, jobs: all, depots: [] }));
require("../dist/server/jobs.controller.js");
process.chdir(at("program"));
const { readHistory, shared, update } = lib("store"), { start } = lib("engine"), { restoreNow, restoreGo, restoreView, tidyRestores } = lib("restore"), { restoreReady } = lib("restore-unpack"), { drillNow, drilling } = lib("drill"), { readDrills } = lib("drill-log"), { markRestore } = lib("restore-log"), { beside, spotsOf } = lib("restore-servers");

const begin = (id) => restoreNow(id, undefined, undefined, false); // without a backup before
// The test of it, as one of the restore tests. way: in Docker, or only unpacked.
const tested = async (id, way) => {
  const last = (await readDrills())[0]?.id, { files: [file], place } = await restoreReady(id);
  await drillNow(id, { at: file.at, source: { place, name: file.name }, way });
  for (let i = 0; i < 2000; i++) { const [r] = await readDrills(); if (r && r.id !== last && !drilling()) return { r, go: (save) => restoreGo(id, save, file.at, place) }; await wait(20); }
  assert.fail("no test");
};
const put = async (to, text) => { await mkdir(dirname(to), { recursive: true }); await writeFile(to, text); };
const text = (to) => readFile(to, "utf8");
const back = async (id) => { assert.ok(await start(id)); while (shared.active.has(id)) await wait(20); const [last] = await readHistory(id); assert.ok(last.ok, last.message); await wait(1050); };
const turn = (id, more) => update((d) => { Object.assign(d.jobs.find((j) => j.id === id), more); });
const now = async () => (await restoreView()).now;
const asked = async () => { for (let i = 0; i < 2000; i++) { const its = await now(); if (!its) assert.fail((await restoreView()).records[0].message); if (its.asks) return its; await wait(20); } assert.fail("never ready"); };
const ended = async () => { for (let i = 0; i < 2000; i++) { if (!(await now())) return (await restoreView()).records[0]; await wait(20); } assert.fail("never over"); };
const left = async (id) => (await readdir(live())).filter((name) => name.startsWith(id) && name.includes("_복원"));

// As Gitea writes it: names in ` and ", texts with every sign that could end an order too early.
const ODD = "한글; '따옴표' -- 그냥\n글 /* \" ` ;";
const SQL = `/*Generated by xorm*/\n-- it's a remark;\nCREATE TABLE IF NOT EXISTS \`user\` (\`id\` INTEGER PRIMARY KEY, \`name\` TEXT DEFAULT '');\nINSERT INTO \`user\` (\`id\`, \`name\`) VALUES (1, '${ODD.replaceAll("'", "''")}');\nCREATE TABLE IF NOT EXISTS "repository" ("id" INTEGER, "owner" INTEGER REFERENCES "gone" ("id"), "data" BLOB);\n${Array.from({ length: 30000 }, (_, n) => `INSERT INTO "repository" VALUES (${n}, 7, X'00ff3b27');`).join("\n")}\nCREATE INDEX "I" ON "repository" ("id")`;
const INI = (id) => `APP_NAME = x\nWORK_PATH = ${live(id)}\n[database]\nDB_TYPE = sqlite3\nPATH = data/gitea.db\n[repository]\nROOT = ${live(`${id}-repos`)}\n[lfs]\nPATH = ${live(`${id}-lfs`)}\n[log]\nLEVEL = Info\n`;
const ini = (id) => live(id, "custom", "conf", "app.ini");
async function stand(id, sql = SQL) {
  const dump = at("dump", id);
  for (const [name, its] of Object.entries({ "app.ini": INI(id), "gitea-db.sql": sql, "custom/conf/app.ini": INI(id), "custom/robots.txt": "first", "data/avatars/a": "first", "data/gitea.db": "torn", "data/gitea.db-wal": "torn", "data/lfs/aa/b": "first", "data/attachments/c": "first", "repos/me/one.git/HEAD": "first" })) await put(join(dump, ...name.split("/")), its);
  await back(id);
  await turn(id, { type: "gitea", method: "dump", source: live(id), configFile: ini(id), service: "made-up", healthUrl: "http://localhost:1/" });
  await second(id);
}
const second = async (id) => { for (const [to, its] of [[ini(id), INI(id)], [live(id, "gitea.exe"), "program"], [live(id, "data", "gitea.db"), "second"], [live(id, "data", "new"), "second"], [live(`${id}-repos`, "me", "one.git", "HEAD"), "second"], [live(`${id}-lfs`, "aa", "b"), "second"]]) await put(to, its); };
const isSecond = async (id) => {
  assert.deepEqual([await text(live(id, "data", "gitea.db")), await text(live(id, "data", "new")), await text(live(`${id}-repos`, "me", "one.git", "HEAD")), await text(live(`${id}-lfs`, "aa", "b")), await text(ini(id))], ["second", "second", "second", "second", INI(id)]);
  assert.deepEqual([server.state, (await lib("store").read()).state[id]?.stoppedService], ["RUNNING", undefined]);
};

test("a dump of Gitea that is not sound in Docker changes nothing", async () => {
  await stand("tea");
  const ready = await restoreReady("tea");
  assert.equal(ready.problem, undefined);
  assert.deepEqual(ready.puts.toSorted(), [live("tea", "custom"), live("tea", "data"), live("tea-lfs"), live("tea-repos")].sort());
  // Each of them is shown with the place that it is unpacked to.
  const into = (work, ...names) => live(work, "files", ...names), before = "tea_복원중_…";
  assert.deepEqual(Object.fromEntries(ready.into.map(({ at, path }) => [at, path])), { [live("tea", "custom")]: into(before, "custom"), [live("tea", "data")]: into(before, "data"), [live("tea-lfs")]: into(before, "data", "lfs"), [live("tea-repos")]: into(before, "repos") });
  for (const wrong of ["install", "boot", "look"]) {
    docker.wrong = wrong;
    const { r, go } = await tested("tea", { how: "docker", pc: "far" });
    assert.deepEqual([r.result, r.message, docker.pc, docker.did.at(-1)], ["failed", `${wrong} 실패`, "far", "close"]);
    await assert.rejects(go(false), /복원 테스트 먼저/);
  }
  docker.wrong = "";
  assert.deepEqual(server.did, []);
  await isSecond("tea");
  assert.deepEqual(await left("tea"), []);
});

test("into another folder only the files of a server come out, and it keeps running", async () => {
  const { files: [file], place } = await restoreReady("tea"), did = server.did.length;
  assert.match((await restoreReady("tea", file.at, place, live("tea-repos", "me"))).problem, /원본 폴더 안/); // also in the folders that only its settings name
  await restoreGo("tea", false, file.at, place, at("other"));
  const r = await ended();
  assert.deepEqual([r.result, r.message, r.to], ["ok", "", at("other", "tea")]);
  assert.deepEqual((await readdir(at("other", "tea"))).sort(), ["app.ini", "custom", "data", "gitea-db.sql", "repos"]);
  assert.equal(await text(at("other", "tea", "repos", "me", "one.git", "HEAD")), "first");
  assert.equal(server.did.length, did);
  await isSecond("tea");
});

test("one of several folders in use: all stay, and it can be tried again", { skip: process.platform !== "win32" }, async () => {
  await begin("tea");
  const its = await asked();
  assert.equal(its.puts.length, 4);
  assert.deepEqual(its.into.map(({ at }) => at), its.puts.map(({ at }) => at));
  assert.ok(its.into.every(({ path }) => path.startsWith(its.works[0]) && existsSync(path)));
  await isSecond("tea"); // nothing was changed yet
  const holder = spawn(process.execPath, ["-e", "process.stdin.on('data', () => process.exit())"], { cwd: live("tea-lfs", "aa"), stdio: ["pipe", "ignore", "ignore"] });
  await wait(700);
  await restoreGo("tea");
  assert.match((await asked()).said, /사용 중/);
  await isSecond("tea");
  assert.deepEqual((await left("tea")).filter((name) => name.includes("복원전")), []);
  const gone = new Promise((done) => holder.on("exit", done));
  holder.stdin.write("x");
  await gone;
  // It goes on answering although the service is off: another one runs there.
  server.stuck = true;
  await restoreGo("tea");
  const r = await ended();
  assert.match(r.message, /응답함/);
  server.stuck = false;
  await isSecond("tea");
  assert.deepEqual(await left("tea"), []);
});

test("Gitea that does not answer with the new data gets all of the old back", async () => {
  await begin("tea");
  await asked();
  server.did = [];
  server.dead = async () => (await readFile(live("tea", "data", "gitea.db"))).length > 10;
  await restoreGo("tea");
  const r = await ended();
  assert.match(r.message, /응답하지 않음/);
  assert.deepEqual([server.did, r.puts], [["stop", "start", "stop", "start"], []]);
  server.dead = async () => false;
  await isSecond("tea");
  assert.deepEqual(await left("tea"), []);
});

test("cut off between two of the folders", async () => {
  const [last] = (await restoreView()).records, work = live("tea_복원중_0123abcd"), puts = ["data", "custom"].map((name) => ({ at: live("tea", name), from: join(work, name), old: live("tea", `${name}_복원전_x`) }));
  for (const { from } of puts) await put(join(from, "a"), "first");
  await markRestore({ record: { ...last, id: "cut", steps: [{ id: "put", at: last.at, ms: 0, result: "ok" }] }, work, puts, putting: true });
  await rename(puts[0].at, puts[0].old); await rename(puts[0].from, puts[0].at); await rename(puts[1].at, puts[1].old);
  await tidyRestores();
  assert.equal((await restoreView()).records.find(({ id }) => id === "cut").result, "stopped");
  await isSecond("tea");
  assert.deepEqual([await left("tea"), (await readdir(live("tea"))).sort()], [[], ["custom", "data", "gitea.exe"]]);
});

test("Gitea that was only unpacked before: as safe at the exchange", async () => {
  docker.did = [];
  const { r: t, go } = await tested("tea", { how: "unzip" });
  assert.deepEqual([t.result, docker.did, await left("tea")], ["ok", [], []]);
  await isSecond("tea"); // nothing was changed yet
  server.dead = async () => (await readFile(live("tea", "data", "gitea.db"))).length > 10;
  await go(false);
  const r = await ended();
  assert.match(r.message, /응답하지 않음/);
  assert.deepEqual([r.how, r.facts, r.puts, r.steps.map(({ id }) => id)], ["unzip", undefined, [], ["save", "tried", "find", "fetch", "test", "make", "put"]]);
  server.dead = async () => false;
  await isSecond("tea");
  assert.deepEqual(await left("tea"), []);
});
test("a damaged dump is found before the exchange", async () => {
  await stand("torn", SQL.slice(0, SQL.indexOf("글 /*")));
  await begin("torn");
  assert.match((await ended()).message, /덤프가 중간에 끊김/);
  await isSecond("torn");
  assert.deepEqual(await left("torn"), []);
  await rm(at("places", "torn"), { recursive: true, force: true });
  await turn("torn", { type: "folder", method: "zip", source: at("dump", "torn") });
});

test("a dump of Gitea comes back, every part at its place", async () => {
  const { r: t, go } = await tested("tea", { how: "docker" });
  assert.deepEqual([t.result, docker.did, docker.got > 1000], ["ok", ["install", "put", "boot", "look", "close"], true]);
  server.did = [];
  await go(false);
  const r = await ended();
  assert.equal(r.result, "ok", r.message);
  assert.deepEqual([server.did, server.state, r.dock, r.maker, r.facts.repos], [["stop", "start"], "RUNNING", "도커 PC", "1.24.2", 1]);
  for (const to of [live("tea", "custom", "robots.txt"), live("tea", "data", "avatars", "a"), live("tea", "data", "attachments", "c"), live("tea-lfs", "aa", "b"), live("tea-repos", "me", "one.git", "HEAD")]) assert.equal(await text(to), "first");
  assert.deepEqual([existsSync(live("tea", "data", "lfs")), existsSync(live("tea", "data", "gitea.db-wal")), existsSync(live("tea", "data", "new")), await text(live("tea", "gitea.exe")), await text(ini("tea"))], [false, false, false, "program", INI("tea")]);
  const db = new DatabaseSync(live("tea", "data", "gitea.db"), { readOnly: true });
  assert.deepEqual([db.prepare("SELECT name FROM user").get().name, db.prepare("SELECT count(*) AS n FROM repository").get().n], [ODD, 30000]);
  db.close();
  assert.equal(r.puts.length, 4);
  for (const { at: to, old } of r.puts) assert.ok(existsSync(to) && existsSync(old), old);
  assert.equal(await text(join(r.puts.find((one) => one.at.endsWith("data")).old, "gitea.db")), "second");
  assert.deepEqual((await left("tea")).filter((name) => name.includes("복원중")), []);
});

test("what does not fit says why", async () => {
  await stand("torn", SQL.slice(0, SQL.indexOf("글 /*")));
  await begin("torn");
  assert.match((await ended()).message, /덤프가 중간에 끊김/);
  await isSecond("torn");
  await put(ini("torn"), INI("torn").replace("torn-lfs", "elsewhere"));
  await begin("torn");
  assert.match((await ended()).message, /지금의 Gitea 폴더 위치가 다름/);
  const says = async (from, to, why) => { await put(ini("torn"), INI("torn").replace(from, to)); assert.match((await restoreReady("torn")).problem, why); await assert.rejects(begin("torn"), why); };
  await says("sqlite3", "postgres", /PostgreSQL.*SQLite만 가능/);
  await says("[log]", "[attachment]\nSTORAGE_TYPE = minio\n[log]", /다른 저장소/);
  await put(ini("torn"), INI("torn"));
  await turn("torn", { service: undefined });
  await assert.rejects(begin("torn"), /서비스 이름 필요/);
  assert.deepEqual(await left("torn"), []);
  // Nothing said: all below the folder of Gitea, as it does by itself.
  const spots = Object.fromEntries(spotsOf({ source: live("g"), configFile: live("g", "custom", "conf", "app.ini") }, "").map((one) => [one.as, one.at]));
  assert.deepEqual([spots.data, spots.repos, spots["gitea-db.sql"]], [live("g", "data"), live("g", "data", "gitea-repositories"), live("g", "data", "gitea.db")]);
});

test("Gitea as its folders, several of them", async () => {
  // As fillServer lays it: a folder for each, and a text beside them.
  const source = live("many"), also = live("many-repos");
  await put(join(source, "many", "data", "gitea.db"), "first"); await put(join(source, "many", "app.ini"), "[database]\nDB_TYPE = sqlite3\n"); await put(join(source, "many-repos", "r"), "first"); await put(join(source, "원래 위치.txt"), "x");
  await turn("many", { also: undefined });
  await rename(source, at("dump", "many2")); await turn("many", { source: at("dump", "many2") });
  await back("many");
  await put(join(source, "data", "gitea.db"), "second"); await put(join(source, "app.ini"), "[database]\nDB_TYPE = sqlite3\n"); await put(join(also, "r"), "second");
  await turn("many", { type: "gitea", method: "zip", source, also: [also], configFile: join(source, "app.ini"), service: "made-up", healthUrl: "http://localhost:1/" });
  await begin("many");
  await asked();
  await restoreGo("many");
  const r = await ended();
  assert.equal(r.result, "ok", r.message);
  assert.deepEqual([await text(join(source, "data", "gitea.db")), await text(join(also, "r")), r.puts.length], ["first", "first", 2]);
});

test("what belongs on another drive is brought there first", async (t) => {
  const far = await mkdtemp(join(os.tmpdir(), "fake-far-"));
  t.after(() => rm(far, { recursive: true, force: true }));
  if ((await stat(far)).dev === (await stat(root)).dev) return t.skip("one drive only");
  await put(at("near", "깊은", "a"), "x");
  const puts = [{ at: join(far, "repos"), from: at("near") }], made = [];
  await beside(puts, async (work) => { made.push(work); }, async () => {});
  assert.deepEqual([await text(join(puts[0].from, "깊은", "a")), existsSync(at("near")), dirname(made[0])], ["x", false, far]);
  await rename(puts[0].from, puts[0].at); // which is all that is left to do
});

test("a checkpoint of Perforce becomes a server again, after a backup of what is there", { skip: !existsSync(P4D) }, async (t) => {
  const p4d = (...args) => execFileSync(P4D, ["-r", live("p4"), "-J", live("p4", "journal"), "-L", live("p4", "log"), ...args], { stdio: "pipe" }).toString();
  await mkdir(live("p4"), { recursive: true });
  p4d("-xu");
  await put(live("p4", "depot", "a.txt,v"), "first");
  const counter = (value) => { execFileSync(P4D, ["-r", live("p4"), "-J", live("p4", "journal"), "-L", live("p4", "log"), "-jr", "-"], { input: `@rv@ 1 @db.counters@ @made-up@ @${value}@ \n`, stdio: "pipe" }); };
  const counted = () => { const out = live("p4.txt"); p4d("-jd", out, "db.counters"); return readFile(out, "utf8").then((its) => /@made-up@ @(\d+)@/.exec(its)?.[1]); };
  const line = net.createServer((one) => one.destroy()).listen(0, "localhost");
  await new Promise((done) => line.once("listening", done));
  t.after(() => line.close());
  await turn("p4", { address: `localhost:${line.address().port}` });
  counter(1);
  assert.equal(await counted(), "1");
  await back("p4");
  counter(2);
  await put(live("p4", "depot", "a.txt,v"), "second");
  await rm(live("p4.txt"), { force: true });
  await restoreNow("p4");
  await asked();
  assert.equal(server.state, "RUNNING");
  await restoreGo("p4");
  const r = await ended();
  assert.equal(r.result, "ok", r.message);
  assert.deepEqual([await text(live("p4", "depot", "a.txt,v")), await counted(), existsSync(live("p4", "checkpoint.gz")), !!r.saved, server.state], ["first", "1", false, true, "RUNNING"]);
  assert.equal(await text(join(r.puts[0].old, "depot", "a.txt,v")), "second");
});