import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const out = fileURLToPath(new URL("../../../review_workspace/next52/after/", import.meta.url));
fs.mkdirSync(out, { recursive: true });
const mobile = process.argv.includes("--mobile"),
  simple = process.argv.includes("--simple");
const tag = (simple ? "Simple" : "ICT") + (mobile ? "390" : "1440");
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
const ctx = await browser.newContext({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  hasTouch: mobile,
  reducedMotion: "reduce",
});
const p = await ctx.newPage(),
  logs = [],
  errors = [];
const start = Date.now();
p.setDefaultTimeout(24000);
p.on("pageerror", (e) => {
  errors.push(e.message);
  console.log(e.message);
});
p.on("response", async (r) => {
  if (!r.url().endsWith("/api/radar")) return;
  const { action } = r.request().postDataJSON();
  const v = await r.json().catch(() => ({}));
  if (!r.ok()) console.log(action, r.status(), v.code);
  logs.push({
    action,
    status: r.status(),
    at: Date.now() - start,
    version: v.hash || v.version?.hash,
    dataset: v.dataset,
    trace: v.trace_hash,
    metrics: v.result?.metrics,
    ledger: v.result?.ledger?.slice(0, 2),
    model: v.model,
    citations: v.citations?.length,
  });
});
const btn = (n) => p.getByRole("button", { name: n, exact: true }).first();
const hit = async (b) => (mobile ? b.tap() : b.click()),
  click = (n) => hit(btn(n)),
  wait = () => p.waitForTimeout(220);
async function ready() {
  await p.locator("main").waitFor();
  await wait();
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 25000 });
  await wait();
}
async function nav(n) {
  await hit(p.locator('header [data-view="' + n + '"]'));
  await p.waitForSelector('[data-desk="' + n + '"] main');
  await ready();
}
async function shot(n) {
  console.log(tag, n);
  await wait();
  await p.screenshot({ path: out + tag + n + ".png" });
  if (await p.evaluate(() => document.body.scrollHeight > innerHeight + 40))
    await p.screenshot({ path: out + tag + n + "-full.png", fullPage: true });
}
async function field(label, text) {
  await p.getByLabel(label, { exact: true }).fill(text);
}
let ok = false;
try {
  await p.goto("http://127.0.0.1:3482/orbit?mode=fixture");
  await ready();
  if (!simple) await p.getByText("ICT GOLD · SIM", { exact: true }).waitFor();
  await nav("Profile");
  for (const [k, v] of [
    ["goal", "Compare closed bars"],
    ["method", "Structure"],
    ["risk", "No leverage"],
  ])
    await field(k, v);
  await click("BTCUSDT");
  await click("ETHUSDT");
  await click("Save profile");
  await ready();
  await nav("Portfolio");
  await p.locator(".holdings53 summary").click();
  await field("Holdings CSV", "symbol,quantity,cost,acquired\nBTCUSDT,0.02,60000,\nETHUSDT,1,,");
  await click("Preview CSV");
  await ready();
  await shot("Preview");
  await click("Confirm local save");
  await ready();
  await p.locator(".curve").waitFor();
  await shot("Book");
  await nav("Studio");
  if (!simple) await click("ICT-MTF · 3.1");
  await hit(p.locator(simple ? "[data-node=trend]" : "[data-node=choch]"));
  if (simple) await p.getByLabel("Period").fill("7");
  else {
    await p
      .getByLabel(/cooldown/i)
      .first()
      .fill("10");
  }
  await shot("Edit");
  if (mobile) await click("Close inspector");
  await p
    .getByText(/Saved · r/)
    .first()
    .waitFor();
  await ready();
  await p.reload();
  await ready();
  await p
    .getByText(/Saved · r/)
    .first()
    .waitFor();
  await shot("Restored");
  await click("Graph");
  await shot("Graph");
  await click("Tree");
  await click("Validate v1");
  await ready();
  await click("Publish v1");
  await ready();
  await field("After", "2026-06-15T16:00");
  await click("Activate observation");
  await ready();
  await click("Scan observations");
  await ready();
  await shot("Scan");
  await nav("Home");
  await shot("Priority");
  await click("Evidence");
  await ready();
  const proof = p.locator("[data-proof]").first();
  await proof.waitFor();
  const t = await proof.getAttribute("data-proof");
  if (!simple) {
    assert.equal(Date.parse(t) / 1000, 1781555400);
    await p.locator("[data-witness]").first().waitFor();
  }
  await shot("Evidence");
  await click("Chart");
  await ready();
  await p.locator(".plot[data-ready=true]").first().waitFor();
  assert.equal(await proof.getAttribute("data-proof"), t);
  if (!simple)
    await p
      .getByText(/Evidence timeline/)
      .first()
      .waitFor();
  await shot("Linked");
  if (!simple) {
    const moment = new URL(p.url()).searchParams.get("asOf");
    await hit(p.locator("[data-witness]").filter({ hasText: "confirm" }).first());
    await ready();
    assert.ok(Number(new URL(p.url()).searchParams.get("asOf")) < Number(moment));
    await shot("Past");
    await p.goBack();
    await ready();
    await proof.waitFor();
  }
  await nav("Lab");
  if (!simple) {
    await click("Extend to SIM end ↗");
    await ready();
  }
  await shot("Policy");
  await click("Run experiment");
  await ready();
  await p.locator(".curve").waitFor();
  await shot("Result");
  if (mobile) await click("Trades");
  await shot("Trades");
  if (!simple) {
    const first = logs.find((a) => a.action === "simulate" && a.metrics);
    assert.equal(first.metrics.trades, 1);
    assert.equal(first.ledger[0].trace_hash, logs.find((a) => a.action === "trace").trace);
    await nav("Markets");
    await proof.waitFor();
    await click("Revisions");
    await field("Ticks", "8400001");
    await click("Compare revision");
    await ready();
    await p.getByText("Lineage", { exact: true }).waitFor();
    await shot("Revision");
    await nav("Lab");
    await click("Run experiment");
    await ready();
    await p.locator(".curve").waitFor();
    if (mobile) await click("Compare");
    await p.getByLabel("Compare run").selectOption({ index: 1 });
    await shot("Compare");
  }
  await click("Save note");
  await ready();
  await field("Note", "Closed bars · SIM evidence");
  await click("Save research");
  await ready();
  await shot("Memory");
  await nav("Copilot");
  if (!simple) await p.getByLabel("Portfolio context").selectOption({ index: 1 });
  await click("Explain selection");
  await ready();
  await p.locator(".duo button.line").first().click();
  await p.locator("[data-citation]").waitFor();
  await shot("Citation");
  assert.equal(logs.find((v) => v.action === "explain")?.model, "BLOCKED_MODEL_ACCESS");
  await nav("Portfolio");
  await p.locator(".holdings53 summary").click();
  p.once("dialog", (dlg) => dlg.accept());
  await click("Delete holdings");
  await ready();
  assert.equal(await btn("Delete holdings").count(), 0);
  assert.deepEqual(errors, []);
  ok = true;
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(0, 720));
  await shot("Error");
  throw e;
} finally {
  fs.writeFileSync(
    out + tag + ".json",
    JSON.stringify({ browser: browser.version(), status: ok ? "PASS" : "FAIL", errors, logs }, null, 2),
  );
  await browser.close();
}
