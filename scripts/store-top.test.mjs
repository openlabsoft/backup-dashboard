// Run after build with node --test scripts/store-top.test.mjs. Only made-up cards and stores in a new data folder; nothing is backed up.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import test from "node:test";

test("the top of a drive becomes no store, and one that is there goes on", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "fake-top-")), top = parse(root).root;
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  const lib = (name) => createRequire(import.meta.url)("../dist/lib/" + name + ".js");
  const source = join(root, "source"), dest = join(root, "dest"), other = join(root, "other");
  for (const dir of [source, dest, other, join(root, "data")]) await mkdir(dir);
  const job = (id, more) => ({ id, name: id, type: "folder", method: "zip", source, address: "", program: "", dest, days: 1, keep: 3, time: "03:00", retryMinutes: 10, prefix: id, enabled: true, ...more });
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, state: {}, logs: {}, jobs: [job("card-one"), job("card-top", { source: join(root, "x"), dest: top }), job("card-copy", { dest: join(root, "more"), stores: [{ id: "store-top", name: "", dest: top }] })], depots: [{ id: "depot-top", name: "Top", dest: top, copy: true }, { id: "depot-two", name: "Two", dest: other }] }));
  const { topOf, topFault, TOP } = lib("top"), { parseJob, parseDepot, checkPlace, lacking } = lib("validate"), { formOf } = lib("job-form"), { saveDepot, shareFrom } = lib("depots"), { makeStore } = lib("explore-store"), { changePlace } = lib("copies"), { movePlace } = lib("place-move"), { read, update } = lib("store");

  for (const [typed, is] of [["E:", "e:\\"], ["E:\\", "e:\\"], ["e:/", "e:\\"], ["E:\\.", "e:\\"], ['"E:\\"', "e:\\"], [" E:\\\\ ", "e:\\"], ["E:\\x\\..", "e:\\"], ["E:\\..", "e:\\"], ["E:\\ . ", "e:\\"], ["\\\\PC\\Share", "\\\\pc\\share\\"], ["\\\\PC\\Share\\", "\\\\pc\\share\\"], ["//PC/Share/.", "\\\\pc\\share\\"], ["\\\\PC\\E$\\", "\\\\pc\\e$\\"], ["\\\\PC\\Share\\..", "\\\\pc\\share\\"], ["/", "/"], ["//", "/"], ["/./", "/"], ["/a/..", "/"]]) assert.equal(topOf(typed), is, typed);
  for (const typed of ["", undefined, "E:\\Backups", "E:\\a\\..\\b", "E:\\.hidden", "\\\\PC\\Share\\Backups", "/mnt", "/mnt/disk/x", "backups", "E"]) assert.equal(topOf(typed), undefined, String(typed));
  assert.deepEqual([topFault("E:", "e:\\"), topFault("E:", "F:\\"), topFault("E:\\x", "E:\\")], [undefined, TOP, undefined]);

  const data = await read(), [one, high, copy] = data.jobs, save = (old, more, loose = []) => parseJob({ ...formOf(old), type: "folder", ...more }, [], old, loose, { depots: data.depots }, []), no = /드라이브 맨 위에는 저장 불가/;
  // The settings of a card: each of its places and stores, also when what is wrong is kept otherwise.
  const own = { share: "no", storage: "folder" };
  for (const typed of [top, `${top}.`, "E:", "\\\\PC\\Share"]) {
    assert.throws(() => save(one, { ...own, dest: typed }), no);
    assert.throws(() => save(one, { more: [{ id: "abcdefgh", ...own, dest: typed }] }), no);
    assert.throws(() => save(one, { stores: [{ id: "store-new", dest: typed }] }), no);
    assert.throws(() => parseDepot({ storage: "folder", dest: typed }, "depot-new", [], []), no);
    assert.throws(() => checkPlace(one, "first", typed, []), no);
    await assert.rejects(saveDepot("depot-new", { name: "New", storage: "folder", dest: typed }), no);
    await assert.rejects(saveDepot("depot-two", { storage: "folder", dest: typed }), no);
    await assert.rejects(changePlace("card-one", "first", typed, "leave"), no);
    await assert.rejects(movePlace("card-one", "first", { share: "no", storage: "folder", dest: typed }, "leave", async () => assert.fail()), no);
  }
  for (const [role, both] of [["backup", true], ["permanent", true], ["backup", false], ["permanent", false]]) await assert.rejects(makeStore(top, role, "New", both, both ? [] : ["card-one"]), no);
  assert.equal(save(one, { ...own, dest: join(root, "new") }).dest, join(root, "new"));

  // What is there already is kept with all else that is changed, and can go to a folder. It is not taken to another place of the card.
  const kept = save(high, { keep: 5 }), copies = save(copy, { keep: 5, stores: [{ id: "store-top", dest: top }] });
  assert.deepEqual([kept.dest, kept.keep, copies.stores[0].dest, copies.keep], [top, 5, top, 5]);
  assert.equal(save(high, { ...own, dest: other }).dest, other);
  assert.throws(() => save(copy, { stores: [{ id: "store-new", dest: top }] }), no);
  assert.throws(() => save(high, { more: [{ id: "abcdefgh", ...own, dest: top }] }), no);
  assert.equal(parseDepot({ storage: "folder", dest: top }, "depot-top", [], data.depots, data.depots[0]).depot.dest, top);
  assert.equal(lacking(data.depots[0]), "");
  assert.equal(save(one, { stores: [{ id: "store-new", share: "yes", depot: "depot-top" }] }).stores[0].depot.id, "depot-top");
  await saveDepot("depot-top", { storage: "folder", dest: top });

  // A place becomes a store for all: not when that would be the top of a drive.
  await update((d) => { d.jobs[0].dest = join(top, "fake-folder"); });
  await assert.rejects(shareFrom("card-one", { place: "first" }, "Shared"), /드라이브 바로 아래 폴더는 공용으로 등록 불가/);
  await update((d) => { d.jobs[0].dest = dest; d.depots = d.depots.filter((s) => s.id !== "depot-top"); });
  await assert.rejects(shareFrom("card-copy", { store: "store-top" }, "Shared"), no);
  await shareFrom("card-one", { place: "first" }, "Shared");
  assert.deepEqual((await read()).depots.map((s) => s.dest), [other, root]);
});
