// Run after build with node --test scripts/move-existing.test.mjs. Only made-up files in a folder of its own.
import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const names = Array.from({ length: 16 }, (_, i) => `Sample-20261230-1000${String(i).padStart(2, "0")}.zip`);
const folders = Array.from({ length: 3 }, (_, i) => `Tree-20261230-1100${String(i).padStart(2, "0")}`);
const past = (list) => list.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - 30000 + i * 1000).toISOString(), durationMs: 1 }));

test("a move of what is there already deletes the original only when both are the same", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-move-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = root;
  const require = createRequire(import.meta.url);
  const { shared, dataDir, read, update } = require("../dist/lib/store.js");
  assert.equal(dataDir, root);
  const { copyFiles, copyView, stopCopy } = require("../dist/lib/copies.js");
  const { moveFiles, carry } = require("../dist/lib/disk-moves.js");
  const { ship, shipBatch, shipView, stopShip } = require("../dist/lib/ship.js");
  const { accept } = require("../dist/lib/parcels.js");
  const dest = join(root, "original"), shelf = join(root, "copies"), linked = join(root, "linked"), far = join(root, "far"), trees = join(root, "trees");
  const base = { source: join(root, "source"), type: "folder", keep: 30 };
  const jobs = [
    { ...base, id: "card", name: "Sample", dest, method: "zip", stores: [{ id: "store", name: "Store", dest: shelf }, { id: "alias", name: "Alias", dest: linked }, { id: "other", name: "Other", dest: join(root, "other") }] },
    { ...base, id: "tree", name: "Tree", dest: trees, method: "copy", stores: [{ id: "store", name: "Store", dest: shelf }] },
  ];
  const source = (i) => join(dest, names[i]), target = (i, at = shelf) => join(at, "Sample", names[i]);
  const there = (file) => fs.lstat(file).then(() => true, () => false);
  for (const dir of [dest, trees, join(root, "history"), join(shelf, "Sample"), join(shelf, "Tree"), linked, far, join(root, "other", "Sample")]) await mkdir(dir, { recursive: true });
  await symlink(dest, join(linked, "Sample"), "junction"); // the store is in truth the folder of the backup
  const logs = { card: past(names), tree: past(folders) };
  logs.card[15].at = new Date(Date.now() - 3600000).toISOString();
  await writeFile(join(root, "backups.json"), JSON.stringify({ jobs, state: {}, logs, depots: [{ id: "far", name: "Far", dest: far, copy: true }] }));
  for (const [id, log] of Object.entries(logs)) await writeFile(join(root, "history", id + ".jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source: base.source, snapshots: names }));
  await writeFile(join(trees, "backup-dashboard.json"), JSON.stringify({ jobId: "tree", source: base.source, snapshots: folders }));
  for (const name of names) await writeFile(join(dest, name), "abc");
  const plant = async (dir, text = "two") => { await mkdir(join(dir, "in", "empty"), { recursive: true }); await writeFile(join(dir, "one.txt"), "one"); await writeFile(join(dir, "in", "two.txt"), text); };
  for (const name of folders) await plant(join(trees, name));
  const ends = async (action, text, good = true, id = "card") => { await action; await shared.queue; const { ended } = copyView(id); assert.deepEqual([ended.text, ended.good], [text, good]); };

  // In a folder of this PC: the same goes, another one of the same name and size stays.
  await writeFile(target(0), "abc");
  await writeFile(target(1), "xyz");
  await ends(moveFiles("card", names.slice(0, 3), "store"), "1개 이동, 1개 이미 있어 원본만 삭제, 1개 실패 (같은 이름의 다른 파일)", false);
  assert.deepEqual(await Promise.all([0, 1, 2].map((i) => there(source(i)))), [false, true, false]);
  assert.deepEqual(await Promise.all([0, 1, 2].map((i) => readFile(target(i), "utf8"))), ["abc", "xyz", "abc"]);
  assert.deepEqual((await require("../dist/lib/store.js").readHistory("card")).filter((e) => e.gone).map((e) => e.message).sort(), [names[0], names[2]]);

  // One by itself, and one from another copy store.
  await writeFile(target(3), "abc");
  await ends(carry("card", { name: names[3], store: "store", from: "first" }, true), "이미 있어 원본만 삭제");
  assert.equal(await there(source(3)), false);
  await ends(carry("card", { name: names[1], store: "store", from: "first" }, true), "같은 이름의 다른 파일", false);
  assert.ok(await there(source(1)));
  await ends(copyFiles("card", [names[4]], "store"), "1개 복사");
  await ends(copyFiles("card", [names[4]], "other"), "1개 복사");
  await ends(carry("card", { name: names[4], store: "store", from: "store other Sample" }, true), "이미 있어 원본만 삭제");
  assert.deepEqual([await there(target(4, join(root, "other"))), await there(source(4)), await there(target(4))], [false, true, true]);
  // Copying changes nothing at the original.
  await ends(copyFiles("card", [names[4]], "store"), "이미 있음");
  assert.ok(await there(source(4)));

  // The store is the same folder: nothing is deleted, with either choice.
  await ends(moveFiles("card", [names[5]], "alias"), "이미 있음");
  await ends(moveFiles("card", [names[5]], "alias", true), "1개 실패 (이미 그 저장소에 있음)", false);
  await ends(carry("card", { name: names[5], store: "alias", from: "first" }, true), "이미 있음");
  assert.equal(await readFile(source(5), "utf8"), "abc");
  // Also when it cannot be told.
  await writeFile(target(5), "abc");
  const { stat } = fs;
  fs.stat = async (file, options) => { const s = await stat(file, options); if (options?.bigint) s.ino = 0n; return s; };
  try { await ends(moveFiles("card", [names[5]], "store"), "1개 실패 (원본과 다른 파일인지 확인할 수 없음)", false); } finally { fs.stat = stat; }
  assert.ok(await there(source(5)));

  // An original that somebody changed long after the backup is not deleted.
  await writeFile(target(15), "abc");
  await moveFiles("card", [names[15]], "store");
  await shared.queue;
  assert.equal(copyView("card").ended.good, false);
  assert.ok(await there(source(15)));

  // Whole folders: one file in it that differs keeps all of it.
  await plant(join(shelf, "Tree", folders[0]));
  await plant(join(shelf, "Tree", folders[1]), "TWO");
  await ends(moveFiles("tree", folders, "store"), "1개 이동, 1개 이미 있어 원본만 삭제, 1개 실패 (같은 이름의 다른 파일)", false, "tree");
  assert.deepEqual(await Promise.all(folders.map((name) => there(join(trees, name)))), [false, true, false]);

  // Stopped while the second one is compared: only the first original is gone.
  const big = Buffer.alloc(24 * 1024 * 1024, 7), stopAt = async (view, nth, stop) => { for (let i = 0; i < 2000; i++) { const now = view(); if (now?.ended || now?.nth === nth) break; await wait(1); } stop(); };
  for (const i of [6, 7]) { await writeFile(source(i), big); await writeFile(target(i), big); }
  const run = moveFiles("card", [names[6], names[7]], "store");
  await run;
  await stopAt(() => copyView("card"), 2, () => stopCopy("card"));
  await shared.queue;
  assert.equal(copyView("card").ended.text, "취소됨");
  assert.deepEqual([await there(source(6)), await there(source(7)), await there(target(7))], [false, true, true]);

  // The way between PCs and into a cloud, here to a store of this PC.
  const wish = { id: "card", pc: "", to: "", depot: "far" }, items = (...all) => all.map((i) => ({ name: names[i], from: "first" }));
  const over = async (text) => { for (let i = 0; i < 400 && !shipView("card")?.ended; i++) await wait(20); assert.equal(shipView("card").ended?.text, text); };
  const guests = async () => (await read()).guests ?? [], at = async (i) => { const one = (await guests()).find((g) => g.name === names[i]); return join(far, one.sub, one.name); };
  await shipBatch(wish, items(8, 9, 10, 11), "delete", false, false);
  await over("4개 복사");
  await writeFile(await at(9), "xyz");
  await shipBatch(wish, items(8, 9, 12), "delete", true, false);
  await over("1개 이동, 1개 이미 있어 원본만 삭제, 1개 실패 (같은 이름의 다른 파일)");
  assert.deepEqual(await Promise.all([8, 9, 12].map((i) => there(source(i)))), [false, true, false]);
  assert.deepEqual([await readFile(await at(8), "utf8"), await readFile(await at(9), "utf8")], ["abc", "xyz"]);
  await ship({ ...wish, name: names[10], from: "first" }, "delete", true);
  await over("이미 있어 원본만 삭제");
  assert.equal(await there(source(10)), false);
  await assert.rejects(ship({ ...wish, name: names[11], from: "first" }, "delete", false), /이미 그 저장소에 있음/);
  assert.ok(await there(source(11)));
  // From a store into itself.
  const mine = (await guests()).find((g) => g.name === names[10]);
  await assert.rejects(ship({ ...wish, name: names[10], from: `guest ${mine.id}` }, "delete", true), /이미 그 저장소에 있음/);
  assert.equal(await readFile(await at(10), "utf8"), "abc");
  // The same file by another way.
  await rm(await at(11));
  await fs.link(source(11), await at(11));
  await shipBatch(wish, items(11), "delete", true, false);
  await over("이미 있음");
  assert.ok(await there(source(11)));
  // A PC with an older version does not tell which file it is: then it stays as before.
  await assert.rejects(accept({ depot: "far", name: names[8], folder: false, count: 1, bytes: 3, job: mine.job, made: undefined }, { same: true }), /이미 그 저장소에 있음/);
  // Stopped while it is compared.
  await writeFile(source(13), big);
  await shipBatch(wish, items(13), "delete", false, false);
  await over("1개 복사");
  const kept = (await guests()).length;
  await shipBatch(wish, items(13), "delete", true, false);
  for (let i = 0; i < 2000 && !(shipView("card").share > 0.05); i++) await wait(1);
  stopShip("card");
  await over("취소됨");
  await wait(200);
  assert.deepEqual([await there(source(13)), (await readFile(await at(13))).equals(big), (await guests()).length], [true, true, kept]);
  assert.deepEqual(await fs.readdir(join(root, "parcels")), []);
  await update(() => {});
});
