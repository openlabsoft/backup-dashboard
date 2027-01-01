// Run after build with node --test scripts/relay-across.test.mjs. Only made-up files. The other PC is this program itself, and nothing is really sent: what is asked of it and of ship.ts is looked at.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", FAR = "other-pc", names = [0, 1].map((i) => `Sample-20261230-10000${i}.zip`);

test("files of the lists go from one PC to a store of another one", async (t) => {
  const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-across-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  process.env.PORT = "3998";
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js"), sent = [], levels = [];
  const mock = (name, other) => { const key = require.resolve("../dist/lib/" + name + ".js"); require.cache[key] = { loaded: true, exports: { ...lib(name), ...other } }; };
  let old = false;
  mock("pcs", { farView: () => ({ online: true }), stateOf: () => undefined, through: async (id, level, method, url, said) => {
    assert.deepEqual([id, method, url], [FAR, "POST", "/api/jobs/phone-explore"]);
    if (old) return { status: 404, body: null };
    levels.push(level);
    const { owner, body } = JSON.parse(JSON.stringify(said));
    return { status: 200, body: JSON.parse(JSON.stringify(await lib("relay-explore").explorePeer(body, owner, "Phone", () => true))) };
  } });
  mock("ship", { ship: async (wish, level, move) => { sent.push([wish, level, move]); }, shipView: () => ({ share: 1, ended: { good: true, text: "" } }), shipThere: async ({ name }) => ({ there: name === names[1] ? { bytes: 3, mark: "seen" } : null, sent: { bytes: 3 } }) });
  for (const name of ["relay-pcs", "relay-files", "relay-explore"]) delete require.cache[require.resolve("../dist/lib/" + name + ".js")];

  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * 864e5).toISOString(), size: 3, durationMs: 10 * 864e5, names: { first: message } }));
  const dest = join(root, "one"), shelf = join(root, "shelf"), source = join(root, "source");
  for (const dir of [dest, shelf, source, join(root, "data", "history")]) await mkdir(dir, { recursive: true });
  for (const name of names) await writeFile(join(dest, name), "abc");
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source, snapshots: names }));
  await writeFile(join(root, "data", "history", "card.jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, relay: { pc: PC, used: [], leaving: [] }, pcs: { list: [{ id: FAR, name: "Other" }] }, jobs: [{ id: "card", name: "Sample", source, dest, type: "folder", method: "zip", keep: 12, enabled: false, stores: [] }], state: {}, logs: { card: log.toReversed() }, depots: [{ id: "far", name: "Far", dest: shelf, copy: true }, { id: "near", name: "Near", dest: join(root, "near") }], notify: { phone: { show: true, files: true, list: [] } } }));
  const { read } = lib("store"), { exploreOrder } = lib("relay-explore"), { fileStep } = lib("relay-files"), { phoneRead } = lib("relay-read");
  const rows = (await phoneRead(await read(), { what: "files", by: "file", page: 1 })).data, fids = names.map((name) => rows.find((r) => r.name === name).fid);
  const act = async (body) => exploreOrder(await read(), { explore: true, ...body }, "phone", "Phone", undefined, () => true);
  const follow = async ({ follow }, act) => { for (let advance = true; ;) { const { more, ...said } = await fileStep({ follow, act, advance }, "phone", "Phone"); if (said.state !== "running") return said; advance = more; await wait(20); } };

  for (const [pc, toPc, from, to] of [[PC, FAR, "", FAR], [FAR, PC, FAR, ""]]) {
    sent.length = 0;
    const body = { act: "copy", pc, toPc, fids, store: "far" }, asked = await act({ ...body, check: true });
    assert.deepEqual([asked.count, asked.size, asked.refused, asked.there.map((one) => one.fid)], [2, 6, [], [fids[1]]]);
    // What is there already stays as it is, or gives way when that is said.
    assert.deepEqual(await follow(await act({ ...body, once: asked.once }), "copy"), { state: "ok", done: 1, failed: [], count: 1, percent: 100 });
    assert.deepEqual(sent, [[{ id: "card", name: names[0], from: "first", pc: from, to, depot: "far", over: undefined }, "edit", false]]);
    const again = { ...body, act: "move", fids: [fids[1]] }, { once, count, refused } = await act({ ...again, check: true });
    // The newest backup of a card does not leave it.
    if (!count) { assert.equal(refused.length, 1); continue; }
    assert.equal((await follow(await act({ ...again, once, overwrite: true }), "move")).done, 1);
    assert.deepEqual(sent[1].slice(1), ["delete", true]);
    assert.equal(sent[1][0].over, "seen");
  }
  assert.ok(levels.every((level) => level === "edit"));
  const body = { act: "copy", pc: PC, toPc: FAR, fids, check: true };
  await assert.rejects(act({ ...body, store: "gone" }), /없는 저장 위치/);
  const wrong = await act({ ...body, store: "near" });
  assert.deepEqual([wrong.once, wrong.count, wrong.refused.length], [undefined, 0, 2]);
  old = true;
  await assert.rejects(act({ ...body, store: "far" }), /버전업/);
});
