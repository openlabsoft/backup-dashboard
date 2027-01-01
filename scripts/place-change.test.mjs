// Run after build. All locations and the settings live under one temporary test directory.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";

test("a place becomes one in a store for all and one of its own again", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-place-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "settings");
  const require = createRequire(import.meta.url);
  const { JobsController } = require("../dist/server/jobs.controller.js"); // first, as in the server
  const { update, read, shared } = require("../dist/lib/store.js");
  const { MARKER } = require("../dist/lib/status.js");
  const { placesOf } = require("../dist/lib/places.js");
  const jobs = new JobsController();
  const at = (name) => join(root, name), files = [1, 2].map((n) => `test-2000010${n}-000000.zip`);
  const job = { id: "sample", name: "sample", type: "folder", method: "zip", source: at("source"), address: "", program: "", dest: at("first"), tempDir: at("temp"), prefix: "test", keep: 5, stores: [{ id: "permanent", name: "Kept", dest: at("kept") }], days: 1, time: "02:00", retryMinutes: 30, enabled: false, more: [{ id: "second00", dest: at("second") }] };
  const other = { ...job, id: "other", name: "other", prefix: "other", source: at("source2"), dest: at("taken"), more: undefined };
  for (const dir of ["source", "source2", "first", "second", "taken", "temp", "store"]) await mkdir(at(dir));
  for (const name of files) await writeFile(join(job.dest, name), "fake");
  await writeFile(join(job.dest, MARKER), JSON.stringify({ jobId: job.id, type: job.type, source: job.source, snapshots: files }));
  const bucket = { clientId: "", folder: "bucket", hasSecret: true, s3: { kind: "aws", region: "ap-northeast-2", bucket: "bucket", prefix: "", accessKey: "FAKEFAKEFAKE", secretKey: "fake" } };
  await update((d) => { d.jobs.push(job, other); d.depots = [{ id: "store123", name: "Store", dest: at("store") }, { id: "cloud123", name: "Cloud", dest: "", drive: bucket }]; });
  const go = async (body, place = "first") => { await jobs.place(job.id, { place, files: "move", ...body }); await shared.queue; return now(place); };
  const now = async (place = "first") => placesOf((await read()).jobs[0]).find((p) => p.id === place);
  const store = { share: "yes", depot: "store123", tailMode: "auto", tailWas: "", tail: "" };
  const zips = async (dir) => (await readdir(dir)).filter((n) => n.endsWith(".zip")).sort();

  for (const [body, why] of [
    [{ share: "no", storage: "folder", dest: at("source") }, /원본 폴더/],
    [{ share: "no", storage: "folder", dest: join(at("temp"), "in") }, /중간 저장 폴더/],
    [{ share: "no", storage: "folder", dest: at("second") }, /저장 위치끼리/],
    [{ share: "no", storage: "folder", dest: at("taken") }, /이미 쓰는 저장 위치/],
    [{ share: "no", storage: "folder", dest: join(at("kept"), "sample") }, /영구 저장소와 겹치는 폴더/],
    [{ share: "no", storage: "folder", dest: "" }, /입력 필요/],
    [{ share: "yes", depot: "" }, /저장소 선택 필요/],
    [{ share: "yes", depot: "nothing1" }, /없는 공용 저장소/],
    [{ ...store, depot: "cloud123" }, /안 옮기기만/],
    [{ ...store, tailMode: "manual", tail: "a:b" }, /^Error: 끝 폴더:store123:/],
    [{ files: "leave", share: "no", storage: "aws", s3Region: "ap-northeast-2", s3Bucket: "", s3AccessKey: "" }, /저장할 곳과 키/],
  ]) await assert.rejects(go(body), why, JSON.stringify(body));
  assert.deepEqual(await now(), { id: "first", dest: job.dest, drive: undefined });
  assert.equal((await read()).jobs[0].draft, undefined);

  // Into the store, with its files.
  let place = await go(store);
  assert.deepEqual(place, { id: "first", dest: join(at("store"), "sample"), drive: undefined, depot: { id: "store123", sub: "sample" } });
  assert.deepEqual(await zips(place.dest), files);
  assert.deepEqual(await zips(job.dest), []);
  await assert.rejects(go(store, "second00"), /한 번만 사용 가능/);

  // Another end folder in the same store: the files stay behind, and the old folder is remembered.
  place = await go({ ...store, tailMode: "manual", tailWas: "sample", tail: "deep/er", files: "copy" });
  assert.deepEqual(place.depot, { id: "store123", sub: "deep/er", manual: true, previous: [{ sub: "sample" }] });
  assert.deepEqual(await zips(place.dest), files);
  assert.deepEqual(await zips(join(at("store"), "sample")), files);
  await assert.rejects(go({ ...store, tailMode: "manual", tailWas: "sample", tail: "other" }), /저장 위치 변경됨/);

  // The same folder, of its own from now on: no file is touched.
  const before = place.dest;
  place = await go({ share: "no", storage: "folder", dest: before });
  assert.deepEqual(place, { id: "first", dest: before, drive: undefined });
  assert.deepEqual(await zips(before), files);
  await assert.rejects(go({ share: "no", storage: "folder", dest: before }), /지금 저장 위치와 같음/);

  // To a cloud of its own, to one in a store and back to a folder. Files stay where they are, the other place and the rest of the settings too.
  place = await go({ files: "leave", share: "no", storage: "aws", upload: "whole", s3Region: "ap-northeast-2", s3Bucket: "another", s3Prefix: "x", s3AccessKey: "FAKEFAKEFAKE" });
  assert.equal(place.drive.folder, "another/x");
  assert.equal(place.drive.s3.secretKey, "fake");
  place = await go({ share: "yes", depot: "cloud123", files: "leave" }, "second00");
  assert.deepEqual([place.dest, place.drive.folder, place.depot], ["", "bucket/sample", { id: "cloud123", sub: "sample" }]);
  place = await go({ files: "leave", share: "no", storage: "folder", dest: at("back") });
  assert.deepEqual(place, { id: "first", dest: at("back"), drive: undefined });
  assert.deepEqual(await zips(before), files);
  const last = (await read()).jobs[0];
  assert.equal(last.dest, at("back"));
  assert.equal(last.more.length, 1);
  for (const key of Object.keys(job)) if (key !== "dest" && key !== "more") assert.deepEqual(last[key], job[key], key);
  assert.equal(last.draft, undefined);
  assert.equal(last.called, undefined);

  // An older page sends only a folder.
  await jobs.place(job.id, { place: "first", dest: at("plain"), files: "leave" });
  assert.equal((await now()).dest, at("plain"));
  assert.ok(existsSync(at("plain")));
});
