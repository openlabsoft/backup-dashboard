// Run after build with node --test scripts/cloud-lock.test.mjs. Only made-up files and passwords, and a cloud that this test plays itself.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import disk, { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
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
await Promise.all(["data", "source/in", "near", "keep", "flat", "late"].map((name) => mkdir(at(name), { recursive: true })));
await writeFile(at("source", "in", "big.bin"), big);
await writeFile(at("source", "note.txt"), "made up");
const drive = (prefix, more) => ({ clientId: "", s3: { kind: "wasabi", region: "eu-west-1", bucket: "fake", prefix, accessKey: "FAKEFAKE", secretKey: "madeupkey" }, folder: `fake/${prefix}`, ...more });
const card = (id, more) => ({ id, name: id, type: "folder", method: "zip", prefix: id, source: at("source"), tempDir: at("temp"), address: "", program: "", dest: "", days: 1, keep: 9, time: "02:00", retryMinutes: 10, enabled: false, ...more });
const long = (id) => ({ id, name: id, copy: true, dest: "", drive: drive(id) });
await writeFile(at("data", "backups.json"), JSON.stringify({ state: {}, depotsSplit: true, storesMoved: true, depots: [long("perm")], cardClouds: [{ ...long("auto"), id: "private_auto", owner: "late", key: "line", position: 0 }], jobs: [
  card("flat", { dest: at("flat") }), card("late", { dest: at("late") }),
  card("one", { drive: drive("one"), stores: [{ id: "keep0001", name: "", dest: at("keep") }] }), card("cut", { drive: drive("cut", { split: true, splitGb: 1 }) }),
  card("many", { dest: at("near"), stores: [{ id: "keep0002", name: "", dest: at("keep") }], more: [{ id: "cloud001", dest: "", drive: drive("many") }, { id: "cloud002", dest: "", drive: drive("more") }] }), card("bare", { drive: drive("bare", { files: true }), method: "copy" })] }));

// The smallest part is a whole GB, too much to make up here: one of that size is small in this test.
const { floor } = Math;
Math.floor = (n) => (n === 1024 ** 3 ? 150_000 : floor(n));

const { JobsController } = require("../dist/server/jobs.controller.js"), controller = new JobsController();
const { read, readHistory, shared, update } = lib("store"), { start } = lib("engine"), { fetchIt } = lib("download"), { openLocked, lockZip } = lib("lock"), { mask } = lib("log"), { list } = lib("job-list"), { drillNow } = lib("drill"), { formOf } = lib("job-form");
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
  const { files: [picked] } = await lib("explore-zip").zipFile(inZip(found.entry.path, "note.txt")); // what the phone takes out
  assert.equal(String(await all(await picked.bit.open())), "made up");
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
// ---- On the way into a permanent cloud ----

const { ship, shipBatch, shipThere, shipView } = lib("ship"), { fileOf } = lib("steps");
const wish = (entry, more) => ({ id: "flat", from: "first", name: fileOf(entry.message), pc: "", to: "", depot: "perm", ...more });
const ended = async (id) => { while (!shipView(id)?.ended) await new Promise((done) => setTimeout(done, 30)); await new Promise((done) => setTimeout(done, 50)); return shipView(id).ended; };
const next = async (id) => { await writeFile(at("source", "new.txt"), randomBytes(8)); await new Promise((done) => setTimeout(done, 1100)); return back(id); };
const unlockedOf = async (data, pass = FIRST) => all(await (await openLocked([bitOf(data)], [pass])).open());
const clear = async () => { assert.deepEqual(await readdir(at("data", "parcels")).catch(() => []), []); assert.ok(!(await readdir(at("temp")).catch(() => [])).length); };
const mine = async (id) => (await read()).guests.filter((g) => g.job.id === id);

test("a copy from a folder goes into a permanent cloud with the password, and one that was there stays as it is", async () => {
  const old = await back("flat"), before = fileOf(old.message), raw = await readFile(at("flat", before));
  await ship(wish(old), "delete", false);
  assert.equal((await ended("flat")).text, "백업 파일 복사 완료");
  const [[plainKey, plain]] = sent("perm/");
  assert.match(plainKey, /\d{6}\.zip$/); // no password yet
  assert.deepEqual(plain, raw);
  await save("flat", { lock: "yes", lockPass: FIRST, lockAgain: FIRST });
  const entry = await next("flat"), name = fileOf(entry.message), zip = await readFile(at("flat", name));
  assert.match(name, /\.zip$/);
  await ship(wish(entry), "delete", false);
  assert.deepEqual([(await ended("flat")).text, sent("perm/").length], ["백업 파일 복사 완료", 2]);
  const [key, data] = sent("perm/").find(([k]) => k !== plainKey), guest = (await mine("flat")).find((g) => g.name !== before);
  assert.ok(key.endsWith(`/${name}.age`));
  assert.deepEqual(await unlockedOf(data), zip);
  assert.deepEqual([guest.name, guest.bytes, guest.made], [`${name}.age`, data.length, entry.at]);
  assert.equal(data.length, lib("lock").lockedSize(zip.length));
  assert.deepEqual(cloud.get(plainKey), plain);
  await clear();
  // It is known as that backup, and is given out as it was.
  assert.equal((await lib("shelf-pages").madeBy("flat", [guest.name])).made[0].entry?.at, entry.at);
  const { found } = await lib("disk-moves").downloadCopy("flat", `guest ${guest.id}`, guest.name), its = await lib("lock").given(found, "flat");
  assert.deepEqual([its.name, await all(await its.files[0].bit.open())], [name, zip]);
  // Once more: it is there. What is told of it can be compared with the one here.
  await assert.rejects(ship(wish(entry), "delete", false), /이미 그 저장소에 있음/);
  const look = await shipThere(wish(entry), "delete");
  assert.deepEqual([look.there.bytes, look.sent.bytes, look.same], [zip.length, zip.length, undefined]);
  // One that somebody locked there is not overwritten, and its note goes when it does.
  const marks = lib("file-marks"), spot = { job: "flat", place: `guest ${guest.id}`, name: guest.name };
  await marks.setMark(spot, { id: "flat", name: "flat" }, { note: "made up", lock: true });
  await assert.rejects(ship(wish(entry, { over: look.there.mark }), "delete", false), new RegExp(marks.KEEPS.slice(0, 6)));
  await marks.setMark(spot, { id: "flat", name: "flat" }, { lock: false });
  // Overwritten only when it is asked for.
  await ship(wish(entry, { over: look.there.mark }), "delete", false);
  assert.ok((await ended("flat")).good);
  const [now, ...more] = sent("perm/").filter(([k]) => k.endsWith(`${name}.age`));
  assert.equal(more.length, 0);
  assert.notDeepEqual(now[1], data);
  assert.deepEqual(await unlockedOf(now[1]), zip);
  assert.equal((await mine("flat")).length, 2);
  assert.deepEqual((await read()).marks ?? [], []);
  await marks.setMark({ job: "flat", place: "first", name }, { id: "flat", name: "flat" }, { note: "goes along" });
  // Moving what is there already: compared without its password, also one from before it had any.
  for (const one of [entry, old]) {
    await ship(wish(one), "delete", true);
    assert.equal((await ended("flat")).text, "이미 있어 원본만 삭제");
  }
  assert.deepEqual([sent("perm/").length, cloud.get(plainKey)], [2, plain]);
  assert.deepEqual((await read()).marks.map((m) => [m.name, m.note]), [[`${name}.age`, "goes along"]]);
  assert.deepEqual((await readdir(at("flat"))).filter((n) => n.endsWith(".zip")), []);
  await clear();
});

test("moving several, a password that is not there, and one that does not fit", async () => {
  const a = await next("flat"), b = await next("flat"), raw = await readFile(at("flat", fileOf(a.message))), count = sent("perm/").length;
  await shipBatch(wish(a), [a, b].map((e) => ({ name: fileOf(e.message), from: "first" })), "delete", true, false);
  assert.equal((await ended("flat")).text, "2개 이동");
  assert.equal(sent("perm/").length, count + 2);
  assert.deepEqual(await unlockedOf(sent("perm/").find(([k]) => k.endsWith(`${fileOf(a.message)}.age`))[1]), raw);
  assert.deepEqual((await readdir(at("flat"))).filter((n) => n.endsWith(".zip")), []);
  // The one there is another one: the original stays.
  const c = await next("flat"), name = fileOf(c.message);
  await ship(wish(c), "delete", false); await ended("flat");
  await update((d) => { d.jobs.find((j) => j.id === "flat").lock.passes = []; });
  const d = await next("flat");
  await assert.rejects(ship(wish(d), "delete", false), /클라우드 백업 암호 필요/);
  await update((d) => { d.jobs.find((j) => j.id === "flat").lock.passes = [FIRST]; });
  const file = at("flat", name), { mtime, atime } = await stat(file), other = await readFile(file); other[other.length >> 1] ^= 1;
  await writeFile(file, other); await utimes(file, atime, mtime);
  await ship(wish(c), "delete", true).then(() => ended("flat"), (e) => ({ good: false, text: e.message })).then((end) => assert.equal(end.good, false, end.text));
  assert.ok((await readdir(at("flat"))).includes(name));
  assert.ok(!JSON.stringify((await read()).acts ?? []).includes(FIRST));
  await clear();
});

test("what is kept by itself goes up locked, counts, and goes away again", async () => {
  await save("late", { lock: "yes", lockPass: SECOND, lockAgain: SECOND });
  const since = new Date(Date.now() - 400 * 86_400_000).toISOString(), { archiveDue } = lib("archive");
  await update((d) => { d.jobs.find((j) => j.id === "late").archive = { line: { every: "week", keep: 1, since } }; });
  const first = await back("late"), state = async () => (await read()).archived?.late?.line;
  const until = async (fits) => { for (let i = 0; i < 300; i++) { const one = await state(); if (one && fits(one)) return one; await archiveDue(); await new Promise((done) => setTimeout(done, 50)); } assert.fail(JSON.stringify(await state())); };
  const one = await until((s) => s.files.length === 1);
  assert.equal(one.files[0].name, `${fileOf(first.message)}.age`);
  assert.deepEqual(await unlockedOf(sent("auto/")[0][1], SECOND), await readFile(at("late", fileOf(first.message))));
  // A week later: the next one comes, and only as many stay as are wanted.
  const Real = Date;
  globalThis.Date = class extends Real { constructor(...of) { if (of.length) super(...of); else super(Real.now() + 7 * 86_400_000); } static now() { return Real.now() + 7 * 86_400_000; } };
  try {
    const second = await next("late"), now = await until((s) => s.last.name === fileOf(second.message) && s.files.length === 1);
    assert.equal(now.files[0].name, `${fileOf(second.message)}.age`);
    for (let i = 0; i < 100 && sent("auto/").length > 1; i++) await new Promise((done) => setTimeout(done, 30));
    const [[key, data], ...others] = sent("auto/");
    assert.ok(key.endsWith(now.files[0].name) && !others.length);
    assert.deepEqual(await unlockedOf(data, SECOND), await readFile(at("late", fileOf(second.message))));
    assert.deepEqual((await mine("late")).map((g) => g.name), [now.files[0].name]);
  } finally { globalThis.Date = Real; }
});

test("when what happened cannot be written down, the next try puts that right", async () => {
  const Real = Date, { archiveAfter } = lib("archive"), line = async () => (await read()).archived?.late?.line, { rename } = disk;
  let ahead = 7, nth = -1, hit;
  globalThis.Date = class extends Real { constructor(...of) { if (of.length) super(...of); else super(Real.now() + ahead * 86_400_000); } static now() { return Real.now() + ahead * 86_400_000; } };
  // The settings cannot be replaced once: at the first change after the upload began, at the second, and so on.
  disk.rename = async (from, to) => { if (nth >= 0 && String(to).endsWith("backups.json") && nth-- === 0) { hit = true; throw Object.assign(new Error("made up"), { code: "EIO" }); } return rename(from, to); };
  try {
    for (let k = 0; k < 3; k++) {
      ahead += 7;
      hit = false;
      await update((d) => { delete d.jobs.find((j) => j.id === "late").archive; });
      const entry = await next("late"), name = fileOf(entry.message);
      await new Promise((done) => setTimeout(done, 300));
      await update((d) => { d.jobs.find((j) => j.id === "late").archive = { line: { every: "week", keep: 1, since: new Real(0).toISOString() } }; });
      nth = k;
      for (let i = 0; i < 200 && (await line())?.last?.name !== name; i++) { await archiveAfter("late").catch(() => {}); await new Promise((done) => setTimeout(done, 100)); }
      nth = -1;
      const its = sent("auto/").filter(([key]) => key.endsWith(`/${name}.age`)), known = (await mine("late")).filter((g) => g.name === `${name}.age`);
      assert.ok(hit);
      assert.deepEqual([(await line())?.last?.name, its.length, known.length], [name, 1, 1], `change ${k}`);
      assert.deepEqual(await unlockedOf(its[0][1], SECOND), await readFile(at("late", name)));
    }
  } finally { globalThis.Date = Real; disk.rename = rename; }
});
