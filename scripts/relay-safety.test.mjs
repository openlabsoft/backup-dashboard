// Run after build with node --test scripts/relay-safety.test.mjs. Only made-up folders, PCs and files: how safe a card is, as the phone is told.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = await fs.mkdtemp(join(tmpdir(), "fake-relay-safety-"));
Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3996" });
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
test.after(() => fs.rm(root, { recursive: true, force: true }));
const { byCard, ownSafety, peerTold, phoneSafety } = lib("relay-safety"), { summary, relayPeer, virtualSummary } = lib("relay-pcs"), { read } = lib("store");
const same = (text) => text;

test("what lies on the other PCs counts too, and no path gets out", () => {
  const own = { found: [{ title: "D:\\secret\\backup", at: "2026-12-30T10:00:00Z", sits: "other" }], gaps: [] };
  const lodgers = byCard([{ job: "a", title: "me@example.com", at: "2026-12-31T10:00:00Z" }, { job: "b", title: "Cloud", cloud: true }]);
  assert.equal(phoneSafety("a", undefined, []).safety, undefined);
  const { safety } = phoneSafety("a", peerTold(own), [{ name: "Office", lodgers }, { name: "Old" }]);
  assert.deepEqual(safety, { level: "safe", files: true,
    disk: { state: "yes", at: [{ title: "저장소", at: "2026-12-30T10:00:00.000Z" }, { title: "Office 영구 저장소", at: "2026-12-31T10:00:00.000Z" }] },
    pc: { state: "yes", at: [{ title: "Office 영구 저장소", at: "2026-12-31T10:00:00.000Z" }] }, cloud: { state: "no", at: [] } });
  assert.deepEqual(phoneSafety("b", peerTold(own), [{ name: "Office", lodgers }]).safety.cloud, { state: "yes", at: [{ title: "Office Cloud" }] });
  const none = phoneSafety("c", peerTold(own), [{ name: "Office", lodgers }, { name: "Old" }]).safety;
  assert.deepEqual([none.level, none.pc.state], ["fair", "unknown"]);
  const many = phoneSafety("c", { found: Array.from({ length: 5 }, (_, i) => ({ title: `S${i}`, sits: "other" })), gaps: [] }, []).safety;
  assert.deepEqual([many.disk.at.length, many.disk.more], [3, 2]);
  assert.equal(peerTold({ found: "x" }), undefined);
});

test("a card of this PC: only files that are there and passed their test", async () => {
  const at = (name) => join(root, name), history = join(root, "data", "history"), names = [0, 1].map((i) => `Sample-20261230-10000${i}`);
  const job = { id: "card", type: "folder", method: "copy", name: "Sample", source: at("input"), dest: at("first"), keep: 20, days: 1, stores: [{ id: "safe", dest: at("vault"), name: "Vault" }] };
  const empty = { ...job, id: "empty", name: "Empty", dest: at("nothing"), stores: undefined };
  for (const dir of [job.source, history, at("nothing"), join(at("first"), names[0]), join(at("first"), names[1]), join(at("vault"), job.name, names[0])]) await fs.mkdir(dir, { recursive: true });
  for (const dir of [join(at("first"), names[0]), join(at("first"), names[1]), join(at("vault"), job.name, names[0])]) await fs.writeFile(join(dir, "a.txt"), "abc");
  await fs.writeFile(join(at("first"), "backup-dashboard.json"), JSON.stringify({ jobId: job.id, source: job.source, snapshots: names }));
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - 10000 + i * 1000).toISOString(), durationMs: 11000 }));
  await fs.writeFile(join(history, "card.jsonl"), log.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const pc = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
  await fs.writeFile(join(root, "data", "backups.json"), JSON.stringify({ relay: { pc, used: [], leaving: [] }, jobs: [job, empty], logs: { card: log.toReversed() }, state: {} }));
  const d = await read(), cards = () => Object.fromEntries(summary(d, same).pcs[0].cards.map((card) => [card.id, card.safety]));
  await relayPeer(d);
  assert.equal(cards().card, undefined); // not looked at yet
  await ownSafety(d, true);
  assert.deepEqual((await ownSafety(d)).safety.card.found.map(({ title, at }) => [title, at]), [["최종 저장 위치", log[1].at], ["Vault", log[0].at]]);
  await relayPeer(d);
  assert.deepEqual([cards().empty.level, cards().empty.files], ["danger", false]);
  assert.equal(cards().card.files, true);
  assert(!JSON.stringify(cards()).includes("fake-relay-safety"));
  // The newest did not come back in its test: the one before counts.
  await fs.writeFile(join(history, "drills.jsonl"), JSON.stringify({ id: "1", at: new Date().toISOString(), job: "card", file: names[1], place: "first", result: "failed", message: "x" }) + "\n");
  await ownSafety(d, true); // a look may still have been going on
  await ownSafety(d, true);
  assert.equal((await ownSafety(d)).safety.card.found[0].at, log[0].at);
});

test("virtual cards", async () => {
  const { begin, make } = lib("virtual/run"), { World } = lib("virtual/world");
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 3, cards: 12, runs: 10, files: 4, drills: true, troubles: [] });
  clearInterval(world.timer);
  const { pcs, local } = virtualSummary(await read(), world, same), cards = [...local, ...pcs.flatMap((pc) => pc.cards)];
  assert(cards.length > 3);
  for (const { system, version } of pcs) assert.deepEqual([system, version === null || version > 0], ["windows", true]);
  for (const { safety } of cards) { assert(["safe", "fair", "danger", "unknown"].includes(safety.level)); for (const kind of ["disk", "pc", "cloud"]) assert(Array.isArray(safety[kind].at)); }
  assert(new Set(cards.map(({ safety }) => safety.level)).size > 1);
});

test("a card where nothing older is deleted now", async () => {
  const { holdOf } = lib("hold"), hold = { at: "2026-12-31T10:00:00.000Z", size: 10, usual: 100 };
  const job = { id: "x", method: "copy", keep: 5, dest: "D:\\a", size: 10, count: 7, counts: { first: 7, two: 3 }, more: [{ id: "two", dest: "E:\\a" }, { id: "off", dest: "F:\\a", placeOff: true }], rooms: { first: { free: 1000 }, two: { free: 250 }, off: { free: 1 } }, log: [] };
  assert.equal(holdOf(job), undefined);
  assert.deepEqual(holdOf({ ...job, hold }), { ...hold, count: 7, keep: 5, free: 250, more: 2 });
  assert.deepEqual(holdOf({ ...job, hold, method: "sync" }), { ...hold, sync: true, free: 250 });
  assert.deepEqual(holdOf({ ...job, hold, counts: {}, rooms: {} }), hold);
  const d = await read();
  d.usual = { card: { key: "", since: hold.at, hold } };
  await relayPeer(d);
  const [card, empty] = summary(d, same).pcs[0].cards;
  assert.deepEqual([card.hold.usual, card.hold.keep, empty.hold], [100, 20, undefined]);
  delete d.usual;
  await relayPeer(d);
  assert.equal(summary(d, same).pcs[0].cards[0].hold, undefined);
});

test("the PCs that are connected, and those that look after this one", async () => {
  const d = await read(), { links, linkOf } = lib("pc-link"), at = "2026-12-31T10:00:00.000Z";
  assert.deepEqual(summary(d, same).bosses, []);
  const boss = (id, name) => ({ id, name, addresses: ["http://203.0.113.5:3999"], key: "fake-key", secret: "fake-secret" });
  links.set("one", Object.assign(linkOf(), { line: {} }));
  d.bosses = [boss("one", "Main"), boss("two", "203.0.113.5"), ...Array.from({ length: 120 }, (_, i) => boss("more" + i, "More"))];
  d.pcs = { key: "fake-key", list: [{ id: "far", name: "Office", system: "linux", hash: "fake-hash", disconnectedAt: at }] };
  await relayPeer(d);
  const told = summary(d, same), [own, far] = told.pcs;
  assert.deepEqual(told.bosses.slice(0, 2), [{ id: "one", name: "Main", online: true }, { id: "two", name: "PC", online: false }]);
  assert.equal(told.bosses.length, 100);
  assert.deepEqual([own.system, Number.isInteger(own.version)], [lib("platform").system, true]);
  assert.deepEqual([far.system, far.version, far.connected, far.seen], ["linux", null, false, at]);
  assert(!/fake-|203\.0/.test(JSON.stringify(told)));
  links.delete("one");
  delete d.bosses;
  delete d.pcs;
});

test("when a backup last went well", async () => {
  const d = await read(), told = () => summary(d, same).pcs[0].cards[0], at = "2026-12-31T10:00:00.000Z";
  assert.equal(told().success, null);
  d.state = { card: { status: "failed", finishedAt: "2026-12-31T12:00:00.000Z", lastSuccess: at } };
  assert.deepEqual([told().success, told().last], [at, "2026-12-31T12:00:00.000Z"]);
  d.state = {};
  d.jobs[0].draft = true;
  assert.equal("success" in told(), false);
  delete d.jobs[0].draft;
});
