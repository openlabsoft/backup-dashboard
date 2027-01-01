// Run after build with node --test scripts/explore-moves.test.mjs. Only made-up files.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";

const DAY = 864e5, names = [0, 1, 2].map((i) => `Sample-20261230-10000${i}.zip`);

test("backup files go to any folder of a shared permanent store, and whole folders with them", async (t) => {
  const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-moves-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  process.env.PORT = "3998";
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const { read, shared } = lib("store"), { listOf, lookAt, backupsUnder, stale } = lib("explore"), { carry, standing } = lib("disk-moves"), { copyView } = lib("copies"), { checkAll, carryAll, rename } = lib("explore-moves");
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * DAY).toISOString(), size: 3, durationMs: 10 * DAY, names: { first: message } }));
  const dest = join(root, "one"), shelf = join(root, "shelf"), other = join(root, "other"), own = join(root, "own"), source = join(root, "source");
  for (const dir of [dest, shelf, other, own, source, join(root, "data", "history"), join(shelf, "Year", "Half")]) await mkdir(dir, { recursive: true });
  for (const name of names) await writeFile(join(dest, name), "abc");
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source, snapshots: names }));
  const job = { id: "card", name: "Sample", source, dest, type: "folder", method: "zip", keep: 12, enabled: false, stores: [{ id: "store", name: "", dest: shelf, depot: { id: "far", sub: "Sample" } }, { id: "mine", name: "", dest: own }] };
  await writeFile(join(root, "data", "history", "card.jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs: [job], state: {}, logs: { card: log.toReversed() }, depots: [{ id: "far", name: "Far", dest: shelf, copy: true }, { id: "two", name: "Two", dest: other, copy: true }] }));
  const send = async (wish, move) => { await carry("card", wish, move); await shared.queue; const { ended } = copyView("card"); stale(); return ended; };
  const link = async (id) => (await read()).jobs[0].stores.find((s) => s.depot?.id === id).depot, files = async (at) => (await backupsUnder(at)).files.map((one) => one.path.slice(root.length + 1).replaceAll("\\", "/")).sort();

  // Into another folder than that of the card. The card finds it there.
  const half = join(shelf, "Year", "Half");
  let check = await checkAll({ paths: names.map((name) => join(dest, name)), to: half });
  assert.deepEqual([check.goal.no, check.goal.title, check.goal.sub, check.goal.homes, check.items.length, check.items[0].here], ["", "Half", "Year/Half", { card: "Sample" }, 3, undefined]);
  assert.equal((await send({ from: "first", name: names[0], depot: "far", sub: "Year/Half" }, false)).good, true);
  assert.deepEqual((await link("far")).previous, [{ sub: "Year/Half" }]);
  assert.deepEqual(await files(shelf), [`shelf/Year/Half/${names[0]}`]);
  assert.ok((await checkAll({ paths: [join(dest, names[0])], to: half })).items[0].there);
  assert.equal((await standing("card", { from: "first", name: names[0], depot: "far", sub: "Year/Half" })).there.bytes, 3);
  assert.equal((await standing("card", { from: "first", name: names[0], depot: "far" })).there, null);
  // From there to the folder of the card in the same store, but not to where it is.
  const from = (await lookAt(join(half, names[0]))).file.place;
  assert.equal(from, "store store Year/Half");
  assert.ok((await checkAll({ paths: [join(half, names[0])], to: half })).items[0].here);
  await assert.rejects(carry("card", { from, name: names[0], depot: "far", sub: "Year/Half" }, true), /이미 그 저장소에 있음/);
  await assert.rejects(carry("card", { from, name: names[0], depot: "far" }, true), /이미 그 저장소에 있음/);
  assert.equal((await send({ from, name: names[0], depot: "far", sub: "Sample" }, true)).text, "백업 파일 이동 완료");
  assert.deepEqual(await files(shelf), [`shelf/Sample/${names[0]}`]);
  // Nothing goes outside of the store, nor beside the folder of the card where the store is for that card alone.
  for (const sub of ["../one", "a/../../one", "a//b", "C:/x"]) await assert.rejects(carry("card", { from: "first", name: names[1], depot: "far", sub }, false), /./);
  await assert.rejects(carry("card", { from: "first", name: names[1], store: "mine", sub: "Else" }, false), /이 카드의 폴더에만/);

  // A whole folder in the same store: it only gets another path, and the card follows.
  await send({ from: "first", name: names[1], depot: "far", sub: "Year/Half" }, false);
  check = await checkAll({ paths: [join(shelf, "Sample")], to: join(shelf, "Year") });
  assert.deepEqual([check.folders[0].swift, check.folders[0].files, check.folders[0].bytes, check.folders[0].cards[0].id, check.items[0].rel], [true, 1, 3, "card", "Sample"]);
  await assert.rejects(carryAll({ paths: [join(shelf, "Sample")], to: join(shelf, "Year"), move: true }, false), /삭제 권한 없음/);
  await carryAll({ paths: [join(shelf, "Sample")], to: join(shelf, "Year"), move: true }, true);
  assert.deepEqual([(await link("far")).sub, existsSync(join(shelf, "Sample"))], ["Year/Sample", false]);
  assert.deepEqual(await files(shelf), [`shelf/Year/Half/${names[1]}`, `shelf/Year/Sample/${names[0]}`]);
  // Not into itself.
  check = await checkAll({ paths: [join(shelf, "Year")], to: half });
  assert.equal(check.folders[0].no.move, "자기 안으로는 이동과 복사 불가");
  await assert.rejects(carryAll({ paths: [join(shelf, "Year")], to: half, move: true }, true), /자기 안으로는/);
  // Another name.
  assert.deepEqual(await rename({ path: join(shelf, "Year"), name: "2026" }), { path: join(shelf, "2026"), name: "2026" });
  assert.deepEqual([(await link("far")).sub, (await link("far")).previous[0].sub], ["2026/Sample", "2026/Half"]);
  await mkdir(join(shelf, "Taken"));
  await assert.rejects(rename({ path: join(shelf, "2026"), name: "Taken" }), /같은 이름의 폴더가 있음/);
  await assert.rejects(rename({ path: join(shelf, "2026"), name: "a/b" }), /폴더 이름으로/);
  await assert.rejects(rename({ path: join(shelf, "2026", "Half", names[1]), name: "x.zip" }), /이름 바꾸기 불가/);
  assert.equal((await rename({ path: join(shelf, "2026"), name: "Kept" })).name, "Kept");

  // To another store: the files first, one by one, then what is left of the folders.
  check = await checkAll({ paths: [join(shelf, "Kept")], to: other });
  assert.deepEqual([check.folders[0].swift, check.items.map((one) => one.rel).sort()], [undefined, ["Kept/Half", "Kept/Sample"]]);
  await mkdir(join(shelf, "Kept", "Empty"));
  for (const { entry: { file }, rel } of check.items) assert.equal((await send({ from: file.place, name: file.name, depot: "two", sub: rel }, true)).good, true);
  await carryAll({ paths: [join(shelf, "Kept")], to: other, move: true }, true);
  assert.equal(existsSync(join(shelf, "Kept")), false);
  assert.ok(existsSync(join(other, "Kept", "Empty")));
  assert.deepEqual(await files(other), [`other/Kept/Half/${names[1]}`, `other/Kept/Sample/${names[0]}`]);

  // One with something else in it stays as it is, and nothing but empty folders is ever deleted.
  await writeFile(join(other, "Kept", "note.txt"), "mine");
  stale();
  await assert.rejects(carryAll({ paths: [join(other, "Kept")], move: true }, true), /백업 파일이 아닌 것 1개/);
  await rm(join(other, "Kept", "note.txt"));
  stale();
  await carryAll({ paths: [join(other, "Kept")], move: true }, true);
  assert.deepEqual([existsSync(join(other, "Kept", "Empty")), (await files(other)).length], [false, 2]);
  // Nothing can be put outside of the stores, nor into a store of backups. The folder that a card saves to stays.
  assert.equal((await checkAll({ paths: [join(dest, names[2])], to: source })).goal.no, "저장소 밖은 보기만 가능");
  assert.equal((await checkAll({ to: dest })).goal.no, "영구 저장소에만 놓을 수 있음");
  await assert.rejects(carryAll({ paths: [dest], move: true }, true), /./);
  await assert.rejects(carryAll({ paths: [source], move: true }, true), /원본 폴더/);
  assert.ok((await listOf({ path: dest }, true)).entries.length === 4);
});