// Run after build with node --test scripts/relay-add.test.mjs. Only made-up folders and virtual PCs. The other PC is not there: what is asked of it is looked at.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import test from "node:test";

const root = await realpath(await mkdtemp(join(tmpdir(), "fake-relay-add-"))), at = (...p) => join(root, ...p), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc";
Object.assign(process.env, { BACKUP_DATA_DIR: at("data"), PORT: "3994" });
test.after(() => rm(root, { recursive: true, force: true }));
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
let reply, line = true;
const asked = [], key = require.resolve("../dist/lib/pcs.js");
require.cache[key] = { loaded: true, exports: { ...lib("pcs"), farView: () => ({ online: true }), stateOf: () => ({ jobs: [] }), through: async (...all) => { if (!line) throw new Error("x"); asked.push(all); return reply; } } };
for (const name of ["relay-pcs", "relay-explore", "relay-add"]) delete require.cache[require.resolve(`../dist/lib/${name}.js`)];

for (const dir of ["data", "game/art", "other", "shelf", "used", "old/inner"]) await mkdir(at(dir), { recursive: true });
await writeFile(at("game", "a.bin"), "12345");
await writeFile(at("game", "art", "b.bin"), "123");
await writeFile(at("other", "c.bin"), "1");
const card = { id: "card", type: "folder", method: "zip", name: "Used", source: at("other"), dest: at("used"), prefix: "game", address: "", program: "", days: 1, time: "02:00", keep: 3, enabled: false };
const google = { clientId: "1-x.apps.googleusercontent.com", clientSecret: "made-up", folder: "https://drive.google.com/drive/folders/madeupmadeupmadeup" };
await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] }, jobs: [card], state: {},
  depots: [{ id: "shelf", name: "Shelf", dest: at("shelf") }, { id: "cloud", name: "", dest: "", drive: google }, { id: "keep", name: "", dest: at("old"), copy: true }], notify: { phone: { on: true, show: true, files: false, list: [] } } }));
const { read, update } = lib("store"), { addFor, addRead, addPeer } = lib("relay-add"), { exploreRead, explorePeer } = lib("relay-explore"), { saveNotify, notifyView } = lib("notify");
const good = { source: at("game"), store: "shelf", weekdays: [1, 3], time: "21:30", keep: 3, name: "My game" };
const add = async (body, world) => addFor(await read(), { pc: PC, ...good, ...body }, "폰 (Test)", world);
const refused = async (body, where, why) => { const jobs = (await read()).jobs.length, said = await add(body); assert.deepEqual([said.state, said.at], ["refused", where], JSON.stringify(said)); assert.match(said.why, why); assert.equal((await read()).jobs.length, jobs); };
const pick = async (body) => (await exploreRead(await read(), { pc: PC, pick: true, ...body })).data;

test("it is off until it is switched on", async () => {
  const off = /폰에서 백업 추가 꺼짐/;
  assert.equal(notifyView((await read()).notify).phone.add, false);
  assert.match((await add({})).why, off);
  await assert.rejects(addRead(await read(), { pc: PC }), off);
  await assert.rejects(pick({ ask: "roots" }), off);
  await update((d) => { d.notify.phone.ip = { on: true }; });
  await saveNotify("phone", { show: true });
  assert.equal((await read()).notify.phone.add, false);
  await saveNotify("phone", { add: true });
  const { add: now, files } = notifyView((await read()).notify).phone;
  assert.deepEqual([now, files, lib("relay-pcs").summary(await read(), (text) => text).add], [true, false, true]);
});

test("the stores, and only the folders", async () => {
  const { stores } = (await addRead(await read(), { pc: PC })).data;
  assert.deepEqual(stores.map(({ id, name, path, no }) => [id, name, path, no]), [["shelf", "Shelf", at("shelf"), undefined], ["cloud", "백업 저장소 2", "", "구글 드라이브 연결 안 됨"]]);
  assert.ok(stores[0].free > 0 && stores[1].cloud.kind === "google" && !JSON.stringify(stores).includes("made-up"));
  const { drives } = await pick({ ask: "roots" });
  assert.ok(drives.length && drives.every((one) => !one.cloud));
  const page = await pick({ ask: "list", path: at("game") });
  assert.deepEqual([page.total, page.entries.map((one) => [one.name, one.folder])], [1, [["art", true]]]);
  await assert.rejects(pick({ ask: "about", path: at("game", "a.bin") }), /폴더만/);
  await assert.rejects(pick({ ask: "list", path: "cloud:cloud" }), /폴더만/);
  // Everything else stays off.
  await assert.rejects(exploreRead(await read(), { pc: PC, ask: "list", path: at("game") }), /권한 없음/);
  assert.match((await explorePeer({ ask: "list", path: at("game"), pick: true, acts: true }, "", "x", (level) => level === "view")).why, /권한 없음/);
});

test("looking at it changes nothing", async () => {
  const jobs = (await read()).jobs, said = await add({ check: true, once: "only-a-question" });
  assert.deepEqual([said.state, said.size, said.files, said.id, said.notes], ["ok", 8, 2, undefined, []]);
  assert.ok(said.free > 0);
  assert.equal((await add({ check: true, store: undefined, dest: at("new", "place") })).state, "ok");
  assert.deepEqual([(await read()).jobs, existsSync(at("new")), await readdir(at("shelf"))], [jobs, false, []]);
  await mkdir(at("bare"));
  assert.deepEqual((await add({ check: true, source: at("bare") })).notes, ["폴더가 비어 있음"]);
});

test("what is wrong is told with its place, and nothing stays", async () => {
  for (const source of ["", "game", at("none"), at("game", "a.bin")]) await refused({ source }, "source", /./);
  await refused({ source: root }, "source", /중간 저장 폴더/);
  const dest = (to) => ({ store: undefined, dest: to });
  await refused(dest(at("game", "in")), "to", /서로 안에/);
  await refused(dest(parse(root).root), "to", /드라이브 맨 위/);
  await refused(dest(at("used")), "to", /"Used" 백업이 이미 쓰는/);
  await refused(dest(undefined), "to", /저장할 위치/);
  await refused({ dest: at("new") }, "to", /저장할 위치/);
  await refused({ store: "none" }, "to", /없는 공용/);
  await refused({ store: "keep" }, "to", /없는 공용/);
  await refused({ store: "cloud" }, "to", /연결 필요/);
  for (const plan of [{ time: "24:00" }, { weekdays: [] }, { weekdays: [7] }, { weekdays: undefined }, { days: 2 }, { weekdays: undefined, days: 0 }, { keep: 0 }, { keep: 101 }, { keep: "3" }]) await refused(plan, "plan", /./);
  await refused({ name: "  " }, "name", /이름/);
  assert.equal(existsSync(at("new")), false);
});

test("it is added once, as from the page", async () => {
  const [one, two] = await Promise.all([add({ once: "one-and-only" }), add({ once: "one-and-only" })]), again = await add({ once: "one-and-only" });
  assert.deepEqual([one.state, one.name, two, again], ["ok", "My game", one, one]);
  const d = await read(), job = d.jobs.find((j) => j.id === one.id);
  assert.equal(d.jobs.length, 2);
  assert.deepEqual([job.draft, job.enabled, job.method, job.weekdays, job.time, job.keep, job.retryMinutes, job.depot, job.dest, job.source, job.prefix, job.drill], [undefined, true, "zip", [1, 3], "21:30", 3, 30, { id: "shelf", sub: "My game" }, at("shelf", "My game"), at("game"), "game-02", undefined]);
  assert.deepEqual([d.acts[0].text, d.acts[0].by], ["새로 추가", "폰 (Test)"]);
  // Called the same: another folder in the store.
  const next = await add({ once: "another-one", weekdays: undefined, days: 5 }), more = (await read()).jobs.find((j) => j.id === next.id);
  assert.deepEqual([more.depot.sub, more.days, more.weekdays], ["My game 2", 5, undefined]);
  // Something lies there already that no card knows.
  await mkdir(at("shelf", "Alien"));
  await writeFile(at("shelf", "Alien", "x.txt"), "x");
  assert.equal((await read()).jobs.find((j) => j.name === "Alien"), undefined);
  const alien = await add({ name: "Alien" });
  assert.equal((await read()).jobs.find((j) => j.id === alien.id).depot.sub, "Alien 2");
  // A folder of its own is made.
  const own = await add({ store: undefined, dest: at("new", "place"), name: "Own" });
  assert.deepEqual([own.state, existsSync(at("new", "place")), (await read()).jobs.find((j) => j.id === own.id).dest], ["ok", true, at("new", "place")]);
});

test("on another PC", async () => {
  const far = (body) => add({ pc: FAR, once: "far-away-1", ...body });
  reply = { status: 200, body: { result: { state: "ok", id: "x", name: "My game" } } };
  assert.deepEqual(await far(), { state: "ok", id: "x", name: "My game" });
  const [pc, level, method, url, { body }] = asked.at(-1);
  assert.deepEqual([pc, level, method, url, body.what, body.source, body.once], [FAR, "edit", "POST", "/api/jobs/phone-add", "add", at("game"), "far-away-1"]);
  reply = { status: 404 };
  assert.deepEqual(await far(), { state: "refused", why: "연결된 PC 버전업 필요" });
  reply = { status: 200, body: { result: { page: 1, data: { entries: [] } } } }; // an older one does not know of pick
  await assert.rejects(pick({ pc: FAR, ask: "list", path: at("game") }), /버전업/);
  line = false;
  assert.deepEqual(await far(), { state: "refused", why: "PC 연결 끊김" });
  // There.
  assert.equal((await addPeer({ what: "stores" })).result[0].id, "shelf");
  assert.equal((await addPeer({ what: "add", ...good, check: true })).result.state, "ok");
});

test("on a virtual PC", async () => {
  const { begin, make } = lib("virtual/run"), { World } = lib("virtual/world");
  await update((d) => { d.dev = true; });
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 2, cards: 3, runs: 4, files: 2, drills: false, troubles: [] });
  const [{ id: pc }] = world.pcs, { stores } = (await addRead(await read(), { pc }, world)).data, store = stores.find((one) => !one.no && !one.cloud), cards = () => world.run(() => [...world.jobs.ids(pc)].length), many = cards();
  const wish = { pc, source: "D:\\프로젝트", store: store.id, once: "virtual-one" };
  assert.equal((await add({ ...wish, check: true }, world)).state, "ok");
  assert.equal((await add({ ...wish, source: "D:\\none" }, world)).at, "source");
  assert.equal((await add({ ...wish, store: "none" }, world)).at, "to");
  assert.equal(cards(), many);
  const one = await add(wish, world);
  assert.deepEqual([one.state, await add(wish, world), cards()], ["ok", one, many + 1]);
  const made = world.run(() => world.jobs.get(one.id));
  assert.deepEqual([made.name, !!made.draft, made.time, made.weekdays, made.depot.id], ["My game", false, "21:30", [1, 3], store.id]);
  assert.ok((await exploreRead(await read(), { pc, pick: true, ask: "list", path: "C:\\" }, world)).data.entries.every((e) => e.folder));
  clearInterval(world.timer);
});
