// Run after build with node --test scripts/phone-send.test.mjs. Only made-up files. The other PC is this program itself.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc", NAME = "Sample-20261230-100000.zip";
const root = await realpath(await mkdtemp(join(tmpdir(), "fake-phone-send-")));
process.env.BACKUP_DATA_DIR = join(root, "data");
process.env.PORT = "3997";
const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
const mock = (name, other) => { require.cache[require.resolve("../dist/lib/" + name + ".js")] = { loaded: true, exports: { ...lib(name), ...other } }; };
const levels = [];
let old = false;
mock("pcs", { farView: () => ({ online: true }), stateOf: () => undefined, through: async (id, level, method, url, said) => {
  assert.deepEqual([id, method, url], [FAR, "POST", "/api/jobs/phone-explore"]);
  levels.push([said.body.act, level]);
  const { owner, body } = JSON.parse(JSON.stringify(said));
  if (old) return { status: 200, body: { why: "권한 없음" } };
  return { status: 200, body: JSON.parse(JSON.stringify(await lib("relay-explore").explorePeer(body, owner, "Phone", () => true))) };
} });
for (const name of ["relay-pcs", "relay-files", "relay-explore"]) delete require.cache[require.resolve("../dist/lib/" + name + ".js")];
// The address of this machine in a network at home, which the real check wants.
const home = Object.values(networkInterfaces()).flat().find((n) => n.family === "IPv4" && !n.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))?.address;

test("files of a phone go into a permanent store", { skip: !home && "no network at home" }, async (t) => {
  const { takePhoneSend } = lib("relay-send"), { exploreOrder, exploreRead } = lib("relay-explore"), { read, readActs } = lib("store"), { stale } = lib("explore"), { phoneRead } = lib("relay-read"), { settleSends } = lib("phone-send");
  const server = http.createServer((req, res) => { if (!takePhoneSend(req, res)) res.writeHead(404).end(); });
  await new Promise((done) => server.listen(0, "0.0.0.0", done));
  const { port } = server.address();
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(root, { recursive: true, force: true }); });

  const dest = join(root, "one"), shelf = join(root, "shelf"), card = join(shelf, "Sample"), photos = join(shelf, "Photos"), source = join(root, "source"), outside = join(root, "outside");
  for (const dir of [dest, card, photos, source, outside, join(root, "data", "history")]) await mkdir(dir, { recursive: true });
  const entry = { message: NAME, ok: true, at: new Date(Date.now() - 864e5).toISOString(), size: 3, durationMs: 10, names: { first: NAME } };
  await writeFile(join(dest, NAME), "abc");
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source, snapshots: [NAME] }));
  await writeFile(join(root, "data", "history", "card.jsonl"), JSON.stringify(entry) + "\n");
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] }, jobs: [{ id: "card", name: "Sample", source, dest, type: "folder", method: "zip", keep: 1, enabled: false, stores: [{ id: "store", name: "", dest: shelf, depot: { id: "far", sub: "Sample" } }] }], state: {}, logs: { card: [entry] }, depots: [{ id: "far", name: "Far", dest: shelf, copy: true }], notify: { phone: { show: true, files: true, list: [] } } }));

  let may = true;
  const act = async (body, pc = PC) => exploreOrder(await read(), { pc, explore: true, act: "send", ...body }, "phone", "폰 (Test)", undefined, () => may);
  const call = (method, way, body, host = home) => new Promise((done, no) => {
    const req = http.request({ host, port, method, path: "/api/phone-send/" + way, headers: body ? { "content-length": body.length } : {} }, async (res) => { let text = ""; for await (const c of res) text += c; done({ status: res.statusCode, ...(text && JSON.parse(text)) }); });
    req.on("error", no).end(body);
  });
  const sum = (data) => createHash("sha256").update(data).digest();
  const put = (pass, n, data, from = 0, more = "", hash = sum(data)) => call("PUT", `${pass}/${n}?from=${from}${more}`, Buffer.concat([data.subarray(from), hash]));
  const settled = async (pass, n) => { for (;;) { const its = await call("GET", `${pass}/${n}`); if (its.now !== "checks") return its; await wait(20); } };
  const left = (dir) => readdirSync(dir).filter((name) => name.startsWith(".receiving-"));
  const ask = async (path) => (await exploreRead(await read(), { pc: PC, ask: "list", path })).data;
  const small = randomBytes(1000), large = randomBytes(5 * 1024 * 1024 + 7), at = Date.parse("2026-05-01T10:00:00Z");

  // Where they may go: into a permanent store, but not among the backup files of a card, and never outside.
  assert.deepEqual([(await ask(shelf)).send, (await ask(photos)).send], ["", ""]);
  for (const [dir, why] of [[card, /백업 카드가 저장하는 폴더/], [dest, /영구 저장소에만/], [outside, /저장소 밖/], [join(shelf, "..", "outside"), /저장소 밖/], ["cloud:x", /클라우드/], [join(shelf, "gone"), /./]]) await assert.rejects(act({ to: dir, files: [["a.jpg", 1]] }), why, dir);
  assert.match((await ask(card)).send, /백업 카드/);
  await symlink(outside, join(shelf, "link"), "junction");
  await assert.rejects(act({ to: join(shelf, "link"), files: [["a.jpg", 1]] }), /저장소 밖/);
  for (const act_ of ["sendPiece", "sendFinish", "sendEnd"]) await assert.rejects(act({ act: act_, pass: "x" }));

  // Names and sizes that cannot be, one by one.
  const odd = await act({ to: photos, files: [["../a.jpg", 1], ["a/b.jpg", 1], ["backup-dashboard.json", 1], ["big.mp4", 21 * 1024 ** 3], ["ok.jpg", 1], ["OK.jpg", 1]] });
  assert.deepEqual(odd.files.map((f) => f.n), [0, 1, 2, 3, 5]);
  assert.match(odd.files[3].no, /20GB/);
  assert.equal((await call("PUT", odd.pass + "/0?from=0", Buffer.alloc(33))).status, 409);
  await call("DELETE", odd.pass);

  for (const pc of [PC, FAR]) {
    stale();
    const one = await act({ to: photos, files: [["a.jpg", small.length, at], ["b.mp4", large.length], ["empty.txt", 0]] }, pc);
    assert.deepEqual([one.state, one.files, one.title, one.addresses.length > 0], ["ok", [], "Far / Photos", true]);
    // Only with the pass, and only in the same network.
    assert.equal((await call("GET", "6f9619ff-8b86-4d01-b42d-00cf4fc964ff/0")).status, 401);
    assert.equal((await call("GET", one.pass + "/0", undefined, "127.0.0.1")).status, 401);
    may = false;
    assert.equal((await put(one.pass, 0, small)).status, 401);
    may = true;
    assert.equal((await put(one.pass, 0, small)).status, 200);
    assert.equal((await settled(one.pass, 0)).now, "done");
    assert.ok(small.equals(await readFile(join(photos, "a.jpg"))));
    assert.equal((await stat(join(photos, "a.jpg"))).mtimeMs, at);
    await put(one.pass, 2, Buffer.alloc(0));
    assert.equal((await settled(one.pass, 2)).now, "done");

    // The line breaks off in the middle: it goes on from there.
    await new Promise((done) => { const s = net.connect(port, home, () => s.write(`PUT /api/phone-send/${one.pass}/1?from=0 HTTP/1.1\r\nHost: x\r\nContent-Length: ${large.length + 32}\r\n\r\n`, () => s.write(large.subarray(0, 3_000_000), () => setTimeout(() => { s.destroy(); done(); }, 200)))); s.on("error", () => {}); });
    const { has, now } = await call("GET", one.pass + "/1");
    assert.ok(has > 1_000_000 && has <= 3_000_000 && now === "takes", String(has));
    assert.ok(!existsSync(join(photos, "b.mp4")) && left(photos).length === 1);
    // Not where it ended. Windows may drop the line before the answer is read, and then the phone asks again.
    assert.equal((await put(one.pass, 1, large, has - 1).catch((e) => ({ status: e.code === "ECONNRESET" ? 409 : e.code }))).status, 409);
    assert.equal((await put(one.pass, 1, large, has)).status, 200);
    assert.equal((await settled(one.pass, 1)).now, "done");
    assert.ok(large.equals(await readFile(join(photos, "b.mp4"))));
    assert.deepEqual([(await call("DELETE", one.pass)).status, left(photos), (await call("GET", one.pass + "/0")).status], [200, [], 401]);

    // What is there already stays, unless it is said, and only the very one that was seen goes.
    const two = await act({ to: photos, files: [["A.JPG".toLowerCase(), 5], ["b.mp4", 6], ["new.jpg", 7]] }, pc), other = Buffer.from("other"), six = Buffer.from("sixsix");
    assert.deepEqual(two.files.map((f) => [f.n, f.there.size]), [[0, small.length], [1, large.length]]);
    await put(two.pass, 0, other);
    assert.match((await settled(two.pass, 0)).why, /이미 있음/);
    assert.ok(small.equals(await readFile(join(photos, "a.jpg"))));
    await put(two.pass, 1, six, 0, "&over=1");
    assert.equal((await settled(two.pass, 1)).now, "done");
    assert.equal(await readFile(join(photos, "b.mp4"), "utf8"), "sixsix");
    // Not what was sent: it never gets its name.
    await put(two.pass, 2, Buffer.from("seven77"), 0, "", sum(other));
    assert.match((await settled(two.pass, 2)).why, /원본과 다름/);
    assert.ok(!existsSync(join(photos, "new.jpg")));
    await call("DELETE", two.pass);

    const three = await act({ to: photos, files: [["b.mp4", 6]] }, pc);
    await writeFile(join(photos, "b.mp4"), "changed meanwhile");
    await put(three.pass, 0, six, 0, "&over=1");
    assert.match((await settled(three.pass, 0)).why, /바뀜/);
    assert.equal(await readFile(join(photos, "b.mp4"), "utf8"), "changed meanwhile");
    // Given up in the middle: nothing is left.
    await call("DELETE", three.pass);
    assert.deepEqual(left(photos), []);
    for (const name of readdirSync(photos)) await rm(join(photos, name));
  }
  assert.ok(levels.every(([act, level]) => level === (act === "sendFinish" ? level : "edit")) && levels.some(([act, level]) => act === "sendFinish" && level === "delete"));

  // No card counts them, and one that has the name of a backup file is not overwritten.
  const before = (await phoneRead(await read(), { what: "files", by: "file", page: 1 })).total;
  const last = await act({ to: shelf, files: [[NAME, small.length]] });
  await put(last.pass, 0, small);
  assert.equal((await settled(last.pass, 0)).now, "done");
  await call("DELETE", last.pass);
  stale();
  assert.equal((await phoneRead(await read(), { what: "files", by: "file", page: 1 })).total, before);
  assert.ok((await ask(shelf)).entries.find((e) => e.name === NAME).no.delete);

  // All of a phone, in the folders that it has there.
  const phone = { id: "phone-id-0001", name: "My: Phone" }, NOTE = ".backup-dashboard-phone.json", list = async (pass, files) => call("POST", pass + "/list", Buffer.from(JSON.stringify({ files })));
  const many = join(shelf, "Phones"), DAY = 864e5;
  await mkdir(join(many, "My Phone"), { recursive: true }); // of somebody else
  await assert.rejects(act({ act: "mirror", to: dest, phone }), /영구 저장소에만/);
  await assert.rejects(act({ act: "mirror", to: many, phone: { id: "../x", name: "a" } }), /폰 이름/);
  for (const pc of [PC, FAR]) {
    const mine = { ...phone, id: phone.id + pc }, files = [["DCIM/Camera/a.jpg", small.length, at], ["DCIM/Camera/b.mp4", large.length, at], ["Download/한글 파일.txt", 3, at]];
    const one = await act({ act: "mirror", to: many, phone: mine }, pc), dir = one.path;
    assert.deepEqual([one.state, dir, one.title, one.addresses.length > 0], ["ok", join(many, "My Phone 2"), "Far / Phones / My Phone 2", true]);
    const first = await list(one.pass, files);
    assert.deepEqual([first.need, first.no], [[[0, 0], [1, 1], [2, 2]], []]);
    assert.deepEqual((await list(one.pass, files)).need, first.need); // asked again
    assert.deepEqual(readdirSync(dir), [NOTE]);
    for (const [n, data] of [small, large, Buffer.from("abc")].entries()) { assert.equal((await put(one.pass, n, data)).status, 200); assert.equal((await settled(one.pass, n)).now, "done"); }
    assert.ok(large.equals(await readFile(join(dir, "DCIM", "Camera", "b.mp4"))) && (await stat(join(dir, "Download", "한글 파일.txt"))).mtimeMs === at);
    assert.deepEqual((await list(one.pass, files)).need, []);
    // What cannot be, and never out of the folder of the phone.
    await symlink(outside, join(dir, "link"), "junction");
    const bad = await list(one.pass, [["../a.jpg", 1, at], ["/a.jpg", 1, at], ["link/a.jpg", 1, at], [NOTE, 1, at], ["DCIM/Camera", 1, at], ["DCIM/Camera/a.jpg/x", 1, at], ["dcim/camera/A.JPG", 1, at], ["a\\..\\b", 1, at], ["big", 21 * 1024 ** 3, at], ["new/c.jpg", 2, at], ["NEW/c.jpg", 2, at]]);
    assert.deepEqual([bad.need, bad.no.map(([i]) => i)], [[[9, 3]], [0, 1, 2, 3, 4, 5, 6, 7, 8, 10]], JSON.stringify(bad));
    assert.match(bad.no[2][1], /링크/);
    // A folder that becomes a link after the list.
    await symlink(outside, join(dir, "new"), "junction");
    await put(one.pass, 3, Buffer.from("cc"));
    assert.match((await settled(one.pass, 3)).why, /링크/);
    await rm(join(dir, "new"));
    assert.deepEqual([readdirSync(outside), left(dir)], [[], []]);
    assert.equal((await call("DELETE", one.pass)).status, 200);

    // Another time: found by what is in the folder, whatever it is called now. Gone on the phone stays here.
    const { rename, utimes } = await import("node:fs/promises"), moved = join(many, "Renamed " + pc.slice(0, 4)), cam = join(moved, "DCIM", "Camera");
    await rename(dir, moved);
    const two = await act({ act: "mirror", to: many, phone: { ...mine, name: "Other" } }, pc), other = Buffer.from("edited");
    assert.equal(two.path, moved);
    const next = await list(two.pass, [["DCIM/Camera/a.jpg", other.length, at + DAY], ["DCIM/Camera/b.mp4", large.length, at + DAY], ["Download/한글 파일.txt", 3, at + 1500]]);
    assert.deepEqual(next.need, [[0, 0], [1, 1]]);
    for (const [n, data] of [other, large].entries()) { await put(two.pass, n, data); assert.equal((await settled(two.pass, n)).now, "done"); }
    const local = new Date(at), kept = `a (${local.getFullYear()}-05-${String(local.getDate()).padStart(2, "0")} ${String(local.getHours()).padStart(2, "0")}00).jpg`;
    assert.deepEqual(readdirSync(cam).sort(), [kept, "a.jpg", "b.mp4"].sort());
    assert.ok(small.equals(await readFile(join(cam, kept))) && other.equals(await readFile(join(cam, "a.jpg"))) && (await stat(join(cam, "b.mp4"))).mtimeMs === at + DAY);
    // Once more the same old one: no name is taken twice.
    await utimes(join(cam, "a.jpg"), new Date(at), new Date(at));
    const again = await list(two.pass, [["DCIM/Camera/a.jpg", 3, at + 2 * DAY]]);
    await put(two.pass, again.need[0][1], Buffer.from("xyz"));
    assert.equal((await settled(two.pass, again.need[0][1])).now, "done");
    assert.ok(readdirSync(cam).includes(kept.replace(").jpg", " 2).jpg")));
    // Broken off, and begun anew by the phone: the old pass is over and leaves nothing half.
    const half = await list(two.pass, [["x.bin", large.length, at]]);
    await new Promise((done) => { const s = net.connect(port, home, () => s.write(`PUT /api/phone-send/${two.pass}/${half.need[0][1]}?from=0 HTTP/1.1\r\nHost: x\r\nContent-Length: ${large.length + 32}\r\n\r\n`, () => s.write(large.subarray(0, 3_000_000), () => setTimeout(() => { s.destroy(); done(); }, 200)))); s.on("error", () => {}); });
    await call("GET", `${two.pass}/${half.need[0][1]}`);
    assert.equal(left(moved).length, 1);
    const three = await act({ act: "mirror", to: many, phone: mine }, pc);
    assert.deepEqual([three.path, left(moved), (await call("GET", two.pass + "/0")).status], [moved, [], 409]);
    // Much at once, in several lists.
    const all = Array.from({ length: 1000 }, (_, i) => [`many/${i % 7}/${i}.jpg`, i, at]);
    assert.equal((await list(three.pass, all)).need.length, 1000);
    assert.deepEqual((await list(three.pass, all.map(([name, size]) => ["b" + name, size, at]))).need.at(-1), [999, 1999]);
    await put(three.pass, 1005, Buffer.from("12345"));
    assert.equal((await settled(three.pass, 1005)).now, "done");
    assert.equal((await list(three.pass, [...all, all[0]])).status, 409);
    assert.notEqual((await list(three.pass, [["x".repeat(600 * 1024), 1, at]]).catch(() => ({ status: 0 }))).status, 200);
    await call("DELETE", three.pass);
    assert.ok(existsSync(join(moved, "bmany", "5", "5.jpg")));
    stale();
  }
  old = true;
  await assert.rejects(act({ act: "mirror", to: many, phone }, FAR), /버전업/);
  old = false;
  const told = (await readActs()).map((a) => a.text).filter((one) => one.startsWith("폰 백업"));
  assert.deepEqual(told.sort(), ["폰 백업, 새 파일 1개", "폰 백업, 새 파일 2개", "폰 백업, 새 파일 3개, 실패 1개"].flatMap((one) => [one, one]));
  const half = "11111111-2222-4333-8444-666666666666";
  await writeFile(join(many, `.receiving-${half}-12`), "half");
  await writeFile(join(root, "data", "phone-sends", half + ".json"), JSON.stringify({ dir: many }));
  await settleSends();
  assert.deepEqual(left(many), []);

  // Cut off by a new start: what was not whole goes, and nothing else.
  const pass = "11111111-2222-4333-8444-555555555555", work = join(photos, `.receiving-${pass}-0`);
  await writeFile(work, "half");
  await writeFile(join(photos, "mine.txt"), "mine");
  await writeFile(join(root, "data", "phone-sends", pass + ".json"), JSON.stringify([work, join(photos, "mine.txt")]));
  await settleSends();
  assert.deepEqual(readdirSync(photos), ["mine.txt"]);
  const acts = (await readActs()).filter((a) => a.text.startsWith("폰 파일 받음"));
  assert.ok(acts.some((a) => a.text === "폰 파일 받음 3개") && acts.some((a) => a.text === "폰 파일 받음 1개, 실패 2개"), JSON.stringify(acts.map((a) => a.text)));
});
