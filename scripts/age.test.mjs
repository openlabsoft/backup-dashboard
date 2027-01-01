import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const { ageOf } = createRequire(import.meta.url)("../dist/lib/age.js");
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, now = Date.UTC(2027, 2, 31, 0, 5);
const said = (past) => { const { n, unit } = ageOf(new Date(now - past).toISOString(), now); return `${n} ${unit}`; };

test("the age of a backup is told in the largest unit alone", () => {
  for (const [past, text] of [[0, "1 minute"], [59_000, "1 minute"], [2 * MIN, "2 minute"], [HOUR - 1, "59 minute"], [HOUR, "1 hour"], [DAY - 1, "23 hour"], [DAY, "1 day"], [7 * DAY - 1, "6 day"], [7 * DAY, "1 week"], [14 * DAY, "2 week"], [30 * DAY - 1, "4 week"], [30 * DAY, "1 month"], [60 * DAY, "2 month"], [364 * DAY, "11 month"], [365 * DAY, "1 year"], [730 * DAY, "2 year"]]) assert.equal(said(past), text, `${past}`);
});
test("no date, no age; a clock that runs ahead means just now", () => {
  for (const at of [undefined, "", "nonsense"]) assert.equal(ageOf(at, now), undefined);
  assert.equal(said(-2 * DAY), "1 minute");
});