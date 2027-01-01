// Run after build with node --test scripts/takes.test.mjs. Only made-up files in a folder of its own.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("the lines of a card tell what their folders take up", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "fake-takes-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3998" });
  const { takes } = createRequire(import.meta.url)("../dist/lib/takes.js");
  const put = async (size, ...at) => { const file = join(root, ...at); await mkdir(join(file, ".."), { recursive: true }); await writeFile(file, "x".repeat(size)); };
  const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", source: join(root, "source"), tempDir: join(root, "temp"), dest: join(root, "save", id), ...more });
  const one = card("one", { more: [{ id: "far", dest: join(root, "nowhere") }], stores: [{ id: "s", name: "", dest: join(root, "keep") }, { id: "unset", name: "", dest: "" }] }), two = card("two", { dest: join(root, "save", "one") + "\\" }), draft = card("three", { draft: true });
  const data = { jobs: [one, two, draft] };
  await put(10, "temp", "backup-dashboard-one", "a", "b.zip"); await put(5, "temp", "backup-dashboard-two", "c.zip"); await put(1, "temp", "note.txt");
  await put(7, "save", "one", "x.zip"); await put(8, "save", "one", "deep", "er", "y.zip"); await put(99, "elsewhere", "big.bin"); await put(3, "keep", "one", "z.zip");
  await symlink(join(root, "elsewhere"), join(root, "save", "one", "link"), "junction"); // not followed
  const settled = async (job, wait = true) => { for (let i = 0; i < 100; i++) { const all = await takes(job, data, wait); wait = true; if (Object.values(all).every((its) => its.state !== "looks" && !its.again)) return all; await new Promise((done) => setTimeout(done, 20)); } assert.fail("waited too long"); };

  assert.equal((await takes(one, data, false)).temp.state, "looks"); // the answer does not wait for the number
  // No records here, so none of it is a backup file, see takes-kinds.test.mjs for those.
  const none = { files: 0, bytes: 0 }, other = (files, bytes) => ({ files, bytes, backups: none, mine: none, ours: none, others: { files, bytes } });
  assert.deepEqual(await settled(one), {
    temp: { state: "done", files: 3, bytes: 16, cards: 2, own: { files: 1, bytes: 10 } },
    first: { state: "done", ...other(2, 15), ...(process.platform === "win32" && { cards: 2 }) },
    far: { state: "none" },
    "store s": { state: "done", ...other(1, 3) },
  });
  assert.deepEqual((await settled(two)).temp.own, { files: 1, bytes: 5 });

  // Something new: nobody counts because of the one who only waits, and the old number stays until the new one is there.
  await new Promise((done) => setTimeout(done, 2100));
  await put(100, "save", "one", "new.zip");
  assert.equal((await takes(one, data, true)).first.again, undefined);
  const first = (await takes(one, data, false)).first;
  assert.deepEqual([first.again, first.files], [true, 2]);
  assert.deepEqual([(await settled(one)).first.files, (await settled(one)).first.bytes], [3, 115]);
});
