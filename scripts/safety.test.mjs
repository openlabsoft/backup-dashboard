// Run after build with node --test scripts/safety.test.mjs. Only made-up disks and files.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = await mkdtemp(join(tmpdir(), "fake-safety-"));
Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3995" });
const require = createRequire(import.meta.url), lib = (name) => require(`../dist/lib/${name}.js`);
const { seatsTold } = lib("seats"), { relate, hostSeat, seatOf } = lib("disk-hardware"), { safetyOf, isGood } = lib("safety");
test.after(() => rm(root, { recursive: true, force: true }));

const TOLD = ["D\t0\tFAKE SSD", "D\t1\tFAKE HDD", "D\t2\tMsft Virtual Disk", "D\t3\tMsft Virtual Disk", "P\tDisk #0, Partition #1\tC:", "P\tDisk #0, Partition #2\tD:", "P\tDisk #1, Partition #0\tE:", "P\tDisk #1, Partition #0\tS:", "P\tDisk #0, Partition #3\tS:", "P\tDisk #2, Partition #0\tV:", "P\tDisk #3, Partition #0\tW:",
  "L\tC:\t3\t", "L\tG:\t3\t", "L\tZ:\t4\t\\\\nas\\backup"].join("\r\n");

test("letters on one disk are the same disk", () => {
  const at = seatsTold(TOLD), to = (a, b) => relate([at.get(a)], at.get(b));
  assert.equal(to("C:", "D:"), "same");
  assert.equal(to("C:", "E:"), "other");
  assert.equal(to("E:", "S:"), "same"); // over two disks
  assert.equal(to("C:", "Z:"), "away");
  assert.equal(to("Z:", "C:"), "away");
  assert.equal(to("Z:", "Z:"), "same");
  assert.equal(to("C:", "G:"), "unknown"); // the drive of a cloud program
  assert.equal(to("V:", "W:"), "unknown");
  assert.equal(to("V:", "V:"), "same");
  assert.equal(relate([at.get("C:"), at.get("E:")], at.get("D:")), "same");
  assert.equal(relate([at.get("C:"), undefined], at.get("E:")), "unknown");
  assert.equal(relate([at.get("C:"), at.get("Z:")], at.get("E:")), "other");
  assert.equal(relate([], at.get("E:")), "unknown");
  assert.equal(relate([hostSeat("me@far")], at.get("E:")), "away");
  assert.equal(relate([{ host: "nas", share: "one" }], { host: "nas", share: "two" }), "unknown");
  for (const own of ["localhost", "127.0.0.1", "wsl$", ""]) assert.equal(hostSeat(own), undefined);
});
test("this PC can be asked", async () => {
  const seat = await seatOf(join(root, "not", "there", "yet"));
  assert.equal(relate([seat], seat), seat ? "same" : "unknown");
});
test("only files that are there count", () => {
  const level = (found, gaps) => safetyOf(found, gaps).level, one = (sits) => ({ title: "x", sits }), cloud = { title: "c", cloud: true };
  assert.equal(level([]), "danger");
  assert.equal(level([one("same")]), "danger");
  assert.equal(level([one("same"), one("other")]), "fair");
  assert.equal(level([one("same"), cloud]), "safe");
  assert.equal(level([one("away")]), "safe");
  assert.equal(level([one("unknown")]), "unknown");
  assert.equal(level([one(undefined)]), "unknown");
  assert.equal(level([], ["cloud"]), "unknown");
  assert.equal(level([one("other")], ["cloud", "pc"]), "fair");
  const { rows } = safetyOf([one("same"), cloud], ["pc"]);
  assert.deepEqual([rows.disk.state, rows.pc.state, rows.cloud.state], ["no", "unknown", "yes"]);
  assert.deepEqual([{ state: "ok" }, { state: "other" }, { state: "ok", drill: "failed" }, { state: "looks" }].map(isGood), [true, false, false, true]);
});
