// After build: node --test scripts/drill-docker.test.mjs
// What can be looked at without Docker: the way of a test, what is put in, what is told. Nothing of Docker is called.
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";

const home = await mkdtemp(join(os.tmpdir(), "drill-docker-"));
after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
process.env.BACKUP_DATA_DIR = home;
const require = createRequire(import.meta.url);
const { programDrill, dockWhy } = require("../dist/lib/drill-kinds.js");
const { wayField, wayOf } = require("../dist/lib/validate.js");
const { tarOf } = require("../dist/lib/drill-tar.js");
const { pack, readIni, readMaker, unfit } = require("../dist/lib/drill-pack.js");
const { depotsIn } = require("../dist/lib/drill-recipes.js");
const { dockersOf } = require("../dist/lib/docker.js");
const { composeDrill } = require("../dist/lib/notify-words.js");

test("only kinds with a recipe are put back into their program", () => {
  assert.equal(programDrill({ type: "gitea", method: "dump" }), true);
  assert.equal(programDrill({ type: "gitea", method: "sync" }), false);
  assert.equal(programDrill({ type: "folder" }), false);
  assert.deepEqual(wayField({ drillHow: "docker", drillPc: "a-1" }, { type: "perforce" }), { drillWay: { how: "docker", pc: "a-1" } });
  assert.deepEqual(wayField({ drillHow: "unzip" }, { type: "gitea" }, { drillWay: { how: "docker" } }), {});
  assert.deepEqual(wayField({}, { type: "gitea" }, { drillWay: { how: "docker" } }), { drillWay: { how: "docker" } }); // an older page says nothing of it
  assert.throws(() => wayOf("docker", "../x"));
  assert.throws(() => wayOf("other", ""));
});

test("not installed and switched off are told apart", () => {
  assert.equal(dockWhy({ state: "none" }), "도커 설치 필요");
  assert.equal(dockWhy({ state: "off" }), "도커 꺼짐");
  assert.equal(dockWhy({ state: "ok" }), "");
});

const unpacked = async (items) => {
  const parts = [];
  for await (const part of tarOf(items)) parts.push(Buffer.from(part));
  const all = Buffer.concat(parts), found = new Map();
  let long;
  for (let at = 0; at + 512 <= all.length && all[at];) {
    const head = all.subarray(at, at + 512), text = (from, to) => head.subarray(from, to).toString("utf8").replace(/\0.*$/s, "");
    const size = parseInt(text(124, 136), 8) || 0, kind = text(156, 157), data = all.subarray(at + 512, at + 512 + size);
    if (kind === "L") long = data.toString("utf8").replace(/\0.*$/s, "");
    else { found.set((long ?? text(0, 100)).replace(/\/$/, ""), data.toString("utf8")); long = undefined; }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return found;
};

test("names of any length and language get into the container", async () => {
  const long = `bd/${"아주긴이름/".repeat(20)}끝.txt`;
  const found = await unpacked([{ name: "bd", size: 0, folder: true }, { name: long, size: 2, data: Buffer.from("ab") }, { name: "bd/b", size: 1, data: Buffer.from("c") }]);
  assert.equal(found.get(long), "ab");
  assert.equal(found.get("bd/b"), "c");
});

test("Gitea gets settings of its own, without mail and other servers", async () => {
  const into = join(home, "dump");
  await mkdir(join(into, "repos", "a", "b.git"), { recursive: true });
  await mkdir(join(into, "data"), { recursive: true });
  await writeFile(join(into, "gitea-db.sql"), "SELECT 1;");
  await writeFile(join(into, "app.ini"), "[database]\nDB_TYPE = sqlite3\n[mailer]\nENABLED = true\nPASSWD = `hidden-word`\n[security]\nSECRET_KEY = kept\n");
  const job = { id: "g", type: "gitea", method: "dump", source: join(home, "gitea"), configFile: join(into, "app.ini") };
  const ini = readIni((await unpacked((await pack(job, into, readMaker("gitea", "1.24.2"))).files)).get("bd/conf/app.ini"));
  assert.equal(ini.get("mailer").get("ENABLED"), "false");
  assert.equal(ini.get("mirror").get("ENABLED"), "false");
  assert.equal(ini.get("mailer").get("PASSWD"), undefined);
  assert.equal(ini.get("security").get("SECRET_KEY"), "kept");
  assert.equal(ini.get("server").get("HTTP_ADDR"), "127.0.0.1");
  assert.equal(await unfit(job), "");
  await writeFile(job.configFile, "[database]\nDB_TYPE = mysql\n");
  assert.match(await unfit(job), /SQLite만 가능/);
});

test("where a Perforce server kept its files", () => {
  assert.equal(readMaker("perforce", "NTX64/2023.1").platform, "windows");
  assert.equal(readMaker("perforce", "LINUX26X86_64/2023.1").platform, "linux");
  assert.equal(depotsIn("", "C:\\p4", "/bd/files", true), "/bd/files");
  assert.equal(depotsIn("C:\\P4\\Depots", "c:\\p4", "/bd/files", true), "/bd/files/depots");
  assert.equal(depotsIn("D:\\other", "C:\\p4", "/bd/files", true), "/bd/not-in-the-backup");
});

test("a Docker that one person installed for the own account is found", async () => {
  const at = join(home, "Users", "someone", "AppData", "Local", "Programs", "DockerDesktop", "resources", "bin");
  await mkdir(at, { recursive: true });
  await writeFile(join(at, "docker.exe"), "");
  assert.deepEqual(dockersOf(join(home, "Users")), [join(at, "docker.exe")]);
  assert.deepEqual(dockersOf(join(home, "nowhere")), []);
});

test("a set test that could not be held is not told as a failure", async () => {
  const held = await composeDrill("카드", "도커가 꺼져 있어 못 함", 1000, "ko", null, true);
  assert.match(held.title, /복원 테스트 못 함/);
  assert.match(held.long, /도커가 꺼져 있어 못 함/);
  assert.match((await composeDrill("카드", "깨짐", 1000)).title, /복원 테스트 실패/);
});

test("sizes as Docker writes them", () => {
  const { sizeOf } = require("../dist/lib/drill-box.js");
  assert.equal(sizeOf("714.4MB"), 714_400_000);
  assert.equal(sizeOf(" 1.5GiB"), 1.5 * 1024 ** 3);
  assert.equal(sizeOf("12kB (50%)"), 12_000);
  assert.equal(sizeOf("0B"), 0);
  assert.equal(sizeOf("--"), undefined);
  assert.equal(sizeOf(), undefined);
});

// A stand-in for docker, only where a script can be one: the real one is never called.
test("what is told of Docker before a test", { skip: process.platform === "win32" }, async () => {
  const bin = join(home, "bin"), asked = join(home, "asked.txt"), path = process.env.PATH, { fetch } = globalThis;
  await mkdir(bin);
  await writeFile(join(bin, "docker"), `#!/bin/sh
echo "$*" >> "${asked}"
case "$1 $2" in
  "version "*) echo "27.1.0|linux|amd64";;
  "image inspect") case "$*" in *1.24.2) echo "sha256:1";; *) exit 1;; esac;;
  "images "*) exit 0;;
  "pull "*) echo "Error response from daemon: unknown: failed to resolve reference: unexpected status from HEAD request to https://registry-1.docker.io/v2/: 429 Too Many Requests" >&2; exit 1;;
  "system df") printf 'Images|1.5GB\nContainers|500MB\nLocal Volumes|0B\n';;
  *) exit 1;;
esac
`);
  await chmod(join(bin, "docker"), 0o755);
  process.env.PATH = `${bin}${delimiter}${path}`;
  try {
    const { Box, lookFor } = require("../dist/lib/drill-box.js");
    assert.deepEqual(await lookFor("gitea", "1.24.2", true), { state: "ok", engine: "27.1.0", version: "1.24.2", image: "gitea/gitea:1.24.2", there: true, used: 2_000_000_000, pull: 0 });
    assert.equal("used" in await lookFor("gitea", "1.24.2"), false);
    // The size comes from the page of the image, once: asking Docker for it counts toward the download limit.
    const pages = [], answers = [{ os: "unknown", architecture: "unknown", size: 1 }, { os: "linux", architecture: "arm64", size: 2 }, { os: "linux", architecture: "amd64", size: 3 }];
    globalThis.fetch = async (url) => { pages.push(String(url)); if (pages.length === 1) throw new Error("no line"); return Response.json({ images: answers }); };
    assert.equal("pull" in await lookFor("gitea", "1.24.1"), false);
    assert.equal((await lookFor("gitea", "1.24.1")).pull, 3);
    assert.equal((await lookFor("gitea", "1.24.1")).pull, 3);
    assert.deepEqual(pages, Array(2).fill("https://hub.docker.com/v2/repositories/gitea/gitea/tags/1.24.1"));
    assert.doesNotMatch(await readFile(asked, "utf8"), /^manifest/m);
    assert.equal(await new Box({ type: "gitea", version: "1.24.2" }).see(), undefined); // none was made, so none is looked for
    assert.doesNotMatch(await readFile(asked, "utf8"), /^(ps|images|container|stats|inspect)\b/m); // nothing of others is listed
    await assert.rejects(new Box({ type: "gitea", version: "1.24.1", size: 1, hours: 1 }).install(), /도커 허브의 내려받기 한도를 넘음/);
  } finally { process.env.PATH = path; globalThis.fetch = fetch; }
});

// What is deleted after a test bears a name of ours. An image that somebody had without this name, with the same content, never gets one.
test("an image that was here already is never marked as ours", { skip: process.platform === "win32" }, async () => {
  const bin = join(home, "bin2"), asked = join(home, "asked2.txt"), path = process.env.PATH, { fetch } = globalThis, one = `sha256:${"a".repeat(64)}`, other = `sha256:${"b".repeat(64)}`;
  await mkdir(bin);
  await writeFile(join(bin, "docker"), `#!/bin/sh
echo "$*" >> "${asked}"
case "$1 $2" in
  "version "*) echo "27.1.0|linux|amd64";;
  "images -a") printf '%s\\n' "$HAD";;
  "image inspect") [ -e "${bin}/pulled" ] && case "$*" in *backup-dashboard*) exit 1;; *) echo ${one};; esac;;
  "pull "*) touch "${bin}/pulled";;
  "run "*) printf '%064d\\n' 7;;
  "exec "*) echo "overlay 99999999 1 99999999 1% /";;
  *) exit 0;;
esac
`);
  await chmod(join(bin, "docker"), 0o755);
  process.env.PATH = `${bin}${delimiter}${path}`;
  globalThis.fetch = async () => Response.json({ images: [{ os: "linux", architecture: "amd64", size: 3 }] });
  try {
    const { Box } = require("../dist/lib/drill-box.js");
    for (const [had, ours] of [[one, false], [other, true]]) {
      process.env.HAD = had;
      await rm(join(bin, "pulled"), { force: true }); await rm(asked, { force: true });
      const box = new Box({ type: "gitea", version: "1.24.1", size: 1, hours: 1, options: {} });
      await box.install(); await box.close();
      const said = await readFile(asked, "utf8");
      assert.deepEqual([/^pull /m.test(said), /^tag /m.test(said), /^rmi /m.test(said)], [true, ours, ours]);
      assert.match(said, ours ? /^run .*backup-dashboard-drill-[0-9a-f]+\/gitea:1\.24\.1 /m : /^run .* gitea\/gitea:1\.24\.1 /m);
    }
  } finally { process.env.PATH = path; globalThis.fetch = fetch; delete process.env.HAD; }
});
