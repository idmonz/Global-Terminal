import test from "node:test";
import assert from "node:assert/strict";
import { link } from "../src/components/personal/useRadar.ts";
import { atBar } from "../src/lib/personal.ts";
import { readFileSync } from "node:fs";
const d = JSON.parse(readFileSync(new URL("../../../static/orbit-v1.json", import.meta.url)));
test("Radar retains snapshot, instrument, closed time and immutable version across research views", () => {
  for (const symbol of ["BTCUSDT", "ETHUSDT", "SOLUSDT"])
    for (const view of ["asset", "studio", "war-room-map", "radar"]) {
      const hash = "8".repeat(64),
        id = "setup_aa0011223344",
        time = "2026-06-12T04:15:00Z";
      const url = new URL(
        link(view, { symbol, id, version: { hash }, latest: { time } }),
        "http://127.0.0.1",
      );
      const p = Object.fromEntries(url.searchParams);
      assert.deepEqual(p, {
        workspace: "personal",
        mode: "fixture",
        view,
        symbol,
        venue: "SIM",
        interval: "15m",
        effective: "15m",
        version: hash,
        setup: id,
        revision: "1",
        asOf: time,
      });
      assert.equal(atBar(d.instruments[symbol], p.interval, p.asOf, d.clock).bars.at(-1).date, time);
    }
});
test("Correction reference does not default back to first revision", () => {
  const s = link(
    "radar",
    { symbol: "ETHUSDT", id: "a", version: { hash: "h" } },
    "2026-06-10T04:15:00Z",
    2,
  );
  assert.match(s, /revision=2&asOf=/);
});
