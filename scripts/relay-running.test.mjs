// Run after build with node --test scripts/relay-running.test.mjs. Only made-up cards, phones and keys; nothing is sent: what would go to Google and Firestore is looked at here.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(tmpdir(), "fake-relay-running-")), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc";
Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3994", BACKUP_NOTIFY_WAITS: "1" });
test.after(() => rm(root, { recursive: true, force: true }));
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);

const pushed = [];
let broken = false;
globalThis.fetch = async (url, { body }) => {
  if (String(url).includes("oauth2")) return new Response(JSON.stringify({ access_token: "made-up", expires_in: 3600 }));
  if (broken) throw new Error("no internet");
  pushed.push(JSON.parse(body).message);
  return new Response("{}");
};
const answers = {}, real = lib("relay-cloud");
let arrive;
const time = (ms) => ({ toMillis: () => ms }), ref = (path) => ({ path, set: async ({ uid, box }) => { const id = path.split("/").at(-1); if (!id.startsWith("alive-")) (answers[id] ??= []).push(real.unseal(keys[uid], path, box)); return { writeTime: time(Date.now()) }; }, delete: async () => {} });
const fake = {
  time: () => "now", member: () => ({ get: async () => ({ exists: true, readTime: time(Date.now()) }), collection: () => ({ path: "state" }) }),
  answers: { doc: (id) => ref(`answers/${id}`), select: () => ({ get: async () => ({ docs: [] }) }) },
  commands: { onSnapshot: (on) => { arrive = on; return () => {}; } },
};
require.cache[require.resolve("../dist/lib/relay-cloud.js")].exports = { ...real, cloud: async () => fake, disconnect() {}, publish: async () => 1, revoke: async () => {} };
let farJob = { id: "far", name: "Far card", type: "folder", status: "ok", log: [] }, reply = { status: 400, body: { error: "이미 백업 중" } };
lib("pcs");
Object.assign(require.cache[require.resolve("../dist/lib/pcs.js")], { exports: { ...lib("pcs"), farView: () => ({ online: true }), stateOf: () => ({ jobs: [farJob] }), through: async () => reply } });
for (const key of Object.keys(require.cache)) if (/[\\/]lib[\\/](relay(-(?!cloud)\w+)?|notify(-\w+)?)\.js$/.test(key)) delete require.cache[key];

const keys = { one: randomBytes(32).toString("base64url"), two: randomBytes(32).toString("base64url") };
const phone = (id, relay = true) => ({ id, name: id, token: `token-${id}`, at: "2026-12-30T10:00:00.000Z", ...(relay && { relay: { uid: id, key: keys[id] } }) });
const key = { project: "fake-project", email: "x@example.com", privateKey: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) };
const card = (id) => ({ id, type: "folder", method: "zip", name: `Card ${id}`, source: join(root, "input"), dest: join(root, "place"), address: "", program: "", days: 1, time: "02:00", keep: 3, enabled: false });
for (const dir of ["data", "input", "place"]) await mkdir(join(root, dir));
await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] }, jobs: [card("a"), card("b")], state: {},
  notify: { language: "ko", chosen: true, phone: { on: true, show: true, run: true, files: true, key, list: [phone("one"), phone("two"), phone("plain", false)] } } }));
const { read, update, shared } = lib("store"), { startRelay, relayProgress } = lib("relay"), { nextWord, lasting, tellRunning } = lib("relay-running"), { tell } = lib("notify");
const until = async (good) => { for (let i = 0; i < 200; i++) { const it = await good(); if (it) return it; await wait(20); } assert.fail("did not come"); };
const took = (kind) => pushed.filter((m) => m.data.kind === kind);

const started = [];
startRelay(async (id, uid, done) => {
  if (id === "b") throw new Error("이미 백업 중");
  const at = new Date().toISOString();
  started.push([id, uid]);
  await update((d) => { d.state[id] = { status: "running", phase: "x", startedAt: at }; });
  done(at);
});
await until(() => arrive);
let n = 0;
const order = (uid, what) => {
  const id = `c${++n}`, path = `commands/${id}`, now = Date.now();
  arrive({ docChanges: () => [{ type: "added", doc: { id, ref: { ...ref(path), path }, createTime: time(now), updateTime: time(now), data: () => ({ uid, box: real.seal(keys[uid], path, { v: 1, at: new Date(now).toISOString(), ...what }) }) } }] });
  return id;
};
const states = (id) => until(() => answers[id]).then((all) => all.map((one) => one.state));

test("a failed backup can be started again from its notice, by a phone that may", async () => {
  const entry = { ok: false, at: new Date().toISOString(), message: "x", durationMs: 1000 };
  tell(card("a"), entry, null);
  await until(() => took("failed").length === 3);
  const by = Object.fromEntries(took("failed").map((m) => [m.token, m.data]));
  for (const token of ["token-one", "token-two"]) assert.deepEqual([by[token].run, by[token].cardId, by[token].pcId, by[token].root], ["1", "a", PC, PC]);
  assert.deepEqual([by["token-plain"].run, by["token-plain"].cardId], [undefined, undefined]);
  pushed.length = 0;
  await update((d) => { d.notify.phone.run = false; });
  tell(card("a"), entry, null);
  await until(() => took("failed").length === 3);
  assert.ok(took("failed").every((m) => m.data.run === undefined));
  await update((d) => { d.notify.phone.run = true; });
  pushed.length = 0;
  tell(card("a"), { ...entry, ok: true, size: 5 }, null);
  await until(() => took("succeeded").length === 3);
  assert.ok(pushed.every((m) => !("run" in m.data) && !("cardId" in m.data)));
  pushed.length = 0;
});

test("how it went is told to the phone that asked, once for each step", async () => {
  const id = order("one", { kind: "backup", card: "a", tell: true });
  await until(() => took("ran").length === 1);
  await update((d) => { d.state.a = { ...d.state.a, status: "ok", finishedAt: new Date().toISOString() }; });
  await until(() => took("ran").length === 2);
  assert.deepEqual(took("ran").map((m) => [m.token, m.data, m.android.priority]), ["running", "ok"].map((state) => ["token-one", { kind: "ran", id, state }, "HIGH"]));
  assert.deepEqual(await states(id), ["running", "ok"]);
  assert.deepEqual(started, [["a", "one"]]);
  pushed.length = 0;
  const busy = order("one", { kind: "backup", card: "b", tell: true }), far = order("one", { kind: "backup", card: "far", pc: FAR, tell: true });
  await until(() => took("ran").length === 2);
  farJob = { ...farJob, status: "queued" };
  reply = { status: 200, body: {} };
  const queued = order("one", { kind: "backup", card: "far", pc: FAR, tell: true });
  await until(() => took("ran").length === 3);
  assert.deepEqual(took("ran").map((m) => m.data), [busy, far, queued].map((id) => ({ kind: "ran", id, state: "refused", why: "이미 백업 중" })));
  farJob = { ...farJob, status: "ok" };
  pushed.length = 0;
  // Without it all is as it was.
  const plain = order("one", { kind: "backup", card: "b" });
  await states(plain);
  assert.deepEqual([answers[plain][0].why, took("ran").length], ["백업 불가", 0]);
});

test("the phone says whether it wants the running ones", async () => {
  const running = async () => (await read()).notify.phone.list.filter((p) => p.running).map((p) => p.id);
  assert.deepEqual(await running(), []);
  assert.deepEqual(await states(order("two", { kind: "progress", on: true })), ["ok"]);
  assert.deepEqual(await running(), ["two"]);
  assert.deepEqual(await states(order("one", { kind: "progress", on: "yes" })), ["refused"]);
  assert.deepEqual(await running(), ["two"]);
});

test("a phone tells its new token, for itself alone", async () => {
  const tokens = async () => (await read()).notify.phone.list.map((p) => [p.id, p.token, !!p.mute]), before = await tokens(), old = before.find(([id]) => id === "one")[1];
  await update((d) => { d.notify.phone.list.find((p) => p.id === "one").mute = true; });
  assert.deepEqual(await states(order("one", { kind: "token", token: "x" })), ["refused"]);
  assert.deepEqual(await states(order("one", { kind: "token", token: "another-token-of-one-123" })), ["ok"]);
  assert.deepEqual(await tokens(), before.map(([id, token]) => [id, id === "one" ? "another-token-of-one-123" : token, false]));
  await update((d) => { d.notify.phone.list.find((p) => p.id === "one").token = old; });
});

test("the running ones go to that phone alone, and an empty list at the end", async () => {
  pushed.length = 0;
  const d = structuredClone(await read()), t0 = Date.now() + 1e6, go = async (s) => { tellRunning(d, t0 + s * 1000); await wait(40); return took("running").splice(0).map((m) => m) && pushed.splice(0); };
  d.state = { a: { status: "running", phase: "x", startedAt: "" } };
  farJob = { ...farJob, status: "running" };
  assert.deepEqual(await go(0), []);
  assert.deepEqual(await go(15), []);
  const [first, ...rest] = await go(21);
  assert.equal(rest.length, 0);
  assert.deepEqual([first.token, first.android, first.data.root], ["token-two", { priority: "HIGH", collapse_key: "running", ttl: "120s" }, PC]);
  assert.deepEqual(JSON.parse(first.data.list).map(({ pc, card, name, state }) => [pc, card, name, state]), [[PC, "a", "Card a", "running"], [FAR, "far", "Far card", "running"]]);
  assert.ok(Object.values(first.data).every((one) => typeof one === "string"));
  assert.deepEqual(await go(90), []); // nothing new
  const [still] = await go(262);
  assert.equal(still.android.priority, "NORMAL");
  farJob = { ...farJob, status: "ok" };
  assert.deepEqual(await go(264), []); // too soon after the last one
  assert.deepEqual((await go(268)).map((m) => [m.android.priority, JSON.parse(m.data.list).length]), [["HIGH", 1]]);
  d.state = {};
  broken = true;
  assert.deepEqual(await go(280), []);
  broken = false;
  assert.deepEqual(await go(290), []);
  assert.deepEqual((await go(311)).map((m) => m.data.list), ["[]"]);
  assert.deepEqual(await go(600), []);
  d.state = { a: { status: "running", phase: "x" } };
  d.notify.phone.show = false;
  await go(700);
  assert.deepEqual(await go(800), []);
});

test("only the numbers are others: once a minute; at most eight, and how many more", () => {
  const one = (card, percent, state = "running") => ({ pc: "p", pcName: "P", card, name: card, state, percent }), now = 1e9;
  const word = nextWord(undefined, [one("x", 1)], now), last = { at: now, who: word.who, what: word.what };
  assert.equal(nextWord(last, [one("x", 2)], now + 59_000), undefined);
  assert.equal(nextWord(last, [one("x", 2)], now + 60_000).high, false);
  assert.equal(nextWord(last, [one("x", 1)], now + 239_000), undefined);
  assert.equal(nextWord(undefined, [], now), undefined);
  const many = nextWord(last, Array.from({ length: 11 }, (_, i) => one(`c${i}`, 1)), now + 5_000);
  assert.deepEqual([many.list.length, many.more, many.high], [8, 3, true]);
  // One that waits is only told beside one that runs, and after it.
  lasting([], now);
  lasting([one("w", undefined, "waiting")], now);
  assert.deepEqual(lasting([one("w", undefined, "waiting")], now + 30_000), []);
  lasting([one("w", undefined, "waiting"), one("r", 1)], now + 31_000);
  assert.deepEqual(lasting([one("w", undefined, "waiting"), one("r", 1)], now + 60_000).map((x) => x.card), ["r", "w"]);
});

test.after(() => { assert.ok(shared); relayProgress(); setTimeout(() => process.exit(), 50).unref(); });
