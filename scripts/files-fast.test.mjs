// Run after build. All files are fake and lie in one temporary folder.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(import.meta.dirname, "fake-pages-"));
process.env.BACKUP_DATA_DIR = join(root, "settings");
const require = createRequire(import.meta.url), at = (name) => require.resolve(`../dist/lib/${name}.js`);
require.cache[at("machine")] = { loaded: true, exports: { machine: async () => ({ disks: [] }) } };
const { update, addLog } = require(at("store"));
require(at("disks"));
const bucket = require(at("bucket"));
let answer = [], delay = 0;
require.cache[at("bucket")].exports = { ...bucket, backups: async () => { await wait(delay); return answer; } };
for (const name of ["disk-files", "disk-view", "shelf-pages", "file-pages"]) delete require.cache[at(name)];
const { MARKER } = require(at("status")), { shelfPage } = require(at("shelf-pages")), { filesHead, filesList, Inventory } = require(at("file-pages"));
test.after(() => rm(root, { recursive: true, force: true }));

const begin = Date.UTC(2026, 0, 1), many = 130;
async function card(id, more = {}) {
  const dest = join(root, "stores", id), source = join(root, "source", id), names = Array.from({ length: many }, (_, i) => `${id}-20260101-${100000 + i}.zip`);
  for (const dir of [dest, source]) await mkdir(dir, { recursive: true });
  for (const name of names) await writeFile(join(dest, name), "fake");
  await writeFile(join(dest, MARKER), JSON.stringify({ jobId: id, type: "folder", source, snapshots: names }));
  await update((d) => {
    d.storesMoved = d.depotsSplit = true;
    (d.depots ??= []).push({ id: `store-${id}`, name: id, dest });
    d.jobs.push({ id, name: id, type: "folder", source, dest, depot: { id: `store-${id}`, name: id, sub: "" }, address: "", program: "", days: 0, keep: 0, enabled: false, ...more });
    // All cards were backed up at the same time.
    names.forEach((name, i) => addLog(d, id, { ok: true, message: name, size: 4, at: new Date(begin + i * 1000).toISOString(), durationMs: 1 }));
  });
}

test("a look at the same files is the same, in whatever order the places answer", async () => {
  for (const id of ["one", "two", "three", "four"]) await card(id);
  const { rev, total } = await shelfPage();
  assert.equal(total, 4 * many);
  for (let i = 0; i < 15; i++) assert.equal((await shelfPage(rev)).same, true);
  await writeFile(join(root, "stores", "one", MARKER), JSON.stringify({ jobId: "one", type: "folder", source: join(root, "source", "one"), snapshots: [] }));
  await update((d) => addLog(d, "one", { ok: false, message: "test", at: new Date(begin + 1e9).toISOString(), durationMs: 1 }));
  const other = await shelfPage(rev);
  assert.equal(other.same, undefined);
  assert.equal(other.total, 3 * many);
});

test("pages that come in another order make the same list", async () => {
  let going = 0, most = 0;
  const its = new Inventory(async (_, url) => {
    const query = new URL(url, "http://x").searchParams;
    most = Math.max(most, ++going);
    const page = await shelfPage(query.get("rev") ?? undefined, query.get("next") ?? undefined);
    await wait(40 - Math.min(35, Number(query.get("next") ?? 0) / 10));
    going--;
    return page;
  });
  const { jobs } = await require(at("store")).read(), views = jobs.map((job) => ({ ...job, log: [], count: 0, counts: {}, status: "idle" }));
  const viewer = { key: its, inventory: () => its, views: () => ({}), all: () => ({ list: [{ id: "", name: "here", online: true }], jobs: views }) };
  const head = await filesHead(viewer, [""], undefined, true), first = await shelfPage();
  assert.equal(head.eggs, 3 * many);
  const seen = its.by.get("").files.map(({ job, name }) => `${job} ${name}`), told = first.files.map(({ job, name }) => `${job} ${name}`);
  for (let { rev, next } = first; next;) { const page = await shelfPage(rev, next); told.push(...page.files.map(({ job, name }) => `${job} ${name}`)); next = page.next; }
  assert.deepEqual(seen, told);
  assert.ok(most > 1 && most <= 6, `${most} at the same time`);
  assert.equal((await filesHead(viewer, [""], head.rev, true)).same, true);
  assert.equal((await filesList(viewer, { rev: head.rev, side: "main", split: "yes", count: "20" })).total, 3 * many);
});

test("while a cloud has not answered it is looked at again soon", async () => {
  delay = 2500;
  answer = [{ set: "cloud-20260101-100000", name: "cloud-20260101-100000.zip", files: { "": [4, 0, ""] }, done: true }];
  await update((d) => d.jobs.push({ id: "cloud", name: "cloud", type: "folder", source: join(root, "source", "one"), dest: "", drive: { folder: "fake", s3: { kind: "s3", endpoint: "http://127.0.0.1:9", region: "x", bucket: "fake", accessKey: "test", secretKey: "test" } }, address: "", program: "", days: 0, keep: 0, enabled: false }));
  const before = await shelfPage();
  assert.equal(before.soon, true);
  assert.equal(before.total, 3 * many);
  await wait(1500);
  const after = await shelfPage(before.rev);
  assert.equal(after.soon, undefined);
  // One the log does not know is there as well.
  assert.equal(after.total, 3 * many + 1);
});
