import test from "node:test";
import assert from "node:assert/strict";
import {
  documents,
  financials,
  lookup,
  hour,
  END,
  assets,
  fixture,
  neighbors,
  atOrBefore,
  exposure,
  delta,
  accepts,
} from "../src/components/next/intelligence.ts";
const a = assets.get("aur-us"),
  eu = assets.get("aur-eu"),
  p = fixture(a),
  fx = fixture(assets.get("fx"));
for (const [ticker, n] of [
  ["AUR", 2],
  ["TDE", 2],
  ["NSEA", 2],
  ["GBPJPY", 0],
  ["BTCUSDT", 1],
])
  test("alias " + ticker, () =>
    assert.equal(lookup(ticker, END).filter((x) => x.symbol === ticker).length, n),
  );
for (const [at, actual] of [
  [hour(7, 11), undefined],
  [hour(7, 12), 126],
  [hour(12, 8), 126],
  [hour(12, 9), 124],
  [END, 124],
])
  test("filing " + at, () => assert.equal(financials(a, at)?.actual, actual));
for (const [field, num] of [
  ["yoy", 24],
  ["qoq", (100 * 9) / 115],
  ["surprise", (100 * 4) / 120],
])
  test(field, () => assert.ok(Math.abs(financials(a, END)[field].pct - num) < 1e-9));
test("reporting currency independent of listing", () => assert.equal(financials(eu, END).currency, "USD"));
test("pp", () => assert.equal(financials(a, END).pp, 2));
test("dedup distinct providers", () => assert.equal(documents(a.id, END, "News").length, 2));
test("unreleased", () => assert.ok(!documents(a.id, END + 999999).some((x) => x.doc === "next")));
test("history", () => assert.equal(documents(a.id, END, "Filing", "", true).length, 2));
test("no early publication", () => assert.equal(documents("oil", hour(6, 12)).length, 0));
test("hypothesis", () => assert.equal(neighbors("oil", END).filter((n) => n.hypothesis).length, 2));
test("no future neighbors", () => assert.equal(neighbors("oil", hour(6, 12)).length, 0));
test("cursor", () => assert.throws(() => neighbors("oil", END, -1)));
test("gaps", () => assert.equal(p[97].c, null));
test("stale", () => assert.equal(atOrBefore(p, p[40].t - 1), 39));
test("first", () => assert.equal(atOrBefore(p, p[0].t - 1), -1));
test("zero", () => assert.deepEqual(delta(3, 0), { abs: 3, pct: null }));
test("missing", () => assert.deepEqual(delta(null, 1), { abs: null, pct: null }));
test("sign", () => assert.equal(delta(-1, -2).pct, 50));
test("FX", () => assert.equal(exposure(eu, 5, { ...p[0], c: 20 }, { ...fx[0], c: 1.25 }, p[0].t), 125));
test("stale FX", () => assert.equal(exposure(eu, 5, p[0], fx[1], p[0].t), null));
test("missing FX", () => assert.equal(exposure(eu, 5, p[0], undefined, p[0].t), null));
test("USD", () => assert.equal(exposure(a, 2, p[0], undefined, p[0].t), p[0].c * 2));
const event = { group: "A", origin: "price", revision: 4, t: END };
for (const [group, lock, origin, rev, ok] of [
  ["A", false, "other", 3, true],
  ["B", false, "other", 3, false],
  ["A", true, "other", 3, false],
  ["A", false, "price", 3, false],
  ["A", false, "other", 4, false],
])
  test([group, lock, origin, rev].join("/"), () =>
    assert.equal(accepts(event, group, lock, origin, rev), ok),
  );
