import { chromium } from "playwright-core";
import { mkdir, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { runSpatialLab } from "./spatial-c1-lab.mjs";
const base = process.env.GT_BASE_URL || "http://127.0.0.1:3475";
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const home = base + "/?mode=fixture&workspace=personal",
  studio = home + "&view=studio",
  world = home + "&view=war-room-map";
const out =
  process.env.GT_C3_CAPTURE === "yes"
    ? fileURLToPath(new URL(process.env.GT_UX05==="yes"?"../../../review_workspace/next52/regression/":process.env.GT_NEXT_REGRESSION === "yes" ? "../../../review_workspace/next51/regression/" : "../../../review_workspace/c3/new/", import.meta.url))
    : fileURLToPath(new URL("../../../review_workspace/phasec2_visual/", import.meta.url));
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-precise-memory-info"] });
const report = {
  version: process.env.GT_C3_CAPTURE === "yes" ? "phasec3.visual.v1" : "phasec2.visual.v1",
  browser: browser.version(),
  when: new Date().toISOString(),
  captures: {},
  scenarios: {},
  errors: [],
  passed: false,
};
const save = async () => writeFile(out + "summary.json", JSON.stringify(report, null, 2));
const button = (p, name) => p.getByRole("button", { name, exact: true });
const link = (p, name) => p.getByRole("link", { name, exact: true });
const ready = async (p) => p.locator(".pc[data-ready=true]").waitFor();
const chart = async (p) =>
  p.locator('[data-chart-state=ready][data-chart-candles]:not([data-chart-candles="0"])').waitFor();
const goto = async (p, url) => {
  await p.goto(url);
  await ready(p);
};
async function setup(p) {
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => report.errors.push(e.message));
  await p.route("**/*", (r) => {
    if (
      r
        .request()
        .url()
        .startsWith(base + "/")
    )
      return r.continue();
    report.errors.push("external request");
    return r.abort();
  });
  await p.addInitScript(() => {
    window.lab = { shifts: [], cls: 0, lcp: null, interactions: [] };
    for (const type of ["largest-contentful-paint", "layout-shift", "event"])
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (type === "layout-shift" && !e.hadRecentInput) {
            window.lab.cls += e.value;
            window.lab.shifts.push([
              e.startTime,
              e.value,
              e.sources.map((x) => [
                x.node?.nodeName,
                x.node?.className?.toString(),
                x.previousRect.y,
                x.currentRect.y,
              ]),
            ]);
          }
          if (type === "largest-contentful-paint") window.lab.lcp = e.startTime;
          if (e.interactionId) window.lab.interactions.push(e.duration);
        }
      }).observe({ type, buffered: true, durationThreshold: 16 });
  });
  return p;
}
async function page(width = 1440) {
  return setup(
    await browser.newPage({
      viewport: { width, height: width <= 390 ? 844 : 960 },
      hasTouch: width <= 390,
      reducedMotion: "reduce",
    }),
  );
}
const axe =
  process.env.GT_AXE ||
  fileURLToPath(
    new URL("../../../review_workspace/tools/node_modules/axe-core/axe.min.js", import.meta.url),
  );
async function capture(p, name, full = false) {
  await p.waitForTimeout(180);
  const metrics = await p.evaluate(() => {
    const a = performance
      .getEntriesByType("resource")
      .concat(performance.getEntriesByType("navigation"));
    const measure = { ...window.lab, inpCandidateMs: Math.max(0, ...window.lab.interactions) || null };
    return {
      ...measure,
      viewport: [innerWidth, innerHeight],
      dpr: devicePixelRatio,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      transferBytes: a.reduce((n, v) => n + v.transferSize, 0),
      heap: performance.memory?.usedJSHeapSize,
      charts: [...document.querySelectorAll("[data-chart-state]")].map((c) => [
        c.dataset.chartState,
        c.dataset.chartCandles,
        c.dataset.chartVolume,
      ]),
    };
  });
  await p.screenshot({ path: out + name + ".png", fullPage: full });
  if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ path: axe });
  const violations = await p.evaluate(async () =>
    (
      await window.axe.run({
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      })
    ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  );
  report.captures[name] = { ...metrics, violations };
  console.log(
    name,
    metrics.overflow,
    violations.map((v) => v[0]),
  );
  await save();
}
async function scenario(name, fn) {
  if (process.env.GT_ONLY && !process.env.GT_ONLY.split(",").includes(name)) return;
  try {
    await fn();
    report.scenarios[name] = "PASS";
  } catch (e) {
    report.scenarios[name] = "FAIL";
    console.log(name, e.message.slice(0, 480));
    report.errors.push(name + ": " + e.message.slice(0, 480));
  }
  await save();
}
try {
  await scenario("studio", async () => {
    const p = await page();
    await goto(p, studio);
    await chart(p);
    await p.waitForSelector(".studio[data-loaded=true]");
    const bias = p.getByLabel("4h bias · EMA length");
    const firstCanvas =
      process.env.GT_C3_CAPTURE === "yes"
        ? await p.locator(".studio .finance-chart-container canvas").first().elementHandle()
        : null;
    await bias.fill("-2");
    await button(p, "Validate draft").click();
    await p.locator(".pc").getByRole("alert").waitFor();
    assert(await button(p, "Publish locally").isDisabled());
    if (firstCanvas)
      assert(await firstCanvas.evaluate((el) => el.isConnected), "Draft editing replaced the chart");
    await capture(p, "invalid-draft");
    await bias.fill("8");
    await button(p, "Validate draft").click();
    await button(p, "Publish locally").click();
    await link(p, "Export spec").waitFor();
    const data = JSON.parse(
      decodeURIComponent((await link(p, "Export spec").getAttribute("href")).split(",")[1]),
    );
    await p.reload();
    await ready(p);
    await button(p, "Run replay").click();
    await p.waitForSelector("[data-replay]");
    assert.match(await p.locator("[data-replay]").innerText(), /1440 steps/);
    const choices = p.getByLabel("Inspect closed bar");
    const tick = await choices
      .locator("option")
      .filter({ hasText: "TRUE" })
      .first()
      .getAttribute("value");
    await choices.selectOption(tick);
    await p.locator(".studio h2", { hasText: "TRUE" }).waitFor();
    assert.equal(await p.locator(".orbit-trace").count(), 2);
    await chart(p);
    await capture(p, "studio-replay", true);
    const upload = async (spec) =>
      p.locator("input[type=file]").setInputFiles({
        name: "spec.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(spec)),
      });
    await upload({ ...data, action: "execute" });
    await p.locator(".pc").getByRole("alert").waitFor();
    assert(await button(p, "Publish locally").isDisabled());
    await upload(data);
    await p.getByText("Validated", { exact: true }).waitFor();
    await bias.fill("10");
    await button(p, "Validate draft").click();
    await button(p, "Publish locally").click();
    await p.locator("[data-comparison]").waitFor();
    assert.match(await p.locator("[data-comparison]").innerText(), /8 → 10/);
    await capture(p, "studio-compare", true);
    await p.reload();
    await ready(p);
    await button(p, "Run replay").click();
    await p.waitForSelector("[data-replay]");
    await p.setViewportSize({ width: 390, height: 844 });
    await chart(p);
    await capture(p, "studio-mobile", true);
    await p.close();
  });
  await scenario("home", async () => {
    for (const w of [1440, 390, 360, 768, 1024, 1920]) {
      const p = await page(w);
      await goto(p, home);
      await p.waitForSelector(".pc-plot polyline");
      const scripts = await p.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .filter((r) => r.name.includes(".js"))
          .map((r) => r.name),
      );
      for (const url of scripts)
        assert.doesNotMatch(
          await (await p.request.get(url)).text(),
          /WebGLRenderer:|THREE\.WebGLRenderer/,
        );
      await capture(p, "home-" + w);
      if (w === 390) await capture(p, "focus-mobile", true);
      if (w === 1440 || w === 390) {
        await button(p, "Pro")[w === 390 ? "tap" : "click"]();
        await chart(p);
        await button(p, "Toggle theme")[w === 390 ? "tap" : "click"]();
        await p.waitForSelector("[data-theme=light][data-density=Pro]");
        await chart(p);
        await capture(p, "light-pro-" + w);
        if (w === 390) {
          await link(p, "Markets").tap();
          await chart(p);
          await p.goBack();
          await ready(p);
          await p.waitForSelector("[data-theme=light][data-density=Pro]");
        }
      }
      await p.close();
    }
  });
  await scenario("journeys", async () => {
    const p = await page();
    await goto(p, home);
    await p.keyboard.press("Control+k");
    await p.getByLabel("Find instrument").fill("SOL");
    await p.keyboard.press("Escape");
    assert(await p.evaluate(() => !document.querySelector("dialog[open]")));
    await button(p, "Personalize").click();
    await button(p, "SOLUSDT").click();
    await button(p.getByRole("dialog"), "1h").click();
    await button(p, "Momentum").click();
    await capture(p, "profile");
    await button(p, "Save profile").click();
    await p.waitForURL("**/*symbol=SOLUSDT*");
    await p.reload();
    await ready(p);
    assert.equal(await p.locator(".pc-symbol h2").innerText(), "SOLUSDT");
    await link(p, "Markets").press("Enter");
    await chart(p);
    await button(p, "15m").click();
    await p.waitForURL("**/*interval=15m*");
    await chart(p);
    await button(p, "News").click();
    await p
      .getByText(/Red Sea shipping/)
      .first()
      .waitFor();
    await capture(p, "news");
    await p.goBack();
    await chart(p);
    assert(p.url().includes("interval=15m"));
    await button(p, "Derivatives").click();
    await p.locator(".orbit-item").first().waitFor();
    await capture(p, "derivatives-gap");
    await button(p, "Financials").click();
    await p.locator(".orbit-item").first().waitFor();
    await button(p, "Chart").click();
    await chart(p);
    await p.getByLabel("Available by").fill("2026-06-09");
    await p.waitForSelector("details summary");
    await p.locator(".pc-instrument summary").click();
    assert.match(await p.locator(".orbit-table tbody th").first().innerText(), /2026-06-09T23:45/);
    await capture(p, "cutoff");
    await p.getByLabel("Available by").fill("2026-05-01");
    await p.getByText("No closed bars available at this time.").waitFor();
    await capture(p, "empty");
    await p.getByLabel("Available by").fill("2026-07-05");
    await p.getByText(/Stale simulation · no more/).waitFor();
    await capture(p, "stale");
    await button(p, "Clear").click();
    await link(p, "Watchlist").click();
    await ready(p);
    assert.equal(await p.locator(".orbit-item").count(), 5);
    await link(p, "Open Attention").click();
    await ready(p);
    const row = p.locator(".orbit-item").nth(1);
    const title = await row.locator("strong").innerText();
    await row.click();
    assert.equal(await p.locator(".orbit-inspect h3").innerText(), title);
    await capture(p, "attention");
    for (const name of ["Portfolio", "Memory", "Daily Brief"]) {
      await link(p, name).click();
      await ready(p);
      await p.locator(".orbit-item").first().waitFor();
      await capture(p, name.replace(" ", "-"));
    }
    await p.close();
  });
  await scenario("world", async () => {
    for (const w of [1440, 390]) {
      const p = await page(w);
      await goto(p, world);
      assert.equal(await p.locator("[data-event]").count(), 14);
      await capture(p, "atlas-" + w);
      await p.locator(".pc-flat button").first().click();
      await p.waitForSelector('[data-event-detail="fdc6095c511e6b33"]');
      const start = Date.now();
      await button(p, "Spatial").click();
      await p.waitForSelector("canvas[data-ready=true]");
      const coldMs = Date.now() - start;
      const perf = await p.evaluate(async () => {
        const canvas = document.querySelector(".pc-host canvas"),
          gl = canvas.getContext("webgl2"),
          debug = gl.getExtension("WEBGL_debug_renderer_info");
        const gpu = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
        const next = () => new Promise((resolve) => requestAnimationFrame(resolve)),
          frames = [];
        let prev = await next();
        for (let i = 0; i < 65; i++) {
          document.querySelector(i % 2 ? '[aria-label="Zoom in"]' : '[aria-label="Zoom out"]').click();
          const t = await next();
          if (i >= 5) frames.push(t - prev);
          prev = t;
        }
        frames.sort((a, b) => a - b);
        return {
          gpu,
          instances: canvas.dataset.instances,
          p95: frames[56],
          median: frames[29],
          heap: performance.memory?.usedJSHeapSize,
          frameCount: frames.length,
        };
      });
      await button(p, "Reset view").click();
      await capture(p, "spatial-" + w);
      await button(p, "2D").click();
      await p.waitForSelector(".pc-flat");
      const warm = Date.now();
      await button(p, "Spatial").click();
      await p.waitForSelector("canvas[data-ready=true]");
      report["spatial" + w] = {
        ...perf,
        coldMs,
        interactionThroughCaptureMs: warm - start,
        warmMs: Date.now() - warm,
      };
      await p
        .locator(".pc-host canvas")
        .evaluate((el) => el.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
      await p.getByText(/Graphics context lost/).waitFor();
      await capture(p, "context-loss-" + w);
      if (w === 1440) {
        await p.getByLabel("layer", { exact: true }).selectOption("Seismic");
        assert.equal(await p.locator("[data-event]").count(), 3);
        await p.getByLabel("region", { exact: true }).selectOption("Japan");
        await p.getByLabel("source", { exact: true }).selectOption("USGS scenario");
        await p.locator('[data-event-detail="scenario-v1-06"]').waitFor();
        await capture(p, "filtered");
        await p.getByRole("link", { name: /Explore SPY/ }).click();
        await chart(p);
        assert.equal(await p.locator(".pc-symbol h2").innerText(), "SPY");
        await p.goBack();
        await p.locator('[data-event-detail="scenario-v1-06"]').waitFor();
        await p.getByLabel("Available by").fill("2026-06-01");
        await p.getByText(/No events with known/).waitFor();
        await goto(p, world + "&event=bad");
        await p.getByText(/Event unavailable/).waitFor();
        await p.locator("[data-event]").last().press("Enter");
        await p.getByText(/Location unknown/).waitFor();
        await capture(p, "unlocated");
      }
      await p.close();
    }
  });
  await scenario("fallback", async () => {
    for (const key of ["no-webgl", "async-failure"]) {
      const p = await page();
      if (key === "no-webgl")
        await p.addInitScript(() => {
          const old = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return type === "webgl2" ? null : old.call(this, type, ...args);
          };
        });
      await goto(p, world);
      if (key === "async-failure") await p.route("**/*.js", (r) => r.abort());
      await button(p, "Spatial").click();
      await p.getByText(/Showing 2D/).waitFor();
      await capture(p, key);
      await p.close();
    }
  });
  await scenario("storage", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    const p = await setup(await ctx.newPage());
    await goto(p, home);
    const b = await setup(await ctx.newPage());
    await goto(b, home);
    await button(p, "Pro").click();
    await p.waitForSelector("[data-density=Pro]");
    await button(b, "Toggle theme").click();
    await b.getByText(/Session or saved profile changed/).waitFor();
    await capture(b, "conflict");
    await b.close();
    await p.evaluate(() => localStorage.setItem("global-terminal.investor-profile.v1", "bad"));
    await p.reload();
    await ready(p);
    await button(p, "Reset invalid profile").waitFor();
    await capture(p, "corrupt");
    await button(p, "Reset invalid profile").click();
    await p.addInitScript(() =>
      Object.defineProperty(window, "localStorage", {
        get: () => {
          throw new DOMException("Unavailable", "SecurityError");
        },
      }),
    );
    await p.reload();
    await ready(p);
    await p.locator(".pc").getByRole("alert").waitFor();
    assert(await button(p, "Personalize").isDisabled());
    await capture(p, "locked");
    await p.close();
    const mobile = await page(360);
    await goto(mobile, home);
    await button(mobile, "Inspect evidence").tap();
    await mobile.getByRole("dialog").waitFor();
    await mobile
      .getByRole("dialog")
      .locator("h3")
      .evaluate(
        (el) =>
          (el.textContent =
            "연구용 장문 레이블 줄바꿈 검증 · A long synthetic source name for accessibility and mobile line wrapping".repeat(
              2,
            )),
      );
    await capture(mobile, "long-label-stress");
    await mobile.keyboard.press("Escape");
    assert(await button(mobile, "Inspect evidence").evaluate((el) => el === document.activeElement));
    await mobile.close();
  });
  await scenario("account", async () => {
    const p = await page();
    async function login(alias) {
      const res = await p.request.post(base + "/api/account/local-session", {
        headers: { Origin: base },
        data: { alias },
      });
      assert.equal(res.status(), 201);
    }
    await login("analyst-a");
    await goto(p, home);
    await button(p, "Personalize").click();
    await button(p, "SOLUSDT").click();
    await button(p, "Save profile").click();
    await p.waitForURL("**/*symbol=SOLUSDT*");
    await goto(p, studio);
    await button(p, "Validate draft").click();
    await button(p, "Publish locally").click();
    await link(p, "Export spec").waitFor();
    assert.equal(await p.evaluate(() => localStorage.length), 0);
    if (process.env.GT_C3_CAPTURE === "yes") {
      await button(p, "Activate for research").click();
      await link(p, "Open Radar").waitFor();
      await link(p, "Open Radar").click();
      await p.getByLabel("Scan size").selectOption("16");
      await button(p, "Run scan").click();
      await p.getByText("16 evaluated").waitFor();
      await capture(p, "account-a");
      await goto(p, studio);
      await link(p, "Export spec").waitFor();
    }
    await login("analyst-b");
    await p.getByText(/Session or saved profile changed/).waitFor();
    assert.equal(await link(p, "Export spec").count(), 0);
    await goto(p, home);
    assert.equal(await p.locator(".pc-symbol h2").innerText(), "BTCUSDT");
    await goto(p, studio);
    await p.waitForSelector(".studio[data-loaded=true]");
    assert.equal(await link(p, "Export spec").count(), 0);
    if (process.env.GT_C3_CAPTURE === "yes") {
      await goto(p, home + "&view=radar");
      await p.waitForSelector("[data-ledger=true]");
      assert.equal(await p.locator("button.rd-row").count(), 0);
      await capture(p, "account-b");
    }
    await login("analyst-a");
    await goto(p, studio);
    await link(p, "Export spec").waitFor();
    const code = await p.evaluate(
      async () =>
        (
          await fetch("/api/account/signout", {
            method: "POST",
            headers: {
              "X-CSRF-Token": document.cookie
                .split("; ")
                .find((x) => x.startsWith("gt_csrf="))
                .slice(8),
            },
          })
        ).status,
    );
    assert.equal(code, 200);
    await p.getByText(/Session or saved profile changed/).waitFor();
    assert.equal(await p.locator(".studio").count(), 0);
    await p.close();
  });
  await scenario("zoom", async () => {
    const ext = await mkdtemp(join(tmpdir(), "gt-extension-"));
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
      const p = await setup(ctx.pages()[0]);
      await goto(p, home);
      report.zoom = await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true });
        await chrome.tabs.setZoom(tab.id, 2);
        return chrome.tabs.getZoom(tab.id);
      });
      assert.equal(report.zoom, 2);
      await p.waitForFunction(() => innerWidth <= 725);
      await capture(p, "browser-zoom-200");
    } finally {
      await ctx.close();
    }
  });
  await scenario("lab", async () => {
    report.lab = [...(await runSpatialLab(browser)), ...(await runSpatialLab(browser, 1000))];
  });
  await scenario("unavailable", async () => {
    const p = await page();
    let unblock;
    const gate = new Promise((r) => {
      unblock = r;
    });
    await p.route("**/api/studio", async (r) => {
      await gate;
      await r.fulfill({
        status: 503,
        json: { detail: "Local Python evaluator unavailable · port 8372" },
      });
    });
    await goto(p, studio);
    await p.getByText("Loading versions").waitFor();
    await capture(p, "studio-loading");
    unblock();
    await p.locator(".pc").getByRole("alert").waitFor();
    await capture(p, "studio-offline");
    assert(await button(p, "Validate draft").isDisabled());
    await p.close();
  });
  if (process.env.GT_C3_CAPTURE === "yes")
    await (
      await import("./radar-journey.mjs")
    ).journey({ page, button, link, home, studio, goto, chart, capture, report, scenario, ready });
  report.passed =
    !report.errors.length &&
    Object.values(report.captures).every((c) => !c.overflow && !c.violations.length);
  if (!report.passed) process.exitCode = 1;
} finally {
  await save();
  await browser.close();
}
