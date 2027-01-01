// After build. Only a made-up folder: backups that were made while the card had one place, which is its second one now.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("files whose place the log does not tell count once, where they lie", async (t) => {
  const dir = await fs.mkdtemp(join(tmpdir(), "fake-found-log-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(dir, "data");
  const require = createRequire(import.meta.url), lib = (n) => require("../dist/lib/" + n + ".js");
  const now = join(dir, "now"), old = join(dir, "old"), source = join(dir, "input"), history = join(dir, "data", "history", "card.jsonl");
  const name = (i) => `Sample-20261230-10000${i}.zip`, sizes = [1000, 200, 30, 4];
  await Promise.all([source, now, old, join(dir, "data", "history")].map((at) => fs.mkdir(at, { recursive: true })));
  const put = async (at, these) => { for (const i of these) await fs.writeFile(join(at, name(i)), "x".repeat(sizes[i])); await fs.writeFile(join(at, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source, snapshots: these.map(name) })); };
  await put(old, [0, 1]);
  await put(now, [3]);
  // The third one was moved away from there.
  const log = sizes.map((size, i) => ({ message: `${name(i)} 파일로 저장 완료`, ok: true, at: new Date(Date.now() - 10000 + i * 1000).toISOString(), size, durationMs: 11000, ...(i === 2 && { goneAt: ["old12345"] }) }));
  const text = log.map((e) => JSON.stringify(e) + "\n").join("");
  await fs.writeFile(history, text);
  const job = { id: "card", type: "folder", method: "zip", name: "Sample", source, dest: now, more: [{ id: "old12345", dest: old }], keep: 20, days: 1 };
  await fs.writeFile(join(dir, "data", "backups.json"), JSON.stringify({ jobs: [job], logs: { card: log.toReversed().slice(0, 3) }, state: {} }));

  const { list } = lib("job-list"), plans = lib("plans"), eggs = lib("relay-eggs"), { read } = lib("store");
  let card;
  for (let i = 0; i < 50; i++) { [card] = await list(); if (card.counts?.first === 1 && card.counts.old12345 === 2) break; await new Promise((r) => setTimeout(r, 100)); }
  assert.deepEqual(card.counts, { first: 1, old12345: 2 });

  const from = Date.now() - 1e6, stats = await plans.statistics({ edges: [from, Date.now() + 1e6], since: [from] });
  assert.deepEqual(stats.room, { size: 1204, sure: true });
  assert.deepEqual(stats.cards.items[0].room, { size: 1204, sure: true });
  assert.deepEqual([stats.size, stats.spans[0].size, stats.since[0].size], [1234, 1234, 1234]); // what the runs wrote stays as it was

  const d = await read();
  await eggs.readSums(d);
  const state = eggs.knownEggs(d, d.jobs[0]);
  assert.deepEqual([state.eggSum, state.eggOver], [1204, undefined]);

  const { sums } = await plans.history("card", { kept: true });
  assert.deepEqual([sums.first.bytes, sums.old12345.bytes], [4, 1200]);
  assert.deepEqual((await plans.shelf("card", "old12345", 0, 10)).items.map((e) => e.names.old12345), [name(1), name(0)]);
  assert.equal(await fs.readFile(history, "utf8"), text); // the log itself is never written
});