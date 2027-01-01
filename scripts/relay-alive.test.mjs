// Run after build with node --test scripts/relay-alive.test.mjs. Only made-up phones, and nothing is sent: the sign of life that the phones get.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
const { sayAlive, isAlive, sumOf } = lib("relay-alive"), { unseal } = lib("relay-cloud"), { FIXED } = lib("fixed");
const phone = (uid) => ({ name: uid, token: "x", at: "", relay: { uid, key: randomBytes(32).toString("base64url") } });
const written = [], c = { time: () => "now", answers: { doc: (id) => ({ path: `pcs/a/answers/${id}`, set: async (value) => { if (broken) throw new Error(); written.push({ id, ...value }); } }) } };
let broken = false, now = Date.parse("2026-12-30T10:00:00Z");
Date.now = () => now;
const one = phone("one"), two = phone("two"), old = { name: "old", token: "x", at: "" };
const said = () => written.splice(0).map(({ id, uid, box }) => [uid, unseal([one, two].find((p) => p.relay.uid === uid).relay.key, `pcs/a/answers/${id}`, box).state]);

test("each phone is told at once, and then once in a while", async () => {
  assert.equal(await sayAlive(c, [one, old]), now + FIXED.relayAlive);
  assert.ok(isAlive(written[0].id) && written[0].at === "now");
  assert.deepEqual(said(), [["one", "on"]]);
  now += 60_000;
  assert.equal(await sayAlive(c, [one, two]), now - 60_000 + FIXED.relayAlive);
  assert.deepEqual(said(), [["two", "on"]]);
  now += FIXED.relayAlive - 60_000;
  await sayAlive(c, [one, two]);
  assert.deepEqual(said(), [["one", "on"]]);
  now -= 7_200_000; // the clock was put back
  await sayAlive(c, [one, two]);
  assert.deepEqual(said(), [["one", "on"], ["two", "on"]]);
});

test("without internet it is tried again, and a phone that was taken off is forgotten", async () => {
  now += FIXED.relayAlive;
  broken = true;
  await assert.rejects(sayAlive(c, [one]));
  broken = false;
  await sayAlive(c, [one]);
  assert.deepEqual(said(), [["one", "on"]]);
  await sayAlive(c, [one, two]);
  assert.deepEqual(said(), [["two", "on"]]);
});

test("nothing follows the farewell", async () => {
  await sayAlive(c, [one, two], undefined, true);
  assert.deepEqual(said(), [["one", "off"], ["two", "off"]]);
  now += 2 * FIXED.relayAlive;
  assert.equal(await sayAlive(c, [one, two]), Infinity);
  assert.deepEqual(said(), []);
});
test("the numbers for the home screen", () => {
  const at = (hour) => `2026-12-30T${hour}:00:00.000Z`, card = (state, success) => ({ state, success });
  assert.deepEqual(sumOf([{ connected: true, cards: [card("ok", at("03")), card("failed", at("09")), card("running", null), card("idle")] }, { connected: true, cards: [card("ok", at("05"))] }, { connected: false, cards: [card("failed", at("11"))] }]), { ok: 2, failed: 1, last: at("09") });
  assert.deepEqual(sumOf([]), { ok: 0, failed: 0, last: "" });
});