// Run after build with node --test scripts/takes-kinds.test.mjs. Only made-up files in a folder of its own.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("what is no backup file in the folder of a card is counted apart", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "fake-takes-kinds-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3997" });
  const require = createRequire(import.meta.url), { read, shared } = require("../dist/lib/store.js"), { carry } = require("../dist/lib/disk-moves.js"), { takes } = require("../dist/lib/takes.js");
  const put = async (size, ...at) => { const file = join(root, ...at); await mkdir(join(file, ".."), { recursive: true }); await writeFile(file, "x".repeat(size)); };
  const ONE = "one-20261231-100000.zip", TWO = "one-20261230-100000", OTHER = "two-20261231-100000.zip"; // the second one is a folder
  const jobs = [], logs = {}, marker = {};
  const card = async (id, names, more = {}) => {
    const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - i * 1000).toISOString(), size: 3, durationMs: 1000, names: { first: message } })), dest = join(root, "save", id);
    await put(0, "source", id, "a.txt");
    marker[id] = JSON.stringify({ jobId: id, source: join(root, "source", id), snapshots: names });
    await mkdir(dest, { recursive: true });
    await writeFile(join(dest, "backup-dashboard.json"), marker[id]);
    await mkdir(join(root, "data", "history"), { recursive: true });
    await writeFile(join(root, "data", "history", `${id}.jsonl`), log.toReversed().map((e) => JSON.stringify(e) + "\n").join(""));
    logs[id] = log;
    jobs.push({ id, name: id, type: "folder", method: "zip", source: join(root, "source", id), tempDir: join(root, "temp"), dest, keep: 9, enabled: false, ...more });
  };
  await card("one", [ONE, TWO], { stores: [{ id: "s", name: "", dest: join(root, "keep"), depot: { id: "far", sub: "both" } }] });
  await card("two", [OTHER], { stores: [{ id: "t", name: "", dest: join(root, "keep"), depot: { id: "far", sub: "both" } }] });
  await put(3, "save", "one", ONE); await put(4, "save", "one", TWO, "deep", "a.bin"); await put(5, "save", "one", TWO, "b.bin");
  await put(3, "save", "two", OTHER);
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs, state: {}, logs, depots: [{ id: "far", name: "Far", dest: join(root, "keep"), copy: true }] }));
  const send = async (card, name, store) => { for (let i = 0; ; i++) try { return await carry(card, { from: "first", name, store }, false); } catch (e) { if (i > 50 || !/중\. 끝난 뒤/.test(e.message)) throw e; await new Promise((done) => setTimeout(done, 100)); } };
  await send("one", ONE, "s"); await send("two", OTHER, "t");
  while (shared.active.size) await new Promise((done) => setTimeout(done, 50));
  await shared.queue;
  const settled = async () => { const data = await read(); for (let i = 0; i < 400; i++) { const all = await takes(data.jobs[0], data, i > 0); if (Object.values(all).every((its) => its.state !== "looks" && !its.again)) return all; await new Promise((done) => setTimeout(done, 20)); } assert.fail("waited too long"); };

  let all = await settled();
  const sum = (files, bytes) => ({ files, bytes }), parts = ({ files, backups, mine, ours, others }) => [files, backups, mine, ours, others];
  assert.deepEqual(parts(all.first), [4, sum(3, 12), sum(3, 12), sum(1, marker.one.length), sum(0, 0)]);
  // Two cards with one folder: all are backup files, and one of them is that of this card.
  assert.deepEqual(parts(all["store s"]), [2, sum(2, 6), sum(1, 3), sum(0, 0), sum(0, 0)]);
  assert.equal(all.temp.backups, undefined);

  // The name of a backup alone makes no backup file.
  await put(7, "save", "one", "one-20261229-100000.zip"); await put(8, "save", "one", "sub", "note.txt"); await put(9, "keep", "both", "photo.png");
  await new Promise((done) => setTimeout(done, 2100));
  all = await settled();
  assert.deepEqual(parts(all.first), [6, sum(3, 12), sum(3, 12), sum(1, marker.one.length), sum(2, 15)]);
  assert.deepEqual(parts(all["store s"]), [3, sum(2, 6), sum(1, 3), sum(0, 0), sum(1, 9)]);
});