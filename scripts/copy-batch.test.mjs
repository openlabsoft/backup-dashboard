// Run after build with node --test scripts/copy-batch.test.mjs.
import assert from "node:assert/strict";
import fs, { stat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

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
  const { moveFiles, carry } = require("../dist/lib/disk-moves.js");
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

test("virtual PC handles duplicates per file and per card", async () => {
  const load = async (name) => (await import(`../dist/lib/virtual/${name}.js`)).default;
  const [{ World, keptOf, put }, { begin }, { Log }, { bring, send, storesFor, visitors, copiesOn }] = await Promise.all(["world", "run", "log", "stores"].map(load));
  // The other PC is a real one, which only gives its name and the name of its store.
  const target = "far", real = { list: [{ id: target, name: target, online: true, system: "windows" }], depots: { [target]: [{ id: "shelf", title: "Store", copy: true }] } };
  const world = begin(new World(), "tester", () => real), ids = ["virtual-1", "virtual-2"];
  world.pcs = [{ id: "virtual-pc-1", name: "virtual-pc-1", online: true, behind: 0, disks: [] }];
  world.run(() => { for (const id of ids) { const its = Log.empty(); its.added = [...log].reverse(); world.logs.set(id, its); put({ id, pc: "virtual-pc-1", name: id, type: "folder", count: log.length, log: log.slice(0, 3) }); } });
  const card = (index) => world.jobs.get(ids[index]), there = () => world.run(visitors).files;
  const ended = async (index, text) => { for (let i = 0; i < 100 && !card(index).copying.ended; i++) await wait(50); assert.equal(card(index).copying.ended.text, text); };
  const result = (index, files, move, text, overwrite = false) => {
    world.run(() => bring(card(index), files, storesFor(card(index)).find((one) => one.title.endsWith("Store")).id, move, overwrite));
    return ended(index, text);
  };
  await result(0, [names[0]], false, "1개 복사");
  await result(0, names.slice(0, 3), false, "2개 복사, 1개 이미 있음");
  assert.deepEqual(world.run(() => copiesOn(card(0), target)).map((one) => one.name).sort(), names.slice(0, 3));
  await result(0, names.slice(3, 5), true, "2개 이동");
  await result(1, [names[0]], false, "1개 복사");
  await result(0, [names[0], names[1]], false, "이미 있음");
  const its = world.logs.get(ids[0]);
  its.added = its.added.map((e) => (e.message === names[0] ? { ...e, size: 5 } : e));
  await result(0, [names[0], names[5]], false, "1개 복사, 1개 실패 (같은 이름의 다른 파일)");
  // The same single-file operation is used by the egg dialog and drag and drop.
  world.run(() => send(ids[0], { from: "first", name: names[1], pc: "virtual-pc-1", to: target, depot: "shelf" }, false));
  await ended(0, "이미 있음");
  await result(0, [names[1], names[6]], false, "1개 복사, 1개 덮어씀", true);
  assert.equal(there().length, 8);
  assert.equal(card(0).count, 7);
  assert.ok(world.run(() => keptOf(card(0))).some((e) => e.message === names[2]));
  // A move of what is there already takes the original away.
  await result(0, [names[1], names[2], names[0]], true, "2개 이미 있어 원본만 삭제, 1개 실패 (같은 이름의 다른 파일)");
  assert.equal(there().length, 8);
  assert.equal(card(0).count, 5);
  // The copy itself is not its own original.
  const own = there().find((one) => one.name === names[1] && one.job === ids[0]);
  world.run(() => send(ids[0], { from: own.place, name: own.name, pc: target, to: target, depot: "shelf" }, true));
  await ended(0, "이미 있음");
  assert.equal(there().length, 8);
});
