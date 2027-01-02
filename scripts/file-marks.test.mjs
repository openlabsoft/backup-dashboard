// Run after build. Only made-up files in folders of its own, and clouds that this test plays itself. A note and a lock on one backup file: a locked one is never deleted and not counted, and both stay with the file.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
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
  card("plain"), card("zip", { method: "zip" }), card("sync", { method: "sync", gone: "delete" }),
  card("drive-zip", { method: "zip", dest: "", drive: google("top-zip") }), card("drive-folder", { dest: "", drive: { ...google("top-folder"), files: true } }),
  card("s3-zip", { method: "zip", dest: "", drive: s3("zips") }), card("s3-folder", { dest: "", drive: { ...s3("folders"), files: true } }),
  card("two", { method: "zip", placeId: "one", more: [{ id: "second", dest: at("places", "second") }] }),
  card("moves", { method: "zip", keep: 20, stores: [{ id: "shelf", name: "Shelf", dest: at("shelf") }, { id: "box", name: "Box", dest: at("box") }] }),
];
for (const id of ["top-zip", "top-folder"]) drive.set(id, { id, name: id, parents: ["account"], mimeType: FOLDER, capabilities: { canAddChildren: true } });
for (const { id } of all) await mkdir(at("source", id), { recursive: true });
for (const name of ["data", "shelf", "box", "far"]) await mkdir(at(name));
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, jobs: all, depots: [{ id: "far", name: "Far", dest: at("far"), copy: true }], notify: { language: "ko", chosen: true, webhook: { on: true, url: `${here}/notice` } } }));
require("../dist/server/jobs.controller.js"); // everything in the order of the program
const { read, readHistory, shared, update } = lib("store"), { start } = lib("engine"), { markFile } = lib("mark-file"), { fileOf } = lib("steps"), { LOCKED, KEEPS, NOTE_MOST } = lib("mark-words");
const { drop, dropAt, taskView } = lib("disks"), { carry } = lib("disk-moves"), { copyFiles, copyView } = lib("copies"), { ship, shipView } = lib("ship"), { view } = lib("disk-view"), { cardEggs } = lib("recent-eggs");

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
const there = (id) => readdir(at("places", id)).then((names) => names.filter((n) => /\d{6}(\.zip)?$/.test(n)).sort());
const inDrive = (top) => [...drive.values()].filter((f) => f.parents?.[0] === top && !f.trashed).map((f) => f.name).sort();
const inBucket = (prefix) => [...new Set([...bucket.keys()].filter((k) => k.startsWith(`${prefix}/`) && !k.includes(".backup-dashboard")).map((k) => k.split("/")[1]))].sort();

const seenAs = async (job) => (await view()).kept.filter((f) => f.job === job).map(({ place, name, note, lock }) => ({ place, name, ...(note && { note }), ...(lock && { lock }) }));
const marks = async () => (await read()).marks ?? [];
const over = async (task) => { while (!taskView(task.id).over) await wait(20); return taskView(task.id).rows[0]; };
const settled = async (id, of = copyView) => { for (let i = 0; i < 500; i++) { const its = of(id); if (its?.ended) { await shared.queue; return its.ended; } await wait(20); } throw new Error("never ended"); };

for (const [id, files] of [["plain", () => there("plain")], ["zip", () => there("zip")], ["drive-zip", async () => inDrive("top-zip")], ["drive-folder", async () => inDrive("top-folder")], ["s3-zip", async () => inBucket("zips")], ["s3-folder", async () => inBucket("folders")]]) {
  test(`a locked file stays, and is not counted: ${id}`, async () => {
    for (let i = 0; i < 2; i++) { await fill(id, 1); await back(id); }
    const [oldest] = await files();
    assert.deepEqual(await markFile({ id, place: "first", name: oldest, note: " 출시  전 ", lock: true }), { note: "출시 전", lock: true });
    const made = [];
    for (let i = 0; i < 3; i++) { await fill(id, 1); made.push(fileOf((await back(id)).message)); }
    const now = await files();
    assert.equal(now.length, 3, "two and the locked one");
    assert.ok(now.includes(oldest));
    for (const name of made.slice(1)) assert.ok(now.includes(name), "the new ones are not pushed out");
    await assert.rejects(dropAt(id, "first", oldest, false), new RegExp(LOCKED.slice(0, 10)));
    assert.ok((await files()).includes(oldest));
    // Without the lock it goes with the next backup, and what was known of it too.
    await markFile({ id, place: "first", name: oldest, lock: false });
    assert.equal((await marks()).find((m) => m.job === id).note, "출시 전", "the note stays");
    await fill(id, 1); await back(id);
    assert.equal((await files()).length, 2);
    assert.ok(!(await files()).includes(oldest));
    assert.deepEqual((await marks()).filter((m) => m.job === id), []);
  });
}

test("the lock is for the file at the one place", async () => {
  for (let i = 0; i < 2; i++) { await fill("two", 1); await back("two"); }
  const [oldest] = await there("two");
  await markFile({ id: "two", place: "one", name: oldest, lock: true });
  for (let i = 0; i < 2; i++) { await fill("two", 1); await back("two"); }
  assert.equal((await there("two")).length, 3);
  assert.equal((await there("second")).length, 2);
  assert.ok(!(await there("second")).includes(oldest));
  const { lyingOf } = lib("lying"), { list } = lib("job-list"), job = (await list()).find((j) => j.id === "two"), lines = lyingOf(job, (await cardEggs(new Set(["two"]))).get("two").eggs, { count: 10 });
  assert.deepEqual(lines.filter((l) => l.id).map((l) => [l.id, l.total, l.locked]), [["one", 3, 1], ["second", 2, undefined]]);
});

test("what cannot be marked", async () => {
  await fill("sync", 1); await back("sync");
  const [name] = await there("two");
  await assert.rejects(markFile({ id: "two", place: "one", name: "Nothing-20200101-000000.zip", lock: true }), /없는 백업 파일/);
  await assert.rejects(markFile({ id: "none", place: "one", name, lock: true }), /없는 백업/);
  await assert.rejects(markFile({ id: "sync", place: "first", name: "x", lock: true }), /동기화/);
  await assert.rejects(markFile({ id: "two", place: "one", name, note: "가".repeat(NOTE_MOST + 1) }), /60자까지/);
  await assert.rejects(markFile({ id: "two", place: "one", name, lock: "yes" }), /올바르지/);
});

test("a move takes both along, a copy the note", async () => {
  const id = "moves", names = [];
  for (let i = 0; i < 4; i++) { await fill(id, 1); await back(id); }
  names.push(...await there(id));
  const [one, two, three] = names, shelf = "store shelf moves", box = "store box moves", of = async (name) => (await seenAs(id)).filter((f) => f.name === name).sort((a, b) => (a.place < b.place ? -1 : 1));
  await markFile({ id, place: "first", name: one, note: "출시 전", lock: true });
  await markFile({ id, place: "first", name: two, note: "시험", lock: true });
  await carry(id, { name: one, store: "shelf", from: "first" }, true);
  assert.ok((await settled(id)).good);
  assert.deepEqual(await of(one), [{ place: shelf, name: one, note: "출시 전", lock: true }]);
  await carry(id, { name: two, store: "shelf", from: "first" }, false);
  assert.ok((await settled(id)).good);
  assert.deepEqual(await of(two), [{ place: "first", name: two, note: "시험", lock: true }, { place: shelf, name: two, note: "시험" }]);
  await copyFiles(id, [three], "box");
  assert.ok((await settled(id)).good);
  await markFile({ id, place: box, name: three, note: "다른 것" });
  assert.deepEqual(await of(three), [{ place: "first", name: three }, { place: box, name: three, note: "다른 것" }], "never by the name alone");

  // By hand: refused while it is locked.
  const row = await over(await drop(id, shelf, one, false, true));
  assert.deepEqual([row.state, row.why], ["failed", LOCKED]);
  // Nothing is written over it.
  await rm(at("shelf", "moves", two)); await writeFile(at("shelf", "moves", two), "other");
  await markFile({ id, place: shelf, name: two, lock: true });
  const { standing } = lib("disk-moves"), { there: its } = await standing(id, { name: two, from: "first", store: "shelf" });
  await carry(id, { name: two, store: "shelf", from: "first", over: its.mark }, false).then(() => settled(id)).then((ended) => assert.deepEqual([ended.good, ended.text], [false, KEEPS]), (e) => assert.equal(e.message, KEEPS));

  // To a shared store, and back to the card.
  await ship({ id, name: one, from: shelf, pc: "", to: "", depot: "far" }, "delete", true);
  const gone = await settled(id, shipView);
  assert.ok(gone.good, gone.text);
  const [guest] = (await read()).guests;
  assert.deepEqual(await of(one), [{ place: `guest ${guest.id}`, name: one, note: "출시 전", lock: true }]);
  await assert.rejects(lib("guests").dropGuest(`guest ${guest.id}`), new RegExp(LOCKED.slice(0, 10)));
  await markFile({ id, place: `guest ${guest.id}`, name: one, lock: false });
  await lib("guests").dropGuest(`guest ${guest.id}`);
  assert.deepEqual((await marks()).filter((m) => m.name === one), []);
});

test("the plan for old files leaves the locked ones", () => {
  const { plan } = lib("retention"), file = (n, more) => ({ name: `f${n}`, at: new Date(Date.UTC(2026, 0, n)).toISOString(), last: false, stamp: "", bytes: 1, ...more });
  const its = plan({ id: "c", name: "c", config: "", files: [file(1, { lock: true }), file(2), file(3), file(4), file(5, { last: true })] }, 2), text = JSON.stringify(its);
  assert.ok(!/"remove":[^\]]*"f1"/.test(text), text);
});

test("the phone is told, and can set them on the PC of the file", async () => {
  const { inventory } = lib("relay-read"), { markByFid, markFor } = lib("relay-mark"), { cleanFile, filesState } = lib("relay-eggs");
  let lists;
  const look = async () => { await inventory(await read(), { page: 1 }, undefined, undefined, undefined, undefined, undefined, (all) => { lists = all; }); return filesState(lists.get("moves")).files; };
  const two = (await look()).find((f) => f.note === "시험" && !f.permanent);
  assert.equal(two.lock, true);
  // Each list that the phone can have, and how many of a store are locked.
  const d = await read(), asks = async (filter) => (await inventory(d, { page: 1, ...filter })).data, mine = (all) => all.find((f) => f.fid === two.fid), its = [{ note: "시험", lock: true }, 1];
  const line = (await asks({ lines: "stores", card: "moves" })).find((c) => c.id === "moves").stores.find((s) => s.eggs.some((e) => mine(e.files)));
  const row = mine(await asks({ by: "file" })), egg = mine(line.eggs.flatMap((e) => e.files)), seen = ({ note, lock }) => ({ note, lock });
  assert.deepEqual([[seen(egg), line.locked], seen(row)], [its, its[0]]);
  const { cardEggs, peerCard } = lib("relay-card"), { setLists } = lib("relay-eggs");
  setLists(lists);
  for (const card of [await cardEggs(d, { card: "moves", page: 1 }), peerCard(await cardEggs(d, { card: "moves", page: 1 }))]) {
    const place = [...card.data, ...card.stores].find((g) => mine(g.eggs));
    assert.deepEqual([seen(mine(place.eggs)), place.locked], its);
  }
  assert.deepEqual(await markByFid(await read(), { fid: two.fid, lock: false }), { state: "ok", note: "시험" });
  assert.deepEqual(await markFor(await read(), { act: "mark", fid: two.fid, note: "" }, "owner", "Phone"), { state: "ok" });
  assert.deepEqual(await markByFid(await read(), { fid: "x".repeat(43), lock: true }), { state: "refused", why: "백업 파일 또는 저장소 변경" });
  assert.match((await markByFid(await read(), { fid: two.fid, note: "가".repeat(61) })).why, /60자까지/);
  const [now] = (await look()).filter((f) => f.fid === two.fid);
  assert.deepEqual([now.note, now.lock, typeof cleanFile], [undefined, undefined, "function"]);
});

test("they go with their card", async () => {
  const { forgetCards } = lib("file-marks"), before = (await marks()).filter((m) => m.job === "moves").length;
  assert.ok(before);
  await update((d) => forgetCards(d, ["moves"]));
  assert.equal((await marks()).filter((m) => m.job === "moves").length, 0);
});
