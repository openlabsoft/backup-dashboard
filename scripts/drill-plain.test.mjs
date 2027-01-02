// After build: node --test scripts/drill-plain.test.mjs
// Any kind of backup, unpacked right into a container, and what a test leaves on purpose. A script stands in for docker: the real one is never called.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import { delimiter, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { after, test } from "node:test";

const home = await mkdtemp(join(os.tmpdir(), "drill-plain-")), at = (...way) => join(home, ...way);
after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
process.env.BACKUP_DATA_DIR = at("data");
process.env.PORT = "4801"; // as the dashboard has one
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
const yazl = require("yazl"), { flowOf } = lib("drill-stream"), { wayField, wayOf } = lib("validate"), { read, update } = lib("store"), { drillNow, drillView, dropDrillNow, liveDrill, turnDrill, waitingDrills } = lib("drill"), { readDrills } = lib("drill-log"), { saveMarker } = lib("marker"), { onlyUnpacks } = lib("drill-kinds"), { addLog } = lib("store"), { tidyKept } = lib("drill-kept");
const { endDue, setDocking, lookDocking } = lib("drill-live");

const LONG = `${"가".repeat(200)}.txt`;
async function zipTo(file, all) {
  const zip = new yazl.ZipFile();
  for (const [name, text] of Object.entries(all)) if (name.endsWith("/")) zip.addEmptyDirectory(name); else zip.addBuffer(Buffer.from(text), name);
  zip.end();
  await pipeline(zip.outputStream, createWriteStream(file));
  return readFile(file);
}
// As in a cloud, in parts: there is no file that it could be read from.
const inParts = (all, cut) => ({ name: "x.zip", folder: false, files: [all.subarray(0, cut), all.subarray(cut)].map((part, i) => ({ name: `x.zip.00${i + 1}`, bit: { size: part.length, open: async (from = 0) => Readable.from([part.subarray(from)], { objectMode: false }) } })) });
const namesIn = async (flow) => { const names = []; for await (const { name, size, open, folder } of flow.items()) { let n = 0; if (open) for await (const part of open()) n += part.length; if (!folder) assert.equal(n, size); names.push(name); } return names; };

test("a zip in parts is unpacked as it goes by", async () => {
  const all = await zipTo(at("a.zip"), { "빈 폴더/": "", "b/one.txt": "one".repeat(5000), [LONG]: "long" }), flow = await flowOf(inParts(all, 100));
  assert.deepEqual([flow.files, flow.size], [2, 15004]);
  const names = await namesIn(flow);
  assert.deepEqual(names.slice(0, 4), ["bd", "bd/files", "bd/files/빈 폴더", "bd/files/b/one.txt"]);
  assert.ok(Buffer.byteLength(names[4].split("/").at(-1)) <= 255);
  assert.deepEqual(flow.sent, { files: 2, size: 15004 });
});

test("a broken one is found out, and a cut line is not called broken", async () => {
  const all = await zipTo(at("b.zip"), { "one.txt": "one".repeat(5000) }), bad = Buffer.from(all);
  bad[50] ^= 255;
  const flow = await flowOf(inParts(bad, 60));
  await assert.rejects(namesIn(flow), /압축 파일이 깨짐/);
  assert.match(flow.wrong.message, /압축 파일이 깨짐/);
  const cut = inParts(all, 60), good = cut.files[0].bit.open, off = await flowOf(cut);
  cut.files[0].bit.open = async () => { throw new Error("no line"); };
  await assert.rejects(namesIn(off), /no line/).catch(async (e) => { cut.files[0].bit.open = good; throw e; });
  await assert.rejects(flowOf({ name: "x", folder: true, files: [] }), /아무것도 없음/);
});

test("a name cannot lead out of the container's folder", async () => {
  const flow = await flowOf({ name: "x", folder: true, files: [{ name: "../x", bit: { size: 1, open: async () => Readable.from([Buffer.from("a")]) } }] });
  await assert.rejects(namesIn(flow), /이름이 올바르지 않음/);
});

test("the settings: every kind may use Docker, and deleting is what happens unless it is said otherwise", () => {
  assert.deepEqual(wayField({ drillHow: "unzip", drillKeep: "no" }, { type: "folder" }), {});
  assert.deepEqual(wayField({ drillHow: "unzip", drillKeep: "yes" }, { type: "svn" }), { drillWay: { how: "unzip", keep: true } });
  assert.deepEqual(wayField({ drillHow: "docker", drillPc: "p" }, { type: "folder" }, { drillWay: { how: "unzip", keep: true } }), { drillWay: { how: "docker", pc: "p", keep: true } }); // an older page
  assert.deepEqual(wayField({ drillHow: "docker" }, { type: "folder", method: "sync" }), {});
  assert.deepEqual(wayField({ drillHow: "docker", drillKeep: "yes", on: true, drillOn: "yes" }, { type: "gitea" }), { drillWay: { how: "docker", keep: true } }); // staying on is for one test, and no setting
  // The folder on the way to a program is a choice of its own, which an older page does not know.
  assert.deepEqual(wayField({ drillHow: "docker", drillKeep: "no", drillFolder: "yes" }, { type: "gitea" }), { drillWay: { how: "docker", folder: true } });
  assert.deepEqual(wayField({ drillHow: "docker", drillKeep: "no" }, { type: "gitea" }, { drillWay: { how: "docker", folder: true } }), { drillWay: { how: "docker", folder: true } });
  assert.deepEqual(wayField({ drillHow: "docker", drillKeep: "no", drillFolder: "yes" }, { type: "folder" }), { drillWay: { how: "docker" } });
  assert.deepEqual(wayField({ drillHow: "unzip", drillKeep: "no", drillFolder: "yes" }, { type: "gitea" }), {});
  assert.deepEqual([wayOf("docker", "", true, true), wayOf("docker", "", false, true), wayOf("unzip", "", true, true)], [{ how: "docker", keep: true, on: true }, { how: "docker", keep: false }, { how: "unzip", keep: true }]);
  assert.deepEqual([onlyUnpacks("folder", "docker"), onlyUnpacks("gitea", "docker"), onlyUnpacks("folder")], [true, false, false]);
});

// The stand-in keeps a line for each container, and unpacks what it gets into a folder.
const fake = `#!/bin/sh
D="${home}/docker"; mkdir -p "$D/c"; echo "$*" >> "$D/asked"
last() { for one; do :; done; echo "$one"; }
case "$1" in
  version) echo "27.1.0|linux|amd64";;
  image) exit 0;;
  images) exit 0;;
  run) n=""; p=""; for a; do [ "$p" = "--name" ] && n="$a"; p="$a"; done; mkdir -p "$D/c/$n"; echo "$*" > "$D/c/$n/.run"; printf '%064d\\n' 7;;
  cp) n="\${3%:/}"; tar -xf - -C "$D/c/$n";;
  exec) n="$2"; case "$5" in df*) echo "x 1 1 99999999 1 /";; *) cd "$D/c/$n" && sh -c "$(printf '%s' "$5" | sed 's#/bd/files#bd/files#')";; esac;;
  ps) for c in "$D"/c/*; do [ -d "$c" ] && { case "$*" in *Image*) echo busybox:1.37;; *State*) [ -e "$c/.off" ] && echo exited || echo running;; *) basename "$c";; esac; }; done; exit 0;;
  stop) touch "$D/c/$(last "$@")/.off";;
  start) rm -f "$D/c/$2/.off";;
  update) exit 0;;
  inspect) case "$*" in *backup-dashboard.card*) echo 8367cd66fdd136bb;; *) echo files;; esac;;
  rename) [ -e "$D/c/$2/.off" ] || exit 1; mv "$D/c/$2" "$D/c/$3";;
  rm) rm -rf "$D/c/$(last "$@")";;
  *) exit 1;;
esac
`;
const boxes = () => readdir(at("docker", "c")).catch(() => []), there = (way) => stat(way).then(() => true, () => false);

test("in Docker, and what stays", { skip: process.platform === "win32" }, async () => {
  const path = process.env.PATH, NAME = "card-20260105-070000.zip", iso = new Date(Date.UTC(2026, 0, 5, 7)).toISOString();
  await mkdir(at("bin")); await mkdir(at("kept")); await mkdir(at("original"));
  await writeFile(at("bin", "docker"), fake); await chmod(at("bin", "docker"), 0o755);
  await zipTo(at("kept", NAME), { "b/one.txt": "one", "two.txt": "two" });
  const job = { id: "card", name: "card", type: "folder", method: "zip", source: at("original"), dest: at("kept"), keep: 5, days: 1, enabled: false, drillDir: at("tests") };
  await update((d) => { d.jobs = [job]; d.state = { card: { status: "ok", lastSuccess: iso } }; addLog(d, "card", { ok: true, at: iso, message: NAME, size: 5, names: { first: NAME } }); });
  await saveMarker(job, { jobId: "card", type: "folder", source: job.source, snapshots: [NAME] });
  process.env.PATH = `${at("bin")}${delimiter}${path}`;
  const run = async (way) => {
    const before = (await readDrills()).length;
    await drillNow("card", { way });
    for (let i = 0; i < 400 && ((await readDrills()).length === before || drillView("card") || waitingDrills().length); i++) await new Promise((done) => setTimeout(done, 25));
    return (await readDrills()).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  };
  const left = async () => (await read()).keptDrills ?? [];
  try {
    const gone = await run({ how: "docker" });
    assert.deepEqual([gone.result, gone.message, gone.files, gone.facts, gone.dir, gone.box.gone], ["ok", "", 2, { files: 2 }, undefined, true]);
    assert.deepEqual([await boxes(), await there(at("tests")), await left()], [[], false, []]); // no folder of the PC was used

    assert.equal((await lookDocking("card", "files")).auto, "restore-test"); // told before, and so it is
    const first = await run({ how: "docker", keep: true }), [name] = await boxes();
    assert.match(name, /^restore-test$/);
    assert.deepEqual([first.box.name, first.box.stays, first.steps.at(-1).result, gone.steps.map(({ id }) => id).join()], [name, true, "none", "find,dock,unpack,look,drop"]);
    const ran = await readFile(at("docker", "c", name, ".run"), "utf8");
    assert.match(ran, /--network none/);
    assert.doesNotMatch(ran, /--rm| -p | --publish| -v | --volume| --mount/);

    await run({ how: "docker" }); // one that is deleted does not take along what was left
    assert.deepEqual(await boxes(), [name]);
    const second = await run({ how: "docker", keep: true });
    assert.deepEqual(await boxes(), [name]); // another one, which took its place
    assert.deepEqual((await left()).map((one) => one.id), [second.id]);

    // Switched on by hand or at once. It is off when it is only kept, and a set test never leaves one on.
    const state = async () => { for (;;) { const its = await liveDrill("card", (await left())[0].id); if (its.state !== "starts") return its; await new Promise((done) => setTimeout(done, 25)); } };
    assert.deepEqual(await state(), { state: "off" });
    await turnDrill("card", (await left())[0].id, true);
    assert.deepEqual(await state(), { state: "on" });
    await turnDrill("card", (await left())[0].id, false);
    for (let i = 0; i < 100 && (await state()).state === "on"; i++) await new Promise((done) => setTimeout(done, 25));
    assert.deepEqual(await state(), { state: "off" });
    await run({ how: "docker", keep: true, on: true });
    assert.deepEqual([await state(), (await boxes()).length], [{ state: "on" }, 1]);
    // It goes off by itself once its time is over, and stays where it is.
    await setDocking("card", { off: 3 });
    await endDue(Date.now() + 2.9 * 3600_000);
    const still = await state();
    assert.deepEqual([still.state, Math.round((Date.parse(still.ends) - Date.now()) / 3600_000)], ["on", 3]);
    await endDue(Date.now() + 3.1 * 3600_000);
    assert.deepEqual([await state(), (await boxes()).length], [{ state: "off" }, 1]);

    const folder = await run({ how: "unzip", keep: true }), [only, ...more] = await left();
    assert.deepEqual([await boxes(), more, only.id, only.dir], [[], [], folder.id, at("tests", "restore-kept-card")]);
    assert.deepEqual([folder.steps.at(-1).id, folder.steps.at(-1).result], ["clear", "none"]);
    assert.equal(await readFile(join(only.dir, "b", "one.txt"), "utf8"), "one");
    await run({ how: "unzip" });
    assert.deepEqual(await readdir(at("tests")), ["restore-kept-card"]);
    await dropDrillNow("card", "another");
    assert.equal(await there(only.dir), true);
    await dropDrillNow("card", only.id);
    assert.deepEqual([await there(only.dir), await left()], [false, []]);

    // What a card left goes with it, but not while it can be brought back.
    await run({ how: "unzip", keep: true });
    await update((d) => { d.trash = [{ job: d.jobs[0], at: iso }]; d.jobs = []; });
    await tidyKept();
    assert.equal(await there(only.dir), true);
    await update((d) => { d.trash = []; });
    await tidyKept();
    assert.deepEqual([await there(only.dir), await left()], [false, []]);
  } finally { process.env.PATH = path; }
  assert.ok(execFileSync("tail", ["-n", "1", at("docker", "asked")]).length);
});
