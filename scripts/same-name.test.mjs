// Run after build with node --test scripts/same-name.test.mjs. Only made-up files.
import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const DAY = 864e5, names = [0, 1, 2, 3].map((i) => `Sample-20261230-10000${i}.zip`), id = "card";

test("a file is no backup only because it has the name of one", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-name-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = root;
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const { shared, dataDir, read } = lib("store"), { copyView, namesThere } = lib("copies"), { carry } = lib("disk-moves"), { retention, taskView } = lib("disks"), { ship, shipBatch, shipView } = lib("ship");
  assert.equal(dataDir, root);
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * DAY).toISOString(), size: 3, durationMs: 10 * DAY, names: { first: message, second: message } }));
  const dest = join(root, "one"), two = join(root, "two"), shelf = join(root, "shelf"), far = join(root, "far"), mine = join(shelf, "Sample");
  for (const dir of [dest, two, far, mine, join(root, "history")]) await mkdir(dir, { recursive: true });
  const source = join(root, "source"), job = { id, name: "Sample", source, dest, type: "folder", method: "zip", keep: 12, more: [{ id: "second", dest: two }], stores: [{ id: "store", name: "Store", dest: shelf }] };
  for (const dir of [dest, two]) {
    for (const name of names) await writeFile(join(dir, name), "abc");
    await writeFile(join(dir, "backup-dashboard.json"), JSON.stringify({ jobId: id, source, snapshots: names }));
  }
  await writeFile(join(root, "history", id + ".jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(root, "backups.json"), JSON.stringify({ jobs: [job], state: {}, logs: { [id]: log.toReversed() }, depots: [{ id: "far", name: "Far", dest: far, copy: true }] }));
  const bring = async (i) => { await carry(id, { from: "first", name: names[i], store: "store" }, false); assert.equal(copyView(id).from, "first"); await shared.queue; assert.equal(copyView(id).ended.text, "백업 파일 복사 완료"); };
  const has = async () => (await namesThere((await read()).jobs[0], "store")).sort();
  const rule = { where: "copies", free: true, n: 1, ids: [id] };
  const tidy = async () => {
    const { token } = await retention(rule, false), { id: key } = await retention({ ...rule, token, confirmed: true }, true);
    for (let i = 0; i < 200 && !taskView(key).over; i++) await wait(20);
    return taskView(key).rows.map(({ name, state, why }) => [name, state, why]);
  };

  // Two real copies between files that only have such a name.
  await writeFile(join(mine, names[3]), "xyz");
  await bring(0);
  await bring(1);
  assert.deepEqual(await has(), [names[0], names[1]]);
  // The newest is not the backup it is called after: nothing is deleted for it.
  assert.deepEqual(await tidy(), [[names[0], "failed", "남길 파일이 원본과 다름. 정리 안 함"], [names[1], "failed", "앞선 삭제 실패로 정리 중단"]]);
  assert.deepEqual(await readdir(mine), [names[0], names[1], names[3]]);
  await rm(join(mine, names[3]));
  // Of another size: that is seen at once, also with several places.
  await writeFile(join(mine, names[2]), "something else");
  await bring(3);
  assert.match((await retention(rule, false)).cards[0].reason, /정리 제외/);
  assert.deepEqual(await has(), [names[0], names[1], names[3]]);
  await rm(join(mine, names[2]));
  assert.deepEqual(await tidy(), [[names[0], "gone", undefined], [names[1], "gone", undefined]]);
  assert.deepEqual(await readdir(mine), [names[3]]);

  // The way to other PCs and clouds: the list says that it was brought, but that is not enough.
  const wish = { id, pc: "", to: "", depot: "far" }, guests = async () => (await read()).guests ?? [];
  const over = async () => { for (let i = 0; i < 400 && !shipView(id)?.ended; i++) await wait(20); return shipView(id).ended.text; };
  const send = async (move = false) => { await shipBatch(wish, [{ name: names[0], from: "first" }], "delete", move, false); return over(); };
  assert.equal(await send(), "1개 복사");
  const at = async () => { const [one, more] = await guests(); assert.equal(more, undefined); return join(far, one.sub, one.name); }, first = (await guests())[0].id;
  assert.equal(await send(), "이미 있음");
  await writeFile(await at(), "xyz");
  assert.equal(await send(), "1개 실패 (같은 이름의 다른 파일)");
  assert.equal(await readFile(await at(), "utf8"), "xyz");
  await writeFile(await at(), "abc");
  assert.equal(await send(), "이미 있음");
  assert.ok(await fs.stat(join(dest, names[0])));
  await rm(await at());
  assert.equal(await send(), "1개 복사");
  assert.notEqual((await guests())[0].id, first);
  assert.equal(await readFile(await at(), "utf8"), "abc");
  // Lost again: a move brings it, and only then the original goes.
  await rm(await at());
  await ship({ ...wish, name: names[0], from: "first" }, "delete", true);
  assert.equal(shipView(id).from, "first");
  assert.equal(await over(), "백업 파일 이동 완료");
  assert.equal(await readFile(await at(), "utf8"), "abc");
  await assert.rejects(fs.stat(join(dest, names[0])), /ENOENT/);
  // A store that is away has lost nothing.
  await fs.rename(far, far + "-away");
  await shipBatch(wish, [{ name: names[0], from: "second" }], "delete", false, false);
  assert.match(await over(), /드라이브나 공유 폴더를 찾을 수 없음/);
  await fs.rename(far + "-away", far);
  assert.equal(await readFile(await at(), "utf8"), "abc");
});