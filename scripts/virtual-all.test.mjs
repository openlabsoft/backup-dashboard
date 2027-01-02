import assert from "node:assert/strict";
import { test } from "node:test";
const { calendarOf, dayOf, pastDaysOf, pastOf, reasonsOf, statisticsOf } = (await import("../dist/lib/plan-sums.js")).default;
const { begin, make, runAll, setEnds, tick } = (await import("../dist/lib/virtual/run.js")).default;
const { long } = (await import("../dist/lib/virtual/crowd.js")).default;
const whole = (await import("../dist/lib/virtual/whole.js")).default;
const { change, copiedOf, logOf, shown, World } = (await import("../dist/lib/virtual/world.js")).default;

const TROUBLES = ["full", "cloud", "old", "late", "away", "fails", "folder", "due", "wrong", "changed", "test", "drill"];
const day = 86_400_000, midnight = new Date().setHours(0, 0, 0, 0);
const close = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
// Many PCs with all that can be: a rule, cards that something is wrong with, one that was changed by hand, and backups that ran meanwhile.
async function worldOf(scene, laps, ends = "mixed") {
  const world = begin(new World(), "tester", () => ({ list: [], depots: {} }));
  world.run(() => setEnds(ends));
  make(world, { pcs: 150, cards: 10, runs: 400, files: 30, drills: true, troubles: TROUBLES, ...scene });
  world.run(() => change("virtual-333", { name: "다른 이름" }));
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
const everything = (world) => world.run(() => world.pcs.flatMap((pc) => world.jobs.list(pc.id).map((job) => ({ job, log: pc.online ? [...logOf(job.id)] : job.log }))));
const pages = async (read) => { const all = []; for (let after; ;) { const page = await read(after); assert.ok(page.items.length <= 100); all.push(...page.items); if (!(after = page.next)) return { all, total: page.total }; } };

for (const [name, scene, laps, ends] of [["nothing ran yet", {}, 0], ["some ran", { lists: { move: 100, job: 100, settings: 10, queue: 10, trash: 10 } }, 300], ["all ran", { pcs: 40 }, 900, "failed"], ["one card on each", { cards: 1, pcs: 200 }, 200], ["seven cards on each", { cards: 7, pcs: 100 }, 200], ["little happened so far", { runs: 5, files: 3, drills: false }, 100, "ok"]]) {
  test(`all PCs together: ${name}`, async () => {
    const world = await worldOf(scene, laps, ends), all = everything(world);
    const edges = [300, 40, 3, 0, -1].map((n) => midnight - n * day), since = [midnight - 30 * day, midnight - 900 * day];
    const stats = statisticsOf({ edges, since }), why = reasonsOf(edges[0], edges[2]);
    for (const { job, log } of all) { stats.add(job, log); why.add(job, log); }
    const wanted = stats.over(), said = await long(world, whole.statistics("", { edges, since, from: 0 }));
    close([said.spans.map((s) => [s.n, s.ok, s.timed]), said.since.map((s) => [s.n, s.ok]), said.first, said.cards.total], [wanted.spans.map((s) => [s.n, s.ok, s.timed]), wanted.since.map((s) => [s.n, s.ok]), wanted.first, all.length]);
    for (const [a, b] of [[said.size, wanted.size], [said.room.size, wanted.room.size], ...said.spans.map((s, i) => [s.size, wanted.spans[i].size]), ...said.spans.map((s, i) => [s.ms, wanted.spans[i].ms]), ...[...said.spans, ...said.since].flatMap((s, i) => { const one = [...wanted.spans, ...wanted.since][i]; return [[s.out, one.out], [s.outSize, one.outSize]]; })]) assert.ok(Math.abs(a - b) <= 1e-6 * b, `${a} ${b}`);
    close(said.why, wanted.why);
    const copies = world.run(() => world.pcs.filter((pc) => pc.online).flatMap((pc) => world.jobs.list(pc.id).flatMap((job) => Object.values(copiedOf(job.id)).flat())));
    close(said.stored.map((s) => s.n), edges.slice(1).map((to) => copies.filter((e) => Date.parse(e.at) < to).length));
    close(await long(world, whole.reasons("", edges[0], edges[2])), why.over());
    // The table holds every card once, in order.
    const rows = [];
    assert.equal(said.groups.reduce((n, one) => n + one[2], 0), all.length);
    for (let from = 0; from < all.length; from += 100) rows.push(...(await long(world, whole.statistics("", { edges, since, from }))).cards.items);
    assert.equal(new Set(rows.map(({ id }) => id)).size, all.length);
    for (const { id, sum, room } of rows) { const { job, log } = all.find((one) => one.job.id === id), one = statisticsOf({ edges, since }); one.add(job, log); close([sum, room], [one.over().cards.items[0].sum, one.over().cards.items[0].room]); }
    const share = ({ sum }) => (sum.n - sum.ok) / (sum.n || 1);
    assert.ok(rows.every((one, i) => !i || share(rows[i - 1]) >= share(one)));

    const now = Date.now(), until = midnight + 20 * day, spans = [[midnight - 200 * day, midnight + day], [midnight, midnight + 7 * day], [midnight - 500 * day, midnight - 2 * day]], plan = { edges: [9, 8, 1, 0, -1, -3].map((n) => midnight - n * day), spans, until };
    const calendar = calendarOf(plan);
    for (const { job, log } of all) calendar.add(job, log);
    const mine = await long(world, whole.calendar("", plan)), theirs = calendar.over();
    close(mine.sums, theirs.sums);
    mine.days.forEach((d, i) => { const { first, ...rest } = d, { first: other, ...more } = theirs.days[i]; close(rest, more); close(first.map((o) => [o.state, o.state === "ok" || o.state === "failed" ? o.at : ""]), other.map((o) => [o.state, o.state === "ok" || o.state === "failed" ? o.at : ""])); for (const one of first) assert.ok(mine.views[one.job]); });
    for (const [from, to] of [[midnight - day, midnight], [midnight, midnight + day], [midnight + day, midnight + 2 * day]]) {
      const list = dayOf(from, to, until);
      for (const { job, log } of all) list.add(job, log);
      const a = await pages((after) => long(world, whole.calendarDay("", { from, to, until, now, after }))), b = await pages((after) => list.over({ after }));
      assert.equal(a.total, a.all.length);
      const key = (o) => `${o.job} ${o.state} ${o.state === "ok" || o.state === "failed" ? `${o.at} ${o.entry.message}` : ""}`;
      close(a.all.map(key).sort(), b.all.map(key).sort());
      assert.ok(a.all.every((o, i) => !i || Date.parse(a.all[i - 1].at) <= Date.parse(o.at)));
      // Page by page the same ones in the same order.
      for (const start of [0, 10, 95, Math.floor(a.total / 2), a.total - 4]) if (start >= 0) {
        const points = [from + day / 3, now], page = await long(world, whole.dayPart("", { from, to, until, now }, { start: String(start), take: "10", points: points.map(Math.floor).join() }));
        close(page.items.map(key), a.all.slice(start, start + 10).map(key));
        close([page.total, ...page.counts], [a.total, ...points.map((at) => a.all.filter((o) => Date.parse(o.at) < Math.floor(at)).length)]);
      }
    }
    const name = (at) => new Date(at).toISOString().slice(0, 10), days = pastDaysOf(name);
    for (const { job, log } of all) days.add(job, log);
    close((await pages((after) => long(world, whole.pastDays("", name, after)))).all, (await pages((after) => days.over({ after }))).all);
    for (const off of [false, true, "all"]) {
      const list = pastOf(midnight - 2 * day, now, off);
      for (const { job, log } of all) list.add(job, log);
      const a = await pages((after) => long(world, whole.past("", midnight - 2 * day, now, off, after))), b = await pages((after) => list.over({ after }));
      assert.equal(a.total, a.all.length);
      const key = (o) => `${o.job} ${o.at} ${o.entry.message}`;
      close(a.all.map(key).sort(), b.all.map(key).sort());
      // Page by page the same ones in the same order.
      const points = [midnight, midnight - day], part = (start, take = 7) => long(world, whole.past("", midnight - 2 * day, now, off, undefined, { start: String(start), take: String(take), points: points.join() }));
      for (const start of [0, 7, 98, Math.floor(a.total / 2), a.total - 3]) if (start >= 0) { const page = await part(start); assert.equal(page.total, a.total); close(page.items, a.all.slice(start, start + 7)); close(page.counts, points.map((at) => a.all.filter((o) => Date.parse(o.at) >= at).length)); }
    }
  });
}

const found = (await import("../dist/lib/virtual/found.js")).default;
const tested = (await import("../dist/lib/virtual/tested.js")).default;
const { backupRec } = (await import("../dist/lib/virtual/lists.js")).default;
const { drillRec } = (await import("../dist/lib/records.js")).default;
const { oldWords, recordText } = (await import("../dist/lib/record-text.js")).default;
const { sayer } = (await import("../dist/lib/say.js")).default;
const { answer } = (await import("../dist/lib/virtual/answer.js")).default;

const cat = async (world, off = "") => world.run(() => world.pcs.filter((p) => p.online && !off.split(",").includes(p.id.slice(11))).flatMap((pc) => [...world.jobs.list(pc.id).flatMap((job) => [...logOf(job.id)].map((e) => ({ rec: backupRec(job, e), pc }))), ...world.drills.of(pc.id).flatMap((own) => [...own.shown()].map((n) => ({ rec: drillRec(own.at(n), String), pc })))]));
for (const [scene, laps, zone] of [[{ pcs: 40, runs: 90 }, 150, undefined], [{ pcs: 6, cards: 7, runs: 800 }, 0, "America/New_York"], [{ pcs: 3, cards: 20, runs: 60, drills: false }, 60, "Asia/Seoul"]]) {
  test(`the records of all PCs, looked through: ${JSON.stringify(scene)}`, async () => {
    const world = await worldOf(scene, laps), say = await sayer("ko", zone), all = (await cat(world)).map(({ rec, pc }) => ({ rec, pc, text: recordText(oldWords(rec), pc.name, say) }));
    const order = (a, b) => Date.parse(b.rec.at) - Date.parse(a.rec.at) || (a.rec.id < b.rec.id ? -1 : 1);
    all.sort(order);
    const any = all[Math.floor(all.length / 3)], one = all.find(({ rec }) => rec.end === "ok" && rec.kinds[0] === "backup"), cut = (text, from, n) => text.slice(from, from + n);
    const words = ["", "성공", "실패", "2026", "20261", "30", "37", "gitea 01", "가상 pc 1", "14:3", "월 3", "연결", "zip", "-1", "3개", "백업", "복원 테스트", "복원 테스트 가상", "1 1", "다른", "없는 말", "0 백업", "pc 3 성공", "1 성공 virtual-", String(new Date().getFullYear()), ...[3, 14, 22, 30, 41, 55].flatMap((from) => [2, 5, 13, 24, 40].flatMap((n) => [cut(any.text, from, n), cut(one.text, from, n)]))];
    for (const find of words) for (const more of [{}, { bad: "yes" }, { off: "backup" }, { off: "drill" }, { card: any.rec.name }]) {
      const wanted = { find, ...more }, word = find.trim().toLowerCase(), fits = all.filter(({ rec, text }) => (!more.bad || rec.end === "failed") && (!more.off || rec.kinds[0] !== more.off) && (!more.card || rec.name === more.card) && text.includes(word));
      const T = fits.length ? Date.parse(fits[Math.floor(fits.length * 0.6)].rec.at) : 0, points = [T, T + 1, T - 7 * day, midnight, 0];
      for (const start of [0, 100, Math.floor(fits.length / 2), fits.length - 30]) {
        if (start < 0) continue;
        const page = await long(world, found.recordPage("", { ...wanted, start: String(start), take: "100", ...(start === 100 && { points: points.join() }) }, say));
        assert.equal(page.total, fits.length, JSON.stringify(wanted));
        assert.equal(page.of, all.length);
        close(page.items.map((r) => r.id), fits.slice(start, start + 100).map(({ rec }) => rec.id));
        close(page.pcs, fits.slice(start, start + 100).map(({ pc }) => pc.id));
        if (start === 100) close(page.counts, points.map((at) => fits.filter(({ rec }) => Date.parse(rec.at) >= at).length));
        if (!start && fits.length && fits[0].rec.kinds[0] !== "drill") close(page.items[0], fits[0].rec);
      }
    }
    const from = midnight - 20 * day, counted = await long(world, found.recordCounts("", [from], [from]));
    close(counted, { total: all.length, from: [all.filter(({ rec }) => Date.parse(rec.at) >= from).length], old: [all.filter(({ rec }) => Date.parse(rec.at) < from).length] });
    close((await pages((after) => long(world, found.recordCards("", after)))).all, [...new Set(all.map(({ rec }) => rec.name))].sort());
  });
}
test("the restore drills of all PCs together", async () => {
  const world = await worldOf({ pcs: 30, cards: 10, runs: 800 }, 0);
  const ask = (url, method = "GET", body = {}) => world.run(() => answer({ url, method, body }, () => sayer("ko")));
  await ask("/api/pc/virtual-pc-3/api/drills/selection", "DELETE", { card: "", result: "failed" });
  await ask("/api/pc/virtual-pc-5/api/drills/selection", "DELETE", { card: "", result: "" });
  await ask("/api/pc/virtual-pc-6/api/drills/selection", "DELETE", { card: "virtual-55", result: "ok" });
  const all = world.run(() => world.pcs.flatMap((pc) => world.drills.of(pc.id).flatMap((own) => [...own.shown()].map((n) => own.at(n))))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? -1 : 1));
  for (const result of ["", "failed", "skipped"]) {
    const wanted = all.filter((r) => !result || r.result === result), T = Date.parse(wanted[50].at);
    for (const start of [0, 10, 777, wanted.length - 3]) {
      const its = await long(world, tested.page("", { result, start: String(start), take: "10" }));
      close([its.total, its.items.map((r) => r.id)], [wanted.length, wanted.slice(start, start + 10).map((r) => r.id)]);
      close({ ...its.items[2], nth: 0 }, { ...wanted[start + 2], nth: 0 });
    }
    close((await long(world, tested.page("", { result, start: "0", take: "0", points: `${T},${T + 1}` }))).counts, [T, T + 1].map((at) => wanted.filter((r) => Date.parse(r.at) >= at).length));
  }
  const sums = await long(world, tested.sums(""));
  close([sums.all.n, sums.all.last, sums.results.failed.n], [all.length, all[0].at, all.filter((r) => r.result === "failed").length]);
  const rows = [];
  for (let from = 0; ; from += 100) { const { items, total } = await long(world, tested.lines("", from)); rows.push(...items); if (rows.length >= total) break; }
  assert.equal(new Set(rows.map(({ id }) => id)).size, 300);
  for (const { id, at, last } of rows) { const newest = all.find((r) => r.job === id); close([at, last], [newest?.at, newest?.id]); }
  // The line of the regular ones: as many as are wanted, the newest first.
  const timeOf = (id) => world.run(() => { const { drilling, drilled } = shown(id); return Date.parse(drilling?.at ?? drilled?.at ?? "") || 0; }), switched = await long(world, tested.switched("", 60)), times = world.run(() => [...world.jobs.values()].filter((j) => j.drill).map(({ id }) => timeOf(id))).sort((a, b) => b - a);
  close(switched.map(timeOf), times.slice(0, 60));
});

const { disksAnswer } = (await import("../dist/lib/virtual/disks.js")).default;
for (const [scene, laps] of [[{ pcs: 14, cards: 20, runs: 90, files: 40 }, 200], [{ pcs: 6, cards: 7, runs: 30, files: 3 }, 400]]) {
  test(`the disks of a PC without every file: ${JSON.stringify(scene)}`, async (t) => {
    const world = await worldOf(scene, laps), none = new URLSearchParams(), ask = (pc, what, body, query = none) => world.run(() => disksAnswer(pc, what, query, body));
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const files = (pc, spot) => { const all = []; for (let after; ;) { const page = ask(pc, "files", {}, new URLSearchParams({ ...(spot && { spot }), ...(after && { after }) })); all.push(...page.items); if (!(after = page.next)) { assert.equal(page.total, all.length); return all; } } };
    const names = (all) => all.map((f) => `${f.job} ${f.place} ${f.name}`).sort();
    for (const { id: pc, online } of world.pcs) {
      if (!online) continue;
      const page = ask(pc, "page"), all = files(pc);
      all.lost = (await ask(pc, "retention/preview", { where: "main", free: true, n: 1, sums: true })).sums.lost; // of these no file can be listed
      for (const spot of page.items) {
        const uses = ask(pc, "uses", {}, new URLSearchParams({ spot: spot.id }));
        for (const use of uses.items) if (!("what" in use)) { const of = { spot: spot.id, card: use.id, place: use.place.id }, own = ask(pc, "files", {}, new URLSearchParams(of)); assert.equal(use.files, own.total); assert.equal(all.filter((f) => f.job === use.id && f.place === use.place.id && f.spot === spot.id).length, own.total); }
      }
      for (const [where, rule] of [["main", { n: 5 }], ["main", { days: 12 }], ["copies", { n: 1 }], ["copies", { days: 1 }], ["main", { n: 1 }], ["copies", { all: true }], ["main", { all: true }]]) {
        const body = { where, free: true, ...rule }, whole = ask(pc, "retention/preview", body), short = await ask(pc, "retention/preview", { ...body, sums: true }), counts = await ask(pc, "retention/preview", { ...body, sums: true, counts: true });
        const keep = whole.cards.flatMap((card) => card.keep), remove = whole.cards.flatMap((card) => card.remove), size = remove.reduce((n, f) => n + f.bytes, 0);
        close([short.sums.kept, short.sums.files, short.sums.lost, counts.sums.kept, counts.sums.files], [keep.length, remove.length, whole.cards.filter((card) => card.reason).length, keep.length, remove.length]);
        assert.ok(Math.abs(short.sums.size - size) <= 1);
        if (!remove.length) continue;
        const before = names(files(pc)), task = await ask(pc, "retention/apply", { ...body, sums: true, token: short.token, confirmed: true });
        assert.throws(() => ask(pc, "retention/apply", { ...body, sums: true, token: short.token, confirmed: true }));
        for (let i = 0; i < 100; i++) { t.mock.timers.tick(80); for (let k = 0; k < 3; k++) await new Promise((done) => setImmediate(done)); }
        const over = ask(pc, `task/${task.id}/sums`), after = names(files(pc)), goes = new Set(whole.cards.flatMap((card) => card.remove.map((f) => `${card.id} ${f.place ?? "main"} ${f.name}`)));
        assert.ok(over.over);
        assert.equal(over.gone + over.failed, remove.length);
        if (!world.run(() => world.jobs.list(pc).some((job) => job.wrong))) assert.equal(before.length - after.length, over.gone); // what such a card has is not listed
        // Only those went that were told of, and all of them but those that cannot.
        const left = new Set(after), went = before.filter((name) => !left.has(name));
        const plain = (name) => { const [job, ...rest] = name.split(" "); const place = rest.slice(0, -1).join(" "); return `${job} ${place.startsWith("store") || where === "copies" ? place : "main"} ${rest.at(-1)}`; };
        assert.equal(went.filter((name) => !goes.has(plain(name))).length, 0, went.filter((name) => !goes.has(plain(name)))[0]);
        // The disks and the cards say the same.
        if (!all.lost) assert.equal(ask(pc, "page").items.reduce((n, one) => n + one.count, 0), after.length);
      }
    }
  });
}
