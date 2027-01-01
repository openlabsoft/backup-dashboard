// Run after build with node --test scripts/relay-hold.test.mjs. Only made-up cards. The other PC is not there: what is asked of it is looked at.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(tmpdir(), "fake-relay-hold-")), PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc", MB = 1024 ** 2;
Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3995" });
test.after(() => rm(root, { recursive: true, force: true }));
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
const hold = { at: "2026-12-30T10:00:00.000Z", size: MB, usual: 4 * MB };
const card = (id, more) => ({ id, type: "folder", method: "zip", name: id, source: join(root, "input"), dest: join(root, "place"), address: "", program: "", days: 1, time: "02:00", keep: 3, enabled: false, ...more });
let online = true, reply = { status: 200, body: { ok: true } }, line = true;
const asked = [], far = { ...card("far"), log: [], count: 5, hold: hold, rooms: { first: { free: 10 * MB, known: true } } };
const key = require.resolve("../dist/lib/pcs.js");
require.cache[key] = { loaded: true, exports: { ...lib("pcs"), farView: () => ({ online }), stateOf: () => ({ jobs: [far] }), through: async (...all) => { if (!line) throw new Error("PC가 응답하지 않음"); asked.push(all); return reply; } } };
for (const name of ["relay-pcs", "relay-hold"]) delete require.cache[require.resolve(`../dist/lib/${name}.js`)];

for (const dir of ["data", "input", "place"]) await mkdir(join(root, dir));
await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, storesMoved: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] },
  jobs: [card("held"), card("same", { method: "sync" }), card("fine")], state: {}, usual: Object.fromEntries(["held", "same"].map((id) => [id, { key: "", since: hold.at, hold }])) }));
const { summary, relayPeer } = lib("relay-pcs"), { confirmFor } = lib("relay-hold"), { read } = lib("store"), { composeOdd } = lib("notify-words");
const cards = async () => { await relayPeer(await read()); const { pcs } = summary(await read(), (text) => text); return Object.fromEntries(pcs.flatMap((pc) => pc.cards).map((one) => [one.id, one.hold])); };

test("the phone is told what the box on the card tells", async () => {
  let now = await cards();
  for (let i = 0; i < 40 && now.held?.free === undefined; i++) { await wait(50); now = await cards(); } // the disk is looked at in the background
  const { free, more, ...held } = now.held;
  assert.ok(free > 0 && more >= 0);
  assert.deepEqual([held.at, held.size, held.usual, held.keep, held.sync], [hold.at, MB, 4 * MB, 3, undefined]);
  assert.deepEqual([now.same.sync, now.same.keep, now.same.more, now.fine], [true, undefined, undefined, undefined]);
  assert.deepEqual(now.far, { ...hold, keep: 3, count: 5, free: 10 * MB, more: 2 });
});

test("only the hold that was seen is confirmed", async () => {
  const say = async (body) => confirmFor(await read(), { act: "usual", pc: PC, held: hold.at, ...body }, "Phone");
  assert.deepEqual(await say({ card: "held", held: "2026-12-29T10:00:00.000Z" }), { state: "refused", why: "이미 확인됨" });
  assert.ok((await read()).usual.held.hold);
  assert.deepEqual(await say({ card: "held" }), { state: "ok" });
  assert.equal((await read()).usual.held.hold, undefined);
  assert.equal((await cards()).held, undefined);
  assert.deepEqual(await say({ card: "held" }), { state: "refused", why: "이미 확인됨" });
  for (const card of ["none", "../x", 5]) assert.deepEqual(await say({ card }), { state: "refused", why: "없는 백업" });
  assert.equal((await read()).acts[0].by, "Phone");
});

test("a card of another PC", async () => {
  const say = async (more) => confirmFor(await read(), { pc: FAR, card: "far", held: hold.at, ...more }, "Phone");
  assert.deepEqual(await say(), { state: "ok" });
  assert.deepEqual(asked, [[FAR, "edit", "POST", "/api/jobs/far/usual", { at: hold.at }]]);
  assert.equal((await say({ card: "gone" })).why, "없는 백업");
  reply = { status: 404 };
  assert.equal((await say()).why, "연결된 PC 버전업 필요");
  reply = { status: 400, body: { error: "이미 확인됨" } };
  assert.equal((await say()).why, "이미 확인됨");
  reply = { status: 400, body: { error: "D:\\secret" } };
  assert.equal((await say()).why, "처리 실패");
  line = false;
  assert.equal((await say()).why, "PC 연결 끊김");
  online = false;
  assert.equal((await say()).why, "PC 연결 끊김");
});

test("the notice has a name of its own, and a kind that an older app knows", async () => {
  const { kind, about } = await composeOdd("held", hold, false);
  assert.deepEqual([kind, about], ["failed", "usual"]);
});
