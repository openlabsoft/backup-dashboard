// Run after build with node --test scripts/relay-takes.test.mjs. Only made-up files in a folder of its own.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("the phone is told where the folders of a card are and what they take up", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "fake-phone-takes-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3997" });
  const load = createRequire(import.meta.url), { phoneTakes, peerTakes } = load("../dist/lib/relay-takes.js");
  const put = async (size, ...at) => { const file = join(root, ...at); await mkdir(join(file, ".."), { recursive: true }); await writeFile(file, "x".repeat(size)); };
  const folder = "https://drive.google.com/drive/folders/MADEUPMADEUPMADEUP01", drive = { folder, files: false };
  const job = { id: "one", name: "one", type: "folder", method: "zip", source: join(root, "source"), tempDir: join(root, "temp"), dest: join(root, "save"), more: [{ id: "shared", dest: join(root, "nowhere"), depot: { id: "depot-1", sub: "one" } }, { id: "cloud", dest: "", drive }], stores: [{ id: "s", name: "", dest: join(root, "keep") }] };
  const data = { jobs: [job, { ...job, id: "draft", draft: true }], depots: [], ways: { MADEUPMADEUPMADEUP01: { mine: true, names: ["Backups", "one"], at: "2026-12-01T00:00:00.000Z" } } };
  await put(7, "save", "x.zip"); await put(3, "keep", "one", "z.zip"); await put(2, "temp", "t");

  const said = await phoneTakes(data, { card: "one", page: 1, wait: true }), by = Object.fromEntries(said.data.map((line) => [line.id, line]));
  assert.deepEqual([said.page, said.pages, said.total], [1, 1, 5]);
  const none = { files: 0, bytes: 0 }, other = (files, bytes) => ({ files, bytes, backups: none, mine: none, ours: none, others: { files, bytes } }); // no records here
  assert.deepEqual(by.temp, { id: "temp", path: join(root, "temp"), state: "done", bytes: 2, files: 1 });
  assert.deepEqual(by["one:first"], { id: "one:first", path: join(root, "save"), state: "done", ...other(1, 7) });
  assert.deepEqual(by["depot-1"], { id: "depot-1", path: join(root, "nowhere"), state: "none" });
  assert.deepEqual(by["one:store:s"], { id: "one:store:s", path: join(root, "keep", "one"), state: "done", ...other(1, 3) });
  const { state, ...cloud } = by["one:cloud"]; // not connected here
  assert.deepEqual(cloud, { id: "one:cloud", path: "내 드라이브 / Backups / one", copy: folder });
  assert.equal(state, "unknown");

  for (const wrong of [{ card: "draft", page: 1 }, { card: "nobody", page: 1 }, { card: "../one", page: 1 }, { card: "one", page: 2 }, { card: "virtual-1", page: 1 }]) await assert.rejects(phoneTakes(data, wrong));
  assert.deepEqual(peerTakes({ data: [{ id: "temp", path: "D:\\temp", state: "done", bytes: 1, files: 2, secret: "x", backups: { files: 1, bytes: 1, secret: "x" }, others: { files: -1, bytes: 1 } }, { id: "b", path: "c", state: "odd" }, { id: "c", path: "d", state: "done", bytes: -1, files: 1 }] }).data,
    [{ id: "temp", path: "D:\\temp", state: "done", bytes: 1, files: 2, backups: { files: 1, bytes: 1 } }, { id: "c", path: "d", state: "done" }]);
});

test("virtual cards are told in the same way, with the ids of their stores", async () => {
  const load = createRequire(import.meta.url), { phoneTakes } = load("../dist/lib/relay-takes.js"), { phoneRead } = load("../dist/lib/relay-read.js"), { virtualPart } = load("../dist/lib/relay-virtual.js");
  const { begin, make } = load("../dist/lib/virtual/run.js"), { World } = load("../dist/lib/virtual/world.js");
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 2, cards: 4, runs: 12, files: 5, drills: false, troubles: [] });
  clearInterval(world.timer);
  const data = { jobs: [], depots: [] };
  let lines = 0;
  for (const pc of world.pcs) {
    const part = world.run(() => virtualPart(world, pc.id));
    for (const { id, draft } of part.jobs) {
      if (draft) continue;
      const said = await phoneTakes(data, { card: id, page: 1 }, part), { data: [card] } = await phoneRead(data, { what: "files", page: 1, card: id, by: "card", lines: "stores" }, part);
      const stores = new Set(card.stores.map((one) => one.id));
      for (const line of said.data) { assert.ok(line.id === "temp" || stores.has(line.id), line.id); assert.ok(line.path); lines++; }
    }
  }
  assert.ok(lines > 4);
});
