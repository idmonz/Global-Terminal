import test from "node:test";
import assert from "node:assert/strict";
import { overlays, priceRows, selection, pick, stamp } from "../src/components/next/model.ts";
import { readFileSync } from "node:fs";
const data = JSON.parse(readFileSync(new URL("../../../static/orbit-v1.json", import.meta.url)));
test("SMA seeded EMA and prior-close range reset across a missing slot", () => {
  const bars = Array.from({ length: 21 }, (_, i) => [i * 900, 0, (i + 2) * 100, i * 100, (i + 1) * 100]);
  const series = overlays([...bars, [22 * 900, 0, 900, 400, 500]], 900);
  assert.equal(series[18].ema, null);
  assert.equal(series[19].ema, 10.5);
  assert.equal(series[20].ema, 11.5);
  assert.equal(series[20].atr, 2);
  assert.equal(series[21].ema, null);
  assert.equal(series[21].atr, null);
});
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
