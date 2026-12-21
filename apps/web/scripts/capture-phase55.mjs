// Local SIM guest only. See docs/NEXT55_INTEGRATED_QA.md.
import fs from "node:fs";
import os from "node:os";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const dir = fileURLToPath(new URL("../../../review_workspace/phase55_visual/", import.meta.url));
fs.mkdirSync(dir, { recursive: true });
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-precise-memory-info", "--enable-unsafe-swiftshader"],
});
const data = {
  browser: b.version(),
  cpu: os.cpus()[0].model,
  ram: os.totalmem(),
  platform: os.platform(),
  screens: [],
  errors: [],
  actions: [],
  checks: [],
  writes: [],
  runs: [],
  timings: [],
};
const save = () => fs.writeFileSync(dir + "summary.json", JSON.stringify(data, null, 2));
const start = Date.now(),
  base = "http://127.0.0.1:3482/orbit?mode=fixture";
const p = await b.newPage({
  viewport: { width: 1440, height: 960 },
  hasTouch: true,
  reducedMotion: "reduce",
});
p.setDefaultTimeout(11000);
p.on("pageerror", (e) => data.errors.push(e.message));
p.on("response", async (r) => {
  if (r.request().method() !== "POST") return;
  const req = r.request().postDataJSON();
  data.writes.push(req?.op ?? "other");
  if (req?.op === "advance" && r.ok()) {
    const d = await r.json();
    if (d.status === "complete") {
      data.runs.push(d);
      save();
    }
  }
});
const loc = (x) => p.locator(x).first(),
  field = (x) => p.getByLabel(x, { exact: true }).first(),
  btn = (x) => p.getByRole("button", { name: x, exact: true }).first();
const act = async (label, el) => {
  const t = Date.now();
  await (el ?? btn(label)).click();
  data.actions.push([label, t - start, Date.now() - t]);
};
const tab = (x) => act(x, p.locator(".fi-tabs").getByText(x, { exact: true }));
const go = async (params, sel = ".fi-pane.main[data-ready=true]") => {
  await p.goto(base + params);
  await loc(sel).waitFor();
};
const lens = "&desk=Markets&lens=aur-us&layout=Company";
const asset = (id) => act(id, loc('.fi-symbol[data-id="' + id + '"]'));
async function shot(name, selector) {
  if (selector) await loc(selector).evaluate((el) => el.scrollIntoView({ block: "center" }));
  else await p.evaluate(() => scrollTo(0, 0));
  await p.waitForTimeout(220);
  const snap = await p.evaluate(() => ({
    width: [document.documentElement.scrollWidth, innerWidth],
    url: location.search,
    panels: [...document.querySelectorAll(".fi-pane")].map((n) => ({ ...n.dataset })),
    titles: [...document.querySelectorAll(".fi55 h1,.fi55 h3,.qt-status")].map((n) => n.innerText),
  }));
  const hash = createHash("sha256").update(JSON.stringify(snap)).digest("hex");
  await p.screenshot({ path: dir + name + ".png" });
  data.screens.push({ name, ...snap, hash, elapsed: Date.now() - start });
  save();
  console.log(name, snap.width, hash.slice(0, 10));
  assert(snap.width[0] <= snap.width[1] + 1, name + " overflow");
}
const cursor = () => p.locator(".fi-pane").evaluateAll((a) => a.map((n) => Number(n.dataset.cursor)));
const range = () => p.locator(".fi-pane").evaluateAll((a) => a.map((n) => n.dataset.range));
async function check(label, fn) {
  try {
    await fn();
    data.checks.push({ label, pass: true });
  } catch (e) {
    console.error(label, e.message);
    data.checks.push({ label, pass: false, message: e.message });
    await p.screenshot({ path: dir + "failure-" + label + ".png" });
  }
  save();
}
try {
  await check("linked", async () => {
    await go("", " .fi-brief a");
    await shot("01-home", ".fi-brief");
    await act("open-brief", loc(".fi-brief a"));
    await loc(".fi-pane.main").waitFor();
    await shot("02-company");
    const main = field("Price chart");
    const u = p.url(),
      writes = data.writes.length;
    const t = await cursor();
    await main.hover({ position: { x: 122, y: 52 } });
    await p.waitForTimeout(190);
    const h = await cursor();
    assert(h[0] === h[1] && h[0] < t[0]);
    assert.equal(p.url(), u);
    assert.equal(data.writes.length, writes);
    data.hover = { t, h, writes: data.writes.length - writes };
    await shot("03-hover", ".fi-stage");
    await main.press("ArrowLeft");
    const k = await cursor();
    assert.equal(k[0], h[0] - 3600);
    await act("Lock");
    await main.press("ArrowLeft");
    assert.deepEqual(await cursor(), [k[0] - 3600, k[1]]);
    await shot("04-locked", ".fi-peer");
    await act("Unlock");
    await act("Group A");
    await main.press("ArrowLeft");
    const g = await cursor();
    assert.notEqual(g[0], g[1]);
    await act("Group B");
    await act("Unpin");
    await act("3D");
    const before = await range();
    assert.equal(before[0], before[1]);
    await act("Pan left");
    assert.notEqual((await range())[0], before[0]);
    await act("Undo range");
    assert.deepEqual(await range(), before);
    await act("Use viewport");
    await field("Brush start").press("ArrowRight");
    await shot("05-brush", ".fi-brush");
    await act("Zoom to brush");
    const r = await range();
    assert.notDeepEqual(r, before);
    await act("Volume");
    await act("Solo SMA 20");
    await shot("06-solo", ".fi-head");
    await act("Reset legend");
    assert.deepEqual(await range(), r);
    await act("Reset range");
    await act("Swap side panels");
    await act("Save layout");
    await p.reload();
    await loc(".fi-grid[data-reverse=true]").waitFor();
    await act("Swap side panels");
    await act("Restore");
    await loc(".fi-grid[data-reverse=true]").waitFor();
    await shot("07-layout");
  });
  await check("filing", async () => {
    await go(lens);
    await act("restated", loc(".fi-kpi"));
    await loc(".fi-source").waitFor();
    await shot("08-filing", ".fi-source");
    const path = p.url();
    await act("Related exposures →");
    await shot("09-network", ".fi-edge");
    await act("related", loc(".fi-edge button"));
    await p.goBack();
    await loc(".fi-edge").waitFor();
    await p.goBack();
    await loc(".fi-source").waitFor();
    assert.equal(p.url(), path);
    await p.goForward();
    await loc(".fi-edge").waitFor();
    await go(lens);
    await act("event", loc(".fi-events button"));
    await loc(".fi-source").waitFor();
    await shot("10-marker", ".fi-source");
    await act("Revisions");
    await field("Document type").selectOption("Filing");
    await shot("11-revision", ".fi-detail");
    await go(lens);
    await field("Search intelligence").fill("AUR");
    assert.equal(await p.locator(".fi-symbol").count(), 2);
    await shot("12-collision");
    await field("Search intelligence").fill("unlisted-xyz");
    await shot("13-empty");
    await go(lens);
    await asset("tide");
    await act("other-company", loc(".fi-kpi"));
    await shot("14-tide", ".fi-source");
  });
  await check("types", async () => {
    await go(lens);
    for (const id of ["tide-adr", "fund", "fx", "oil", "front", "btc"]) {
      await asset(id);
      await shot("15-" + id);
    }
    await tab("Study");
    await field("Study window").selectOption("50");
    await shot("16-study");
    await act("Open hourly", loc(".fi-detail .fi-go"));
    await loc(".qt-plot[data-ready=true]").waitFor();
    await shot("17-hourly");
  });
  await check("portfolio", async () => {
    await go("&desk=Portfolio", '.fi-go[href*="Portfolio"]');
    await act("FX", loc('.fi-go[href*="Portfolio"]'));
    await act("Load SIM holdings");
    await shot("18-exposure");
    await act("position", p.locator(".fi-book button").nth(2));
    await tab("News");
    await act("document", loc(".fi-doc"));
    await tab("Study");
    await act("Save observation →");
    await field("Observation").fill("Check currency translation at the filing date");
    await act("Save to view");
    await shot("19-note", ".fi-edge");
    await act("Delete");
    await act("Clear demo");
    await shot("20-cleared");
  });
  await check("world", async () => {
    await go("&desk=World", "button.line[aria-pressed]");
    const event = p
      .locator("button.line[aria-pressed]")
      .filter({ hasText: /Offshore supply interruption|Terminal throughput review/ })
      .first();
    await act("supply", event);
    await shot("21-world");
    await act("World source", loc('.fi-go[href*="lens=oil"]'));
    await loc(".fi-source").waitFor();
    await shot("22-event", ".fi-source");
    await tab("Network");
    await shot("23-hypothesis", ".fi-edge");
  });
  for (const width of [1920, 768, 390, 360])
    await check("responsive" + width, async () => {
      await p.setViewportSize({ width, height: width > 1000 ? 1080 : 844 });
      await go(lens);
      await field("Price chart").tap();
      await shot("24-chart-" + width);
      if (width < 1000) await act("Info");
      await act("kpi", loc(".fi-kpi"));
      await shot("25-source-" + width, ".fi-source");
      await p.reload();
      await loc(".fi-source").waitFor();
      if (width < 1000) {
        await act("List");
        await shot("26-list-" + width);
        await asset("front");
        await shot("27-future-" + width);
      }
    });
  await p.setViewportSize({ width: 1440, height: 960 });
  await check("blocked", async () => {
    await go(lens + "&source=missing");
    await loc(".fi55 [role=alert]").waitFor();
    await shot("28-denied");
    await go("&desk=Markets&lens=invalid", "a[href*='lens=aur-us']");
    await shot("29-invalid");
  });
  await check("module", async () => {
    // The fixture guest shares a 90 request/minute quota across desks.
    await p.waitForTimeout(61000);
    await go("&research=4&engine=41", ".qt-plot[data-ready=true]");
    await act("4.1 module");
    await field("History").selectOption("60000");
    await act("Validate");
    await btn("Publish").waitFor();
    await shot("30-module");
    await act("Publish");
    await act("Activate SIM");
    await act("Run replay");
    await p.locator(".qt-status").filter({ hasText: "complete" }).waitFor({ timeout: 185000 });
    assert.equal(data.runs.at(-1)?.offset, 60000);
    await shot("31-replay");
    const nav = (label) =>
      act(label, p.locator("header nav").getByRole("button", { name: label, exact: true }));
    await nav("Markets");
    const plot = loc(".qt-plot[data-ready=true] canvas");
    await plot.waitFor();
    await shot("32-history", ".qt-plot");
    const box = await plot.boundingBox();
    data.box = box;
    for (let i = 0; i < 40; i++) {
      const t = performance.now();
      await p.mouse.move(box.x + (box.width * (i + 1)) / 43, box.y + box.height * 0.42);
      const mem = await p.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r(performance.memory?.usedJSHeapSize))),
          ),
      );
      data.timings.push({ ms: performance.now() - t, mem });
    }
    const sorted = data.timings.map((x) => x.ms).sort((a, b) => a - b);
    data.percentiles = [0.5, 0.95, 0.99].map((q) => sorted[Math.ceil(sorted.length * q) - 1]);
    await nav("Lab");
    await shot("33-lab");
  });
  assert(!data.errors.length && data.checks.every((x) => x.pass));
  data.status = "PASS";
} finally {
  save();
  await b.close();
}
