// Run after build. Only made-up files in folders of its own. The folder of a card in a copy store that belongs to it alone.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test, { after } from "node:test";

const root = await mkdtemp(join(import.meta.dirname, "fake-own-")), at = (...names) => join(root, ...names);
after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
process.env.BACKUP_DATA_DIR = at("data");
process.env.BACKUP_QUIET_MS = "0";
process.env.PORT = "3999"; // nobody listens there
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
await Promise.all(["data", "source", "copies"].map((name) => mkdir(at(name))));
await writeFile(at("source", "a.txt"), "made up");
const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", prefix: id, source: at("source"), tempDir: at("temp"), address: "", program: "", dest: at("places", id), days: 1, keep: 2, time: "02:00", retryMinutes: 10, enabled: false, ...more });
const first = [{ id: "store001", name: "", dest: at("copies") }];
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, jobs: [card("one", { stores: first }), card("two")], depots: [] }));
const { JobsController } = require("../dist/server/jobs.controller.js"), controller = new JobsController();
const { read, readHistory, shared } = lib("store"), { copyFiles, copyView, namesThere } = lib("copies"), { start } = lib("engine"), { shareFrom } = lib("depots"), { storeSubs } = lib("places");
const job = async (id) => (await read()).jobs.find((j) => j.id === id);
const row = (tail, was, manual = true, dest = at("copies")) => ({ id: "store001", share: "no", dest, tailMode: manual ? "manual" : "auto", tail, tailWas: was });
const save = async (id, stores, more) => controller.change(id, { ...card(id), enabled: undefined, repeat: "days", cardClouds: true, share: "no", storage: "folder", stores, ...more });
const files = (...sub) => readdir(at("copies", ...sub)).catch(() => null);
const store = async () => (await job("one")).stores[0];
let name;

test("a card that is saved again keeps its folder", async () => {
  await save("one", [row("one", "one", false)]);
  assert.deepEqual(await store(), first[0]);
  await save("one", [{ id: "store001", share: "no", dest: at("copies") }]); // as an older page sends it
  assert.deepEqual(await store(), first[0]);
  assert.ok(await start("one"));
  while (shared.active.has("one")) await new Promise((done) => setTimeout(done, 50));
  const entry = (await readHistory("one"))[0];
  name = entry.names ? Object.values(entry.names)[0] : /([^\s\\/]+\.zip)/.exec(entry.message)[1];
  await copyFiles("one", [name], "store001");
  while (!copyView("one")?.ended) await new Promise((done) => setTimeout(done, 30));
  assert.deepEqual(await files("one"), [name]);
});

test("names that cannot be a folder are refused, and nothing is changed", async () => {
  for (const bad of ["", "a:b", "what?", ".."]) await assert.rejects(save("one", [row(bad, "one")]), /^Error: 끝 폴더:own-store001:/);
  assert.match((await save("one", [row("a:b", "one")], { loose: true })).notes.map((n) => n.text).join(), /저장 안 됨: 영구 저장소 1 끝 폴더\. 잘못된 폴더 이름/);
  assert.deepEqual(await store(), first[0]);
  await assert.rejects(save("one", [row("x", "other")]), /저장 위치 변경됨/);
});

test("with files there it is asked what becomes of them", async () => {
  await assert.rejects(save("one", [row("Mine/deep", "one")]), /^Error: 끝 폴더 변경$/);
  assert.deepEqual(await files("one"), [name]);
  await save("one", [row("Mine/deep", "one")], { tailAction: "move" });
  assert.deepEqual([await files("one"), await files("Mine", "deep"), (await store()).tail], [null, [name], { sub: "Mine/deep" }]);
  await save("one", [row("Later", "Mine/deep")], { tailAction: "leave" });
  assert.deepEqual([await files("Mine", "deep"), storeSubs(await job("one"), await store())], [[name], ["Later", "Mine/deep"]]);
  const there = await namesThere(await job("one"), "store001");
  assert.ok(there.includes(name), "the card still finds what was left");
});

test("it stays when the card is renamed or saved, and goes back to the name of the card", async () => {
  await controller.change("one", { rename: "New name" });
  await save("one", [row("Later", "Later")], { name: "New name" });
  assert.equal((await store()).tail.sub, "Later");
  await save("one", [row("New name", "Later", false)], { name: "New name" });
  assert.deepEqual(storeSubs(await job("one"), await store()), ["New name", "Mine/deep"]);
});

test("another store folder begins anew, and a folder in the source is refused", async () => {
  await save("one", [row("Else", "", true, at("other"))], { name: "New name" });
  assert.deepEqual((await store()).tail, { sub: "Else" });
  await assert.rejects(save("one", [{ ...row("source", ""), dest: root }], { name: "New name" }), /겹치는 폴더/);
});

test("as a store for all it has the same folder", async () => {
  await shareFrom("one", { store: "store001" }, "For all");
  const { depot, tail } = await store();
  assert.deepEqual([depot.sub, depot.manual, tail], ["Else", true, undefined]);
});
