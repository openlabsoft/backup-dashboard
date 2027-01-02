// Run after npm run build. Only synthetic inventories and the pure planner are used.
import assert from "node:assert/strict";
import test from "node:test";
import keep from "../dist/lib/keep.js";
import retention from "../dist/lib/retention.js";

const { listedIn, marked, narrow, onlyListed, ruleOf, scope, preview, confirmPlan, verifyRemaining } = retention;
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

test("by the age the newest one of each place stays, and it is told", () => {
  const rule = { days: 1, before: "2027-01-01" }, goes = (list, by = rule) => { const p = preview("p", list, by, "main"); return [p.cards.map((c) => !!c.spared), confirmPlan("p", list, by, p.token, true, "main").map((t) => t.name)]; };
  assert.deepEqual(goes([marked(cards[0])]), [[true], ["3", "2", "1"]]);
  assert.deepEqual(goes([marked(cards[0])], { days: 1, before: "2026-01-03" }), [[false], ["2", "1"]]);
  assert.deepEqual(goes([marked(cards[0])], { all: true }), [[false], ["4", "3", "2", "1"]]);
  // A locked one stays anyway: no other is spared for it.
  const locked = { ...cards[0], files: files.map((f) => (f.name === "4" ? { ...f, lock: true } : f)) };
  assert.deepEqual(goes([marked(locked)]), [[false], ["3", "2", "1"]]);
  // Of a part that was looked for the newest of all counts, on one disk that of the listed ones.
  const listed = listedIn([{ job: "a", place: "first", names: ["3", "2"] }]);
  assert.deepEqual(goes(onlyListed([marked(cards[0])], listed)), [[false], ["3", "2"]]);
  assert.deepEqual(goes(onlyListed([marked(cards[0], listed)], listed)), [[true], ["2"]]);
});

test("only a day-aware PC can confirm, using the preview instant", (t) => {
  const now = Date.parse("2028-03-01T08:30:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const body = { days: 365, ids: ["a"], free: true };
  const cutoff = now - 365 * 86400000;
  const inventory = [{ ...cards[0], files: [-1, 0, 1].map((ms) => ({ name: String(ms), at: new Date(cutoff + ms).toISOString(), stamp: "v1" })) }];
  const p = preview("pc", inventory, ruleOf(body, body.ids), "main");
  assert.deepEqual(p.cards[0].remove.map((file) => file.name), ["-1"]);
  for (const token of [undefined, "legacy", "main:count", "copies:days:365:old", "main:days:1:old"]) {
    assert.equal(keep.dayTicket(token, "main", 365), false);
  }
  assert.equal(keep.dayTicket(p.token, "main", 365), true);
  t.mock.timers.tick(2000);
  const confirmed = ruleOf({ ...body, token: p.token }, body.ids, true);
  assert.deepEqual(confirmPlan("pc", inventory, confirmed, p.token, true, "main"), [{ job: "a", name: "-1" }]);
});

test("a size that is known later does not make another plan", () => {
  const sized = (bytes) => [{ ...cards[0], files: files.map((f) => ({ ...f, bytes })) }], p = preview("p", sized(null), { n: 1 });
  assert.equal(confirmPlan("p", sized(5), { n: 1 }, p.token, true).length, 3);
});

test("reject another scope, an old unit or an invalid day count", () => {
  for (const body of [{ n: 0 }, { before: "x" }, { before: 5 }, { before: null }, { before: new Date().toISOString() }]) assert.throws(() => ruleOf({ ids: ["a"], ...body }, ["a"]));
  assert.throws(() => ruleOf({ ids: ["b"], before: "2000-01-01" }, ["a"]));
  const current = { ids: ["a"], days: 365, free: true };
  for (const days of [0, "", "1", 1.1, null, false, -1, 36501, NaN, Infinity]) assert.throws(() => ruleOf({ ...current, days }, ["a"]));
  for (const other of [{ years: 1 }, { before: "2000-01-01" }, { n: 1 }, { free: false }]) assert.throws(() => ruleOf({ ...current, ...other }, ["a"]));
  for (const days of [1, 36500]) assert.equal(ruleOf({ ...current, days }, ["a"]).days, days);
  assert.deepEqual(ruleOf({ ids: ["a"], n: 2 }, ["a"]), { n: 2 });
});

test("only what is listed on the page is counted and deleted", () => {
  const listed = listedIn([{ job: "a", place: "first", names: ["3", "2", "1"] }]), its = onlyListed(cards, listed), p = preview("p", its, { n: 1 });
  assert.deepEqual(its.map((c) => c.id), ["a"]);
  assert.deepEqual(confirmPlan("p", its, { n: 1 }, p.token, true).map((t) => `${t.job} ${t.name}`), ["a 2", "a 1"]); // 4 is not listed and does not count
  assert.throws(() => confirmPlan("p", onlyListed(cards, listedIn([{ job: "a", place: "first", names: ["3", "2"] }])), { n: 1 }, preview("p", its, { n: 1 }).token, true));
  verifyRemaining(its[0], narrow(cards[0], listed), { n: 1 }, "2");
});

test("a date cutoff removes only listed files strictly before it in the confirmed store group", () => {
  const shown = onlyListed(cards, listedIn([{ job: "a", place: "first", names: ["2", "3", "4"] }]));
  const rule = { before: "2026-01-03T00:00:00.000Z" };
  for (const where of ["main", "copies"]) {
    const result = preview("pc", shown, rule, where);
    assert.deepEqual(result.cards[0].remove.map((f) => f.name), ["2"]);
    assert.deepEqual(confirmPlan("pc", shown, rule, result.token, true, where), [{ job: "a", name: "2" }]);
    const changed = preview("pc", shown, rule, where);
    assert.throws(() => confirmPlan("pc", shown, { before: "2026-01-04" }, changed.token, true, where));
  }
});

test("refuse what is listed but not there, and a list that is not one", () => {
  for (const sent of [[{ job: "a", place: "first", names: ["9"] }], [{ job: "a", place: "other", names: ["1"] }], [{ job: "x", place: "first", names: ["1"] }]]) assert.throws(() => onlyListed(cards, listedIn(sent)));
  for (const sent of [null, {}, "a", [null], [{ job: "a", place: "first" }], [{ job: "a", place: "first", names: [] }], [{ job: "a", place: "first", names: [1] }], [{ job: "a", place: "first", names: ["1"] }, { job: "a", place: "first", names: ["2"] }]]) assert.throws(() => listedIn(sent));
  assert.deepEqual(onlyListed(cards, listedIn([])), []);
  assert.equal(onlyListed([{ ...cards[0], files: [], reason: "offline" }], listedIn([{ job: "a", place: "first", names: ["1"] }])).length, 1);
  assert.equal(onlyListed(cards, undefined), cards);
});
