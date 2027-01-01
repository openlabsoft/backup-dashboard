import assert from "node:assert/strict";
import test from "node:test";
import news from "../dist/lib/news.js";
import pages from "../dist/lib/pages.js";

const { PAGE, pageById, pageOf } = pages;
const at = (n) => new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString();
const newestFirst = (all) => all.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? -1 : 1));
// Several share the same time.
const some = (n) => newestFirst(Array.from({ length: n }, (_, i) => ({ id: `r ${i}`, at: at(Math.floor(i / 7)) })));

function readAll(read) {
  const got = [];
  for (let after; ;) {
    const { items, next } = read(after, got.length);
    assert.ok(items.length <= PAGE);
    got.push(...items);
    if (!next) return got;
    after = next;
  }
}

test("all pages together are the whole list", () => {
  for (const n of [0, 1, PAGE, PAGE + 1, 1234]) {
    const all = some(n);
    assert.deepEqual(readAll((after) => pageOf(all, after)), all);
    assert.equal(pageOf(all).total, n);
    const up = all.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : 1));
    assert.deepEqual(readAll((after) => pageOf(up, after, true)), up);
  }
});

test("what comes and goes in between leaves nothing out and gives nothing twice", () => {
  let all = some(1000);
  const before = all.map(({ id }) => id), gone = new Set();
  const got = readAll((after, have) => {
    if (have) {
      all = newestFirst([...all, { id: `new ${have}`, at: at(9999 + have) }]);
      const last = after.slice(after.indexOf(" ") + 1); // the very one the next page begins after
      for (const id of [last, all.at(-1).id]) { gone.add(id); all = all.filter((one) => one.id !== id); }
    }
    return pageOf(all, after);
  }).map(({ id }) => id);
  assert.equal(new Set(got).size, got.length);
  assert.deepEqual(before.filter((id) => !gone.has(id) && !got.includes(id)), []);
});

test("without a time they go by their id", () => {
  const all = Array.from({ length: 321 }, (_, i) => `card ${(i * 7919) % 321}`);
  assert.deepEqual(readAll((after) => pageById(all, (id) => id, after)), all.toSorted((a, b) => (a < b ? -1 : 1)));
});

test("a wrong position is refused", () => {
  assert.throws(() => pageOf(some(3), "nonsense"));
});

test("in their own order they begin anew when the last one is gone", () => {
  const all = Array.from({ length: 250 }, (_, i) => `card ${i}`), first = pages.pageInOrder(all, (id) => id);
  assert.deepEqual(readAll((after) => pages.pageInOrder(all, (id) => id, after)), all);
  const left = all.filter((id) => id !== first.next), again = pages.pageInOrder(left, (id) => id, first.next);
  assert.equal(again.again, true);
  assert.equal(again.items[0], "card 0");
});

test("cards told in several messages are the same as in one", () => {
  const { bitOf, cut, take } = news, pcs = ["", "a", "b"].map((id) => ({ id }));
  const card = (pc, n, v = 0) => ({ id: `${pc} ${n}`, v, ...(pc && { pc }) });
  let lists = { "": Array.from({ length: 130 }, (_, n) => card("", n)), a: Array.from({ length: 305 }, (_, n) => card("a", n)), b: [] };
  const trash = Array.from({ length: 230 }, (_, n) => ({ id: `t ${n}` })), flat = () => pcs.flatMap(({ id }) => lists[id]);
  const most = (one) => Math.max(0, ...[one.jobs, one.trash, one.rest?.jobs, one.rest?.trash].filter(Array.isArray).map((all) => all.length), ...Object.values(one.ahead ?? {}).map((all) => all.length), ...("part" in one ? Object.values(one.jobs ?? {}).map(({ set }) => set.length) : []));
  let model = null, shown;
  const send = (message) => {
    for (const one of cut(message, PAGE)) {
      assert.ok(most(one) <= PAGE);
      const got = take(model, JSON.parse(JSON.stringify(one)));
      assert.ok(got);
      model = got.model;
      if (got.news.jobs) shown = got.news.jobs;
    }
  };
  send({ at: 1, pcs: { list: pcs, bosses: [] }, jobs: flat(), trash, depots: {} });
  assert.deepEqual(shown, flat());
  assert.deepEqual([...model.trash.values()].flat(), trash);
  // One PC comes with many cards, many others change and some go.
  const next = { "": lists[""].map((one) => ({ ...one, v: 1 })), a: lists.a.filter((_, n) => n % 3).map((one, n) => (n % 2 ? { ...one, v: 2 } : one)), b: Array.from({ length: 777 }, (_, n) => card("b", n)) };
  const jobs = Object.fromEntries(Object.entries(next).map(([pc, list]) => [pc, bitOf(lists[pc], [...list])]));
  lists = next;
  send({ part: 2, jobs });
  assert.deepEqual(shown, flat());
});
