// After build: node --test scripts/test-history.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

test("offline filtered deletion survives reconnect, older peers and later tests", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-test-history-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = join(root, "hub"), peer = join(root, "peer");
  process.env.BACKUP_DATA_DIR = home;
  const require = createRequire(import.meta.url);
  const { dataDir, read } = require("../dist/lib/store.js");
  const { needs } = require("../dist/lib/login.js");
  const { as } = require("../dist/lib/actor.js");
  const { clearSelection, remoteTests, syncTests, forgetTests } = require("../dist/lib/test-hub.js");
  const { drillPage } = require("../dist/lib/drill-log.js");
  assert.equal(dataDir, home);
  for (const url of ["/api/drills/selection", "/api/drills/until"]) assert.equal(needs("DELETE", url), "delete");
  const pc = "sample", ago = Date.now() - 60000;
  const row = (id, job, result, time = ago) => ({ id, job, result, at: new Date(time).toISOString(), durationMs: 100, steps: [] });
  const entries = [row("bad", "a", "failed"), row("good", "a", "ok"), row("other", "b", "failed")];
  const backup = { jobs: [{ id: "a", drill: { days: 3 } }], state: {}, logs: { a: [{ message: "example.zip" }] } };
  const history = (dir) => join(dir, "history", "drills.jsonl");
  for (const dir of [home, peer]) {
    await mkdir(join(dir, "history"), { recursive: true });
    await writeFile(join(dir, "backups.json"), JSON.stringify({ ...backup, ...(dir === home && { pcs: { list: [{ id: pc }] } }) }));
    await writeFile(history(dir), entries.map((r) => JSON.stringify(r) + "\n").join(""));
    await writeFile(join(dir, "example.zip"), "fake backup");
  }
  let online = true, old = false;
  const peerData = async () => JSON.parse(await readFile(join(peer, "backups.json"), "utf8"));
  const send = async (id, level, method, url, body) => {
    assert.equal(id, pc);
    if (!online) throw new Error("offline");
    if (method === "GET") {
      const gone = old ? [] : (await peerData()).removedTests ?? [];
      return { status: 200, body: { records: entries.filter((r) => !gone.includes(r.id)), more: false, waits: [] } };
    }
    assert.equal(level, "delete");
    assert.equal(url, "/api/drills/until");
    if (old) return { status: 404 };
    // A second process has its own store and can access only the fake peer's records.
    const call = 'require(process.argv[1]).applyCuts(JSON.parse(process.argv[2])).then(r=>console.log(JSON.stringify(r)))';
    const response = execFileSync(process.execPath, ["-e", call, require.resolve("../dist/lib/drill-log.js"), JSON.stringify(body.cuts)], {
      env: { ...process.env, BACKUP_DATA_DIR: peer }, encoding: "utf8",
    });
    return { status: 200, body: JSON.parse(response) };
  };
  const ids = async () => (await remoteTests(pc, 0, send)).records.map((r) => r.id);
  assert.deepEqual(await ids(), ["bad", "good", "other"]);
  online = false;
  assert.deepEqual(await ids(), ["bad", "good", "other"]);
  const local = await drillPage(0, true);
  const answer = await as("tester", () => clearSelection({ card: "a", result: "failed", parts: [
    { pc, count: 1 }, { pc: "", count: 1, revision: local.revision },
  ] }, send));
  assert.equal(answer.gone, 2);
  assert.deepEqual(await ids(), ["good", "other"]);
  assert.equal((await drillPage(0, true)).records.length, 2);
  assert.equal((await drillPage(0)).records.length, 3);
  const data = await read();
  assert.equal(data.acts[0].by, "tester");
  assert.equal(data.acts[0].text, "테스트 기록 2개 삭제됨");
  assert.ok(data.testCuts[0].pending);
  const cutoff = data.testCuts[0].until;
  const more = [row("unseen", "a", "failed", cutoff - 500), row("new", "a", "failed", cutoff + 1000),
    { ...row("running", "a", "failed", cutoff - 1000), durationMs: 2000 }];
  entries.push(...more);
  await appendFile(history(peer), more.map((r) => JSON.stringify(r) + "\n").join(""));
  const original = await readFile(history(peer), "utf8");
  forgetTests(pc);
  online = old = true;
  await syncTests(pc, send);
  assert.equal((await peerData()).removedTests, undefined);
  assert.deepEqual(await ids(), ["good", "other", "new", "running"]);
  old = false;
  await syncTests(pc, send);
  await syncTests(pc, send);
  assert.deepEqual((await peerData()).removedTests.sort(), ["bad", "unseen"]);
  assert.deepEqual(await ids(), ["good", "other", "new", "running"]);
  assert.equal((await read()).testCuts[0].pending, undefined);
  await wait(Math.max(0, cutoff + 1101 - Date.now()));
  online = false;
  await clearSelection({ card: "", result: "", parts: [{ pc, count: 4 }] }, send);
  assert.deepEqual(await ids(), []);
  assert.equal((await drillPage(0, true)).records.length, 2);
  online = true;
  await syncTests(pc, send);
  assert.deepEqual(await ids(), []);
  assert.equal((await peerData()).removedTests.length, entries.length);
  assert.equal(await readFile(history(peer), "utf8"), original);
  for (const dir of [home, peer]) {
    const saved = JSON.parse(await readFile(join(dir, "backups.json"), "utf8"));
    assert.deepEqual(saved.logs, backup.logs);
    assert.deepEqual(saved.jobs, backup.jobs);
    assert.equal(await readFile(join(dir, "example.zip"), "utf8"), "fake backup");
  }
});
