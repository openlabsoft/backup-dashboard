// Run after build. No network access or configured stores.
import os from "node:os";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

test("cloud replacement publishes only a fully verified upload", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-cloud-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = root;
  const require = createRequire(import.meta.url);
  const lib = (name) => require.resolve("../dist/lib/" + name + ".js");
  const { read, dataDir } = require(lib("store"));
  assert.equal(dataDir, root);
  const stub = (name, values) => {
    const key = lib(name), saved = require.cache[key];
    require.cache[key] = { loaded: true, exports: values };
    t.after(() => { if (saved) require.cache[key] = saved; else delete require.cache[key]; });
  };
  const depot = { id: "test", name: "Store", copy: true, drive: { s3: { kind: "s3", bucket: "test" } } };
  const job = { id: "card", name: "Card", type: "folder", pc: "pc" };
  const item = { job, name: "example.zip", folder: false, bytes: 3, made: "2026-01-02T03:04:05Z" };
  const old = { ...item, id: "old", set: "old-set", sub: "before", root: "fake" };
  await writeFile(join(root, "backups.json"), JSON.stringify({ jobs: [], state: {}, depots: [depot], guests: [old] }));
  const removed = [];
  let fate = "whole", saves, corrupt = true, room = 3, there = "abc", alias = false;
  const found = (text) => ({ name: item.name, folder: false, files: [{ name: item.name, bit: { size: 3, open: async () => Readable.from([Buffer.from(text)]) } }] });
  const { sameAs } = require(lib("copies"));
  const { addGuest } = require(lib("guests"));
  stub("copies", { sameAs });
  stub("guests", {
    addGuest, rootOf: () => "fake", cloudJob: (_, one) => ({ drive: { s3: { prefix: one.sub } } }),
    locateGuest: async () => ({ found: { ...found(there), id: alias ? "original" : undefined } }), freeIn: async () => room, fateOf: async () => fate,
    removeUpload: async (_, one) => removed.push(one.set),
  });
  stub("validate", { lacking: () => "" });
  stub("download", { locate: async () => found(corrupt ? "xyz" : "abc"), itself: async (one) => one.id ?? "cloud copy" });
  stub("bucket", {
    list: async () => [], place: () => "fake",
    saveZipToBucket: async (dest) => {
      assert.notEqual(dest.drive.s3.prefix, old.sub);
      return { set: corrupt ? "bad" : saves ?? (removed.length > 1 ? "moved" : "verified"), parts: 1 };
    },
  });
  t.mock.method(os, "hostname", () => "pc");
  let deleted = false;
  stub("disk-moves", { pickUp: async () => ({ job, made: item.made, found: { ...found("abc"), id: "original" } }) });
  stub("disks", {
    leave: async () => { deleted = true; return 3; },
  });
  const key = lib("parcels");
  delete require.cache[key];
  const { accept, takeNames, writePiece, finish, stepOf, abort } = require(key);
  const start = () => accept({ ...item, depot: depot.id, count: 1 }, { overwrite: true, quiet: true });
  const upload = async (cancel = false) => {
    const { pass, replaced } = await start();
    assert.ok(replaced);
    const file = ["", 3];
    await takeNames(pass, 0, [file]);
    await writePiece(pass, 0, Buffer.from("abc"));
    if (cancel) return abort(pass);
    await finish(pass, createHash("sha256").update(JSON.stringify(file)).update("abc").digest("hex"));
    for (let i = 0; i < 100; i++) {
      const { step } = await stepOf(pass);
      if (step === "failed" || step === "done") return step;
      await wait(20);
    }
    assert.fail("timeout");
  };
  room = 2;
  await assert.rejects(start(), /빈 용량/);
  room = 3;
  await upload(true);
  assert.deepEqual((await read()).guests, [old]);
  assert.equal(await upload(), "failed");
  assert.deepEqual(removed, ["bad"]);
  assert.deepEqual((await read()).guests, [old]);
  corrupt = false;
  assert.equal(await upload(), "done");
  assert.deepEqual(removed, ["bad", "old-set"]);
  assert.deepEqual((await read()).guests.map((g) => g.set), ["verified"]);

  delete require.cache[lib("ship")];
  const { shipBatch, shipView } = require(lib("ship"));
  const wish = { id: job.id, pc: "", to: "", depot: depot.id };
  const move = async (overwrite) => {
    await shipBatch(wish, [{ name: item.name, from: "first" }], "delete", true, overwrite);
    for (let i = 0; i < 150; i++) {
      const { ended } = shipView(job.id);
      if (ended) return ended.text;
      await wait(20);
    }
    assert.fail("timeout");
  };
  // What is there already is read from the cloud and compared. Only then the original goes.
  there = "xyz";
  assert.equal(await move(false), "1개 실패 (같은 이름의 다른 파일)");
  assert.equal(deleted, false);
  [there, alias] = ["abc", true];
  assert.equal(await move(false), "이미 있음");
  assert.equal(await move(true), "1개 실패 (이미 그 저장소에 있음)");
  assert.equal(deleted, false);
  alias = false;
  assert.equal(await move(false), "1개 이미 있어 원본만 삭제");
  assert.equal(deleted, true);
  assert.deepEqual((await read()).guests.map((g) => g.set), ["verified"]);
  deleted = false;
  corrupt = true;
  assert.match(await move(true), /실패/);
  assert.equal(deleted, false);
  assert.deepEqual((await read()).guests.map((g) => g.set), ["verified"]);
  corrupt = false;
  assert.equal(await move(true), "1개 덮어씀");
  assert.equal(deleted, true);
  assert.deepEqual((await read()).guests.map((g) => g.set), ["moved"]);

  // What the list knows is in the cloud no more: it is brought again, beside what may be left there, and nothing else is deleted for it.
  const known = removed.length;
  fate = "lost";
  saves = "again";
  assert.equal(await move(false), "1개 이동");
  assert.deepEqual((await read()).guests.map((g) => g.set), ["again"]);
  assert.equal(removed.length, known);
  fate = "whole";
  saves = undefined;
  assert.equal(await move(true), "1개 덮어씀");

  // Another file with that name, which somebody saw and chose to overwrite.
  const { ship, shipThere } = require(lib("ship")), one = { ...wish, from: "first", name: item.name };
  there = "xyz";
  deleted = false;
  const before = removed.length, look = await shipThere(one, "delete");
  assert.equal(look.same, undefined);
  assert.deepEqual([look.sent, look.there.bytes], [{ bytes: 3, at: item.made }, 3]);
  const send = async (over) => {
    await ship({ ...one, over }, "delete", true);
    for (let i = 0; i < 150; i++) { const { ended } = shipView(job.id); if (ended) return ended; await wait(20); }
    assert.fail("timeout");
  };
  await assert.rejects(send("old"), /그 사이에 파일이 바뀜/);
  corrupt = true;
  assert.equal((await send(look.there.mark)).good, false);
  assert.equal(deleted, false);
  assert.deepEqual((await read()).guests.map((g) => g.set), ["moved"]);
  assert.ok(!removed.slice(before).includes("moved"));
  corrupt = false;
  alias = true;
  assert.equal((await shipThere(one, "delete")).same, true);
  await assert.rejects(send(look.there.mark), /이미 그 저장소에 있음/);
  alias = false;
  saves = "chosen";
  assert.equal((await send(look.there.mark)).good, true);
  assert.equal(deleted, true);
  assert.deepEqual((await read()).guests.map((g) => g.set), ["chosen"]);
  assert.equal(removed.at(-1), "moved");
});
