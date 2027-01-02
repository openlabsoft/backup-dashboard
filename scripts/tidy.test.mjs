// Run after npm run build. Set the server's location before importing any application module.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

test("disk cleanup removes only the confirmed store's files", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "tidy-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "settings");
  const { update, addAct, addLog, dataDir } = (await import("../dist/lib/store.js")).default;
  assert.equal(dataDir, process.env.BACKUP_DATA_DIR);
  const { retention, taskView } = (await import("../dist/lib/disks.js")).default;
  const { MARKER } = (await import("../dist/lib/status.js")).default;
  const main = join(root, "main"), shelf = join(root, "copies"), copies = join(shelf, "sample");
  const job = { id: "sample", name: "sample", type: "folder", source: join(root, "source"), dest: main, stores: [{ id: "one", name: "copy", dest: shelf }] };
  const names = ["test-20000101-000000.zip", "test-20000102-000000.zip"];
  const extra = "test-19990101-000000.zip";
  for (const dir of [main, copies]) {
    await mkdir(dir, { recursive: true });
    for (const name of [...names, extra]) await writeFile(join(dir, name), "fake");
  }
  await mkdir(job.source);
  await writeFile(join(main, MARKER), JSON.stringify({ jobId: job.id, type: job.type, source: job.source, snapshots: names }));
  await update((d) => {
    d.jobs.push(job);
    names.forEach((name, i) => addLog(d, job.id, { ok: true, message: name, size: 4, at: new Date(Date.UTC(2000, 0, i + 1)).toISOString(), durationMs: 1 }));
    addAct(d, job, "백업 파일 복사 완료");
  });
  const base = { ids: [job.id], free: true, n: 1 };
  const plan = await retention({ ...base, where: "main" }, false);
  for (const where of [undefined, null, "", "both", false]) {
    await assert.rejects(retention({ ...base, where }, false), /저장소 선택 필요/);
    await assert.rejects(retention({ ...base, where, confirmed: true, token: plan.token }, true), /저장소 선택 필요/);
  }
  await assert.rejects(retention({ ...base, where: "copies", confirmed: true, token: plan.token }, true), /다시 확인/);
  const tidy = async (where, rule, expected) => {
    const body = { ids: base.ids, free: true, where, ...rule };
    const preview = await retention(body, false);
    assert.equal(preview.where, where);
    assert.ok(preview.token.startsWith(where + ":"));
    assert.deepEqual(preview.cards.flatMap((c) => c.remove.map((f) => [f.name, f.bytes])), [[expected, 4]], JSON.stringify(preview.cards));
    const task = await retention({ ...body, token: preview.token, confirmed: true }, true);
    for (let i = 0; i < 200 && !taskView(task.id).over; i++) await wait(25);
    const rows = taskView(task.id).rows;
    assert.deepEqual(rows.map((r) => [r.name, r.state, r.bytes]), [[expected, "gone", 4]], JSON.stringify(rows));
    await assert.rejects(readFile(join(where === "main" ? main : copies, expected)), { code: "ENOENT" });
  };
  const stays = async (dir, name) => assert.equal(await readFile(join(dir, name), "utf8"), "fake");
  await tidy("main", { n: 1 }, names[0]);
  await stays(copies, names[0]);
  // As the page with the files asks: only what it lists, and first only the numbers.
  const { cards: [{ remove: [{ place }] }] } = await retention({ ids: base.ids, free: true, where: "copies", days: 365 }, false), listed = [{ job: job.id, place, names }];
  const { token, sums } = await retention({ ids: base.ids, free: true, where: "copies", days: 365, listed, sums: true, counts: true }, false);
  assert.deepEqual([token, sums.files, sums.kept, sums.size, sums.spared], ["", 1, 1, 4, 1]);
  await tidy("copies", { days: 365, listed }, names[0]);
  // Both are old: the newest one stays at each store, until all of it goes.
  for (const where of ["main", "copies"]) {
    const { cards } = await retention({ ids: base.ids, free: true, where, days: 365 }, false);
    assert.deepEqual(cards.map((card) => [card.spared, card.keep.map((f) => f.name), card.remove]), [[true, [names[1]], []]]);
  }
  await tidy("copies", { all: true }, names[1]);
  await stays(main, names[1]);
  await tidy("main", { all: true }, names[1]);
  for (const dir of [main, copies]) await stays(dir, extra);
});
