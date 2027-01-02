// Run after build with node --test scripts/explore-put.test.mjs. Only made-up files, in one new folder and in a Google Drive that this test plays itself.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";

const FOLDER = "application/vnd.google-apps.folder", PART = 2304 * 1024, top = parse(import.meta.dirname).root, AT = Date.parse("2026-05-04T03:02:01Z");
const sha = (data) => createHash("sha256").update(data).digest("hex"), hold = (ms) => new Promise((done) => setTimeout(done, ms));

// ---- Google Drive ----
const drive = new Map(), sessions = new Map(), asked = [];
let nth = 0, breaks = 0, slow = 0; // breaks: answers that fail in the middle of a file, where only a part of it was kept
const put = (id, parent, name, more = {}) => drive.set(id, { id, name, parents: [parent], mimeType: "text/plain", modifiedTime: "2026-12-30T10:00:00Z", size: "3", ...more });
const dir = (id, parent, name, more = {}) => put(id, parent, name, { mimeType: FOLDER, size: undefined, ...more });
const body = (req) => new Promise((done) => { const all = []; req.on("data", (d) => all.push(d)).on("end", () => done(Buffer.concat(all))); });
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), at = decodeURIComponent(url.pathname), q = url.searchParams, data = await body(req);
  const json = (value, status = 200, head = {}) => { res.writeHead(status, { "content-type": "application/json", ...head }); res.end(JSON.stringify(value)); };
  asked.push(`${req.method} ${at}`);
  if (at.endsWith("/token")) return json({ access_token: "made-up", expires_in: 3600 });
  if (at.endsWith("/about")) return json({ storageQuota: { limit: "100000000", usage: "400" }, user: { emailAddress: "somebody@example.com" } });
  if (at.startsWith("/session/")) {
    const one = sessions.get(at.slice(9)), range = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(req.headers["content-range"] ?? "");
    if (!one) return json({}, 404);
    if (req.method === "DELETE") { sessions.delete(at.slice(9)); return json({}, 499); }
    if (range[1] !== undefined) {
      if (slow) await hold(slow);
      assert.equal(Number(range[1]), one.data.length);
      assert.equal(data.length, Number(range[2]) - Number(range[1]) + 1);
      assert.ok(Number(range[2]) + 1 === Number(range[3]) || data.length % (256 * 1024) === 0);
      if (breaks && one.data.length) { breaks--; one.data = Buffer.concat([one.data, data.subarray(0, 512 * 1024)]); return json({}, 503); }
      one.data = Buffer.concat([one.data, data]);
    }
    if (one.data.length < Number(range[3])) { res.writeHead(308, one.data.length ? { range: `bytes=0-${one.data.length - 1}` } : {}); return res.end(); }
    const id = one.id ?? `new${++nth}`;
    drive.set(id, { ...drive.get(id), id, ...(one.meta.name && { name: one.meta.name, parents: one.meta.parents }), mimeType: "text/plain", modifiedTime: one.meta.modifiedTime, size: String(one.data.length), sha256Checksum: sha(one.data) });
    return json({ id, ...(nth % 2 && { sha256Checksum: sha(one.data) }) });
  }
  if (at.startsWith("/upload/drive/v3/files")) {
    const id = at.split("/")[5];
    assert.equal(req.method, id ? "PATCH" : "POST");
    if (q.get("uploadType") === "multipart") { const meta = JSON.parse(/\r\n\r\n(\{.*\})\r\n/.exec(data.toString())[1]), its = id ?? `new${++nth}`; drive.set(its, { ...drive.get(its), id: its, ...(!id && meta), mimeType: "text/plain", size: "0", sha256Checksum: sha("") }); return json({ id: its, sha256Checksum: sha("") }); }
    const key = String(sessions.size + 1);
    sessions.set(key, { id, meta: JSON.parse(data), data: Buffer.alloc(0) });
    return json({}, 200, { location: `http://${req.headers.host}/session/${key}` });
  }
  if (at === "/drive/v3/files" && req.method === "POST") { const { name, parents: [parent] } = JSON.parse(data), id = `made${++nth}`; dir(id, parent, name); return json({ id }); }
  if (at === "/drive/v3/drives") return json({ drives: [] });
  if (at === "/drive/v3/files/root") return json({ id: "account", name: "My Drive", mimeType: FOLDER });
  if (at === "/drive/v3/files") { const within = /'([^']+)' in parents/.exec(q.get("q"))?.[1], parent = within === "root" ? "account" : within; return json({ files: [...drive.values()].filter((f) => parent && f.parents?.[0] === parent) }); }
  if (at.startsWith("/drive/v3/files/")) { const id = at.split("/").at(-1), one = drive.get(id); if (q.get("fields")?.startsWith("capabilities")) return json({ capabilities: { canAddChildren: id !== "given" } }); if (req.method === "DELETE") { drive.delete(id); return json({}, 204); } return one ? json(one) : json({}, 404); }
  json({}, 404);
});

test("files from outside of the browser go into folders outside of the stores, whole or not at all", async (t) => {
  const root = await realpath(await mkdtemp(join(top, "fake-put-")));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); return rm(root, { recursive: true, force: true, maxRetries: 5 }); });
  Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3997", BACKUP_GOOGLE_ENDPOINT: `http://127.0.0.1:${server.address().port}`, BACKUP_PUT_IDLE_MS: "4000" });
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js"), at = (...parts) => join(root, ...parts);
  const google = (id) => ({ clientId: "x.apps.googleusercontent.com", clientSecret: "x", refreshToken: "x", scope: "https://www.googleapis.com/auth/drive", folder: `https://drive.google.com/drive/folders/${id}` });
  for (const one of ["data", "one", "source", "temp", "a/deep", "a/store"]) await mkdir(at(one), { recursive: true });
  await writeFile(at("a", "x.txt"), "old");
  await symlink(at("source"), at("a", "link"), "junction");
  dir("top", "account", "Backups"); dir("plainly", "account", "Plain"); put("old", "plainly", "x.txt"); put("sheet", "plainly", "sheet", { mimeType: "application/vnd.google-apps.spreadsheet", size: undefined });
  put("twin1", "plainly", "twin"); put("twin2", "plainly", "twin"); dir("given", "account", "Given"); dir("gone", "account", "Gone", { appProperties: { backupDashboard: "card" } });
  await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, state: {}, logs: {}, jobs: [{ id: "card", name: "Sample", source: at("source"), dest: at("one"), tempDir: at("temp"), type: "folder", method: "zip", keep: 2, enabled: false }], depots: [{ id: "gd", name: "Drive", dest: "", drive: google("top") }, { id: "in", name: "In", dest: at("a", "store"), copy: true }] }));
  const { checkPut, beginPut, partPut, endPut, settlePuts } = lib("explore-put"), { roots, listOf, stale } = lib("explore"), { needs } = lib("login"), { read } = lib("store");
  for (const one of ["check", "begin", "part", "end"]) assert.equal(needs("POST", `/api/explore/free/put/${one}`), "admin");

  const wish = (to, dirs, files) => ({ to, dirs: ["", ...dirs], files: files.map(([d, name, data]) => [d, name, data.length, AT]) });
  const sendOne = async (id, n, data, until = data.length) => {
    for (let from = 0; ;) {
      let now = await partPut({ id, n, at: from, data: data.subarray(from, from + PART).toString("base64") });
      while (now.busy) now = await partPut({ id, n });
      if (now.now || now.has >= until) return now;
      from = now.has;
    }
  };
  const run = async (to, dirs, files, over = false) => {
    const { id } = await beginPut({ ...wish(to, dirs, files), over }), all = await Promise.all(files.map(([, , data], n) => sendOne(id, n, data))), { done, replaced, skipped, folders, whys } = await endPut({ id });
    return { states: all.map((one) => one.now), whys: [...all.flatMap((one) => one.why ?? []), ...whys], count: [done, replaced, skipped, folders] };
  };
  const big = randomBytes(PART * 9 + 12345), small = Buffer.from("new"), none = Buffer.alloc(0), names = (where) => readdirSync(at(where)).sort();

  await t.test("on a disk", async () => {
    const files = [[0, "x.txt", small], [1, "한글 이름.bin", big], [2, "empty", none], [3, "y.txt", small]], dirs = ["new", "new/er", "deep", "new/er/nothing"];
    assert.deepEqual(await checkPut(wish(at("a"), dirs, files)), { goal: { no: "", title: "a", free: (await checkPut(wish(at("a"), ["q"], []))).goal.free }, there: [0], no: [] });
    assert.deepEqual(await run(at("a"), dirs, files), { states: ["skipped", "done", "done", "done"], whys: [], count: [3, 0, 1, 4] });
    assert.equal(sha(readFileSync(at("a", "new", "한글 이름.bin"))), sha(big));
    assert.equal(Math.round(statSync(at("a", "new", "한글 이름.bin")).mtimeMs / 1000), AT / 1000);
    assert.deepEqual([readFileSync(at("a", "x.txt"), "utf8"), statSync(at("a", "new", "er", "empty")).size, names("a/new/er"), names("a")], ["old", 0, ["empty", "nothing"], ["deep", "link", "new", "store", "x.txt"]]);
    assert.deepEqual((await run(at("a"), [], [[0, "x.txt", small]], true)).states, ["replaced"]);
    assert.equal(readFileSync(at("a", "x.txt"), "utf8"), "new");
    assert.match((await read()).activity?.[0]?.text ?? JSON.stringify(await read()), /끌어다 넣기/);
  });
  await t.test("not into what is kept apart, also below the folder that is open", async () => {
    for (const to of ["one", "source", "temp", "data", "a/store"].map((one) => at(one)).concat(at("a", "link"))) {
      assert.ok((await checkPut(wish(to, [], [[0, "q", small]]))).goal.no, to);
      await assert.rejects(beginPut(wish(to, [], [[0, "q", small]])), /./, to);
    }
    const files = [[1, "q", small], [2, "q", small], [3, "q", small], [0, "deep", small], [0, "a:b", small]], dirs = ["store", "link", "x.txt"];
    assert.deepEqual((await checkPut(wish(at("a"), dirs, files))).no.map(([n]) => n).sort(), process.platform === "win32" ? [0, 1, 2, 3, 4] : [0, 1, 2, 3]);
    const { states } = await run(at("a"), dirs, files, true);
    assert.deepEqual(states.slice(0, 4), ["failed", "failed", "failed", "failed"]);
    assert.deepEqual([names("a/store"), names("source"), names("a").length], [[], [], 5]);
    for (const bad of [["../out"], ["x/y"], ["..", "../z"]]) { const wrong = wish(at("a"), bad, [[1, "q", small]]); await beginPut(wrong).then(async ({ id }) => { assert.equal((await sendOne(id, 0, small)).now, "failed"); await endPut({ id }); }, () => {}); }
    assert.ok(!existsSync(at("out")) && !existsSync(at("z")));
  });
  await t.test("nothing half is left after a stop, a page that is gone, or a stop of the program", async () => {
    const half = async () => { const { id } = await beginPut(wish(at("a", "deep"), [], [[0, "half.bin", big]])); await sendOne(id, 0, big, PART * 2); assert.equal(names("a/deep").length, 2); return id; };
    await endPut({ id: await half(), stop: true });
    assert.deepEqual(names("a/deep"), ["y.txt"]);
    await half();
    await hold(4800);
    assert.deepEqual([names("a/deep"), names("data/explorer-puts")], [["y.txt"], []]);
    const work = at("a", "deep", ".receiving-6f9619ff-8b86-4d01-b42d-00cf4fc964ff-0");
    await writeFile(work, "half");
    await writeFile(at("data", "explorer-puts", "6f9619ff-8b86-4d01-b42d-00cf4fc964ff.txt"), `${work}\n${at("a", "x.txt")}\n`);
    await settlePuts();
    assert.deepEqual([names("a/deep"), existsSync(at("a", "x.txt")), names("data/explorer-puts")], [["y.txt"], true, []]);
  });
  await t.test("in Google Drive, also at its top", async () => {
    let mail;
    for (let i = 0; i < 40 && !mail; i++) { stale(); mail = (await roots(true)).drives.find((d) => d.cloud && !d.no)?.path; if (!mail) await hold(100); }
    const plain = `${mail}|plainly`, children = (id) => [...drive.values()].filter((one) => one.parents?.[0] === id).map((one) => one.name).sort();
    breaks = 2;
    const before = children("account");
    assert.deepEqual(await run(mail, ["New", "New/In"], [[0, "big.bin", big], [1, "a.txt", small], [1, "b.txt", small], [2, "empty", none]]), { states: ["done", "done", "done", "done"], whys: [], count: [4, 0, 0, 2] });
    assert.deepEqual(children("account"), [...before, "New", "big.bin"].sort());
    const made = [...drive.values()].find((one) => one.name === "big.bin"), fresh = [...drive.values()].filter((one) => one.name === "New");
    assert.deepEqual([made.sha256Checksum, Date.parse(made.modifiedTime), fresh.length, children(fresh[0].id), breaks], [sha(big), AT, 1, ["In", "a.txt", "b.txt"], 0]);
    assert.ok((await listOf({ path: mail }, true)).entries.some((one) => one.name === "big.bin"));
    // The same name.
    assert.deepEqual((await checkPut(wish(plain, [], [[0, "X.txt", small], [0, "z", small]]))).there, [0]);
    assert.deepEqual((await run(plain, [], [[0, "x.txt", small]])).count, [0, 0, 1, 0]);
    assert.deepEqual((await run(plain, [], [[0, "x.txt", small], [0, "sheet", small], [0, "twin", small]], true)).states, ["replaced", "failed", "failed"]);
    assert.deepEqual([drive.get("old").sha256Checksum, drive.get("old").name, children("plainly").length], [sha(small), "x.txt", 4]);
    // Never into a store, a backup or what others only show, whichever way.
    for (const to of ["cloud:gd", `${mail}|top`, `${mail}|gone`, `${mail}|given`, `${mail}|~shared`]) await assert.rejects(checkPut(wish(to, [], [[0, "q", small]])), /./, to);
    assert.deepEqual((await run(mail, ["Backups", "Gone"], [[1, "q", small], [2, "q", small]])).states, ["failed", "failed"]);
    assert.deepEqual([children("top"), children("gone")], [[], []]);
    // A stop in the middle of it.
    slow = 300;
    const { id } = await beginPut(wish(plain, [], [[0, "half.bin", big]]));
    await sendOne(id, 0, big, PART * 5);
    await endPut({ id, stop: true });
    slow = 0;
    assert.ok(!children("plainly").includes("half.bin"));
    assert.ok(!asked.some((one) => one.startsWith("DELETE /drive")), "nothing of the account is ever deleted");
  });
});
