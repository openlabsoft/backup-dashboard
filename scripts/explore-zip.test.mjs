// Run after build with node --test scripts/explore-zip.test.mjs. Only made-up files, all in one new folder.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import yazl from "yazl";

const top = parse(import.meta.dirname).root, NOISE = Buffer.from(Array.from({ length: 3_000_000 }, (_, i) => (i * 7919 + (i >> 7)) & 255));
const made = async (fill) => { const zip = new yazl.ZipFile(), all = []; fill(zip); zip.end(); for await (const one of zip.outputStream) all.push(one); return Buffer.concat(all); };
// The same zip with other names of the same length, as no honest program writes them.
const named = (zip, from, to) => { assert.equal(Buffer.byteLength(from), Buffer.byteLength(to)); return Buffer.from(zip.toString("latin1").replaceAll(Buffer.from(from).toString("latin1"), Buffer.from(to).toString("latin1")), "latin1"); };

test("a zip is looked at like a folder, and single files come out of it", async (t) => {
  const root = await realpath(await mkdtemp(join(top, "fake-zip-"))), at = (...parts) => join(root, ...parts);
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = at("data");
  process.env.PORT = "3996";
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const { inZip, zipOf, packNo, written } = lib("explore-path"), { zipList, zipAbout, checkZip, beginZip } = lib("explore-zip"), { freeTask } = lib("explore-free"), { listOf, linksOf, makeIn } = lib("explore"), { indexOf, openZip, readOne } = lib("zip-index"), { read } = lib("store");
  const source = at("source"), dest = at("store"), a = at("a");
  for (const dir of [source, dest, a, at("data"), at("temp")]) await mkdir(dir, { recursive: true });
  await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs: [{ id: "card", name: "Sample", source, dest, tempDir: at("temp"), type: "folder", method: "zip", keep: 3, enabled: false }], state: {}, logs: {}, depots: [] }));
  const when = new Date("2026-12-30T10:00:00Z"), good = await made((zip) => {
    zip.addBuffer(Buffer.from("class Player {}"), "Assets/Scripts/Player.cs", { mtime: when });
    zip.addBuffer(NOISE, "Assets/big.bin", { compress: false, mtime: when });
    zip.addBuffer(Buffer.from("한글"), "Assets/설명.txt", { mtime: when });
    zip.addEmptyDirectory("Empty");
    zip.addBuffer(Buffer.from("top"), "readme.txt", { mtime: when });
  });
  const file = join(dest, "Sample.zip");
  await writeFile(file, good);
  const list = (way = "", more = {}, zip = file) => zipList({ path: inZip(zip, way), ...more }, true), names = (page) => page.entries.map((one) => one.name);

  // Names.
  assert.deepEqual([zipOf(inZip("at:x|D:\\a|b.zip", "c|d/e")), zipOf("D:\\a.zip"), written(inZip("at:x|D:\\a.zip", "b/c"))], [{ zip: "at:x|D:\\a|b.zip", way: "c|d/e" }, undefined, "D:\\a.zip\\b\\c"]);
  assert.deepEqual(["a.zip", "a.ZIP.001", "a.txt"].map(packNo), ["", "", undefined]);
  for (const one of ["a.7z", "a.zip.002", "a.z01", "a.tar.gz", "a.7z.001"]) assert.ok(packNo(one), one);

  // Looking.
  let page = await list();
  assert.deepEqual([names(page), page.zip.files, page.zip.bytes, page.zip.left, page.up], [["Assets", "Empty", "readme.txt"], 4, 15 + NOISE.length + 6 + 3, 0, page.way.at(-2).path]);
  assert.deepEqual([page.entries[0].bytes, page.entries[2].at, page.entries[2].free.copy, !!page.entries[2].free.move, !!page.entries[2].no.copy], [15 + NOISE.length + 6, when.toISOString(), undefined, true, true]);
  page = await list("Assets/Scripts");
  assert.deepEqual([names(page), page.way.slice(-3).map((one) => one.name)], [["Player.cs"], ["Sample.zip", "Assets", "Scripts"]]);
  assert.deepEqual([names(await list("", { word: "player", deep: true })), names(await list("", { word: "player" }))], [["Player.cs"], []]);
  assert.deepEqual([(await zipAbout({ path: inZip(file, "Assets") }, true)).files, (await linksOf({ paths: [inZip(file, "Assets/big.bin")] }, true)).texts], [3, [join(file, "Assets", "big.bin")]]);
  await assert.rejects(list("Assets/none"), /없음/);
  await assert.rejects(list("../source"), /없음/);
  // Nothing else of the explorer goes into it, and who sees only the stores sees only the zips there.
  await assert.rejects(listOf({ path: inZip(file) }, true), /zip 안은/);
  await assert.rejects(makeIn({ path: inZip(file), name: "x" }), /zip 안은/);
  await writeFile(join(a, "out.zip"), good);
  await assert.rejects(zipList({ path: inZip(join(a, "out.zip")) }, false), /권한 없음/);
  assert.equal((await zipList({ path: inZip(file) }, false)).total, 3);

  // Taking out.
  const run = async (ways, to, more = {}, zip = file) => { assert.ok(to.startsWith(root)); let its = await beginZip({ act: "copy", paths: ways.map((way) => inZip(zip, way)), to, ...more }); while (!its.ended) { await new Promise((ok) => setTimeout(ok, 10)); its = freeTask(its); } return its; };
  const told = ({ done, skipped, replaced, failed }) => [done, skipped, replaced, failed], say = (...way) => readFileSync(at(...way), "utf8");
  assert.deepEqual(told(await run(["Assets/Scripts/Player.cs"], a)), [1, 0, 0, 0]);
  assert.deepEqual([say("a", "Player.cs"), (await readdir(a)).sort()], ["class Player {}", ["Player.cs", "out.zip"]]);
  await writeFile(join(a, "Player.cs"), "mine");
  const check = await checkZip({ paths: [inZip(file, "Assets/Scripts/Player.cs")], to: a });
  assert.deepEqual([check.goal.no, check.items[0].there.bytes, check.items[0].bytes], ["", 4, 15]);
  assert.deepEqual([told(await run(["Assets/Scripts/Player.cs"], a)), say("a", "Player.cs")], [[0, 1, 0, 0], "mine"]);
  assert.deepEqual([told(await run(["Assets/Scripts/Player.cs"], a, { over: true })), say("a", "Player.cs")], [[1, 0, 1, 0], "class Player {}"]);
  assert.deepEqual(told(await run(["Assets", "Assets/big.bin", "Empty"], a)), [2, 0, 0, 0]);
  assert.ok(readFileSync(join(a, "Assets", "big.bin")).equals(NOISE) && existsSync(join(a, "Empty")));
  assert.equal(say("a", "Assets", "설명.txt"), "한글");
  for (const to of [source, dest, at("data"), at("temp")]) { await assert.rejects(run(["readme.txt"], to), /./, to); assert.ok((await checkZip({ paths: [inZip(file, "readme.txt")], to })).goal.no, to); }
  for (const act of ["move", "delete"]) await assert.rejects(run(["readme.txt"], a, { act }), /zip 안은/);
  await assert.rejects(beginZip({ act: "copy", paths: [inZip(file, "readme.txt")], to: inZip(file) }), /./);
  assert.ok(readFileSync(file).equals(good));

  // By way of a link nothing is written.
  await mkdir(at("b"));
  await symlink(source, at("b", "Assets"), "junction");
  assert.equal(told(await run(["Assets"], at("b")))[0], 0);
  assert.deepEqual(await readdir(source), []);

  // Names that lead out of the folder are not even shown.
  const bad = named(named(await made((zip) => { for (const name of ["aaaaaaa/evil.txt", "/b/evil.txt".replace("/", "x"), "ok.txt", "c_/evil.txt"]) zip.addBuffer(Buffer.from("evil"), name); }), "aaaaaaa/evil.txt", "../../../evil.tx"), "c_/evil.txt", "c:/evil.txt"), evil = join(a, "evil.zip");
  await writeFile(evil, named(bad, "xb/evil.txt", "/b/evil.txt"));
  page = await list("", {}, evil);
  assert.deepEqual([names(page), page.zip.left], [["ok.txt"], 3]);
  assert.equal(told(await run(["ok.txt"], at("b"), {}, evil))[0], 1);

  // Broken, locked, and no zip at all.
  const broken = Buffer.from(good), spot = broken.indexOf(NOISE.subarray(0, 64));
  broken[spot + 5000] ^= 255;
  await writeFile(join(a, "broken.zip"), broken);
  const its = await run(["Assets/big.bin", "readme.txt"], at("b"), {}, join(a, "broken.zip"));
  assert.deepEqual([told(its), (await readdir(at("b"))).sort()], [[1, 0, 0, 1], ["Assets", "ok.txt", "readme.txt"]]);
  assert.match(its.whys[0], /깨짐/);
  const locked = Buffer.from(await made((zip) => zip.addBuffer(Buffer.from("secret"), "s.txt", { compress: false })));
  locked[locked.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 8] |= 1;
  locked.writeUInt32LE(18, locked.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 20);
  await writeFile(join(a, "locked.zip"), locked);
  assert.match((await list("", {}, join(a, "locked.zip"))).entries[0].no.copy, /암호/);
  assert.match((await run(["s.txt"], at("b"), {}, join(a, "locked.zip"))).whys[0], /암호/);
  await writeFile(join(a, "no.zip"), "no zip");
  await assert.rejects(list("", {}, join(a, "no.zip")), /깨짐/);
  await writeFile(join(a, "x.7z"), "7z");
  await assert.rejects(list("", {}, join(a, "x.7z")), /7z/);

  // In parts, and only what is needed is read.
  for (let i = 0; i * 1_000_000 < good.length; i++) await writeFile(join(a, `cut.zip.00${i + 1}`), good.subarray(i * 1_000_000, (i + 1) * 1_000_000));
  assert.equal(told(await run(["Assets/big.bin"], at("b", "..", "temp", "..", "b"), {}, join(a, "cut.zip.001")))[0], 1);
  assert.ok(readFileSync(at("b", "big.bin")).equals(NOISE));
  const long = await made((zip) => { for (let i = 0; i < 12; i++) zip.addBuffer(NOISE, `big${i}`, { compress: false }); zip.addBuffer(Buffer.from("small"), "small.txt"); });
  let got = 0;
  const bits = [{ size: long.length, open: async (from = 0) => Readable.from((async function* () { for (let i = from; i < long.length; i += 65536) { const some = long.subarray(i, i + 65536); got += some.length; yield some; } })()) }];
  const { top: shelf } = await indexOf("made up", bits), zip = await openZip(bits), all = [];
  for await (const one of await readOne(zip, shelf.in.get("small.txt"))) all.push(one);
  zip.zip.close();
  assert.equal(Buffer.concat(all).toString(), "small");
  assert.ok(got < long.length / 2, `${got} of ${long.length}`);
  assert.equal((await read()).jobs.length, 1);
});
