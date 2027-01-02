// After build. Only a made-up folder: what the phone is told of every file by itself.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("the same backup in two stores is two files for the phone", async (t) => {
  const dir = await fs.mkdtemp(join(tmpdir(), "fake-phone-eggs-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(dir, "data");
  const require = createRequire(import.meta.url), lib = (n) => require("../dist/lib/" + n + ".js");
  const dest = join(dir, "original"), shelf = join(dir, "copy"), history = join(dir, "data", "history");
  const job = { id: "card", type: "folder", method: "copy", name: "Sample", source: join(dir, "input"), dest, keep: 20, days: 1, stores: [{ id: "safe", dest: shelf, name: "Vault" }, { id: "none", dest: join(dir, "empty"), name: "Empty" }] };
  const names = [0, 1, 2].map((i) => `Sample-20261230-10000${i}`);
  await Promise.all([job.source, history, shelf, join(dir, "empty")].map((at) => fs.mkdir(at, { recursive: true })));
  for (const at of [...names.map((n) => join(dest, n)), join(shelf, job.name, names[2]), join(shelf, job.name, names[0])]) { await fs.mkdir(at, { recursive: true }); await fs.writeFile(join(at, "a.txt"), "abc"); }
  await fs.writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: job.id, source: job.source, snapshots: names }));
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - 10000 + i * 1000).toISOString(), durationMs: 11000 }));
  await fs.writeFile(join(history, "card.jsonl"), log.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const pc = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
  await fs.writeFile(join(dir, "data", "backups.json"), JSON.stringify({ relay: { pc, used: [], leaving: [] }, jobs: [job], logs: { card: log.toReversed() }, state: {} }));

  const store = lib("store"), { localCounts } = lib("relay-counts"), { knownEggs, peerEggs } = lib("relay-eggs"), { phoneRead } = lib("relay-read"), { cardEggs, peerCard } = lib("relay-card");
  const d = await store.read(), own = d.jobs[0];
  assert.equal(knownEggs(d, own).files, undefined); // not counted yet
  await localCounts(d, true);
  const state = knownEggs(d, own);
  assert.deepEqual(state.files.map((f) => [f.nth, !!f.permanent, f.name, f.kind, !!f.fresh]), [[1, false, names[2], "folder", true], [1, true, names[2], "folder", true], [2, false, names[1], "folder", false], [3, false, names[0], "folder", false], [3, true, names[0], "folder", false]]);
  assert.equal(state.fileCount, 5);
  assert.ok(!("filePre" in state)); // none is from before a restore
  assert.deepEqual(peerEggs(JSON.parse(JSON.stringify(state))).files, JSON.parse(JSON.stringify(state.files)));

  const rows = (await phoneRead(d, { what: "files", by: "file", page: 1 })).data;
  assert.deepEqual(rows.map((r) => [r.fid, r.nth, r.own]), state.files.map((f) => [f.fid, f.nth, f.kind]));
  const lines = (await phoneRead(d, { what: "files", lines: "stores", page: 1 })).data[0].stores;
  for (const row of rows) assert(lines.find((l) => l.id === row.store).eggs.some((e) => e.nth === row.nth && e.own === "folder" && e.files[0].fid === row.fid));

  const recent = (await phoneRead(d, { what: "recent", page: 1 })).data;
  assert.deepEqual(recent[0].files.map((f) => f.fid), state.files.slice(0, 2).map((f) => f.fid));
  assert.equal(recent[1].files.length, 1);

  const all = peerCard(JSON.parse(JSON.stringify(await cardEggs(d, { card: "card", page: 1 }))));
  assert.deepEqual(all.stores.map((s) => [s.name, s.count, s.eggs.map((e) => e.nth)]), [["Vault", 2, [1, 3]], ["Empty", 0, []]]);
  assert.equal(all.stores[0].eggs[0].fid, state.files[1].fid);
  assert.ok(all.stores.every((s) => !("archive" in s)), "nothing is kept there by itself");
  const made = log[0].at, kept = { ...d, jobs: [{ ...own, archive: { safe: { every: "month", keep: 12, since: made }, none: { every: "week", since: made }, line: { every: "year", since: made } } }],
    cardClouds: [{ id: "private_x", name: "Cloud", copy: true, dest: "", owner: "card", key: "line", position: 2, drive: { clientId: "x", folder: "x" } }],
    archived: { card: { safe: { last: { every: "month", period: "", to: shelf, name: names[0], made, at: made }, files: [{ name: names[0], made, at: made }] }, none: { files: [], fail: { at: made, tries: 1, why: "ENOENT, lstat '" + shelf + "'" } } } } };
  const told = await cardEggs(kept, { card: "card", page: 1 });
  assert.deepEqual(told.stores.map((s) => [s.name, s.archive]), [["Vault", { every: "month", keep: 12, made, count: 1 }], ["Empty", { every: "week", count: 0, why: "복사 실패" }], ["Cloud", { every: "year", count: 0 }]]);
  assert.deepEqual(peerCard(JSON.parse(JSON.stringify(told))).stores.map((s) => s.archive), told.stores.map((s) => s.archive));
  // The lines on the open card tell the same, for all cards and for one alone.
  for (const only of [{}, { card: "card" }]) {
    const open = (await phoneRead(kept, { what: "files", by: "card", lines: "stores", page: 1, ...only })).data[0].stores.filter((s) => s.permanent);
    assert.deepEqual(open.map((s) => [s.id, s.name, s.count, s.archive]), told.stores.map((s) => [s.id, s.name, s.count, s.archive]));
  }
  assert.ok((await phoneRead(d, { what: "files", by: "card", lines: "stores", page: 1 })).data[0].stores.every((s) => !("archive" in s)));
  const page = await cardEggs(d, { card: "card", place: all.stores[0].id, page: 1 });
  assert.deepEqual(page.data.map((e) => e.fid), all.stores[0].eggs.map((e) => e.fid));
});

test("the phone is told how many files are from before a restore", async (t) => {
  const dir = await fs.mkdtemp(join(tmpdir(), "fake-phone-pre-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const { spawnSync } = await import("node:child_process");
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, "phone-pre.mjs"), dir], { encoding: "utf8", env: { ...process.env, BACKUP_DATA_DIR: join(dir, "data") } });
  assert.equal(status, 0, stdout + stderr);
});

test("the phone is told what is there already, and overwrites it only when it says so", async (t) => {
  const dir = await fs.mkdtemp(join(tmpdir(), "fake-phone-over-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  // Another data folder needs a program of its own.
  const { spawnSync } = await import("node:child_process");
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, "phone-overwrite.mjs"), dir], { encoding: "utf8", env: { ...process.env, BACKUP_DATA_DIR: join(dir, "data") } });
  assert.equal(status, 0, stdout + stderr);
});
