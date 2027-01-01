// Run after build. Only made-up files in folders of its own, and clouds that this test plays itself. A backup that is much smaller than usual: nothing older is deleted until somebody says that it is all right.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(import.meta.dirname, "fake-odd-")), at = (...names) => join(root, ...names);
const FOLDER = "application/vnd.google-apps.folder", sha = (data) => createHash("sha256").update(data).digest("hex");

// ---- Google Drive, by ids, Amazon S3, by names, and an address that takes the notices
const drive = new Map(), bucket = new Map(), notices = [], sessions = new Map();
let made = 0;
const bodyOf = async (req) => { const all = []; for await (const part of req) all.push(part); return Buffer.concat(all); };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), path = decodeURIComponent(url.pathname), q = url.searchParams, body = await bodyOf(req);
  const json = (value, status = 200, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(value)); };
  if (path === "/notice") { notices.push(JSON.parse(body)); return json({}); }
  if (path.endsWith("/token")) return json({ access_token: "made-up", expires_in: 3600 });
  if (path.endsWith("/about")) return json({ storageQuota: {}, user: {} });
  const keep = (meta, data) => { const id = `g${++made}`; drive.set(id, { id, createdTime: new Date().toISOString(), ...meta, ...(data && { size: String(data.length), sha256Checksum: sha(data) }) }); return drive.get(id); };
  if (path.startsWith("/upload/session/")) return json(keep(sessions.get(path), body));
  if (path === "/upload/drive/v3/files" && q.get("uploadType") === "resumable") { const session = `/upload/session/${sessions.size}`; sessions.set(session, JSON.parse(body)); return json({}, 200, { location: here + session }); }
  if (path === "/upload/drive/v3/files") {
    const edge = /boundary=(\S+)/.exec(req.headers["content-type"])[1], [, meta, data] = body.toString("latin1").split(`--${edge}`).map((p) => p.slice(p.indexOf("\r\n\r\n") + 4, -2));
    return json(keep(JSON.parse(Buffer.from(meta, "latin1").toString()), Buffer.from(data, "latin1")));
  }
  if (path === "/drive/v3/files" && req.method === "POST") return json(keep(JSON.parse(body)));
  if (path === "/drive/v3/files") {
    const ask = q.get("q"), parent = /'([^']+)' in parents/.exec(ask)?.[1], tag = /key='([^']+)' and value='([^']+)'/.exec(ask);
    return json({ files: [...drive.values()].filter((f) => !f.trashed && (!parent || f.parents?.[0] === parent) && (!tag || f.appProperties?.[tag[1]] === tag[2])) });
  }
  if (path.startsWith("/drive/v3/files/")) {
    const id = path.split("/").at(-1), one = drive.get(id);
    if (!one) return json({}, 404);
    const under = (id) => { for (const f of [...drive.values()]) if (f.parents?.[0] === id) { drive.delete(f.id); under(f.id); } };
    if (req.method === "DELETE") { drive.delete(id); under(id); return json({}); }
    if (req.method === "PATCH") { const { appProperties, ...more } = JSON.parse(body); Object.assign(one, more, { appProperties: Object.fromEntries(Object.entries({ ...one.appProperties, ...appProperties }).filter(([, v]) => v !== null)) }); }
    return json(one);
  }
  const key = path.split("/").slice(2).join("/"), has = bucket.get(key), send = (status, text = "", headers = {}) => { res.writeHead(status, headers); res.end(text); };
  if (key && req.method === "PUT") {
    const from = req.headers["x-amz-copy-source"], one = from ? bucket.get(decodeURIComponent(from).split("/").slice(2).join("/")) : { data: body, sum: req.headers["x-amz-meta-sha256"] };
    bucket.set(key, one);
    return from ? send(200, `<R><ETag>"${sha(one.data)}"</ETag></R>`) : send(200, "", { etag: `"${sha(one.data)}"` });
  }
  if (key && req.method === "DELETE") { bucket.delete(key); return send(204); }
  if (key) return has ? send(200, req.method === "HEAD" ? "" : has.data, { etag: `"${sha(has.data)}"`, ...(has.sum && { "x-amz-meta-sha256": has.sum }) }) : send(404, "<Error><Code>NoSuchKey</Code></Error>");
  const prefix = q.get("prefix") ?? "";
  send(200, `<R><IsTruncated>false</IsTruncated>${[...bucket].filter(([k]) => k.startsWith(prefix)).sort().map(([k, { data }]) => `<Contents><Key>${k}</Key><Size>${data.length}</Size><ETag>"${sha(data)}"</ETag></Contents>`).join("")}</R>`);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
after(async () => { server.closeAllConnections(); server.close(); await rm(root, { recursive: true, force: true, maxRetries: 5 }); });
const here = `http://127.0.0.1:${server.address().port}`;
Object.assign(process.env, { BACKUP_DATA_DIR: at("data"), BACKUP_QUIET_MS: "0", PORT: "3999", BACKUP_GOOGLE_ENDPOINT: here, BACKUP_S3_ENDPOINT: here });
const far = globalThis.fetch; // the address for uploads is a fixed one: nothing may leave this PC
globalThis.fetch = (to, init) => { const url = new URL(to); return far(url.hostname === "127.0.0.1" ? to : `${here}${url.pathname}${url.search}`, init); };
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);

const MB = 1024 ** 2, google = (id) => ({ clientId: "x.apps.googleusercontent.com", clientSecret: "x", refreshToken: "x", scope: "https://www.googleapis.com/auth/drive", folder: `https://drive.google.com/drive/folders/${id}` });
const s3 = (prefix) => ({ clientId: "", s3: { kind: "wasabi", region: "eu", bucket: "fake", prefix, accessKey: "x", secretKey: "x" }, folder: `fake/${prefix}` });
const card = (id, more) => ({ id, name: id, type: "folder", method: "copy", prefix: id, source: at("source", id), tempDir: at("temp"), address: "", program: "", dest: at("places", id), days: 1, keep: 2, time: "02:00", retryMinutes: 10, enabled: false, ...more });
const all = [
  card("plain"), card("zip", { method: "zip" }), card("empty", { method: "zip" }), card("sync", { method: "sync", gone: "delete" }), card("other"), card("few", { keep: 5 }),
  card("drive-zip", { method: "zip", dest: "", drive: google("top-zip") }), card("drive-folder", { dest: "", drive: { ...google("top-folder"), files: true } }),
  card("drive-sync", { method: "sync", gone: "delete", dest: "", drive: { ...google("top-sync"), files: true } }),
  card("s3-zip", { method: "zip", dest: "", drive: s3("zips") }), card("s3-folder", { dest: "", drive: { ...s3("folders"), files: true } }),
  card("two", { placeId: "one", more: [{ id: "second", dest: at("places", "second") }] }),
];
for (const id of ["top-zip", "top-folder", "top-sync"]) drive.set(id, { id, name: id, parents: ["account"], mimeType: FOLDER, capabilities: { canAddChildren: true } });
for (const { id } of all) await mkdir(at("source", id), { recursive: true });
await mkdir(at("data"));
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, jobs: all, depots: [], notify: { language: "ko", chosen: true, webhook: { on: true, url: `${here}/notice` } } }));
const { JobsController } = require("../dist/server/jobs.controller.js"), controller = new JobsController();
const { read, readHistory, shared } = lib("store"), { start } = lib("engine"), { list } = lib("job-list"), { isOdd, middle } = lib("odd"), { made: kept } = lib("kept-log"), { taken } = lib("run-sums");

let more = 0; // a copy sees no change in a file of the same size and time
const fill = async (id, megabytes) => {
  const dir = at("source", id);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < megabytes; i++) await writeFile(join(dir, `f${i}.bin`), randomBytes(MB + ++more));
};
const back = async (id) => {
  assert.ok(await start(id));
  while (shared.active.has(id)) await wait(30);
  const [last] = await readHistory(id);
  assert.ok(last.ok, last.message);
  await wait(1100); // the names tell the seconds
  return last;
};
const hold = async (id) => (await read()).usual?.[id]?.hold;
const view = async (id) => { for (let i = 0; ; i++) { const card = (await list()).find((j) => j.id === id); if (card.count !== null || i > 50) return card; await wait(50); } }; // the folders are looked at in the background
const there = (id) => readdir(at("places", id)).then((names) => names.filter((n) => /\d{6}(\.zip)?$/.test(n)).sort());
const within = (f, top) => !!f && (f.parents?.[0] === top || within(drive.get(f.parents?.[0]), top));
const inDrive = (top) => [...drive.values()].filter((f) => f.parents?.[0] === top && !f.trashed).map((f) => f.name).sort();
const inBucket = (prefix) => [...new Set([...bucket.keys()].filter((k) => k.startsWith(`${prefix}/`) && !k.includes(".backup-dashboard")).map((k) => k.split("/")[1]))].sort();

test("the rule", () => {
  assert.deepEqual([middle([]), middle([7]), middle([100, 10]), middle([1, 9, 5])], [undefined, 7, 10, 5]);
  assert.deepEqual([isOdd(49 * MB, 100 * MB), isOdd(51 * MB, 100 * MB), isOdd(1000, 9000), isOdd(0, 9000), isOdd(0, 0)], [true, false, false, true, false]);
});

for (const [id, files] of [["plain", () => there("plain")], ["zip", () => there("zip")], ["drive-zip", async () => inDrive("top-zip")], ["drive-folder", async () => inDrive("top-folder")], ["s3-zip", async () => inBucket("zips")], ["s3-folder", async () => inBucket("folders")]]) {
  test(`nothing older is deleted or written over: ${id}`, async () => {
    for (let i = 0; i < 3; i++) { await fill(id, 4); await back(id); }
    const before = await files();
    assert.equal(before.length, 2, "as many as are kept");
    assert.equal(await hold(id), undefined);
    await fill(id, 1);
    await back(id);
    assert.deepEqual((await files()).filter((n) => before.includes(n)), before, "both good ones stay");
    assert.equal((await files()).length, 3);
    const found = await hold(id), card = await view(id);
    assert.ok(found.size < 1.1 * MB && found.usual > 3.9 * MB);
    assert.deepEqual([card.hold, card.over, card.count], [found, true, 3]);
    assert.equal(kept(card, await readHistory(id)).length >= 3 && taken(card, await readHistory(id)).size > 8.9 * MB, true, "all three are counted");
    // It goes on being so, also with a backup of the usual size.
    await fill(id, 4);
    await back(id);
    assert.equal((await files()).length, 4);
    assert.deepEqual(await hold(id), found);
    await assert.rejects(controller.usual(id, { at: "another" }), /이미 확인됨/);
    await controller.usual(id, { at: found.at });
    await assert.rejects(controller.usual(id, { at: found.at }), /이미 확인됨/);
    assert.deepEqual([(await view(id)).hold, (await view(id)).over], [undefined, true]);
    await fill(id, 4);
    await back(id);
    assert.equal((await files()).length, 2, "deleted again");
    assert.equal((await view(id)).over, undefined);
  });
}

test("it is told once, with both sizes", async () => {
  const told = notices.filter((n) => n.backup === "plain" && n.title.includes("평소보다 용량이 크게 줄어듦"));
  assert.equal(told.length, 1);
  assert.match(told[0].text, /이번 용량: 1MB\n평소 용량: 4MB\n오래된 백업 자동 삭제 멈춤/);
  assert.ok((await read()).acts.some((a) => a.job === "plain" && a.text.includes("자동 삭제 멈춤")));
});

test("an empty folder and only one backup before", async () => {
  await fill("empty", 2);
  await back("empty");
  await fill("empty", 0);
  await back("empty");
  assert.ok((await hold("empty")).size < 1000);
});

test("a folder that is kept equal keeps what is gone until it is confirmed", async () => {
  for (const [id, files] of [["sync", async () => (await readdir(at("places", "sync", "동기화"))).length], ["drive-sync", async () => [...drive.values()].filter((f) => f.appProperties?.backupDashboardTree && !f.trashed && within(f, "top-sync")).length]]) {
    await fill(id, 4);
    await back(id);
    await fill(id, 1);
    await back(id);
    assert.equal(await files(), 4, `${id}: the three that are gone are still there`);
    await controller.usual(id, { at: (await hold(id)).at });
    await writeFile(at("source", id, "f0.bin"), randomBytes(MB + ++more));
    await back(id);
    assert.equal(await files(), 1, id);
    assert.equal(await hold(id), undefined);
  }
});

test("other settings begin anew, and a smaller backup after a confirmed one is usual", async () => {
  await fill("other", 4);
  await back("other");
  await fill("other", 1);
  const { update } = lib("store");
  await update((d) => { d.jobs.find((j) => j.id === "other").skip = ["nothing"]; });
  await back("other");
  assert.equal(await hold("other"), undefined);
  await fill("few", 4);
  await back("few");
  await fill("few", 1);
  await back("few");
  await controller.usual("few", { at: (await hold("few")).at });
  await fill("few", 1);
  await back("few");
  assert.equal(await hold("few"), undefined);
  await fill("few", 0);
  await back("few");
  assert.ok(await hold("few"), "but not one that is smaller again");
});

test("with two places neither deletes", async () => {
  for (let i = 0; i < 3; i++) { await fill("two", 4); await back("two"); }
  await fill("two", 1);
  await back("two");
  assert.deepEqual([(await there("two")).length, (await there("second")).length], [3, 3]);
  assert.ok(existsSync(at("places", "second")));
});

test("room is reckoned for backups of the usual size", async () => {
  let rooms;
  for (let i = 0; i < 30 && !rooms?.one?.need; i++) { rooms = (await view("two")).rooms; await wait(100); }
  assert.ok(rooms.one.need >= 3 * 4 * MB);
});
