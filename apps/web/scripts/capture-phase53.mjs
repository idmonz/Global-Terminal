import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../../../review_workspace/phase53_visual/", import.meta.url));
fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
p.setDefaultTimeout(26000);
const report = { browser: browser.version(), requests: [], screens: [], runs: [], restored: [], errors: [] };
p.on("pageerror", (e) => report.errors.push(e.message));
p.on("response", async (response) => {
  if (!response.url().endsWith("/api/radar")) return;
  const req = response.request().postDataJSON();
  if (req.action !== "history53") return;
  try {
    const data = await response.json();
    report.requests.push({
      op: req.op,
      code: response.status(),
      bytes: (await response.body()).length,
      done: data.done,
      coverage: data.coverage,
      source: data.source,
      elapsed: response.request().timing().responseEnd,
    });
    if (data.done === 60000)
      (req.op === "advance" ? report.runs : report.restored).push({
        hash: data.trace,
        source: data.source,
        segments: data.segments,
        metrics: data.metrics,
        policy: data.policy,
        ledger: data.ledger_hash,
        funnel: data.funnel,
      });
  } catch {}
});
const click = async (name) => p.getByRole("button", { name, exact: true }).first().click();
async function shot(name) {
  await p.locator('.plot[data-ready="true"]').first().waitFor();
  await p.waitForTimeout(240);
  const result = await p.evaluate(() => ({
    width: innerWidth,
    content: document.documentElement.scrollWidth,
    visible: [...document.querySelectorAll(".plot canvas")].some(
      (c) =>
        c.width > 80 &&
        c.height > 80 &&
        c
          .getContext("2d")
          ?.getImageData(0, 0, c.width, c.height)
          .data.some((x) => x > 0),
    ),
  }));
  report.screens.push({ name, ...result });
  await p.screenshot({ path: dir + name + ".png", fullPage: true });
  assert(result.visible && result.content <= result.width + 1);
}
const complete = async () => {
  await Promise.race([
    p
      .getByText(/matches · .*unknown/)
      .first()
      .waitFor({ timeout: 310000 }),
    p
      .locator(".h53 [role=alert]")
      .waitFor({ timeout: 310000 })
      .then(async () => {
        throw Error(await p.locator(".h53 [role=alert]").innerText());
      }),
  ]);
};
try {
  await p.goto("http://127.0.0.1:3482/orbit?mode=fixture");
  await click("60k ↗");
  await shot("LongStudio");
  for (const symbol of ["ETHUSDT", "SOLUSDT", "BTCUSDT"]) {
    await p.getByLabel("Study symbol").selectOption(symbol);
    for (const tf of ["1d", "4h", "1h", "15m"]) {
      await click(tf);
      await p.locator(".plot[data-ready=true]").first().waitFor();
      await p
        .getByText(new RegExp("bars · " + tf + " ·"))
        .first()
        .waitFor();
    }
    await shot(symbol);
  }
  await click("Validate & publish");
  await click("Activate research");
  await click("Run 60k");
  await p.locator('progress[value="2000"]').waitFor({ timeout: 35000 });
  const t = Date.now();
  await click("Cancel");
  await p.getByText(/Cancelled/).waitFor();
  report.cancelMs = Date.now() - t;
  await p.waitForTimeout(1900);
  await click("Run 60k");
  await p.getByText(/Cancelled/).waitFor({ state: "hidden" });
  await complete();
  await shot("LongRadar");
  await p.locator(".events53 button").filter({ hasText: "FVG" }).first().click();
  await p.getByLabel("Compare symbol").selectOption("ETHUSDT");
  await p.locator(".plot[data-ready=true]").nth(1).waitFor();
  await shot("LongMarkets");
  await click("1h");
  await p.getByText(/bars · 1h ·/).first().waitFor();
  await p.locator(".plot[data-ready=true]").nth(1).waitFor();
  const cursor = await p.getByLabel("History close").inputValue();
  await p.reload();
  await p.getByText(/bars · 1h ·/).first().waitFor();
  await p.locator(".plot[data-ready=true]").nth(1).waitFor();
  assert.equal(await p.getByLabel("History close").inputValue(), cursor);
  assert.equal(await p.getByLabel("Compare symbol").inputValue(), "ETHUSDT");
  await shot("ReopenedSplit");
  await click("15m");
  await p.getByLabel("Compare symbol").selectOption("");
  await click("Memory");
  await p.getByLabel("Research note").fill("Inspect the selected FVG · SIM");
  await click("Save evidence");
  await p.locator("button.line").filter({ hasText: "Inspect the selected" }).first().click();
  await p
    .getByText(/Evidence Summary/)
    .first()
    .waitFor();
  await shot("LongCopilot");
  await p.reload();
  await shot("Restored");
  await p.locator(".proof53").waitFor();
  await click("Lab");
  await shot("LongLab");
  await click("Create branch");
  await p
    .locator(".strip53")
    .getByText(/Revision/)
    .waitFor();
  await click("Run 60k");
  await complete();
  await shot("RevisedLab");
  await p.setViewportSize({ width: 390, height: 844 });
  for (const tab of ["Studio", "Radar", "Markets", "Lab", "Memory"]) {
    await click(tab);
    await shot("Mobile" + tab);
  }
  assert.equal(report.runs.length, 2);
  assert.ok(report.restored.length >= 3);
  for (const restored of report.restored) assert.deepEqual(restored, report.runs[0]);
  assert.notEqual(report.runs[0].source, report.runs[1].source);
  assert.equal(report.runs[0].metrics.bars, 60000);
  assert.equal(report.runs[0].funnel.UNKNOWN, 959);
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  report.errors.push(String(e));
  console.error(
    String(e),
    await p
      .locator("body")
      .innerText()
      .then((s) => s.slice(0, 600)),
    report.requests.slice(-2),
  );
  await p.screenshot({ path: dir + "Interrupted.png", fullPage: true });
  process.exitCode = 1;
} finally {
  fs.writeFileSync(dir + "summary.json", JSON.stringify(report, null, 2));
  console.log(report.status, report.screens.length, report.requests.length);
  await browser.close();
}
