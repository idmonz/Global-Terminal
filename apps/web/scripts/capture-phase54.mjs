// Local QA guest only. Launch scripts.radar52_qa --ict and a GT_RADAR_QA=isolated-52 build on 3482.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const dir = fileURLToPath(new URL("../../../review_workspace/phase54_visual/", import.meta.url));
fs.mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ channel: "chrome" });
const out = { browser: b.version(), screens: [], runs: [], errors: [], checks: [] };
const save = () => fs.writeFileSync(dir + "summary.json", JSON.stringify(out, null, 2));
let p, last;
async function open() {
  await p?.close();
  p = await b.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: "reduce" });
  p.setDefaultTimeout(20000);
  p.on("pageerror", (e) => out.errors.push(e.message));
  p.on("response", async (r) => {
    if (r.request().method() !== "POST") return;
    const req = r.request().postDataJSON();
    if (req.action !== "quant54") return;
    if (!r.ok()) {
      console.info(req.op, r.status(), (await r.text()).slice(0, 140));
      return;
    }
    if (req.op === "advance") {
      const d = await r.json();
      if (d.status === "complete") {
        last = d;
        out.runs.push(d);
        console.log(d.symbol, d.title, d.metrics.trades, d.metrics.ledger);
        save();
      }
    }
  });
  await p.goto("http://127.0.0.1:3482/orbit?mode=fixture&research=4");
  await ready();
}
const field = (x) => p.getByLabel(x, { exact: true });
const btn = (x) => p.getByRole("button", { name: x, exact: true }).first();
const click = (x) => btn(x).click();
const nav = (x) => p.locator("header nav").getByRole("button", { name: x, exact: true }).click();
const ready = () => p.locator(".qt-plot[data-ready=true] canvas").first().waitFor();
const idle = () => p.locator('input[aria-label="Strategy title"]:enabled').waitFor();
const shot = async (name, sel) => {
  if (sel)
    await p
      .locator(sel)
      .first()
      .evaluate((e) => e.scrollIntoView({ block: "start" }));
  else await p.evaluate(() => window.scrollTo(0, 0));
  await p.waitForTimeout(320);
  const width = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  const state = await p.locator(".qt-status").innerText();
  if (await p.locator(".qt-plot canvas").first().isVisible()) {
    const dims = await p
      .locator(".qt-plot")
      .evaluate((el) => [
        el.clientWidth,
        el.querySelector("canvas").clientWidth,
        el.querySelector("canvas").closest("td").clientWidth,
      ]);
    assert.ok(dims[1] > dims[0] * 0.6 && Math.abs(dims[1] - dims[2]) < 2, "plot clipped " + dims);
  }
  await p.screenshot({ path: dir + name + ".png" });
  out.screens.push({ name, width, state });
  save();
  assert.ok(width[0] <= width[1] + 1, name + " overflow " + width);
};
async function run(label, pause = false) {
  last = null;
  await idle();
  await click("Publish");
  await click("Activate SIM");
  await click("Run replay");
  if (pause) {
    await click("Pause");
    await p.locator(".qt-status").filter({ hasText: "paused" }).waitFor();
    await idle();
    await shot(label + "-paused");
    await p.reload();
    await p.locator(".qt-status").filter({ hasText: "paused" }).waitFor();
    await ready();
    await click("Resume");
  }
  await p.locator(".qt-status").filter({ hasText: "complete" }).waitFor({ timeout: 125000 });
  await idle();
  await ready();
  assert.ok(last?.metrics.trades > 0, label);
}
async function tour(label) {
  await nav("Radar");
  await shot(label + "-radar");
  const event = p.locator(".qt-events button").first();
  await event.click();
  await idle();
  await ready();
  await shot(label + "-market", ".qt-stage");
  const anchor = new URL(p.url()).searchParams.get("at");
  assert.ok(anchor);
  await nav("Lab");
  await shot(label + "-lab");
  assert.ok((await p.locator(".qt-ledger button").count()) > 0);
  await nav("Memory");
  await field("Research note").fill(label + " / synthetic observation");
  await click("Save evidence");
  await idle();
  await shot(label + "-memory");
  await p.locator(".qt-note").filter({ hasText: label }).first().click();
  await idle();
  await p.locator("header nav [aria-current=page]").filter({ hasText: "Copilot" }).waitFor();
  assert.equal(new URL(p.url()).searchParams.get("at"), anchor);
  out.checks.push({ label, anchor, job: last.key, source: last.source, version: last.version });
  await shot(label + "-citation");
}
async function rule(name, value) {
  await p
    .locator(".qt-flow button")
    .filter({ has: p.locator("b", { hasText: new RegExp("^" + name + "$") }) })
    .first()
    .click();
  await field("Rule expression").fill(value);
}
try {
  await open();
  for (const [label, key, expr, entry, exit] of [
    ["Pulse", "pulse", "rsi(ema(close,3),7)", "cross_up(pulse,40)", "pulse > 60"],
    ["Histogram", "spread", "macd(ema(close,3),5,13,4).hist", "cross_up(spread,0)", "spread < 0"],
    ["Anchor", "bias1", "align(h4(ema(close,10)))", "cross_up(close,bias1)", "close < bias1"],
  ]) {
    if (label !== "Pulse") await open();
    await click("Blank");
    await field("Strategy title").fill(label);
    if (label === "Pulse") {
      await shot("blank");
      await rule("entry", "lag(close,-1)>close");
      await rule("exit", "close<open");
      await click("Validate");
      await p.locator(".qt-error").waitFor();
      await shot("blocked-lag");
    }
    await field("Series name").fill(key);
    await field("Indicator formula").fill(expr);
    await click("Add series");
    await rule("entry", entry);
    await rule("exit", exit);
    await click("Validate");
    await idle();
    await ready();
    const state = await p.locator(".qt-status").innerText();
    await shot(label + "-author");
    await click("Graph");
    await shot(label + "-graph");
    await click("JSON");
    const download = p.waitForEvent("download");
    await click("Export JSON");
    const raw = fs.readFileSync(await (await download).path(), "utf8");
    assert.equal(JSON.parse(raw).formulas.entry, entry);
    await field("Strategy JSON").fill(raw);
    await click("Validate import");
    await idle();
    assert.equal(await p.locator(".qt-status").innerText(), state);
    await run(label);
    await tour(label);
  }
  for (const symbol of ["BTCUSDT", "ETHUSDT", "SOLUSDT"]) {
    await open();
    await field("Symbol").selectOption(symbol);
    await field("History").selectOption("60000");
    await click("Validate");
    await run(symbol, symbol === "BTCUSDT");
    assert.equal(last.offset, 60000);
    await tour(symbol);
  }
  for (const title of [
    "MACD strength",
    "RSI recovery",
    "Band reversion",
    "Channel breakout",
    "Volume pullback",
    "Momentum vote",
    "Multi-frame",
  ]) {
    await open();
    await field("Template").selectOption({ label: title });
    await idle();
    await run(title);
    await nav("Lab");
    await shot("preset-" + title.replaceAll(" ", "-"));
  }
  await open();
  await nav("Radar");
  await shot("empty-research");
  await click("Blank");
  await field("Strategy title").fill("Negative control");
  await rule("entry", "close < 0");
  await rule("exit", "close > 0");
  await click("Validate");
  await idle();
  await click("Publish");
  await click("Activate SIM");
  await click("Run replay");
  await p.locator(".qt-status").filter({ hasText: "complete" }).waitFor();
  await idle();
  assert.equal(last.metrics.trades, 0);
  await nav("Lab");
  await shot("zero-match");
  const negative = last.key;
  await field("Template").selectOption({ label: "EMA crossover" });
  await idle();
  await run("repeat");
  await nav("Lab");
  await field("Compare run").selectOption(negative);
  await p.locator(".qt-diff").waitFor();
  await shot("diff", ".qt-diff");
  await nav("Portfolio");
  await shot("sim-positions");
  await nav("Home");
  await shot("home");
  await open();
  await p.evaluate(() => localStorage.setItem("orbit.ko", "1"));
  await p.reload();
  await ready();
  await shot("ko");
  await open();
  for (const width of [360, 390, 768, 1024, 1440, 1920]) {
    await p.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
    await nav("Studio");
    await field("Rule expression").focus();
    await shot("focus-" + width);
    await nav("Markets");
    await ready();
    await shot("markets-" + width);
  }
  assert.deepEqual(out.errors, []);
  out.status = "PASS";
} catch (e) {
  out.status = "FAIL";
  out.failure = e.message;
  console.error((await p.locator("body").innerText()).slice(0, 600));
  await p.screenshot({ path: dir + "failure.png" });
  throw e;
} finally {
  save();
  await b.close();
}
