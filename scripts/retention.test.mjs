// Run after npm run build. Only synthetic inventories and the pure planner are used.
import assert from "node:assert/strict";
import test from "node:test";
import retention from "../dist/lib/retention.js";

const { ruleOf, scope, preview, confirmPlan, verifyRemaining } = retention;
const files = [2, 1, 4, 3].map((day) => ({ name: String(day), at: "2026-01-0" + day, last: day === 1 || day === 4, stamp: "v1" }));
const cards = ["a", "b"].map((id) => ({ id, name: "same", config: "one", files }));

test("keep per PC and card, including protected files and incomplete cards", () => {
  for (const pc of ["first", "second"]) {
    for (const n of [1, 2, 9]) {
      const all = [...cards, { ...cards[0], id: "c", reason: "offline", files: [] }];
      const p = preview(pc, all, n);
      const wanted = ["3", "2"].slice(n - 1);
      assert.deepEqual(confirmPlan(pc, all, n, p.token, true), cards.flatMap(({ id }) => wanted.map((name) => ({ job: id, name }))));
      assert.throws(() => confirmPlan(pc, all, n, p.token, true));
    }
  }
});

test("count each copy store of a card by itself, and name the place of each file", () => {
  const at = (store) => ({ id: "a", name: "same", store, config: "one", files: files.map((f) => ({ ...f, last: f.name === "4", place: `store ${store} a` })) });
  const all = [at("x"), at("y")], p = preview("p", all, 2);
  assert.deepEqual(p.cards.map((c) => [c.store, c.keep.length, c.remove.length]), [["x", 2, 2], ["y", 2, 2]]);
  assert.deepEqual(confirmPlan("p", all, 2, p.token, true).map((t) => `${t.place} ${t.name}`), ["store x a 2", "store x a 1", "store y a 2", "store y a 1"]);
});

test("reject invalid counts, virtual or stale scope and unconfirmed plans", () => {
  for (const n of [0, -1, 1.2, "2", NaN, Infinity]) assert.throws(() => scope(n, [], []));
  assert.throws(() => scope(1, ["virtual-1"], ["virtual-1"]));
  assert.throws(() => scope(1, ["a"], ["a", "b"]));
  for (const [user, list, n, ok] of [["p", cards, 1, false], ["q", cards, 1, true], ["p", cards.slice(1), 1, true], ["p", cards, 2, true]]) {
    assert.throws(() => confirmPlan(user, list, n, preview("p", cards, 1).token, ok));
  }
  const card = cards[0];
  verifyRemaining(card, card, 1, "2");
  assert.throws(() => verifyRemaining(card, card, 1, "1"));
  assert.throws(() => verifyRemaining(card, { ...card, config: "two" }, 1, "2"));
  assert.throws(() => verifyRemaining(card, { ...card, files: files.slice(1) }, 1, "3"));
});

test("a rule spares nothing: by the number, and by the age", () => {
  const goes = (rule) => { const p = preview("p", cards.slice(0, 1), rule); return confirmPlan("p", cards.slice(0, 1), rule, p.token, true).map((t) => t.name); };
  assert.deepEqual(goes({ n: 1 }), ["3", "2", "1"]); // the last good one, too
  assert.deepEqual(goes({ before: "2026-01-03" }), ["2", "1"]);
  assert.deepEqual(goes({ before: "2027-01-01" }), ["4", "3", "2", "1"]);
  assert.deepEqual(goes({ before: "2025-01-01" }), []);
});

test("a size that is known later does not make another plan", () => {
  const sized = (bytes) => [{ ...cards[0], files: files.map((f) => ({ ...f, bytes })) }], p = preview("p", sized(null), { n: 1 });
  assert.equal(confirmPlan("p", sized(5), { n: 1 }, p.token, true).length, 3);
});

test("reject a rule for another scope, or for less than a year", () => {
  for (const body of [{ n: 0 }, { before: "x" }, { before: 5 }, { before: null }, { before: new Date().toISOString() }]) assert.throws(() => ruleOf({ ids: ["a"], ...body }, ["a"]));
  assert.throws(() => ruleOf({ ids: ["b"], before: "2000-01-01" }, ["a"]));
  assert.deepEqual(ruleOf({ ids: ["a"], n: 2 }, ["a"]), { n: 2 });
});
