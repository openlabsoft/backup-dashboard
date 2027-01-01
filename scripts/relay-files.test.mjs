// After build, with local Auth and Firestore emulators only. No existing credentials or inventory.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const local = ["FIREBASE_AUTH_EMULATOR_HOST", "FIRESTORE_EMULATOR_HOST"].every(k => /^127\.0\.0\.1:\d+$/.test(process.env[k] ?? ""));
test("phone file actions require a current, single-use confirmation from the same phone", { skip: !local }, async t => {
  const dir = await fs.mkdtemp(join(import.meta.dirname, "fake-phone-files-"));
  const project = "demo-virtual-four", pc = randomUUID();
  Object.assign(process.env, { GCLOUD_PROJECT: project, BACKUP_DATA_DIR: dir, METADATA_SERVER_DETECTION: "none" });
  const require = createRequire(import.meta.url), lib = n => require("../dist/lib/" + n + ".js");
  const store = lib("store");
  assert.equal(store.dataDir, dir);

  function mock(name, overrides) {
    const key = require.resolve("../dist/lib/" + name + ".js");
    require.cache[key] = { loaded: true, exports: { ...lib(name), ...overrides } };
  }
  mock("validate", { lacking: () => "" });
  mock("machine", { disks: async () => [] });
  let cut = false, aborted = false;
  mock("parcels", {
    accept: async () => ({ pass: "fake", cloud: true, title: "Cloud" }),
    takeNames: async () => ({}),
    writePiece: async () => { cut = true; throw new Error("ECONNRESET"); },
    abort: async () => { aborted = true; },
  });
  for (const name of ["ship", "relay-files", "relay"]) delete require.cache[require.resolve("../dist/lib/" + name + ".js")];
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const key = { project, email: "test@" + project + ".iam.gserviceaccount.com", privateKey };
  const list = ["First", "Second"].map(name => ({ id: randomUUID(), name, token: "fake", at: new Date().toISOString(), relay: { uid: randomUUID(), key: randomBytes(32).toString("base64url") } }));
  const dest = join(dir, "original"), shelf = join(dir, "copy"), history = join(dir, "history");
  const job = { id: "card", type: "folder", method: "zip", name: "Sample", source: join(dir, "input"), dest, keep: 20, stores: [{ id: "safe", dest: shelf, name: "Vault" }] };
  const names = Array.from({ length: 9 }, (_, i) => "Sample-20261230-10000" + i + ".zip");
  const source = i => join(dest, names[i]), target = i => join(shelf, job.name, names[i]);
  await Promise.all([job.source, dest, history, join(shelf, job.name)].map(path => fs.mkdir(path, { recursive: true })));
  await fs.writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: job.id, source: job.source, snapshots: names }));
  await fs.writeFile(join(dest, "unrelated.txt"), "untouched");
  await Promise.all(names.map((_, i) => fs.writeFile(source(i), "a" + i)));
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - 10000 + i * 1000).toISOString(), durationMs: 11000, size: 2 }));
  await fs.writeFile(join(history, "card.jsonl"), log.map(e => JSON.stringify(e)).join("\n") + "\n");
  await fs.writeFile(join(dir, "backups.json"), JSON.stringify({ relay: { pc, used: [], leaving: [] }, jobs: [job], logs: { card: log.toReversed() }, state: {}, notify: { phone: { show: true, files: false, list, key } } }));
  const relay = lib("relay"), { cloud, seal, unseal } = lib("relay-cloud");
  relay.startRelay(async () => assert.fail("unexpected backup"));
  for (let i = 0; i < 100 && !relay.relayWatching(); i++) await wait(20);
  assert(relay.relayWatching());
  const c = await cloud(key, pc);
  for (const { relay: { uid } } of list) {
    await c.auth.createUser({ uid });
    await c.member(uid).set({ at: c.time() });
  }
  t.after(async () => { await store.update(d => { d.notify.phone.list = []; }); await fs.rm(dir, { recursive: true, force: true }); });
  const command = async (fields, expected = "ok", phone = 0, id = randomUUID()) => {
    const { uid, key } = list[phone].relay, q = c.commands.doc(id), a = c.answers.doc(id);
    const box = seal(key, q.path, { v: 1, at: new Date().toISOString(), pc, kind: "files", ...fields });
    assert(box.length < 4096);
    await q.create({ uid, box, at: c.time() });
    for (let i = 0; i < 300; i++) {
      const reply = await a.get();
      if (reply.exists) {
        const result = unseal(key, a.path, reply.data().box);
        assert(!JSON.stringify(result).includes("original"));
        if (result.state !== "running") { assert.equal(result.state, expected, JSON.stringify(result)); return result; }
      }
      await wait(100);
    }
    assert.fail("no reply");
  };
  const rows = (await command({ kind: "read", what: "files", by: "file", page: 1 })).data;
  assert.equal(rows.length, names.length);
  const fid = i => rows.find(r => r.name === names[i]).fid;
  const remove = { act: "delete", fids: [fid(0)] }, check = { ...remove, check: true };
  await command(check, "refused");
  await store.update(d => { d.notify.phone.files = true; });
  const stores = await command({ kind: "read", what: "stores", card: job.id });
  assert(stores.data.some(s => s.id === "safe" && s.free > 0));
  await command({ ...check, act: "restore" }, "refused");
  await command({ ...check, at: "2000-01-01T00:00:00Z" }, "refused");
  await command({ ...check, pc: "elsewhere" }, "refused");
  await command({ ...check, fids: [fid(0), fid(0)] }, "refused");
  await command({ ...remove, once: "invented" }, "refused");
  assert.equal((await command({ ...check, fids: [fid(8)] })).count, 0);
  store.shared.active.add(job.id);
  assert.equal((await command(check)).count, 0);
  store.shared.active.clear();
  await command({ ...check, fids: Array.from({ length: 51 }, () => randomBytes(32).toString("base64url")) }, "refused");
  const { fileStep } = lib("relay-files");
  const old = await fileStep({ ...check, pc }, "owner", "First");
  assert(old.once);
  const now = Date.now();
  const clock = t.mock.method(Date, "now", () => now + 300001);
  try { await assert.rejects(fileStep({ ...remove, pc, once: old.once }, "owner", "First")); }
  finally { clock.mock.restore(); }
  const disabled = await command(check);
  await store.update(d => { d.notify.phone.files = false; });
  await command({ ...remove, once: disabled.once }, "refused");
  await store.update(d => { d.notify.phone.files = true; });
  const preview = await command(check);
  assert.deepEqual([preview.count, preview.size, preview.refused], [1, 2, []]);
  const confirm = { ...remove, once: preview.once };
  await command(confirm, "refused", 1);
  await command({ ...confirm, fids: [fid(1)] }, "refused");
  await command({ ...confirm, act: "move", store: "safe" }, "refused");
  const changed = await command({ ...check, fids: [fid(1), fid(2)] });
  await fs.writeFile(source(2), "changed");
  await command({ ...remove, fids: [fid(1), fid(2)], once: changed.once }, "refused");
  assert.equal(await fs.readFile(source(1), "utf8"), "a1");
  assert.equal(await fs.readFile(source(0), "utf8"), "a0");
  const id = randomUUID();
  assert.equal((await command(confirm, "ok", 0, id)).done, 1);
  await command(confirm, "refused");
  const fresh = await command({ ...check, fids: [fid(1)] });
  await command({ ...remove, fids: [fid(1)], once: fresh.once }, "ok", 0, id);
  await wait(500);
  assert.equal(await fs.readFile(source(1), "utf8"), "a1");
  const copy = { act: "copy", store: "safe", fids: [fid(3)] };
  const full = t.mock.method(fs, "statfs", async () => ({ blocks: 1, bsize: 1, bavail: 0 }));
  assert.equal((await command({ ...copy, check: true })).count, 0);
  full.mock.restore();
  for (const [i, act] of [[3, "copy"], [4, "move"]]) {
    const order = { ...copy, act, fids: act === "copy" ? [fid(i), fid(6)] : [fid(i)] };
    const { once } = await command({ ...order, check: true });
    assert.equal((await command({ ...order, once })).done, order.fids.length);
    assert.equal(await fs.readFile(target(i), "utf8"), "a" + i);
  }
  assert.equal(await fs.readFile(target(6), "utf8"), "a6");
  const updated = await command({ kind: "read", what: "files", by: "file", page: 1 });
  const copied = updated.data.find(r => r.permanent && r.name === names[3]);
  assert(copied && copied.fid !== fid(3));
  const dropCopy = { act: "delete", fids: [copied.fid] };
  const allowed = await command({ ...dropCopy, check: true });
  assert.equal(allowed.count, 1, JSON.stringify(allowed));
  assert.equal((await command({ ...dropCopy, once: allowed.once })).done, 1);
  await assert.rejects(fs.stat(target(3)), { code: "ENOENT" });
  assert.equal(await fs.readFile(target(6), "utf8"), "a6");
  const cloudStore = { id: "fake-cloud", name: "Cloud", copy: true, drive: { s3: { kind: "s3", bucket: "fake" } } };
  await store.update(d => { d.depots = [cloudStore]; });
  const move = { act: "move", fids: [fid(5)], store: cloudStore.id };
  const cloudCheck = await command({ ...move, check: true });
  const broken = await command({ ...move, once: cloudCheck.once }, "failed");
  assert(cut && aborted);
  assert.equal(broken.done, 0);
  assert.equal(broken.failed[0].fid, fid(5));
  await store.update(d => { d.depots = []; });
  for (const i of [0, 4]) await assert.rejects(fs.stat(source(i)), { code: "ENOENT" });
  for (const i of [1, 3, 5, 6, 7, 8]) assert.equal(await fs.readFile(source(i), "utf8"), "a" + i);
  assert.equal(await fs.readFile(join(dest, "unrelated.txt"), "utf8"), "untouched");
  assert.equal(await fs.readFile(source(2), "utf8"), "changed");
  assert((await store.readActs()).some(a => a.by?.includes("First") && a.text.includes("이동 1개 (2 B)")));
  await store.update(d => { d.dev = true; });
  const { begin, make } = lib("virtual/run");
  const world = begin(new (lib("virtual/world").World)(), "Test", () => ({ list: [], depots: {} }));
  world.phone = true;
  world.told = () => relay.relayVirtual(world);
  make(world, { pcs: 2, cards: 1, runs: 30, files: 8, troubles: [] });
  const virtual = { pc: world.pcs[0].id }, askFiles = { ...virtual, kind: "read", what: "files", by: "file", page: 1 };
  const before = (await command(askFiles)).data;
  const selected = before.filter(f => !f.permanent).at(-1);
  const options = (await command({ ...virtual, kind: "read", what: "stores", card: selected.cardId })).data;
  assert(options.length > 0);
  const virtualCopy = { ...virtual, act: "copy", fids: [selected.fid], store: options[0].id };
  const v = await command({ ...virtualCopy, check: true });
  assert.equal(v.count, 1, JSON.stringify(v));
  assert.equal((await command({ ...virtualCopy, once: v.once })).done, 1);
  const vDrop = { ...virtual, act: "delete", fids: [selected.fid] };
  const { once } = await command({ ...vDrop, check: true });
  await command({ ...vDrop, pc, once }, "refused");
  assert.equal((await command({ ...vDrop, once })).done, 1);
  assert(!(await command(askFiles)).data.some(f => f.fid === selected.fid));
  assert.equal((await command({ ...virtual, act: "delete", fids: [fid(6)], check: true })).count, 0);
  assert.equal(await fs.readFile(source(6), "utf8"), "a6");
});