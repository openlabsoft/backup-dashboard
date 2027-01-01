// Run after build with node --test scripts/explore-same-folder.test.mjs. Only made-up files.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";

test("two stores with the same folder are two stores in the explorer", async (t) => {
  const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-same-folder-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  process.env.PORT = "3999"; // only written into addresses
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const { roots, listOf, find, shelfOf, stale } = lib("explore"), { checkAll, carryAll, rename } = lib("explore-moves"), { shared, update } = lib("store"), { carry } = lib("disk-moves");
  const both = join(root, "both"), other = join(root, "other"), jobs = [], logs = {}, at = (i) => new Date(Date.now() - (i + 1) * 864e5).toISOString();
  await mkdir(join(root, "data", "history"), { recursive: true });
  // One saves to the folder as a backup store, another keeps copies there as in a permanent store.
  const make = async (id, place, stores, files) => {
    await mkdir(place.dest, { recursive: true });
    await mkdir(join(root, "source", id), { recursive: true });
    const names = [0, 1].map((i) => `${id}-2026123${i}-100000.zip`), log = names.map((message, i) => ({ message, ok: true, at: at(i), size: 3, durationMs: 1, names: { first: message } }));
    for (const name of files) await writeFile(join(place.dest, names[name]), "abc");
    await writeFile(join(place.dest, "backup-dashboard.json"), JSON.stringify({ jobId: id, source: join(root, "source", id), snapshots: names }));
    await writeFile(join(root, "data", "history", `${id}.jsonl`), log.toReversed().map((e) => JSON.stringify(e) + "\n").join(""));
    jobs.push({ id, name: id, source: join(root, "source", id), dest: place.dest, ...(place.depot && { depot: { id: place.depot, sub: id } }), type: "folder", method: "zip", keep: 12, enabled: false, stores });
    logs[id] = log;
    return names;
  };
  const saved = await make("saves", { dest: join(both, "saves"), depot: "back" }, [], [0, 1]);
  const kept = await make("keeps", { dest: join(other, "keeps") }, [{ id: "s", name: "", dest: both, depot: { id: "perm", sub: "keeps" } }, { id: "t", name: "", dest: both, depot: { id: "twin", sub: "keeps too" } }], [0, 1]);
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs, state: {}, logs, depots: [{ id: "back", name: "Back", dest: both }, { id: "perm", name: "Perm", dest: both, copy: true }, { id: "twin", name: "Twin", dest: both, copy: true }] }));
  const send = async (name, store) => { for (let i = 0; ; i++) try { return await carry("keeps", { from: "first", name, store }, false); } catch (e) { if (i > 50 || !/중\. 끝난 뒤/.test(e.message)) throw e; await new Promise((done) => setTimeout(done, 100)); } };
  await send(kept[0], "s");
  await send(kept[1], "t");
  while (shared.active.size) await new Promise((done) => setTimeout(done, 50));
  await writeFile(join(both, "note.txt"), "mine");
  await shared.queue;
  stale();

  const { stores } = await roots(true), its = stores.filter((s) => s.at === both), [back, perm, twin] = ["back", "perm", "twin"].map((id) => its.find((s) => s.id === id));
  assert.equal(its.length, 3);
  assert.equal(new Set(its.map((s) => s.path)).size, 3);
  assert.deepEqual([back.used, perm.used, twin.used], [6, 3, 3]);
  const names = async (path) => (await listOf({ path }, true)).entries.map((one) => one.name);
  assert.deepEqual(await names(back.path), ["saves", "note.txt"]);
  assert.deepEqual(await names(perm.path), ["keeps", "note.txt"]);
  assert.deepEqual(await names(twin.path), ["keeps too", "note.txt"]);
  assert.deepEqual(await names(both), ["keeps", "keeps too", "saves", "note.txt"]); // by way of the disk: all that is there

  // Each leads on to its own folders, and takes files as what it is.
  const page = await listOf({ path: perm.path }, true), inside = await listOf({ path: page.entries[0].path }, true);
  assert.deepEqual([page.path, page.store.path, page.store.name, page.drop, (await listOf({ path: back.path }, true)).drop], [perm.path, perm.path, "Perm", "", "영구 저장소에만 놓을 수 있음"]);
  assert.deepEqual([inside.up, inside.store.path, inside.entries.map((one) => [one.name, !!one.file])], [perm.path, perm.path, [[kept[0], true]]]);
  assert.deepEqual((({ role, root: top, sub, depot }) => [role, top, sub, depot])(await shelfOf(inside.path)), ["permanent", both, "keeps", "perm"]);
  assert.equal((await listOf({ path: perm.path, eggs: true }, true)).entries.filter((one) => one.file).length, 1);
  assert.deepEqual((await listOf({ path: back.path, word: "zip", deep: true }, true)).entries.map((one) => one.name).sort(), [...saved].sort());
  assert.equal((await listOf({ path: inside.path }, false)).way[0].path, perm.path);
  // From the dashboard it opens the right one.
  assert.equal((await find({ job: "keeps", place: "s" }, true)).path, inside.path);
  assert.equal((await find({ job: "keeps", place: "store s keeps", name: kept[0] }, true)).entry.path, inside.entries[0].path);
  assert.equal((await find({ job: "saves", place: "first" }, true)).path.startsWith(back.path), true);

  // From one of them to another in the same folder.
  const plan = await checkAll({ paths: [inside.entries[0].path], to: twin.path });
  assert.deepEqual([plan.items.length, plan.goal.depot, plan.goal.no, plan.goal.sub], [1, "twin", "", ""]);
  // What is no longer shared, or never was, is found all the same.
  assert.equal((await listOf({ path: `at:gone|${other}` }, true)).path, other);

  // A folder of it gets another name, and is called by way of the same store after it.
  const named = await rename({ path: inside.path, name: "renamed" });
  assert.equal(named.path, inside.path.replace(/keeps$/, "renamed"));
  stale();
  assert.deepEqual(await names(named.path), [kept[0]]);
  await carryAll({ paths: [named.path], move: true }, true);
  assert.ok((await readdir(both)).includes("renamed")); // its file is still there

  // A folder with files of two stores shows in each what is its own, and can only be copied as a whole.
  await update((d) => { d.jobs.find((j) => j.id === "keeps").stores[0].depot.sub = "saves"; });
  await writeFile(join(both, "saves", kept[1]), "abc");
  stale();
  const mixed = [];
  for (const one of [back, perm]) mixed.push((await listOf({ path: one.path }, true)).entries.find((line) => line.name === "saves"));
  assert.deepEqual(mixed.map(({ inside: its, no }) => [its, no.copy, no.move, no.delete]), [["백업 카드가 저장하는 폴더는 복사만 가능", 2], ["다른 저장소의 백업 파일도 있어 복사만 가능", 1]].map(([why, backups]) => [{ backups, others: 0 }, undefined, why, why]));
  assert.deepEqual([await names(mixed[0].path), await names(mixed[1].path)], [[...saved].sort(), [kept[1]]].map((some) => [...some, "backup-dashboard.json"].sort()));
  assert.deepEqual((await checkAll({ paths: [mixed[1].path] })).items.map((one) => one.entry.name), [kept[1]]);
});