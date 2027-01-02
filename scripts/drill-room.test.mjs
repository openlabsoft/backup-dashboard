// After build: node --test scripts/drill-room.test.mjs
// Whether Docker has room for a test. Made-up folders and a stand-in for docker: the real one is never called.
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";

const home = await mkdtemp(join(os.tmpdir(), "drill-room-")), at = (...names) => join(home, ...names);
after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
Object.assign(process.env, { BACKUP_DATA_DIR: at("data"), DOCKER_HOST: "" });
const require = createRequire(import.meta.url), { desktopDisk, needIn, roomOf, tooFull } = require("../dist/lib/drill-room.js");
const GB = 1024 ** 3;

test("what is needed, and how it is told", () => {
  assert.equal(needIn(10 * GB, GB), 16 * GB);
  assert.equal(needIn(10 * GB), 12 * GB); // the program is there already
  assert.ok(needIn(0, 75_705_429) > 275_000_000 && needIn(0, 61_808_215) > 203_000_000); // Gitea 29.0.0 and Perforce 2026.2 as they were measured
  assert.equal(tooFull(12 * GB, 5 * GB), "도커의 빈 용량이 모자람. 약 12GB 필요, 남은 용량 5GB");
});

const put = async (to, text = "x") => { await mkdir(join(to, ".."), { recursive: true }); await writeFile(to, text); };
test("the disk of Docker Desktop is found in any version, also where it was moved to", async () => {
  const user = (name, ...rest) => at("Users", name, ...rest), local = (name, ...rest) => user(name, "AppData", "Local", "Docker", "wsl", ...rest);
  await put(local("new", "main", "ext4.vhdx")); await put(local("new", "disk", "docker_data.vhdx"));
  assert.equal(await desktopDisk([user("new")], ""), local("new", "disk", "docker_data.vhdx"));
  await put(local("old", "data", "ext4.vhdx"));
  assert.equal(await desktopDisk([user("old")], ""), local("old", "data", "ext4.vhdx"));
  await put(local("moved", "main", "ext4.vhdx")); await put(at("far", "DockerDesktopWSL", "disk", "docker_data.vhdx"));
  await put(user("moved", "AppData", "Roaming", "Docker", "settings-store.json"), JSON.stringify({ CustomWslDistroDir: at("far") }));
  assert.equal(await desktopDisk([user("moved")], ""), at("far", "DockerDesktopWSL", "disk", "docker_data.vhdx"));
  await put(at("shared", "vm-data", "DockerDesktop.vhdx"));
  assert.equal(await desktopDisk([user("nobody")], at("shared")), at("shared", "vm-data", "DockerDesktop.vhdx"));
  assert.equal(await desktopDisk([user("nobody")], at("none")), undefined);
});

test("what is empty in the disk counts too, and nothing is made up", async () => {
  await writeFile(at("disk"), Buffer.alloc(4 * 1024 ** 2, 1));
  const full = await roomOf(at("disk"), 4 * 1024 ** 2), half = await roomOf(at("disk"), 1024 ** 2);
  assert.ok(Math.abs(half - full - 3 * 1024 ** 2) < 2 * 1024 ** 2, String(half - full)); // others write to this drive too
  assert.equal(await roomOf(at("no disk"), 1), undefined);
});

test("looked at before anything is downloaded, and once more in the container", { skip: process.platform === "win32" }, async () => {
  const asked = at("asked"), said = async () => (await readFile(asked, "utf8")).split("\n").map((line) => line.split(" ")[0]);
  await put(at("bin", "docker"), `#!/bin/sh
echo "$*" >> "${asked}"
case "$1" in
  version) echo "27.1.0|linux|amd64";;
  info) cat "${at("info")}";;
  image) [ -e "${at("there")}" ] || exit 1;;
  run) printf '%064d\\n' 7;;
  exec) cat "${at("df")}";;
  images|ps|rm|rmi) exit 0;;
  *) exit 1;;
esac
`);
  await chmod(at("bin", "docker"), 0o755);
  const path = process.env.PATH, { fetch } = globalThis;
  process.env.PATH = `${at("bin")}${delimiter}${path}`;
  globalThis.fetch = async () => Response.json({ images: [{ os: "linux", architecture: "amd64", size: GB }] });
  try {
    const { Box, lookFor } = require("../dist/lib/drill-box.js"), begin = async (size) => { await rm(asked, { force: true }); const box = new Box({ type: "gitea", version: "1.24.1", size, hours: 1, options: {} }); try { await box.install(); } finally { await box.close(); } };
    await put(at("info"), `Ubuntu|${home}`);
    assert.ok((await lookFor("gitea", "1.24.1")).free > 0);
    await assert.rejects(begin(1e18), /^Error: 도커의 빈 용량이 모자람\. 약 .+GB 필요, 남은 용량 .+(GB|MB)$/);
    assert.ok(!(await said()).some((what) => what === "pull" || what === "run"));
    // It cannot be found out from here: nobody is kept from it, and the container tells.
    await put(at("info"), "Docker Desktop|/var/lib/docker"); await put(at("there")); await put(at("df"), "overlay 9000000 8000000 1048576 90% /\n");
    assert.equal("free" in await lookFor("gitea", "1.24.1"), false);
    await assert.rejects(begin(2 * GB), /약 2\.9GB 필요, 남은 용량 1GB/);
    const lines = await said();
    assert.deepEqual(["run", "cp"].map((what) => lines.includes(what)), [true, false]);
    await begin(0.5 * GB);
  } finally { process.env.PATH = path; globalThis.fetch = fetch; }
});
