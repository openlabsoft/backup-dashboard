// Run after build with node --test scripts/overwrite.test.mjs. Only made-up files.
import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

test("another file with the same name is overwritten only when it was seen, and survives every failure", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-over-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = root;
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const { shared, dataDir, read } = lib("store"), { copyView } = lib("copies"), { carry, standing } = lib("disk-moves"), { settleSwaps } = lib("swap"), { ship, shipThere, shipView } = lib("ship");
  assert.equal(dataDir, root);
  const names = [0, 1, 2, 3].map((i) => `Sample-20261230-10000${i}.zip`), id = "card", store = "store";
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - 5000 + i * 1000).toISOString(), size: 3, durationMs: 6000 }));
  const dest = join(root, "original"), shelf = join(root, "copies"), all = join(root, "all"), linked = join(root, "linked");
  const job = { id, name: "Sample", source: join(root, "source"), dest, type: "folder", method: "zip", keep: 12, stores: [{ id: store, name: "Store", dest: shelf }, { id: "alias", name: "Alias", dest: linked }] };
  const source = (i) => join(dest, names[i]), target = (i) => join(shelf, job.name, names[i]), text = (file) => readFile(file, "utf8");
  for (const dir of [dest, all, linked, join(root, "history"), join(shelf, job.name)]) await mkdir(dir, { recursive: true });
  for (const name of names) await writeFile(join(dest, name), "abc");
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: id, source: job.source, snapshots: names }));
  await writeFile(join(root, "history", id + ".jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(root, "backups.json"), JSON.stringify({ jobs: [job], state: {}, logs: { [id]: log.toReversed() }, depots: [{ id: "all", name: "All", dest: all, copy: true }] }));
  const wish = (i, to = store) => ({ from: "first", name: names[i], store: to });
  const go = async (one, move) => { await carry(id, one, move); await shared.queue; return copyView(id).ended; };
  const clean = async () => assert.deepEqual((await readdir(join(shelf, job.name))).filter((name) => !names.includes(name)), []);

  assert.deepEqual(await standing(id, wish(0)), { there: null });
  await writeFile(target(0), "something else");
  const look = await standing(id, wish(0)), { mark } = look.there;
  assert.deepEqual([look.sent, look.there.bytes, look.same], [{ bytes: 3, at: log[0].at }, 14, undefined]);
  // Without the choice nothing changes.
  assert.equal((await go(wish(0), true)).text, "같은 이름의 다른 파일");
  assert.equal(await text(target(0)), "something else");
  // It became another one meanwhile.
  await writeFile(target(1), "first");
  const old = (await standing(id, wish(1))).there.mark;
  await writeFile(target(1), "second one");
  assert.match((await go({ ...wish(1), over: old }, false)).text, /그 사이에 파일이 바뀜/);
  assert.equal(await text(target(1)), "second one");

  const { rename } = fs;
  const breaks = async (when) => {
    fs.rename = async (from, to) => { if (when(from, to)) throw new Error("test failure"); return rename(from, to); };
    try { return await go({ ...wish(0), over: mark }, true); } finally { fs.rename = rename; }
  };
  for (const when of [(_, to) => to.endsWith(".old"), (from, to) => from.endsWith(".copying") && to === target(0), (_, to) => to.includes("copy-receipts")]) {
    assert.deepEqual(await breaks(when), { good: false, text: "test failure", at: copyView(id).ended.at });
    assert.equal(await text(target(0)), "something else");
    assert.equal(await text(source(0)), "abc");
    await clean();
  }
  // The program ends in the middle: the old one has another name, and the new one is in its place or not yet.
  const work = target(0) + ".x.copying", note = join(root, "swaps", "x.json"), { lstat } = fs;
  const is = async (file) => { const s = await lstat(file, { bigint: true }); return [s.dev, s.ino, s.mtimeNs, s.size].join(":"); };
  for (const placed of [false, true]) {
    await writeFile(work, "abc");
    await writeFile(note, JSON.stringify({ work, target: target(0), saved: work + ".old", is: await is(work) }));
    await rename(target(0), work + ".old");
    if (placed) await rename(work, target(0));
    await settleSwaps();
    assert.equal(await text(target(0)), "something else");
    assert.deepEqual(await readdir(join(root, "swaps")), []);
    await clean();
  }

  const now = (await standing(id, wish(0))).there.mark;
  assert.equal((await go({ ...wish(0), over: now }, false)).good, true);
  assert.equal(await text(target(0)), "abc");
  assert.equal(await text(source(0)), "abc");
  assert.deepEqual((await standing(id, wish(0))).there.at, log[0].at); // known to be a copy of that backup now
  const next = (await standing(id, wish(1))).there.mark;
  assert.equal((await go({ ...wish(1), over: next }, true)).text, "백업 파일 이동 완료");
  assert.equal(await text(target(1)), "abc");
  await assert.rejects(readFile(source(1)), { code: "ENOENT" });
  await clean();

  // A store that leads to the very folder of the originals.
  await symlink(dest, join(linked, job.name), "junction");
  const same = await standing(id, wish(2, "alias"));
  assert.equal(same.same, true);
  assert.equal((await go({ ...wish(2, "alias"), over: same.there.mark }, true)).text, "이미 그 저장소에 있음");
  assert.equal(await text(source(2)), "abc");

  // The same in a store for all, for a file that comes in pieces.
  const sent = { id, from: "first", name: names[3], pc: "", to: "", depot: "all" };
  const send = async (over, move) => { await ship({ ...sent, over }, "delete", move); for (let i = 0; i < 300; i++) { const { ended } = shipView(id); if (ended) return ended; await wait(20); } assert.fail("timeout"); };
  assert.deepEqual(await shipThere(sent, "delete"), { there: null });
  assert.equal((await send(undefined, false)).good, true);
  const at = join(all, (await read()).guests[0].sub, names[3]);
  await writeFile(at, "changed by hand");
  const seen = await shipThere(sent, "delete");
  await writeFile(at, "changed again");
  await assert.rejects(send(seen.there.mark, true), /그 사이에 파일이 바뀜/);
  const again = (await shipThere(sent, "delete")).there.mark;
  fs.rename = async (from, to) => { if (from.includes(".receiving-") && to === at) throw new Error("test failure"); return rename(from, to); };
  try { assert.equal((await send(again, true)).good, false); } finally { fs.rename = rename; }
  await settleSwaps(); // even giving it back failed: that is made up for later
  assert.equal(await text(at), "changed again");
  assert.equal(await text(source(3)), "abc");
  assert.equal((await send((await shipThere(sent, "delete")).there.mark, true)).text, "백업 파일 이동 완료");
  assert.equal(await text(at), "abc");
  await assert.rejects(readFile(source(3)), { code: "ENOENT" });
  assert.equal((await read()).guests.length, 1);
});

test("a virtual file is overwritten as a real one", async () => {
  const load = async (name) => (await import(`../dist/lib/virtual/${name}.js`)).default;
  const [{ World, put }, { begin }, { Log }, { send, standing, copiesOn }] = await Promise.all(["world", "run", "log", "stores"].map(load));
  const real = { list: [{ id: "far", name: "far", online: true, system: "windows" }], depots: { far: [{ id: "shelf", title: "Store", copy: true }] } };
  const world = begin(new World(), "tester", () => real), id = "virtual-1", name = "Sample-20261230-100000.zip", entry = { message: name, ok: true, at: new Date(1798500000000).toISOString(), size: 3, durationMs: 1 };
  world.pcs = [{ id: "virtual-pc-1", name: "virtual-pc-1", online: true, behind: 0, disks: [] }];
  world.run(() => { const its = Log.empty(); its.added = [entry]; world.logs.set(id, its); put({ id, pc: "virtual-pc-1", name: id, type: "folder", count: 1, log: [entry] }); });
  const one = { from: "first", name, pc: "virtual-pc-1", to: "far", depot: "shelf" };
  const go = async (over, move) => { world.run(() => send(id, { ...one, over }, move)); for (let i = 0; i < 100 && !world.jobs.get(id).copying.ended; i++) await wait(50); return world.jobs.get(id).copying.ended.text; };
  assert.deepEqual(world.run(() => standing(id, one)), { there: null });
  assert.equal(await go(undefined, false), "1개 복사");
  const its = world.logs.get(id);
  its.added = [{ ...entry, size: 5 }];
  const look = world.run(() => standing(id, one));
  assert.deepEqual([look.sent.bytes, look.there.bytes], [5, 3]);
  assert.match(await go("other", true), /그 사이에 파일이 바뀜/);
  assert.equal(await go(look.there.mark, true), "1개 덮어씀");
  assert.deepEqual(world.run(() => copiesOn(world.jobs.get(id), "far")).map((c) => c.bytes), [5]);
  assert.equal(world.jobs.get(id).count, 0);
});