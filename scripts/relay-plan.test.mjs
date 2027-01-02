// Run after build with node --test scripts/relay-plan.test.mjs. Only made-up backups and virtual PCs. The other PC is not there: what is asked of it is looked at.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = await mkdtemp(join(tmpdir(), "fake-relay-plan-")), at = (...p) => join(root, ...p), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc";
Object.assign(process.env, { BACKUP_DATA_DIR: at("data"), BACKUP_QUIET_MS: "0" });
test.after(() => rm(root, { recursive: true, force: true }));
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
let online = true, line = true, reply;
const asked = [], key = require.resolve("../dist/lib/pcs.js");
require.cache[key] = { loaded: true, exports: { ...lib("pcs"), farView: () => ({ online }), stateOf: () => undefined, through: async (...all) => { if (!line) throw new Error("x"); asked.push(all); return reply; } } };
for (const one of Object.keys(require.cache)) if (/[\\/]lib[\\/]relay-\w+\.js$/.test(one)) delete require.cache[one];

const HOUR = 3600_000, DAY = 24 * HOUR, now = Date.now(), iso = (ms) => new Date(ms).toISOString();
const card = (id, name, more) => ({ id, type: "folder", method: "zip", name, source: at("game"), dest: at(id), prefix: id, address: "", program: "", weekdays: [1, 3], days: 0, time: "02:00", retryMinutes: 30, keep: 3, enabled: true, scheduledFrom: iso(now - 9 * DAY), ...more });
await mkdir(at("data"), { recursive: true });
await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] }, depots: [], notify: { phone: { on: true, show: true, ip: { on: true }, list: [] } },
  jobs: [card("game", "Game"), card("old", "Old", { weekdays: undefined, days: 1, time: undefined, retryMinutes: undefined }), card("half", "Half", { draft: true }), card("back", "Back", { returned: true })], state: { game: { status: "ok", lastSuccess: iso(now - HOUR), lastSuccessStart: iso(now - HOUR) } }, trials: { game: { ok: true } } }));
const { read, update } = lib("store"), { planFor, planRead, planPeer } = lib("relay-plan"), { saveNotify, notifyView } = lib("notify"), { nextTime } = lib("schedule");
const look = async (id = "game", body = {}, world) => (await planRead(await read(), { pc: PC, card: id, ...body }, world)).data, put = (body, world) => planFor({ pc: PC, card: "game", enabled: true, weekdays: [1, 3], time: "02:00", retry: 30, ...body }, "폰 (Test)", world);
const job = async (id = "game") => (await read()).jobs.find((one) => one.id === id);

test("it can be looked at at once, and changed once that is switched on", async () => {
  const { rev, next, zone, ...one } = await look();
  assert.deepEqual(one, { name: "Game", kind: "folder", plan: { enabled: true, weekdays: [1, 3], time: "02:00", retry: 30 } });
  assert.deepEqual([rev.length, Date.parse(next), zone], [12, nextTime(await job(), (await read()).state.game), -new Date(next).getTimezoneOffset() || 0]);
  assert.deepEqual((await look("old")).plan, { enabled: true, days: 1, time: "21:30", retry: 30 });
  assert.deepEqual([(await look("half")).no, (await look("back")).no], ["설정 필요", "되살린 카드 확인 필요"]);
  await assert.rejects(look("none"), /없는 백업/);
  const was = JSON.stringify((await read()).jobs);
  assert.deepEqual(await put({ rev, time: "03:00" }), { state: "refused", why: "폰에서 백업 일정 변경 꺼짐" });
  assert.equal(JSON.stringify((await read()).jobs), was);
  await saveNotify("phone", { plan: true });
  const { plan, stores, add } = notifyView((await read()).notify).phone;
  assert.deepEqual([plan, stores, add], [true, false, false]);
});

test("looking ahead saves nothing, and tells the same time as saving does", async () => {
  const { rev } = await look(), was = JSON.stringify(await read()), acts = (await read()).acts?.length ?? 0, wish = { rev, weekdays: undefined, days: 3, time: "05:15" };
  const ahead = await put({ ...wish, check: true });
  assert.equal(JSON.stringify(await read()), was);
  assert.equal(ahead.state, "ok");
  const said = await put(wish), its = await job();
  assert.deepEqual([said, Date.parse(said.next)], [ahead, nextTime(its, (await read()).state.game)]);
  assert.deepEqual([its.weekdays, its.days, its.time, its.enabled, its.keep, its.source], [undefined, 3, "05:15", true, 3, at("game")]);
  const d = await read();
  assert.deepEqual([d.acts[0].text, d.acts[0].by, d.acts.length - acts, !!d.trials.game], ["설정 변경 (일정)", "폰 (Test)", 1, true]);
  // The same order again, because the answer got lost.
  assert.deepEqual(await put(wish), said);
  assert.equal((await read()).acts.length, acts + 1);
});

test("one that was changed meanwhile is not overwritten", async () => {
  const { rev } = await look();
  assert.equal((await put({ rev, weekdays: [5], time: "06:00" })).state, "ok");
  const was = JSON.stringify((await read()).jobs), said = await put({ rev, weekdays: [6], time: "07:00" });
  assert.deepEqual([said.state, said.why, said.now.plan], ["refused", "그사이 일정이 바뀜", { enabled: true, weekdays: [5], time: "06:00", retry: 30 }]);
  assert.equal(JSON.stringify((await read()).jobs), was);
  assert.equal((await put({ rev, weekdays: [6], check: true })).state, "refused");
  assert.equal((await put({ rev: said.now.rev, weekdays: [6], time: "07:00" })).state, "ok");
});

test("off and on, and what happens after a failure", async () => {
  const same = { weekdays: [6], time: "07:00" };
  assert.deepEqual(await put({ ...same, rev: (await look()).rev, enabled: false }), { state: "ok" });
  assert.deepEqual([(await job()).enabled, (await look()).next, (await read()).acts[0].text], [false, undefined, "자동 백업을 꺼짐."]);
  assert.ok((await put({ ...same, rev: (await look()).rev, wait: true })).next);
  assert.deepEqual([(await job()).wait, (await read()).acts.slice(0, 2).map(({ text }) => text).sort()], [true, ["설정 변경 (일정)", "자동 백업을 켜짐."]]);
  await put({ ...same, rev: (await look()).rev, retry: 5 });
  assert.deepEqual([(await job()).wait, (await job()).retryMinutes], [undefined, 5]);
});

test("what the page refuses is refused, with the reason", async () => {
  const { rev } = await look(), was = JSON.stringify((await read()).jobs);
  for (const [body, why] of [[{ weekdays: [] }, /요일 필요/], [{ weekdays: [7] }, /요일 필요/], [{ weekdays: "x" }, /요일 필요/], [{ time: "" }, /시각 필요/], [{ time: "25:00" }, /시각이 올바르지/], [{ weekdays: undefined, days: 0 }, /1~365/], [{ weekdays: undefined, days: 366 }, /1~365/], [{ weekdays: undefined, days: "" }, /설정 필요/],
    [{ retry: 0 }, /1~10080/], [{ days: 3 }, /처리 실패/], [{ weekdays: undefined }, /처리 실패/], [{ enabled: undefined }, /처리 실패/], [{ card: "none" }, /없는 백업/], [{ card: "half" }, /설정 필요/], [{ card: "back" }, /되살린/]]) {
    for (const check of [true, undefined]) { const said = await put({ rev, time: "09:00", ...body, check }); assert.equal(said.state, "refused", JSON.stringify(body)); assert.match(said.why, why); }
  }
  assert.equal(JSON.stringify((await read()).jobs), was);
});

test("on another PC", async () => {
  reply = { status: 200, body: { result: { name: "Far" } } };
  assert.deepEqual(await look("x", { pc: FAR }), { name: "Far" });
  assert.deepEqual(asked.at(-1).slice(0, 5), [FAR, "edit", "POST", "/api/jobs/phone-plan", { body: { what: "look", card: "x" } }]);
  reply = { status: 200, body: { result: { state: "ok" } } };
  assert.deepEqual(await put({ pc: FAR, card: "x", rev: "r", check: true }), { state: "ok" });
  const { body } = asked.at(-1)[4];
  assert.deepEqual([body.what, body.card, body.rev, body.check, body.pc], ["put", "x", "r", true, undefined]);
  reply = { status: 404, body: {} };
  assert.deepEqual(await put({ pc: FAR, card: "x" }), { state: "refused", why: "연결된 PC 버전업 필요" });
  await assert.rejects(look("x", { pc: FAR }), /버전업 필요/);
  line = false;
  assert.equal((await put({ pc: FAR, card: "x" })).why, "PC 연결 끊김");
  online = false;
  await assert.rejects(look("x", { pc: FAR }), /연결 끊김/);
  // And the other way round: what this PC answers to the one that it is connected with.
  const { result } = await planPeer({ what: "look", card: "game" });
  assert.equal(result.name, "Game");
  assert.match((await planPeer({ what: "look", card: "none" })).why, /없는 백업/);
  assert.equal((await planPeer({ what: "put", card: "game", rev: result.rev, enabled: true, weekdays: [2], time: "01:00", retry: 5 })).result.state, "ok");
  assert.deepEqual((await job()).weekdays, [2]);
});

test("on a virtual PC", async () => {
  online = line = true;
  await update((d) => { d.dev = true; });
  const { begin, make } = lib("virtual/run"), { World } = lib("virtual/world"), world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 2, cards: 3, runs: 4, files: 2, drills: false, troubles: [] });
  const [{ id }] = world.pcs, one = world.run(() => [...lib("virtual/world").w.jobs.list(id)].find((j) => !j.draft));
  const on = { pc: id, card: one.id }, its = await look(one.id, { pc: on.pc }, world);
  assert.equal(its.virtual, true);
  assert.equal((await put({ ...on, rev: its.rev, weekdays: [0], time: "04:44" }, world)).state, "ok");
  const after = await look(one.id, { pc: on.pc }, world);
  assert.deepEqual([after.plan.weekdays, after.plan.time, new Date(after.next).getMinutes()], [[0], "04:44", 44]);
  await put({ ...on, rev: after.rev, weekdays: [0], time: "04:44", enabled: false }, world);
  assert.deepEqual([(await look(one.id, { pc: on.pc }, world)).next], [undefined]);
  await assert.rejects(look(one.id, { pc: on.pc }), /./);
  clearInterval(world.timer);
});
