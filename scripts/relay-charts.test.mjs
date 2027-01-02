import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = await fs.mkdtemp(join(tmpdir(), "charts-"));
process.env.BACKUP_DATA_DIR = root;
process.env.PORT = "39982";
const { phoneRead, phoneStats } = (await import("../dist/lib/relay-read.js")).default;
const { combined } = (await import("../dist/lib/relay-selection.js")).default;
test.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }));

const DAY = 86_400_000, at = (days) => new Date(new Date().setHours(0, 0, 0, 0) - days * DAY + 1000).toISOString();
const job = { id: "a", name: "game", type: "folder", method: "zip", dest: "D:\\x" };
const log = [
  { ok: true, at: at(0), message: "a-3.zip", size: 30, durationMs: 4000, out: { n: 2, size: 15 } },
  { ok: true, at: at(0), message: "a-2.zip", size: 20, durationMs: 2000 },
  { ok: false, at: at(1), message: "broken", durationMs: 9000, out: { n: 1, size: 0, blind: 1 } },
];
const beside = (since) => async (edges) => ({ outSince: Date.parse(at(40)), storedSince: Date.parse(since), stored: edges.slice(1).map((_, i, all) => (i < all.length - 2 ? null : i === all.length - 2 ? { n: 0, size: 0, sure: true } : { n: 3, size: 70, sure: true })) });
const stats = (its) => phoneStats([job], 1, "week", async () => log, "ko", true, 0, its);
const dayOf = (text) => new Date(text).toLocaleDateString("sv-SE");

test("each bar tells what the charts of the page do, without what is 0 or not known", async () => {
  const { data } = await stats(beside(at(1)));
  const { from, ...today } = data.bars.at(-1), { from: before, ...yesterday } = data.bars.at(-2), { from: first, ...oldest } = data.bars[0];
  assert.ok(first < before && before < from);
  assert.deepEqual(today, { ok: 2, failed: 0, size: 50, ms: 6000, timed: 2, out: 2, outSize: 15, stored: { n: 3, size: 70, sure: true } });
  assert.deepEqual(yesterday, { ok: 0, failed: 1, out: 1, stored: { n: 0, size: 0, sure: true } });
  assert.deepEqual(oldest, { ok: 0, failed: 0 });
  assert.deepEqual([data.charts, data.outSince, data.storedSince, data.outWithout, data.storedWithout], [true, dayOf(at(40)), dayOf(at(1)), undefined, undefined]);
  for (const span of ["month", "year"]) for (const away of [0, 1]) {
    const { data } = await phoneStats([job], 1, span, async () => log, "ko", true, away, beside(at(1)));
    assert.equal(data.bars.reduce((n, b) => n + (b.size ?? 0), 0), data.size);
    assert.equal(data.bars.at(-1).stored.n, 3);
  }
});

test("several PCs are added up, and one that cannot tell it is counted", async () => {
  const one = await stats(beside(at(1))), two = await stats(beside(at(3))), unknown = await stats(), old = structuredClone(one);
  delete old.data.charts;
  for (const key of ["outSince", "storedSince"]) delete old.data[key];
  old.data.bars = old.data.bars.map(({ from, ok, failed }) => ({ from, ok, failed }));
  two.data.bars.at(-1).stored.sure = false;
  const all = { one, two, unknown, old }, pcs = Object.keys(all).map((id) => ({ id, name: id, connected: true }));
  const read = async (pc) => all[pc], request = { what: "stats", page: 1, span: "week", running: true, away: 0 };
  const { data } = await combined(pcs, request, read), today = { ...data.bars.at(-1) };
  delete today.from;
  assert.deepEqual(today, { ok: 8, failed: 0, size: 150, ms: 18000, timed: 6, out: 6, outSize: 45, stored: { n: 6, size: 140, sure: false } });
  assert.equal("stored" in data.bars[0], false);
  assert.deepEqual([data.charts, data.outSince, data.storedSince, data.outWithout, data.storedWithout], [true, dayOf(at(40)), dayOf(at(3)), 2, 2]);
  const both = (await combined(pcs.slice(0, 2), request, read)).data;
  assert.equal("outWithout" in both || "storedWithout" in both, false);
  assert.equal((await combined(pcs.slice(0, 1), request, read)).data.bars.at(-1).stored.n, 3);
});

test("what is real and what is virtual is asked for in the same way", async () => {
  const { begin, make } = (await import("../dist/lib/virtual/run.js")).default, { World, copiedOf } = (await import("../dist/lib/virtual/world.js")).default, { virtualPart } = (await import("../dist/lib/relay-virtual.js")).default;
  const { read } = (await import("../dist/lib/store.js")).default, d = await read(), ask = { what: "stats", page: 1, span: "month", running: true, away: 0 };
  const real = (await phoneRead(d, ask)).data;
  assert.deepEqual(real.bars.at(-1).stored, { n: 0, size: 0, sure: true });
  assert.equal("stored" in real.bars.at(-2), false);
  assert.equal(real.storedSince, dayOf(at(0)));
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 1, cards: 6, runs: 60, files: 10, drills: false, troubles: [] });
  clearInterval(world.timer);
  const pc = world.pcs[0].id, part = world.run(() => virtualPart(world, pc)), made = (await phoneRead(d, ask, part)).data;
  assert.equal(made.bars.at(-1).stored.n, world.run(() => part.jobs.flatMap(({ id }) => Object.values(copiedOf(id)).flat()).length));
  assert.ok(made.bars.at(-1).stored.n > 0 && made.bars.some((b) => b.ms && b.timed && b.size) && !("storedSince" in made) && made.charts);
});
