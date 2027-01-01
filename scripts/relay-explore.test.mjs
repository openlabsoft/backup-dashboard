// Run after build with node --test scripts/relay-explore.test.mjs. Only made-up files and virtual PCs.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const DAY = 864e5, PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", names = [0, 1, 2, 3].map((i) => `Sample-20261230-10000${i}.zip`);
const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-phone-explore-")));
process.env.BACKUP_DATA_DIR = join(root, "data");
process.env.PORT = "3998";
const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
test.after(() => rm(root, { recursive: true, force: true }));
const follow = async (first, act, world, owner = "phone") => {
  const { fileStep } = lib("relay-files");
  if (first.state !== "running") return first;
  for (let advance = true, n = 0; n < 400; n++) {
    const { more, ...said } = await fileStep({ follow: first.follow, act, advance }, owner, "Phone", world);
    if (said.state !== "running") return said;
    advance = more;
    await wait(50);
  }
  assert.fail("never ends");
};

test("the phone goes through the files of a PC and moves, copies and deletes them", async () => {
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * DAY).toISOString(), size: 3, durationMs: 10 * DAY, names: { first: message } }));
  const dest = join(root, "one"), shelf = join(root, "shelf"), outside = join(root, "outside"), source = join(root, "source");
  for (const dir of [dest, outside, source, join(root, "data", "history"), join(shelf, "Year")]) await mkdir(dir, { recursive: true });
  for (const name of names) await writeFile(join(dest, name), "abc");
  await writeFile(join(outside, "note.txt"), "mine");
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source, snapshots: names }));
  const job = { id: "card", name: "Sample", source, dest, type: "folder", method: "zip", keep: 12, enabled: false, stores: [{ id: "store", name: "", dest: shelf, depot: { id: "far", sub: "Sample" } }] };
  await writeFile(join(root, "data", "history", "card.jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, relay: { pc: PC, used: [], leaving: [] }, jobs: [job], state: {}, logs: { card: log.toReversed() }, depots: [{ id: "far", name: "Far", dest: shelf, copy: true }], notify: { phone: { show: true, files: true, list: [] } } }));
  const { read, update } = lib("store"), { exploreRead, exploreOrder, explorePeer } = lib("relay-explore"), { stale } = lib("explore"), { phoneRead } = lib("relay-read");
  const ask = async (body) => (await exploreRead(await read(), { pc: PC, ...body })).data;
  const act = async (body, owner = "phone") => exploreOrder(await read(), { pc: PC, explore: true, ...body }, owner, "Phone", undefined, () => true);
  const go = async (body, more = {}) => { const { once, ...said } = await act({ ...body, check: true }); assert.ok(once, JSON.stringify(said)); const end = await follow(await act({ ...body, once, ...more }), body.act); stale(); return { said, end, once }; };

  const { stores, whole } = await ask({ ask: "roots" });
  assert.equal(whole, true);
  assert.deepEqual(stores.map((s) => [s.role, s.shared, s.path]).sort(), [["backup", false, dest], ["permanent", true, shelf]].sort());
  const page = await ask({ ask: "list", path: dest }), eggs = names.map((name) => page.entries.find((e) => e.name === name));
  assert.ok(eggs.every((e) => /^[\w-]{16}$/.test(e.id) && e.file && !e.no.copy));
  assert.equal((await ask({ ask: "list", path: dest, word: names[1] })).total, 1);
  assert.equal((await ask({ ask: "about", path: eggs[0].path })).entry.id, eggs[0].id);
  const deep = await ask({ ask: "list", path: root, word: names[1], deep: true });
  assert.deepEqual(deep.entries.map((e) => e.where.split(", ").slice(-2)), [[deep.name, "one"]]);
  const rows = (await phoneRead(await read(), { what: "files", by: "file", page: 1 })).data, found = await ask({ ask: "find", fid: rows.find((r) => r.name === names[2]).fid });
  assert.deepEqual([found.path, found.entry.id], [dest, eggs[2].id]);
  assert.deepEqual(eggs.map((e) => e.file.fid), names.map((name) => rows.find((r) => r.name === name).fid));

  // What is no backup can only be looked at.
  const note = (await ask({ ask: "list", path: outside })).entries[0], no = await act({ act: "move", ids: [note.id], to: shelf, check: true });
  assert.deepEqual([no.once, no.count, no.staysCount], [undefined, 0, 1]);

  // A new folder in the store, and copies into it. A question holds for one start of the same phone.
  const made = await act({ act: "folder", path: join(shelf, "Year"), name: "Half" }), half = join(shelf, "Year", "Half");
  assert.deepEqual([made.state, made.path, made.name], ["ok", half, "Half"]);
  await assert.rejects(act({ act: "folder", path: join(shelf, "Year"), name: "Half" }), /이름/);
  const two = { act: "copy", ids: [eggs[0].id, eggs[1].id], to: half }, asked = await act({ ...two, check: true });
  assert.deepEqual([asked.count, asked.size, asked.title, asked.thereCount], [2, 6, "Half", 0]);
  await assert.rejects(act({ ...two, once: asked.once }, "another"), /다시 확인/);
  await assert.rejects(act({ ...two, ids: [eggs[0].id], once: asked.once }), /다시 확인/);
  let end = await follow(await act({ ...two, once: asked.once }), "copy");
  assert.deepEqual([end.state, end.done, end.count, end.percent], ["ok", 2, 2, 100]);
  await assert.rejects(act({ ...two, once: asked.once }), /다시 확인/);
  assert.ok(existsSync(join(half, names[0])) && existsSync(join(half, names[1])));
  stale();

  // One is there already: it is left out, or overwritten when that is said.
  let { said, end: last } = await go({ act: "copy", ids: [eggs[1].id, eggs[2].id], to: half });
  assert.deepEqual([said.count, said.there.map((t) => [t.id, t.name, t.has.size]), last.state, last.done, last.skipped], [2, [[eggs[1].id, names[1], 3]], "ok", 1, 1]);
  const facts = await ask({ ask: "about", path: join(half, names[1]) });
  assert.deepEqual([facts.address, facts.also.map((a) => [a.path, a.role])], [join(half, names[1]), [[dest, "backup"]]]);
  ({ end: last } = await go({ act: "copy", ids: [eggs[1].id], to: half }, { overwrite: true }));
  assert.deepEqual([last.state, last.done, last.skipped], ["ok", 1, 0]);

  // A whole folder of the store gets another name and place, and is deleted with all in it.
  const renamed = await act({ act: "rename", path: half, name: "Third" }), third = join(shelf, "Year", "Third");
  assert.equal(renamed.path, third);
  stale();
  const folder = (await ask({ ask: "list", path: join(shelf, "Year") })).entries[0];
  ({ said, end: last } = await go({ act: "move", ids: [folder.id], to: shelf }));
  assert.deepEqual([said.folders, said.count, said.cards, last.state, last.done], [1, 3, ["Sample"], "ok", 3]);
  assert.ok(existsSync(join(shelf, "Third", names[0])) && !existsSync(third));
  const gone = (await ask({ ask: "list", path: shelf })).entries.find((e) => e.name === "Third");
  ({ end: last } = await go({ act: "delete", ids: [gone.id] }));
  assert.deepEqual([last.state, last.done, last.failed], ["ok", 3, []]);
  assert.ok(!existsSync(join(shelf, "Third")) && names.every((name) => existsSync(join(dest, name))));

  // Outside of the stores it can only look: nothing is made, moved, renamed or deleted there, and nothing goes there.
  await mkdir(join(outside, "bare"));
  await mkdir(join(shelf, "bare"));
  const ONLY = "저장소 밖은 보기만 가능", around = await ask({ ask: "list", path: outside }), wide = await ask({ ask: "list", path: root }), out = around.entries.find((e) => e.folder);
  assert.deepEqual([around.make, around.drop, wide.make, out.drop], [ONLY, ONLY, ONLY, ONLY]);
  assert.ok([...around.entries, wide.entries.find((e) => e.name === "outside")].every((e) => ["move", "copy", "rename", "delete"].every((way) => e.no[way] === ONLY)));
  assert.ok(wide.entries.find((e) => e.name === "shelf").no.copy !== ONLY && !(await ask({ ask: "list", path: root, word: names[1], deep: true })).entries[0].no.copy);
  assert.deepEqual([(await ask({ ask: "about", path: out.path })).entry.no.delete, (await ask({ ask: "list", path: shelf })).make], [ONLY, ""]);
  await assert.rejects(act({ act: "folder", path: outside, name: "New" }), new RegExp(ONLY));
  await assert.rejects(act({ act: "folder", path: root, name: "New" }), new RegExp(ONLY));
  await assert.rejects(act({ act: "rename", path: out.path, name: "New" }), new RegExp(ONLY));
  const inner = (await ask({ ask: "list", path: shelf })).entries.find((e) => e.name === "bare");
  for (const wish of [{ act: "delete", ids: [out.id] }, { act: "move", ids: [out.id], to: shelf }, { act: "copy", ids: [eggs[1].id], to: outside }, { act: "move", ids: [eggs[1].id], to: outside }, { act: "copy", ids: [inner.id], to: outside }, { act: "move", ids: [inner.id], to: outside }]) {
    const { once, count, stays } = await act({ ...wish, check: true });
    assert.deepEqual([once, count, stays.map((s) => s.why)], [undefined, 0, [ONLY]], JSON.stringify(wish));
  }
  assert.ok(existsSync(out.path) && !existsSync(join(outside, "New")) && !existsSync(join(outside, names[1])));
  assert.equal((await explorePeer({ act: "folder", path: outside, name: "New" }, "x", "Phone", () => true)).why, ONLY);

  // An empty folder of a store goes, and the phone is told when that is a store.
  await mkdir(join(root, "spare"));
  await update((d) => { d.depots.push({ id: "spare", name: "Spare", dest: join(root, "spare") }); });
  stale();
  const bare = (await ask({ ask: "list", path: shelf })).entries.find((e) => e.name === "bare"), spare = (await ask({ ask: "list", path: root })).entries.find((e) => e.name === "spare");
  ({ said, end: last } = await go({ act: "delete", ids: [bare.id] }));
  assert.deepEqual([said.count, said.empty, said.stores, last.state, last.done, last.count, existsSync(bare.path)], [0, 1, [], "ok", 1, 1, false]);
  ({ said, end: last } = await go({ act: "delete", ids: [spare.id] }));
  assert.deepEqual([said.stores.map((s) => [s.name, s.role, s.shared]), last.state, existsSync(spare.path)], [[["Spare", "backup", true]], "ok", false]);

  // Stopped before the first one: nothing is done.
  const body = { act: "copy", ids: [eggs[0].id, eggs[1].id], to: shelf }, { once } = await act({ ...body, check: true }), started = await act({ ...body, once });
  await assert.rejects(act({ act: "stop", once }, "another"));
  assert.equal((await act({ act: "stop", once })).state, "ok");
  end = await follow(started, "copy");
  assert.deepEqual([end.state, end.stopped, end.done], ["failed", true, 0]);
  await assert.rejects(act({ act: "stop", once }));

  // What changed since the question is asked for again.
  const late = await act({ ...body, check: true });
  await rm(join(dest, names[0]));
  stale();
  await assert.rejects(act({ ...body, once: late.once }));
  await assert.rejects(act({ act: "copy", ids: ["A".repeat(16)], to: shelf, check: true }), /새로 고침/);
  await assert.rejects(act({ act: "inspect", ids: [eggs[1].id] }));

  // Without the right for files only the stores are there to look at.
  await update((d) => { d.notify.phone.files = false; });
  assert.equal((await ask({ ask: "roots" })).whole, false);
  await assert.rejects(ask({ ask: "list", path: outside }), /권한 없음/);
  const closed = await ask({ ask: "list", path: dest });
  assert.ok(closed.make && closed.drop && closed.entries.every((e) => e.no.move && e.no.copy && e.no.delete && e.no.rename));

  // From the PC that the phone is connected with, only as much as that may do here.
  const may = (...levels) => (level) => levels.includes(level);
  assert.equal((await explorePeer({ ask: "roots", acts: true }, "", "Phone", may("view"))).result.data.whole, false);
  assert.equal((await explorePeer({ ask: "roots", acts: true }, "", "Phone", may("view", "edit"))).result.data.whole, true);
  assert.ok((await explorePeer({ act: "delete", ids: [eggs[1].id], check: true }, "x", "Phone", may("view", "edit"))).why);
  assert.ok((await explorePeer({ act: "copy", ids: [eggs[1].id], to: shelf, once: "x", overwrite: true }, "x", "Phone", may("view", "edit"))).why);
});

test("the same goes for virtual PCs", async () => {
  const { begin, make } = lib("virtual/run"), { World } = lib("virtual/world"), { exploreRead, exploreOrder } = lib("relay-explore"), { read, update } = lib("store");
  await update((d) => { d.dev = true; d.notify.phone.files = true; });
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 2, cards: 8, runs: 10, files: 4, drills: true, troubles: [] });
  const [pc, other] = world.pcs.map((one) => one.id);
  const ask = async (body, on = pc) => (await exploreRead(await read(), { pc: on, ...body }, world)).data, act = async (body) => exploreOrder(await read(), { pc, explore: true, ...body }, "phone", "Phone", world, () => true);
  const { stores } = await ask({ ask: "roots" }), from = stores.find((s) => s.role === "backup" && !s.no && !s.cloud);
  const egg = (await ask({ ask: "list", path: from.path, eggs: true })).entries.filter((e) => e.file && !e.no?.move).at(-1);
  await assert.rejects(act({ act: "copy", ids: [egg.id], toPc: PC, to: root, check: true }), /가상 PC/);
  const kept = (await ask({ ask: "roots" }, other)).stores.find((s) => s.role === "permanent" && !s.no && !s.cloud), body = { act: "copy", ids: [egg.id], toPc: other, to: kept.path }, said = await act({ ...body, check: true });
  assert.ok(said.once, JSON.stringify(said));
  const end = await follow(await act({ ...body, once: said.once }), "copy", world);
  assert.deepEqual([end.state, end.done], ["ok", 1], JSON.stringify(end));
  // It is known to lie there from now on.
  assert.equal((await act({ ...body, check: true })).thereCount, 1);

  // And outside of the stores it can only look there too.
  const { drives } = await ask({ ask: "roots" }), disk = await ask({ ask: "list", path: drives[0].path });
  assert.ok(disk.make && disk.entries.every((e) => e.store || e.no.copy));
  await assert.rejects(act({ act: "folder", path: drives[0].path, name: "New" }), /저장소 밖은/);
  assert.equal((await act({ act: "folder", path: from.path, name: "New" })).state, "ok");

  // The same as the lists of files call them.
  const wish = { act: "copy", fids: [egg.file.fid, "B".repeat(43)], store: kept.id, toPc: other }, first = await act({ ...wish, check: true });
  assert.deepEqual([first.count, first.there.map((one) => one.fid), first.refused.map((one) => one.fid)], [1, [egg.file.fid], ["B".repeat(43)]]);
  const over = await follow(await act({ ...wish, once: first.once, overwrite: true }), "copy", world);
  assert.deepEqual(over, { state: "ok", done: 1, failed: [], count: 1, percent: 100 });
  await assert.rejects(act({ ...wish, store: "none", check: true }), /없는 저장 위치/);
  await assert.rejects(act({ ...wish, act: "delete", check: true }));
  clearInterval(world.timer);
});
