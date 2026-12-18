import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const out = path.join(root, process.env.GT_UX05==="yes"?"review_workspace/next52/after":"review_workspace/next51/after");
fs.mkdirSync(out, { recursive: true });
const url = process.env.GT_UX05==="yes"?"http://127.0.0.1:3483/orbit?mode=fixture":"http://127.0.0.1:3475/orbit?mode=fixture",
  api = "http://127.0.0.1:8000/api/account/radar";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gt-c3-qa-"));
let proc;
async function stop() {
  if (proc && proc.exitCode === null) {
    const done = once(proc, "exit");
    proc.stdin.end("stop\n");
    await done;
  }
}
async function start() {
  await stop();
  if (await fetch(api).catch(() => null)) throw Error("QA port occupied");
  proc = spawn("python", ["-m", "scripts.radar_qa", tmp], {
    cwd: root,
    windowsHide: true,
    stdio: ["pipe", "inherit", "inherit"],
  });
  for (let i = 0; i < 130; i++) {
    await delay(200);
    if ((await fetch(api).catch(() => null))?.status === 405) return;
  }
  throw Error("QA API startup failed");
}
const b = await chromium.launch({ channel: "chrome", args: ["--enable-precise-memory-info"] });
const report = {
  browser: b.version(),
  platform: process.platform,
  time: new Date(),
  mode: "synthetic loopback · automated Chrome",
  errors: [],
  screens: {},
  tasks: [],
  perf: [],
};
const context = await b.newContext({
  viewport: { width: 1440, height: 900 },
  locale: "en-US",
  reducedMotion: "reduce",
});
const p = await context.newPage();
p.setDefaultTimeout(8000);
p.on("pageerror", (e) => {
  console.log("pageerror", e.message);
  report.errors.push(e.message);
});
p.on("response", async (r) => {
  if (r.url().endsWith("/api/radar") && r.status() >= 400)
    console.log("api", r.status(), await r.text().catch(() => ""));
});
await p.addInitScript(() => {
  window.qaMetrics = { lcp: 0, cls: 0, interactions: [], clicks: 0 };
  const m = window.qaMetrics;
  new PerformanceObserver((x) => (m.lcp = x.getEntries().at(-1).startTime)).observe({
    type: "largest-contentful-paint",
    buffered: true,
  });
  new PerformanceObserver((x) =>
    x.getEntries().forEach((v) => {
      if (!v.hadRecentInput) m.cls += v.value;
    }),
  ).observe({ type: "layout-shift", buffered: true });
  addEventListener(
    "click",
    () => {
      m.clicks++;
      let t = performance.now();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => m.interactions.push(performance.now() - t)),
      );
    },
    true,
  );
});
const B = (name) => p.getByRole("button", { name, exact: true }).first(),
  click = (name) => B(name).click(),
  nav = async (v) => {
    await p.locator('header [data-view="' + v + '"]').click();
    await p.waitForSelector('[data-desk="' + v + '"] main');
  },
  resize = (width) => p.setViewportSize({ width, height: width < 700 ? 844 : 900 });
async function ready() {
  await p.locator(".nx main").waitFor({ timeout: 18000 });
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 24000 });
  await delay(220);
}
async function snap(name, full = false) {
  await delay(260);
  if (process.env.QA_PART === "mobile") name = "Mobile-" + name;
  console.log(name);
  await p.screenshot({ path: path.join(out, name + ".png"), fullPage: full });
  report.screens[name] = await p.evaluate(() => {
    const bounds = (sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r && [r.width, r.height, r.y];
    };
    return {
      view: [innerWidth, innerHeight],
      scroll: document.documentElement.scrollWidth,
      screen: bounds("main"),
      chart: bounds(".charts"),
      globe: bounds(".geo canvas"),
      first: document.body.innerText.slice(0, 230),
    };
  });
}
async function action(label, fn) {
  const a = await p.evaluate(() => window.qaMetrics.clicks),
    start = Date.now();
  await fn();
  await ready();
  report.tasks.push({
    label,
    ms: Date.now() - start,
    clicks: (await p.evaluate(() => window.qaMetrics.clicks)) - a,
  });
}
try {
  await start();
  await p.goto(url);
  await ready();
  if (process.env.QA_PART !== "screens") {
    if (process.env.QA_PART === "mobile") await resize(390);
    await action("profile to published and activated", async () => {
      await nav("Profile");
      await p.getByLabel("goal").fill("Multi-frame momentum");
      await p.getByLabel("method").fill("Trend");
      await p.getByLabel("risk").fill("No leverage");
      await click("BTCUSDT");
      await click("ETHUSDT");
      await snap("Profile");
      await click("Save profile");
      await ready();
      await click("Build a strategy");
      await p.locator("[data-node=trend]").click();
      await p.getByLabel("Period").fill("7");
      await click("Duplicate");
      await click("Up");
      await click("Undo");
      await click("Redo");
      await click("Delete");
      await snap("Builder", true);
      await click("Validate v1");
      await click("Publish v1");
      await ready();
      await snap("Published", true);
      await click("Activate observation");
    });
    await click("Scan observations");
    await ready();
    await snap("Scanned");
    await nav("Home");
    await snap("Priorities");
    await action("attention reason", () => click("Evidence"));
    await p.locator("[data-proof]").first().waitFor();
    const moment = await p.locator("[data-proof]").first().getAttribute("data-proof");
    await snap("Evidence", true);
    await action("attention to chart", () => click("Chart"));
    await p.locator(".plot[data-ready=true]").waitFor();
    assert.equal(await p.locator("[data-proof]").first().getAttribute("data-proof"), moment);
    await snap("Linked");
    await p.reload();
    await ready();
    await p.locator("[data-proof]").first().waitFor();
    assert.equal(await p.locator("[data-proof]").first().getAttribute("data-proof"), moment);
    await snap("Reload");
    await nav("Lab");
    await click("Run experiment");
    await p.locator(".curve").waitFor();
    await snap("Experiment", true);
    await nav("Studio");
    await p.locator("[data-node=trend]").click();
    await p.getByLabel("Period").fill("9");
    await click("Validate v2");
    await click("Publish v2");
    await ready();
    await nav("Lab");
    await click("Run experiment");
    await p.locator(".curve").waitFor();
    await p.getByLabel("Compare run").selectOption({ index: 1 });
    await snap("Compare", true);
    await click("Save note");
    await p.getByLabel("Note", { exact: true }).fill("Compare short and long windows · 7 vs 9 · SIM");
    await click("Save research");
    await ready();
    await snap("ResearchNote");
    await nav("Copilot");
    await click("Explain selection");
    await ready();
    await snap("Explanation", true);
    await p.locator(".duo button.line").first().click();
    await p.locator("[data-citation]").waitFor();
    await snap("Citation");
    if (process.env.QA_PART !== "mobile") {
      await nav("Radar");
      await click("pause");
      await ready();
      await snap("Paused");
      await click("resume");
      await ready();
      await snap("Resumed");
      await click("Audit");
      await snap("Audit");
      await start();
      await p.reload();
      await ready();
      await p.locator("[data-activation]").first().waitFor();
      await snap("Restarted");
      await nav("Home");
      await click("Chart");
      await ready();
      await click("Revisions");
      await p.getByLabel("Ticks", { exact: true }).fill("7826907");
      await click("Compare revision");
      await ready();
      await p.locator("summary").filter({ hasText: "Lineage" }).waitFor();
      await snap("Revision", true);
      await nav("Lab");
      await click("Run experiment");
      await p.locator(".curve").waitFor();
      await snap("RevisedRun");
      await nav("World");
      await p.locator(".geo canvas[data-ready]").waitFor({ timeout: 16000 });
      await click("→ USO");
      await ready();
      assert.match(p.url(), /symbol=USO/);
      await snap("Related");
      await p.goBack();
      await p.waitForSelector(".geo canvas[data-ready]");
      await snap("ReturnWorld");
      await p.goForward();
      await p.waitForSelector(".plot[data-ready]");
      assert.match(p.url(), /symbol=USO/);
      await nav("Radar");
      await click("archive");
      await ready();
      await click("restart");
      await ready();
      await snap("NewEpoch");
      await nav("Home");
      await p.keyboard.press("Control+k");
      await p.getByLabel("Command").fill("SOLUSDT");
      await p.keyboard.press("Tab");
      await p.keyboard.press("Tab");
      await p.keyboard.press("Enter");
      await p.locator(".plot[data-ready]").waitFor();
      assert.match(p.url(), /SOLUSDT/);
      await snap("Keyboard");
      report.tasks.push(await p.evaluate(() => window.qaMetrics));
    }
  }
  if (process.env.QA_PART !== "journey" && process.env.QA_PART !== "mobile") {
    await context.clearCookies();
    async function axe(name) {
      if (!(await p.evaluate(() => !!window.axe)))
        await p.addScriptTag({ path: path.join(root, "apps/web/node_modules/axe-core/axe.min.js") });
      const v = await p.evaluate(async () => {
        const r = await window.axe.run({
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
        });
        return r.violations.map((x) => [
          x.id,
          x.impact,
          x.nodes.map((n) => n.target).slice(0, 8),
          x.nodes[0].failureSummary,
        ]);
      });
      report.screens[name].axe = v;
    }
    for (const width of [1440, 390, 360, 768, 1024, 1920]) {
      await resize(width);
      await p.goto(url);
      await ready();
      for (const view of ["Home", "Markets", "Studio", "Radar", "World", "Portfolio"]) {
        if (view !== "Home") await nav(view);
        if (view === "Markets") await p.locator(".plot[data-ready]").waitFor();
        if (view === "Portfolio") await p.locator(".curve").waitFor();
        if (view === "World")
          await p
            .locator(width >= 768 ? ".geo canvas[data-ready]" : ".pc-flat")
            .waitFor({ timeout: 18000 });
        await ready();
        if (width === 1440 && view === "World") await delay(650);
        const name = view + width;
        await snap(name);
        if (width === 1440 || width === 390) await axe(name);
        if (view === "Markets" && width === 1440) {
          await click("Split · 15m");
          await p.locator(".plot[data-ready]").nth(1).waitFor();
          await p.mouse.move(580, 320);
          await snap("Split");
          await click("Derivatives");
          await snap("RightsBlocked");
          if(process.env.GT_UX05==="yes"){
            await p.reload();
            await ready();
            await p.locator(".plot[data-ready]").nth(1).waitFor();
            assert.equal(await p.locator(".plot").count(),2);
            await click("Split · 15m");
            await p.locator(".plot").nth(1).waitFor({state:"detached"});
          }
        }
      }
      if (width === 390) {
        await nav("Home");
        await click("Theme");
        await click("한");
        await snap("KO-mobile-light");
        await nav("Studio");
        await snap("KO-studio-mobile", true);
        await click("Theme");
        await click("EN");
      }
    }
    await resize(1440);
    await nav("Home");
    await click("Theme");
    await click("한");
    for (const v of ["Home", "Markets", "Studio", "World", "Portfolio"]) {
      await nav(v);
      await ready();
      await delay(400);
      await snap("KO-" + v);
    }
    await click("Theme");
    await click("EN");
    await p.goto(url + "&desk=Markets&tf=1d&asOf=1780272900");
    await ready();
    await snap("Missing");
    await p.route("**/api/radar", async (route) => {
      await delay(1100);
      await route.fulfill({ status: 503, json: { code: "Local API unavailable · QA forced outage" } });
    });
    await p.goto(url);
    await p.waitForSelector(".toast");
    await snap("Loading");
    await p.waitForSelector(".err");
    await snap("Offline");
    await p.unroute("**/api/radar");
    await click("Reconnect");
    await ready();
    await snap("Recovered");
    await p.goto(url + "&version=invalid&desk=Markets&asOf=9999999999999&tf=2y&symbol=bad");
    await ready();
    await snap("InvalidUrl");
    for (let i = 0; i < 5; i++) {
      await p.goto(url);
      await ready();
      await nav("Studio");
      await p.locator("[data-node=trend]").click();
      await nav("Markets");
      await p.locator(".plot[data-ready]").waitFor();
      await nav("Home");
      await delay(150);
      report.perf.push(await p.evaluate(() => window.qaMetrics));
    }

    const ext = fs.mkdtempSync(path.join(os.tmpdir(), "gt-extension-"));
    const join = path.join,
      writeFile = fs.promises.writeFile;
    await writeFile(
      join(ext, "manifest.json"),
      JSON.stringify({
        name: "QA Zoom",
        version: "1.0",
        manifest_version: 3,
        permissions: ["tabs"],
        background: { service_worker: "worker.js" },
      }),
    );
    await writeFile(
      join(ext, "worker.js"),
      'chrome.tabs.onUpdated.addListener((id,info,tab)=>{if(info.status==="complete"&&tab.url.startsWith("http://127.0.0.1:"))chrome.tabs.setZoom(id,2)})',
    );
    const ctx = await chromium.launchPersistentContext("", {
      channel: "chromium",
      viewport: null,
      args: ["--window-size=1440,1050", "--disable-extensions-except=" + ext, "--load-extension=" + ext],
    });
    try {
      const worker =
        ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker", { timeout: 6000 }));
      const p = ctx.pages()[0];
      await p.goto(url);
      report.zoom = await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true });
        await chrome.tabs.setZoom(tab.id, 2);
        return chrome.tabs.getZoom(tab.id);
      });
      assert.equal(report.zoom, 2);
      await p.waitForFunction(() => innerWidth <= 725);
      await p.waitForSelector("main");
      await delay(350);
      await p.screenshot({ path: path.join(out, "Zoom200.png") });
    } finally {
      await ctx.close();
    }
  }
  assert.deepEqual(report.errors, []);
  for (const [screen, entry] of Object.entries(report.screens)) {
    assert(entry.view[0] >= entry.scroll, screen + " overflow");
    assert.deepEqual(entry.axe || [], [], screen + " axe");
  }
  report.status = "PASS";
} catch (e) {
  report.status = "FAIL";
  console.log(
    e.message,
    await p
      .locator("body")
      .innerText()
      .then((x) => x.slice(0, 1100))
      .catch(() => ""),
  );
  await snap("Failure").catch(() => {});
  process.exitCode = 1;
} finally {
  fs.writeFileSync(
    path.join(out, (process.env.QA_PART || "qa") + ".json"),
    JSON.stringify(report, null, 2),
  );
  await b.close();
  await stop();
}
