// Run by phone-eggs.test.mjs in a made-up folder.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

const dir = process.argv[2], require = createRequire(import.meta.url), lib = (n) => require("../dist/lib/" + n + ".js");
const dest = join(dir, "original"), shelf = join(dir, "copy"), history = join(dir, "data", "history"), names = [0, 1, 2].map((i) => `Sample-20261230-10000${i}.zip`);
const job = { id: "card", type: "folder", method: "zip", name: "Sample", source: join(dir, "input"), dest, keep: 20, days: 1, stores: [{ id: "safe", dest: shelf, name: "Vault" }] };
for (const at of [job.source, dest, history, join(shelf, job.name)]) await fs.mkdir(at, { recursive: true });
for (const name of names) await fs.writeFile(join(dest, name), "abc");
await fs.writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: job.id, source: job.source, snapshots: names }));
const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - 1000 + i * 100).toISOString(), size: 3, durationMs: 11000 }));
await fs.writeFile(join(history, "card.jsonl"), log.map((e) => JSON.stringify(e)).join("\n") + "\n");
const pc = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
await fs.writeFile(join(dir, "data", "backups.json"), JSON.stringify({ relay: { pc, used: [], leaving: [] }, jobs: [job], logs: { card: log.toReversed() }, state: {} }));
const there = join(shelf, job.name, names[0]);
await fs.writeFile(there, "something else");

const { read } = lib("store"), { fileStep, phoneStores } = lib("relay-files"), { phoneRead } = lib("relay-read");
const rows = (await phoneRead(await read(), { what: "files", by: "file", page: 1 })).data, fids = [0, 1].map((i) => rows.find((r) => r.name === names[i] && !r.permanent).fid);
const [store] = await phoneStores(await read(), pc, job.id);
assert.deepEqual([store.id, store.own], ["safe", true]);
const order = { act: "copy", pc, fids, store: store.id }, step = (more) => fileStep({ ...order, ...more }, "owner", "phone");
const look = await step({ check: true });
assert.deepEqual([look.count, look.refused, look.there], [2, [], [{ fid: fids[0], name: names[0], size: 3, at: log[0].at, has: { size: 14, at: (await fs.stat(there)).mtime.toISOString() } }]]);
const follow = async ({ follow }) => { for (;;) { const now = await fileStep({ follow, act: "copy", advance: true }, "owner", "phone"); if (now.state !== "running") return now; await new Promise((done) => setTimeout(done, 100)); } };
await fs.writeFile(there, "changed meanwhile");
await assert.rejects(step({ once: look.once, overwrite: true }));
// As before without the word.
const plain = await follow(await step({ once: (await step({ check: true })).once }));
assert.deepEqual([plain.state, plain.done, plain.failed.length], ["failed", 1, 1]);
assert.equal(await fs.readFile(there, "utf8"), "changed meanwhile");
const all = await follow(await step({ once: (await step({ check: true })).once, overwrite: true }));
assert.deepEqual([all.state, all.done], ["ok", 2]);
for (const name of [names[0], names[1]]) assert.equal(await fs.readFile(join(shelf, job.name, name), "utf8"), "abc");
process.exit(0);