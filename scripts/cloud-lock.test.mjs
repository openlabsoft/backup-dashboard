// Run after build with node --test scripts/cloud-lock.test.mjs. Only made-up files and passwords, and a cloud that this test plays itself.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { Readable } from "node:stream";
import test, { after } from "node:test";

const root = await mkdtemp(join(import.meta.dirname, "fake-lock-")), at = (...names) => join(root, ...names);
const cloud = new Map(), FIRST = "made-up pass 1", SECOND = "made-up pass 2";
const server = createServer(async (req, res) => {
  const all = [];
  for await (const some of req) all.push(some);
  const body = Buffer.concat(all), url = new URL(req.url, "http://x"), q = url.searchParams, key = decodeURIComponent(url.pathname).split("/").slice(2).join("/");
  const etag = (data) => `"${createHash("md5").update(data).digest("hex")}"`;
  if (key && req.method === "PUT") { cloud.set(key, body); return res.writeHead(200, { etag: etag(body) }).end(); }
  if (key && req.method === "DELETE") { cloud.delete(key); return res.writeHead(204).end(); }
  if (key) {
    const has = cloud.get(key), from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
    if (!has) return res.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
    return res.writeHead(from ? 206 : 200, { etag: etag(has), "content-length": has.length - from }).end(req.method === "HEAD" ? undefined : has.subarray(from));
  }
  const prefix = q.get("prefix") ?? "", files = new Map(), folders = new Set();
  for (const k of [...cloud.keys()].sort()) { if (!k.startsWith(prefix)) continue; const cut = q.get("delimiter") ? k.indexOf("/", prefix.length) : -1; if (cut < 0) files.set(k, cloud.get(k)); else folders.add(k.slice(0, cut + 1)); }
  res.end(`<R><IsTruncated>false</IsTruncated>${[...folders].map((k) => `<CommonPrefixes><Prefix>${k}</Prefix></CommonPrefixes>`).join("")}${[...files].map(([k, data]) => `<Contents><Key>${k}</Key><Size>${data.length}</Size><ETag>${etag(data)}</ETag><LastModified>2026-12-30T10:00:00Z</LastModified></Contents>`).join("")}</R>`);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
after(() => { server.closeAllConnections(); server.close(); return rm(root, { recursive: true, force: true, maxRetries: 5 }); });
Object.assign(process.env, { BACKUP_DATA_DIR: at("data"), PORT: "3999", BACKUP_QUIET_MS: "0", BACKUP_S3_ENDPOINT: `http://127.0.0.1:${server.address().port}` });
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);

// What is backed up: one file that is longer than several pieces, so that the zip is too.
const big = randomBytes(400_000);
await Promise.all(["data", "source/in", "near", "keep"].map((name) => mkdir(at(name), { recursive: true })));
await writeFile(at("source", "in", "big.bin"), big);
await writeFile(at("source", "note.txt"), "made up");
const drive = (prefix, more) => ({ clientId: "", s3: { kind: "wasabi", region: "eu-west-1", bucket: "fake", prefix, accessKey: "FAKEFAKE", secretKey: "madeupkey" }, folder: `fake/${prefix}`, ...more });
const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", prefix: id, source: at("source"), tempDir: at("temp"), address: "", program: "", dest: "", days: 1, keep: 9, time: "02:00", retryMinutes: 10, enabled: false, ...more });
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, jobs: [
  card("one", { drive: drive("one"), stores: [{ id: "keep0001", name: "", dest: at("keep") }] }), card("cut", { drive: drive("cut", { split: true, splitGb: 1 }) }),
  card("many", { dest: at("near"), stores: [{ id: "keep0002", name: "", dest: at("keep") }], more: [{ id: "cloud001", dest: "", drive: drive("many") }, { id: "cloud002", dest: "", drive: drive("more") }] }), card("bare", { drive: drive("bare", { files: true }), method: "copy" })] }));

// The smallest part is a whole GB, too much to make up here: one of that size is small in this test.
const { floor } = Math;
Math.floor = (n) => (n === 1024 ** 3 ? 150_000 : floor(n));

const { JobsController } = require("../dist/server/jobs.controller.js"), controller = new JobsController();
const { read, readHistory, shared } = lib("store"), { start } = lib("engine"), { fetchIt } = lib("download"), { openLocked, lockZip } = lib("lock"), { mask } = lib("log"), { list } = lib("job-list"), { drillNow } = lib("drill"), { formOf } = lib("job-form");
const job = async (id) => (await read()).jobs.find((j) => j.id === id);
const save = async (id, more) => controller.change(id, { ...formOf(await job(id)), loose: true, ...more });
const back = async (id) => { assert.ok(await start(id)); while (shared.active.has(id)) await new Promise((done) => setTimeout(done, 30)); const [last] = await readHistory(id); assert.ok(last.ok, last.message); return last; };
const all = async (stream) => { const got = []; for await (const some of stream) got.push(some); return Buffer.concat(got); };
const bitOf = (data) => ({ size: data.length, open: async (from = 0) => Readable.from([data.subarray(from)]) });
const fetched = async (id, entry, place) => { const name = lib("steps").fileOf(entry.message), { pass } = await controller.download(id, place ? { place, main: name, stored: entry.names[place] } : { name }); const { name: called, size, from } = fetchIt(pass), data = await all(from); assert.equal(size, data.length); return { called, data }; };
const inside = async (data) => { const file = at("seen.zip"), to = at("seen"); await rm(to, { recursive: true, force: true }); await writeFile(file, data); await lib("zip").readZip(file, {}, to); assert.deepEqual(await readFile(join(to, "in", "big.bin")), big); assert.equal(await readFile(join(to, "note.txt"), "utf8"), "made up"); };
// What the program says of the newest file at a place, once it has looked.
const stateAt = async (id, place) => {
  const its = await job(id), { keptAt, stateOf } = lib("disk-files"), { only, placesOf } = lib("places"), log = await readHistory(id), at = placesOf(its).find((p) => p.id === place);
  const { kept } = await keptAt(only(its, at), place, placesOf(its).length === 1, log, log[0].size);
  assert.equal(kept.length, 1);
  for (let i = 0; i < 100 && stateOf(kept[0], true) === "looks"; i++) await new Promise((done) => setTimeout(done, 30));
  return [stateOf(kept[0], true), kept[0].name];
};
const sent = (start) => [...cloud].filter(([k]) => k.startsWith(start) && !k.includes("/.backup")).sort(([a], [b]) => (a < b ? -1 : 1));

test("a file that age made itself is opened", async () => {
  const its = Buffer.from("YWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IHNjcnlwdCB4TS9BRmQzWDQ4bWRKa1VkNmlvT0lRIDE4CmFjNFF4cmlpa01oMkNOZG5jejZBNmlpQk11RXlNM1hrNnE1cjEwajUzNmcKLS0tIFFRVWtySUhpdndNdHpaMlgwd250dHVIbHpVVnhvMk5qbUt4WnhybEl1ZFEKEkvXrv5yjhRZxfVzukym6F0G5UrKvRtp/u3OGRExyKknMNx+nQHJaz0PN4msHgyhRy4=", "base64");
  assert.equal(String(await all(await (await openLocked([bitOf(its)], ["another one", "made-up passphrase"])).open())), "made by age itself");
  await assert.rejects(openLocked([bitOf(Buffer.from(its))], ["another one"]).then((b) => { if (b) throw new Error("known by now"); }), /known by now/); // its key is remembered
});

test("locked and opened it is the same, from any place and in any parts, and what was changed is refused", async () => {
  for (const size of [0, 1, 65535, 65536, 65537, 131072, 300_001]) {
    const data = randomBytes(size);
    await writeFile(at("a.zip"), data);
    await rm(at("a.zip.age"), { force: true });
    await lockZip(at("a.zip"), at("a.zip.age"), FIRST);
    const locked = await readFile(at("a.zip.age")), cut = [locked.subarray(0, 100), locked.subarray(100, 70_000), locked.subarray(70_000)].map(bitOf), bit = await openLocked(cut, [FIRST]);
    assert.equal(bit.size, size);
    for (const from of [0, 1, 65535, 65536, 200_000].filter((n) => n <= size)) assert.deepEqual(await all(await bit.open(from)), data.subarray(from), `${size} from ${from}`);
    if (size < 100_000) continue;
    const other = Buffer.from(locked); other[other.length >> 1] ^= 1;
    await assert.rejects(openLocked([bitOf(other)], [FIRST]).then((b) => b.open()).then(all), /깨짐/);
    await assert.rejects(openLocked([bitOf(locked.subarray(0, 65_552 + 200 - (200 - (locked.length - size - 16 * Math.ceil(size / 65536)))))], [FIRST]).then((b) => b.open()).then(all), /깨짐/); // cut off after a whole piece
  }
});
test("the password is asked twice, and the page never gets it", async () => {
  const before = JSON.stringify(await job("one"));
  for (const [more, why] of [[{}, /입력 필요/], [{ lockPass: FIRST, lockAgain: SECOND }, /서로 다름/], [{ lockPass: "short", lockAgain: "short" }, /8~128자/], [{ lockPass: "비밀번호입니다요", lockAgain: "비밀번호입니다요" }, /영어, 숫자, 기호/]]) await assert.rejects(save("one", { lock: "yes", ...more }), why);
  assert.equal(JSON.stringify(await job("one")), before);
  for (const id of ["one", "cut", "many", "bare"]) await save(id, { lock: "yes", lockPass: FIRST, lockAgain: FIRST });
  await save("one", {}); // other settings leave it alone
  assert.deepEqual((await job("one")).lock.passes, [FIRST]);
  assert.deepEqual((await list()).find((j) => j.id === "one").lock, { on: true, has: true });
  assert.ok(!JSON.stringify([await list(), (await read()).acts]).includes(FIRST));
  assert.equal(mask(`so ${FIRST} it was`), "so *** it was");
});

test("a backup goes up locked, and comes back as it was", async () => {
  const entry = await back("one"), [[key, data], ...others] = sent("one/");
  assert.match(key, /^one\/one-\d{8}-\d{6}\.zip\.age$/);
  assert.equal(others.length, 0);
  assert.ok(data.toString("latin1").startsWith("age-encryption.org/v1\n-> scrypt ") && !data.includes("note.txt"));
  assert.equal(entry.size, data.length);
  const { called, data: zip } = await fetched("one", entry);
  assert.match(called, /\d{6}\.zip$/);
  await inside(zip);
  assert.match((await back("one")).message, /바뀐 것이 없어/); // the comparing after it still works
  assert.equal(sent("one/").length, 1);
  assert.deepEqual(await readdir(at("temp")), []);
});

test("its state, the safety score and a copy of it", async () => {
  const { copyFiles, copyView } = lib("copies"), [state, file] = await stateAt("one", "first");
  assert.equal(state, "ok");
  const { safety } = await lib("relay-safety").ownSafety(await read(), true);
  assert.ok(safety.one.found.some((one) => one.cloud));
  await copyFiles("one", [file], "keep0001");
  while (!copyView("one")?.ended) await new Promise((done) => setTimeout(done, 30));
  await shared.queue;
  assert.match(JSON.stringify(copyView("one").ended), /1개 복사/);
  const [name] = await readdir(at("keep", "one"));
  assert.deepEqual(await readFile(at("keep", "one", name)), sent("one/")[0][1]); // as it is in the cloud
  const { pass } = await controller.download("one", { copyFrom: `${lib("disk-files").STORE}keep0001 one`, stored: name }), { name: called, from } = fetchIt(pass);
  assert.match(called, /\d{6}\.zip$/);
  await inside(await all(from));
});

test("in parts, and at several places", async () => {
  const cut = await back("cut"), parts = sent("cut/");
  assert.ok(parts.length > 2 && parts[0][0].endsWith(".zip.age.001"));
  await inside((await fetched("cut", cut)).data);
  const many = await back("many"), near = many.names.first, far = many.names.cloud001;
  assert.match(near, /\.zip$/);
  assert.match(far, /\.zip\.age$/);
  await inside(await readFile(at("near", near))); // a folder of this PC has it without
  assert.deepEqual(sent("many/")[0][1], sent("more/")[0][1]); // locked once for both
  await inside((await fetched("many", many, "cloud001")).data);
  // Each place has a file of its own size. None of them is taken for a changed one, nor is a copy of the locked one.
  const its = await job("many"), { inStore, pastOf } = lib("disk-files"), { copyView } = lib("copies"), log = await readHistory("many");
  for (const place of ["first", "cloud001", "cloud002"]) assert.deepEqual(await stateAt("many", place), ["ok", many.names[place]]);
  await lib("disk-moves").carry("many", { name: far, store: "keep0002", from: "cloud001" }, false);
  while (!copyView("many")?.ended) await new Promise((done) => setTimeout(done, 30));
  await shared.queue;
  const [copy] = (await inStore(its, at("keep"), ["many"], log, pastOf(its, (await read()).acts).ends))[0].kept;
  assert.deepEqual([copy.name, copy.other, copy.whole], [far, undefined, true]);
  await back("bare"); // a folder that goes up as it is has no password
  assert.ok(sent("bare/").every(([k]) => !k.endsWith(".age")));
});

test("the restore test, the explorer and the shape of the egg know it", async () => {
  const entry = (await readHistory("cut"))[0], { formAt } = lib("file-kind"), its = await job("cut"), { placesOf } = lib("places");
  assert.equal(formAt(its, entry, placesOf(its)[0]).shape, "split");
  const one = await job("one"), last = (await readHistory("one")).find((e) => e.names || /저장 완료/.test(e.message));
  assert.equal(formAt(one, last, placesOf(one)[0]).shape, "whole");
  const { find, stale } = lib("explore"), { inZip } = lib("explore-path"), { zipList } = lib("explore-zip");
  stale();
  const found = await find({ job: "one", place: "first", name: lib("steps").fileOf(last.message) }, true), page = await zipList({ path: inZip(found.entry.path) }, true);
  assert.deepEqual(page.entries.map((e) => e.name).sort(), ["in", "note.txt"]);
  await drillNow("cut", {});
  for (let i = 0; i < 200 && !(await read()).state.cut.drill; i++) await new Promise((done) => setTimeout(done, 100));
  const { drill } = (await read()).state.cut;
  assert.equal(drill.result, "ok", drill.message);
  assert.equal(drill.files, 2);
});

test("with another password the older ones still open here, and a new one goes up", async () => {
  const old = (await readHistory("one")).find((e) => /저장 완료/.test(e.message));
  await save("one", { lock: "yes", lockPass: SECOND, lockAgain: SECOND });
  assert.deepEqual((await job("one")).lock.passes, [SECOND, FIRST]);
  await new Promise((done) => setTimeout(done, 1100)); // names go by the second
  const fresh = await back("one"), files = sent("one/");
  assert.equal(files.length, 2);
  await inside(await all(await (await openLocked([bitOf(files[1][1])], [SECOND])).open()));
  await inside((await fetched("one", old)).data);
  await inside((await fetched("one", fresh)).data);
  await save("one", { lock: "no" });
  await new Promise((done) => setTimeout(done, 1100));
  assert.match((await back("one")).message, /\.zip 파일을/); // off: without, and the locked ones stay
  assert.equal(sent("one/").length, 3);
  await inside((await fetched("one", old)).data);
});