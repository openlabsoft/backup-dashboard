// After build: node --test scripts/test-history.test.mjs
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";

test("only successful PCs lose matching records, with no replay on reconnect", async (t) => {
  const home = await mkdtemp(join(import.meta.dirname, "fake-test-history-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = home;
  const require = createRequire(import.meta.url);
  const { dataDir, read } = require("../dist/lib/store.js");
  const { needs } = require("../dist/lib/login.js");
  const { as } = require("../dist/lib/actor.js");
  const { clearSelection, remoteTests } = require("../dist/lib/test-hub.js");
  const { drillPage, markDrill, addDrill, clearTests } = require("../dist/lib/drill-log.js");
  const { testSelection } = require("../dist/lib/test-selection.js");
  assert.equal(dataDir, home);
  for (const url of ["/api/drills/selection", "/api/pc/peer/api/drills"]) assert.equal(needs("DELETE", url), "delete");
  const pcs = ["away", "old", "error", "retry", "peer", "broken"];
  const row = (id, job, result) => ({ id, job, result, at: new Date().toISOString(), durationMs: 100, steps: [] });
  const entries = [row("bad", "a", "failed"), row("good", "a", "ok"), row("other", "b", "failed")];
  const backup = { jobs: [{ id: "a", drill: { days: 3 } }], state: {}, logs: { a: [{ message: "example.zip" }] } };
  await mkdir(join(home, "history"));
  await writeFile(join(home, "backups.json"), JSON.stringify({ ...backup, pcs: { list: pcs.map((id) => ({ id })) } }));
  await writeFile(join(home, "history", "drills.jsonl"), entries.map((r) => JSON.stringify(r) + "\n").join(""));
  await writeFile(join(home, "example.zip"), "fake backup");
  const records = new Map(pcs.map((id) => [id, [...entries]]));
  let away = false;
  const requests = [];
  const send = async (id, level, method, url, body) => {
    if (id === "away" && away) throw new Error("PC와 연결이 끊김");
    if (method === "GET") return { status: 200, body: {
      records: records.get(id), revision: id === "old" ? undefined : id, more: false, waits: [],
    } };
    requests.push({ id, level, method, url, body });
    if (id === "error") return { status: 403, body: { error: "삭제 권한 없음" } };
    if (id === "broken" || (id === "retry" && requests.filter((r) => r.id === id).length === 1)) throw new Error("busy");
    records.set(id, records.get(id).filter((r) => r.job !== body.card || r.result !== body.result));
    return { status: 200, body: { gone: 1 } };
  };
  const snapshot = (pc) => remoteTests(pc, 0, send);
  const parts = [];
  for (const pc of pcs) parts.push({ pc, revision: (await snapshot(pc)).revision, count: 1 });
  parts.push({ pc: "", revision: (await drillPage(0, true)).revision, count: 1 });
  const [{ until }] = testSelection(entries.map((r) => ({ ...r, pc: "" })));
  for (const part of parts) part.until = until;
  away = true;
  assert.deepEqual((await snapshot("away")).records, entries);
  const answer = await as("tester", () => clearSelection({ card: "a", result: "failed", parts }, send));
  assert.deepEqual(answer, { gone: 3, active: [], failed: [
    { pc: "away", reason: "연결 안 됨" }, { pc: "old", reason: "버전업 필요" }, { pc: "error", reason: "삭제 권한 없음" }, { pc: "broken", reason: "busy" },
  ] });
  assert.deepEqual(requests.map(({ id }) => id).sort(), ["broken", "broken", "error", "peer", "retry", "retry"]);
  assert.ok(requests.every((r) => r.body.until === until));
  assert.ok(requests.every((r) => r.level === "delete" && r.method === "DELETE" && r.url === "/api/drills" && r.body.revision === r.id));
  assert.deepEqual((await snapshot("peer")).records, entries.slice(1));
  assert.equal((await drillPage(0, true)).records.length, 2);
  assert.equal((await drillPage(0)).records.length, 3);
  assert.deepEqual((await snapshot("away")).records, entries);
  away = false;
  for (const pc of ["away", "old", "error"]) assert.deepEqual((await snapshot(pc)).records, entries);
  assert.equal(requests.length, 6);
  // A running row, an already deleted row and a later completion must not block the rest.
  const now = new Date(until + 10000).toISOString();
  const active = { ...row("active", "a", "ok"), at: now };
  const chosen = { ...row("chosen", "a", "ok"), at: now };
  await addDrill(active);
  await addDrill(chosen);
  await markDrill(active);
  const seen = await drillPage(0, true);
  const [part] = testSelection(seen.records.filter((r) => r.job === "a" && r.result === "ok").map((r) => ({ ...r, pc: "" })));
  await addDrill({ ...chosen, id: "new", at: new Date(part.until + 1).toISOString() });
  await addDrill({ ...chosen, id: "overlap", durationMs: 5000 });
  const selection = { card: "a", result: "ok", ...part, count: 999, revision: seen.revision };
  assert.deepEqual(await clearTests(selection, false), { gone: 2, active: "active" });
  assert.equal((await clearTests(selection, false)).gone, 0);
  assert.deepEqual((await drillPage(0, true)).records.map((r) => r.id).sort(), ["active", "new", "other", "overlap"]);
  assert.equal((await drillPage(0)).records.length, 7);
  const data = await read();
  assert.equal(data.acts[0].by, "tester");
  assert.equal(data.acts[0].text, "테스트 기록 3개 삭제됨");
  assert.deepEqual(data.logs, backup.logs);
  assert.deepEqual(data.jobs, backup.jobs);
  assert.equal(await readFile(join(home, "example.zip"), "utf8"), "fake backup");
});

test("virtual PCs delete only selected test history, keeping backup logs", async () => {
  const load = async (name) => (await import(`../dist/lib/virtual/${name}.js`)).default;
  const [{ logOf, World }, { begin, make, setEnds }, { answer }] = await Promise.all(["world", "run", "answer"].map(load));
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  world.run(() => setEnds("mixed"));
  await make(world, { pcs: 1, cards: 2, runs: 100, files: 3, drills: true, troubles: [] }, () => false);
  const ask = (url, method = "GET", body = {}) => world.run(() => answer({ url, method, body }));
  const pc = world.pcs[0].id, [card, other] = world.run(() => [...world.jobs.ids(pc)]), logs = world.run(() => [...logOf(card)]);
  const page = async (id) => (await ask(`/api/drills/page?pc=${pc}&card=${id}`)).items, before = await page(card), rest = await page(other);
  assert.ok(before.length);
  const wanted = before.filter((r) => r.result === before[0].result);
  assert.equal((await ask(`/api/pc/${pc}/api/drills/selection`, "DELETE", { card, result: before[0].result })).gone, wanted.length);
  assert.deepEqual((await page(card)).map((r) => r.id), before.filter((r) => !wanted.includes(r)).map((r) => r.id));
  await ask(`/api/pc/${pc}/api/drills/selection`, "DELETE", { card, result: "" });
  assert.equal((await page(card)).length, 0);
  assert.deepEqual(await page(other), rest);
  assert.deepEqual(world.run(() => [...logOf(card)]), logs);
});

test("a click while loading waits for all pages, including a changed revision", async () => {
  const require = createRequire(import.meta.url);
  const { deletionPrompt, loadTests } = require("../dist/lib/test-selection.js");
  const records = [{ id: "one" }, { id: "two" }, { id: "three" }];
  const calls = [];
  let version = 1;
  const pending = loadTests(async (from) => {
    calls.push(from);
    if (from) version = 2;
    return { revision: String(version), records: records.slice(from, from + 2), more: !from, waits: [] };
  });
  assert.equal(deletionPrompt(true, false, 0), "wait");
  assert.equal(deletionPrompt(false, false, 0), "삭제 권한 없음");
  const page = await pending;
  assert.deepEqual(calls, [0, 2, 0, 2]);
  assert.deepEqual(page.records, records);
  assert.equal(deletionPrompt(true, true, page.records.length), "confirm");
  assert.equal(deletionPrompt(true, true, 0), "테스트 기록 없음");
  assert.equal(deletionPrompt(false, true, 3), "삭제 권한 없음");
});
