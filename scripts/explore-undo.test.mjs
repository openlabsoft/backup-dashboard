// Run after build with node --test scripts/explore-undo.test.mjs. Only made-up files, all in one new folder.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";

const DAY = 864e5, PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", names = [0, 1, 2].map((i) => `Sample-20261230-10000${i}.zip`);

test("what was moved goes back, and never over anything", async (t) => {
  const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-undo-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  process.env.PORT = "3998";
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const { shared, readHistory } = lib("store"), { makeIn, stale } = lib("explore"), { carry, carryOut, putBack } = lib("disk-moves"), { copyView } = lib("copies"), { marksOf, unmake, sweep } = lib("explore-undo"), { needs } = lib("login"), { dropAt } = lib("disks"), { nameAt } = lib("disk-files");
  const at = (...parts) => join(root, ...parts), dest = at("one"), other = at("two"), shelf = at("shelf"), source = at("source"), a = at("a"), json = (file) => JSON.parse(readFileSync(file, "utf8"));
  // As of two places each knows its own name of it, and nothing tells its size.
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * DAY).toISOString(), size: 3, durationMs: 60_000, names: { first: message, more: message } }));
  for (const dir of [join(dest), other, join(shelf, "Sample"), source, a, at("data", "history"), at("temp")]) await mkdir(dir, { recursive: true });
  for (const dir of [dest, other]) {
    for (const name of names) await writeFile(join(dir, name), "abc");
    await writeFile(join(dir, "backup-dashboard.json"), JSON.stringify({ jobId: "card", type: "folder", source, snapshots: names }));
  }
  const many = { id: "more", dest: other }, job = { id: "card", name: "Sample", source, dest, tempDir: at("temp"), type: "folder", method: "zip", keep: 12, enabled: false, stores: [{ id: "store", name: "", dest: shelf, depot: { id: "far", sub: "Sample" } }] };
  const save = async (more) => {
    await writeFile(at("data", "history", "card.jsonl"), log.map((e) => JSON.stringify(more ? { ...e, durationMs: 10 * DAY } : { ...e, names: { first: e.message } }) + "\n").join(""));
    await writeFile(at("data", "backups.json"), JSON.stringify({ depotsSplit: true, relay: { pc: PC, used: [], leaving: [] }, notify: { phone: { show: true, files: true, list: [] } }, jobs: [{ ...job, ...(more && { more: [many] }) }], state: {}, logs: { card: log.toReversed() }, depots: [{ id: "far", name: "Far", dest: shelf, copy: true }] }));
    stale();
  };
  const ended = async () => { for (;;) { const view = copyView("card"); if (view?.ended) { await shared.queue; stale(); return view.ended; } await new Promise((ok) => setTimeout(ok, 20)); } };
  const marks = async (...paths) => (await marksOf({ paths })).marks, lies = async (name) => (await marksOf({ files: [{ job: "card", name }] })).lies[0], snaps = (dir) => json(join(dir, "backup-dashboard.json")).snapshots;
  const entry = async (name) => (await readHistory("card")).find((e) => nameAt(e, "first") === name);

  for (const [url, level] of [["undo/marks", "edit"], ["undo/folder", "delete"], ["undo/sweep", "delete"]]) assert.deepEqual([needs("POST", `/api/explore/${url}`), needs("POST", `/api/pc/x/api/explore/${url}`)], [level, level]);

  // A mark tells a changed file from the one that was left there, and a folder only which one it is.
  await save(false);
  await writeFile(join(a, "x.txt"), "one");
  const [file, folder, none, cloud] = await marks(join(a, "x.txt"), a, join(a, "no"), "cloud:x");
  assert.ok(file && folder.startsWith("folder ") && none === "" && cloud === "?");
  await writeFile(join(a, "x.txt"), "other");
  assert.notEqual((await marks(join(a, "x.txt")))[0], file);
  assert.equal((await marks(a))[0], folder);

  // From the place of the backup into a store and back: it is among its backups again, in the log and in the list of the place.
  const [one] = names, home = join(dest, one), far = join(shelf, "Sample", one);
  const go = async () => { await carry("card", { from: "first", name: one, depot: "far" }, true); return ended(); };
  const back = async (wish = {}) => { await putBack("card", { from: "store store Sample", name: one, back: "first", was: home, ...wish }); return ended(); };
  assert.deepEqual(await lies(one), []);
  assert.ok((await go()).good);
  assert.deepEqual([existsSync(home), await lies(one), snaps(dest).includes(one), (await entry(one)).gone], [false, [far], false, true]);
  await assert.rejects(back({ was: join(a, one) }), /저장 위치가 바뀜/); // only to where it was
  await assert.rejects(back({ name: names[1], was: join(dest, names[1]) }), /없는 백업 파일/); // one that never went
  await writeFile(home, "somebody else's");
  await assert.rejects(back(), /원래 자리에 같은 이름의 파일이 있음/);
  assert.deepEqual([readFileSync(home, "utf8"), existsSync(far)], ["somebody else's", true]);
  await rm(home);
  assert.ok((await back()).good);
  assert.deepEqual([readFileSync(home, "utf8"), existsSync(far), snaps(dest).includes(one), (await entry(one)).gone, (await entry(one)).goneAt], ["abc", false, true, undefined, undefined]);
  await assert.rejects(back(), /./); // not twice

  // The same out of the stores.
  await carryOut("card", { from: "first", name: one, out: a }, true);
  assert.ok((await ended()).good);
  assert.deepEqual(await lies(one), [join(a, one)]);
  assert.ok((await back({ from: `out ${join(a, one)}` })).good);
  assert.deepEqual([existsSync(home), existsSync(join(a, one)), await lies(one)], [true, false, []]);

  // Of two places only the one that it left gets it, and there it counts as unchanged: it can be moved and deleted again.
  await save(true);
  assert.ok((await go()).good);
  assert.deepEqual([(await entry(one)).gone, (await entry(one)).goneAt], [undefined, ["first"]]);
  assert.ok((await back()).good);
  assert.deepEqual([(await entry(one)).goneAt, snaps(dest).length, existsSync(join(other, one))], [undefined, 3, true]);
  // The file there is newer than the backup now. Only when it came back tells that nobody else changed it.
  const lines = (await readHistory("card")).toReversed().map((e) => JSON.stringify({ ...e, durationMs: 60_000 }) + "\n").join("");
  await writeFile(at("data", "history", "card.jsonl"), lines.replace(/"backAt":\{[^}]*\},?/g, "").replace(/,\}/g, "}"));
  stale();
  assert.match((await go()).text, /내용이 다름/);
  await writeFile(at("data", "history", "card.jsonl"), lines);
  stale();
  assert.ok((await go()).good);
  assert.ok((await back()).good);
  await dropAt("card", "first", one, false);
  assert.deepEqual([existsSync(home), existsSync(join(other, one))], [false, true]);

  // A new folder goes only while it is the same one and empty.
  const made = await makeIn({ path: a, name: "fresh" }), [mark] = await marks(made.path);
  await writeFile(join(made.path, "in.txt"), "x");
  await assert.rejects(unmake({ path: made.path, mark }), /비어 있지 않음/);
  await rm(join(made.path, "in.txt"));
  await assert.rejects(unmake({ path: made.path, mark: folder }), /그 자리에 없음/);
  await unmake({ path: made.path, mark });
  assert.equal(existsSync(made.path), false);

  // Folders that were made for the files: all of them or, where something came in, none.
  await mkdir(join(a, "came", "deep"), { recursive: true });
  const [came] = await marks(join(a, "came"));
  await writeFile(join(a, "came", "deep", "x"), "x");
  await sweep({ folders: [{ path: join(a, "came"), mark: came }] });
  assert.deepEqual(await readdir(join(a, "came", "deep")), ["x"]);
  await rm(join(a, "came", "deep", "x"));
  await sweep({ folders: [{ path: join(a, "came"), mark: came }] });
  assert.equal(existsSync(join(a, "came")), false);
  await assert.rejects(sweep({ folders: [{ path: a, mark: came }] }), /바뀜/);
});