import assert from "node:assert/strict";
import { test } from "node:test";
const { begin, make, runAll, setEnds, tick } = (await import("../dist/lib/virtual/run.js")).default;
const { change, shownOn, World } = (await import("../dist/lib/virtual/world.js")).default;
const { long } = (await import("../dist/lib/virtual/crowd.js")).default;
const { cleanBegin, cleanPreview } = (await import("../dist/lib/virtual/clean.js")).default;
const { views } = (await import("../dist/lib/virtual/crowd.js")).default;
const { answer } = (await import("../dist/lib/virtual/answer.js")).default;
const pages = (await import("../dist/lib/file-pages.js")).default;
const { virtualFiles } = (await import("../dist/server/files.controller.js")).default;

const TROUBLES = ["full", "cloud", "old", "late", "away", "fails", "folder", "due", "wrong", "changed", "test", "drill"];
async function worldOf(scene, laps, ends = "mixed") {
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  world.run(() => setEnds(ends));
  make(world, { pcs: 12, cards: 10, runs: 40, files: 30, drills: true, troubles: TROUBLES, ...scene });
  world.run(() => change("virtual-3", { name: "다른 이름" }));
  const now = Date.now;
  let ahead = -laps * 400;
  Date.now = () => now() + ahead;
  try {
    if (laps) world.run(runAll);
    clearInterval(world.timer);
    for (; ahead < 0; ahead += 400) world.run(tick);
  } finally { Date.now = now; }
  return world;
}
const listOf = (world) => [{ id: "", name: "이 PC", online: true }, ...world.pcs.map(({ id, name, online }) => ({ id, name, online }))];
// The same world twice: once each file is made and put in order, once it is reckoned.
function lookers(world) {
  const asks = new pages.Inventory(async (pc, url) => world.run(() => answer({ url: pc ? `/api/pc/${pc}${url}` : url, method: "GET", body: {} }, () => (text) => text)));
  const none = new pages.Inventory(async () => ({ rev: "none", total: 0, files: [], entries: [], spots: [] })), inventory = (pc) => (pc.startsWith("virtual") ? asks : none);
  const seen = (ids) => world.run(() => views(ids)), virtual = virtualFiles(world);
  const all = world.run(() => ["", ...world.pcs.map(({ id }) => id)].flatMap(shownOn));
  return [
    { key: {}, inventory, views: seen, all: () => ({ list: listOf(world), jobs: all }) },
    { key: {}, inventory, views: seen, virtual, all: () => ({ list: listOf(world), jobs: world.run(() => { const places = virtual.places(), own = [...places.keys()].sort((a, b) => places.get(a) - places.get(b)); return [...shownOn(""), ...all.filter(({ id }) => own.includes(id))]; }) }) },
  ];
}
const bare = (value) => JSON.parse(JSON.stringify(value, (key, one) => (key === "views" || key === "rev" || key === "mark" || key === "free" || key === "strangers" ? undefined : typeof one === "number" ? Math.round(one * 1000) / 1000 : one)));
const same = (a, b, why) => assert.deepEqual(bare(b), bare(a), why);
const byId = (all) => all.toSorted((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));

const midnight = new Date().setHours(0, 0, 0, 0), dayText = (n) => { const at = new Date(midnight - n * 86_400_000); return `${at.getMonth() + 1}월`; };
async function compare(world, ids) {
  const [old, far] = lookers(world), heads = [];
  for (const viewer of [old, far]) for (;;) { const head = await pages.filesHead(viewer, ids, undefined, false); if (!head.more) { heads.push(head); break; } }
  const [a, b] = heads;
  same({ ...a, places: byId(a.places), checked: byId(a.checked), problems: byId(a.problems) }, { ...b, places: byId(b.places), checked: byId(b.checked), problems: byId(b.problems) }, "head");
  const wants = [{}, { period: "7" }, { period: "30" }, { period: "old" }, { find: "docker" }, { find: "영구" }, { find: "분할" }, { find: `${dayText(3)} 도커` }, { find: "가상 01 pc" }, { find: "가상 02 오전", period: "30" }, { find: "-0" }, { find: "없는것" }, { find: "다른" }, { place: "cloud google" }, { place: `${ids[1]} D:` }, { place: `${ids[1]} E:` }, { place: "cloud dropbox", period: "7", find: "드롭박스" }].map((one) => ({ now: String(Date.now()), lang: "ko", ...one }));
  for (const want of wants) for (const view of ["cards", "stores"]) {
    const say = `${JSON.stringify(want)} ${view}`, at = { ...want, view, rev: a.rev }, to = { ...want, view, rev: b.rev };
    const x = await pages.filesFound(old, at), y = await pages.filesFound(far, to);
    same({ ...x, pcs: byId(x.pcs), stores: byId(x.stores) }, { ...y, pcs: byId(y.pcs), stores: byId(y.stores) }, say);
    const ofs = [...(view === "cards" ? ["cards"] : []), ...x.pcs.slice(0, 3).map(([pc]) => `pc ${pc}`), ...x.stores.slice(0, 6).map(({ id }) => `store ${id}`)];
    for (const of of ofs) {
      for (let from = 0; ; from += 37) {
        const p = await pages.filesRows(old, { ...at, of, from: String(from), count: "37" }), q = await pages.filesRows(far, { ...to, of, from: String(from), count: "37" });
        same(p, q, `${say} ${of} ${from}`);
        const ask = JSON.stringify([...p.rows.slice(0, 3).map(({ id, n }) => [id, Math.max(0, n - 9), 12]), ...p.rows.slice(3, 9).map(({ id }) => [id, 0, 5]), ...p.rows.slice(0, 2).map(({ id }) => [id, 2, 7])]);
        same(await pages.filesEggs(old, { ...at, rows: ask }), await pages.filesEggs(far, { ...to, rows: ask }), `eggs ${say} ${of} ${from} ${ask}`);
        if (from + 37 >= p.total) break;
      }
      if (of.startsWith("store")) for (const how of [{ open: true, except: [] }, { open: false, except: [(await pages.filesRows(old, { ...at, of })).rows[0].id] }]) same(await pages.filesTallest(old, at, { of, line: 5, per: 7, header: 0, ...how }), await pages.filesTallest(far, to, { of, line: 5, per: 7, header: 0, ...how }), `tallest ${say}`);
    }
    if (view === "cards") for (const split of ["", "yes"]) {
      const { total } = await pages.filesList(old, { ...at, split }), froms = new Set([0, 1, 50, total >> 1, (total >> 1) + 33, Math.max(0, total - 100), Math.max(0, total - 7), total + 5]);
      for (const from of froms) same(await pages.filesList(old, { ...at, split, from: String(from), count: "60" }), await pages.filesList(far, { ...to, split, from: String(from), count: "60" }), `list ${say} ${split} ${from}`);
    }
    const scopes = [{ size: 10, page: 1 }, { size: 10, page: 3 }, { size: 4, pcs: x.pcs.slice(0, 5).map(([pc]) => [pc, 2]) }, ...(want.find || want.place || want.period ? [{}] : [])];
    for (const scope of scopes) {
      const p = await pages.filesGroups(old, at, scope), q = await pages.filesGroups(far, to, scope);
      same(p, q, `groups ${say} ${JSON.stringify(scope)}`);
      for (let from = 0; from < 500; from += 90) same(await pages.filesNames(old, { ...at, from: String(from) }, scope), await pages.filesNames(far, { ...to, from: String(from) }, scope), `names ${say}`);
    }
  }
  // All of it together: only how many the most are on each PC.
  const each = new Map();
  for (let from = 0, total = 1; from < total; from += 100) { const said = await pages.filesGroups(old, { rev: a.rev, from: String(from) }, {}); total = said.total; for (const { pc, copy, n } of said.groups) each.set(`${pc} ${copy}`, Math.max(n, each.get(`${pc} ${copy}`) ?? 0)); }
  const all = [];
  for (let from = 0, total = 1; from < total; from += 100) { const said = await pages.filesGroups(far, { rev: b.rev, from: String(from) }, {}); total = said.total; all.push(...said.groups); }
  for (const { pc, copy, n, whole } of all) { assert.ok(whole); assert.ok(each.has(`${pc} ${copy}`), `${pc} ${copy} ${n}`); assert.ok(n >= each.get(`${pc} ${copy}`)); }
  assert.equal(all.length, each.size);
}
for (const [name, scene, laps, ends] of [["nothing ran yet", {}, 0], ["some ran", {}, 60], ["all ran", { files: 3 }, 500, "ok"], ["seven cards on each", { cards: 7, files: 5 }, 100], ["one card on each", { cards: 1, pcs: 40, files: 3 }, 20], ["little happened so far", { runs: 2, files: 30, drills: false, troubles: [] }, 100, "ok"]]) {
  test(`backup files reckoned as they are made one by one: ${name}`, async () => {
    const world = await worldOf(scene, laps, ends), ids = ["", ...world.pcs.map(({ id }) => id)];
    await compare(world, ids);
    await compare(world, ids.filter((_, i) => i % 3 !== 1));
  });
}
test("all files of one card at one place, in developer mode", async () => {
  const world = await worldOf({ pcs: 2, cards: 3 }, 60, "ok"), pc = world.pcs[0].id;
  const ask = (url, body) => world.run(() => answer({ url: `/api/pc/${pc}${url}`, method: body ? "POST" : "GET", body: body ?? {} }, () => (text) => text));
  const filesOf = async (spot) => { const found = []; for (let after; ;) { const page = await ask(`/api/disks/files?spot=${encodeURIComponent(spot)}${after ? `&after=${encodeURIComponent(after)}` : ""}`); found.push(...page.items); if (!(after = page.next)) return found; } };
  const { items: spots } = await ask("/api/disks/page"), spot = spots.find((s) => !s.cloud && s.uses > 1).id, before = await filesOf(spot);
  const { job, place } = before[0], own = before.filter((f) => f.job === job && f.place === place), ids = world.run(() => shownOn(pc)).map(({ id }) => id);
  const body = { all: true, ids, where: "spot", free: true, spot, listed: [{ job, place, names: own.map((f) => f.name) }] };
  const plan = await ask("/api/disks/retention/preview", body);
  assert.match(plan.token, /^spot:all:/);
  const { id } = await ask("/api/disks/retention/apply", { ...body, token: plan.token, confirmed: true });
  while (!(await ask(`/api/disks/task/${id}`)).over) await new Promise((done) => setTimeout(done, 50));
  const after = await filesOf(spot);
  assert.ok(own.length && !after.some((f) => f.job === job && f.place === place));
  assert.equal(after.length, before.length - own.length);
});
test("backup files after a cleanup", async () => {
  const world = await worldOf({}, 60, "ok"), ids = ["", ...world.pcs.map(({ id }) => id)];
  for (const [pc, where, rule] of [[1, "main", { n: 2 }], [2, "copies", { n: 1 }], [3, "main", { all: true }], [4, "main", { n: 1 }], [4, "copies", { all: true }]]) {
    const { token } = await long(world, cleanPreview(ids[pc], where, rule, true, false)), sums = await long(world, cleanBegin(ids[pc], world.tasks.cleans.tickets.get(token)));
    while (!world.tasks.cleans.by.get(ids[pc]).sums.over) await new Promise((done) => setTimeout(done, 50));
    assert.ok(sums.of);
  }
  await compare(world, ids);
});
