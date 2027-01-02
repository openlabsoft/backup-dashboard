// Run after build. All locations and the settings live under one temporary test directory.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

test("disk cleanup binds confirmation to the disk and to the displayed files", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-disk-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "settings");
  const second = join(root, "another-card"), first = join(root, "first"), other = join(root, "other"), shelf = join(root, "copies"), copy = join(shelf, "sample");
  // Stand in for the operating system's volume mapping, without mounting anything.
  const require = createRequire(import.meta.url);
  const platform = require("../dist/lib/platform.js");
  const diskOf = (p) => p === other ? other : p === first || p === second || p === shelf ? first : platform.diskOf(p);
  require.cache[require.resolve("../dist/lib/platform.js")].exports = { ...platform, windows: true, diskOf };
  const machine = require.resolve("../dist/lib/machine.js");
  require.cache[machine] = { loaded: true, exports: { machine: async () => ({ disks: [] }) } };
  const { update, addAct, addLog, dataDir } = require("../dist/lib/store.js");
  assert.equal(dataDir, process.env.BACKUP_DATA_DIR);
  const { retention, taskView } = require("../dist/lib/disks.js");
  const { MARKER } = require("../dist/lib/status.js");
  const job = { id: "sample", name: "sample", type: "folder", source: join(root, "source"), dest: first,
    more: [{ id: "second", dest: other }], stores: [{ id: "one", name: "copy", dest: shelf }] };
  const another = { ...job, id: "another", name: "another", dest: second, more: [], stores: [] };
  const files = ["test-20000101-000000.zip", "test-20000102-000000.zip"], extra = "test-19990101-000000.zip";
  for (const dir of [first, other, copy, second]) {
    await mkdir(dir, { recursive: true });
    for (const name of [...files, extra]) await writeFile(join(dir, name), "fake");
    if (dir !== copy) await writeFile(join(dir, MARKER), JSON.stringify({ jobId: dir === second ? another.id : job.id, type: job.type, source: job.source, snapshots: files }));
  }
  await mkdir(job.source);
  const now = Date.now();
  await update((d) => {
    d.jobs.push(job, another);
    files.forEach((name, i) => addLog(d, another.id, { ok: true, message: name, size: 4, at: new Date(now + i * 1000).toISOString(), durationMs: 1 }));
    files.forEach((name, i) => addLog(d, job.id, { ok: true, message: name, names: { first: name, second: name }, size: 4, at: new Date(now + i * 1000).toISOString(), durationMs: 1 }));
    addAct(d, job, "백업 파일 복사 완료");
  });
  const year = 365 * 86400000;
  t.mock.timers.enable({ apis: ["Date"], now: now + 4 * year });
  const listed = (place, name) => ({ job: job.id, place, names: [name] });
  const body = { ids: [job.id, another.id], where: "spot", free: true, days: 365, spot: first, listed: [{ job: job.id, place: "first", names: files }] };
  for (const age of [364, 365, 366]) {
    t.mock.timers.setTime(now + age * 86400000);
    const p = await retention(body, false);
    assert.deepEqual(p.cards.flatMap((card) => card.remove.map((file) => file.name)), age === 366 ? [files[0]] : []);
    assert.equal(p.cards.some((card) => card.spared), age === 366); // the newest one is as old by then
  }
  t.mock.timers.setTime(now + 4 * year);
  for (const legacy of [{ years: 1 }, { before: "2001-01-01" }, { days: 0 }, { days: "" }]) {
    await assert.rejects(retention({ ...body, ...legacy }, false));
    await assert.rejects(retention({ ...body, ...legacy, confirmed: true, token: "spot:old" }, true));
    assert.equal(await readFile(join(first, files[0]), "utf8"), "fake");
  }
  for (const spot of [undefined, "", "unknown", other]) await assert.rejects(retention({ ...body, spot }, false), /디스크 확인 불가/);
  await assert.rejects(retention({ ...body, listed: [] }, false));
  await assert.rejects(retention({ ...body, listed: [listed("first", extra)] }, false));
  await assert.rejects(retention({ ...body, listed: [...body.listed, listed("second", files[0])] }, false), /디스크 확인 불가/);
  const count = { ids: body.ids, where: "spot", spot: first, free: true, n: 1,
    listed: [{ job: job.id, place: "first", names: files }, { job: job.id, place: "store one sample", names: files },
      { job: another.id, place: "first", names: files }] };
  const byCount = await retention(count, false);
  assert.equal(byCount.cards.length, 3);
  for (const card of byCount.cards) {
    assert.deepEqual(card.keep.map((f) => f.name), [files[1]]);
    assert.deepEqual(card.remove.map((f) => f.name), [files[0]]);
  }
  await assert.rejects(retention({ ...count, n: 0 }, false));
  await assert.rejects(retention({ ...count, n: 2, confirmed: true, token: byCount.token }, true));
  const plan = await retention(body, false);
  await assert.rejects(retention({ ...body, token: plan.token, confirmed: false }, true));
  await assert.rejects(retention({ ...body, token: plan.token, confirmed: true, spot: "unknown" }, true), /디스크 확인 불가/);
  assert.equal(plan.spot, body.spot);
  assert.deepEqual(plan.cards.flatMap((card) => card.remove.map((f) => f.name)), [files[0]], JSON.stringify(plan));
  assert.deepEqual(plan.cards.map((card) => card.spared), [true]); // old as well, but the newest one there
  assert.deepEqual((await retention({ ...body, listed: [listed("store one sample", files[1])] }, false)).cards.flatMap((card) => card.remove), []);
  await assert.rejects(retention({ ...body, confirmed: true, token: plan.token, spot: other, listed: [listed("second", files[0])] }, true));
  const clear = async (request) => {
    const { token } = await retention(request, false);
    const task = await retention({ ...request, token, confirmed: true }, true);
    for (let i = 0; i < 200 && !taskView(task.id).over; i++) await wait(25);
    const rows = taskView(task.id).rows;
    assert.deepEqual(rows.map((r) => r.state), ["gone"], JSON.stringify(rows));
  };
  await clear({ ...count, listed: [count.listed[2]] });
  await assert.rejects(readFile(join(second, files[0])), { code: "ENOENT" });
  assert.equal(await readFile(join(second, files[1]), "utf8"), "fake");
  await clear(body);
  await assert.rejects(readFile(join(first, files[0])), { code: "ENOENT" });
  const stays = async (dir, name) => assert.equal(await readFile(join(dir, name), "utf8"), "fake");
  await stays(copy, files[0]);
  const { days: year1, ...every } = body;
  assert.equal(year1, 365);
  await clear({ ...every, all: true, listed: [listed("store one sample", files[1])] });
  await assert.rejects(readFile(join(copy, files[1])), { code: "ENOENT" });
  await stays(first, files[1]);
  await stays(copy, files[0]);
  for (const name of files) await stays(other, name);
  for (const dir of [first, other, copy]) await stays(dir, extra);
  // All of one card at one place: the newest, too, and nothing of another place, of another card, or that is not listed.
  await writeFile(join(second, files[0]), "fake");
  const whole = { ids: body.ids, where: "spot", free: true, spot: first, all: true, listed: [listed("first", files[1])] };
  await assert.rejects(retention({ ...whole, listed: [] }, false));
  await assert.rejects(retention({ ...whole, listed: undefined }, false));
  await assert.rejects(retention({ ...whole, spot: undefined }, false));
  await assert.rejects(retention({ ...whole, n: 1 }, false));
  const some = await retention(whole, false);
  assert.match(some.token, /^spot:all:/);
  await assert.rejects(retention({ ...body, listed: whole.listed, token: some.token, confirmed: true }, true));
  await clear(whole);
  await assert.rejects(readFile(join(first, files[1])), { code: "ENOENT" });
  await stays(copy, files[0]);
  for (const name of files) { await stays(other, name); await stays(second, name); }
  for (const dir of [first, other, copy, second]) await stays(dir, extra);
});
