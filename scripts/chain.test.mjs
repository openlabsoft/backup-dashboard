// Run after build. Only made-up files in folders of its own, and clouds that this test plays itself. Backups that hold only what changed: every day of every place has to come back exactly as it was.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(import.meta.dirname, "fake-chain-")), at = (...names) => join(root, ...names);
const FOLDER = "application/vnd.google-apps.folder", sha = (data) => createHash("sha256").update(data).digest("hex");

// ---- Google Drive, by ids, Amazon S3, by names, and an address that takes the notices
const drive = new Map(), datas = new Map(), bucket = new Map(), notices = [], sessions = new Map();
let made = 0;
const bodyOf = async (req) => { const all = []; for await (const part of req) all.push(part); return Buffer.concat(all); };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), path = decodeURIComponent(url.pathname), q = url.searchParams, body = await bodyOf(req);
  const json = (value, status = 200, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(value)); };
  if (path === "/notice") { notices.push(JSON.parse(body)); return json({}); }
  if (path.endsWith("/token")) return json({ access_token: "made-up", expires_in: 3600 });
  if (path.endsWith("/about")) return json({ storageQuota: {}, user: {} });
  const keep = (meta, data) => { const id = `g${++made}`; if (data) datas.set(id, data); drive.set(id, { id, createdTime: new Date().toISOString(), ...meta, ...(data && { size: String(data.length), sha256Checksum: sha(data) }) }); return drive.get(id); };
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
    if (q.get("alt") === "media") { const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0); res.writeHead(from ? 206 : 200); return res.end(datas.get(id).subarray(from)); }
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
  const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
  if (key) return has ? send(from ? 206 : 200, req.method === "HEAD" ? "" : has.data.subarray(from), { etag: `"${sha(has.data)}"`, ...(has.sum && { "x-amz-meta-sha256": has.sum }) }) : send(404, "<Error><Code>NoSuchKey</Code></Error>");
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


const google = (id) => ({ clientId: "x.apps.googleusercontent.com", clientSecret: "x", refreshToken: "x", scope: "https://www.googleapis.com/auth/drive", folder: `https://drive.google.com/drive/folders/${id}` });
const s3 = (prefix) => ({ clientId: "", s3: { kind: "wasabi", region: "eu", bucket: "fake", prefix, accessKey: "x", secretKey: "x" }, folder: `fake/${prefix}` });
const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", chain: { fullDays: 7 }, prefix: id, source: at("source", id), tempDir: at("temp"), address: "", program: "", dest: at("places", id), days: 1, keep: 3, time: "02:00", retryMinutes: 10, enabled: false, ...more });
const all = [
  card("disk"), card("off", { chain: undefined }), card("copy", { method: "copy" }), card("gap", { keep: 9 }), card("bad", { keep: 9 }), card("full", { keep: 9 }), card("own", { keep: 9 }), card("lost"), card("odd"),
  card("google", { dest: "", drive: { ...google("top"), split: true, splitGb: 0.0001 } }), card("bucket", { dest: "", drive: s3("zips") }),
  card("lock", { keep: 1 }), card("lockfar", { keep: 1, dest: "", drive: s3("lockfar") }), card("lockdrive", { keep: 1, dest: "", drive: google("top2") }),
  card("locked", { placeId: "here", more: [{ id: "far", drive: s3("locked") }], lock: { on: true, id: "k1", passes: ["made-up pass 1"] } }),
  card("two", { placeId: "one", more: [{ id: "second", dest: at("places", "second") }], stores: [{ id: "forever1", name: "forever", dest: at("forever") }] }),
];
drive.set("top", { id: "top", name: "top", parents: ["account"], mimeType: FOLDER, capabilities: { canAddChildren: true } });
drive.set("top2", { id: "top2", name: "top2", parents: ["account"], mimeType: FOLDER, capabilities: { canAddChildren: true } });
for (const { id } of all) await mkdir(at("source", id), { recursive: true });
await mkdir(at("data")); await mkdir(at("forever"));
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, jobs: all, depots: [] }));
require("../dist/server/jobs.controller.js");
const { read, readHistory, shared, update } = lib("store"), { choose } = lib("archive-plan"), { setMark } = lib("file-marks"), { start } = lib("engine"), { linksOf } = lib("chain-log"), { chainView, dayIn, handed, wholeOf } = lib("chain-read"), { isChanged, outOf, neededBy, needsAt, write, readList } = lib("chain"), { namesAt } = lib("chain-zip"), { locate, prepare, fetchIt } = lib("download"), { placesOf, only } = lib("places"), { dropAt } = lib("disks"), { moveFiles } = lib("disk-moves"), { copyFiles } = lib("copies"), { drillNow, drillsLeft, drilling } = lib("drill"), { readZip } = lib("zip"), { parseJob } = lib("validate"), { formOf } = lib("job-form");

const jobOf = async (id) => (await read()).jobs.find((j) => j.id === id);
const back = async (id, ok = true) => {
  assert.ok(await start(id));
  while (shared.active.has(id)) await wait(20);
  const [last] = await readHistory(id);
  assert.equal(last.ok, ok, last.message);
  await wait(1050); // the names tell the seconds
  return last;
};
// Everything in a folder: a file by its content, an empty folder too.
const look = async (dir) => {
  const all = {};
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) { const file = join(e.parentPath, e.name), name = file.slice(dir.length + 1).replaceAll("\\", "/"); all[name] = e.isDirectory() ? "folder" : sha(await readFile(file)); }
  return Object.fromEntries(Object.entries(all).sort());
};
const put = async (id, name, data) => { const file = at("source", id, name); await mkdir(join(file, ".."), { recursive: true }); await writeFile(file, data); };
const gone = (id, name) => rm(at("source", id, name), { recursive: true, force: true });
const big = (n = 20_000) => randomBytes(n);
const begin = async (id) => { for (let i = 0; i < 12; i++) await put(id, `바탕/파일 ${i}.bin`, big()); await put(id, "a.txt", "one"); await put(id, "was-file", "x"); await put(id, "was-folder/in.txt", "y"); await mkdir(at("source", id, "빈 폴더")); };
const days = [
  (id) => put(id, "a.txt", "two"),
  async (id) => { await gone(id, "바탕/파일 3.bin"); await gone(id, "빈 폴더"); await put(id, "새 파일.txt", "new"); },
  async (id) => { await gone(id, "was-file"); await put(id, "was-file/now.txt", "folder"); await gone(id, "was-folder"); await put(id, "was-folder", "now a file"); },
  async (id) => { await put(id, "바탕/파일 3.bin", "it is back"); await gone(id, "a.txt"); },
  // The same size and the same time, as some programs leave it.
  async (id) => { const file = at("source", id, "새 파일.txt"), { atime, mtime } = await stat(file); await writeFile(file, "NEW"); await utimes(file, atime, mtime); await put(id, "b.txt", "b"); },
  async (id) => { await rename(at("source", id, "바탕"), at("source", id, "옮긴 바탕")); },
  async (id) => { await put(id, "a.txt", "again"); await put(id, "empty", ""); },
  (id) => gone(id, "was-folder"),
];
// One backup at one place, as it is given to somebody who asks for it.
const unpacked = async (job, name) => {
  const found = await wholeOf(job, await locate(job, name)), dir = at("out");
  await rm(dir, { recursive: true, force: true }); await mkdir(dir);
  if (!found.folder) { const zip = at("one.zip"); await writeFile(zip, Buffer.concat(await Promise.all(found.files.map(async ({ bit }) => { const all = []; for await (const part of await bit.open()) all.push(part); return Buffer.concat(all); })))); await readZip(zip, { needs: [] }, dir); return look(dir); }
  for (const { name, bit } of found.files) {
    if (!bit) { await mkdir(join(dir, name), { recursive: true }); continue; }
    await mkdir(join(dir, name, ".."), { recursive: true });
    const all = []; for await (const part of await bit.open()) all.push(part);
    await writeFile(join(dir, name), Buffer.concat(all));
  }
  return look(dir);
};
const was = new Map(); // what the original looked like, by the name of the backup
const remember = async (id, entry) => { const now = await look(at("source", id)); for (const name of entry.names ? Object.values(entry.names) : [entry.message.match(/^(.*?\d{8}-\d{6}\.zip)/)[1]]) was.set(name, now); };
const everyDay = async (id) => { const job = await jobOf(id); for (const place of placesOf(job)) { const mine = only(job, place); for (const name of await namesAt(mine)) assert.deepEqual(await unpacked(mine, name), was.get(name), `${place.id} ${name}`); } };

test("what may go", () => {
  const link = (id, needs, full = !needs.length) => ({ id, needs, full, names: [`x${full ? "" : ".changed"}-2027010${id}-000000.zip`] }), L = [link("1", []), link("2", ["1"]), link("3", ["1"]), link("4", []), link("5", ["4"])], n = (i) => L[i - 1].names[0], all = L.map((l) => ({ name: l.names[0], good: true })).reverse();
  assert.deepEqual(outOf(all, 1, L), [n(3), n(2), n(1)]);
  assert.deepEqual(outOf(all, 3, L), [n(2)], "the first one stays for the third");
  assert.deepEqual(outOf(all, 1, []), [], "nobody knows what the newest needs");
  assert.deepEqual(outOf(all.map((i) => (i.name === n(4) ? { ...i, good: false } : i)), 1, L), [n(2)], "the newest cannot be restored: an older one counts");
  assert.deepEqual([neededBy(n(1), all.map((i) => i.name), L).length, neededBy(n(2), all.map((i) => i.name), L).length, neededBy(n(1), all.map((i) => i.name), []).length], [2, 0, 3]);
  assert.deepEqual(needsAt(n(3), [n(3)], L), { names: [], lost: [n(1)] });
  assert.deepEqual([isChanged("a-20270101-000000.zip"), isChanged("a.changed-20270101-000000.zip.age"), isChanged("a.changed-20270101-000000.zip.001"), isChanged("a-changed-20270101-000000.zip")], [false, true, true, false]);
  assert.deepEqual(outOf(all, 1, L, new Set([n(5)])), [n(3), n(2), n(1)], "a locked one is not counted");
  assert.deepEqual(outOf(all, 1, L, new Set([n(2)])), [n(3)], "a locked one stays with what it needs");
  const item = { path: "a\tb\\n\nc", need: "me", size: 1, mtime: 2.5, ctime: 3, crc: 255 };
  assert.deepEqual(readList(write("me", "t", [{ id: "z", at: "u" }], [item])), { id: "me", needs: [{ id: "z", at: "u" }], items: [item] });
});

for (const id of ["disk", "google", "bucket", "two"]) test(`every day comes back: ${id}`, async () => {
  await begin(id);
  await remember(id, await back(id));
  const sizes = [];
  for (const day of days) {
    await day(id);
    const entry = await back(id);
    sizes.push(entry.size);
    await remember(id, entry);
    await everyDay(id);
  }
  const names = await namesAt(only(await jobOf(id), placesOf(await jobOf(id))[0]));
  assert.ok(names.length >= 3 && names.some(isChanged) && names.some((n) => !isChanged(n)), names.join());
  assert.ok(sizes[0] < 20_000, `only the change is saved: ${sizes}`);
});

test("with a password in a cloud, and without one on a disk beside it", async () => {
  await begin("locked");
  await remember("locked", await back("locked"));
  for (const day of days.slice(0, 3)) { await day("locked"); await remember("locked", await back("locked")); }
  const job = await jobOf("locked"), far = only(job, placesOf(job).find((p) => p.id === "far")), names = await namesAt(far);
  assert.ok(names.length >= 3 && names.every((n) => n.endsWith(".zip.age")) && names.some(isChanged), names.join());
  await everyDay("locked");
  const newest = names.toSorted().at(-1), asked = await handed(far, await locate(far, newest));
  assert.ok(asked.folder && asked.files.length > 10);
  // Another password: nothing is built upon those with the old one, and they still open.
  await update((d) => { d.jobs.find((j) => j.id === "locked").lock = { on: true, id: "k2", passes: ["made-up pass 2", "made-up pass 1"] }; });
  await put("locked", "b.txt", "bb");
  const next = await back("locked");
  await remember("locked", next);
  assert.ok(!Object.values(next.names).some(isChanged), JSON.stringify(next.names));
  await everyDay("locked");
});

for (const id of ["lock", "lockfar", "lockdrive"]) test(`a locked one stays with what it needs, and no more: ${id}`, async () => {
  const names = await few(id, 1), second = names.find(isChanged), full = names.find((n) => n !== second);
  const spot = placesOf(await jobOf(id))[0].id;
  await setMark({ job: id, place: spot, name: second }, { id, name: id }, { lock: true });
  for (let i = 0; i < 2; i++) { // full ones
    for (let k = 0; k < 12; k++) await put(id, `바탕/파일 ${k}.bin`, big());
    await remember(id, await back(id));
  }
  const left = await namesAt(await jobOf(id));
  assert.ok(left.includes(full) && left.includes(second), left.join());
  assert.equal(left.length, 3, "one that counts, and the two");
  await everyDay(id);
  await setMark({ job: id, place: spot, name: second }, { id, name: id }, { lock: false });
  await put(id, "a.txt", "last"); await put(id, "바탕/파일 1.bin", big(400_000));
  await remember(id, await back(id));
  assert.equal((await namesAt(await jobOf(id))).length, 1);
});

test("what goes with them: the one to keep for good is a full one, and two are compared as whole folders", async () => {
  const at = (day, name) => ({ at: new Date(2027, 0, day, 2).toISOString(), ok: true, message: `${name} 파일로 저장 완료` }), rule = { every: "month", since: new Date(2027, 0, 1).toISOString() };
  const log = [at(6, "x.changed-20270106-020000.zip"), at(5, "x-20270105-020000.zip"), at(4, "x.changed-20270104-020000.zip")];
  assert.equal(choose(rule, "", log).entry, log[1]);
  assert.equal(choose(rule, "", [log[2]]), undefined);
  const names = (await namesAt(await jobOf("disk"))).filter(isChanged);
  for (const name of names) {
    const file = join(root, "places", "disk", name), bits = [{ size: (await stat(file)).size, open: async (start = 0) => createReadStream(file, { start }) }];
    const items = (await dayIn(name, file, bits)).filter((i) => !i.folder).map((i) => i.path).sort();
    assert.deepEqual(items, Object.entries(was.get(name)).filter(([, v]) => v !== "folder").map(([n]) => n).sort());
  }
});

test("without this program", async () => {
  const names = await namesAt(await jobOf("disk")), tools = at("tools"), py = process.platform === "win32" ? "" : "python3";
  for (const name of names.filter(isChanged)) {
    await rm(tools, { recursive: true, force: true }); await mkdir(tools);
    await readZip(at("places", "disk", name), { needs: ["_backup-dashboard/files.tsv"] }, tools);
    const to = at("by hand");
    await rm(to, { recursive: true, force: true });
    if (py) execFileSync(py, [join(tools, "_backup-dashboard", "restore.py"), at("places", "disk"), to]);
    else execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(tools, "_backup-dashboard", "restore.ps1"), "-Backups", at("places", "disk"), "-To", to]);
    assert.deepEqual(await look(to), was.get(name));
  }
});

test("a download is the whole day, as a zip", async () => {
  const job = await jobOf("disk"), entry = (await readHistory("disk")).find((e) => e.ok && isChanged(e.message.split(" ")[0])), name = entry.message.match(/^(.*?\.zip)/)[1];
  const { from, name: called } = fetchIt((await prepare(job, entry, name)).pass), all = [];
  for await (const part of from) all.push(part);
  await writeFile(at("down.zip"), Buffer.concat(all));
  await rm(at("down"), { recursive: true, force: true }); await mkdir(at("down"));
  await readZip(at("down.zip"), { needs: [] }, at("down"));
  assert.deepEqual(await look(at("down")), was.get(name));
  assert.ok(!isChanged(called));
});

test("what a later one needs is neither deleted nor moved, and one with only the changes goes nowhere", async () => {
  const job = await jobOf("two"), names = await namesAt(only(job, placesOf(job)[0])), links = await linksOf("two"), log = await readHistory("two"), first = names.find((n) => neededBy(n, names, links).length);
  await assert.rejects(dropAt("two", "one", first, false), /뒤의 백업 \d개에 필요/);
  const main = (name) => log.find((e) => Object.values(e.names ?? {}).includes(name)).message.match(/^(.*?\.zip)/)[1], state = async () => { while ((await import("node:module"), lib("copies").copying())) await wait(20); return (lib("copies").copyView("two")?.said ?? lib("copies").copyView("two")); };
  await moveFiles("two", [main(first)], "forever1"); await state();
  await copyFiles("two", [main(names.find(isChanged))], "forever1"); await state();
  assert.deepEqual((await readdir(at("forever"), { recursive: true })).filter((n) => n.endsWith(".zip")), []);
  await copyFiles("two", [main(names.find((n) => !isChanged(n)))], "forever1"); await state();
  assert.equal((await readdir(at("forever"), { recursive: true })).filter((n) => n.endsWith(".zip")).length, 1, "a full one may be copied");
  assert.deepEqual(await namesAt(only(job, placesOf(job)[0])), names);
});

const few = async (id, n) => { await begin(id); await remember(id, await back(id)); for (const day of days.slice(0, n)) { await day(id); await remember(id, await back(id)); } return namesAt(await jobOf(id)); };
test("one in the middle is gone: it is told which days are left, and the next one does without it", async () => {
  const names = await few("gap", 3); // full, a.txt, new file, was-file
  await rm(at("places", "gap", names[2]));
  const lost = async (id) => { const [{ lost, missing }] = (await chainView(await jobOf(id))).places; return [lost.map((l) => l.name), missing]; };
  assert.deepEqual(await lost("gap"), [[names[3]], [names[2]]]);
  await assert.rejects(unpacked(await jobOf("gap"), names[3]), /앞의 백업 파일이 없어 복원 불가/);
  await put("gap", "c.txt", "c");
  const next = await back("gap");
  await remember("gap", next);
  assert.deepEqual(await lost("gap"), [[names[3]], [names[2]]], "the new one is whole");
  assert.deepEqual(await unpacked(await jobOf("gap"), next.message.split(" ")[0]), was.get(next.message.split(" ")[0]));
});

test("one that is broken inside is found by a restore test, and nothing is built upon it", async () => {
  const names = await few("bad", 2), file = at("places", "bad", names[0]), data = await readFile(file);
  data[data.indexOf("파일 7.bin") + 1000] ^= 255; // the same length, in a file that each day has
  await writeFile(file, data);
  await drillNow("bad");
  while (drillsLeft().length || drilling()) await wait(30);
  const { drill } = (await read()).state.bad;
  assert.deepEqual([drill.result, drill.message], ["failed", `압축 파일이 깨짐: ${names[0]}`]);
  const [view] = (await chainView(await jobOf("bad"))).places;
  assert.deepEqual([view.lost.length, view.missing, view.last], [3, [names[0]], undefined]);
  await put("bad", "c.txt", "c");
  const next = await back("bad");
  assert.ok(!isChanged(next.message.split(" ")[0]));
  await put("bad", "d.txt", "d");
  assert.ok(isChanged((await back("bad")).message.split(" ")[0]));
  await drillNow("bad");
  while (drillsLeft().length || drilling()) await wait(30);
  assert.equal((await read()).state.bad.drill.result, "ok");
});

test("a full one after so many days, when most changed, and when the original has such a folder itself", async () => {
  await few("full", 1);
  const file = at("data", "chains", "full", "links.json"), links = JSON.parse(await readFile(file, "utf8"));
  for (const l of links) l.rootAt = new Date(Date.now() - 7 * 86_400_000).toISOString();
  await writeFile(file, JSON.stringify(links));
  await put("full", "c.txt", "c");
  assert.ok(!isChanged((await back("full")).message.split(" ")[0]));
  await put("full", "d.txt", "d");
  assert.ok(isChanged((await back("full")).message.split(" ")[0]));
  await put("full", "e.bin", big(600_000));
  assert.ok(!isChanged((await back("full")).message.split(" ")[0]));
  await few("own", 1);
  await put("own", "_backup-dashboard/files.tsv", "mine");
  const entry = await back("own");
  await remember("own", entry);
  assert.ok(!isChanged(entry.message.split(" ")[0]));
  await everyDay("own");
});

test("notes that are lost: a full one, and nothing is deleted until enough are known", async () => {
  const names = await few("lost", 3);
  await rm(at("data", "chains", "lost"), { recursive: true });
  for (let i = 0; i < 2; i++) { await put("lost", "c.txt", `c${i}`); await remember("lost", await back("lost")); assert.ok(names.every((n) => existsSync(at("places", "lost", n)))); }
  await put("lost", "c.txt", "c3"); await remember("lost", await back("lost"));
  assert.equal((await namesAt(await jobOf("lost"))).length, 3);
  await everyDay("lost");
});

test("one place that could not be reached gets the next one in full", async () => {
  await rename(at("places", "second"), at("places", "away")); await writeFile(at("places", "second"), "in the way");
  await put("two", "z.txt", "z"); await back("two", false);
  const names = (await readHistory("two"))[0]; assert.ok(names);
  await rm(at("places", "second")); await rename(at("places", "away"), at("places", "second"));
  await put("two", "z.txt", "z2"); await remember("two", await back("two"));
  const job = await jobOf("two"), mine = only(job, placesOf(job)[1]), newest = (await namesAt(mine)).at(-1);
  assert.deepEqual(await unpacked(mine, newest), was.get(newest));
});

test("a small one is not odd, an original that shrank is", async () => {
  for (let i = 0; i < 5; i++) await put("odd", `m${i}.bin`, big(1024 * 1024));
  await back("odd"); await put("odd", "a", "a"); await back("odd");
  assert.equal((await read()).usual.odd.hold, undefined);
  for (let i = 1; i < 5; i++) await gone("odd", `m${i}.bin`);
  await back("odd");
  assert.ok((await read()).usual.odd.hold);
});

test("a card without it stays as it was", async () => {
  for (const id of ["off", "copy"]) { await begin(id); await back(id); await put(id, "a.txt", "two"); await back(id); assert.ok(!existsSync(at("data", "chains", id))); }
  for (const name of await readdir(at("places", "off"))) if (name.endsWith(".zip")) { assert.match(name, /^off-\d{8}-\d{6}\.zip$/); const data = await readFile(at("places", "off", name)); assert.equal(data.subarray(-22, -18).toString("latin1"), "PK\x05\x06", "no comment"); }
  assert.ok((await readHistory("off")).every((e) => e.whole === undefined));
});

test("the setting", async () => {
  const job = await jobOf("disk"), form = formOf(job), rest = all.filter((j) => j.id !== "disk");
  assert.deepEqual(parseJob({ type: "folder", ...form }, rest, job).chain, { fullDays: 7 });
  assert.equal(parseJob({ type: "folder", ...form, chain: "no" }, rest, job).chain, undefined);
  assert.equal(parseJob({ type: "folder", ...form, method: "copy" }, rest, job).chain, undefined);
  assert.deepEqual(parseJob({ type: "folder", ...form, chain: undefined }, rest, job).chain, { fullDays: 7 });
  assert.throws(() => parseJob({ type: "folder", ...form, chainDays: 0 }, rest, job), /전체 백업 주기/);
  assert.throws(() => parseJob({ type: "folder", ...form, prefix: "a.changed" }, rest, job), /\.changed/);
});
