// Run after build with node --test scripts/relay-month.test.mjs. Only made-up backups and virtual PCs. The other PC is not there: what is asked of it is looked at.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = await mkdtemp(join(tmpdir(), "fake-relay-month-")), at = (...p) => join(root, ...p), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc";
process.env.BACKUP_DATA_DIR = at("data");
test.after(() => rm(root, { recursive: true, force: true }));
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
let online = true, line = true, reply, there = { jobs: [] };
const asked = [], key = require.resolve("../dist/lib/pcs.js");
require.cache[key] = { loaded: true, exports: { ...lib("pcs"), farView: () => ({ online }), stateOf: () => there, through: async (...all) => { if (!line) throw new Error("x"); asked.push(all); return reply(new URL(all[3], "http://x")); } } };
for (const one of Object.keys(require.cache)) if (/[\\/]lib[\\/]relay-\w+\.js$/.test(one)) delete require.cache[one];

// The middle of a day, whatever the time is now: the days begin 12 hours before it.
const HOUR = 3600_000, DAY = 24 * HOUR, now = Date.now(), start = now - 12 * HOUR, iso = (ms) => new Date(ms).toISOString();
const edges = Array.from({ length: 8 }, (_, i) => start + (i - 3) * DAY), until = now + 30 * DAY, [from, to] = [edges[3], edges[4]], spans = [[edges[0], edges[7]], [from, to]];
const card = (id, name, more) => ({ id, type: "folder", method: "zip", name, source: at("game"), dest: at(id), prefix: id, address: "", program: "", days: 1, keep: 3, enabled: true, scheduledFrom: iso(now - 9 * DAY), ...more });
const ran = (when, ok = true, more) => ({ at: iso(when), ok, message: ok ? "made.zip" : "D:\\secret\\place not found", durationMs: 60_000, size: 5000, ...more });
await mkdir(at("data", "history"), { recursive: true });
const logs = { daily: [ran(now - 2 * DAY - HOUR), ran(now - DAY - HOUR, false), ran(now - HOUR)], off: [ran(now - 2 * DAY), ran(now - DAY, false, { cancelled: true })], many: Array.from({ length: 230 }, (_, i) => ran(now - 2 * HOUR + i * 20_000)) };
await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] }, depots: [], notify: { phone: { on: true, show: true, list: [] } },
  jobs: [card("daily", "Daily"), card("off", "Off", { enabled: false }), card("many", "Many", { enabled: false })], state: Object.fromEntries(Object.entries(logs).map(([id, log]) => [id, { status: "ok", startedAt: log.at(-1).at, finishedAt: iso(Date.parse(log.at(-1).at) + 60_000), durationMs: 60_000, lastSuccess: iso(Date.parse(log.at(-1).at) + 60_000) }])) }));
const { read } = lib("store"), { monthRead } = lib("relay-month"), { calendarOf, dayOf } = lib("plan-sums");
for (const [id, log] of Object.entries(logs)) await writeFile(at("data", "history", `${id}.jsonl`), log.map((e) => `${JSON.stringify(e)}\n`).join(""));
const ask = async (body, world) => monthRead(await read(), { pc: PC, until, ...body }, world), month = (body, world) => ask({ days: edges, spans, ...body }, world), day = (body, world) => ask({ day: [from, to], page: 1, ...body }, world);

test("the days have what was done, what failed and what is to come", async () => {
  const { data, cut } = await month();
  assert.deepEqual(data.days.slice(0, 4), [{}, { ok: 2 }, { failed: 1 }, { ok: 231 }]);
  assert.deepEqual([data.days.slice(4), cut], [[{ next: 1 }, { next: 1 }, { next: 1 }], []]);
  assert.equal(data.sums.length, 2);
  assert.equal(data.sums[0].left, 3);
});

test("the list of a day goes on in pages, and says nothing of folders", async () => {
  const pages = await Promise.all([1, 2, 3].map((page) => day({ page }))), all = pages.flatMap(({ data }) => data);
  assert.deepEqual(pages.map(({ data, total, pages }) => [data.length, total, pages]), [[100, 231, 3], [100, 231, 3], [31, 231, 3]]);
  assert.deepEqual([new Set(all.map(({ id }) => id)).size, all.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at))], [231, all]);
  const { id, ...one } = all.find((row) => row.card === "daily");
  assert.deepEqual([typeof id, one], ["string", { card: "daily", name: "Daily", kind: "folder", state: "ok", at: logs.daily[2].at, took: 60_000, size: 5000, pc: PC, pcName: one.pcName }]);
  const [bad] = (await day({ day: [edges[2], edges[3]] })).data;
  assert.deepEqual([bad.state, bad.error], ["failed", "백업 실패"]);
  const [next] = (await day({ day: [edges[4], edges[5]] })).data;
  assert.deepEqual([next.state, next.took, next.size], ["next", 60_000, undefined]);
  assert.deepEqual((await day({ day: [edges[0], edges[1]] })).data, []);
  await assert.rejects(day({ page: 4 }));
});

test("a wrong question is refused", async () => {
  for (const body of [{ days: undefined }, { days: [1] }, { days: [2, 1] }, { days: Array.from({ length: 60 }, (_, i) => i) }, { spans: [[2, 1]] }, { spans: "x" }, { until: undefined }, { until: now + 20 * 366 * DAY }]) await assert.rejects(month(body), undefined, JSON.stringify(body));
  for (const body of [{ day: [to, from] }, { day: [from, from + 9 * DAY] }, { page: 0 }, { page: undefined }]) await assert.rejects(day(body), undefined, JSON.stringify(body));
});

test("together with another PC", async () => {
  const far = [{ ...card("far", "Far"), status: "ok", next: iso(now - HOUR) }, { ...card("busy", "Busy"), status: "running", next: iso(now + DAY), progress: { began: now - 600_000 } }];
  there = { jobs: far };
  reply = ({ pathname, searchParams: q }) => {
    const numbers = (name) => q.get(name).split(",").map(Number), list = pathname.endsWith("/day"), all = list ? dayOf(Number(q.get("from")), Number(q.get("to")), Number(q.get("until"))) : calendarOf({ edges: numbers("days"), spans: [[...numbers("spans").slice(0, 2)], [...numbers("spans").slice(2)]], until: Number(q.get("until")), rows: "none", brief: true });
    for (const job of far) all.add(job, []);
    return { status: 200, body: JSON.parse(JSON.stringify(all.over({}))) };
  };
  const one = await month({ pc: FAR }), both = await month({ pc: undefined });
  assert.deepEqual(one.data.days[3], { running: 1, late: 1 });
  assert.deepEqual(both.data.days.slice(3, 5), [{ ok: 231, running: 1, late: 1 }, { next: 3 }]);
  assert.deepEqual(asked.at(-1).slice(0, 3), [FAR, "view", "GET"]);
  const { data, total } = await day({ pc: undefined, page: 3 });
  assert.deepEqual([total, data.length, data.slice(-2).map(({ card, state, at, pc }) => [card, state, at, pc]).sort()], [233, 33, [["busy", "running", iso(now - 600_000), FAR], ["far", "late", iso(now - HOUR), FAR]]]);
  // One that cannot answer does not keep the others from being shown.
  reply = () => ({ status: 404 });
  await assert.rejects(month({ pc: FAR }), /버전업 필요/);
  assert.deepEqual([(await month({ pc: undefined })).cut, (await month({ pc: undefined })).data.days[3]], [[FAR], { ok: 231 }]);
  line = false;
  assert.deepEqual((await day({ pc: undefined })).cut, [FAR]);
  line = true;
  online = false;
  await assert.rejects(month({ pc: FAR }), /연결 끊김/);
  assert.deepEqual((await month({ pc: undefined })).cut, [FAR]);
  online = true;
});

test("on a virtual PC", async () => {
  const { begin, make } = lib("virtual/run"), { World } = lib("virtual/world"), world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 2, cards: 3, runs: 4, files: 2, drills: false, troubles: [] });
  const [{ id: pc }] = world.pcs, { data } = await month({ pc }, world), n = (one) => Object.values(one).reduce((a, b) => a + b, 0);
  assert.ok(data.days.some((one) => one.ok) && data.days.some((one) => one.next) && data.sums[0].done + data.sums[0].left > 0);
  for (let i = 0; i < 7; i++) { const list = await day({ pc, day: [edges[i], edges[i + 1]] }, world); assert.equal(list.total, n(data.days[i])); assert.ok(list.data.every((one) => one.virtual && one.pc === pc)); }
  clearInterval(world.timer);
});
