// Run after build. Only made-up files in folders of its own, and a cloud that this test plays itself. Two stores for all can be the same folder: neither ever takes away a backup of the other.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(import.meta.dirname, "fake-twins-")), at = (...names) => join(root, ...names);
const FOLDER = "application/vnd.google-apps.folder", sha = (data) => createHash("sha256").update(data).digest("hex");

// ---- Google Drive, by ids, Amazon S3, by names
const drive = new Map(), bucket = new Map(), sessions = new Map(), media = new Map();
let made = 0;
const bodyOf = async (req) => { const all = []; for await (const part of req) all.push(part); return Buffer.concat(all); };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), path = decodeURIComponent(url.pathname), q = url.searchParams, body = await bodyOf(req);
  const json = (value, status = 200, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(value)); };
  if (path.endsWith("/token")) return json({ access_token: "made-up", expires_in: 3600 });
  if (path.endsWith("/about")) return json({ storageQuota: {}, user: {} });
  const keep = (meta, data) => { const id = `g${++made}`; if (data) media.set(id, data); drive.set(id, { id, createdTime: new Date().toISOString(), capabilities: { canAddChildren: true }, ...meta, ...(data && { size: String(data.length), sha256Checksum: sha(data) }) }); return drive.get(id); };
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
    if (req.method === "GET" && q.get("alt") === "media") { const data = media.get(id), [, from, to] = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "") ?? []; res.writeHead(from ? 206 : 200); return res.end(from ? data.subarray(+from, to ? +to + 1 : undefined) : data); }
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
// The clock can be put forward.
const Real = Date;
let ahead = 0;
globalThis.Date = class extends Real { constructor(...all) { if (all.length) super(...all); else super(Real.now() + ahead); } static now() { return Real.now() + ahead; } };
const DAY = 86_400_000, later = (days) => { ahead += days * DAY; };
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);

const MB = 1024 ** 2, google = (id) => ({ clientId: "x.apps.googleusercontent.com", clientSecret: "x", refreshToken: "x", scope: "https://www.googleapis.com/auth/drive", folder: `https://drive.google.com/drive/folders/${id}` });
const s3 = (prefix) => ({ clientId: "", s3: { kind: "wasabi", region: "eu-central-1", bucket: "fake", prefix, accessKey: "FAKEFAKEFAKE", secretKey: "x" }, folder: `fake/${prefix}` });
const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", prefix: id, source: at("source", id), tempDir: at("temp"), address: "", program: "", dest: at("places", id), days: 1, keep: 2, time: "02:00", retryMinutes: 10, enabled: false, ...more });
const inGoogle = (depot, top, sub, room) => ({ dest: "", drive: google(room), depot: { id: depot, sub } });
const inS3 = (depot, top, sub) => ({ dest: "", drive: s3(`${top}/${sub}`), depot: { id: depot, sub } });
const perm = (id, depot, dir, sub) => ({ id, name: "", dest: at("keep", dir), depot: { id: depot, sub } });
const jobs = [
  card("one", inGoogle("g-one-01", "ga", "one", "room-one")), card("two", inGoogle("g-two-01", "gb", "two", "room-two")),
  card("three", inS3("s-one-01", "sa", "three")), card("four", inS3("s-two-01", "sb", "four")), card("five", { ...inS3("s-six-01", "sc", "three"), name: "three" }),
  card("both", { ...inGoogle("g-one-01", "ga", "both", "room-both"), more: [{ id: "more0001", ...inGoogle("g-two-01", "gb", "both", "room-both-2") }] }),
  card("kept", { stores: [perm("line-a", "p-one-01", "a", "kept"), perm("line-b", "p-two-01", "a", "kept")] }),
  card("cloudy"), card("moves", { stores: [perm("move-a", "p-one-01", "a", "moves"), perm("move-b", "p-six-01", "b", "moves")] }),
  card("local", { dest: at("shelf", "c", "local"), depot: { id: "f-one-01", sub: "local" } }),
];
for (const [id, parent] of [["ga", "account"], ["gb", "account"], ["gk", "account"], ["room-one", "ga"], ["room-both", "ga"], ["room-two", "gb"], ["room-both-2", "gb"]]) drive.set(id, { id, name: id, parents: [parent], mimeType: FOLDER, capabilities: { canAddChildren: true }, ...(id.startsWith("room") && { appProperties: { backupDashboardRoom: id.split("-")[1] } }) });
for (const { id } of jobs) await mkdir(at("source", id), { recursive: true });
for (const dir of [["keep", "a"], ["keep", "b"], ["shelf", "c"], ["shelf", "d"], ["data"]]) await mkdir(at(...dir), { recursive: true });
const copy = true, link = (key, depot, position) => ({ id: `private_${key}`, owner: "cloudy", key, position, link: depot, name: "", copy, dest: "", tail: { id: depot, sub: "cloudy" } });
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, jobs, cardClouds: [link("cloud-line-a", "k-one-01", 0), link("cloud-line-b", "k-two-01", 1)], depots: [
  { id: "g-one-01", name: "G1", dest: "", drive: google("ga") }, { id: "g-two-01", name: "G2", dest: "", drive: google("gb") },
  { id: "s-one-01", name: "S1", dest: "", drive: s3("sa") }, { id: "s-two-01", name: "S2", dest: "", drive: s3("sb") }, { id: "s-six-01", name: "S3", dest: "", drive: s3("sc") },
  { id: "p-one-01", name: "P1", dest: at("keep", "a"), copy }, { id: "p-two-01", name: "P2", dest: at("keep", "a"), copy }, { id: "p-six-01", name: "P3", dest: at("keep", "b"), copy },
  { id: "k-six-01", name: "K0", dest: "", drive: google("gk"), copy }, { id: "k-one-01", name: "K1", dest: "", drive: google("gk"), copy }, { id: "k-two-01", name: "K2", dest: "", drive: google("gk"), copy },
  { id: "f-one-01", name: "F1", dest: at("shelf", "c") },
] }));
const { read, readHistory, shared, update } = lib("store"), { start } = lib("engine"), { saveDepot, depotViews } = lib("depots"), { archiveDue } = lib("archive");
const { shippingCard, ship } = lib("ship"), { fileOf } = lib("steps"), { carry } = lib("disk-moves"), { freeSub } = lib("depot-place"), { list } = lib("job-list");

let nth = 0;
const idle = async (id) => { for (let calm = 0, i = 0; calm < 6; i++) { assert.ok(i < 600, "comes to an end"); calm = shared.active.has(id) || shippingCard(id) ? 0 : calm + 1; await wait(50); } };
const back = async (id) => { await writeFile(at("source", id, "data.bin"), randomBytes(MB + ++nth * 4096)); await start(id); await idle(id); later(1); const s = (await read()).state[id]; assert.equal(s.status, "ok", s.message); return fileOf((await readHistory(id)).find((e) => e.ok).message); };
const under = async (...dir) => (await readdir(at(...dir)).catch(() => [])).filter((n) => /\d{6}\.zip$/.test(n)).sort();
const inRoom = (room) => [...drive.values()].filter((f) => f.parents?.[0] === room && /\.zip$/.test(f.name)).map((f) => f.name).sort();
const inBox = (dir) => [...bucket.keys()].filter((k) => k.startsWith(`${dir}/`) && /\.zip$/.test(k)).map((k) => k.split("/").at(-1)).sort();
const views = async () => Object.fromEntries(depotViews(await read()).map((d) => [d.id, d.same]));
const GOOGLE = (id) => ({ storage: "drive", driveFolder: google(id).folder, clientId: google(id).clientId, files: "leave" });
const BOX = (prefix) => ({ storage: "wasabi", s3Region: "eu-central-1", s3Bucket: "fake", s3Prefix: prefix, s3AccessKey: "FAKEFAKEFAKE", s3SecretKey: "x", files: "leave" });
const place = async (id) => { const j = (await read()).jobs.find((j) => j.id === id); return j.drive ? j.drive.folder : j.dest; };

test("a folder that another store has already is saved, and told", async () => {
  assert.equal((await saveDepot("new-one-01", { storage: "folder", dest: at("shelf", "c"), name: "F2" })).same, true);
  assert.equal((await saveDepot("new-two-01", { ...GOOGLE("ga"), name: "G3" })).same, true);
  assert.equal((await saveDepot("new-six-01", { ...BOX("sa"), name: "S4" })).same, true);
  const same = await views();
  assert.deepEqual([same["new-one-01"], same["new-two-01"], same["new-six-01"], same["f-one-01"], same["p-six-01"]], [["f-one-01"], ["g-one-01"], ["s-one-01"], ["new-one-01"], []]);
  // One for places and one for copies are two lists: that was never told.
  assert.equal((await saveDepot("new-ten-01", { storage: "folder", dest: at("keep", "b"), name: "F9" })).same, undefined);
  await assert.rejects(saveDepot("new-top-01", { storage: "folder", dest: process.platform === "win32" ? "C:\\" : "/", name: "Top" }), /맨 위|바로 아래/);
});

test("what a store is changed to can be the folder of another one, and each card keeps its own backups", async () => {
  const one = [await back("one"), await back("one")], two = [await back("two"), await back("two")];
  // The card that is in both has two places: they cannot be one.
  await assert.rejects(saveDepot("g-two-01", GOOGLE("ga")), /저장 위치끼리 서로 같거나/);
  assert.equal(await place("two"), google("room-two").folder);
  await update((d) => { d.jobs.find((j) => j.id === "both").more = undefined; });
  assert.equal((await saveDepot("g-two-01", GOOGLE("ga"))).same, true);
  const room = (await place("two")).split("/").at(-1);
  assert.equal(drive.get(room).parents[0], "ga");
  const now = []; for (let i = 0; i < 3; i++) now.push(await back("two"));
  assert.deepEqual([inRoom("room-one"), inRoom("room-two"), inRoom(room)], [one.sort(), two.sort(), now.slice(1).sort()]);
  const more = []; for (let i = 0; i < 2; i++) more.push(await back("one"));
  assert.deepEqual([inRoom("room-one"), inRoom(room)], [more.sort(), now.slice(1).sort()]);
});

test("where only the name tells the folders of two cards apart they never become one", async () => {
  const three = [await back("three"), await back("three")];
  await assert.rejects(saveDepot("s-six-01", BOX("sa")), /"three" 카드가 사용 중인 폴더/);
  assert.equal(await place("five"), "fake/sc/three");
  assert.equal((await saveDepot("s-two-01", BOX("sa"))).same, true);
  for (let i = 0; i < 3; i++) await back("four");
  assert.deepEqual([inBox("sa/three"), inBox("sa/four").length], [three.sort(), 2]);
  const { depots, jobs } = await read();
  // The same for copies, where the cards are not asked for a new folder.
  await update((d) => {
    d.depots.push(...["ke", "kf"].map((id) => ({ id: `${id}-copies`, name: id, dest: "", drive: s3(id), copy })));
    for (const [owner, at] of [["three", "ke"], ["four", "kf"]]) d.cardClouds.push({ ...link(`line-${at}`, `${at}-copies`, 0), owner, tail: { id: `${at}-copies`, sub: "same" } });
  });
  await assert.rejects(saveDepot("kf-copies", BOX("ke")), /"three" 카드가 사용 중인 폴더/);
  await update((d) => { d.cardClouds.find((c) => c.owner === "four").tail.sub = "other"; });
  assert.equal((await saveDepot("kf-copies", BOX("ke"))).same, true);
  assert.equal(freeSub(depots.find((d) => d.id === "s-two-01"), { id: "new", name: "three" }, jobs), "three 2");
});

test("the folders of a backup itself are still refused", async () => {
  await assert.rejects(saveDepot("f-one-01", { storage: "folder", dest: at("source"), files: "leave" }), /원본 폴더와 저장할 위치/);
  assert.equal(await place("local"), at("shelf", "c", "local"));
  const { failed } = await saveDepot("p-two-01", { storage: "folder", dest: at("source"), files: "leave" });
  assert.match(failed.join(), /겹치는 폴더/);
  await update((d) => { const its = { id: "p-two-01", sub: "kept" }; d.depots.find((one) => one.id === its.id).dest = at("keep", "a"); d.jobs.find((j) => j.id === "kept").stores[1].depot = its; });
});

const rule = (id, key, every, keep) => update((d) => { const job = d.jobs.find((j) => j.id === id); job.archive = { ...job.archive, [key]: { every, ...(keep && { keep }), since: new Date().toISOString() } }; });
const month = async (id) => { const name = await back(id); for (let i = 0; i < 3; i++) { await archiveDue(); await idle(id); } later(31); return name; };
test("what one of them keeps by itself is not deleted for the count of the other", async () => {
  await rule("kept", "line-a", "month", 1); await rule("kept", "line-b", "month");
  const all = []; for (let i = 0; i < 3; i++) all.push(await month("kept"));
  assert.deepEqual(await under("keep", "a", "kept"), all.sort());
  // With a count for both the larger one stands.
  await rule("kept", "line-b", "month", 2);
  all.push(await month("kept"));
  assert.deepEqual(await under("keep", "a", "kept"), all.sort().slice(-2));

  await rule("cloudy", "cloud-line-a", "month", 1); await rule("cloudy", "cloud-line-b", "month", 3);
  const far = []; for (let i = 0; i < 4; i++) far.push(await month("cloudy"));
  assert.deepEqual((await read()).guests.map((g) => g.name).sort(), far.sort().slice(-3));
});

test("between them nothing is moved, and one file is one egg", async () => {
  const [name] = (await under("keep", "a", "kept")).slice(-1), from = "store line-a kept";
  for (const move of [true, false]) await assert.rejects(carry("kept", { from, name, depot: "p-two-01" }, move), /이미 그 저장소에 있음/);
  assert.ok((await under("keep", "a", "kept")).includes(name));
  const { guests } = await read(), its = guests.at(-1);
  for (const move of [true, false]) {
    await ship({ id: "cloudy", from: `guest ${its.id}`, name: its.name, pc: "", to: "", depot: "k-two-01" }, "admin", move).catch((e) => assert.match(e.message, /이미 그 저장소에 있음/));
    await idle("cloudy");
  }
  assert.equal((await read()).guests.length, guests.length);
  assert.ok([...drive.values()].some((f) => f.name === its.name));

  const { kept } = await lib("disk-view").view(true);
  const eggs = (job) => kept.filter((k) => k.job === job && !k.place.startsWith("first")).map((k) => [k.name, k.depot]);
  assert.deepEqual(eggs("kept").map(([n]) => n).sort(), await under("keep", "a", "kept"));
  // In the store that the card is linked to, not in another one for the same folder.
  assert.deepEqual(eggs("cloudy").map(([, d]) => d), guests.map(() => "k-one-01"));
  const card = (await list()).find((j) => j.id === "kept");
  assert.deepEqual(card.stores.map((s) => s.depot.same), [["p-two-01"], ["p-one-01"]]);
});

test("a store that goes to or leaves the folder of another one takes nothing along that is not its own", async () => {
  const name = await back("moves"), other = await back("moves");
  for (const depot of ["p-one-01", "p-six-01"]) { await carry("moves", { from: "first", name, depot }, false); await idle("moves"); }
  await carry("moves", { from: "first", name: other, depot: "p-six-01" }, false); await idle("moves");
  await writeFile(at("keep", "a", "moves", other), "another one");
  assert.deepEqual((await saveDepot("p-six-01", { storage: "folder", dest: at("keep", "a"), files: "move" })), { same: true });
  await idle("moves");
  // The same one is there once, and the one that is another stays where it was.
  assert.deepEqual([await under("keep", "a", "moves"), await under("keep", "b", "moves")], [[name, other].sort(), [other]]);
  assert.equal((await readFile(at("keep", "a", "moves", other))).toString(), "another one");
  await saveDepot("p-six-01", { storage: "folder", dest: at("keep", "b"), files: "move" });
  await idle("moves");
  assert.deepEqual([(await under("keep", "a", "moves")).includes(name), (await under("keep", "b", "moves")).includes(name)], [true, true]);
});
