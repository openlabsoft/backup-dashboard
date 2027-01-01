// Run after build with node --test scripts/explore-free.test.mjs. Only made-up files, all in one new folder.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";

const DAY = 864e5, PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", names = [0, 1, 2].map((i) => `Sample-20261230-10000${i}.zip`), top = parse(import.meta.dirname).root;

test("what lies outside of the stores can be changed, and backup files go there and back", async (t) => {
  const root = await realpath(await mkdtemp(join(top, "fake-free-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  process.env.PORT = "3998";
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const { read, shared } = lib("store"), { listOf, stale } = lib("explore"), { carry, carryOut, outThere, standing } = lib("disk-moves"), { copyView } = lib("copies"), { checkAll, carryAll } = lib("explore-moves");
  const { checkFree, beginFree, freeTask, renameFree } = lib("explore-free"), { needs } = lib("login"), { guardOf } = lib("explore-guard");
  const at = (...parts) => join(root, ...parts), dest = at("one"), shelf = at("shelf"), source = at("group", "source"), a = at("a"), b = at("b"), say = (file) => readFileSync(file, "utf8");
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * DAY).toISOString(), size: 3, durationMs: 10 * DAY, names: { first: message } }));
  for (const dir of [dest, join(shelf, "Sample"), source, join(a, "deep", "er"), b, at("data", "history"), at("temp")]) await mkdir(dir, { recursive: true });
  for (const name of names) await writeFile(join(dest, name), "abc");
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source, snapshots: names }));
  const job = { id: "card", name: "Sample", source, dest, tempDir: at("temp"), type: "folder", method: "zip", keep: 12, enabled: false, stores: [{ id: "store", name: "", dest: shelf, depot: { id: "far", sub: "Sample" } }] };
  await writeFile(at("data", "history", "card.jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, relay: { pc: PC, used: [], leaving: [] }, notify: { phone: { show: true, files: true, list: [] } }, jobs: [job], state: {}, logs: { card: log.toReversed() }, depots: [{ id: "far", name: "Far", dest: shelf, copy: true }] }));
  for (const [file, its] of [[join(a, "x.txt"), "new"], [join(a, "deep", "y.txt"), "y"], [join(a, "deep", "er", "z.txt"), "z"], [join(b, "x.txt"), "old"]]) await writeFile(file, its);
  await symlink(source, join(a, "link"), "junction");
  const mine = (body) => { for (const one of [...body.paths, body.to ?? root]) assert.ok(one.startsWith(root)); return beginFree(body); }; // nothing but what was made up here
  const run = async (body) => { let its = await mine(body); while (!its.ended) { await new Promise((ok) => setTimeout(ok, 20)); its = freeTask(its); } return its; }, count = ({ done, skipped, replaced, failed }) => [done, skipped, replaced, failed];
  const list = async (path) => { stale(); return listOf({ path }, true); }, line = (page, name) => page.entries.find((one) => one.name === name);

  // Only the administrator, also on another PC.
  for (const url of ["check", "begin", "rename", "task", "stop"].map((one) => `/api/explore/free/${one}`)) assert.deepEqual([needs("POST", url), needs("POST", `/api/pc/x${url}`)], ["admin", "admin"]);

  // What the list tells: nothing is allowed by `no`, and `free` says what is with the check on.
  let page = await list(root);
  assert.deepEqual([line(page, "a").free, line(page, "a").take, line(page, "a").no.move, page.take], [{}, "", "저장소 밖은 보기만 가능", ""]);
  assert.deepEqual(["one", "shelf", "temp", "data", "group"].map((name) => !!(line(page, name).free?.move ?? line(page, name).store)), [true, true, true, true, true]);
  assert.match(line(page, "group").free.delete, /원본이 있는/);
  assert.match(line(await list(a), "link").free.move, /링크/);
  assert.deepEqual([(await list(source)).take, (await list(join(shelf, "Sample"))).take], ["백업 카드의 원본 안에 있어 불가", undefined]);

  // What is real on this PC is only asked about, and never handed to anything that changes files.
  const { touch, into } = await guardOf(await read()), real = process.platform === "win32" ? ["C:\\Windows", "C:\\Windows\\notepad.exe", "C:\\Program Files\\x", "C:\\ProgramData", "C:\\Users", "C:\\$Recycle.Bin\\x", "C:\\pagefile.sys"] : ["/etc", "/usr/bin"];
  for (const one of [...real, process.cwd(), join(process.cwd(), "package.json"), at("data", "history"), source, join(source, "x"), dest, at("temp")]) assert.ok(touch(one) && into(one), one);
  for (const one of [top, at("group"), root, ...(process.platform === "win32" ? ["C:\\Users\\somebody"] : [])]) assert.ok(touch(one) && !into(one), one);
  assert.deepEqual([touch(a), into(a), touch(join(a, "x.txt"))], ["", "", ""]);
  assert.ok(touch(join(a, "link", "x"), join(source, "x")) && into(join(a, "link"), source)); // by way of a link

  // The same with files that were made up: each is refused before anything begins.
  for (const path of [dest, join(dest, "backup-dashboard.json"), shelf, source, at("group"), at("temp"), at("data")]) {
    await assert.rejects(mine({ act: "delete", paths: [path] }), /./, path);
    await assert.rejects(renameFree({ path, name: "else" }), /./, path);
    assert.ok((await checkFree({ paths: [path], to: b })).items[0].no, path);
  }
  for (const to of [dest, join(shelf, "Sample"), source, at("temp"), at("data"), join(a, "link")]) for (const act of ["move", "copy"]) await assert.rejects(mine({ act, paths: [join(a, "x.txt")], to }), /./, to);
  await assert.rejects(renameFree({ path: join(a, "link"), name: "other" }), /링크/);
  assert.equal((await run({ act: "move", paths: [join(a, "link")], to: b })).failed, 1);
  assert.ok(existsSync(join(a, "link")) && existsSync(source));

  // Names.
  await assert.rejects(renameFree({ path: join(a, "x.txt"), name: "a/b" }), /./);
  await assert.rejects(renameFree({ path: join(a, "x.txt"), name: "deep" }), /중복되는 이름/);
  assert.equal((await renameFree({ path: join(a, "x.txt"), name: "X.txt" })).name, "X.txt");
  assert.ok((await readdir(a)).includes("X.txt"));
  await renameFree({ path: join(a, "X.txt"), name: "x.txt" });

  // What is there already stays, unless it is to be overwritten. Two folders become one.
  let check = await checkFree({ paths: [join(a, "x.txt"), join(a, "deep")], to: b });
  assert.deepEqual([check.goal.no, check.items.map((one) => [one.files, one.bytes, !!one.there])], ["", [[1, 3, true], [2, 2, false]]]);
  assert.deepEqual(count(await run({ act: "copy", paths: [join(a, "x.txt")], to: b })), [0, 1, 0, 0]);
  assert.equal(say(join(b, "x.txt")), "old");
  assert.deepEqual(count(await run({ act: "copy", paths: [join(a, "x.txt"), join(a, "deep")], to: b, over: true })), [2, 0, 1, 0]);
  assert.deepEqual([say(join(b, "x.txt")), say(join(b, "deep", "er", "z.txt")), existsSync(join(a, "deep", "y.txt"))], ["new", "z", true]);
  await writeFile(join(b, "deep", "y.txt"), "mine");
  await writeFile(join(a, "deep", "more.txt"), "more");
  await run({ act: "move", paths: [join(a, "deep")], to: b });
  assert.deepEqual([say(join(b, "deep", "y.txt")), say(join(b, "deep", "more.txt")), say(join(a, "deep", "y.txt")), existsSync(join(a, "deep", "more.txt"))], ["mine", "more", "y", false]);
  assert.match((await run({ act: "move", paths: [b], to: join(b, "deep") })).whys[0], /자기 안/);
  // Beside itself, and with a link in it.
  await run({ act: "copy", paths: [join(b, "x.txt")], to: b });
  await run({ act: "copy", paths: [join(b, "x.txt")], to: b });
  assert.ok(existsSync(join(b, "x - 복사본.txt")) && existsSync(join(b, "x - 복사본 (2).txt")));
  assert.deepEqual([(await run({ act: "copy", paths: [a], to: b })).whys[0], existsSync(join(b, "a"))], ["안에 링크가 있어 복사 불가", false]);
  assert.deepEqual((await readdir(b)).filter((name) => /copying/.test(name)), []);

  // A backup file goes out without the check, and the card does not count it any more.
  const send = async (work) => { await work; await shared.queue; stale(); return copyView("card").ended; };
  for (const out of [source, at("data"), at("temp"), dest, shelf, "one"]) await assert.rejects(carryOut("card", { from: "first", name: names[0], out }, true), /./, out);
  assert.deepEqual([(await checkAll({ paths: [join(dest, names[0])], to: b })).goal.out, (await checkAll({ paths: names.map((name) => join(dest, name)), to: b })).goal.alone], ["", ["Sample"]]);
  assert.deepEqual((await checkAll({ paths: [join(dest, names[0])], to: b })).goal.alone, []);
  assert.deepEqual(await send(carryOut("card", { from: "first", name: names[0], out: b }, true)).then(({ good, text }) => [good, text]), [true, "백업 파일 이동 완료"]);
  assert.deepEqual([existsSync(join(dest, names[0])), say(join(b, names[0]))], [false, "abc"]);
  await send(carryOut("card", { from: "first", name: names[1], out: join(b, "new", "folder") }, false));
  assert.ok(existsSync(join(dest, names[1])) && existsSync(join(b, "new", "folder", names[1])));
  // Another file by that name only gives way when that very one was seen.
  await writeFile(join(b, names[2]), "other");
  assert.equal((await send(carryOut("card", { from: "first", name: names[2], out: b }, true))).good, false);
  assert.deepEqual([say(join(b, names[2])), existsSync(join(dest, names[2]))], ["other", true]);
  const { there } = await outThere("card", { from: "first", name: names[2], out: b });
  assert.equal(there.bytes, 5);
  assert.equal((await send(carryOut("card", { from: "first", name: names[2], out: b, over: there.mark }, false))).good, true);
  assert.equal(say(join(b, names[2])), "abc");

  // Back into a store: only the very file that was put there. It goes along when its folder gets another name.
  await renameFree({ path: b, name: "c" });
  const c = at("c"), one = line(await list(c), names[0]);
  assert.deepEqual([one.file.card.id, one.file.place, one.no.move, one.free], ["card", `out ${join(c, names[0])}`, undefined, {}]);
  assert.equal((await standing("card", { from: one.file.place, name: names[0], depot: "far" })).there, null);
  assert.equal((await send(carry("card", { from: one.file.place, name: names[0], depot: "far" }, true))).text, "백업 파일 이동 완료");
  assert.deepEqual([existsSync(join(c, names[0])), line(await list(join(shelf, "Sample")), names[0]).file.card.id, (await read()).outs.length], [false, "card", 2]);
  await writeFile(join(c, names[2]), "abd");
  assert.equal(line(await list(c), names[2]).file, undefined);
  await assert.rejects(carry("card", { from: `out ${join(c, names[2])}`, name: names[2], depot: "far" }, true), /확인할 수 없는/);
  await assert.rejects(carry("card", { from: `out ${join(c, "x.txt")}`, name: "x.txt", depot: "far" }, true), /./);

  // The phone has no part in any of this: there it is as before.
  const { exploreRead, exploreStep } = lib("relay-explore"), far = { from: "", to: "" }, seen = async (path) => { stale(); return (await exploreRead(await read(), { pc: PC, ask: "list", path })).data.entries; };
  const [kept] = await seen(join(c, "new", "folder"));
  assert.deepEqual([kept.name, kept.file, kept.free, kept.take, kept.no.move, kept.no.copy], [names[1], undefined, undefined, undefined, "저장소 밖은 보기만 가능", "저장소 밖은 보기만 가능"]);
  const phone = async (id, to, act = "move") => exploreStep({ act, ids: [id], ...(to && { to }), check: true }, "me", "me", far).then((its) => its.once, () => undefined);
  await mkdir(join(shelf, "Empty"));
  const shelved = await seen(shelf), stored = await seen(join(shelf, "Sample")), idIn = (all, name) => all.find((one) => one.name === name).id;
  assert.deepEqual([await phone(kept.id, join(shelf, "Sample")), await phone(kept.id, undefined, "delete"), await phone(idIn(shelved, "Empty"), c), await phone(idIn(stored, names[0]), c), await phone(idIn(stored, names[0]), c, "copy")], Array(5).fill(undefined));
  assert.ok(await phone(idIn(stored, names[0]), join(shelf, "Empty"))); // what it could do it still can

  // A folder of a store: its files first, then what is left of it.
  await mkdir(join(shelf, "Group"));
  const inside = line(await list(join(shelf, "Sample")), names[0]).file;
  await send(carry("card", { from: inside.place, name: names[0], depot: "far", sub: "Group" }, true));
  check = await checkAll({ paths: [join(shelf, "Group")], to: c });
  assert.deepEqual([check.folders[0].no.move, check.items[0].rel], [undefined, "Group"]);
  await send(carryOut("card", { from: check.items[0].entry.file.place, name: names[0], out: join(c, "Group") }, true));
  await carryAll({ paths: [join(shelf, "Group")], to: c, move: true }, true);
  assert.deepEqual([existsSync(join(shelf, "Group")), existsSync(join(c, "Group", names[0]))], [false, true]);
  await assert.rejects(carryAll({ paths: [join(shelf, "Sample")], to: source, move: true }, true), /원본/);

  // Deleting: to the bin of Windows where there is one, and for good only where somebody was told so.
  const { bin } = await checkFree({ paths: [join(c, "deep"), join(c, "x.txt")] });
  await assert.rejects(mine({ act: "delete", paths: [join(c, "x.txt")], forever: bin }), /휴지통 상태/);
  assert.deepEqual(count(await run({ act: "delete", paths: [join(c, "deep"), join(c, "x.txt")], forever: !bin })), [2, 0, 0, 0]);
  assert.deepEqual([existsSync(join(c, "deep")), existsSync(join(c, "x.txt")), existsSync(source)], [false, false, true]);
  assert.match((await read()).acts[0].text, /^파일 탐색기에서/);
});
