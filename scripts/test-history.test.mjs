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
  const { drillPage } = require("../dist/lib/drill-log.js");
  assert.equal(dataDir, home);
  for (const url of ["/api/drills/selection", "/api/pc/peer/api/drills"]) assert.equal(needs("DELETE", url), "delete");
  const pcs = ["away", "old", "error", "peer"];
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
    records.set(id, records.get(id).filter((r) => r.job !== body.card || r.result !== body.result));
    return { status: 200, body: { gone: 1 } };
  };
  const snapshot = (pc) => remoteTests(pc, 0, send);
  const parts = [];
  for (const pc of pcs) parts.push({ pc, revision: (await snapshot(pc)).revision, count: 1 });
  parts.push({ pc: "", revision: (await drillPage(0, true)).revision, count: 1 });
  away = true;
  assert.deepEqual((await snapshot("away")).records, entries);
  const answer = await as("tester", () => clearSelection({ card: "a", result: "failed", parts }, send));
  assert.deepEqual(answer, { gone: 2, failed: [
    { pc: "away", reason: "연결 안 됨" }, { pc: "old", reason: "버전업 필요" }, { pc: "error", reason: "삭제 권한 없음" },
  ] });
  assert.deepEqual(requests.map(({ id }) => id), ["error", "peer"]);
  assert.ok(requests.every((r) => r.level === "delete" && r.method === "DELETE" && r.url === "/api/drills" && r.body.revision === r.id));
  assert.deepEqual((await snapshot("peer")).records, entries.slice(1));
  assert.equal((await drillPage(0, true)).records.length, 2);
  assert.equal((await drillPage(0)).records.length, 3);
  assert.deepEqual((await snapshot("away")).records, entries);
  away = false;
  for (const pc of ["away", "old", "error"]) assert.deepEqual((await snapshot(pc)).records, entries);
  assert.equal(requests.length, 2);
  const data = await read();
  assert.equal(data.acts[0].by, "tester");
  assert.equal(data.acts[0].text, "테스트 기록 2개 삭제됨");
  assert.deepEqual(data.logs, backup.logs);
  assert.deepEqual(data.jobs, backup.jobs);
  assert.equal(await readFile(join(home, "example.zip"), "utf8"), "fake backup");
});
