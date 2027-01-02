// Run after build with node --test scripts/relay-zip.test.mjs. Only made-up files, all in one new folder.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, parse } from "node:path";
import test from "node:test";
import yazl from "yazl";

const PC = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff", NOISE = Buffer.from(Array.from({ length: 700_000 }, (_, i) => (i * 7919 + (i >> 7)) & 255));
const made = async (fill) => { const zip = new yazl.ZipFile(), all = []; fill(zip); zip.end(); for await (const one of zip.outputStream) all.push(one); return Buffer.concat(all); };

test("the phone opens a backup zip and gets single files out of it", async (t) => {
  const root = await realpath(await mkdtemp(join(parse(import.meta.dirname).root, "fake-phone-zip-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "data");
  process.env.PORT = "3995";
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const source = join(root, "source"), dest = join(root, "store"), outside = join(root, "outside");
  for (const dir of [source, dest, outside, join(root, "data", "history")]) await mkdir(dir, { recursive: true });
  const good = await made((zip) => {
    zip.addBuffer(Buffer.from("class Player {}"), "Assets/Scripts/Player.cs");
    zip.addBuffer(NOISE, "Assets/big.bin", { compress: false });
    zip.addBuffer(Buffer.from("한글"), "Assets/설명.txt");
    zip.addBuffer(Buffer.alloc(0), "empty.txt");
  });
  const wrong = Buffer.from(good), locked = Buffer.from(good);
  wrong[good.indexOf(NOISE.subarray(0, 64)) + 650_000] ^= 1;
  for (let at = 0; (at = locked.indexOf("PK\x01\x02", at, "latin1")) >= 0; at += 4) if (locked[at + 10] === 8) locked[at + 8] |= 1;
  const files = { "Sample-20261230-100001.zip": good, "Sample-20261230-100002.zip": wrong, "Sample-20261230-100003.zip": locked, "Sample-20261230-100004.7z": good }, names = Object.keys(files);
  for (const [name, bytes] of Object.entries(files)) await writeFile(join(dest, name), bytes);
  await writeFile(join(outside, "mine.zip"), good);
  await writeFile(join(dest, "backup-dashboard.json"), JSON.stringify({ jobId: "card", source, snapshots: names }));
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (9 - i) * 864e5).toISOString(), size: 3, durationMs: 1000, names: { first: message } }));
  await writeFile(join(root, "data", "history", "card.jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, relay: { pc: PC, used: [], leaving: [] }, jobs: [{ id: "card", name: "Sample", source, dest, type: "folder", method: "zip", keep: 12, enabled: false }], state: {}, logs: { card: log.toReversed() }, depots: [], notify: { phone: { show: true, files: true, list: [] } } }));
  const { read } = lib("store"), { exploreRead } = lib("relay-explore"), { phonePick, phoneDownload } = lib("relay-download"), { fetchIt } = lib("download"), { inZip } = lib("explore-path");
  const ask = async (body, files = true) => { const d = structuredClone(await read()); d.notify.phone.files = files; return (await exploreRead(d, { pc: PC, ...body })).data; };
  const at = (way = "", name = names[0]) => inZip(join(dest, name), way), get = async (path) => { const { pass, name, size } = await phonePick(path), all = []; for await (const one of fetchIt(pass).from) all.push(one); return { name, size, bytes: Buffer.concat(all) }; };

  // Which of them open, and why not.
  const page = await ask({ ask: "list", path: dest }), pack = (name) => page.entries.find((one) => one.name === name)?.pack;
  assert.equal(pack(names[0]), "");
  assert.equal(pack(names[3]), undefined); // no backup of the dashboard has that form
  assert.equal((await ask({ ask: "list", path: outside })).entries[0].pack, undefined);
  assert.equal((await ask({ ask: "about", path: join(dest, names[0]) })).entry.pack, "");

  // How many files are in it, and of which kinds most of them are, also for a phone that may only look.
  const fid = (name) => page.entries.find((one) => one.name === name).file.fid;
  for (const files of [true, false]) assert.deepEqual(await ask({ ask: "inside", fid: fid(names[0]) }, files), { files: 4, kinds: ["txt", "bin", "cs"] });
  await assert.rejects(ask({ ask: "inside", fid: "none" }), /저장 위치에 없음/);

  // Looking: as a folder, in which nothing can be done but fetching one file.
  const top = await ask({ ask: "list", path: at() }), [assets, empty] = top.entries;
  assert.deepEqual([top.zip.files, top.store.path, assets.name, assets.files, assets.pick, empty.pick], [4, dest, "Assets", 3, undefined, ""]);
  assert.ok(["move", "copy", "rename", "delete"].every((act) => empty.no[act] && assets.no[act]) && top.drop && top.make && !("free" in empty));
  const found = await ask({ ask: "list", path: at("Assets"), word: "player", deep: true });
  assert.deepEqual(found.entries.map((one) => [one.name, one.where.split(", ").at(-1)]), [["Player.cs", "Scripts"]]);
  const facts = await ask({ ask: "about", path: at("Assets/big.bin") });
  assert.deepEqual([facts.entry.bytes, facts.address, facts.entry.pick], [NOISE.length, join(dest, names[0], "Assets", "big.bin"), ""]);
  assert.ok((await ask({ ask: "list", path: at() }, false)).entries[1].pick);
  await assert.rejects(ask({ ask: "list", path: inZip(join(outside, "mine.zip")) }), /백업 파일이 아니라/);
  await assert.rejects(ask({ ask: "list", path: at("", names[3]) }), /zip만 가능/);
  assert.match((await ask({ ask: "list", path: at("", names[2]) })).entries[1].pick, /암호/);

  // Fetching.
  const big = await get(at("Assets/big.bin")), note = await get(at("Assets/설명.txt")), none = await get(at("empty.txt"));
  assert.ok(big.bytes.equals(NOISE) && big.size === NOISE.length && big.name === "big.bin");
  assert.deepEqual([note.name, note.bytes.toString(), none.size, none.bytes.length], ["설명.txt", "한글", 0, 0]);
  for (const path of [at("Assets"), at("none"), at("../source"), at("empty.txt", names[2]), inZip(join(outside, "mine.zip"), "empty.txt"), join(dest, names[0])]) await assert.rejects(phonePick(path), undefined, path);
  // Of a broken one the end never comes, by which the phone knows.
  const bad = await phonePick(at("Assets/big.bin", names[1]));
  let came = 0;
  await assert.rejects(async () => { for await (const one of fetchIt(bad.pass).from) came += one.length; }, /깨짐/);
  assert.ok(came < bad.size);
  await assert.rejects(phoneDownload({ ...(await read()), notify: { phone: { files: false } } }, { page: 1, pc: PC, path: at("empty.txt") }, () => true), /꺼짐/);
  for (const [name, bytes] of Object.entries(files)) assert.ok((await readFile(join(dest, name))).equals(bytes));
});
