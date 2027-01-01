// Run after build with node --test scripts/explore-compare.test.mjs. Only made-up files, all in one new folder.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, parse } from "node:path";
import test from "node:test";
import yazl from "yazl";

const DAY = 864e5, when = new Date("2026-12-30T10:00:00Z"), later = new Date("2026-12-31T10:00:00Z");
const made = async (files) => { const zip = new yazl.ZipFile(), all = []; for (const [name, [words, mtime = when]] of Object.entries(files)) zip.addBuffer(Buffer.from(words), name, { mtime }); zip.end(); for await (const one of zip.outputStream) all.push(one); return Buffer.concat(all); };

test("two backups are compared by their files", async (t) => {
  const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-compare-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  process.env.PORT = "3994";
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js"), { compareTwo } = lib("explore-compare"), { exploreAnswer } = lib("virtual/explore"), { needs } = lib("login");
  const named = (name, n, end = "") => Array.from({ length: n }, (_, i) => `${name}-20261230-10000${i}${end}`), zips = named("a", 3, ".zip"), folders = named("f", 2), dumps = named("d", 2), jobs = [], logs = {};
  await mkdir(join(root, "data", "history"), { recursive: true });
  for (const [id, type, method, names] of [["a", "folder", "zip", zips], ["f", "folder", "copy", folders], ["d", "mysql", undefined, dumps]]) {
    const dest = join(root, id), source = join(root, `source-${id}`);
    for (const dir of [dest, source]) await mkdir(dir, { recursive: true });
    const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * DAY).toISOString(), size: 3, durationMs: 1000, names: { first: message } }));
    await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: id, source, snapshots: names }));
    await writeFile(join(root, "data", "history", `${id}.jsonl`), log.map((e) => JSON.stringify(e) + "\n").join(""));
    logs[id] = log.toReversed();
    jobs.push({ id, name: id, source, dest, type, method, keep: 5, enabled: false });
  }
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs, state: {}, logs, depots: [] }));
  const a = (name) => join(root, "a", name), f = (...way) => join(root, "f", ...way);
  const ask = async (old, now, more = {}, whole = true) => { for (;;) { const got = await compareTwo({ old, now, ...more }, whole); if (got.lines) return got; } };
  const brief = ({ lines }) => lines.map(({ way, kind, before, after, by }) => [way, kind, before?.bytes, after?.bytes, ...(by ? [by] : [])]);

  // Zips: the same size with other words is a change, another date alone is none. What the dashboard puts in is left out.
  const old = { "Assets/Player.cs": ["one"], "Assets/big.bin": ["x".repeat(500)], "Assets/same.txt": ["same"], "old/gone.txt": ["gone!"], "원래 위치.txt": ["1"] };
  const now = { "Assets/Player.cs": ["two", later], "Assets/big.bin": ["x".repeat(900)], "Assets/same.txt": ["same", later], "new/설명.txt": ["hi"], "원래 위치.txt": ["22"] };
  for (const name of dumps) { await mkdir(join(root, "d", name)); await writeFile(join(root, "d", name, "all.sql.gz"), name); }
  const fill = async (top, files) => { for (const [name, [words, at = when]] of Object.entries(files)) { const file = f(top, ...name.split("/")); await mkdir(dirname(file), { recursive: true }); await writeFile(file, words); await utimes(file, at, at); } };
  await fill(folders[0], old);
  await fill(folders[1], now);
  await writeFile(a(zips[0]), await made(old));
  await writeFile(a(zips[1]), await made(now));
  await writeFile(a(zips[2]), "no zip at all, but long enough to be looked at");
  const all = await ask(a(zips[0]), a(zips[1]));
  assert.deepEqual(brief(all), [["Assets/Player.cs", "changed", 3, 3], ["Assets/big.bin", "changed", 500, 900], ["new/설명.txt", "added", undefined, 2], ["old/gone.txt", "gone", 5, undefined]]);
  assert.deepEqual(all.sums, { added: { files: 1, bytes: 2 }, changed: { files: 2, bytes: 400 }, gone: { files: 1, bytes: -5 }, same: { files: 1, bytes: 4 } });
  assert.deepEqual([all.old.files, all.now.bytes, all.old.entry.file.card.id, all.total, all.lines[0].after.at], [4, 909, "a", 4, later.toISOString()]);
  assert.deepEqual(brief(await ask(a(zips[0]), a(zips[1]), { sort: "size" })).map(([way]) => way), ["Assets/big.bin", "old/gone.txt", "new/설명.txt", "Assets/Player.cs"]);
  assert.deepEqual([brief(await ask(a(zips[0]), a(zips[1]), { kind: "gone" })).length, brief(await ask(a(zips[0]), a(zips[1]), { word: "PLAYER" })).length], [1, 1]);
  assert.equal((await ask(a(zips[1]), a(zips[0]))).sums.added.files, 1);
  assert.equal((await ask(a(zips[0]), a(zips[1]), {}, false)).total, 4); // who sees only the stores, too

  // What cannot be compared says why.
  await assert.rejects(ask(a(zips[0]), a(zips[2])), /깨짐/);
  await assert.rejects(ask(a(zips[0]), a(zips[0])), /서로 다른/);
  await assert.rejects(ask(a(zips[0]), ""), /두 개/);
  await assert.rejects(ask(a(zips[0]), join(root, "a")), /백업 파일만/);
  await assert.rejects(ask(join(root, "d", dumps[0]), join(root, "d", dumps[1])), /데이터베이스/);
  await writeFile(join(root, "x.zip"), await made(old));
  await writeFile(join(root, "x.7z"), "x");
  await assert.rejects(ask(join(root, "x.zip"), a(zips[1]), {}, false), /권한 없음/);
  await assert.rejects(ask(join(root, "x.zip"), join(root, "x.7z")), /7z/);
  assert.throws(() => exploreAnswer("x", "compare", {}), /가상/);
  assert.deepEqual([needs("POST", "/api/explore/compare"), needs("GET", "/api/explore/compare") === "view"], ["view", false]);

  // Folders: by size and date, and by what is in them where the date alone is another one. Also against a zip.
  const both = await ask(f(folders[0]), f(folders[1]));
  assert.deepEqual([brief(both), both.sums, both.shut, both.sizes], [brief(all), all.sums, undefined, undefined]);
  assert.deepEqual(brief(await ask(a(zips[0]), f(folders[1]))), brief(all));

  // Many files: page by page, and quick.
  const many = (n, more) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`d${i % 50}/f${i}.txt`, [i % 10 ? "x" : more]]));
  await writeFile(join(root, "m1.zip"), await made(many(3000, "a")));
  await writeFile(join(root, "m2.zip"), await made(many(3050, "b")));
  const from = Date.now(), first = await ask(join(root, "m1.zip"), join(root, "m2.zip"));
  assert.ok(Date.now() - from < 10_000);
  assert.deepEqual([first.total, first.lines.length, first.next, first.sums.changed.files, first.sums.added.files], [350, 200, 200, 300, 50]);
  const last = await ask(join(root, "m1.zip"), join(root, "m2.zip"), { after: 250 });
  assert.deepEqual([last.lines.length, last.next], [100, undefined]);
});
