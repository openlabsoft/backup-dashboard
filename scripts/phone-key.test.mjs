// Run after build with node --test scripts/phone-key.test.mjs. Only made-up keys and phones; nothing is sent: what would go to Google is looked at here.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = await mkdtemp(join(tmpdir(), "fake-phone-key-"));
Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), BACKUP_NOTIFY_WAITS: "1" });
test.after(() => rm(root, { recursive: true, force: true }));
let google = () => new Response(JSON.stringify({ access_token: "made-up", expires_in: 3600 }));
const asked = [];
let firebase = () => new Response("{}");
globalThis.fetch = async (url, init) => { asked.push(new URL(url).hostname); return String(url).includes("oauth2") ? google() : firebase(JSON.parse(init.body).message.token); };
const lib = (name) => createRequire(import.meta.url)(`../dist/lib/${name}.js`);
const { linkPhone, saveNotify, notifyView, testNotify, forgetNotify } = lib("notify"), { checkPhoneKey, renewToken } = lib("notify-phone"), { read, update } = lib("store");
const made = (email, project = "fake-project") => JSON.stringify({ type: "service_account", project_id: project, client_email: email, private_key: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) });
const view = async () => notifyView((await read()).notify).phone, kept = async () => (await read()).notify.phone;

test("a key file is saved with its name, and another one takes its place", async () => {
  assert.deepEqual(await checkPhoneKey(), { state: "none" });
  await saveNotify("phone", { key: made("one@example.com"), file: "C:\\fakepath\\one.json", minutes: "10", show: "on" });
  assert.equal((await kept()).key.email, "one@example.com");
  assert.equal((await view()).file, "one.json");
  await saveNotify("phone", { key: "", file: "", minutes: "20" });
  assert.deepEqual([(await kept()).key.email, (await view()).file, (await view()).minutes], ["one@example.com", "one.json", 20]);
  await saveNotify("phone", { key: made("two@example.com"), file: "two.json", minutes: "20" });
  assert.deepEqual([(await kept()).key.email, (await view()).file], ["two@example.com", "two.json"]);
  await assert.rejects(saveNotify("phone", { key: "{}", file: "bad.json" }));
  assert.equal((await view()).file, "two.json");
  assert.ok(!/PRIVATE|example\.com/.test(JSON.stringify(await view())));
});

test("the key is asked about anew each time, and no phone hears of it", async () => {
  asked.length = 0;
  assert.deepEqual(await checkPhoneKey(), { state: "ok" });
  google = () => new Response("{}", { status: 400 });
  const bad = await checkPhoneKey();
  assert.equal(bad.state, "bad");
  assert.ok(bad.why && !/PRIVATE|example\.com/.test(bad.why));
  google = () => { throw new Error("no internet"); };
  assert.equal((await checkPhoneKey()).state, "unknown");
  google = () => new Response("{}", { status: 503 });
  assert.equal((await checkPhoneKey()).state, "unknown");
  assert.deepEqual([...new Set(asked)], ["oauth2.googleapis.com"]);
});

test("another key of the same project leaves the phones, and one that is refused leaves the old key", async () => {
  google = () => new Response(JSON.stringify({ access_token: "made-up", expires_in: 3600 }));
  const list = ["a", "b"].map((id) => ({ id, name: id, token: `token-${id}`, at: "2026-12-30T10:00:00.000Z" }));
  await update((d) => { d.notify.phone.list = list; });
  const before = await kept();
  assert.deepEqual(await linkPhone({ key: made("three@example.com"), file: "three.json" }), { state: "ok" });
  const after = await kept();
  assert.deepEqual([after.key.email, after.file, after.list], ["three@example.com", "three.json", list]);
  assert.deepEqual(after, { ...before, key: after.key, file: after.file });
  await assert.rejects(linkPhone({ key: made("four@example.com", "other-project"), file: "four.json" }));
  google = () => new Response("{}", { status: 400 });
  await assert.rejects(linkPhone({ key: made("five@example.com"), file: "five.json" }));
  google = () => { throw new Error("no internet"); };
  assert.equal((await linkPhone({ key: made("six@example.com"), file: "six.json" })).state, "unknown");
  assert.equal((await kept()).key.email, "three@example.com");
  await linkPhone({ key: made("six@example.com"), file: "six.json", sure: true });
  assert.deepEqual([(await kept()).key.email, (await kept()).list], ["six@example.com", list]);
  await update((d) => { d.notify.phone.list = []; });
});

test("one thing is saved and the others stay", async () => {
  const before = await kept();
  await saveNotify("phone", { run: false });
  await saveNotify("phone", { minutes: 25 });
  await assert.rejects(saveNotify("phone", { minutes: 0 }));
  assert.deepEqual(await kept(), { ...before, run: false, minutes: 25 });
});

test("a test message tells to how many phones it went", async () => {
  google = () => new Response(JSON.stringify({ access_token: "made-up", expires_in: 3600 }));
  await assert.rejects(testNotify("phone"));
  await update((d) => { d.notify.phone.list = ["a", "b"].map((id) => ({ id, name: id, token: `token-${id}`, at: "2026-12-30T10:00:00.000Z" })); });
  assert.equal(await testNotify("phone"), "폰 2대에 보냄");
  // One whose token is dead: only its messages stop, and the other phone of the same name is left alone.
  const old = { id: "old", name: "same", token: "dead-token-of-a-phone-1", at: "2026-12-30T10:00:00.000Z", relay: { uid: "u1", key: "k1" } }, now = { ...old, id: "now", token: "good-token-of-a-phone-1", relay: { uid: "u2", key: "k2" } };
  firebase = (token) => token.startsWith("dead") ? new Response(JSON.stringify({ error: { details: [{ errorCode: "UNREGISTERED" }] } }), { status: 404 }) : new Response("{}");
  await update((d) => { d.notify.phone.list = [now, old]; });
  assert.equal(await testNotify("phone"), "폰 1대에 보냄");
  assert.deepEqual((await kept()).list, [now, { ...old, mute: true }]);
  assert.deepEqual((await read()).relay?.leaving ?? [], []);
  assert.deepEqual((await view()).list.map((p) => [p.id, !!p.paired, !!p.mute]), [["now", true, false], ["old", true, true]]);
  await update((d) => {
    const phone = d.notify.phone.list[1];
    assert.equal(renewToken(d, phone, "short").ok, false);
    assert.equal(renewToken(d, phone, old.token).ok, false); // the dead one again
    assert.ok(phone.mute);
    assert.equal(renewToken(d, phone, "fresh-token-of-a-phone-1").ok, true);
  });
  assert.deepEqual((await kept()).list, [now, { ...old, token: "fresh-token-of-a-phone-1" }]);
  assert.equal(await testNotify("phone"), "폰 2대에 보냄");
  await update((d) => { d.notify.phone.list = [{ ...old, mute: true }]; });
  await assert.rejects(testNotify("phone"), /알림 안 됨/);
  assert.equal((await kept()).list.length, 1);
  await update((d) => { d.notify.phone.list = []; });
  await forgetNotify("phone");
  assert.deepEqual([(await view()).hasKey, (await view()).file], [false, ""]);
});