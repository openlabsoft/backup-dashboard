// Run after build with node --test scripts/new-folder.test.mjs. Only made-up folders.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("a new folder begins with the lowest free number, and never takes a name that is there", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "fake-folder-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  const require = createRequire(import.meta.url), { freeName, isTaken, TAKEN } = require("../dist/lib/free-name.js"), { makeFolder } = require("../dist/lib/find.js");
  assert.equal(freeName("새 폴더", []), "새 폴더");
  assert.equal(freeName("새 폴더", ["새 폴더2", "Other"]), "새 폴더");
  assert.equal(freeName("새 폴더", ["새 폴더"]), "새 폴더 (2)");
  assert.equal(freeName("새 폴더", ["새 폴더", "새 폴더 (3)"]), "새 폴더 (2)");
  assert.equal(freeName("새 폴더", ["새 폴더".normalize("NFD"), "새 폴더 (2)", "새 폴더 (3)"]), "새 폴더 (4)");
  assert.equal(freeName("New", ["NEW", "new (2)"]), "New (3)");
  assert.ok(isTaken("Test", ["test"]) && !isTaken("Test", ["Test 2"]));
  const at = join(root, "at");
  await mkdir(join(at, "One"), { recursive: true });
  await writeFile(join(at, "file"), "");
  for (const name of ["One", "file", ...(process.platform === "win32" ? ["one"] : [])]) await assert.rejects(makeFolder(at, name), { message: TAKEN });
  assert.equal(await makeFolder(at, "Two"), join(at, "Two"));
  assert.deepEqual((await readdir(at)).sort(), ["One", "Two", "file"]);
});
