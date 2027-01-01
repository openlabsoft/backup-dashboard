// Run after build with node --test scripts/explore.test.mjs. Only made-up files.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";

const DAY = 864e5, names = [0, 1, 2].map((i) => `Sample-20261230-10000${i}.zip`);

test("the explorer shows the whole PC, and only backup files in stores can be changed", async (t) => {
  const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-explore-"))); // not in the folder of the program: there no store can be
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  process.env.PORT = "3999"; // only written into addresses
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const { read, update } = lib("store"), { roots, listOf, find, about, makeIn, lookAt, backupsUnder, shelfOf, setStore, stale } = lib("explore"), { carry } = lib("disk-moves"), { shared } = lib("store");
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * DAY).toISOString(), size: 3, durationMs: 10 * DAY, names: { first: message } }));
  const dest = join(root, "one"), shelf = join(root, "shelf"), own = join(root, "own"), plain = join(root, "plain"), source = join(root, "source");
  for (const dir of [dest, shelf, own, plain, source, join(root, "data", "history"), join(shelf, "Empty")]) await mkdir(dir, { recursive: true });
  for (const name of names) await writeFile(join(dest, name), "abc");
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source, snapshots: names }));
  const job = { id: "card", name: "Sample", source, dest, type: "folder", method: "zip", keep: 12, enabled: false, stores: [{ id: "store", name: "", dest: shelf, depot: { id: "far", sub: "Sample" } }, { id: "mine", name: "", dest: own }] };
  await writeFile(join(root, "data", "history", "card.jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs: [job], state: {}, logs: { card: log.toReversed() }, depots: [{ id: "far", name: "Far", dest: shelf, copy: true }] }));
  await carry("card", { from: "first", name: names[0], store: "store" }, false);
  await shared.queue;
  const home = join(shelf, "Sample"), list = async (path, more = {}, whole = true) => { stale(); return listOf({ path, ...more }, whole); }, line = (page, name) => page.entries.find((one) => one.name === name);

  // The start: the stores for all, the disks only from the level "edit" on.
  const start = await roots(true), few = await roots(false);
  assert.deepEqual(start.stores.map(({ path, role, shared }) => [path, role, shared]), [[shelf, "permanent", true], [dest, "backup", false], [own, "permanent", false]]);
  assert.ok(start.drives.length && start.drives.every((d) => d.total >= d.free));
  assert.deepEqual([few.whole, few.drives, few.stores.length], [false, [], 3]);
  assert.equal(start.stores[1].used, 9);

  // A store of backups: its files can be moved and copied, never renamed. What else is there is only looked at.
  let page = await list(dest);
  assert.deepEqual(page.entries.map((one) => [one.name, !!one.file]), [["backup-dashboard.json", false], ...names.map((name) => [name, true])]);
  assert.deepEqual(Object.keys(line(page, names[2]).no), ["rename"]);
  assert.deepEqual([line(page, names[2]).file.nth, line(page, names[0]).file.nth, line(page, names[0]).file.place, line(page, names[0]).file.copy], [1, 3, "first", false]);
  assert.equal(page.drop, "영구 저장소에만 놓을 수 있음");
  assert.equal(page.into, "이미 저장소");
  // The name of a backup alone makes no backup file.
  await writeFile(join(shelf, names[1]), "abc");
  await writeFile(join(dest, "Sample-20261231-100000.zip"), "abc");
  for (const [dir, name] of [[shelf, names[1]], [dest, "Sample-20261231-100000.zip"]]) {
    const one = line(await list(dir), name);
    assert.equal(one.file, undefined);
    assert.deepEqual(Object.keys(one.no), ["move", "copy", "rename", "delete"]);
  }

  // Folders of a permanent store.
  page = await list(shelf);
  assert.deepEqual(page.entries.map((one) => one.name), ["Empty", "Sample", names[1]]);
  assert.deepEqual([line(page, "Sample").inside, line(page, "Sample").no, line(page, "Sample").drop, line(page, "Sample").cards[0].id], [{ backups: 1, others: 0 }, {}, "", "card"]);
  assert.equal(line(page, "Sample").bytes, 3);
  assert.equal(line(await list(home), names[0]).at, log[0].at); // when it was backed up, not when it was copied
  assert.match(line(page, "Empty").no.move, /삭제만/);
  await writeFile(join(home, "note.txt"), "mine");
  const mixed = line(await list(shelf), "Sample");
  assert.deepEqual([mixed.inside, mixed.no.move, mixed.no.copy, mixed.no.delete], [{ backups: 1, others: 1 }, "백업 파일이 아닌 것 1개 있음", "백업 파일이 아닌 것 1개 있음", "백업 파일이 아닌 것 1개 있음"]);
  assert.deepEqual((await lookAt(home)).no, mixed.no);
  const under = await backupsUnder(shelf);
  assert.deepEqual([under.files.map((one) => one.path), under.others], [[join(home, names[0])], 2]);
  assert.deepEqual(await shelfOf(home), { role: "permanent", root: shelf, sub: "Sample", no: "", depot: "far" });
  assert.equal(await shelfOf(plain), undefined);
  // One that is only for a card takes files in the folder of the card and at its top.
  await mkdir(join(own, "Other"));
  page = await list(own);
  assert.equal(page.drop, "");
  assert.equal(line(page, "Other").drop, "이 카드의 폴더에만 놓을 수 있음");

  // Outside: everything is seen, nothing can be done but making a folder.
  for (let i = 0; i < 130; i++) await writeFile(join(plain, `file ${i}.txt`), "x".repeat(i));
  await mkdir(join(plain, "Folder"));
  page = await list(plain);
  assert.deepEqual([page.entries.length, page.total, page.entries[0].name, page.entries[0].no.copy, page.make, page.drop, page.into], [100, 131, "Folder", "빈 폴더는 삭제만 가능", "", "저장소 밖은 보기만 가능", ""]);
  const rest = await listOf({ path: plain, after: page.next }, true);
  assert.deepEqual([rest.entries.length, rest.next, rest.entries[0].name, rest.entries.at(-1).name], [31, undefined, "file 99.txt", "file 129.txt"]);
  assert.equal((await list(plain, { sort: "bytes", down: true })).entries[1].name, "file 129.txt");
  assert.deepEqual((await list(plain, { word: "FILE 12" })).entries.length, 11);
  assert.deepEqual((await list(root, { word: names[0], deep: true })).entries.map((one) => [one.path, !!one.file]), [[join(dest, names[0]), true], [join(home, names[0]), true]]);
  assert.deepEqual(await makeIn({ path: plain, name: "New" }), { path: join(plain, "New"), name: "New" });
  await assert.rejects(makeIn({ path: plain, name: "New" }), /중복되는 이름 있음/);
  await assert.rejects(makeIn({ path: plain, name: "../out" }), /폴더 이름으로 쓸 수 없음/);

  // Who may only look sees the stores and nothing else, also not through a link.
  await assert.rejects(list(plain, {}, false), /권한 없음/);
  await assert.rejects(list(join(shelf, "..", "plain"), {}, false), /권한 없음/);
  await assert.rejects(about({ path: plain }, false), /권한 없음/);
  page = await list(home, {}, false);
  assert.deepEqual([page.way.map((one) => one.path), page.up, page.make], [[shelf, home], shelf, "권한 없음"]);
  assert.equal((await list(shelf, {}, false)).up, null);
  await symlink(plain, join(shelf, "Link"), "junction");
  await assert.rejects(list(join(shelf, "Link"), {}, false), /권한 없음/);
  assert.equal((await list(join(shelf, "Link"))).store, undefined);
  assert.deepEqual(Object.keys(line(await list(shelf), "Link").no).length, 4);

  // From the dashboard to a file, and to the folder of a card.
  const held = line(await list(home), names[0]).file;
  assert.deepEqual([held.place, held.copy], ["store store Sample", true]);
  const found = await find({ job: "card", place: held.place, name: names[0] }, false);
  assert.deepEqual([found.path, found.entry.path], [home, join(home, names[0])]);
  assert.equal((await find({ job: "card", place: "store" }, true)).path, home);
  assert.equal((await find({ job: "card", place: "mine" }, true)).path, own);
  assert.equal((await find({ job: "card", place: "first" }, true)).path, dest);

  for (const place of ["far", "store", "store store", "store store Sample", "store far"]) {
    assert.equal((await find({ job: "card", place }, true)).path, home);
    assert.equal((await find({ job: "card", place, name: names[0] }, true)).entry.path, join(home, names[0]));
  }
  await assert.rejects(find({ job: "card", place: "mine", name: names[0] }, true), /저장 위치에 없음/);
  await assert.rejects(find({ job: "card", place: "none" }, true), /없는 저장 위치/);
  // As eggs: the folders, then the backup files below, the newest first.
  assert.deepEqual((await list(shelf, { eggs: true })).entries.map((one) => one.name), ["Empty", "Link", "Sample", names[0]]);
  assert.deepEqual((await list(dest, { eggs: true })).entries.map((one) => one.name), names.toReversed());
  assert.deepEqual((await list(dest, { eggs: true, word: "100001" })).entries.map((one) => [one.name, one.file.nth]), [[names[1], 2]]);
  assert.equal((await list(plain, { eggs: true })).total, 132);

  // A folder becomes a store: for all, or of a card.
  const set = (path, role, cards) => setStore({ path, role, name: "Mine", shared: !cards, cards: cards ?? [] }), made = await Promise.all(["A", "B", "C"].map(async (name) => (await makeIn({ path: root, name })).path));
  for (const [dir, why] of [[dest, /이미 저장소/], [home, /이미 저장소 안/], [root, /안에 저장소가 있는/], [join(source, "in"), /원본 안/], [parse(root).root, /드라이브 맨 위/], [import.meta.dirname, /시스템이나 프로그램/]]) { if (dir !== parse(root).root) await mkdir(dir, { recursive: true }); await assert.rejects(set(dir, "permanent"), why); }
  await assert.rejects(set(made[1], "permanent", []), /백업 카드 선택 필요/);
  await assert.rejects(set(made[1], "permanent", ["none"]), /없는 백업/);
  await set(made[0], "permanent");
  await set(made[1], "permanent", ["card"]);
  await set(made[2], "backup", ["card"]);
  await assert.rejects(set(made[2], "backup", ["card"]), /이미 저장소/);
  const { jobs: [now], depots } = await read();
  assert.deepEqual(depots.map((d) => [d.dest, d.copy]), [[shelf, true], [made[0], true]]);
  assert.deepEqual([now.dest, now.stores.map((s) => s.dest), now.more.map((p) => p.dest), now.called[now.more[0].id]], [dest, [shelf, own, made[1]], [made[2]], "Mine"]);
  assert.deepEqual((await roots(true)).stores.filter((s) => made.includes(s.path)).map((s) => [s.path, s.role, s.shared]), [[made[0], "permanent", true], [made[2], "backup", false], [made[1], "permanent", false]]);

  const its = await about({ path: shelf }, true);
  assert.deepEqual([its.files, its.folders, its.bytes, its.cards[0].id], [3, 2, 10, "card"]);
  assert.ok(its.made && its.drive.total);
  // A file that somebody wrote over keeps its name, but cannot be moved or deleted any more.
  await writeFile(join(home, names[0]), "something else");
  stale();
  assert.equal((await lookAt(join(home, names[0]))).no.delete, "백업할 때와 내용이 달라 삭제 불가");
  await update(() => {});
});
