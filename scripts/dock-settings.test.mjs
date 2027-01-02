import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const home = await mkdtemp(join(tmpdir(), "dock-settings-"));
process.env.BACKUP_DATA_DIR = home;
const { mayCome, saveDocking, setupOf, viewOf, dockSettings } = createRequire(import.meta.url)("../dist/lib/dock-settings.js");
const { compareVersions } = createRequire(import.meta.url)("../dist/lib/drill-kinds.js");
after(() => rm(home, { recursive: true, force: true }));

const nets = [{ address: "127.0.0.1", netmask: "255.0.0.0", family: "IPv4" }, { address: "192.168.7.20", netmask: "255.255.255.0", family: "IPv4" }, { address: "203.0.113.4", netmask: "255.255.255.0", family: "IPv4" }, { address: "fe80::1", netmask: "ffff::", family: "IPv6" }];
test("only this PC and the same network at home get in", () => {
  const comes = (ip, open = true) => mayCome(ip, open, nets);
  assert.deepEqual(["127.0.0.1", "::ffff:127.0.0.1", "192.168.7.20", "192.168.7.99", "::ffff:192.168.7.99"].map((ip) => comes(ip)), [true, true, true, true, true]);
  // From the internet, from another network, from the same one with a public address, and what is no address at all.
  assert.deepEqual(["8.8.8.8", "::ffff:8.8.8.8", "192.168.8.99", "10.0.0.5", "203.0.113.9", "2001:db8::1", "fe80::2", "", undefined].map((ip) => comes(ip)), Array(9).fill(false));
  assert.deepEqual([comes("192.168.7.99", false), comes("127.0.0.1", false)], [false, true]);
});

test("what is chosen, and no more than there is", async () => {
  assert.deepEqual(viewOf({}, "a"), { open: true, memory: 4, cpus: 2, off: 0, name: "", version: "", image: true });
  assert.deepEqual(viewOf({ open: false, memory: 16, ports: { a: 3000 } }, "b", { memory: 3, cpus: 1 }), { open: false, memory: 3, cpus: 1, off: 0, name: "", version: "", image: true, most: { memory: 3, cpus: 1 } });
  for (const wrong of [{ port: 80 }, { port: 70000 }, { port: "3000" }, { off: 5 }, { open: "yes" }, { memory: 0 }, { memory: 9 }, { cpus: 1.5 }, { name: "a" }, { name: "-rm" }, { name: "two words" }, { name: "한글" }, { name: "backup-dashboard-drill-1" }, { name: "cafe12" }, { version: "newest-rc" }, { version: "1.2;ls" }, { version: 2 }]) assert.throws(() => setupOf(wrong, { memory: 8, cpus: 4 }));
  await saveDocking("a", setupOf({ port: 3000 }));
  await saveDocking("b", setupOf({ port: 1666, off: 24, open: false, name: "other" }));
  await saveDocking("a", setupOf({ memory: 8, name: "my-gitea.test_1", version: "1.24.3" }));
  assert.deepEqual(setupOf({ version: "latest" }), { version: "latest" });
  const own = async (card) => viewOf(await dockSettings(), card);
  assert.deepEqual(await own("a"), { open: true, memory: 8, cpus: 2, off: 0, port: 3000, name: "my-gitea.test_1", version: "1.24.3", image: true });
  assert.deepEqual(await own("b"), { open: false, memory: 4, cpus: 2, off: 24, port: 1666, name: "other", version: "", image: true });
  await saveDocking("a", setupOf({ port: 0, version: "" }));
  assert.deepEqual([(await own("a")).port, (await own("a")).version, (await own("a")).memory, (await own("b")).port], [undefined, "", 8, 1666]);
});

test("what an earlier version kept for all cards is what each begins with", async () => {
  const old = { open: true, off: 12, memory: 6, ports: { a: 3000 } };
  assert.deepEqual(viewOf(old, "a"), { open: true, memory: 6, cpus: 2, off: 0, port: 3000, name: "", version: "", image: true });
  const one = { ...old, cards: { a: { off: 3, port: 0 } } };
  assert.deepEqual([viewOf(one, "a").off, viewOf(one, "a").port, viewOf(one, "b").off, viewOf(one, "b").memory], [3, undefined, 0, 6]);
});

test("which version is the newer one", () => {
  const all = ["29.0.0", "1.9.4", "1.24.3", "1.24.0", "1.24.0-rc1", "2024.2", "2023.1", "1.24.0-rc0"];
  assert.deepEqual(all.toSorted(compareVersions), ["1.9.4", "1.24.0-rc0", "1.24.0-rc1", "1.24.0", "1.24.3", "29.0.0", "2023.1", "2024.2"]);
  assert.equal(compareVersions("1.24.0", "1.24.0"), 0);
});
