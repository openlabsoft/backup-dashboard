// Run after build with node --test scripts/explore-empty.test.mjs. Only made-up folders.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";

test("a folder with nothing in it can be deleted, and no other", async (t) => {
  const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-empty-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3996" });
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const { listOf, stale } = lib("explore"), { checkAll, carryAll } = lib("explore-moves"), { dropEmpty } = lib("explore-empty"), { shared } = lib("store"), { openDest } = lib("marker");
  const at = (...parts) => join(root, ...parts);
  for (const dir of ["out/empty", "out/hollow/a/b", "out/hidden", "out/file", "out/real", "back/one", "nest", "keep/left", "source", "temp/work", "own", "data/history"]) await mkdir(at(dir), { recursive: true });
  await writeFile(at("out/hidden/.secret"), "x"); await writeFile(at("out/file/note.txt"), "x"); await symlink(at("out/real"), at("out/link"), "junction");
  const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", source: at("source"), tempDir: at("temp"), dest: at("own"), keep: 3, enabled: false, ...more });
  const one = card("one", { dest: at("back", "one"), depot: { id: "b", sub: "one" } });
  await writeFile(at("data/backups.json"), JSON.stringify({ depotsSplit: true, state: {}, logs: {}, jobs: [one, card("two", { dest: at("nest", "x", "y"), depot: { id: "n", sub: "x/y" } })],
    depots: [{ id: "b", name: "Back", dest: at("back") }, { id: "n", name: "Nest", dest: at("nest") }, { id: "k", name: "Keep", dest: at("keep"), copy: true }] }));
  const why = async (dir, name) => { stale(); const line = (await listOf({ path: dir }, true)).entries.find((e) => e.name === name); return line.no.delete; };
  const drop = (...paths) => carryAll({ paths, move: true }, true);

  // Outside of every store.
  assert.equal(await why(at("out"), "empty"), undefined);
  assert.match((await listOf({ path: at("out") }, true)).entries.find((e) => e.name === "empty").no.move, /삭제만/);
  assert.match(await why(at("out"), "hollow"), /안쪽부터/);
  for (const name of ["hidden", "file", "link"]) { assert.match(await why(at("out"), name), /저장소 밖/); await assert.rejects(drop(at("out", name))); }
  await assert.rejects(drop(at("out", "hollow")));
  await assert.rejects(drop(root.slice(0, 3)), /삭제 불가/);
  await assert.rejects(carryAll({ paths: [at("out", "empty")], move: true }, false), /권한/);
  const { folders } = await checkAll({ paths: [at("out", "empty"), at("out", "file")] });
  assert.deepEqual(folders.map((f) => [f.files, !!f.no.delete, !!f.no.move]), [[0, false, true], [0, true, true]]);
  await drop(at("out", "empty"));
  for (const dir of ["b", "a", ""]) await drop(at("out", "hollow", ...(dir === "b" ? ["a", "b"] : dir ? [dir] : [])));
  assert.deepEqual(["empty", "hollow", "hidden/.secret", "file/note.txt", "real", "link"].map((one) => existsSync(at("out", one))), [false, false, true, true, true, true]);
  // A file that came in meanwhile.
  await mkdir(at("out/late")); await writeFile(at("out/late/new.txt"), "x");
  await assert.rejects(dropEmpty(at("out/late")), /비어 있지 않아/); await assert.rejects(drop(at("out/late")), /비어 있지 않아/);
  assert.ok(existsSync(at("out/late/new.txt")));

  // What is registered, or used by a card.
  assert.match(await why(root, "source"), /원본/); assert.match(await why(root, "temp"), /빈 폴더가/); assert.match(await why(at("temp"), "work"), /중간 저장/);
  assert.match(await why(root, "nest"), /다음 백업/); assert.match(await why(root, "back"), /안쪽부터/);
  assert.equal(await why(at("keep"), "left"), undefined); await drop(at("keep/left")); assert.match(await why(root, "keep"), /공용 영구 저장소/);
  shared.active.add("one"); assert.match(await why(at("back"), "one"), /백업 중/); shared.active.delete("one");
  const check = async (dir) => { stale(); return (await checkAll({ paths: [dir] })).folders[0]; };
  assert.deepEqual((await check(at("back/one"))).cards.map((c) => c.id), ["one"]); await drop(at("back/one"));
  const store = await check(at("back")); assert.deepEqual([store.store.name, store.cards.map((c) => c.id), store.no.delete], ["Back", ["one"], undefined]);
  await drop(at("back")); assert.ok(!existsSync(at("back")));
  await openDest(one); assert.ok(existsSync(at("back/one"))); // the next backup makes it again
});