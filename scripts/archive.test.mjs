// Run after build. Only made-up files in folders of its own, and a cloud that this test plays itself. One backup of every week, month or year is kept in a store for copies.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(import.meta.dirname, "fake-archive-")), at = (...names) => join(root, ...names);
const FOLDER = "application/vnd.google-apps.folder", sha = (data) => createHash("sha256").update(data).digest("hex");

// ---- Google Drive, by ids, Amazon S3, by names, and an address that takes the notices
const drive = new Map(), bucket = new Map(), notices = [], sessions = new Map(), media = new Map();
let made = 0;
const bodyOf = async (req) => { const all = []; for await (const part of req) all.push(part); return Buffer.concat(all); };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), path = decodeURIComponent(url.pathname), q = url.searchParams, body = await bodyOf(req);
  const json = (value, status = 200, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(value)); };
  if (path === "/notice") { notices.push(JSON.parse(body)); return json({}); }
  if (path.endsWith("/token")) return json({ access_token: "made-up", expires_in: 3600 });
  if (path.endsWith("/about")) return json({ storageQuota: {}, user: {} });
  const keep = (meta, data) => { const id = `g${++made}`; if (data) media.set(id, data); drive.set(id, { id, createdTime: new Date().toISOString(), ...meta, ...(data && { size: String(data.length), sha256Checksum: sha(data) }) }); return drive.get(id); };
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
const card = (id, more) => ({ id, name: id, type: "folder", method: "copy", prefix: id, source: at("source", id), tempDir: at("temp"), address: "", program: "", dest: at("places", id), days: 1, keep: 2, time: "02:00", retryMinutes: 10, enabled: false, ...more });
const store = (id, more) => ({ id, name: "", dest: at("stores", id), ...more });
const all = [
  card("plain", { stores: [store("plain-store")] }), card("zip", { method: "zip", stores: [store("zip-store-1"), store("zip-store-2")] }),
  card("from-cloud", { method: "zip", dest: "", drive: google("top-zip"), stores: [store("from-store")] }),
  card("to-cloud", { method: "zip" }), card("clash", { method: "zip", stores: [store("clash-store")] }), card("byhand", { method: "zip", stores: [store("hand-store")] }),
  card("folder", { stores: [store("folder-store")] }), card("odd", { method: "zip", stores: [store("odd-store-1")] }), card("locks", { method: "zip", stores: [store("lock-store")] }), card("off", { method: "zip", stores: [store("off-store-1")] }),
];
for (const id of ["top-zip", "top-keep"]) drive.set(id, { id, name: id, parents: ["account"], mimeType: FOLDER, capabilities: { canAddChildren: true } });
for (const { id, stores = [] } of all) { await mkdir(at("source", id), { recursive: true }); for (const s of stores) await mkdir(s.dest, { recursive: true }); }
await mkdir(at("source", "folder", "deep"));
await writeFile(at("source", "folder", "deep", "b.txt"), "b");
await mkdir(at("data"));
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, jobs: all, depots: [], cardClouds: [{ id: "private_keep", name: "keep", copy: true, dest: "", owner: "to-cloud", key: "cloud-line", position: 0, drive: google("top-keep") }], notify: { language: "ko", chosen: true } }));
const { JobsController } = require("../dist/server/jobs.controller.js"), controller = new JobsController();
const { read, readHistory, shared, update } = lib("store"), { start } = lib("engine"), { list } = lib("job-list"), { archiveDue } = lib("archive"), { periodOf, choose, archiveFrom } = lib("archive-plan");
const { copyFiles } = lib("copies"), { shippingCard } = lib("ship"), { formOf } = lib("job-form"), { fileOf } = lib("steps");

let nth = 0;
const fill = (id, mb = 1) => writeFile(at("source", id, "data.bin"), randomBytes(Math.round(mb * MB) + ++nth * 4096));
const idle = async (id) => { for (let calm = 0, i = 0; calm < 6; i++) { assert.ok(i < 600, "comes to an end"); calm = shared.active.has(id) || shippingCard(id) ? 0 : calm + 1; await wait(50); } };
const back = async (id, mb) => { if (mb !== 0) await fill(id, mb); await start(id); await idle(id); assert.equal((await read()).state[id].status, "ok", (await read()).state[id].message); };
const under = async (dir) => (await readdir(dir, { recursive: true }).catch(() => [])).filter((n) => /\d{6}(\.zip)?$/.test(n)).map((n) => n.split(/[\\/]/).at(-1)).sort();
const inStore = (id) => under(at("stores", id));
const last = async (id) => { const e = (await readHistory(id)).find((e) => e.ok && fileOf(e.message)); return fileOf(e.message); };
const set = async (id, key, every, keep) => update((d) => { const job = d.jobs.find((j) => j.id === id); job.archive = { ...job.archive, [key]: { every, ...(keep && { keep }), since: new Date().toISOString() } }; });
const state = async (id, key) => (await read()).archived?.[id]?.[key];

test("the rule", () => {
  const t = (text) => Real.parse(`${text}T12:00:00`);
  assert.deepEqual([periodOf("week", t("2027-01-01")), periodOf("week", t("2027-01-03")), periodOf("week", t("2027-01-04")), periodOf("month", t("2027-01-31")), periodOf("year", t("2027-12-31"))], ["2026-12-28", "2026-12-28", "2027-01-04", "2027-01", "2027"]);
  const ok = (day, file = `x-${day}_020000.zip`, more) => ({ ok: true, at: new Real(t(day)).toISOString(), message: file ? `${file} 저장` : "바뀐 것이 없어 새로 저장하지 않음", ...more });
  const rule = { every: "week", since: new Real(t("2026-12-20")).toISOString() };
  const log = [ok("2027-01-06"), ok("2027-01-05"), { ok: false, at: new Real(t("2027-01-04")).toISOString(), message: "" }, ok("2026-12-30")];
  const day = (...all) => choose(...all)?.entry.at.slice(0, 10);
  assert.equal(day(rule, "", log), "2027-01-05", "the first good one of the newest week");
  assert.equal(day(rule, "2027-01-04", log), undefined, "once a week");
  assert.equal(day(rule, "2026-12-28", [ok("2027-01-05", ""), ok("2026-12-30")]), "2026-12-30", "nothing changed since then");
  assert.equal(day(rule, "", log, t("2027-01-05")), "2026-12-30", "what has to be looked at first waits");
  assert.equal(day({ ...rule, since: new Real(t("2027-01-12")).toISOString() }, "", log), undefined, "nothing from before it was switched on");
  assert.equal(day(rule, "", [ok("2027-01-06"), ok("2027-01-05", undefined, { gone: true })]), "2027-01-06");
  const old = { a: { every: "week", since: "s" } };
  assert.deepEqual(archiveFrom([{ id: "a" }], ["a"], old), old, "an older page does not tell of it");
  assert.equal(archiveFrom([{ id: "a", archive: { on: false } }], ["a"], old), undefined);
  assert.equal(archiveFrom(undefined, [], old), undefined, "the store is gone");
  assert.deepEqual(archiveFrom([{ id: "a", archive: { on: true, every: "year", keep: "3" } }], ["a"], old, "n"), { a: { every: "year", keep: 3, since: "n" } });
  assert.throws(() => archiveFrom([{ id: "a", archive: { on: true, every: "day" } }], ["a"]), /주기/);
});

test("without it nothing is copied", async () => { await back("off"); await archiveDue(); await idle("off"); assert.deepEqual(await inStore("off-store-1"), []); assert.equal((await list()).find((j) => j.id === "off").archived["off-store-1"], undefined); });

for (const [id, key] of [["plain", "plain-store"], ["zip", "zip-store-1"], ["from-cloud", "from-store"]]) test(`the first of every week, and no more than wanted: ${id}`, async () => {
  await set(id, key, "week", 2);
  await back(id);
  const first = await last(id);
  assert.deepEqual(await inStore(key), [first]);
  await back(id);
  assert.deepEqual(await inStore(key), [first], "the second one of that week stays where it is");
  later(7);
  await back(id);
  const second = await last(id);
  assert.deepEqual(await inStore(key), [first, second]);
  later(7);
  await back(id);
  const third = await last(id);
  assert.deepEqual(await inStore(key), [second, third], "the oldest one goes");
  const card = (await list()).find((j) => j.id === id);
  assert.deepEqual([card.archived[key].name, card.archived[key].count, card.archived[key].why], [third, 2, undefined]);
  assert.ok((await read()).acts.some((a) => a.text.startsWith(`백업 파일 삭제 ${first}`)), "it is told of");
});

test("each store by itself, and all stay without a number", async () => {
  await set("zip", "zip-store-2", "month");
  for (let i = 0; i < 3; i++) { later(31); await back("zip"); }
  assert.equal((await inStore("zip-store-2")).length, 3);
  assert.equal((await inStore("zip-store-1")).length, 2);
});

test("a cloud", async () => {
  await set("to-cloud", "cloud-line", "month", 2);
  const names = [];
  for (let i = 0; i < 3; i++) { await back("to-cloud"); await back("to-cloud"); names.push((await state("to-cloud", "cloud-line")).last.name); later(32); }
  const within = (f) => !!f && (f.parents?.[0] === "top-keep" || within(drive.get(f.parents?.[0])));
  assert.deepEqual([...drive.values()].filter((f) => within(f) && f.mimeType !== FOLDER && /zip/.test(f.name)).map((f) => f.name).sort(), names.slice(1));
  assert.equal((await read()).guests.length, 2);
  // Somebody sends the same file there by hand: it is there, and is theirs from now on.
  const { ship } = lib("ship"), name = (await state("to-cloud", "cloud-line")).files[0].name;
  await update((d) => { for (const e of d.jobs) if (e.id === "to-cloud") e.keep = 9; });
  await ship({ id: "to-cloud", from: "first", name: names[2], pc: "", to: "", depot: "private_keep" }, "admin", false).catch((e) => assert.match(e.message, /이미 그 저장소에 있음/));
  await idle("to-cloud");
  assert.deepEqual((await state("to-cloud", "cloud-line")).files.map((f) => f.name), [name]);
});

test("another file with that name is never written over, and it is tried again", async () => {
  const id = "clash", key = "clash-store";
  await set(id, key, "week", 1);
  await rm(at("stores", key), { recursive: true });
  await writeFile(at("stores", key), "no folder");
  await back(id);
  const first = await last(id), one = await state(id, key);
  assert.equal(one.last, undefined, "nothing is written down");
  assert.ok(one.fail.why);
  assert.equal((await list()).find((j) => j.id === id).archived[key].why, one.fail.why);
  await archiveDue(); await idle(id);
  assert.equal((await state(id, key)).fail.tries, 1, "not at once again");
  await rm(at("stores", key));
  await mkdir(at("stores", key, id), { recursive: true });
  await writeFile(at("stores", key, id, first), "somebody else's");
  ahead += 31 * 60_000;
  await archiveDue(); await idle(id);
  assert.equal((await state(id, key)).fail.why, "같은 이름의 다른 파일");
  assert.equal(await readFile(at("stores", key, id, first), "utf8"), "somebody else's");
  await rm(at("stores", key, id, first));
  ahead += 61 * 60_000;
  await archiveDue(); await idle(id);
  assert.deepEqual([(await state(id, key)).last.name, (await state(id, key)).fail, await inStore(key)], [first, undefined, [first]]);
});

test("what is locked stays and is not counted", async () => {
  const { setMark, lookAt } = lib("file-marks"), { storeSubs } = lib("places");
  const id = "locks", key = "lock-store", job = (await read()).jobs.find((j) => j.id === id), place = `store ${key} ${storeSubs(job, job.stores[0])[0]}`;
  await set(id, key, "week", 1);
  await back(id);
  const first = await last(id), mark = { job: id, place, name: first };
  await setMark(mark, job, { note: "before the release", lock: true });
  const names = [];
  for (let i = 0; i < 2; i++) { later(7); await back(id); names.push(await last(id)); }
  assert.deepEqual(await inStore(key), [first, names[1]], "the locked one, and one more");
  await setMark(mark, job, { lock: false });
  later(7); await back(id);
  assert.deepEqual(await inStore(key), [await last(id)], "unlocked it counts again");
  assert.deepEqual(lookAt(await read(), mark), {}, "its note goes with it");
  // The same in a cloud.
  const cloud = "to-cloud", line = "cloud-line", kept = (await state(cloud, line)).files[0], guest = { job: cloud, place: `guest ${kept.guest}`, name: kept.name };
  await setMark(guest, (await read()).jobs.find((j) => j.id === cloud), { lock: true });
  await set(cloud, line, "month", 1);
  for (let i = 0; i < 2; i++) { later(32); await back(cloud); }
  const left = (await state(cloud, line)).files;
  assert.ok(left.length === 2 && left[0].guest === kept.guest && (await read()).guests.some((g) => g.id === kept.guest));
});

test("what somebody copied there is never deleted", async () => {
  const id = "byhand", key = "hand-store";
  await back(id);
  const mine = await last(id);
  await copyFiles(id, [mine], key); await idle(id);
  await set(id, key, "week", 1);
  await archiveDue(); await idle(id);
  assert.deepEqual([(await state(id, key)).last.name, (await state(id, key)).files], [mine, []], "it was there already");
  later(7); await back(id);
  const second = await last(id);
  // The one that was kept by itself is copied there once more by hand.
  await copyFiles(id, [second], key); await idle(id);
  assert.deepEqual((await state(id, key)).files, []);
  later(7); await back(id);
  const third = await last(id);
  later(7); await back(id);
  const fourth = await last(id);
  assert.deepEqual(await inStore(key), [mine, second, fourth]);
  // One that was changed since is not touched either.
  await writeFile(at("stores", key, id, fourth), "changed");
  later(7); await back(id); later(7); await back(id);
  const now = await inStore(key);
  assert.ok(now.includes(fourth) && !now.includes(third) && now.length === 4);
});

test("a folder that somebody put something into stays", async () => {
  const id = "folder", key = "folder-store";
  await set(id, key, "week", 1);
  await back(id);
  const first = await last(id), file = at("stores", key, id, first, "deep", "b.txt");
  await wait(20);
  await update((d) => { const f = d.archived[id][key].files[0]; f.at = new Real(Real.now() - 3_600_000).toISOString(); });
  await writeFile(file, "changed");
  later(7); await back(id);
  assert.deepEqual(await inStore(key), [first, await last(id)]);
  assert.deepEqual((await state(id, key)).files.map((f) => f.name), [await last(id)], "it is theirs now");
  later(7); await back(id);
  assert.deepEqual(await inStore(key), [first, await last(id)]);
});

test("a backup that looks odd waits until it is said to be all right", async () => {
  const id = "odd", key = "odd-store-1";
  await set(id, key, "week", 1);
  await back(id, 4);
  const first = await last(id);
  later(7); await back(id, 1);
  const small = await last(id), { hold } = (await read()).usual[id];
  assert.ok(hold);
  assert.deepEqual(await inStore(key), [first]);
  await controller.usual(id, { at: hold.at });
  await archiveDue(); await idle(id);
  assert.deepEqual(await inStore(key), [small]);
});

test("the settings", async () => {
  const id = "off", key = "off-store-1", job = async () => (await read()).jobs.find((j) => j.id === id);
  const send = async (archive) => controller.change(id, { ...formOf(await job()), loose: true, stores: [{ id: key, dest: at("stores", key), share: "no", ...(archive && { archive }) }] });
  await send({ on: true, every: "month", keep: "12" });
  const { since, ...rule } = (await job()).archive[key];
  assert.deepEqual(rule, { every: "month", keep: 12 });
  await send({ on: true, every: "month", keep: "" });
  assert.deepEqual((await job()).archive[key], { every: "month", since }, "only the number is another one");
  await send();
  assert.ok((await job()).archive[key]);
  await send({ on: false });
  assert.equal((await job()).archive, undefined);
});
