// Run after build with node --test scripts/explore-count.test.mjs. Only made-up files, all in one new folder.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";
import yazl from "yazl";

const zipped = async (names) => { const zip = new yazl.ZipFile(), all = []; for (const name of names) zip.addBuffer(Buffer.from(name), name); zip.addEmptyDirectory("empty"); zip.end(); for await (const one of zip.outputStream) all.push(one); return Buffer.concat(all); };

test("the files in a backup are counted", async (t) => {
  const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-count-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  process.env.PORT = "3993";
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js"), { insideOf } = lib("explore-count"), { exploreAnswer } = lib("virtual/explore"), { needs } = lib("login");
  const stamp = (name, n, end = "") => `${name}-20261230-10000${n}${end}`, zips = [0, 1, 2].map((n) => stamp("a", n, ".zip")), folder = stamp("f", 0), jobs = [], logs = {};
  await mkdir(join(root, "data", "history"), { recursive: true });
  for (const [id, method, names] of [["a", "zip", zips], ["f", "copy", [folder]]]) {
    const dest = join(root, id), source = join(root, `source-${id}`);
    for (const dir of [dest, source]) await mkdir(dir, { recursive: true });
    const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * 864e5).toISOString(), size: 3, durationMs: 1000, names: { first: message } }));
    await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: id, source, snapshots: names }));
    await writeFile(join(root, "data", "history", `${id}.jsonl`), log.map((e) => JSON.stringify(e) + "\n").join(""));
    logs[id] = log.toReversed();
    jobs.push({ id, name: id, source, dest, type: "folder", method, keep: 5, enabled: false });
  }
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs, state: {}, logs, depots: [] }));
  const names = ["Art/a.PNG", "Art/b.png", "Art/deep/c.png", "b.fbx", "a.fbx", "x.cs", ".gitignore", "LICENSE", "원래 위치.txt"];
  const bytes = await zipped(names);
  await writeFile(join(root, "a", zips[0]), bytes);
  await writeFile(join(root, "a", zips[1]), "no zip at all, but long enough to be looked at");
  await writeFile(join(root, "a", zips[2]), await zipped(Array.from({ length: 25 }, (_, i) => `f.k${i}`)));
  await mkdir(join(root, "f", folder, "Art", "deep"), { recursive: true });
  for (const name of names) await writeFile(join(root, "f", folder, ...name.split("/")), name);

  const right = { files: 8, kinds: ["png", "fbx", "cs"] }, ask = (job, name, whole = true) => insideOf({ job, place: "first", name }, whole);
  assert.deepEqual(await ask("a", zips[0]), right);
  assert.deepEqual(await ask("a", zips[0], false), right); // who sees only the stores, too
  assert.deepEqual(await ask("f", folder), right);
  const many = await ask("a", zips[2]);
  assert.deepEqual([many.files, many.kinds.length, many.more], [25, 20, true]);
  await writeFile(join(root, "a", zips[0]), await zipped(["one.txt"]));
  await assert.rejects(ask("a", zips[1]), /깨짐/);
  await assert.rejects(ask("a", "none.zip"), /없음/);
  await assert.rejects(insideOf({ job: "a", place: "first" }, true), /없음/);
  assert.throws(() => exploreAnswer("virtual-1", "inside", {}), /열어 보기 불가/);
  assert.equal(needs("POST", "/api/explore/inside"), "view");
});
