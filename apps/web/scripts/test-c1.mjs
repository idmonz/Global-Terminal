import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  globePoint,
  eventsFrom,
  evidence,
  num,
  parseProfile,
  defaults,
  prioritize,
  atTime,
  nextAtPoint,
} from "../src/lib/personal.ts";

test("shared profile examples match the API", () => {
  const spec = JSON.parse(readFileSync(new URL("../../../static/investor-profile-v1.json", import.meta.url)));
  assert.deepEqual(parseProfile(spec.valid), spec.valid);
  for(const changes of spec.invalid) assert.equal(parseProfile({...spec.valid,...changes}), null);
});
test("profile parser accepts only bounded explicit choices", () => {
  assert.deepEqual(parseProfile(defaults), defaults);
  for (const v of [
    null,
    {},
    { version: 2 },
    { assets: [] },
    { assets: ["<script>"] },
    { assets: ["SPY", "SPY"] },
    { interval: "5m" },
    { market: "Unknown" },
    { tenant_id: "a" },
    { density: "auto" },
  ]) {
    assert.equal(parseProfile(v && Object.keys(v).length ? { ...defaults, ...v } : v), null);
  }
});
test("interest order is stable without mutation", () => {
  const rows = [
    { symbol: "AAPL", kind: "equity" },
    { symbol: "SPY", kind: "etf" },
    { symbol: "BTCUSDT", kind: "crypto" },
  ];
  assert.equal(prioritize(rows, { ...defaults, assets: ["SPY"] })[0].symbol, "SPY");
  assert.equal(rows[0].symbol, "AAPL");
});
test("status and clocks remain distinct, absent values never become zero", () => {
  for (const status of ["stale", "unavailable", "proxy/static", "missing-key", "fixture", "error"]) {
    const row = evidence({ source_status: status, observed_at: "2026-06-01", retrieved_at: "2026-06-02" }, "id", "test");
    assert.equal(row.status, status);
    assert.equal(row.observed, "2026-06-01");
    assert.equal(row.retrieved, "2026-06-02");
    assert.equal(row.available, "");
  }
  assert.equal(num(null), null);
  assert.equal(num(NaN), null);
  assert.equal(num(0), 0);
});

test("globe coordinates and seam", () => {
  for (const [lat, lon, x, y, z] of [
    [0, 0, 1, 0, 0],
    [90, 0, 0, 1, 0],
    [0, 90, 0, 0, -1],
    [0, 180, -1, 0, 0],
    [0, -180, -1, 0, 0],
  ]) {
    globePoint(lat, lon).forEach((v, i) => assert(Math.abs(v - [x, y, z][i]) < 1e-8));
  }
});
test("preserve IDs, collocated events, unknown availability and invalid coordinates", () => {
  const data = JSON.parse(
    readFileSync(new URL("../../../static/api-fixtures/map-news-event-fusion.json", import.meta.url)),
  ).data;
  const events = eventsFrom(data.markers);
  assert.deepEqual(
    events.map((e) => e.id),
    data.markers.map((m) => m.event_id),
  );
  assert.equal(nextAtPoint(events, events[0], events[0].id), events[1].id);
  assert.equal(atTime(events, "2030-01-01").length, 0);
  assert.equal(atTime([{ ...events[0], available: "2026-05-01" }], "2026-04-01").length, 0);
  assert.equal(atTime([{ ...events[0], available: "2026-05-01" }], "2026-05-01").length, 1);
  assert.equal(eventsFrom([{ ...data.markers[0], lat: null }])[0].lat, null);
  assert.equal(eventsFrom([{ ...data.markers[0], lon: 181 }])[0].lon, null);
  assert.equal(eventsFrom([...data.markers, ...data.markers]).length, events.length);
});
