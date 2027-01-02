import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = await fs.mkdtemp(join(tmpdir(), "stored-")), data = join(root, "data");
process.env.BACKUP_DATA_DIR = data;
process.env.PORT = "39983";
await fs.mkdir(join(data, "history"), { recursive: true });
const { addDay, joinPast, spansOf, storedIn } = (await import("../dist/lib/stored-log.js")).default;
const { dayOf } = (await import("../dist/lib/disk-trend.js")).default;
test.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }));

const of = (all) => new Map(Object.entries(all).map(([id, [n, bytes]]) => [id, { n, bytes }]));
const at = (day) => Date.parse(`${day}T00:00:00`), none = new Set();

test("each day says what lay there last, and a day nobody looked says nothing", () => {
  const past = { seen: [], cards: {} };
  assert.equal(addDay(past, of({ a: [2, 20] }), none, "2026-03-01"), true);
  assert.equal(addDay(past, of({ a: [2, 20] }), none, "2026-03-01"), false);
  addDay(past, of({ a: [3, 30], b: [1, 5] }), none, "2026-03-01");
  addDay(past, of({ a: [3, 30], b: [1, null] }), none, "2026-03-02");
  addDay(past, of({ b: [1, 5] }), none, "2026-03-05");
  const days = ["02-28", "03-01", "03-02", "03-03", "03-04", "03-05", "03-06", "03-07"].map((d) => at(`2026-${d}`));
  assert.deepEqual(spansOf(past, days), [null, { n: 4, size: 35, sure: true }, { n: 4, size: 30, sure: false }, null, null, { n: 1, size: 5, sure: true }, null]);
  assert.deepEqual(spansOf(past, days, "a").map((one) => one?.n), [undefined, 3, 3, undefined, undefined, 0, undefined]);
  // A month is as it was at its end.
  assert.deepEqual(spansOf(past, [at("2026-02-01"), at("2026-03-01"), at("2026-04-01")]), [null, { n: 1, size: 5, sure: true }]);
});

test("a store that is away has lost nothing, and a clock that was put back changes nothing", () => {
  const past = { seen: [], cards: {} }, away = new Set(["a", "never"]);
  addDay(past, of({ a: [2, 20] }), none, "2026-03-01");
  addDay(past, of({}), away, "2026-03-02");
  assert.equal(addDay(past, of({}), none, "2026-03-01"), false);
  assert.deepEqual(past, { seen: [["2026-03-01", "2026-03-02"]], cards: { a: [["2026-03-01", "2026-03-02", 2, 20]] } });
  addDay(past, of({}), none, "2026-03-03");
  addDay(past, of({}), away, "2026-03-04");
  assert.equal(spansOf(past, [at("2026-03-04"), at("2026-03-05")])[0].n, 0);
});

test("the days of another PC are taken over only from before the first one here", () => {
  const mine = { seen: [["2026-03-05", "2026-03-06"]], cards: { a: [["2026-03-05", "2026-03-06", 9, 90]] } };
  const theirs = { seen: [["2026-03-01", "2026-03-05"]], cards: { a: [["2026-03-01", "2026-03-05", 1, 10]], b: [["2026-03-05", "2026-03-05", 4, 40]] } };
  assert.deepEqual(joinPast(mine, theirs), { seen: [["2026-03-01", "2026-03-04"], ["2026-03-05", "2026-03-06"]], cards: { a: [["2026-03-01", "2026-03-04", 1, 10], ["2026-03-05", "2026-03-06", 9, 90]], b: [] } });
  assert.deepEqual(joinPast({ seen: [], cards: {} }, theirs), theirs);
});

test("the statistics count what lies in the permanent stores", async () => {
  const dest = join(root, "stores"), copies = join(root, "copies"), name = "game-20260301-110000.zip", lodger = "pic-20260301-110000.zip";
  await fs.mkdir(join(copies, "game"), { recursive: true });
  await fs.mkdir(dest, { recursive: true });
  await fs.mkdir(join(root, "source"));
  await fs.writeFile(join(copies, "game", name), "12345");
  await fs.writeFile(join(copies, "game", "holiday.zip"), "not one of ours");
  await fs.writeFile(join(copies, "game", lodger), "123");
  const { rootOf } = (await import("../dist/lib/guests.js")).default, shelf = { id: "shelf", name: "", dest: copies, copy: true };
  const job = { id: "game", name: "game", type: "folder", method: "zip", prefix: "game", source: join(root, "source"), tempDir: "", address: "", program: "", dest, days: 1, keep: 5, time: "02:00", retryMinutes: 10, enabled: false, scheduledFrom: "2026-01-01T00:00:00.000Z", stores: [{ id: "s1", name: "", dest: copies, depot: { id: "shelf", sub: "game", name: "" } }] };
  await fs.writeFile(join(data, "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, autoDrillsReset: true, jobs: [job], state: {}, depots: [shelf], guests: [{ id: "g1", root: rootOf(shelf), sub: "game", job: { id: "pic", name: "pic", type: "folder", pc: "other" }, name: lodger, folder: false, bytes: 3, came: new Date().toISOString() }] }));
  await fs.writeFile(join(data, "history", "game.jsonl"), JSON.stringify({ ok: true, at: "2026-03-01T02:00:00.000Z", message: name, size: 5 }) + "\n");
  const { statistics } = (await import("../dist/lib/plans.js")).default, today = at(dayOf(Date.now())), edges = [-1, 0, 1].map((n) => today + n * 86_400_000);
  const all = await statistics({ edges, since: [] });
  assert.deepEqual(all.stored, [null, { n: 2, size: 8, sure: true }]);
  assert.equal(all.storedSince, today);
  assert.deepEqual((await statistics({ edges, since: [], of: "game" })).stored[1], { n: 1, size: 5, sure: true });
  // The disk is there and the folder is not: nothing lies there. What is on a disk that is away counts on.
  const { view } = (await import("../dist/lib/disk-view.js")).default;
  await fs.rename(copies, `${copies}-away`);
  await view();
  assert.deepEqual((await storedIn(edges)).stored[1], { n: 0, size: 0, sure: true });
  await fs.rename(`${copies}-away`, copies);
  await view();
  const { update } = (await import("../dist/lib/store.js")).default, gone = [..."ZYXWVUTSRQ"].find((letter) => !existsSync(`${letter}:\\`));
  await update((d) => { const at = process.platform === "win32" ? `${gone}:\\copies` : "/nowhere/copies"; d.depots[0].dest = at; d.jobs[0].stores[0].dest = at; d.guests[0].root = rootOf(d.depots[0]); });
  await view();
  if (process.platform === "win32") assert.deepEqual((await storedIn(edges)).stored[1], { n: 2, size: 8, sure: true });
});
