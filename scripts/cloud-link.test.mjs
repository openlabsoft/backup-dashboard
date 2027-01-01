// Run after build. No network access or configured stores.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import { join } from "node:path";
import test from "node:test";

test("a card is linked to a cloud that all cards can copy to", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-link-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = root;
  t.mock.method(os, "hostname", () => "pc");
  const require = createRequire(import.meta.url);
  const lib = (name) => require.resolve("../dist/lib/" + name + ".js");
  const stub = (name, exports) => { require.cache[lib(name)] = { loaded: true, exports }; };
  const made = [];
  stub("drive-folder", { roomIn: async (_, parent, owner, sub) => { made.push([parent, owner, sub]); return "https://drive.google.com/drive/folders/room-" + made.length; } });
  stub("bucket", { list: async () => [], rootOf: ({ prefix }) => prefix + "/", place: () => "fake" });
  stub("ways", { learnWays: async () => {}, wayOf: () => undefined });

  const s3 = { kind: "aws", region: "us-east-1", bucket: "fake-bucket", prefix: "all", accessKey: "FAKEFAKEFAKE", secretKey: "never shown" };
  const drive = { clientId: "fake.apps.googleusercontent.com", clientSecret: "never shown", refreshToken: "never shown", folder: "https://drive.google.com/drive/folders/aaaaaaaaaaaaaaaaaaaa" };
  const card = (id) => ({ id, name: "Card", type: "folder", method: "zip", prefix: id, source: "", address: "", program: "", dest: "", days: 1, keep: 3, time: "02:00", retryMinutes: 10, enabled: false, draft: true });
  await writeFile(join(root, "backups.json"), JSON.stringify({ jobs: [card("one"), card("two")], state: {}, depotsSplit: true, depots: [
    { id: "bucket01", name: "Bucket", copy: true, dest: "", drive: { s3, clientId: "", folder: "fake-bucket/all" } },
    { id: "google01", name: "Google", copy: true, dest: "", drive },
    { id: "broken01", name: "Broken", copy: true, dest: "", drive: { ...drive, refreshToken: undefined } },
    { id: "folder01", name: "Folder", copy: true, dest: root },
  ] }));
  const { read } = require(lib("store")), { cloudsFor, depotViews, removeDepot } = require(lib("depots"));
  const { JobsController } = require("../dist/server/jobs.controller.js");
  const { accept } = require(lib("parcels"));
  const controller = new JobsController();
  const link = (key, depot, more) => ({ id: key, share: "yes", depot, tailMode: "auto", tail: "", tailWas: "", ...more });
  const save = async (id, stores, more) => controller.change(id, { ...card(id), enabled: undefined, repeat: "days", loose: true, cardClouds: true, stores, ...more });
  const clouds = async (id) => cloudsFor(await read(), id);

  await save("one", [link("key00001", "folder01"), link("key00002", "bucket01"), link("key00003", "google01")]);
  const [bucket, google] = await clouds("one");
  assert.deepEqual([bucket.link, bucket.position, bucket.tail.sub, bucket.title], ["bucket01", 1, "Card (pc)", "Bucket"]);
  assert.deepEqual([google.link, google.tail.sub, google.tail.address], ["google01", "Card (pc)", "https://drive.google.com/drive/folders/room-1"]);
  assert.deepEqual((await read()).jobs[0].stores.map((s) => s.depot.id), ["folder01"]);
  assert.ok(!JSON.stringify([await clouds("one"), depotViews(await read())]).includes("never shown"));

  // Saved again as the page has it: nothing changes and no second folder is made.
  const before = (await read()).cardClouds;
  await save("one", [link("key00001", "folder01"), link("key00002", "bucket01", { tailWas: "Card (pc)" }), link("key00003", "google01")]);
  assert.deepEqual((await read()).cardClouds, before);
  assert.equal(made.length, 1);

  // A name on the card is for that card alone, and stays when the settings are saved.
  await controller.change("one", { store: "key00002", called: "My bucket" });
  await save("one", [link("key00001", "folder01"), link("key00002", "bucket01", { tailWas: "Card (pc)" }), link("key00003", "google01")]);
  assert.deepEqual((await clouds("one")).map((s) => s.title), ["My bucket", "Google"]);
  assert.equal((await read()).depots[0].name, "Bucket");
  await controller.change("one", { store: "key00002", called: "" });
  assert.equal((await clouds("one"))[0].title, "Bucket");

  // Another card with the same name gets a folder of its own, or the one that is asked for.
  await save("two", [link("key00004", "bucket01"), link("key00005", "google01", { tailMode: "auto" })]);
  assert.deepEqual((await clouds("two")).map((s) => s.tail.sub), ["Card (pc) 2", "Card (pc) 2"]);
  await save("two", []);
  assert.deepEqual(await clouds("two"), []);
  await save("two", [link("key00006", "bucket01", { tailMode: "manual", tail: "Mine" })]);
  assert.deepEqual((await clouds("two")).map((s) => [s.tail.sub, s.tail.manual]), [["Mine", true]]);
  const strict = { loose: undefined }, notes = async (stores) => (await save("two", stores)).notes?.map((n) => n.text).join("\n");
  await assert.rejects(save("two", [link("key00007", "bucket01", { tailMode: "manual", tail: "Card (pc)" })], strict), /사용 중인 폴더/);

  await assert.rejects(save("two", [link("key00006", "bucket01", { tailMode: "manual", tail: "Mine", tailWas: "Mine" }), link("key00008", "bucket01")], strict), /한 번만/);
  await assert.rejects(save("two", [link("key00009", "broken01")], strict), /연결 필요/);
  await assert.rejects(removeDepot("bucket01"), /쓰는 백업/);
  assert.deepEqual((await clouds("two")).map((s) => s.tail.sub), ["Mine"]);
  // From the page the rest is saved, and what cannot be had is told.
  const mine = link("key00006", "bucket01", { tailMode: "manual", tail: "Mine", tailWas: "Mine" });
  assert.match(await notes([mine, link("key00009", "broken01")]), /연결 필요/);
  assert.match(await notes([mine, link("key00008", "bucket01")]), /한 번만/);
  assert.match(await notes([{ ...mine, tail: "Card (pc)" }]), /Bucket 끝 폴더/);
  assert.deepEqual((await clouds("two")).map((s) => s.tail.sub), ["Mine"]);

  // What is copied there lies in the folder of the card.
  const { pass, cloud } = await accept({ depot: "bucket01", name: "example.zip", folder: false, count: 1, bytes: 3, made: "2026-01-02T03:04:05Z", job: { id: "two", name: "Card", type: "folder", pc: "pc" } }, { quiet: true });
  assert.equal(cloud, true);
  const kept = (await Promise.all((await readdir(root, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => readFile(join(f.parentPath, f.name), "utf8")))).find((text) => text.includes(pass));
  assert.match(kept, /"sub":"Mine"/);
});
