// Run after build with node --test scripts/relay-stores.test.mjs. Only made-up folders and virtual PCs. The other PC is not there: what is asked of it is looked at.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import test from "node:test";

const root = await realpath(await mkdtemp(join(tmpdir(), "fake-relay-stores-"))), at = (...p) => join(root, ...p), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc";
Object.assign(process.env, { BACKUP_DATA_DIR: at("data"), PORT: "3993" });
test.after(() => rm(root, { recursive: true, force: true }));
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
let reply, online = true, line = true, there = { jobs: [], depots: [] };
const asked = [], key = require.resolve("../dist/lib/pcs.js");
require.cache[key] = { loaded: true, exports: { ...lib("pcs"), farView: () => ({ online }), stateOf: () => there, through: async (...all) => { if (!line) throw new Error("x"); asked.push(all); return reply; } } };
for (const one of Object.keys(require.cache)) if (/[\\/]lib[\\/]relay-\w+\.js$/.test(one)) delete require.cache[one];

for (const dir of ["data", "game", "shelf/Used", "spare", "old"]) await mkdir(at(dir), { recursive: true });
await writeFile(at("spare", "keep.txt"), "1");
const card = { id: "card", type: "folder", method: "zip", name: "Used", source: at("game"), dest: at("shelf", "Used"), depot: { id: "shelf-store", sub: "Used" }, prefix: "game", address: "", program: "", days: 1, time: "02:00", keep: 3, enabled: false };
const google = { clientId: "1-x.apps.googleusercontent.com", clientSecret: "made-up", folder: "https://drive.google.com/drive/folders/madeupmadeupmadeup" };
await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] }, jobs: [card], state: {},
  depots: [{ id: "keep-store", name: "", dest: at("old"), copy: true }, { id: "shelf-store", name: "Shelf", dest: at("shelf") }, { id: "cloud-store", name: "", dest: "", drive: google }, { id: "spare-store", name: "Spare", dest: at("spare") }], notify: { phone: { on: true, show: true, files: false, list: [] } } }));
const { read, update } = lib("store"), { storeFor, storesPeer, storesRead, storesState } = lib("relay-stores"), { exploreRead } = lib("relay-explore"), { saveNotify, notifyView } = lib("notify");
let nth = 0;
const act = (body, world) => storeFor({ pc: PC, once: `press-number-${++nth}`, ...body }, "폰 (Test)", world), rows = async (body = {}, world) => storesRead(await read(), { pc: PC, page: 1, ...body }, world);
const depot = async (id) => (await read()).depots.find((one) => one.id === id);
const refused = async (body, where, why) => { const was = JSON.stringify((await read()).depots), said = await act(body); assert.deepEqual([said.state, said.at], ["refused", where], JSON.stringify(said)); assert.match(said.why, why); assert.equal(JSON.stringify((await read()).depots), was); };

test("they can be looked at at once, and changed once it is switched on", async () => {
  const { data, total, cut } = await rows();
  assert.deepEqual([total, cut], [4, []]);
  assert.deepEqual(data.map(({ id, name, permanent, path, lacks, n, pc }) => [id, name, permanent, path, lacks, n, pc]), [["shelf-store", "Shelf", false, at("shelf"), undefined, 1, PC], ["cloud-store", "백업 저장소 2", false, "", "login", 0, PC], ["spare-store", "Spare", false, at("spare"), undefined, 0, PC], ["keep-store", "영구 저장소 1", true, at("old"), undefined, 0, PC]]);
  assert.deepEqual(data[0].uses, [{ card: "card", name: "Used", type: "folder", at: at("shelf", "Used") }]);
  assert.ok(!JSON.stringify(data).includes("made-up") && !JSON.stringify(data).includes("drive.google"));
  assert.equal(storesState(await read()).can, false);
  for (const what of ["add", "name", "move", "remove"]) assert.deepEqual(await act({ act: what, id: "spare-store", name: "x", dest: at("new") }), { state: "refused", why: "폰에서 공용 저장소 변경 꺼짐" });
  await assert.rejects(exploreRead(await read(), { pc: PC, pick: true, ask: "roots" }), /꺼짐/);
  await update((d) => { d.notify.phone.ip = { on: true }; });
  await saveNotify("phone", { stores: true });
  const { stores, add, files } = notifyView((await read()).notify).phone;
  assert.deepEqual([stores, add, files, storesState(await read()).can], [true, false, false, true]);
  assert.ok((await exploreRead(await read(), { pc: PC, pick: true, ask: "roots" })).data.drives.length);
});

test("a folder is added once, and only when nothing is wrong with it", async () => {
  await refused({ act: "add", name: " ", dest: at("new") }, "name", /이름 필요/);
  for (const dest of [undefined, "", "new", parse(root).root]) await refused({ act: "add", name: "New", dest }, "to", /./);
  await refused({ act: "add", name: "New", dest: at("spare", "keep.txt") }, "to", /파일/);
  assert.deepEqual(await act({ act: "add", check: true, name: "New", dest: at("new") }), { state: "ok" });
  assert.deepEqual([(await read()).depots.length, existsSync(at("new"))], [4, false]);
  const wish = { act: "add", name: "New disk", dest: at("new"), once: "one-and-only" }, rev = storesState(await read()).rev;
  const [one, two] = await Promise.all([act(wish), act(wish)]);
  assert.deepEqual([one.state, two, await act(wish)], ["ok", { state: "ok", id: one.id }, { state: "ok", id: one.id }]);
  const d = await read(), now = storesState(d);
  assert.deepEqual([d.depots.length, existsSync(at("new")), await depot(one.id)], [5, true, { id: one.id, name: "New disk", dest: at("new") }]);
  assert.deepEqual([d.acts[0].text, d.acts[0].by, now.n[PC], now.rev !== rev], ["공용 백업 저장소 등록 New disk", "폰 (Test)", 5, true]);
  // The other kind, in the same folder as another one: that is only told.
  const keep = await act({ act: "add", copy: true, name: "Vault", dest: at("old") });
  assert.deepEqual([keep.same, (await depot(keep.id)).copy], [["영구 저장소 1"], true]);
});

test("a name can always be changed, a place only while nothing uses it", async () => {
  assert.equal((await act({ act: "name", id: "shelf-store", name: " My\nshelf " })).state, "ok");
  assert.equal((await act({ act: "name", id: "cloud-store", name: "Team" })).state, "ok");
  assert.deepEqual([(await depot("shelf-store")).name, (await depot("cloud-store")).name], ["Myshelf", "Team"]);
  await refused({ act: "name", id: "shelf-store", name: "" }, "name", /이름 필요/);
  await refused({ act: "move", id: "shelf-store", dest: at("else") }, undefined, /쓰는 백업이 있어 PC에서만/);
  await refused({ act: "remove", id: "shelf-store" }, undefined, /쓰는 백업이 있어 삭제 불가/);
  await refused({ act: "move", id: "cloud-store", dest: at("else") }, undefined, /클라우드는 PC에서만/);
  await refused({ act: "remove", id: "cloud-store" }, undefined, /클라우드는 PC에서만/);
  await refused({ act: "move", id: "none", dest: at("else") }, undefined, /없는 공용/);
  await refused({ act: "move", id: "spare-store", dest: parse(root).root }, "to", /드라이브 맨 위/);
  await refused({ act: "other", id: "spare-store" }, undefined, /처리 실패/);
  assert.equal((await act({ act: "move", id: "spare-store", dest: at("else"), check: true })).state, "ok");
  assert.deepEqual([(await depot("spare-store")).dest, existsSync(at("else"))], [at("spare"), false]);
  assert.equal((await act({ act: "move", id: "spare-store", dest: at("else") })).state, "ok");
  assert.deepEqual([await depot("spare-store"), existsSync(at("else")), await readdir(at("spare"))], [{ id: "spare-store", name: "Spare", dest: at("else") }, true, ["keep.txt"]]);
  await act({ act: "move", id: "spare-store", dest: at("spare") });
  assert.equal((await act({ act: "remove", id: "spare-store" })).state, "ok");
  assert.deepEqual([await depot("spare-store"), await readdir(at("spare"))], [undefined, ["keep.txt"]]); // only from the list
});

test("on another PC", async () => {
  there = { jobs: [], depots: [{ id: "far-store-1", title: "Far", copy: false, dest: "E:\\far", lacks: "", uses: [], room: { free: 5, total: 9 } }, { id: "far-store-2", title: "Cloud", copy: true, dest: "", drive: google, lacks: "", uses: [] }] };
  reply = { status: 200, body: { accounts: { "store far-store-2": "someone@example.com" } } };
  const { data } = await rows({ pc: FAR });
  assert.deepEqual(data.map(({ name, free, size, cloud, pc }) => [name, free, size, cloud, pc]), [["Far", 5, 9, undefined, FAR], ["Cloud", undefined, undefined, { kind: "google", account: "someone@example.com" }, FAR]]);
  reply = { status: 200, body: { result: { state: "ok", id: "x" } } };
  assert.deepEqual(await act({ pc: FAR, act: "name", id: "far-store-1", name: "New" }), { state: "ok", id: "x" });
  const [pc, level, method, url, { body }, way] = asked.at(-1);
  assert.deepEqual([pc, level, method, url, body.act, body.id, body.name, way], [FAR, "admin", "POST", "/api/depots/phone", "name", "far-store-1", "New", "phone"]);
  reply = { status: 404 };
  assert.deepEqual(await act({ pc: FAR, act: "name", id: "far-store-1", name: "New" }), { state: "refused", why: "연결된 PC 버전업 필요" });
  line = false;
  assert.deepEqual(await act({ pc: FAR, act: "name", id: "far-store-1", name: "New" }), { state: "refused", why: "PC 연결 끊김" });
  assert.deepEqual((await rows({ pc: FAR })).data[1].cloud, { kind: "google" });
  online = false;
  await assert.rejects(rows({ pc: FAR }), /연결 끊김/);
  assert.deepEqual((await rows({ pc: undefined })).cut, [FAR]);
  online = line = true;
  assert.equal((await storesPeer({ act: "name", id: "shelf-store", name: "Here" })).result.state, "ok");
  assert.equal((await depot("shelf-store")).name, "Here");
});

test("on a virtual PC", async () => {
  const { begin, make } = lib("virtual/run"), { World } = lib("virtual/world");
  await update((d) => { d.dev = true; });
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 2, cards: 3, runs: 4, files: 2, drills: false, troubles: [] });
  const [{ id: pc }] = world.pcs, all = async () => (await rows({ pc }, world)).data, first = await all(), real = (await read()).depots;
  assert.ok(first.some((one) => one.n > 0) && first.some((one) => one.permanent) && storesState(await read(), world).n[pc] === first.length);
  const wish = { pc, act: "add", name: "Made up", dest: "D:\\프로젝트", once: "virtual-one" }, one = await act(wish, world);
  assert.deepEqual([one.state, await act(wish, world), (await all()).length], ["ok", one, first.length + 1]);
  assert.equal((await act({ ...wish, once: "virtual-two", dest: "D:\\none" }, world)).at, "to");
  assert.equal((await act({ pc, act: "name", id: one.id, name: "Other" }, world)).state, "ok");
  assert.equal((await all()).find(({ id }) => id === one.id).name, "Other");
  const used = first.find((its) => its.n && !its.cloud);
  for (const what of ["move", "remove"]) assert.match((await act({ pc, act: what, id: used.id, dest: "D:\\프로젝트" }, world)).why, /쓰는 백업/);
  assert.equal((await act({ pc, act: "remove", id: one.id }, world)).state, "ok");
  assert.deepEqual([(await all()).length, (await read()).depots], [first.length, real]);
  clearInterval(world.timer);
});
