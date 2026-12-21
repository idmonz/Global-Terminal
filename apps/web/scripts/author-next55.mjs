// Local QA guest only. Launch scripts.radar52_qa --ict and a GT_RADAR_QA=isolated-52 build on 3482.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const dir = fileURLToPath(new URL("../../../review_workspace/phase55_author/", import.meta.url));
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
  await p.goto("http://127.0.0.1:3482/orbit?mode=fixture&research=4&engine=41");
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
async function rule(name, value) {
  await p
    .locator(".qt-flow button")
    .filter({ has: p.locator("b", { hasText: new RegExp("^" + name + "$") }) })
    .first()
    .click();
  await field("Rule expression").fill(value);
}
try {
  out.specs = [];
  for (const [label, expr, entry, exit] of [
    ["Trend", "ema(close,10)", "close>line1 and dmi(14).adx>20", "close<line1"],
    ["MACD", "macd(close,12,26,9).hist", "cross_up(line1,0)", "line1<0"],
    ["Reversion", "rsi(close,14)", "cross_up(line1,30)", "line1>60"],
    ["Volatility", "bb(close,20,2).upper", "close>line1", "close<sma(close,20)"],
    ["Channel", "channel(20).upper", "close>line1", "close<channel(20).lower"],
    ["Participation", "vwap()", "close>line1 and rvol(10)>1", "close<line1"],
    ["Relative", "close/eth_close()", "cross_up(line1,ema(line1,10))", "line1<sma(line1,10)"],
    ["Regime", "align(h1(ema(close,8)))", "close>line1 and rsi(close,8)>50", "close<line1"],
    [
      "Weighted",
      "score(close>open,1,close>sma(close,10),3,volume>0,1,rsi(close,10)>50,2)",
      "line1>5",
      "line1<4",
    ],
  ]) {
    await open();
    await click("Blank");
    if (await btn("Copy to 4.1").isVisible()) await click("Copy to 4.1");
    await field("Strategy title").fill(label);
    await field("Series name").fill("line1");
    await field("Indicator formula").fill(expr);
    await click("Add series");
    await rule("entry", entry);
    await rule("exit", exit);
    await click("Validate");
    await idle();
    if (await p.locator(".qt-error").isVisible())
      throw Error(label + " " + (await p.locator(".qt-error").innerText()));
    await ready();
    await shot(label + "-blank");
    await click("JSON");
    const download = p.waitForEvent("download");
    await click("Export JSON");
    const spec = JSON.parse(fs.readFileSync(await (await download).path(), "utf8"));
    assert.equal(spec.formulas.entry, entry);
    assert.equal(spec.schema, "4.1.0");
    out.specs.push(spec);
    await run(label);
    await nav("Lab");
    await shot(label + "-ledger");
    assert.equal(last.offset, 1440);
  }
  assert(!out.errors.length);
  out.status = "PASS";
} finally {
  save();
  await b.close();
}
