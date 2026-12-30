// Run after build. Only synthetic files under a private temporary root are used.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

test("delete waits for the selected file transfer", { timeout: 25000 }, async t => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-transfer-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "settings");
  const require = createRequire(import.meta.url);
  const { update, addLog, dataDir, shared } = require("../dist/lib/store.js");
  assert.equal(dataDir, process.env.BACKUP_DATA_DIR);

  const { signal, commit, check } = require("../dist/lib/cancel.js");

  let pause;
  // Stop at a deterministic point with an actual partly written file.
  require.cache[require.resolve("../dist/lib/gitea.js")] = { loaded: true, exports: { copyChecked: async (source, dest) => {
    if (!pause || !source.endsWith(pause.name)) return writeFile(dest, await readFile(source));
    await writeFile(dest, "pa");
    pause.enter(dest);
    await new Promise(resolve => signal().addEventListener("abort", resolve, { once: true }));
    await wait(25);
    assert.ok(existsSync(pause.chosen));
    check();
  } } };
  const { moveFiles, drop, retention, taskView } = require("../dist/lib/disks.js");
  const { MARKER } = require("../dist/lib/status.js");
  const { batch, begin, copyFiles, copyView, storeDir } = require("../dist/lib/copies.js");
  const { JobsController } = require("../dist/server/jobs.controller.js");
  const controller = new JobsController();
  const files = [1, 2, 3].map(i => "fake-2000010" + i + "-000000.zip");
  const [chosen, source, completed] = files;
  async function setup(id) {
    const dest = join(root, id), store = { id: "one", name: "copy", dest: join(root, "copies", id) };
    const job = { id, name: id, type: "folder", source: join(root, "source"), dest, stores: [store] };
    for (const dir of [dest, store.dest]) await mkdir(dir, { recursive: true });
    await writeFile(join(dest, MARKER), JSON.stringify({ jobId: id, type: job.type, source: job.source, snapshots: files }));
    for (const name of files) await writeFile(join(dest, name), "fake");
    await update(d => {
      d.jobs.push(job);
      files.forEach((name, i) => addLog(d, id, { ok: true, message: name, size: 4, at: new Date(Date.now() + i * 1000).toISOString(), durationMs: 1 }));
    });
    return { dest, copy: storeDir(job, store) };
  }
  async function finish(task) {
    while (!task.over) { await wait(10); task = taskView(task.id); }
    assert.deepEqual(task.rows.map(r => r.why ?? r.state), ["gone"]);
  }
  for (const mode of ["copy", "move", "cleanup"]) await t.test(mode, async () => {
    const { dest, copy } = await setup(mode);
    const started = Promise.withResolvers();
    pause = { name: source, chosen: join(dest, chosen), enter: started.resolve };
    await (mode === "move" ? moveFiles : copyFiles)(mode, [completed, source], "one");
    const partial = await Promise.race([started.promise, shared.queue.then(() => { throw Error(copyView(mode).ended.text); })]);
    const { transfer, nth, of } = copyView(mode);
    assert.ok(transfer);
    assert.deepEqual([nth, of], [2, 2]);
    await assert.rejects(controller.file(mode, { name: chosen, transfer: "stale" }), /바뀜/);
    await assert.rejects(controller.file(mode, { name: chosen }), /끝난 뒤/);
    if (mode === "copy") await controller.file(mode, { name: chosen, transfer });
    if (mode === "move") await finish(await drop(mode, "first", chosen, false, transfer));
    if (mode === "cleanup") {
      const rule = { ids: ["copy", "move", "cleanup"], where: "main", free: true, n: 1,
        listed: [{ job: mode, place: "first", names: [source, chosen] }] };
      const preview = await retention(rule, false);
      await finish(await retention({ ...rule, token: preview.token, confirmed: true, transfers: [{ id: mode, transfer }] }, true));
    }
    assert.equal(copyView(mode).ended.text, "취소됨");
    assert.equal(existsSync(partial), false);
    assert.equal(existsSync(join(dest, chosen)), false);
    assert.equal(await readFile(join(dest, source), "utf8"), "fake");
    assert.equal(await readFile(join(copy, completed), "utf8"), "fake");
  });
  await t.test("a running backup stays protected", async () => {
    const id = "busy", { dest } = await setup(id);
    shared.active.add(id);
    try {
      await assert.rejects(controller.file(id, { name: chosen }), /백업 중/);
      assert.equal(await readFile(join(dest, chosen), "utf8"), "fake");
    } finally {
      shared.active.delete(id);
    }
  });
  await t.test("failed cleanup preserves the chosen file", async t => {
    const id = "dirty", { dest } = await setup(id);
    const started = Promise.withResolvers();
    pause = { name: source, chosen: join(dest, chosen), enter: started.resolve };
    await copyFiles(id, [source], "one");
    const partial = await started.promise;
    const realRemove = rm;
    t.mock.method(require("node:fs/promises"), "rm", async (path, options) => {
      if (path === partial) throw new Error("simulated cleanup failure");
      return realRemove(path, options);
    });
    t.mock.method(console, "error", () => {});
    await assert.rejects(controller.file(id, { name: chosen, transfer: copyView(id).transfer }), /임시 파일 정리 실패/);
    assert.equal(await readFile(join(dest, chosen), "utf8"), "fake");
    assert.ok(existsSync(partial));
  });
  await t.test("a committing move stops before the next item", async () => {
    const id = "batch", { dest } = await setup(id);
    const entered = Promise.withResolvers(), release = Promise.withResolvers(), seen = [];
    begin(id, "move", "copy", [], one => batch(one, [source, completed], async name => {
      seen.push(name);
      commit();
      entered.resolve(one);
      await release.promise;
      return "done";
    }), "move", true);
    const one = await entered.promise;
    const deleted = controller.file(id, { name: chosen, transfer: one.transfer });
    while (!one.stopAfter) await wait(5);
    release.resolve();
    await deleted;
    assert.deepEqual(seen, [source]);
    assert.equal(existsSync(join(dest, chosen)), false);
    assert.equal(await readFile(join(dest, completed), "utf8"), "fake");
  });
  await t.test("non-cancellable final step", async () => {
    const id = "late", { dest, copy } = await setup(id);
    const entered = Promise.withResolvers(), release = Promise.withResolvers();
    begin(id, "move", "copy", [], async () => {
      await mkdir(copy, { recursive: true });
      await writeFile(join(copy, source), await readFile(join(dest, source)));
      commit();
      entered.resolve();
      await release.promise;
      assert.equal(signal().aborted, false);
      return "done";
    }, "move", true);
    await entered.promise;
    const deleted = controller.file(id, { name: chosen, transfer: copyView(id).transfer });
    await wait(50);
    assert.ok(existsSync(join(dest, chosen)));
    release.resolve();
    await deleted;
    assert.equal(existsSync(join(dest, chosen)), false);
    assert.equal(await readFile(join(copy, source), "utf8"), "fake");
  });
});
