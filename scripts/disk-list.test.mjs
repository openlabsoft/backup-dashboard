// Run after build. The list of files on a disk: by month, with those that were brought, and several deleted at once. Only made-up files in one folder of its own.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(import.meta.dirname, "fake-list-"));
process.env.BACKUP_DATA_DIR = join(root, "settings");
test.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const require = createRequire(import.meta.url);
const { disksPage, filesPage, monthsOf, usesPage } = require("../dist/lib/disk-pages.js");

const DAY = 86400000, zone = "Asia/Seoul";
const file = (at, more) => ({ spot: "x", job: "a", place: "first", name: `${at}.zip`, at, bytes: 10, state: "ok", last: false, others: 0, ...more });
const view = (kept, places = [{ id: "first", spot: "x", at: "D:\\backups", bytes: 10 * kept.filter((k) => !k.guest).length, count: kept.filter((k) => !k.guest).length, short: 0, more: 0 }]) =>
  ({ ships: true, kept, others: [], files: [], spots: [{ id: "x", name: "D:", total: 1e6, free: 5e5, days: null }], cards: [{ id: "a", name: "A", type: "folder", keep: 9, sync: false, trashed: false, places }] });
const asked = { spot: "x", card: "a", place: "first", page: "1", zone };

test("the files are told month by month, in the days of the page", () => {
  // The last evening of December in UTC is January in Seoul already.
  const kept = ["2026-12-31T16:00:00.000Z", "2026-12-31T14:00:00.000Z", "2026-12-01T00:00:00.000Z", "2026-10-05T00:00:00.000Z"].map((at) => file(at)).concat({ ...file("no day"), at: undefined });
  const page = filesPage(view(kept), asked);
  assert.deepEqual(page.months, [{ id: "2027-01", count: 1, bytes: 10 }, { id: "2026-12", count: 2, bytes: 20 }, { id: "2026-10", count: 1, bytes: 10 }, { id: "", count: 1, bytes: 10 }]);
  assert.deepEqual([page.month, page.total, page.items.map((f) => [f.nth, f.newest])], ["2027-01", 1, [[1, true]]]);
  const december = filesPage(view(kept), { ...asked, month: "2026-12" });
  assert.deepEqual(december.items.map((f) => [f.at, f.nth, f.newest]), [[kept[1].at, 2, undefined], [kept[2].at, 3, undefined]]);
  assert.equal(filesPage(view(kept), { ...asked, month: "" }).total, 1);
  assert.deepEqual(filesPage(view(kept), { ...asked, month: "1999-01" }).items, []); // gone in the meantime
  // As an older page asks: no months, all in one.
  const { months, total } = filesPage(view(kept), { ...asked, zone: undefined });
  assert.deepEqual([months, total], [undefined, 5]);
});

test("files that were brought are a line of their own, and no file is counted twice", () => {
  const guest = (dir, more) => ({ name: "A", type: "folder", pc: "Home", title: "Shelf", dir, ...more });
  const own = file("2026-12-03T00:00:00.000Z"), kept = [own,
    { ...own, place: "guest 1", depot: "d", guest: guest("d:/BACKUPS/") }, // the same file, at the same road
    file("2026-12-02T00:00:00.000Z", { place: "guest 2", depot: "d", guest: guest("E:\\shelf") }),
    { ...own, place: "guest 3", depot: "d", guest: guest("E:\\shelf") }, // the same name elsewhere is another file
    file("2026-12-01T00:00:00.000Z", { job: "far", place: "guest 4", depot: "d", guest: guest("E:\\far", { name: "F", pc: "Studio" }) })];
  const its = view(kept), [disk] = disksPage(its).items, { items } = usesPage(its, "x");
  assert.deepEqual([disk.count, disk.ours, disk.uses], [4, 40, 3]);
  assert.deepEqual(items.map((row) => [row.id, row.place.id, row.place.count, row.place.bytes, row.from]), [["a", "first", 1, 10, undefined], ["a", "guests d", 2, 20, undefined], ["far", "guests d", 1, 10, "Studio"]]);
  assert.deepEqual(filesPage(its, { ...asked, place: "guests d" }).items.map((f) => f.place), ["guest 3", "guest 2"]);
});

test("60,000 files are told quickly", () => {
  const start = Date.parse("2026-12-31T00:00:00.000Z"), kept = Array.from({ length: 60000 }, (_, i) => file(new Date(start - i * DAY / 20).toISOString())), its = view(kept);
  const from = performance.now(), page = filesPage(its, asked), took = performance.now() - from;
  const again = performance.now(); disksPage(its); usesPage(its, "x");
  console.log(`# files ${Math.round(took)} ms, disk ${Math.round(performance.now() - again)} ms, ${page.months.length} months, ${JSON.stringify(page).length} bytes`);
  assert.equal(page.months.reduce((n, m) => n + m.count, 0), 60000);
  assert.deepEqual(monthsOf([], zone), []);
  assert.ok(took < 3000);
});

test("those that were chosen are deleted, a locked one and what is not known stay", async () => {
  const { update, addAct, addLog } = require("../dist/lib/store.js"), { dropMany, taskView } = require("../dist/lib/disks.js"), { MARKER } = require("../dist/lib/status.js");
  const job = { id: "sample", name: "sample", type: "folder", source: join(root, "source"), dest: join(root, "first"), stores: [{ id: "one", name: "copy", dest: join(root, "copies") }] };
  const copies = join(root, "copies", "sample"), names = [1, 2, 3].map((n) => `test-2000010${n}-000000.zip`);
  for (const dir of [job.source, job.dest, copies]) await mkdir(dir, { recursive: true });
  for (const dir of [job.dest, copies]) for (const name of names) await writeFile(join(dir, name), "fake");
  await writeFile(join(job.dest, MARKER), JSON.stringify({ jobId: job.id, type: job.type, source: job.source, snapshots: names }));
  await update((d) => {
    d.jobs.push(job);
    names.forEach((name, i) => addLog(d, job.id, { ok: true, message: name, size: 4, at: new Date(Date.now() - DAY + i * 1000).toISOString(), durationMs: 1 }));
    addAct(d, job, "백업 파일 복사 완료");
    d.marks = [{ job: job.id, place: "first", name: names[1], lock: true }];
  });
  for (const wrong of [undefined, [], [{}], [{ id: "sample", place: "first" }], Array(2001).fill({ id: "a", place: "b", name: "c" })]) await assert.rejects(dropMany(wrong), /선택/);
  const clear = async (files) => {
    const { id } = await dropMany(files);
    for (let i = 0; i < 400 && !taskView(id).over; i++) await wait(25);
    return taskView(id).rows.map((r) => [r.name, r.state]);
  };
  const of = (place) => (name) => ({ id: job.id, place, name });
  assert.deepEqual(await clear([...names.slice(0, 2).map(of("first")), of("first")(names[0]), of("first")("other.zip"), { id: "stranger", place: "guest 1", name: names[0] }]),
    [[names[0], "gone"], [names[1], "failed"], ["other.zip", "failed"], [names[0], "failed"]]);
  assert.deepEqual((await readdir(job.dest)).filter((n) => n.endsWith(".zip")), names.slice(1));
  assert.deepEqual((await readdir(copies)).sort(), names); // only where it was chosen
  assert.deepEqual(await clear([of("store one sample")(names[2])]), [[names[2], "gone"]]);
  assert.deepEqual((await readdir(copies)).sort(), names.slice(0, 2));
});
