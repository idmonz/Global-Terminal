import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { runSpatialLab } from "./spatial-c1-lab.mjs";

const base = process.env.GT_BASE_URL || "http://127.0.0.1:3472";
assert(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
const out = fileURLToPath(new URL("../../../review_workspace/phasec1_visual/", import.meta.url));
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }),
});
const report = {
  version: "phasec1.visual.v1",
  captured: new Date().toISOString(),
  browser: browser.version(),
  captures: {},
  errors: [],
  external: [],
  runtime: [],
  passed: false,
};
const home = "/?mode=fixture&workspace=personal";
const world = home + "&view=war-room-map";
const ready = async (p) => p.locator(".pc[data-ready=true]").waitFor();
const button = (p, name) => p.getByRole("button", { name, exact: true });
const goto = async (p, path) => {
  await p.goto(base + path);
  await ready(p);
};
const resources = (p) =>
  p.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .filter((r) => r.name.includes(".js"))
      .map((r) => ({ file: r.name.split("/").pop(), bytes: r.encodedBodySize })),
  );
const total = (rows) => rows.reduce((a, v) => a + v.bytes, 0);
async function page(width, dpr = 1) {
  const p = await browser.newPage({
    viewport: { width, height: width === 390 ? 844 : 960 },
    deviceScaleFactor: dpr,
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(12000);
  await p.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base) {
      report.external.push(url.hostname);
      return route.abort();
    }
    if (url.pathname.startsWith("/api/")) report.runtime.push(url.pathname);
    return route.continue();
  });
  p.on("pageerror", (e) => report.errors.push(e.message));
  return p;
}
async function capture(p, name, fullPage = false) {
  await p.evaluate(() => document.fonts.ready);
  const layout = await p.evaluate(() => ({
    width: innerWidth,
    overflow: document.documentElement.scrollWidth - innerWidth,
    bad: [...document.querySelectorAll("button,a,input")]
      .filter(
        (e) =>
          e.offsetWidth &&
          ((!e.innerText?.trim() && !e.getAttribute("aria-label") && !e.labels?.length) ||
            (e.scrollWidth > e.clientWidth + 2 && e.tagName !== "INPUT")),
      )
      .map((e) => e.outerHTML.slice(0, 90)),
    canvas: document.querySelectorAll("canvas[data-ready=true]").length,
    history: document.querySelector(".pc-plot polyline")?.getTotalLength() || 0,
  }));
  report.captures[name] = { ...layout, url: p.url().slice(base.length), file: name + ".png" };
  const viewport = p.viewportSize();
  if (fullPage)
    await p.setViewportSize({
      ...viewport,
      height: await p.evaluate(() => document.documentElement.scrollHeight),
    });
  await p.screenshot({ path: out + name + ".png", fullPage });
  if (fullPage) await p.setViewportSize(viewport);
  console.log(name, layout.width, layout.overflow, layout.bad);
  assert.equal(layout.overflow, 0);
  assert.deepEqual(layout.bad, []);
  if (
    process.env.GT_AXE &&
    ["home-1440", "home-390", "world-3d-1440", "light-pro", "profile"].includes(name)
  ) {
    if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ path: process.env.GT_AXE });
    report.captures[name].violations = await p.evaluate(async () =>
      (
        await window.axe.run({
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
        })
      ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    );
  }
}
async function testFlow(p) {
  await p.keyboard.press("Control+k");
  await p.getByLabel("Find instrument").fill("missing");
  await p.getByText("No matching instruments").waitFor();
  await p.keyboard.press("Escape");
  await button(p, "Personalize").click();
  await capture(p, "profile");
  await button(p, "equity").click();
  await button(p, "1h").click();
  await button(p, "Momentum").click();
  await button(p, "Save profile").click();
  await p.locator(".pc-symbol h2", { hasText: "AAPL" }).waitFor();
  assert.match(await p.locator(".pc-quote").first().innerText(), /AAPL/);
  await button(p, "Edit profile").click();
  await button(p, "SOLUSDT").click();
  await button(p, "Save profile").click();
  await p.locator(".pc-symbol h2", { hasText: "SOLUSDT" }).waitFor();
  await p.reload();
  await ready(p);
  assert.match(p.url(), /interval=1h/);
  assert.match(await p.locator(".pc-quote").first().innerText(), /SOLUSDT/);
  await p.locator(".pc-quote", { hasText: "ETHUSDT" }).click();
  await p.waitForURL(/symbol=ETHUSDT/);
  const inspect = button(p, "Inspect evidence");
  await inspect.press("Enter");
  await p.getByRole("dialog").waitFor();
  await capture(p, "evidence");
  await p.keyboard.press("Escape");
  assert(await inspect.evaluate((e) => e === document.activeElement));
  await p.locator(".pc-story").first().locator("button").last().click();
  await button(p, "Undo dismissal").click();
  await button(p, "View all").click();
  assert((await p.locator(".pc-story").count()) > 3);
  await button(p, "Toggle saved Watchlist").click();
  assert.equal(await p.locator(".pc-quote").count(), 5);
  await p.getByRole("link", { name: "Open market" }).click();
  await ready(p);
  await button(p, "15m").click();
  await p.waitForURL(/interval=15m/);
  await p.reload();
  await ready(p);
  assert.match(
    await p.getByRole("link", { name: "Full chart" }).getAttribute("href"),
    /symbol=ETHUSDT&assetClass=crypto&interval=15m/,
  );
  await p.goBack();
  await p.waitForURL(/interval=1h/);
  await button(p, "Pro").click();
  await button(p, "Toggle theme").click();
  await p.reload();
  await ready(p);
  await p.locator("[data-theme=light][data-density=Pro]").waitFor();
  await capture(p, "light-pro", true);
  await button(p, "Edit profile").click();
  await button(p, "Reset").click();
  await button(p, "Confirm reset").click();
  await button(p, "Personalize").click();
  await button(p, "Skip").click();
  await button(p, "Edit profile").waitFor();
  await p.getByRole("link", { name: "World", exact: true }).press("Enter");
  await ready(p);
  await p.locator("[data-event]").last().press("Enter");
  await p.locator('[data-event-detail="fdc6095c511e6b33"]').waitFor();
  await capture(p, "keyboard-event");
  await p.getByLabel("Available by").fill("2026-06-01");
  await p.getByText(/No events with known/).waitFor();
  await capture(p, "unknown-availability");
}
try {
  for (const width of [1440, 390, 1920, 768, 1024, 720]) {
    const p = await page(width, width === 720 ? 2 : 1);
    await goto(p, home);
    await p.locator(".pc-plot polyline").waitFor();
    const scripts = await resources(p);
    await capture(p, width === 720 ? "zoom-200-equivalent" : "home-" + width);
    if (width === 390) await capture(p, "mobile-full", true);
    if (![1440, 390].includes(width)) {
      await p.close();
      continue;
    }
    await goto(p, world);
    const detail = p.locator("[data-event-detail]");
    const initial = await detail.getAttribute("data-event-detail");
    await p.locator(".pc-flat button").click();
    const second = await p.locator("[data-event]").last().getAttribute("data-event");
    assert.notEqual(initial, second);
    await p.locator('[data-event-detail="' + second + '"]').waitFor();
    await capture(p, "world-2d-" + width);
    const before = await resources(p);
    await button(p, "Spatial").click();
    const canvas = p.locator("canvas[data-ready=true]");
    await canvas.waitFor();
    const lazy = (await resources(p)).filter((v) => !before.some((r) => r.file === v.file));
    if (width === 1440) {
      report.bundle = { home: total(scripts), deferred: total(lazy), lazy };
      assert(lazy.length > 0 && !lazy.some((l) => scripts.some((s) => s.file === l.file)));
    }
    await capture(p, "world-3d-" + width);
    assert.equal(await detail.getAttribute("data-event-detail"), second);
    await canvas.click();
    await p.locator('[data-event-detail="' + initial + '"]').waitFor();
    await button(p, "2D").click();
    await p.locator(".pc-flat").waitFor();
    assert.equal(await detail.getAttribute("data-event-detail"), initial);
    await button(p, "Spatial").click();
    await canvas.waitFor();
    await canvas.evaluate((el) =>
      el.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext(),
    );
    await p.getByText(/Graphics context lost/).waitFor();
    assert.equal(await detail.getAttribute("data-event-detail"), initial);
    await capture(p, "context-loss-" + width);
    if (width === 390) {
      await p.addInitScript(() => {
        const old = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type === "webgl2" ? null : old.call(this, type, ...args);
        };
      });
      await p.reload();
      await ready(p);
      await button(p, "Spatial").click();
      await p.getByText(/WebGL2 or scene unavailable/).waitFor();
      assert.equal(await detail.getAttribute("data-event-detail"), initial);
      await capture(p, "no-webgl", true);
    }
    await p.close();
  }
  const flow = await page(1440);
  await goto(flow, home);
  await testFlow(flow);
  await flow.close();
  const failure = await page(390);
  await failure.addInitScript(() => localStorage.setItem("global-terminal.investor-profile.v1", "{"));
  await goto(failure, home);
  await failure.locator(".pc").getByRole("alert").waitFor();
  await capture(failure, "storage-error");
  await goto(failure, home + "&symbol=BAD");
  await failure.getByText("Instrument unavailable").waitFor();
  await capture(failure, "missing-asset");
  await failure.close();
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.external, []);
  assert.deepEqual(report.runtime, []);
  report.lab = await runSpatialLab(browser);
  for (const [name, entry] of Object.entries(report.captures)) {
    assert.deepEqual(entry.violations ?? [], [], name + " axe violations");
    if (name.startsWith("home-")) assert(entry.history > 100);
    if (name.startsWith("world-3d")) assert.equal(entry.canvas, 1);
  }
  report.passed = true;
} finally {
  await writeFile(out + "summary.json", JSON.stringify(report, null, 2));
  await browser.close();
}
