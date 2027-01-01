// Run after build with node --test scripts/weekly.test.mjs. Two dashboards of its own with made-up records, and an address that takes the notices: nothing leaves this PC.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const require = createRequire(import.meta.url);
const { dueAt, nextDue, weeklyOf, weeklyWords } = require("../dist/lib/weekly.js");
const at = (...of) => new Date(...of).getTime(), its = { on: true, day: 1, time: "09:00" }, same = (text) => text;

test("when it is due", () => {
  // 2027-01-04 is a Monday
  assert.equal(dueAt(at(2027, 0, 4, 9, 0), its), at(2027, 0, 4, 9, 0));
  assert.equal(dueAt(at(2027, 0, 4, 8, 59), its), at(2026, 11, 28, 9, 0));
  assert.equal(nextDue(at(2027, 0, 4, 8, 59), its), at(2027, 0, 4, 9, 0));
  assert.equal(nextDue(at(2027, 0, 4, 9, 0), its), at(2027, 0, 11, 9, 0));
  for (let day = 0; day < 7; day++) for (let n = 0; n < 7; n++) {
    const now = at(2027, 1, 24 + n, 12), due = dueAt(now, { ...its, day }), next = nextDue(now, { ...its, day });
    assert.ok(due <= now && next > now && new Date(due).getDay() === day && new Date(next).getDay() === day && Math.round((next - due) / 864e5) === 7);
  }
});

const entry = (when, ok, more = {}) => ({ at: new Date(when).toISOString(), ok, message: "made-up", durationMs: 1, ...more });
const space = (name, free, pc = "") => ({ key: name, name, pc, free, total: 1000 * 1024 ** 3, short: 0, more: 0, cloud: false, told: false, by: [] });

test("what is told in it", () => {
  const due = at(2027, 0, 4, 9), log = [entry(at(2027, 0, 4, 0, 1), false), entry(at(2027, 0, 3, 23, 59), true), entry(at(2026, 11, 28), false), entry(at(2026, 11, 30), false, { cancelled: true }), entry(at(2026, 11, 27, 23, 59), false)];
  const w = weeklyOf(due, [{ name: "A", pc: "", log }, { name: "B", pc: "", log: [entry(at(2027, 0, 1), true)] }], [space("D:", 120 * 1024 ** 3), space("cloud", null)], []);
  assert.deepEqual([w.ok, w.bad, w.failed.map((f) => f.name), w.spaces.length], [2, 1, ["A"], 1]);
  const words = weeklyWords(w, same, "ko", "PC");
  assert.match(words.long, /^🔴 성공 2, 실패 1\n백업 주간 요약\u200212월 28일 \(월\) ~ 1월 3일 \(일\)\u2002PC\n\n\[실패한 백업\]\n- A\n\n\[남은 용량\]\n- D: 120GB \/ 1,000GB$/);
  assert.equal(words.ok, false);
  // Kakao takes 200 letters: the room left is in it, however many failed.
  const many = weeklyOf(due, Array.from({ length: 40 }, (_, i) => ({ name: `Backup card number ${i}`, pc: "WORKSTATION", log })), [space("D:", 5, "WORKSTATION")], ["LAPTOP"]);
  const { short, long } = weeklyWords(many, same, "ko");
  assert.ok(short.length <= 200 && /실패한 백업: Backup card number 0 \(WORKSTATION\).* \+\d+\n/.test(short) && short.includes("남은 용량: "), short);
  assert.ok(long.includes("- LAPTOP") && long.includes("number 39"));
  const calm = weeklyWords(weeklyOf(due, [], [], []), same, "ko");
  assert.ok(calm.ok && calm.long.startsWith("⚪ 백업 없음"));
  assert.ok(!weeklyWords(weeklyOf(due, [], [], ["LAPTOP"]), same, "ko").ok);
});

test("one message for two PCs, once, also when the PC was off at its time", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "fake-weekly-")), notices = [], running = [];
  const hook = createServer(async (req, res) => { let all = ""; for await (const part of req) all += part; notices.push(JSON.parse(all)); res.end(); });
  await new Promise((done) => hook.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${hook.address().port}/notice`;
  const stop = async (pc) => { pc.child.kill(); await pc.over; };
  t.after(async () => { await Promise.all(running.map(stop)); hook.closeAllConnections(); hook.close(); await rm(root, { recursive: true, force: true, maxRetries: 5 }); });
  const file = (pc) => join(pc.dir, "backups.json"), data = async (pc) => JSON.parse(await readFile(file(pc), "utf8"));
  const begin = async (pc) => {
    pc.child = spawn(process.execPath, ["dist/server/main.js"], { cwd: join(import.meta.dirname, ".."), stdio: "ignore", env: { ...process.env, BACKUP_DATA_DIR: pc.dir, PORT: String(pc.port), BACKUP_REPORT_WAIT_MS: "4000", BACKUP_REPORT_WARM_MS: "100", BACKUP_TICK_MS: "500", BACKUP_NOTIFY_WAITS: "50" } });
    pc.over = new Promise((done) => pc.child.once("exit", done));
    running.push(pc);
    for (let i = 0; i < 80; i++) { try { await fetch(`http://localhost:${pc.port}/`); return; } catch { await wait(100); } }
    throw new Error("not started");
  };
  const ask = async (pc, method, path, body) => {
    const r = await fetch(`http://localhost:${pc.port}${path}`, { method, headers: { ...(body && { "content-type": "application/json" }), ...(pc.cookie && { cookie: pc.cookie }) }, body: body && JSON.stringify(body) });
    pc.cookie = r.headers.getSetCookie()[0]?.split(";")[0] ?? pc.cookie;
    const said = await r.text();
    assert.ok(r.ok, `${path}: ${said}`);
    return said && JSON.parse(said);
  };
  const until = async (what, good) => { for (let i = 0; i < 150; i++) { if (await good()) return; await wait(100); } assert.fail(what); };
  const make = async (name, port, runs) => {
    const pc = { dir: join(root, name), port }, source = join(root, `${name}-source`), dest = join(root, `${name}-dest`);
    for (const dir of [join(pc.dir, "history"), source, dest]) await mkdir(dir, { recursive: true });
    const job = { id: name, name: `${name} card`, type: "folder", method: "zip", source, dest, keep: 3, days: 1, time: "03:00", enabled: false, createdAt: "2026-01-01T00:00:00Z" };
    await writeFile(file(pc), JSON.stringify({ jobs: [job], state: {}, notify: { language: "ko", chosen: true, webhook: { on: false, url } } }));
    const noon = (ago) => new Date(new Date().setHours(12, 0, 0, 0) - ago * 864e5);
    await writeFile(join(pc.dir, "history", `${name}.jsonl`), runs.map(([ago, ok]) => `${JSON.stringify(entry(noon(ago), ok))}\n`).join(""));
    await begin(pc);
    await ask(pc, "POST", "/api/signup", { name: "TEST", password: "made-up-12", again: "made-up-12" });
    return pc;
  };
  const port = 20000 + Math.floor(Math.random() * 20000);
  const a = await make("one", port, [[9, false], [3, true], [2, true]]), b = await make("two", port + 1, [[4, false], [2, true]]);
  const { text } = await ask(a, "POST", "/api/pcs/invite", {});
  await ask(b, "POST", "/api/pcs/join", { text });
  await ask(a, "PUT", "/api/weekly", { on: true, ways: ["webhook"], day: new Date().getDay(), time: "00:00" });
  const first = (await data(a)).notify.weekly;
  assert.equal(first.last, new Date().setHours(0, 0, 0, 0), "nothing is sent for a time that has passed when it is switched on");
  for (const wrong of [{ day: 7 }, { day: "1" }, { time: "9" }, { ways: ["post"] }]) await assert.rejects(ask(a, "PUT", "/api/weekly", wrong));
  await wait(6000);
  assert.equal(notices.length, 0);

  // Off over two of its times.
  await stop(a);
  const kept = await data(a);
  kept.notify.weekly.last = new Date(new Date().setHours(0, 0, 0, 0) - 15 * 864e5).getTime();
  await writeFile(file(a), JSON.stringify(kept));
  await begin(a);
  await until("nothing came", () => notices.length);
  const [{ title, text: said, ok }] = notices;
  assert.ok(title.startsWith("🔴 성공 3, 실패 1"), title);
  assert.ok(said.includes(`- two card (${hostname()})`) && !said.includes("one card") && said.includes("[남은 용량]") && !ok, said);
  await wait(3000);
  await stop(a);
  const again = await data(a);
  again.notify.daily = { on: true, time: "00:00", ways: ["webhook"], last: "2026-01-01" };
  await writeFile(file(a), JSON.stringify(again));
  await begin(a);
  await wait(8000);
  assert.deepEqual(notices.slice(1).map((n) => n.title.includes("백업 일일 보고서")), [true], "the weekly one only once, and the daily one comes as before");

  // The other one is off: its records are missing, and that is told.
  await stop(b);
  await until("still there", async () => { await ask(a, "POST", "/api/weekly/send", {}); return /기록을 못 읽은 PC/.test(notices.at(-1).text); });
  assert.ok(!(await data(b)).notify.weekly, "the other PC sends none of its own");
});
