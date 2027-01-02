// Run after build with node --test scripts/relay-unlink.test.mjs. Only made-up PCs, that were never connected.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = await realpath(await mkdtemp(join(tmpdir(), "fake-relay-unlink-"))), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "7f9619ff-8b86-4d01-b42d-00cf4fc964ff";
Object.assign(process.env, { BACKUP_DATA_DIR: root, PORT: "3994" });
test.after(() => rm(root, { recursive: true, force: true }));
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
await mkdir(root, { recursive: true });
const card = { id: "card", type: "folder", method: "zip", name: "Card", source: join(root, "a"), dest: join(root, "b"), days: 1, time: "02:00", keep: 3, enabled: false };
// The id of the first main PC is what this PC is called for the phone too.
await writeFile(join(root, "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { key: "k", list: [{ id: "one", name: "One", secret: "s" }, { id: "two", name: "Two", secret: "s" }] },
  bosses: [{ id: PC, name: "Main", key: "x", secret: "s", addresses: [] }, { id: "boss-two", name: "Main 2", key: "y", secret: "s", addresses: [] }], jobs: [card], state: {}, notify: { phone: { on: true, show: true, ip: { on: true }, list: [] } } }));
const pcs = lib("pcs"), told = new Map(), key = require.resolve("../dist/lib/pcs.js");
require.cache[key] = { loaded: true, exports: { ...pcs, stateOf: (id) => told.get(id), farView: (its) => ({ ...pcs.farView(its), online: told.has(its.id) }) } };
for (const one of Object.keys(require.cache)) if (/[\\/]lib[\\/]relay-[\w-]+\.js$/.test(one)) delete require.cache[one];
const { read } = lib("store"), { unlinkFor } = lib("relay-unlink"), { busyCount, summary } = lib("relay-pcs"), { saveNotify, notifyView } = lib("notify");
const cut = (pc, side = "worker", act = "cut") => unlinkFor({ kind: "pcs", act, pc, side }, "폰 (Test)"), no = (why) => ({ state: "refused", why });
const left = async () => { const d = await read(); return [d.pcs.list.map(({ id }) => id), d.bosses.map(({ id }) => id)]; };

test("only once it is switched on, and only what there is", async () => {
  const all = await left();
  assert.equal(summary(await read(), (text) => text).unlink, false);
  for (const side of ["worker", "boss"]) assert.deepEqual(await cut(side === "worker" ? "one" : PC, side), no("폰에서 PC 연결 끊기 꺼짐"));
  await saveNotify("phone", { unlink: true });
  const { unlink, stores } = notifyView((await read()).notify).phone;
  assert.deepEqual([unlink, stores, summary(await read(), (text) => text).unlink], [true, false, true]);
  assert.deepEqual(await cut(PC), no("이 PC는 연결을 끊을 수 없음"));
  for (const [pc, side] of [["none", "worker"], ["none", "boss"], ["one", "boss"], ["boss-two", "worker"]]) assert.deepEqual(await cut(pc, side), no("없는 PC"));
  for (const all of [["one", "other"], ["one", "worker", "add"], ["", "worker"], [["one"], "worker"]]) assert.deepEqual(await cut(...all), no("처리 실패"));
  const { begin, make } = lib("virtual/run"), { World } = lib("virtual/world"), world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 1, cards: 1, runs: 1, files: 1, drills: false, troubles: [] });
  assert.deepEqual(await cut(world.pcs[0].id), no("가상 PC는 연결을 끊을 수 없음"));
  clearInterval(world.timer);
  assert.deepEqual(await left(), all);
});

test("how many backups run or wait there", async () => {
  const jobs = [{ ...card, status: "running" }, { ...card, id: "b", status: "queued" }, { ...card, id: "c", status: "ok" }, { ...card, id: "d", status: "waiting" }];
  assert.equal(busyCount(await read(), "one"), 0);
  told.set("one", { jobs });
  assert.deepEqual([busyCount(await read(), "one"), busyCount(await read(), "two"), busyCount(await read(), PC)], [2, 0, 0]);
});

test("one of each kind is cut, once, and nothing else changes", async () => {
  told.set("one", { jobs: [], phone: { id: FAR } }); // for the phone it is called what it calls itself
  assert.deepEqual(await cut("one"), no("없는 PC"));
  const both = await Promise.all([cut(FAR), cut(FAR)]);
  assert.deepEqual(both.map(({ state }) => state).sort(), ["ok", "refused"]);
  assert.deepEqual(await left(), [["two"], [PC, "boss-two"]]);
  let d = await read();
  assert.deepEqual([d.pcs.gone, d.acts[0].text, d.acts[0].by, d.jobs.length], [["one"], "One PC 연결 끊음", "폰 (Test)", 1]); // it hears of it when it comes back
  assert.deepEqual(await cut(PC, "boss"), { state: "ok" });
  d = await read();
  assert.deepEqual([await left(), d.acts[0].text, d.acts[0].by, d.relay.pc], [[["two"], ["boss-two"]], "본부 PC와 연결 끊음 (Main)", "폰 (Test)", PC]);
  assert.deepEqual(await cut(PC, "boss"), no("없는 PC"));
});
