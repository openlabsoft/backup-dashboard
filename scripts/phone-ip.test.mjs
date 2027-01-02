// Run after build with node --test scripts/phone-ip.test.mjs. A made-up phone that comes to this program itself, without Firebase: whatever would go to the internet fails here.
import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, createHash, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await realpath(await mkdtemp(join(tmpdir(), "fake-phone-ip-"))), at = (...p) => join(root, ...p);
let handle = (_, res) => res.end();
const server = http.createServer((req, res) => handle(req, res));
await new Promise((done) => server.listen(0, "0.0.0.0", done));
Object.assign(process.env, { BACKUP_DATA_DIR: at("data"), PORT: String(server.address().port) });
globalThis.fetch = async () => { throw new Error("no internet"); };
const lib = (name) => createRequire(import.meta.url)(`../dist/lib/${name}.js`);
// The way over Firebase never answers, as without internet.
const other = lib("relay-cloud");
createRequire(import.meta.url).cache[createRequire(import.meta.url).resolve("../dist/lib/relay-cloud.js")].exports = { ...other, cloud: () => new Promise(() => {}), disconnect() {}, revoke: async () => {} };
const home = Object.values(networkInterfaces()).flat().find((n) => n.family === "IPv4" && !n.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))?.address;

// ---- What the app does
const lock = (key, name, data) => { const nonce = randomBytes(12), c = createCipheriv("aes-256-gcm", Buffer.from(key, "base64url"), nonce); c.setAAD(Buffer.from(name)); return Buffer.concat([nonce, c.update(data), c.final(), c.getAuthTag()]); };
const unlock = (key, name, box) => { const c = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64url"), box.subarray(0, 12)); c.setAAD(Buffer.from(name)); c.setAuthTag(box.subarray(-16)); return Buffer.concat([c.update(box.subarray(12, -16)), c.final()]); };
const seal = (key, name, value) => lock(key, name, JSON.stringify(value)).toString("base64url"), unseal = (key, name, box) => JSON.parse(unlock(key, name, Buffer.from(box, "base64url")));
const heard = []; // all that went over the line
function call(url, method, way, body, host) {
  return new Promise((done, no) => {
    const to = new URL(way, url);
    const req = http.request({ host: host ?? to.hostname, port: to.port, method, path: to.pathname + to.search, headers: body ? { "content-length": Buffer.byteLength(body) } : {} }, async (res) => { const all = []; for await (const c of res) all.push(c); const bytes = Buffer.concat(all); heard.push(bytes); done({ status: res.statusCode, headers: res.headers, bytes }); });
    if (body) heard.push(Buffer.from(body));
    req.on("error", no).end(body);
  });
}
const post = async (url, what, body, host) => { const { status, bytes } = await call(url, "POST", "/api/phone-ip/" + what, JSON.stringify(body), host); return { status, ...JSON.parse(bytes.toString() || "{}") }; };
async function pair(qr, more = {}) {
  const mine = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const reply = await post(qr.url, "pair", { code: qr.code, box: seal(qr.key, "ip-pair-request:" + qr.code, { v: 1, name: "Test phone", pub: mine.publicKey.export({ type: "spki", format: "der" }).toString("base64url"), ...more }) });
  if (reply.status !== 200) return reply;
  const { pcId, uid, pub } = unseal(qr.key, "ip-pair:" + qr.code, reply.box);
  const shared = diffieHellman({ privateKey: mine.privateKey, publicKey: createPublicKey({ key: Buffer.from(pub, "base64url"), format: "der", type: "spki" }) });
  return { status: 200, url: qr.url, pcId, uid, key: Buffer.from(hkdfSync("sha256", shared, Buffer.from(qr.key, "base64url"), `backup-dashboard ip ${qr.code} ${uid}`, 32)).toString("base64url") };
}
class Phone {
  constructor(its) { Object.assign(this, its, { n: 0, rev: 0, got: [], docs: {}, notices: [] }); }
  async open() {
    const n = randomBytes(16).toString("base64url");
    this.opening = { uid: this.uid, box: seal(this.key, "ip-open:" + this.uid, { v: 1, n }) };
    const reply = await post(this.url, "open", this.opening);
    if (reply.status !== 200) return reply.status;
    const { s, run, at, urls, far } = unseal(this.key, `ip-opened:${this.uid}:${n}`, reply.box);
    Object.assign(this, { s, run, n: 0, ahead: at - Date.now(), urls, far });
    return 200;
  }
  async ask(what) {
    const n = ++this.n, body = this.last = { s: this.s, n, box: seal(this.key, `ip-ask:${this.s}:${n}`, what) }, reply = await post(this.url, "ask", body);
    return { ...reply, ...(reply.box && { said: unseal(this.key, `ip-reply:${this.s}:${n}`, reply.box) }) };
  }
  async wait(most = 0, more) {
    const { status, said } = await this.ask({ do: "wait", run: this.run, after: this.rev, got: this.got, most, ...more });
    if (status !== 200) return status;
    this.rev = said.rev;
    this.got = said.notices.map(({ id }) => id);
    this.notices.push(...said.notices);
    for (const { doc, ...data } of said.docs) this.docs[doc] = data;
    return said;
  }
  async command(request, id = randomUUID(), at = Date.now() + this.ahead) {
    const { status, said } = await this.ask({ do: "command", id, at, box: seal(this.key, `pcs/${this.pcId}/commands/${id}`, { v: 1, at: new Date(at).toISOString(), ...request }) });
    return { id, status, state: said?.state };
  }
  async answer(id, good = () => true) {
    const doc = `pcs/${this.pcId}/answers/${id}`;
    for (let i = 0; i < 40; i++) {
      const its = this.docs[doc] && unseal(this.key, doc, this.docs[doc].box);
      if (its && good(its)) return its;
      await this.wait(500);
    }
    assert.fail("no answer");
  }
  state() {
    const path = `pcs/${this.pcId}/phones/${this.uid}/state`, { count } = this.docs[path + "/0"] ?? {};
    return count ? unseal(this.key, path, Array.from({ length: count }, (_, n) => this.docs[`${path}/${n}`].part).join("")) : undefined;
  }
}
test("a phone in the same network, without Firebase", { skip: !home && "no network at home", timeout: 120_000 }, async (t) => {
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(root, { recursive: true, force: true }); });
  const source = at("source"), dest = at("dest"), shelf = at("shelf"), NAME = "Sample-20261230-100000.zip", content = randomBytes(2 * 1024 * 1024 + 11);
  for (const dir of [source, dest, join(shelf, "Photos"), at("data", "history")]) await mkdir(dir, { recursive: true });
  await writeFile(join(dest, NAME), content);
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source, snapshots: [NAME] }));
  await writeFile(at("data", "history", "card.jsonl"), JSON.stringify({ message: NAME, ok: true, at: new Date(Date.now() - 864e5).toISOString(), size: content.length, durationMs: 10, names: { first: NAME } }) + "\n");
  await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs: [{ id: "card", name: "Secret card name", source, dest, type: "folder", method: "zip", keep: 5, enabled: false, stores: [{ id: "shelf", name: "", dest: shelf }] }], state: {} }));
  const { takePhoneIp } = lib("relay-ip"), { takePhoneSend } = lib("relay-send"), { takePhoneDownload } = lib("relay-download"), { saveNotify, linkDomain, notifyView, testNotify, forgetNotify } = lib("notify"), { invitePhone, forgetPhone } = lib("notify-phone"), { read, update, shared } = lib("store"), { startRelay, relayState } = lib("relay"), { settleDoor } = lib("phone-door");
  handle = (req, res) => {
    if (takePhoneSend(req, res) || takePhoneIp(req, res)) return;
    const file = takePhoneDownload(req.url, req.socket);
    if (!file) return void res.writeHead(401).end();
    res.writeHead(200, { "content-length": file.size, "x-name": encodeURIComponent(file.name) });
    file.from.pipe(res);
  };
  shared.changed = () => void read().then(relayState);
  const ran = [];
  startRelay(async (id, uid, started) => { ran.push([id, uid]); started(new Date().toISOString()); });
  const host = `${home}:${process.env.PORT}`, invite = async (way = "ip") => JSON.parse((await invitePhone(host, false, way)).text);
  const view = async () => { const d = await read(); return notifyView(d.notify, d.relay).phone; };

  // Off until somebody switches it on, and no key file is needed for it.
  await assert.rejects(invite());
  assert.equal((await post("http://" + host, "open", {})).status, 403);
  await saveNotify("phone", { ip: true });
  const qr = await invite();
  assert.deepEqual([qr.v, qr.way, qr.url], [3, "ip", "http://" + host]);
  assert.deepEqual([(await view()).hasKey, (await view()).ip.on], [false, true]);

  // Only the picture lets a phone in, and only once. Not from outside of the network.
  assert.equal((await pair({ ...qr, key: randomBytes(32).toString("base64url") })).status, 403);
  assert.equal((await post(qr.url, "pair", {}, "127.0.0.1")).status, 403);
  const phone = new Phone(await pair(qr));
  assert.equal(phone.status, 200);
  assert.equal((await pair(qr)).status, 403);
  assert.deepEqual((await view()).list.map(({ name, ip, paired }) => [name, ip, paired]), [["Test phone", true, true]]);
  assert.ok(!JSON.stringify(await view()).includes(phone.key));

  // Another phone goes over Firebase, and this one does not wait for it.
  await update((d) => { Object.assign(d.notify.phone, { key: { project: "fake-project", email: "x@example.com", privateKey: "made-up" } }).list.push({ id: "far", name: "Far phone", token: "x", mute: true, at: new Date().toISOString(), relay: { uid: "far", key: randomBytes(32).toString("base64url") } }); });
  // What the phone shows, and a question.
  assert.equal(await phone.open(), 200);
  for (let i = 0; i < 20 && !phone.state(); i++) await phone.wait(1000);
  assert.equal(phone.state().pcs[0].cards[0].name, "Secret card name");
  const files = await phone.command({ kind: "read", what: "explore", ask: "list", page: 1, pc: phone.pcId, path: shelf });
  assert.equal(files.state, "ok");
  assert.equal((await phone.answer(files.id)).state, "ok");

  // A new backup: refused until that is switched on, and with the same mark only made once.
  const wish = { kind: "add", pc: phone.pcId, source, dest: at("fresh"), days: 2, time: "03:00", keep: 2, name: "From the phone", once: randomUUID() }, asks = async (more) => phone.answer((await phone.command({ ...wish, ...more })).id);
  assert.deepEqual(await asks(), { v: 1, state: "refused", why: "폰에서 백업 추가 꺼짐" });
  await saveNotify("phone", { add: true });
  for (let i = 0; i < 20 && !phone.state().add; i++) await phone.wait(1000);
  assert.equal(phone.state().add, true);
  assert.deepEqual((await asks({ kind: "read", what: "add", page: 1 })).data, { stores: [] });
  assert.equal((await asks({ kind: "read", what: "explore", ask: "list", pick: true, page: 1, path: root })).data.pick, true);
  const looked = await asks({ check: true }), added = await asks();
  assert.deepEqual([looked.state, looked.id, added.state, added.name], ["ok", undefined, "ok", "From the phone"]);
  assert.equal((await asks()).id, added.id);
  assert.deepEqual([(await asks({ once: randomUUID() })).at, (await read()).jobs.length, (await read()).acts[0].by], ["to", 2, "폰 (Test phone)"]);

  // When a backup runs: looked at at any time, changed only when that is switched on.
  const plan = async (more) => phone.answer((await phone.command({ kind: "plan", pc: phone.pcId, card: added.id, enabled: true, weekdays: [1], time: "04:00", retry: 30, ...more })).id), seen = async () => (await plan({ kind: "read", what: "plan", page: 1 })).data;
  const { rev: mark, plan: its } = await seen();
  assert.deepEqual([phone.state().plan, its.days, its.time, (await plan({ rev: mark })).why], [false, 2, "03:00", "폰에서 백업 일정 변경 꺼짐"]);
  await saveNotify("phone", { plan: true });
  for (let i = 0; i < 20 && !phone.state().plan; i++) await phone.wait(1000);
  assert.equal((await plan({ rev: mark })).state, "ok");
  assert.deepEqual([(await seen()).plan, (await plan({ rev: mark, time: "05:00" })).now.plan.time, (await read()).acts[0].by], [{ enabled: true, weekdays: [1], time: "04:00", retry: 30 }, "04:00", "폰 (Test phone)"]);

  // A restore test: looked at at any time, begun only when that is switched on.
  const tries = async (more) => phone.answer((await phone.command({ kind: "drill", act: "now", pc: phone.pcId, card: "card", ...more })).id);
  assert.equal(phone.state().drill.can, false);
  assert.deepEqual(await tries(), { v: 1, state: "refused", why: "폰에서 복원 테스트 꺼짐" });
  assert.equal((await tries({ kind: "read", what: "drills", ask: "cards", page: 1 })).total, 2);
  await saveNotify("phone", { drill: true });
  for (let i = 0; i < 20 && !phone.state().drill.can; i++) await phone.wait(1000);
  const { rev } = phone.state().drill;
  assert.equal((await tries({ card: "none" })).why, "없는 백업");
  const followed = await phone.command({ kind: "read", what: "progress", drills: true, page: 1 });
  assert.deepEqual((await phone.answer(followed.id)).drills, { now: [], waits: [] });
  assert.deepEqual(await tries({ made: undefined }), { v: 1, state: "refused", why: (await tries({ kind: "read", what: "drills", ask: "ready", page: 1 })).data.why });
  assert.ok(rev && phone.state().cardPages);

  // The connection with another PC: cut only when that is switched on, and the state says so soon after.
  await update((d) => { d.pcs = { key: "k", list: [{ id: "worker", name: "Worker", secret: "s" }] }; });
  const cuts = async () => phone.command({ kind: "pcs", act: "cut", pc: "worker", side: "worker" });
  assert.deepEqual([phone.state().unlink, await phone.answer((await cuts()).id)], [false, { v: 1, state: "refused", why: "폰에서 PC 연결 끊기 꺼짐" }]);
  await saveNotify("phone", { unlink: true });
  for (let i = 0; i < 20 && !(phone.state().unlink && phone.state().pcs.length === 2); i++) await phone.wait(1000);
  assert.deepEqual([phone.state().unlink, phone.state().pcs.map(({ id, busy }) => [id, busy])], [true, [[phone.pcId, 0], ["worker", undefined]]]);
  const gone = await cuts();
  assert.deepEqual(await phone.answer(gone.id), { v: 1, state: "ok" });
  assert.equal((await phone.command({ kind: "pcs", act: "cut", pc: "worker", side: "worker" }, gone.id)).state, "known");
  for (let i = 0; i < 20 && phone.state().pcs.length > 1; i++) await phone.wait(1000);
  assert.deepEqual([phone.state().pcs.length, (await read()).acts[0].by], [1, "폰 (Test phone)"]);

  // A backup, and the same command once more: it is not done twice.
  const backup = await phone.command({ kind: "backup", card: "card", pc: phone.pcId });
  await phone.answer(backup.id);
  assert.deepEqual(ran, [["card", phone.uid]]);
  assert.equal((await phone.command({ kind: "backup", card: "card", pc: phone.pcId }, backup.id)).state, "known");
  assert.equal((await phone.command({ kind: "backup", card: "card", pc: phone.pcId }, undefined, Date.now() - 11 * 60_000)).state, "late");
  // What was heard is said again, and said in another session.
  const { last } = phone;
  assert.equal((await post(phone.url, "ask", last)).status, 409);
  assert.equal(await phone.open(), 200);
  assert.equal((await post(phone.url, "ask", { ...last, s: phone.s })).status, 401);
  assert.equal((await post(phone.url, "open", phone.opening)).status, 200); // leads nowhere
  await phone.wait();
  assert.equal(ran.length, 1);

  // A file to the phone.
  const list = await phone.command({ kind: "read", what: "files", page: 1, pc: phone.pcId, card: "card" }), rows = (await phone.answer(list.id)).data;
  const fid = JSON.stringify(rows).match(/"fid":"([\w-]{43})"/)?.[1];
  assert.ok(fid, JSON.stringify(rows));
  const load = await phone.command({ kind: "read", what: "download", page: 1, pc: phone.pcId, fid }), { state, data } = await phone.answer(load.id);
  assert.deepEqual([state, data.sealed, data.size], ["ok", true, content.length]);
  const sent = await call(phone.url, "GET", "/api/jobs/download/" + data.pass), LONG = 1024 * 1024 + 28, open = [];
  for (let i = 0, n = 0; i < sent.bytes.length; i += LONG, n++) open.push(unlock(phone.key, `ip-file:${data.pass}:${n}:${i + LONG >= sent.bytes.length ? 1 : 0}`, sent.bytes.subarray(i, i + LONG)));
  assert.ok(Buffer.concat(open).equals(content));
  assert.ok(!JSON.stringify(sent.headers).includes("Sample"));

  // A file of the phone. One that was changed on the way is not taken.
  const own = randomBytes(1024 * 1024 + 5), send = await phone.command({ kind: "files", explore: true, act: "send", pc: phone.pcId, to: join(shelf, "Photos"), files: [["holiday.jpg", own.length, Date.now()]] }), offer = await phone.answer(send.id);
  assert.deepEqual([offer.state, offer.sealed], ["ok", true], JSON.stringify(offer));
  const whole = Buffer.concat([own, createHash("sha256").update(own).digest()]), boxes = [];
  for (let i = 0, n = 0; i < whole.length; i += 1024 * 1024, n++) boxes.push(lock(phone.key, `ip-send:${offer.pass}:0:0:0:${n}:${i + 1024 * 1024 >= whole.length ? 1 : 0}`, whole.subarray(i, i + 1024 * 1024)));
  const body = Buffer.concat(boxes), bad = Buffer.from(body);
  bad[500] ^= 1;
  const way = `/api/phone-send/${offer.pass}/0`, put = (bytes, more = "") => call(phone.url, "PUT", `${way}?from=0${more}`, bytes).catch(() => ({ status: 0 }));
  assert.notEqual((await put(bad)).status, 200);
  assert.notEqual((await put(body, "&over=1")).status, 200);
  const taken = await put(body);
  assert.equal(taken.status, 200);
  assert.ok(unseal(phone.key, `ip-sent:${offer.pass}:0`, JSON.parse(taken.bytes).box));
  const there = () => readFile(join(shelf, "Photos", "holiday.jpg")).catch(() => undefined);
  for (let i = 0; i < 50 && !await there(); i++) await wait(50);
  assert.ok((await there()).equals(own));

  // All of the phone: the list of what it has is sealed too.
  const ask = await phone.command({ kind: "files", explore: true, act: "mirror", pc: phone.pcId, to: shelf, phone: { id: "phone-0001", name: "Phone" } }), mirror = await phone.answer(ask.id);
  assert.deepEqual([mirror.state, mirror.sealed, mirror.path], ["ok", true, join(shelf, "Phone")], JSON.stringify(mirror));
  const rows2 = Buffer.from(JSON.stringify({ files: [["DCIM/a.jpg", 3, Date.now()]] })), tellOf = (bytes) => call(phone.url, "POST", `/api/phone-send/${mirror.pass}/list`, bytes);
  assert.notEqual((await tellOf(rows2)).status, 200);
  const needs = await tellOf(lock(phone.key, `ip-send:${mirror.pass}:list:0:1`, rows2));
  assert.deepEqual(unseal(phone.key, `ip-sent:${mirror.pass}:list`, JSON.parse(needs.bytes).box), { need: [[0, 0]], no: [] });
  const abc = Buffer.from("abc");
  assert.equal((await call(phone.url, "PUT", `/api/phone-send/${mirror.pass}/0?from=0`, lock(phone.key, `ip-send:${mirror.pass}:0:0:0:0:1`, Buffer.concat([abc, createHash("sha256").update(abc).digest()])))).status, 200);
  const copied = () => readFile(join(shelf, "Phone", "DCIM", "a.jpg"), "utf8").catch(() => undefined);
  for (let i = 0; i < 50 && !await copied(); i++) await wait(50);
  await call(phone.url, "DELETE", `/api/phone-send/${mirror.pass}`);
  assert.equal(await copied(), "abc");

  // Notices lie here until the phone has them.
  await phone.wait();
  phone.notices = [];
  await testNotify("phone");
  assert.equal((await read()).relay.kept.length, 1);
  await phone.wait(0, { only: "notices", got: [] });
  assert.equal(phone.notices.length, 1);
  assert.ok(phone.notices[0].data.title);
  await phone.wait(0, { only: "notices" });
  assert.equal((await read()).relay.kept.length, 0);

  // Waiting ends when something is new.
  await phone.wait();
  const began = Date.now(), waits = phone.wait(20_000, { only: "notices" });
  await wait(200);
  await testNotify("phone");
  assert.equal((await waits).notices.length, 1);
  assert.ok(Date.now() - began < 5000);

  // Nothing of it can be read on the line.
  const line = Buffer.concat(heard).toString("latin1");
  for (const secret of ["Secret card name", "holiday", phone.key, qr.key]) assert.ok(!line.includes(secret), secret);

  // A phone connected once more takes its own place. Deleting the settings of Firebase leaves it.
  const again = new Phone(await pair(await invite(), { was: phone.uid }));
  assert.equal((await view()).list.length, 2);
  assert.equal(await phone.open(), 401);
  await forgetNotify("phone");
  assert.deepEqual((await view()).list.filter((p) => !p.leaving).map((p) => p.ip), [true]);
  assert.equal(await again.open(), 200);

  // From outside: by a port of its own, where nothing else of the dashboard is. The other one stays for the same network.
  const main = process.env.PORT, asks2 = async (url, way, method = "GET") => (await call(url, method, way, method === "POST" ? "{}" : undefined, "127.0.0.1")).status;
  // An address at home that is written down opens nothing, one outside does, with any port of the router.
  await assert.rejects(invite("own"));
  await saveNotify("phone", { own: "192.168.0.77:" + main });
  assert.deepEqual([(await view()).door, (await view()).ip.ownOn, (await view()).ip.out, (await invite("own")).url, (await invite("own")).far, (await invite()).url], ["closed", true, false, "http://192.168.0.77:" + main, undefined, "http://" + host]);
  await saveNotify("phone", { own: "203.0.113.5:40123" });
  const { port, door: is } = await view(), out = `http://127.0.0.1:${port}`;
  assert.deepEqual([is, port > +main], ["open", true]);
  for (const way of ["/", "/api/jobs", "/api/login", "/api/settings", "/api/phones/pair", "/api/phone-ip/here/" + "x".repeat(43), "/api/jobs/download/" + randomUUID()]) assert.equal(await asks2(out, way), 404, way);
  assert.equal(await asks2(out, "/api/login", "POST"), 404);
  assert.equal(await asks2("http://127.0.0.1:" + main, "/api/phone-ip/open", "POST"), 403);
  await assert.rejects(saveNotify("phone", { port: +main }));
  for (const own of ["256.1.1.1:80", "203.0.113.5", "203.0.113.5:0", "127.0.0.1:80", "example.com:80"]) await assert.rejects(saveNotify("phone", { own }), own);
  assert.deepEqual([(await view()).ip.own, (await view()).door], ["203.0.113.5:40123", "open"]);
  const far = await invite("own");
  assert.deepEqual([far.url, far.way, far.far], ["http://203.0.113.5:40123", "ip", true]);
  const away = new Phone(await pair({ ...far, url: out }));
  assert.equal(await away.open(), 200);
  assert.deepEqual([away.urls.at(-1), away.far, away.urls.includes("http://" + host)], ["http://203.0.113.5:40123", true, true]);
  // Its files go the same way, and one in two parts.
  const list2 = await away.command({ kind: "read", what: "files", page: 1, pc: away.pcId, card: "card" }), fid2 = JSON.stringify((await away.answer(list2.id)).data).match(/"fid":"([\w-]{43})"/)[1];
  const load2 = (await away.answer((await away.command({ kind: "read", what: "download", page: 1, pc: away.pcId, fid: fid2 })).id)).data;
  assert.equal(load2.addresses.at(-1), "http://203.0.113.5:40123");
  assert.equal((await call(out, "GET", "/api/jobs/download/" + load2.pass)).bytes.length, sent.bytes.length);
  const offer2 = await away.answer((await away.command({ kind: "files", explore: true, act: "send", pc: away.pcId, to: join(shelf, "Photos"), files: [["parts.jpg", own.length, Date.now()]] })).id, (its) => its.pass);
  const way2 = `/api/phone-send/${offer2.pass}/0`, first = own.subarray(0, 700_000), rest = Buffer.concat([own.subarray(700_000), createHash("sha256").update(own).digest()]);
  const one = await call(out, "PUT", way2 + "?from=0&part=1", lock(away.key, `ip-send:${offer2.pass}:0:0:0:part:0:1`, first));
  assert.deepEqual([one.status, unseal(away.key, `ip-sent:${offer2.pass}:0`, JSON.parse(one.bytes).box).has], [200, 700_000]);
  assert.equal((await call(out, "PUT", way2 + "?from=700000", lock(away.key, `ip-send:${offer2.pass}:0:700000:0:0:1`, rest))).status, 200);
  for (let i = 0; i < 50 && !await readFile(join(shelf, "Photos", "parts.jpg")).catch(() => 0); i++) await wait(50);
  assert.ok((await readFile(join(shelf, "Photos", "parts.jpg"))).equals(own));

  // A domain: taken when it leads to that port, never when the screen is behind it.
  let leads = main;
  globalThis.fetch = async (url) => { if (!leads) throw new Error("no way"); const { status, bytes } = await call("http://127.0.0.1:" + leads, "GET", new URL(url).pathname); return new Response(bytes, { status }); };
  for (const url of ["http://phone.example.com", "https://203.0.113.5", "https://phone.example.com/x", "phone"]) await assert.rejects(linkDomain({ url }), url);
  await assert.rejects(linkDomain({ url: "https://phone.example.com" }), /화면/);
  leads = 0;
  assert.equal((await linkDomain({ url: "phone.example.com" })).state, "unsure");
  assert.equal((await view()).web.on, false);
  leads = port;
  assert.equal((await linkDomain({ url: "phone.example.com" })).state, "ok");
  // Each has a switch of its own. Without the way at home a phone that is there gets in by the port for phones.
  await saveNotify("phone", { ip: false });
  assert.deepEqual([await away.open(), away.urls], [200, [`http://${host.replace(/:\d+$/, ":" + port)}`, "http://203.0.113.5:40123", "https://phone.example.com"]]);
  await saveNotify("phone", { ownOn: false });
  const named = JSON.parse((await invitePhone(host, false, "web")).text);
  assert.deepEqual([named.v, named.way, named.url, named.far], [3, "domain", "https://phone.example.com", true]);
  const web = new Phone(await pair({ ...named, url: out }));
  assert.equal(await web.open(), 200);
  assert.deepEqual(web.urls, ["https://phone.example.com"]);
  assert.equal(await asks2("http://" + host, "/api/phone-ip/open", "POST"), 403);
  assert.deepEqual((await view()).list.filter((p) => p.web).length, 1);
  await forgetPhone((await view()).list.find((p) => p.web).id);
  await forgetPhone((await view()).list.find((p) => p.ip).id); // the one from outside, the newest
  await saveNotify("phone", { web: false });
  assert.equal((await view()).door, "closed");
  await assert.rejects(asks2(out, "/"));
  await saveNotify("phone", { ip: true });
  assert.deepEqual([(await view()).door, (await view()).ip.ownOn], ["closed", false]);
  await saveNotify("phone", { ownOn: true });
  assert.equal((await view()).door, "open");
  // Settings from before, when both had one switch: the phones of both stay connected.
  for (const [own, out2, door] of [[undefined, true, "closed"], ["203.0.113.5:40123", true, "open"], ["203.0.113.5:40123", undefined, "open"], ["192.168.0.77:80", undefined, "closed"]]) {
    await update((d) => { d.notify.phone.ip = { on: true, own, out: out2 }; });
    await settleDoor();
    const its = await view();
    assert.deepEqual([its.door, its.port, its.ip.on, its.ip.ownOn], [door, port, true, !!own]);
  }
  await saveNotify("phone", { own: "" });
  assert.deepEqual([(await view()).ip.own, (await view()).ip.on], ["", true]);

  // Switched off nobody gets in, and a phone that was taken off never again.
  await saveNotify("phone", { ip: false });
  assert.equal(await again.wait(), 403);
  await saveNotify("phone", { ip: true });
  assert.equal(await again.open(), 200);
  await forgetPhone((await view()).list.find((p) => p.ip).id);
  assert.equal(await again.wait(), 401);
  assert.equal((await read()).relay.leaving.length, 0);

  // Guessing is slowed down.
  const guesses = [];
  for (let i = 0; i < 8; i++) guesses.push((await post("http://" + host, "open", { uid: randomUUID(), box: "x".repeat(60) })).status);
  assert.ok(guesses.includes(429));
});