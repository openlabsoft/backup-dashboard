// Run after build with node --test scripts/relay-cards.test.mjs. Only made-up cards, phones and keys; nothing is sent: what would go to Firestore is looked at here.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(tmpdir(), "fake-relay-cards-")), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc";
Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3993" });
test.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
const answers = {}, states = {}, real = lib("relay-cloud");
let arrive;
const time = (ms) => ({ toMillis: () => ms });
const ref = (path) => ({ path, delete: async () => {} });
const keep = ({ path }, { uid, box }) => { const id = path.split("/").at(-1); answers[id] = real.unseal(keys[uid], path, box); };
const fake = {
  time: () => "now", member: (uid) => ({ get: async () => ({ exists: true, readTime: time(Date.now()) }), collection: () => ({ path: `state/${uid}`, uid }) }),
  answers: { doc: (id) => ({ ...ref(`answers/${id}`), set: async (said) => { keep(ref(`answers/${id}`), said); return { writeTime: time(Date.now()) }; } }), select: () => ({ get: async () => ({ docs: [] }) }) },
  commands: { onSnapshot: (on) => { arrive = on; return () => {}; } },
  db: { batch: () => ({ create: keep, delete() {}, commit: async () => [{ writeTime: time(Date.now()) }] }) },
};
require.cache[require.resolve("../dist/lib/relay-cloud.js")].exports = { ...real, cloud: async () => fake, disconnect() {}, publish: async (_, { uid }, _key, value) => { (states[uid] ??= []).push(JSON.parse(JSON.stringify(value))); return 1; }, revoke: async () => {} };
const far = Array.from({ length: 13 }, (_, i) => ({ id: `far${i}`, name: `Far ${i}`, type: "folder", status: i === 12 ? "queued" : "ok", log: [] }));
let online = true;
lib("pcs");
Object.assign(require.cache[require.resolve("../dist/lib/pcs.js")], { exports: { ...lib("pcs"), farView: () => ({ online }), stateOf: () => ({ jobs: far }) } });
for (const key of Object.keys(require.cache)) if (/[\\/]lib[\\/](relay(-(?!cloud)\w+)?|notify(-\w+)?)\.js$/.test(key)) delete require.cache[key];

const keys = { one: randomBytes(32).toString("base64url"), two: randomBytes(32).toString("base64url") };
const phone = (id) => ({ id, name: id, token: `token-${id}`, at: "2026-12-30T10:00:00.000Z", relay: { uid: id, key: keys[id] } });
const key = { project: "fake-project", email: "x@example.com", privateKey: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) };
const card = (i) => ({ id: `c${i}`, type: "folder", method: "zip", name: `Card ${i}`, source: join(root, "input"), dest: join(root, "place"), address: "", program: "", days: 1, time: "02:00", keep: 3, enabled: false });
for (const dir of ["data", "input", "place"]) await mkdir(join(root, dir));
await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] }, jobs: Array.from({ length: 24 }, (_, i) => card(i)),
  state: { c20: { status: "ok", finishedAt: "2026-12-30T10:00:00.000Z" } }, notify: { language: "ko", chosen: true, phone: { on: true, show: true, run: true, files: true, key, list: [phone("one"), phone("two")] } } }));
const { read, update } = lib("store"), { relayState, startRelay } = lib("relay");
const until = async (good) => { for (let i = 0; i < 600; i++) { const it = await good(); if (it) return it; await wait(20); } assert.fail("did not come"); };
startRelay(async () => {});
await until(() => arrive);
relayState(await read());
let n = 0;
const ask = async (uid, what) => {
  const id = `c${++n}`, path = `commands/${id}`, now = Date.now();
  arrive({ docChanges: () => [{ type: "added", doc: { id, ref: { ...ref(path), path }, createTime: time(now), updateTime: time(now), data: () => ({ uid, box: real.seal(keys[uid], path, { v: 1, at: new Date(now).toISOString(), kind: "read", page: 1, ...what }) }) } }] });
  return until(() => answers[id]);
};

test("only a phone that says so has the first cards alone, and reads the others", async () => {
  await until(() => states.one && states.two);
  const whole = states.one.at(-1);
  assert.deepEqual([whole.cardPages, whole.cardsFirst, whole.pcs.map((p) => p.cards.length), "cardCount" in whole.pcs[0]], [true, undefined, [24, 13], false]);
  assert.equal((await ask("one", { what: "refresh", cards: true })).state, "ok");
  const small = states.one.at(-1);
  assert.equal(small.cardsFirst, true);
  assert.deepEqual(small.pcs.map((p) => [p.cards.length, p.cardCount, p.cardBusy]), [[10, 24, []], [10, 13, ["far12"]]]);
  assert.deepEqual([small.pcs[0].cardStates, small.pcs[1].cardStates], [{ idle: 23, ok: 1 }, { idle: 12, waiting: 1 }]);
  assert.equal((await read()).notify.phone.list[0].cards, true);

  assert.deepEqual([small.pcs[0].cardReal, small.pcs[1].cardReal], [{ count: 24, states: { idle: 23, ok: 1 } }, { count: 13, states: { idle: 12, waiting: 1 } }]);

  await ask("two", { what: "refresh" });
  const now = states.two.at(-1), all = [];
  for (let page = 1; page <= 4; page++) {
    const its = await ask("one", { what: "cards", page, rows: 10 });
    assert.deepEqual([its.state, its.page, its.pages, its.total, its.rows, its.data.length], ["ok", page, 4, 37, 10, page === 4 ? 7 : 10]);
    assert.deepEqual(its.revs, Object.fromEntries(small.pcs.map((p) => [p.id, p.cardRev])));
    all.push(...its.data);
  }
  assert.deepEqual(all, now.pcs.flatMap((p) => p.cards.map((c) => ({ ...c, pc: p.id, pcName: p.name }))));
  assert.deepEqual((await ask("one", { what: "cards", pc: FAR, page: 2 })).data.map((c) => c.id), ["far10", "far11", "far12"]);
  assert.deepEqual((await ask("one", { what: "cards", not: [FAR], page: 3 })).data.map((c) => c.id), ["c20", "c21", "c22", "c23"]);
  assert.deepEqual((await ask("one", { what: "cards", pc: PC, card: "c22" })).data.map((c) => c.id), ["c22"]);
  assert.equal((await ask("one", { what: "cards", pc: PC, card: "gone" })).total, 0);
  for (const wrong of [{ page: 9 }, { rows: 5 }, { card: 3 }]) assert.equal((await ask("one", { what: "cards", ...wrong })).state, "refused");
});

test("rows of the other lists tell of their card, and what is virtual is counted by itself", () => {
  const { firstCards, withCards } = lib("relay-cards"), success = "2026-12-30T10:00:00.000Z";
  const pcs = [{ id: "p", name: "P", cards: [{ id: "a", state: "ok", success, eggKeep: 0 }, { id: "v", state: "ok", virtual: true, success: "2026-12-31T10:00:00.000Z" }] }];
  assert.deepEqual(firstCards(pcs, () => [])[0].cardReal, { count: 1, states: { ok: 1 }, success });
  const row = (what, data) => withCards({ data }, what, pcs).data;
  assert.deepEqual(row("files", [{ pc: "p", id: "a" }, { pc: "p", cardId: "v", card: "Name" }, { pc: "q", id: "a" }]), [{ pc: "p", id: "a", cardState: "ok", eggKeep: 0 }, { pc: "p", cardId: "v", card: "Name", virtual: true, cardState: "ok" }, { pc: "q", id: "a" }]);
  assert.deepEqual(row("recent", [{ pc: "p", card: "v", state: "running" }, { pc: "p", card: "a" }]), [{ pc: "p", card: "v", state: "running", virtual: true }, { pc: "p", card: "a" }]);
  assert.deepEqual(row("stats", { ok: 1, cards: [{ pc: "p", id: "v" }] }), { ok: 1, cards: [{ pc: "p", id: "v", virtual: true }] });
});

test("a change of a card that is not in the state is seen in it", async () => {
  const [before] = states.one.at(-1).pcs, other = states.one.at(-1).pcs[1].cardRev, many = states.one.length;
  await update((d) => { d.state.c20 = { status: "error", finishedAt: "2026-12-30T11:00:00.000Z" }; });
  relayState(await read());
  await until(() => states.one.length > many && states.two.at(-1).pcs[0].cards[20].state === "failed");
  const [after, far] = states.one.at(-1).pcs;
  assert.notEqual(after.cardRev, before.cardRev);
  assert.equal(far.cardRev, other);
  assert.deepEqual(after.cardStates, { idle: 23, failed: 1 });
  assert.equal(states.two.at(-1).pcs[0].cards.length, 24);
  online = false; // what was known of a PC stays readable
  assert.equal((await ask("one", { what: "cards", pc: FAR })).total, 13);
});

test("an older app on the same phone has all of them again", async () => {
  await ask("one", { what: "refresh" });
  assert.deepEqual([states.one.at(-1).cardsFirst, states.one.at(-1).pcs[0].cards.length], [undefined, 24]);
  assert.equal("cards" in (await read()).notify.phone.list[0], false);
  setTimeout(() => process.exit(), 500).unref();
});
