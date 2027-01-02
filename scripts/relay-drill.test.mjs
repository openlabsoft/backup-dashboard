// Run after build with node --test scripts/relay-drill.test.mjs. Only made-up backups and virtual PCs, and never Docker itself. The other PC is not there: what is asked of it is looked at.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const home = await mkdtemp(join(import.meta.dirname, "fake-relay-drill-")), at = (...p) => join(home, ...p), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc";
after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
process.env.BACKUP_DATA_DIR = at("data");
for (const dir of ["data", "a", "b", "tests"]) await mkdir(at(dir));
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`), stub = (name, more) => { lib(name); require.cache[require.resolve(`../dist/lib/${name}.js`)] = { loaded: true, exports: { ...lib(name), ...more } }; };
const iso = (day) => new Date(Date.UTC(2026, 0, day, 7)).toISOString();
let online = true, reply = () => ({ status: 404 }), there = { jobs: [], phone: {} }, docker = { state: "off" };
const asked = [];
stub("pcs", { farView: () => ({ online }), stateOf: () => there, through: async (...all) => { asked.push(all); return reply(...all); } });
stub("drill-box", { lookFor: async (_type, _version, more) => ({ ...docker, ...(more && { used: 7 }) }) });
for (const key of Object.keys(require.cache)) if (/[\\/]lib[\\/](relay-\w+|drill(-(?!box)\w+)?|test-hub)\.js$/.test(key)) delete require.cache[key];

const card = (id, more) => ({ id, name: id, type: "folder", method: "copy", source: at("original"), dest: at("a"), keep: 5, days: 1, enabled: false, address: "", program: "", ...more });
const NAMES = [5, 6].map((d) => `mock-2026010${d}-070000`), jobs = [card("never"), card("main", { more: [{ id: "b", dest: at("b") }], drill: { days: 7, time: "04:00", from: iso(7), dir: at("tests") } }), card("sync", { method: "sync" }), card("git", { type: "gitea", method: undefined, drillWay: { how: "docker" } })];
await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, autoDrillsReset: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] }, jobs, state: Object.fromEntries(jobs.map(({ id }) => [id, { lastSuccess: iso(6), status: "ok" }])), notify: { phone: { on: true, show: true, list: [] } } }));
const { read, update, addLog } = lib("store"), { drillFor, drillRead, drillState, drillsNow, calm } = lib("relay-drill"), { saveNotify, notifyView } = lib("notify"), { saveMarker } = lib("marker");
for (const [place, folder] of [["first", "a"], ["b", "b"]]) {
  for (const name of NAMES) { await mkdir(at(folder, name)); await writeFile(at(folder, name, "sample.txt"), place); }
  await saveMarker({ ...jobs[1], dest: at(folder), more: undefined }, { jobId: "main", type: "folder", source: jobs[1].source, snapshots: NAMES });
}
await update((d) => NAMES.forEach((name, i) => addLog(d, "main", { ok: true, at: iso(5 + i), message: name, size: 5, names: { first: name, b: name } })));
await update((d) => addLog(d, "git", { ok: true, at: iso(6), message: "git-20260106-070000.zip", size: 5, maker: "1.22.0" }));

const ko = { tr: (text) => text, language: "ko" };
const ask = async (what, request = {}, world) => drillRead(await read(), { page: 1, ask: what, ...request }, ko, world), act = (request, world) => drillFor({ pc: PC, card: "main", act: "now", at: new Date().toISOString(), ...request }, "폰 (Test)", world);
const state = async (world) => drillState(await read(), world);
const over = async () => { for (let i = 0; i < 400; i++) { const { now, waits } = await state(); if (!now.length && !waits.length) return; await wait(20); } assert.fail("did not end"); };

test("beginning and stopping is off until it is switched on, looking is not", async () => {
  assert.equal(notifyView((await read()).notify).phone.drill, false);
  assert.equal((await state()).can, false);
  for (const what of ["now", "stop"]) assert.deepEqual(await act({ act: what }), { state: "refused", why: "폰에서 복원 테스트 꺼짐" });
  assert.equal((await ask("cards", { pc: PC })).total, 4);
  await update((d) => { d.notify.phone.ip = { on: true }; });
  await saveNotify("phone", { show: true });
  assert.equal((await read()).notify.phone.drill, false);
  await saveNotify("phone", { drill: true });
  assert.equal((await state()).can, true);
});

test("the cards, and what is ready", async () => {
  const { data } = await ask("cards", { pc: PC });
  assert.deepEqual(data.map(({ id, n, why, docker, way, noDocker }) => [id, n, why, docker, noDocker, way.how]), [["never", 0, undefined, true, undefined, "unzip"], ["main", 0, undefined, true, undefined, "unzip"], ["git", 0, undefined, true, undefined, "docker"], ["sync", 0, "동기화 백업은 복원 테스트 없음", false, "동기화 백업은 복원 테스트 없음", "unzip"]]);
  const { data: ready } = await ask("ready", { pc: PC, card: "main" });
  assert.deepEqual([ready.why, ready.files.map(({ name, size, where }) => [name, size, where])], [undefined, NAMES.toReversed().map((name) => [name, 5, [at("a"), at("b")]])]);
  const { data: one } = await ask("ready", { pc: PC, card: "main", made: iso(5), place: "b", stored: NAMES[0] });
  assert.deepEqual([one.scoped, one.place, one.files.length, one.all.length, one.all[0].where.length], [true, "b", 1, 2, 2]);
  assert.equal((await ask("ready", { pc: PC, card: "never" })).data.why, "테스트할 백업 파일 없음");
  await assert.rejects(ask("ready", { pc: PC, card: "none" }), /없는 백업/);
  await assert.rejects(ask("ready", { pc: PC, card: "../main" }), /없는 백업/);
  await assert.rejects(ask("ready", { card: "main" }));
});

test("one is begun, followed and written down", async () => {
  const { rev } = await state();
  assert.equal((await state()).rev, rev);
  const answers = await Promise.all([act({ at: new Date().toISOString(), made: iso(5), place: "b", stored: NAMES[0] }), act({ at: new Date().toISOString(), made: iso(5), place: "b", stored: NAMES[0] })]);
  assert.deepEqual(answers.map((a) => a.state).sort(), ["ok", "refused"]);
  await over();
  assert.notEqual((await state()).rev, rev);
  const { data: [r], total } = await ask("page", { pc: PC });
  assert.deepEqual([total, r.job, r.result, r.nth, r.place, r.file, r.by, r.pc, r.steps.length > 3], [1, "main", "ok", 1, "b", NAMES[0], "폰 (Test)", PC, true]);
  await act({});
  await over();
  const line = (await ask("lines", { pc: PC })).data[0];
  assert.deepEqual([line.id, line.period, line.n, line.dots.map(({ nth, result }) => [nth, result]), line.places.map(({ name, result }) => [name, result]), Number.isFinite(Date.parse(line.next))], ["main", "7일마다 오전 4:00", 2, [[2, "ok"], [1, "ok"]], [[at("a"), "ok"], [at("b"), "ok"]], true]);
  assert.deepEqual((await ask("cards", { pc: PC })).data.map(({ id }) => id), ["never", "git", "main", "sync"]);
  const { data: sums } = await ask("sums", { pc: PC, card: "main" });
  assert.deepEqual([sums.all, sums.results], [{ n: 2, last: line.last }, { ok: { n: 2, last: line.last } }]);
  assert.equal((await ask("page", { pc: PC, result: "failed" })).total, 0);
  await assert.rejects(ask("page", { pc: PC, result: "none" }));
  // Other settings of the test are another state too.
  const before = (await state()).rev;
  await update((d) => { d.jobs[1].drill.days = 1; });
  assert.notEqual((await state()).rev, before);
  assert.equal((await ask("lines", { pc: PC })).data[0].period, "매일 오전 4:00");
});

test("what stands in its way is told, and nothing begins", async () => {
  const why = async (request) => { const said = await act(request); assert.equal(said.state, "refused"); return said.why; };
  assert.equal(await why({ card: "never" }), "테스트할 백업 파일 없음");
  assert.equal(await why({ card: "sync" }), "동기화 백업은 복원 테스트 없음");
  assert.equal(await why({ how: "docker" }), "도커 꺼짐");
  assert.equal(await why({ how: "other" }), "잘못된 설정");
  assert.equal(await why({ act: "remove" }), "처리 실패");
  assert.equal(await why({ card: "none" }), "없는 백업");
  assert.deepEqual([(await state()).now, (await state()).waits], [[], []]);
  const { data } = await ask("docks", { pc: PC, card: "git" });
  assert.equal(data.pcs[0].system, process.platform === "win32" ? "windows" : process.platform === "darwin" ? "mac" : "linux");
  assert.deepEqual(data.pcs.map(({ id }) => id), ["", FAR]);
  assert.deepEqual([(await ask("docks", { pc: PC, card: "git", dock: "" })).data.why, (await ask("docks", { pc: PC, card: "sync" })).data], ["도커 꺼짐", { pcs: [], why: "동기화 백업은 복원 테스트 없음" }]);
  docker = { state: "ok", pull: 0 };
  const look = (await ask("docks", { pc: PC, card: "git", dock: "" })).data;
  assert.deepEqual([look.state, look.why, "used" in look], ["ok", undefined, false]);
  assert.equal((await ask("docks", { pc: PC, card: "git", dock: "", more: true })).data.used, 7);
  // No test runs, so there is no container. Looking does not need the switch.
  await update((d) => { d.notify.phone.drill = false; });
  assert.deepEqual((await ask("box", { pc: PC, card: "git" })).data, { seen: null });
  await update((d) => { d.notify.phone.drill = true; });
  await assert.rejects(ask("box", { pc: PC, card: "no-such" }), /없는 백업/);
});

test("on another PC", async () => {
  const records = Array.from({ length: 35 }, (_, i) => ({ id: `r${i}`, job: "far", name: "Old name", type: "folder", result: i ? "ok" : "failed", at: iso(40 - i), durationMs: 5, message: i ? "" : "broken", place: "first", steps: [] }));
  there = { jobs: [card("far", { name: "Far", lastSuccess: iso(6), log: [], drilling: { share: 0.5, at: iso(50), where: "x", steps: [], done: 1, total: 2 } }), card("next", { lastSuccess: iso(6), log: [] })], phone: { drills: { waits: ["next"], rev: "one" } } };
  reply = (_pc, _level, _method, url) => ({ status: 200, body: url.startsWith("/api/drills?") ? { records, more: false, waits: ["next"], left: [{ job: "next", bytes: 7 }] } : url.includes("/ready") ? { files: [{ at: iso(6), name: "x.zip", places: ["first"] }], dir: "", file: iso(6) } : { ok: true } });
  const now = await state();
  assert.deepEqual([now.now.map(({ pc, card, share }) => [pc, card, share]), now.waits], [[[FAR, "far", 0.5]], [{ pc: FAR, card: "next", name: "next" }]]);
  assert.equal("share" in JSON.parse(JSON.stringify(calm(now))).now[0], false);
  const page = await ask("page", { page: 2, pcs: [FAR] });
  assert.deepEqual([page.pages, page.total, page.data.length, page.data[0].nth, page.data[0].name], [2, 35, 5, 5, "Far"]);
  assert.equal((await ask("page")).total, 37);
  assert.equal((await ask("lines", { pc: FAR })).data.find(({ id }) => id === "next").left, 7);
  // Its records are only asked for again when it says that there are others.
  const many = () => asked.filter(([, , , url]) => url.startsWith("/api/drills?")).length, was = many();
  await ask("sums", { pc: FAR });
  assert.equal(many(), was);
  there.phone.drills.rev = "two";
  await ask("sums", { pc: FAR });
  assert.equal(many(), was + 1);
  assert.notEqual((await state()).rev, now.rev);

  const seen = { name: "backup-dashboard-drill-0123456789ab", id: "0123456789ab", image: "gitea/gitea:1.24.2", state: "running", began: iso(50), cpu: 3.5, memory: 5, most: 9, free: 7 }, usual = reply, box = async () => (await ask("box", { pc: FAR, card: "far" })).data;
  reply = () => ({ status: 200, body: { seen } });
  assert.deepEqual(await box(), { seen });
  assert.deepEqual(asked.at(-1).slice(0, 4), [FAR, "view", "GET", "/api/drills/far/box"]);
  reply = () => ({ status: 200, body: { seen: null } });
  assert.deepEqual(await box(), { seen: null });
  reply = () => ({ status: 404 }); // an older version
  assert.deepEqual(await box(), { seen: null });
  reply = () => { throw new Error("x"); };
  assert.deepEqual(await box(), { seen: null });
  online = false;
  assert.deepEqual(await box(), { seen: null });
  online = true;
  there.jobs.push(card("dock", { type: "gitea", drillDocker: true, lastSuccess: iso(6), log: [] }));
  reply = () => ({ status: 200, body: { state: "ok", used: 7 } });
  assert.equal((await ask("docks", { pc: FAR, card: "dock", dock: "", more: true })).data.used, 7);
  assert.match(asked.at(-1)[3], /^\/api\/drills\/dock\/dock\?dock=&more=yes$/);
  await ask("docks", { pc: FAR, card: "dock", dock: "" });
  assert.doesNotMatch(asked.at(-1)[3], /more/);
  there.jobs.pop();
  reply = usual;

  assert.deepEqual(await act({ pc: FAR, card: "far", made: iso(6) }), { state: "ok" });
  const [pc, level, method, url, body] = asked.at(-1);
  assert.deepEqual([pc, level, method, url, body.at], [FAR, "edit", "POST", "/api/drills/far/now", iso(6)]);
  assert.deepEqual(await act({ pc: FAR, card: "far", act: "stop" }), { state: "ok" });
  assert.equal(asked.at(-1)[3], "/api/drills/far/stop");
  // An older version does not know of a chosen store: it would test another file.
  assert.deepEqual(await act({ pc: FAR, card: "far", made: iso(6), place: "b", stored: "x.zip" }), { state: "refused", why: "연결된 PC 버전업 필요" });
  reply = () => ({ status: 400, body: { error: "이미 테스트 중이거나 차례를 기다리는 중" } });
  assert.match((await act({ pc: FAR, card: "far" })).why, /이미 테스트 중/);
  reply = () => { throw new Error("x"); };
  assert.equal((await act({ pc: FAR, card: "far" })).why, "PC 연결 끊김");
  online = false;
  assert.equal((await act({ pc: FAR, card: "far" })).why, "PC 연결 끊김");
  const rest = await ask("page");
  assert.deepEqual([rest.total, rest.cut, rest.partial], [2, [FAR], true]);
});

test("on a virtual PC", async () => {
  const { begin, make } = lib("virtual/run"), { World } = lib("virtual/world");
  await update((d) => { d.dev = true; });
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 1, cards: 3, runs: 40, files: 2, drills: true, troubles: [] });
  const [{ id: pc }] = world.pcs, cards = (await ask("cards", { pc }, world)).data, one = cards.find((c) => !c.why), its = { pc, card: one.id };
  assert.ok(one.n > 0 && (await ask("page", its, world)).data[0].nth === one.n);
  assert.equal((await ask("lines", { pc }, world)).data.find(({ id }) => id === one.id).dots[0].nth, one.n);
  assert.ok((await ask("ready", its, world)).data.files[0].where[0]);
  assert.deepEqual((await ask("box", its, world)).data, { seen: null });
  const { rev } = await state(world);
  assert.deepEqual(await act(its, world), { state: "ok" });
  assert.match((await act(its, world)).why, /이미/);
  const { now, waits } = drillsNow(await read(), { pc }, world);
  assert.equal(now.length + waits.length, 1);
  for (let i = 0; i < 300 && !drillsNow(await read(), { pc }, world).now.length; i++) await wait(20);
  assert.deepEqual(await act({ ...its, act: "stop" }, world), { state: "ok" });
  assert.notEqual((await state(world)).rev, rev);
  const [last] = (await ask("page", its, world)).data;
  assert.deepEqual([last.result, last.nth], ["stopped", one.n + 1]);
  assert.equal((await act({ pc: PC, card: one.id }, world)).state, "refused");
  clearInterval(world.timer);
});
