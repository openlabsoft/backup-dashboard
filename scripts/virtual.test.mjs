import assert from "node:assert/strict";
import { test } from "node:test";
const { counts, sum } = (await import("../dist/lib/month-count.js")).default;
const { calendarOf, pastDaysOf, reasonsOf, statisticsOf } = (await import("../dist/lib/plan-sums.js")).default;
const { retained } = (await import("../dist/lib/kept-log.js")).default;
const { fileOf } = (await import("../dist/lib/steps.js")).default;
const { turns } = (await import("../dist/lib/turns.js")).default;
const { answer, isVirtual } = (await import("../dist/lib/virtual/answer.js")).default;
const { addCards, begin, clear, make, setEnds } = (await import("../dist/lib/virtual/run.js")).default;
const { recordPage } = (await import("../dist/lib/virtual/lists.js")).default;
const { oldWords, recordText } = (await import("../dist/lib/record-text.js")).default;
const { sayer } = (await import("../dist/lib/say.js")).default;
const { copiedOf, logOf, World } = (await import("../dist/lib/virtual/world.js")).default;

const real = () => ({ list: [{ id: "", name: "이 PC", online: true, system: "windows" }], depots: {} });
const TROUBLES = ["full", "cloud", "old", "late", "away", "fails", "folder", "due", "wrong", "changed", "test", "drill"];
async function worldOf(scene, ends = "mixed") {
  const world = begin(new World(), "tester", real);
  world.run(() => setEnds(ends));
  await make(world, { pcs: 3, cards: 5, runs: 400, files: 30, drills: true, troubles: [], ...scene }, () => false);
  return world;
}
const logFor = (world, id) => world.run(() => logOf(id));
const day = 86_400_000, midnight = new Date().setHours(0, 0, 0, 0), say = () => sayer("ko");
const ask = (world, url, method = "GET", body = {}) => world.run(() => answer({ url, method, body }, say));
const close = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

test("the sums by the rule are those of all entries", async () => {
  for (const [ends, troubles, runs = 700] of [["mixed", []], ["mixed", TROUBLES], ["ok", ["fails", "late"]], ["failed", []], ["mixed", [], 36500]]) {
    const world = await worldOf({ runs, troubles, ...(runs > 700 && { pcs: 1, cards: 2 }) }, ends);
    for (const pc of world.pcs.filter((p) => p.online)) {
      const at = `/api/pc/${pc.id}/api/jobs`, jobs = world.run(() => world.jobs.list(pc.id)), logs = jobs.map((job) => [...logFor(world, job.id)]);
      const edges = [600, 300, 40, 3, 0, -1].map((n) => midnight - n * day), since = [midnight - 30 * day, midnight - 900 * day], until = midnight + 20 * day;
      const all = statisticsOf({ edges, since });
      jobs.forEach((job, i) => all.add(job, logs[i]));
      const { stored, ...told } = await ask(world, `${at}/statistics?days=${edges}&since=${since}`);
      close(told, { ...all.over(), outSince: 0, storedSince: 0 });
      const copies = world.run(() => jobs.flatMap((job) => Object.values(copiedOf(job.id)).flat()));
      close(stored, edges.slice(1).map((to) => { const its = copies.filter((e) => Date.parse(e.at) < to); return { n: its.length, size: its.reduce((n, e) => n + (e.size ?? 0), 0), sure: true }; }));
      const why = reasonsOf(edges[1], edges[4]);
      jobs.forEach((job, i) => why.add(job, logs[i]));
      close(await ask(world, `${at}/statistics/reasons?from=${edges[1]}&to=${edges[4]}`), why.over());
      const spans = [[midnight - 200 * day, midnight + day], [midnight - day, midnight + 7 * day], [midnight - 500 * day, midnight - 2 * day]], plan = { edges: [9, 8, 1, 0, -1, -3].map((n) => midnight - n * day), spans, until };
      const calendar = calendarOf(plan);
      jobs.forEach((job, i) => calendar.add(job, logs[i]));
      const said = await ask(world, `${at}/calendar?days=${plan.edges}&spans=${spans.flat()}&until=${until}`), wanted = calendar.over();
      // A day later "now" is another moment for what still comes.
      for (const one of [said, wanted]) for (const d of one.days) for (const f of d.first) if (f.state !== "ok" && f.state !== "failed") f.at = f.id = "";
      close(said, wanted);
      const days = pastDaysOf((await say()).day);
      jobs.forEach((job, i) => days.add(job, logs[i]));
      const [mine, theirs] = [[], []];
      for (const [list, read] of [[mine, (after) => ask(world, `${at}/past${after ? `?after=${encodeURIComponent(after)}` : ""}`)], [theirs, (after) => days.over({ after })]]) {
        for (let after; ;) { const page = await read(after); list.push(...page.items); if (!(after = page.next)) break; }
      }
      close(mine, theirs);
    }
  }
});

test("the kept files are the newest ones that are not deleted", async () => {
  const world = await worldOf({ pcs: 1, cards: 3, runs: 500, files: 300 });
  for (const job of world.run(() => [...world.jobs.values()])) {
    let log = logFor(world, job.id);
    const old = () => retained([...log]).filter((e) => fileOf(e.message)).slice(0, world.jobs.get(job.id).count);
    close(world.run(() => log.keptFiles(job.count)), old());
    const names = old().map((e) => fileOf(e.message));
    for (const i of [0, 7, 8, 9, 100, 299]) if (names[i]) await ask(world, `/api/jobs/${job.id}/files`, "DELETE", { name: names[i] });
    const now = world.jobs.get(job.id);
    log = logFor(world, job.id);
    assert.equal(now.count, job.count - [0, 7, 8, 9, 100, 299].filter((i) => names[i]).length);
    close(log.keptFiles(now.count), old());
    assert.equal(log.keptSize(now.count), old().reduce((n, e) => n + e.size, 0));
    assert.equal(log.keptSince(now.count), Date.parse(old().at(-1).at));
    await assert.rejects(ask(world, `/api/jobs/${job.id}/files`, "DELETE", { name: names[0] }));
    const page = await ask(world, `/api/jobs/${job.id}/log/page?kept=yes`);
    assert.equal(page.items.length, 100);
    assert.equal(page.total, now.count);
  }
  world.run(() => clear("tester", real));
});

test("the records come once each, in order, and as many as are counted", async () => {
  const world = await worldOf({ runs: 500, troubles: TROUBLES }), pc = world.pcs[0].id, words = await say();
  const text = (r) => recordText(oldWords(r), "", words);
  const read = async (wanted) => { const all = []; for (let after; ;) { const page = await world.run(() => recordPage(pc, wanted, words, after)); assert.ok(page.items.length <= 100); all.push(...page.items); if (!(after = page.next)) return { all, total: page.total }; } };
  const { all, total } = await read({});
  assert.equal(all.length, total);
  assert.equal(new Set(all.map((r) => r.id)).size, total);
  assert.ok(all.every((r, i) => !i || Date.parse(all[i - 1].at) >= Date.parse(r.at)));
  for (const [wanted, fits] of [[{ bad: "yes" }, (r) => r.end === "failed"], [{ off: "backup" }, (r) => r.kinds[0] === "drill"], [{ find: "연결" }, (r) => text(r).includes("연결")], [{ find: "월 3" }, (r) => text(r).includes("월 3")], [{ find: "성공" }, (r) => text(r).includes("성공")], [{ find: String(new Date().getFullYear()) }, (r) => text(r).includes(String(new Date().getFullYear()))], [{ find: "07:3" }, (r) => text(r).includes("07:3")], [{ find: "zip" }, (r) => text(r).includes("zip")], [{ find: "0-1", bad: "yes" }, (r) => r.end === "failed" && text(r).includes("0-1")], [{ card: all[0].name }, (r) => r.name === all[0].name]]) {
    const some = await read(wanted);
    close(some.all.map((r) => r.id), all.filter(fits).map((r) => r.id));
    assert.equal(some.total, some.all.length);
  }
  const from = midnight - 50 * day, said = await ask(world, `/api/pc/${pc}/api/logs/counts?from=${from}`);
  close([said.total, said.from], [total, [all.filter((r) => Date.parse(r.at) >= from).length]]);
});

test("the restore drills come in pages that fit their sums", async () => {
  const world = await worldOf({ runs: 3650, pcs: 1, troubles: ["drill"] }), pc = world.pcs[0].id, all = [];
  for (let after; ;) { const page = await ask(world, `/api/drills/page?pc=${pc}${after ? `&after=${encodeURIComponent(after)}` : ""}`); all.push(...page.items); if (!(after = page.next)) break; }
  const sums = await ask(world, `/api/drills/sums?pc=${pc}`);
  assert.equal(all.length, sums.all.n);
  assert.equal(new Set(all.map((r) => r.id)).size, all.length);
  for (const [result, { n, last }] of Object.entries(sums.results)) { const its = all.filter((r) => r.result === result); assert.equal(its.length, n); assert.equal(its[0].at, last); }
  const { gone } = await ask(world, `/api/pc/${pc}/api/drills/selection`, "DELETE", { card: "", result: "failed" });
  assert.equal(gone, sums.results.failed.n);
  assert.equal((await ask(world, `/api/drills/sums?pc=${pc}`)).results.failed, undefined);
});

test("what is virtual is known by its id, wherever that stands", () => {
  const is = (url, body = {}, method = "GET") => isVirtual({ url, method, body });
  for (const [url, body] of [["/api/jobs/virtual-3/run"], ["/api/pc/virtual-pc-1/api/disks/page"], ["/api/pc/0f/api/disks/copies/virtual-2/page"], ["/api/drills/page?pc=virtual-pc-1"], ["/api/jobs/%76irtual-3"], ["/api/check", { job: "depot-virtual-store-1" }],
    ["/api/ship/move", { id: "virtual-1", to: "0f" }], ["/api/ship/copy", { id: "0f", to: "virtual-pc-1" }], ["/api/disks/drop", { id: "virtual-1" }], ["/api/disks/retention/preview", { listed: [{ job: "virtual-1" }] }]]) assert.ok(is(url, body), url);
  for (const [url, body] of [["/api/jobs/0f/run"], ["/api/logs/page?find=virtual-pc-1"], ["/api/jobs/0f/files", { name: "virtual-gitea-20260101-000000.zip" }], ["/api/jobs", { type: "folder", prefix: "virtual-x" }], ["/api/settings/virtual/make", { pcs: 1 }]]) assert.ok(!is(url, body), url);
});

test("the plan goes on from the latest ones", async () => {
  const world = await worldOf({ runs: 60 });
  world.run(addCards);
  for (const job of world.run(() => [...world.jobs.values()])) { const log = [...logFor(world, job.id)]; assert.ok(sum(counts(job, log, turns(job, Date.now(), midnight + 3 * day)), 0, Infinity).done <= log.length); }
});

test("a card added by hand can be backed up, tried, stopped and fail", async (t) => {
  const world = await worldOf({ pcs: 1, cards: 2, runs: 30 }, "ok"), pc = world.pcs[0].id, at = `/api/pc/${pc}/api/jobs`;
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  const { id } = await ask(world, at, "POST", { type: "folder" }), job = () => world.run(() => world.jobs.get(id)), all = () => [...logFor(world, id)];
  const pages = async () => { for (const url of [`${at}/statistics?days=${midnight - day},${midnight}&since=${midnight - day}`, `/api/pc/${pc}/api/logs/page`, `${at}/${id}/log/page`]) await ask(world, url); };
  await pages();
  await ask(world, `/api/jobs/${id}`, "PUT", { loose: true, prefix: "virtual-hand", source: "C:\\virtual\\from", dest: "D:\\virtual\\to", tempDir: "C:\\virtual\\temp", method: "zip", more: [], days: 1, time: "02:00", keep: 2, retryMinutes: 30 });
  assert.equal(job().draft, false);
  const done = async (what) => { await ask(world, `/api/jobs/${id}/${what}`, "POST"); t.mock.timers.tick(1000); assert.equal(job().status, "running"); for (let n = 0; n < 300 && job().status === "running"; n++) t.mock.timers.tick(400); await pages(); return job(); };
  assert.ok((await done("try")).trial.ok);
  assert.equal(all().length, 0);
  for (const count of [1, 2, 2]) { const one = await done("run"); assert.equal(one.status, "ok"); assert.equal(one.count, count); }
  world.run(() => setEnds("failed"));
  assert.equal((await done("run")).status, "failed");
  await ask(world, `/api/jobs/${id}/run`, "POST"); t.mock.timers.tick(1000);
  await ask(world, `/api/jobs/${id}/cancel`, "POST"); t.mock.timers.tick(1000);
  assert.equal(job().status, "cancelled");
  assert.deepEqual(all().map((e) => e.ok), [false, false, true, true, true]);
  await ask(world, `/api/jobs/${id}`, "DELETE");
  await pages().catch((e) => assert.match(e.message, /찾을 수 없음/));
});
