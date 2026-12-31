// Run after build with node --test scripts/copy-batch.test.mjs.
import assert from "node:assert/strict";
import fs, { stat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "vite";

const names = Array.from({ length: 9 }, (_, i) => `Sample-20261230-10000${i}.zip`);
const log = names.map((message, i) => ({ message, ok: true, at: new Date(1798500000000 + i * 1000).toISOString(), size: 3, durationMs: 1 }));

test("a batch skips identical files, keeps conflicts and continues after errors", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-copies-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = root;
  const require = createRequire(import.meta.url);
  const { shared, dataDir } = require("../dist/lib/store.js");
  assert.equal(dataDir, root);
  const { copyFiles, copyView, storedCopies, stopCopy } = require("../dist/lib/copies.js");
  const { moveFiles, carry } = require("../dist/lib/disks.js");
  const id = "card", store = "store", dest = join(root, "original"), shelf = join(root, "copies");
  const job = { id, name: "Sample", source: join(root, "source"), dest, type: "folder", method: "zip", keep: 12, stores: [{ id: store, name: "Store", dest: shelf }] };
  const source = (i) => join(dest, names[i]), target = (i) => join(shelf, job.name, names[i]);
  for (const dir of [dest, join(root, "history"), join(shelf, job.name), join(shelf, "Other")]) await mkdir(dir, { recursive: true });
  await writeFile(join(root, "backups.json"), JSON.stringify({ jobs: [job], state: {}, logs: { [id]: log } }));
  await writeFile(join(root, "history", id + ".jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: id, source: job.source, snapshots: names }));
  for (const name of names) await writeFile(join(dest, name), "abc");
  const result = async (action, text, good = true) => {
    await action;
    await shared.queue;
    const ended = copyView(id).ended;
    assert.equal(ended.text, text);
    assert.equal(ended.good, good);
  };
  await writeFile(target(0), "abc");
  await writeFile(join(shelf, "Other", names[1]), "abc");
  await result(copyFiles(id, names.slice(0, 3), store), "2개 복사, 1개 이미 있음");
  const marked = async () => (await storedCopies(id)).map((one) => one.name).sort();
  assert.deepEqual(await marked(), names.slice(0, 3));
  await result(copyFiles(id, names.slice(0, 3), store), "이미 있음");
  await result(moveFiles(id, names.slice(3, 5), store), "2개 이동");
  await result(carry(id, { name: names[2], store, from: "first" }, false), "이미 있음");
  await writeFile(target(5), "xyz");
  await writeFile(target(6), "shorter");
  await result(copyFiles(id, [names[5], names[7]], store), "1개 복사, 1개 실패 (같은 이름의 다른 파일)", false);
  await result(moveFiles(id, [names[6], names[8]], store), "1개 이동, 1개 실패 (같은 이름의 다른 파일)", false);
  assert.deepEqual(await marked(), [names[0], names[1], names[2], names[7]]);
  for (const i of [0, 1, 2, 5, 6, 7]) assert.equal(await readFile(source(i), "utf8"), "abc");
  for (const i of [3, 4, 8]) await assert.rejects(readFile(source(i)), { code: "ENOENT" });
  for (const i of names.keys()) assert.equal(await readFile(target(i), "utf8"), i === 5 ? "xyz" : i === 6 ? "shorter" : "abc");
  const original = async (i) => (await stat(target(i), { bigint: true })).ino;
  const old = await original(2);
  await result(copyFiles(id, [names[0]], store, true), "1개 실패 (이 프로그램이 만든 사본인지 확인 불가)", false);
  await result(copyFiles(id, [names[5]], store, true), "1개 실패 (같은 이름의 다른 파일)", false);
  assert.equal(await readFile(target(5), "utf8"), "xyz");
  const rename = fs.rename, statfs = fs.statfs;
  try {
    fs.rename = async (from, to) => {
      if (from.endsWith(".copying") && to === target(2)) throw new Error("test rename failure");
      return rename(from, to);
    };
    await result(moveFiles(id, [names[2]], store, true), "1개 실패 (test rename failure)", false);
    assert.equal(await original(2), old);
    fs.rename = rename;
    fs.statfs = async () => ({ bavail: 2, bsize: 1 });
    await moveFiles(id, [names[2]], store, true);
    await shared.queue;
    assert.match(copyView(id).ended.text, /빈 용량이 모자람/);
    fs.statfs = statfs;
    const previous = shared.changed;
    let stopped = false;
    shared.changed = () => {
      if (!stopped && copyView(id)?.share > 0) { stopped = true; stopCopy(id); }
    };
    try {
      await result(moveFiles(id, [names[2]], store, true), "취소됨", false);
      assert.ok(stopped);
    } finally { shared.changed = previous; }
  } finally { fs.rename = rename; fs.statfs = statfs; }
  assert.equal(await original(2), old);
  assert.equal(await readFile(target(2), "utf8"), "abc");
  assert.equal(await readFile(source(2), "utf8"), "abc");
  await result(copyFiles(id, [names[2]], store, true), "1개 덮어씀");
  assert.notEqual(await original(2), old);
  await result(moveFiles(id, [names[7]], store, true), "1개 덮어씀");
  await assert.rejects(readFile(source(7)), { code: "ENOENT" });
  assert.equal(await readFile(target(7), "utf8"), "abc");
  await writeFile(target(0), "xyz");
  await rm(target(1));
  assert.deepEqual(await marked(), [names[2]]);
});

test("virtual PC handles duplicates per file and per card", async (t) => {
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  t.after(() => vite.close());
  const state = await vite.ssrLoadModule("/src/components/pretend-state.ts");
  const { bring, copyTargets, storesAnswer, visitors, simulate, virtualCopies } = await vite.ssrLoadModule("/src/components/pretend-stores.ts");
  const pc = "virtual-pc-1", target = "virtual-pc-2";
  const pcs = [pc, target].map((id) => ({ id, name: id, online: true, system: "windows" }));
  const jobs = ["virtual-1", "virtual-2"].map((id) => ({ id, pc, name: id, type: "folder", count: log.length, log: state.keepLog(id, log) }));
  state.set({ jobs, pcs });
  copyTargets(pcs, { [target]: [{ id: "shelf", title: "Store", copy: true }] });
  const result = async (index, files, move, text, overwrite = false) => {
    const job = state.now.jobs[index];
    bring(job, files, storesAnswer(job).stores[0].id, move, overwrite);
    for (let i = 0; i < 100 && !state.now.jobs[index].copying.ended; i++) await wait(50);
    assert.equal(state.now.jobs[index].copying.ended.text, text);
  };
  await result(0, [names[0]], false, "1개 복사");
  await result(0, names.slice(0, 3), false, "2개 복사, 1개 이미 있음");
  assert.deepEqual(virtualCopies(state.now.jobs[0], target).map((one) => one.name).sort(), names.slice(0, 3));
  await result(0, names.slice(3, 5), true, "2개 이동");
  await result(1, [names[0]], false, "1개 복사");
  await result(0, [names[0], names[1]], false, "이미 있음");
  state.keepLog(jobs[0].id, state.logs.get(jobs[0].id).map((e) => e.message === names[0] ? { ...e, size: 5 } : e));
  await result(0, [names[0], names[5]], false, "1개 복사, 1개 실패 (같은 이름의 다른 파일)");
  // The same single-file operation is used by the egg dialog and drag and drop.
  const id = jobs[0].id;
  simulate(id, { pc, id: "first", name: "original", file: { job: id, name: names[1], at: log[1].at } }, target, "shelf", false);
  for (let i = 0; i < 100 && !state.now.jobs[0].copying.ended; i++) await wait(50);
  assert.equal(state.now.jobs[0].copying.ended.text, "이미 있음");
  await result(0, [names[1], names[6]], false, "1개 복사, 1개 덮어씀", true);
  assert.equal(visitors(target).length, 8);
  assert.equal(state.now.jobs[0].count, 7);
  assert.ok(state.keptOf(state.now.jobs[0]).some((e) => e.message === names[2]));
  // A move of what is there already takes the original away.
  await result(0, [names[1], names[2], names[0]], true, "2개 이동, 1개 실패 (같은 이름의 다른 파일)");
  assert.equal(visitors(target).length, 8);
  assert.equal(state.now.jobs[0].count, 5);
  // The copy itself is not its own original.
  const own = visitors(target).find((one) => one.file.name === names[1]);
  simulate(id, { pc: target, id: own.file.place, name: "copy", file: own.file }, target, "shelf", true);
  for (let i = 0; i < 100 && !state.now.jobs[0].copying.ended; i++) await wait(50);
  assert.equal(state.now.jobs[0].copying.ended.text, "이미 있음");
  assert.equal(visitors(target).length, 8);
});
