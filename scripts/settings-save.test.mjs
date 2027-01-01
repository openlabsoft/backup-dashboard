// Run after build. Only made-up files in folders of its own.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test, { after } from "node:test";

const root = await mkdtemp(join(import.meta.dirname, "fake-save-")), at = (...names) => join(root, ...names);
after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
process.env.BACKUP_DATA_DIR = at("data");
process.env.PORT = "3999"; // nobody listens there
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
await Promise.all(["data", "source", "bare", "shared", "common", "taken"].map((name) => mkdir(at(name))));
await writeFile(at("source", "a.txt"), "made up");

const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", prefix: id, source: at("source"), tempDir: at("temp"), address: "", program: "", dest: at("places", id), days: 1, keep: 2, time: "02:00", retryMinutes: 10, enabled: false, ...more });
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true,
  jobs: [card("one"), card("two"), card("old", { stores: [{ id: "oldstore", name: "", dest: at("places") }] }), card("bare", { source: at("bare") }), card("dated", { source: at("bare"), method: "copy" }), card("equal", { source: at("bare"), method: "sync" })],
  depots: [{ id: "shared01", name: "Shared", copy: true, dest: at("shared") }, { id: "common01", name: "Common", dest: at("common") }, { id: "taken001", name: "Taken", copy: true, dest: at("taken") }] }));
const { JobsController } = require("../dist/server/jobs.controller.js"), controller = new JobsController();
const { read, readHistory } = lib("store"), { copyFiles, copyView, namesThere } = lib("copies"), { start } = lib("engine"), { shared } = lib("store");
const job = async (id) => (await read()).jobs.find((j) => j.id === id);
const save = async (id, more) => controller.change(id, { ...card(id), enabled: undefined, repeat: "days", loose: true, cardClouds: true, share: "no", storage: "folder", ...more });
const own = (id, dest) => ({ id, share: "no", dest }), link = (id, depot, more) => ({ id, share: "yes", depot, tailMode: "auto", tail: "", tailWas: "", ...more });
const texts = (answer) => (answer.notes ?? []).map((n) => n.text).join("\n");
const back = async (id) => { assert.ok(await start(id)); while (shared.active.has(id)) await new Promise((done) => setTimeout(done, 50)); return (await readHistory(id))[0]; };
const copied = async (id) => { while (!copyView(id)?.ended) await new Promise((done) => setTimeout(done, 30)); return copyView(id).ended; };

test("the folders are made when the settings are saved", async () => {
  assert.deepEqual(await save("one", { stores: [own("store001", at("new", "deep", "copies"))] }), { ok: true });
  assert.ok(existsSync(at("new", "deep", "copies")) && existsSync(at("places", "one")));
  const letter = [..."QRSTUVWXYZ"].find((one) => !existsSync(`${one}:\\`)), gone = process.platform === "win32" ? `${letter}:\\copies` : undefined;
  if (gone) assert.match(texts(await save("one", { stores: [own("store001", gone)] })), /찾을 수 없음/);
  assert.equal((await job("one")).draft, undefined);
});

test("a store in the folders of the backup itself is refused, by its real folder", async () => {
  const before = await job("one");
  await assert.rejects(save("one", { dest: at("places", "one"), stores: [own("store001", at("places"))] }), /^Error: 겹치는 폴더: .*one$/);
  assert.deepEqual(await job("one"), before);
  // The chosen folder holds the place, the one of the copies does not.
  assert.deepEqual(await save("one", { dest: at("places", "elsewhere"), stores: [own("store001", at("places"))] }), { ok: true });
});

test("what is only worth knowing is saved and told", async () => {
  const said = await save("one", { stores: [own("store001", at("copies")), own("store002", at("copies")), own("store003", "nowhere")], drill: "yes", drillTime: "02:00", drillRepeat: "weekdays", drillWeekdays: [] });
  assert.equal(said.wrong, undefined);
  assert.match(texts(said), /저장 안 됨: 요일 필요/);
  assert.match(texts(said), /같은 폴더를 쓰는 영구 저장소: 영구 저장소 1, 영구 저장소 2/);
  assert.match(texts(said), /영구 저장소 3: /);
  const now = await job("one");
  assert.deepEqual([now.draft, now.wrong, now.stores.length], [undefined, undefined, 3]);
});

test("a shared store never stands in its own way", async () => {
  await save("one", { stores: [own("store001", at("shared"))] });
  assert.deepEqual(await save("one", { stores: [link("store001", "shared01")] }), { ok: true });
  assert.equal((await job("one")).stores[0].depot.sub, "one");
  // Beside one that stays, or a folder of somebody else, it gets another name.
  await save("two", { stores: [own("store001", at("shared"))] });
  await save("two", { stores: [own("store001", at("shared")), link("store002", "shared01")] });
  assert.equal((await job("two")).stores[1].depot.sub, "two 2");
  await mkdir(at("taken", "two"));
  await writeFile(at("taken", "two", "other.txt"), "somebody else's");
  await save("two", { stores: [link("store003", "taken001")] });
  assert.equal((await job("two")).stores[0].depot.sub, "two 2");
  // The folder of another card: told, and used.
  assert.match(texts(await save("two", { stores: [link("store004", "shared01", { tailMode: "manual", tail: "one" })] })), /Shared: "one" 카드가 사용 중인 폴더/);
  assert.equal((await job("two")).stores[0].depot.sub, "one");
});

test("an end folder of another backup is not taken, and the rest is saved", async () => {
  const shared = (tail) => ({ share: "yes", depot: "common01", tailWas: "", ...tail });
  await save("one", { ...shared({ tailMode: "manual", tail: "mine" }), stores: [] });
  const said = await save("two", { ...shared({ tailMode: "manual", tail: "mine" }), keep: 7, stores: [] });
  assert.match(texts(said), /Common 끝 폴더. "one" 카드가 사용 중인 폴더/);
  const now = await job("two");
  assert.deepEqual([now.keep, now.depot.sub, now.dest], [7, "two", at("common", "two")]);
});

test("an empty source is backed up, but never makes equal", async () => {
  for (const id of ["bare", "dated"]) { const entry = await back(id); assert.ok(entry.ok, entry.message); }
  assert.equal((await readdir(at("places", "bare"))).filter((n) => n.endsWith(".zip")).length, 1);
  assert.match((await back("equal")).message, /비어 있어서 멈춤/);
});

test("two stores in one folder keep one file, and an old store in the place is left alone", async () => {
  await save("one", { share: "no", dest: at("places", "one"), stores: [own("store001", at("twin")), own("store002", at("twin"))] });
  assert.ok((await back("one")).ok);
  const [name] = (await readdir(at("places", "one"))).filter((n) => n.endsWith(".zip"));
  for (const store of ["store001", "store002"]) { await copyFiles("one", [name], store); assert.ok((await copied("one")).good); await new Promise((done) => setTimeout(done, 50)); }
  const { carry, moveFiles } = lib("disk-moves"), { view } = lib("disk-view"), { retention } = lib("disks");
  await assert.rejects(carry("one", { from: "store store001 one", name, store: "store002" }, true), /이미 그 저장소에 있음/);
  const kept = (await view()).kept.filter((k) => k.job === "one" && k.place.startsWith("store "));
  assert.deepEqual(kept.map((k) => k.place), ["store store001 one"]);
  const plan = await retention({ where: "copies", n: 1, ids: ["one"], keep: 1 }, false).catch((e) => e);
  if (!(plan instanceof Error)) assert.equal(plan.cards.filter((c) => c.id === "one").length, 1);
  assert.ok(existsSync(at("twin", "one", name)));

  assert.ok((await back("old")).ok);
  const [mine] = (await readdir(at("places", "old"))).filter((n) => n.endsWith(".zip"));
  await assert.rejects(copyFiles("old", [mine], "oldstore"), /겹치는 폴더/);
  await assert.rejects(moveFiles("old", [mine], "oldstore"), /겹치는 폴더/);
  assert.deepEqual(await namesThere(await job("old"), "oldstore"), []);
  assert.ok(!(await view()).kept.some((k) => k.place.startsWith("store oldstore")));
  await assert.rejects(lib("disks").dropCopy("old", "store oldstore old", mine), /겹치는 폴더/);
  assert.ok(existsSync(at("places", "old", mine)));
});