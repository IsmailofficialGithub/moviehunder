import test from "node:test";
import assert from "node:assert/strict";
import { isWinterMonth, SEASON_SCRIPT } from "../lib/season.js";

function runHeadScript(date, stored) {
  const dataset = {};
  class FakeDate { getMonth() { return date.getMonth(); } }
  new Function("Date", "localStorage", "document", SEASON_SCRIPT)(FakeDate, { getItem: () => stored }, { documentElement: { dataset } });
  return dataset.season;
}

test("winter runs from December to February", () => {
  for (let month = 0; month < 12; month++) {
    const date = new Date(2027, month, 15);
    const expected = [11, 0, 1].includes(month);
    assert.equal(isWinterMonth(date), expected);
    assert.equal(runHeadScript(date, null) === "winter", expected);
  }
});

test("a visitor who turned it off keeps the normal look", () => {
  assert.equal(runHeadScript(new Date(2027, 0, 15), "off"), undefined);
});
