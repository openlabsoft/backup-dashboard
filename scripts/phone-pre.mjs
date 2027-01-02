// Started by phone-eggs.test.mjs, with a made-up folder and a data folder of its own.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

const dir = process.argv[2], require = createRequire(import.meta.url), lib = (n) => require("../dist/lib/" + n + ".js");
const dest = join(dir, "original"), shelf = join(dir, "copy"), history = join(dir, "data", "history");
const job = { id: "card", type: "folder", method: "copy", name: "Sample", source: join(dir, "input"), dest, keep: 2, days: 1, stores: [{ id: "safe", dest: shelf, name: "Vault" }] };
const pre = "Sample.pre-restore-20261230-100002", names = ["Sample-20261230-100000", "Sample-20261230-100001", pre];
await Promise.all([job.source, history, shelf].map((at) => fs.mkdir(at, { recursive: true })));
for (const at of [...names.map((n) => join(dest, n)), join(shelf, job.name, names[0]), join(shelf, job.name, pre)]) { await fs.mkdir(at, { recursive: true }); await fs.writeFile(join(at, "a.txt"), "abc"); }
await fs.writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: job.id, source: job.source, snapshots: names }));
const log = names.map((message, i) => ({ message, ok: true, size: 3, at: new Date(Date.now() - 10000 + i * 1000).toISOString(), durationMs: 11000 })).toReversed();
await fs.writeFile(join(history, "card.jsonl"), log.toReversed().map((e) => JSON.stringify(e)).join("\n") + "\n");
await fs.writeFile(join(dir, "data", "backups.json"), JSON.stringify({ relay: { pc: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", used: [], leaving: [] }, jobs: [job], logs: { card: log }, state: { card: { count: 3 } }, marks: [{ job: "card", place: "first", name: pre, lock: true }] }));

const store = lib("store"), { localCounts } = lib("relay-counts"), { countsOf, knownEggs, peerEggs, readSums } = lib("relay-eggs"), { phoneRead } = lib("relay-read"), { cardEggs, peerCard } = lib("relay-card");
const over = (value) => JSON.parse(JSON.stringify(value)), d = await store.read(), own = d.jobs[0];
const { probePlace } = lib("status"), { only, placesOf } = lib("places");
store.shared.probes.set("card first", { place: probePlace(only(own, placesOf(own)[0])), value: { destOk: true, count: 3 } });
assert.deepEqual(countsOf(d, own), [3]);
await localCounts(d, true);
await readSums(d);
const state = knownEggs(d, own);
assert.deepEqual([state.eggCount, state.eggPre, state.fileCount, state.filePre], [3, 1, 5, 2]);
const crossed = peerEggs(over(state));
assert.deepEqual([crossed.eggCount, crossed.eggPre, crossed.fileCount, crossed.filePre], [3, 1, 5, 2]);

const card = peerCard(over(await cardEggs(d, { card: "card", page: 1 })));
assert.deepEqual([...card.data, ...card.stores].map((g) => [g.count, g.pre]), [[3, 1], [2, 1]]);
const lines = (await phoneRead(d, { what: "files", lines: "stores", page: 1 })).data[0].stores;
assert.deepEqual(lines.map((l) => [l.count, l.pre]), [[3, 1], [2, 1]]);
