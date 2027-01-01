// After build. Only made-up records of the free room, and a made-up address that takes the notice.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const DAY = 864e5, require = createRequire(import.meta.url), lib = (n) => require("../dist/lib/" + n + ".js");
const dir = await fs.mkdtemp(join(tmpdir(), "fake-disk-full-"));
Object.assign(process.env, { BACKUP_DATA_DIR: join(dir, "data"), PORT: "3999" });
test.after(() => fs.rm(dir, { recursive: true, force: true }));
const { trendOf, soonFull, dayOf } = lib("disk-trend");
// free(n): what was free n days ago.
const past = (days, free) => Array.from({ length: days }, (_, i) => [dayOf(Date.now() - (days - i) * DAY), free(days - i)]);

test("a day is only told where the free room goes down", () => {
  assert.deepEqual(trendOf(past(20, (n) => 230 + n * 10), 230), { days: 23 });
  assert.deepEqual(trendOf([], 100), { days: null, trend: "short", have: 1 });
  assert.deepEqual(trendOf(past(5, (n) => 100 + n * 50), 100), { days: null, trend: "short", have: 6 });
  assert.deepEqual(trendOf(past(6, (n) => 100 + n * 50), 100), { days: 2 });
  assert.deepEqual(trendOf(past(20, () => 500), 500), { days: null, trend: "steady" });
  assert.deepEqual(trendOf(past(20, (n) => 500 - n), 500), { days: null, trend: "steady" });
  assert.deepEqual(trendOf(past(20, (n) => 500 + (n % 2) * 40), 500), { days: null, trend: "steady" }); // up and down, as with automatic deletion
  assert.deepEqual(trendOf(past(20, (n) => n), null), { days: null });
  assert.equal(trendOf(past(20, (n) => (n > 3 ? 900 : 500)), 500).trend, "steady"); // one big copy
  const { days } = trendOf(past(28, (n) => 280 + n * 10 + (n % 7) * 6), 280); // filling, with a deletion each week
  assert.ok(days >= 22 && days <= 34, String(days));
  assert.deepEqual(trendOf([...past(10, (n) => 100 + n * 10), [dayOf(Date.now()), 9999]], 100), { days: 10 }); // what is free now counts for today
});
test("a disk is told of once, until it had clearly more time", () => {
  const at = (days, trend) => new Map([["X:", { days, ...(trend && { trend }) }]]);
  assert.deepEqual(soonFull([], at(15)), { fresh: [], told: [] });
  assert.deepEqual(soonFull([], at(14)), { fresh: ["X:"], told: ["X:"] });
  assert.deepEqual(soonFull(["X:"], at(3)), { fresh: [], told: ["X:"] });
  assert.deepEqual(soonFull(["X:"], at(20)), { fresh: [], told: ["X:"] });
  assert.deepEqual(soonFull(["X:"], at(null, "short")), { fresh: [], told: ["X:"] });
  assert.deepEqual(soonFull(["X:"], new Map()), { fresh: [], told: ["X:"] });
  assert.deepEqual(soonFull(["X:"], at(29)), { fresh: [], told: [] });
  assert.deepEqual(soonFull(["X:"], at(null, "steady")), { fresh: [], told: [] });
});
test("the notice goes the usual way, once", async (t) => {
  const got = [], server = http.createServer((req, res) => { let text = ""; req.on("data", (d) => { text += d; }); req.on("end", () => { got.push(JSON.parse(text)); res.end("ok"); }); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const source = join(dir, "input"), dest = join(dir, "backup"), data = join(dir, "data");
  for (const at of [source, dest, data]) await fs.mkdir(at, { recursive: true });
  const { localDisks, diskId } = lib("disk-view"), id = await diskId(dest), disk = (await localDisks()).find((d) => d.id === id || d.name === id);
  const job = { id: "card", type: "folder", method: "zip", name: "Sample", source, dest, keep: 3, days: 1, enabled: false };
  await fs.writeFile(join(data, "backups.json"), JSON.stringify({ jobs: [job], logs: {}, state: {}, notify: { language: "ko", chosen: true, webhook: { on: true, url: `http://127.0.0.1:${server.address().port}/` } } }));
  await fs.writeFile(join(data, "disks.json"), JSON.stringify({ [id]: past(20, (n) => Math.round(disk.free * (1 + n / 9.5))) }));
  const { fullAt, tellFullSoon } = lib("disk-full"), { read } = lib("store");
  assert.equal(fullAt(), 0);
  await tellFullSoon();
  for (let i = 0; i < 50 && !got.length; i++) await new Promise((done) => setTimeout(done, 100));
  assert.equal(got.length, 1);
  assert.match(JSON.stringify(got[0]), /곧 가득 참: .*약 9일 뒤 가득 참.*남은 용량: .*백업: Sample/);
  assert.deepEqual((await read()).full, [id]);
  // The phone gets the same for its list of the disks.
  const d = await read(), { disks } = await lib("relay-pcs").relayPeer(d, true);
  assert.deepEqual(disks.find((one) => one.name === id)?.full ?? { days: 9 }, { days: 9 });
  assert.ok(disks.some(({ full }) => full?.days === 9));
  const { fullOf } = lib("relay-pcs");
  assert.deepEqual([fullOf({ days: null, trend: "short", have: 4 }), fullOf({ days: null, trend: "steady" }), fullOf({ days: null }), fullOf()], [{ state: "short", have: 4, of: 7 }, { state: "steady" }, undefined, undefined]);
  assert.ok(fullAt() > Date.now());
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + DAY }); // the next day it is looked at again, and nothing is said
  assert.equal(fullAt(), 0);
  await tellFullSoon();
  t.mock.timers.reset();
  await new Promise((done) => setTimeout(done, 300));
  assert.equal(got.length, 1);
});
