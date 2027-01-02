// Run after build with node --test scripts/relay-rows.test.mjs. Only made-up cards and files.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = await fs.mkdtemp(join(tmpdir(), "rows-")), data = join(root, "data"), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
process.env.BACKUP_DATA_DIR = data;
process.env.PORT = "39983";
test.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }));
const lib = async (name) => (await import(`../dist/lib/${name}.js`)).default;

const COUNT = 230, CARDS = 35, now = Date.now(), dest = join(root, "first");
const log = Array.from({ length: COUNT }, (_, i) => ({ ok: true, at: new Date(now - (i + 1) * 60_000).toISOString(), message: `c0-20261230-10${String(Math.floor((COUNT - i) / 60)).padStart(2, "0")}${String((COUNT - i) % 60).padStart(2, "0")}.zip`, size: 3, durationMs: 1000 }));
const card = (id) => ({ id, name: id, type: "folder", method: "zip", source: join(root, "input"), dest: join(dest, id), keep: 500, days: 1, enabled: false, stores: [] });
const jobs = Array.from({ length: CARDS }, (_, i) => card(`c${i}`));
for (const dir of [join(data, "history"), join(root, "input"), ...jobs.map((j) => j.dest)]) await fs.mkdir(dir, { recursive: true });
await Promise.all(log.map((e) => fs.writeFile(join(dest, "c0", e.message), "abc")));
await fs.writeFile(join(dest, "c0", "backup-dashboard.json"), JSON.stringify({ jobId: "c0", source: jobs[0].source, snapshots: log.map((e) => e.message) }));
await fs.writeFile(join(data, "history", "c0.jsonl"), log.toReversed().map((e) => JSON.stringify(e) + "\n").join(""));
await fs.writeFile(join(data, "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, relay: { pc: PC, used: [], leaving: [] }, jobs, logs: { c0: log.slice(0, 30) }, state: {} }));

const { read } = await lib("store"), { phoneRead, lighter } = await lib("relay-read"), { readTarget } = await lib("relay-pcs"), { combined } = await lib("relay-selection"), { cardEggs, peerCard } = await lib("relay-card"), { localCounts } = await lib("relay-counts"), { seal } = await lib("relay-cloud");
const d = await read();
await localCounts(d, true);

// Every page of a question, and each says the same number of pages and rows.
async function all(ask, rowsOf = (a) => a.data) {
  const first = await ask(1), rows = [...rowsOf(first)];
  for (let page = 2; page <= first.pages; page++) {
    const next = await ask(page);
    assert.deepEqual([next.pages, next.total, next.rows], [first.pages, first.total, first.rows]);
    rows.push(...rowsOf(next));
  }
  await assert.rejects(ask(first.pages + 1));
  return { first, rows };
}

test("each list has as many on a page as the phone asks for, and as before when it does not", async () => {
  for (const [request, total, size, old] of [
    [{ what: "recent" }, COUNT, 100, 10],
    [{ what: "files", by: "file" }, COUNT, 100, 10],
    [{ what: "files", by: "card" }, 1, 100, 10],
    [{ what: "files", by: "card", lines: "stores" }, undefined, 100, 10],
    [{ what: "stats", span: "week" }, undefined, 100, 10],
  ]) {
    const rowsOf = (a) => a.data.cards ?? a.data, name = JSON.stringify(request);
    const { first, rows } = await all((page) => readTarget(d, { ...request, page, rows: 100 }), rowsOf);
    assert.equal(first.rows, size, name);
    if (total > 1) assert.equal(first.total, total, name);
    assert.equal(rows.length, first.total, name);
    assert.equal(rowsOf(first).length, Math.min(size, first.total), name);
    const before = await all((page) => readTarget(d, { ...request, page }), rowsOf);
    assert.equal("rows" in before.first, false, name);
    assert.equal(rowsOf(before.first).length, Math.min(old, first.total), name);
    assert.deepEqual(before.rows.map((r) => r.fid ?? r.at ?? r.id), rows.map((r) => r.fid ?? r.at ?? r.id), name);
  }
  for (const rows of [9, 101, 10.5, "50", null]) await assert.rejects(readTarget(d, { what: "recent", page: 1, rows }));
  const faults = await readTarget(d, { what: "faults", page: 1, rows: 50 });
  assert.equal(faults.rows, 50);
  assert.equal((await readTarget(d, { what: "files", by: "pc", page: 1, rows: 50 })).rows, 50);
  assert.equal((await readTarget(d, { what: "activity", page: 1, rows: 50 })).rows, 50);
});

test("the eggs of one place go on where the first answer ended", async () => {
  for (const rows of [100, undefined]) {
    const ask = { card: "c0", rows }, first = await cardEggs(d, { ...ask, page: 1 }), [place] = first.data, size = rows ?? 30;
    assert.deepEqual([first.rows, place.eggs.length, place.pages], [rows, size, Math.ceil(COUNT / size)]);
    const pages = await all((page) => cardEggs(d, { ...ask, place: place.id, page }));
    assert.deepEqual(pages.rows.map((e) => e.at), log.map((e) => e.at));
    assert.deepEqual(pages.rows.slice(0, size), place.eggs);
    assert.equal(peerCard(JSON.parse(JSON.stringify(first))).rows, rows);
  }
});

// A PC that is made up here: how many it has on a page, and if it says so.
const pcOf = (n, size, says, from = 0) => {
  const its = Array.from({ length: n }, (_, i) => ({ id: `${from}-${i}`, at: new Date(now - i * 1000 - from).toISOString() }));
  return (page) => { if (page > Math.max(1, Math.ceil(n / size))) throw Error(); return ({ page, pages: Math.max(1, Math.ceil(n / size)), total: n, data: its.slice((page - 1) * size, page * size), count: n, size: n, ...(says && { rows: size }) }); };
};
test("several PCs, also older ones with ten on a page, give each row once", async () => {
  const kinds = { one: pcOf(250, 100, true, 1), old: pcOf(47, 10, false, 2), few: pcOf(3, 10, false, 3), none: pcOf(0, 10, false, 4), two: pcOf(120, 100, true, 5) };
  for (const ids of [["one", "two"], ["one", "old"], ["old", "one", "few", "none", "two"], ["old"], ["few"], ["none"], ["one"]]) for (const ask of [{ what: "recent" }, { what: "files", by: "card" }]) {
    const pcs = ids.map((id) => ({ id, name: id, connected: true })), total = ids.reduce((n, id) => n + kinds[id](1).total, 0), name = ids + ask.what;
    const { first, rows } = await all((page) => combined(pcs, { ...ask, page, rows: 100 }, async (id, page) => kinds[id](page)));
    assert.deepEqual([first.rows, first.pages, first.total], [100, Math.max(1, Math.ceil(total / 100)), total], name);
    assert.equal(new Set(rows.map((r) => r.id)).size, total, name);
    assert.equal(rows.length, total, name);
    if (ask.what === "recent") assert.deepEqual(rows.map((r) => r.at), rows.map((r) => r.at).toSorted().reverse(), name);
  }
});

test("what is virtual is asked for in the same way", async () => {
  const { begin, make } = await lib("virtual/run"), { World } = await lib("virtual/world"), { virtualPart } = await lib("relay-virtual");
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 1, cards: 40, runs: 60, files: 10, drills: false, troubles: [] });
  clearInterval(world.timer);
  const pc = world.pcs[0].id, part = world.run(() => virtualPart(world, pc)), key = randomBytes(32).toString("base64url");
  for (const request of [{ what: "recent" }, { what: "activity" }, { what: "files", by: "card", lines: "stores" }, { what: "files", by: "card", lines: true }, { what: "stats", span: "week" }]) {
    const one = await phoneRead(d, { ...request, page: 1, rows: 100 }, part), rows = one.data.cards ?? one.data, name = JSON.stringify(request);
    assert.equal(rows.length, Math.min(one.rows, one.total), name);
    assert.equal(one.pages, Math.max(1, Math.ceil(one.total / one.rows)), name);
    const size = seal(key, "answers/x", one).length;
    assert.ok(size < 900_000, `${name} ${size}`);
    console.log(name, one.rows, one.total, size);
  }
  const recent = (page, rows) => phoneRead(d, { what: "recent", page, rows }, part), big = await recent(2, 100), small = [];
  for (let page = 11; page <= 20; page++) small.push(...(await recent(page)).data);
  assert.deepEqual(big.data.map((r) => [r.card, r.at]), small.map((r) => [r.card, r.at]));
});

test("an answer that is too long loses the files of its rows, not the rows", () => {
  const long = { rows: 100, data: [{ at: "x", eggs: [1], files: [1, 2] }, { stores: [{ id: "s", eggs: [1, 2, 3] }] }] };
  assert.deepEqual(JSON.parse(JSON.stringify(lighter(long))), { rows: 100, data: [{ at: "x", eggs: [1] }, { stores: [{ id: "s", eggs: [1] }] }] });
});
