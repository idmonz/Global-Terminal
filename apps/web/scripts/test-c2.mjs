import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { atBar, eligible, rankEvidence, defaults, eventsFrom, atTime } from "../src/lib/personal.ts";
const read = (name) =>
  JSON.parse(readFileSync(new URL("../../../static/" + name + ".json", import.meta.url)));
const { provenance, ...data } = read("orbit-v1");
test("Studio hash matches the chart and replay fixture", () => {
  assert.equal(createHash("sha256").update(JSON.stringify(data)).digest("hex"), provenance.dataset_hash);
  assert.equal(read("strategy-v1.schema").examples[0].dataset, provenance.dataset_hash);
});
test("No legacy quote, fallback, prefix, stale and missing windows", () => {
  for (const [symbol, instrument] of Object.entries(data.instruments)) {
    const row = { symbol, series: instrument.series, price: 6560.9108 };
    const cutoff = "2026-06-09T05:58:00Z";
    const early = atBar(row, "4h", cutoff, data.clock);
    assert.equal(early.effective, symbol.endsWith("USDT") ? "4h" : "1d");
    assert.equal(early.price, early.bars.at(-1).close);
    assert.ok(early.bars.every((x) => Date.parse(x.date) <= Date.parse(cutoff)));
    assert.equal(atBar(row, "4h", "2000-01-01T00:00:00Z", data.clock).price, null);
    assert.equal(atBar(row, "1d", "2026-06-30T00:00:00Z", data.clock).freshness, "Stale simulation");
    const later = atBar(row, "4h", "", data.clock);
    assert.deepEqual(early.bars, later.bars.slice(0, early.bars.length));
    assert.equal(later.available, data.clock);
  }
});
test("World marker identities and typed links exclude substring matches and unknown clocks", () => {
  const rows = eventsFrom(read("orbit-world-v1"));
  assert.equal(rows.length, 12);
  assert.equal(atTime(rows, "2026-06-02T12:59:00Z").length, 0);
  assert.equal(atTime(rows, "2026-06-02T13:00:00Z").length, 1);
  assert.equal(rows.at(-1).lat, null);
  assert.equal(eligible([{ available: "" }], data.clock).length, 0);
  assert.ok(
    rankEvidence({ links: ["SPY"] }, "SPY", defaults) >
      rankEvidence({ links: ["SPY2"], title: "SPY" }, "SPY", defaults),
  );
});
