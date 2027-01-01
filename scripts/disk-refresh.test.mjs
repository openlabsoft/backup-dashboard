import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

test("disk cleanup updates the disk, shared store and backup warning without waiting for the cache", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-capacity-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "settings");
  const require = createRequire(import.meta.url);
  const dest = join(root, "saved"), source = join(root, "source");
  const files = ["test-20000101-000000.zip", "test-20000102-000000.zip", "test-20000103-000000.zip"];
  const size = 10240, total = 100 * size;
  const available = async () => 3 * size + 1024 - (await readdir(dest)).filter((name) => files.includes(name)).length * size;
  const disk = require("../dist/lib/platform.js");
  require.cache[require.resolve("../dist/lib/platform.js")].exports = { ...disk, windows: true, diskOf: () => "D:" };
  require.cache[require.resolve("../dist/lib/machine.js")] = { loaded: true, exports: {
    machine: async () => ({ disks: [{ name: "D:", total, free: await available() }] }),
  } };
  const fs = require("node:fs/promises");
  t.mock.method(fs, "statfs", async () => ({ blocks: total, bsize: 1, bavail: await available() }));
  const { update, addLog, dataDir, read } = require("../dist/lib/store.js");
  assert.equal(dataDir, process.env.BACKUP_DATA_DIR);
  const { retention, taskView } = require("../dist/lib/disks.js");
  const { view } = require("../dist/lib/disk-view.js");
  const { list } = require("../dist/lib/job-list.js");
  const { depotViews } = require("../dist/lib/depots.js");
  const { MARKER } = require("../dist/lib/status.js");
  const job = { id: "sample", name: "sample", type: "folder", method: "copy", source, dest, enabled: true, keep: 3, time: "01:00", days: 1, depot: { id: "disk", sub: "saved" } };
  await mkdir(dest);
  await mkdir(source);
  for (const name of files) await writeFile(join(dest, name), Buffer.alloc(size));
  await writeFile(join(dest, MARKER), JSON.stringify({ jobId: job.id, type: job.type, source, snapshots: files }));
  await update((d) => {
    d.jobs.push(job);
    d.depots = [{ id: "disk", name: "Disk", dest: root }];
    d.state[job.id] = { size, status: "ok", count: 3, lastSuccess: new Date().toISOString() };
    files.forEach((name, i) => addLog(d, job.id, { ok: true, message: name, size, at: new Date(Date.now() + i * 1000).toISOString(), durationMs: 1 }));
  });
  const snapshot = async () => {
    const inventory = await view(), [card] = await list(), [store] = depotViews(await read());
    const place = inventory.cards[0].places[0];
    return [inventory.spots.find((spot) => spot.id === place.spot)?.free, place.count, place.bytes, place.short, Math.round(place.more), card.count, card.rooms?.first?.free, store.room?.free];
  };
  const before = [1024, 3, 30720, 2, 1024, 3, 1024, 1024];
  for (let i = 0; i < 100 && (await snapshot()).some((n, j) => n !== before[j]); i++) await wait(20);
  assert.deepEqual(await snapshot(), before);
  const body = { ids: [job.id], where: "spot", free: true, spot: "D:", listed: [{ job: job.id, place: "first", names: files }], n: 1 };
  const { token } = await retention(body, false);
  const task = await retention({ ...body, token, confirmed: true }, true);
  for (let i = 0; i < 500 && !taskView(task.id).over; i++) await wait(10);
  assert.ok(taskView(task.id).over);
  assert.deepEqual(taskView(task.id).rows.map((r) => r.state), ["gone", "gone"]);
  // Two freed files, plus a 20% reserve for each replacement. The next one fits now.
  assert.deepEqual(await snapshot(), [21504, 1, 10240, 1, 3072, 1, 21504, 21504]);
});
