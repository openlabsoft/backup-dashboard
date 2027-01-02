// Run after npm run build. Two servers with made up files and accounts: deleting all of them takes an administrator, at each request.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const BOSS = { name: "tester", password: "throwaway-123" }, HAND = { name: "helper", password: "throwaway-456" };
const names = ["test-20000101-000000.zip", "test-20000102-000000.zip", "test-20000103-000000.zip"];
const said = [];

async function dashboard(root, port) {
  const data = join(root, "settings"), main = join(root, "main"), shelf = join(root, "copies");
  const seed = `
    const { update, addAct, addLog } = (await import(${JSON.stringify(new URL("../dist/lib/store.js", import.meta.url).href)})).default;
    const job = ${JSON.stringify({ id: "sample", name: "sample", type: "folder", source: join(root, "source"), dest: main, stores: [{ id: "one", name: "copy", dest: shelf }] })};
    await update((d) => { d.jobs.push(job); ${JSON.stringify(names)}.forEach((name, i) => addLog(d, job.id, { ok: true, message: name, size: 4, at: new Date(Date.UTC(2000, 0, i + 1)).toISOString(), durationMs: 1 })); addAct(d, job, "백업 파일 복사 완료"); });
    process.exit(0);`;
  await mkdir(join(root, "source"), { recursive: true });
  for (const dir of [main, join(shelf, "sample")]) {
    await mkdir(dir, { recursive: true });
    for (const name of names) await writeFile(join(dir, name), "fake");
  }
  await writeFile(join(main, "backup-dashboard.json"), JSON.stringify({ jobId: "sample", type: "folder", source: join(root, "source"), snapshots: names }));
  const env = { ...process.env, BACKUP_DATA_DIR: data, PORT: String(port), HTTPS_PROXY: "" };
  await new Promise((done) => spawn(process.execPath, ["--input-type=module", "-e", seed], { env, stdio: "inherit" }).on("exit", done));
  const server = spawn(process.execPath, [join(import.meta.dirname, "../dist/server/main.js")], { env });
  for (const out of [server.stdout, server.stderr]) out.on("data", (text) => said.push(String(text)));
  // As it is written, so that nothing tidies up the address.
  const ask = (path, { body, cookie, method = "POST", headers } = {}) => new Promise((done, no) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { "content-type": "application/json", ...(cookie && { cookie }), ...headers } }, (res) => {
      let text = "";
      res.on("data", (part) => { text += part; }).on("end", () => done({ status: res.statusCode, cookie: res.headers["set-cookie"]?.[0].split(";")[0], body: text && JSON.parse(text) }));
    });
    req.on("error", no).end(method === "GET" ? undefined : JSON.stringify(body ?? {}));
  });
  for (let i = 0; i < 200; i++) { try { await ask("/api/login", { method: "GET" }); break; } catch { await wait(50); } }
  const { cookie } = await ask("/api/signup", { body: { ...BOSS, again: BOSS.password } });
  assert.ok(cookie);
  return { ask, cookie, data, main, copies: join(shelf, "sample"), end: () => server.kill() };
}
const zips = async (dir) => (await readdir(dir)).filter((name) => name.endsWith(".zip")).length;

test("deleting all backup files takes an administrator", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "delete-all-")), ends = [];
  t.after(async () => { for (const end of ends) end(); await wait(200); await rm(root, { recursive: true, force: true }); });
  const one = await dashboard(join(root, "one"), 3991);
  ends.push(one.end);
  await one.ask("/api/signup", { body: { ...HAND, again: HAND.password } });
  const { body: members } = await one.ask("/api/members", { cookie: one.cookie, method: "GET" });
  const { id } = members.find(({ name }) => name === HAND.name);
  assert.equal((await one.ask(`/api/members/${id}`, { cookie: one.cookie, method: "PUT", body: { level: "delete" } })).status < 300, true);
  const hand = (await one.ask("/api/login", { body: HAND })).cookie;
  assert.ok(hand);

  const listed = [{ job: "sample", place: "first", names }];
  const tries = async (pc, at, cookie, where, rule = { all: true }, scope = {}) => {
    const body = { ...rule, ids: ["sample"], where, free: true, sums: true, ...scope }, before = await zips(where === "main" ? pc.main : pc.copies);
    const { status, body: preview } = await one.ask(`${at}/api/disks/retention/preview`, { cookie, body });
    assert.equal(status, 200, JSON.stringify(preview));
    const apply = (admin, path = "/api/disks/retention/apply", headers = {}) => one.ask(at + path, { cookie, headers, body: { ...body, token: preview.token, confirmed: true, ...admin } });
    const refused = async (...args) => { const answer = await apply(...args); assert.ok(answer.status >= 400, JSON.stringify(answer)); assert.equal(await zips(where === "main" ? pc.main : pc.copies), before); return answer.body?.error ?? ""; };
    const goes = async (admin) => {
      const answer = await apply(admin);
      assert.equal(answer.status, 200, JSON.stringify(answer));
      let task = answer.body;
      while (!task.over) { await wait(50); task = (await one.ask(`${at}/api/disks/task/${task.id}/sums`, { cookie, method: "GET" })).body; }
      assert.deepEqual([task.failed, task.why], [0, []]);
    };
    return { sums: preview.sums, refused, goes };
  };

  const first = await dashboard(join(root, "two"), 3992);
  ends.push(first.end);
  const { body: { text } } = await one.ask("/api/pcs/invite", { cookie: one.cookie });
  const joined = await first.ask("/api/pcs/join", { cookie: first.cookie, body: { text: text.replaceAll(/http:\/\/[^\s"]+?:3991/g, "http://127.0.0.1:3991") } });
  // Which PCs there are is told over the connection of a page, and kept in the settings.
  let far = "", ready = false;
  for (let i = 0; i < 100 && !ready; i++) {
    far = (JSON.parse(await readFile(join(one.data, "backups.json"), "utf8").catch(() => "{}")).pcs?.list ?? [])[0]?.id ?? "";
    ready = !!far && (await one.ask(`/api/pc/${far}/api/disks/counts`, { cookie: one.cookie, method: "GET" })).status === 200;
    if (!ready) await wait(100);
  }
  t.diagnostic(`joined ${joined.status}, other PC ${far ? "there" : "missing"}`);
  assert.ok(ready);

  for (const [pc, at] of [[one, ""], [first, `/api/pc/${far}`]]) {
    // The age rule takes nobody's password, and keeps the last one.
    await (await tries(pc, at, hand, "copies", { days: 30 })).goes({});
    assert.equal(await zips(pc.copies), 1);
    await (await tries(pc, at, one.cookie, "copies")).goes({ admin: BOSS });
    assert.deepEqual([await zips(pc.main), await zips(pc.copies)], [3, 0]);
    const { sums, refused, goes } = await tries(pc, at, hand, "main", { all: true }, { listed });
    assert.deepEqual([sums.files, sums.kept, sums.stores], [3, 0, 1]);
    assert.match(await refused({}), /필요/);
    assert.match(await refused({ admin: { ...BOSS, password: "throwaway-000" } }), /맞지 않음/);
    assert.match(await refused({ admin: HAND }), /맞지 않음/);
    assert.match(await refused({ admin: {} }), /필요/);
    await refused({}, undefined, { "x-backup-admin": "yes" });
    await refused({}, undefined, { "x-backup-admin": "yes", "x-backup-inside": "guess", "x-backup-level": "admin" });
    for (const path of ["/api/disks/retention/apply/", "/api/Disks/Retention/Apply", "/api/disks/retention/apply/x/..", "/api/disks/retention/x/../apply", "/api/disks/retention/%61pply", "/api/disks/retention//apply", "/api/disks/retention/apply?x=1"]) await refused({}, path);
    await goes({ admin: BOSS });
    assert.deepEqual([await zips(pc.main), await zips(pc.copies)], [0, 0]);
  }
  // Nothing of it is written down.
  for (const pc of [one, first]) for (const file of await readdir(pc.data, { recursive: true, withFileTypes: true })) if (file.isFile()) { const text = await readFile(join(file.parentPath, file.name), "latin1"); for (const { password } of [BOSS, HAND, { password: "throwaway-000" }]) assert.ok(!text.includes(password), file.name); }
  assert.ok(!said.join("").includes("throwaway"));
});
