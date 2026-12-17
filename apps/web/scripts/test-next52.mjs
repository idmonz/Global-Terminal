import test from "node:test";
import assert from "node:assert/strict";
import { priceRows, selection, pick, stamp } from "../src/components/next/model.ts";
import { readFileSync } from "node:fs";
const data = JSON.parse(readFileSync(new URL("../../../static/orbit-v1.json", import.meta.url)));
const rows = data.instruments.BTCUSDT.series["15m"];
test("3.1 witness chart excludes future bars and incomplete higher frames", () => {
  const t = rows[15][0];
  const a = priceRows(rows, t, "4h");
  assert.equal(a.length, 1);
  assert.equal(a[0][0], t);
  assert.deepEqual(a[0].slice(1, 5), [
    rows[0][1],
    Math.max(...rows.slice(0, 16).map((x) => x[2])),
    Math.min(...rows.slice(0, 16).map((x) => x[3])),
    rows[15][4],
  ]);
  assert.deepEqual(priceRows(rows.slice(1), t, "4h"), []);
  assert.deepEqual(priceRows(rows, t - 900, "4h"), []);
  assert.deepEqual(priceRows([...rows.slice(0, 16), [t + 900, 1, 1, 1, 1, 1]], t, "4h"), a);
});
test("reject missing or duplicate opening slots and preserve true volume", () => {
  const closed = rows.slice(0, 4);
  const t = closed.at(-1)[0];
  assert.equal(
    priceRows(closed, t, "1h")[0][5],
    closed.reduce((n, x) => n + x[5], 0),
  );
  assert.deepEqual(priceRows([closed[0], closed[0], ...closed.slice(2)], t, "1h"), []);
});
test("Memory and Copilot receive identical immutable context, no personal payload", () => {
  const ref = {
    version: "abc",
    activation: "a",
    experiment: "e",
    revision: "r",
    t: 1781555400,
    tf: "15m",
  };
  assert.deepEqual(selection({ ...ref, privateNote: "untrusted", portfolio: "x", session: "y" }), ref);
  assert.equal(stamp(ref.t), "2026-06-15 20:30");
  const fresh = pick({ spec: { symbol: "BTCUSDT", cadence: "15m" }, hash: "def" });
  for (const key of ["activation", "revision", "experiment"]) assert.equal(fresh[key], null);
  assert.equal(fresh.version, "def");
});
