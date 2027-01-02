// Run after build with node --test scripts/explore-virtual.test.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
const { begin, make } = (await import("../dist/lib/virtual/run.js")).default;
const { World } = (await import("../dist/lib/virtual/world.js")).default;
const { answer, isVirtual } = (await import("../dist/lib/virtual/answer.js")).default;

test("the explorer has the disks of a virtual PC", async () => {
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  make(world, { pcs: 2, cards: 8, runs: 10, files: 4, drills: true, troubles: ["changed", "cloud"] });
  clearInterval(world.timer);
  const pc = world.pcs[0].id, ask = async (what, body = {}) => { const asked = { url: `/api/pc/${pc}/api/explore/${what}`, method: what === "roots" ? "GET" : "POST", body }; assert.ok(isVirtual(asked)); return world.run(() => answer(asked, () => (text) => text)); };
  const { stores, drives } = await ask("roots");
  assert.ok(stores.length >= 4 && drives.some((d) => d.cloud) && drives.every((d) => d.total >= d.free));
  for (const store of stores) {
    if (store.no) { await assert.rejects(ask("list", { path: store.path }), /연결 안 됨/); continue; }
    const page = await ask("list", { path: store.path }), eggs = await ask("list", { path: store.path, eggs: true });
    assert.equal(page.store.path, store.path);
    assert.equal(page.entries.filter((e) => e.folder).length, eggs.entries.filter((e) => e.folder).length);
    const egg = eggs.entries.find((e) => e.file);
    assert.ok(egg, store.name);
    const { card, place, name } = egg.file, found = await ask("find", { job: card.id, place, name });
    assert.equal(found.entry.path, egg.path);
    assert.equal((await ask("find", { job: card.id, place: store.id })).path, found.path);
    assert.ok((await ask("list", { path: found.path })).entries.some((e) => e.path === egg.path));
    const about = await ask("about", { path: store.path });
    assert.equal(about.files, about.entry.inside.backups + about.entry.inside.others);
  }
  // What is asked before something is moved. Folders stay where they are there.
  const backup = stores.find((s) => s.role === "backup" && !s.no), kept = stores.find((s) => s.role === "permanent" && !s.no), sent = (await ask("list", { path: backup.path, eggs: true })).entries.find((e) => e.file);
  let check = await ask("check", { paths: [sent.path], to: kept.path });
  assert.deepEqual([check.items[0].entry.path, check.goal.no, check.goal.depot, check.goal.sub, check.items[0].here], [sent.path, "", kept.id, "", undefined]);
  check = await ask("check", { paths: [sent.path, kept.path], to: backup.path });
  assert.deepEqual([check.items[0].here, check.goal.no, check.folders[0].no.move], [true, "영구 저장소에만 놓을 수 있음", "가상 PC에서는 안 됨"]);
  const copies = stores.find((s) => s.role === "permanent" && s.path.endsWith("copy"));
  assert.match((await ask("about", { path: copies.path })).entry.no.move, /백업 파일이 아닌 것 1개/);
  const out = await ask("list", { path: "C:\\" });
  assert.deepEqual([out.store, out.entries.every((e) => e.no.copy === "저장소 밖은 보기만 가능"), out.up], [undefined, true, null]);
  const made = await ask("folder", { path: "C:\\Users", name: "새 폴더" });
  assert.equal((await ask("list", { path: made.path })).into, "");
  await assert.rejects(ask("folder", { path: "C:\\Users", name: "새 폴더" }), /같은 이름이 이미 있음/);
  // An empty one can be deleted, and nothing else there.
  await assert.rejects(ask("carry", { paths: ["C:\\Users"], move: true }));
  assert.equal((await ask("check", { paths: [made.path] })).folders[0].no.delete, undefined);
  await ask("carry", { paths: [made.path], move: true });
  await assert.rejects(ask("list", { path: made.path }), /없음/);
  await ask("folder", { path: "C:\\Users", name: "새 폴더" });
  await assert.rejects(ask("store", { path: made.path }), /가상 PC에서는 안 됨/);
  const card = world.jobs.list(pc).find((j) => !j.draft && j.count), { sizes } = await world.run(() => answer({ url: `/api/pc/${pc}/api/jobs/${card.id}/takes`, method: "GET" }, () => (text) => text));
  assert.ok(Object.keys(sizes).length && Object.values(sizes).every((one) => one.state === "done" && Number.isFinite(one.bytes)) && Object.values(sizes).some((one) => one.files === card.count));
});

test("a scene with too many files is refused at once, and only some PCs are kept ready", async () => {
  const sceneOf = (scene) => { const world = begin(new World(), "tester", () => ({ list: [], depots: {} })); make(world, { drills: false, troubles: [], ...scene }); clearInterval(world.timer); return world; };
  const rootsOn = (world, pc) => world.run(() => answer({ url: `/api/pc/${pc}/api/explore/roots`, method: "GET", body: {} }, () => (text) => text));
  const big = sceneOf({ pcs: 1, cards: 1000, runs: 3650, files: 3000 }), at = performance.now();
  await assert.rejects(rootsOn(big, big.pcs[0].id), /5만 개를 넘어/);
  assert.ok(performance.now() - at < 5000);
  const many = sceneOf({ pcs: 30, cards: 20, runs: 365, files: 300 });
  for (const { id } of many.pcs) assert.ok((await rootsOn(many, id)).stores.length);
  const held = [...many.tasks.looks.values()].reduce((n, { made }) => n + made.size, 0);
  assert.ok(held > 0 && held <= 200_000, String(held));
  assert.ok((await rootsOn(many, many.pcs[0].id)).stores.length); // one that is not ready any more is made anew
});
