import assert from "node:assert/strict";
let restart;
export const setRestart = (fn) => {
  restart = fn;
};
export async function journey({
  page,
  button,
  link,
  home,
  studio,
  goto,
  chart,
  capture,
  report,
  scenario,
  ready,
}) {
  const radar = home + "&view=radar";
  await scenario("rules", async () => {
    const p = await page();
    p.setDefaultTimeout(16000);
    await goto(p, studio);
    await button(p, "Validate draft").click();
    await button(p, "Publish locally").click();
    await button(p, "Activate for research").click();
    await link(p, "Open Radar").waitFor();
    await link(p, "Rule builder · v2").click();
    await p.getByLabel("Combine").selectOption("ANY");
    await p.getByLabel("NOT · bias").check();
    await p.getByLabel("trigger operator").selectOption("crosses-below");
    await p.getByLabel("trigger length").fill("0");
    await button(p, "Validate rules").click();
    await p.locator(".rd-builder").getByRole("alert").waitFor();
    assert(await button(p, "Publish rules").isDisabled());
    await p.getByLabel("trigger length").fill("9");
    await button(p, "Validate rules").click();
    await button(p, "Publish rules").click();
    await button(p, "Replay rules").click();
    await p.waitForSelector("[data-rule-run]");
    await chart(p);
    await p.waitForSelector("[data-overlay]");
    const digest = await p.locator("[data-rule-run]").getAttribute("data-rule-run");
    await capture(p, "rule-builder", true);
    await button(p, "Activate for research").click();
    await link(p, "Open Radar").click();
    await button(p, "Run scan").click();
    await p.getByText("2880 evaluated").waitFor();
    const windows = await p.evaluate(async () => {
      const send = async (action, before, csrf = "") =>
        (
          await fetch("/api/radar", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Radar": "manual", "X-CSRF-Token": csrf },
            body: JSON.stringify({ action, before }),
          })
        ).json();
      return (await send("list", 0, (await send("open")).csrf)).recent_runs[0].windows;
    });
    assert.equal(new Set(windows.map((w) => w.strategy)).size, 2);
    assert.equal(windows.find((w) => w.strategy === "rule-btcusdt").trace_hash, digest);
    report.multi = { windows, digest };
    await capture(p, "two-strategies");
    await p.locator("button.rd-row", { hasText: "rule-btcusdt" }).click();
    await link(p, "Refine in Studio").click();
    await button(p, "Replay rules").click();
    await p.waitForSelector("[data-rule-run]");
    assert.equal(await p.locator("[data-rule-run]").getAttribute("data-rule-run"), digest);
    await p.setViewportSize({ width: 360, height: 800 });
    await capture(p, "mobile-rules", true);
    await p.close();
  });
  await scenario("radar", async () => {
    const p = await page();
    p.setDefaultTimeout(12000);
    const api = async (action, extra = {}) =>
      p.evaluate(
        async ({ action, extra }) => {
          const send = async (action, args = {}, csrf = "") => {
            const res = await fetch("/api/radar", {
              method: "POST",
              headers: { "Content-Type": "application/json", "X-Radar": "manual", "X-CSRF-Token": csrf },
              body: JSON.stringify({ action, ...args }),
            });
            if (!res.ok) throw Error("radar status " + res.status);
            return res.json();
          };
          return send(action, extra, (await send("open")).csrf);
        },
        { action, extra },
      );
    const state = () => api("list", { before: 0 });
    const run = async (count) => {
      const old = await p
        .locator("[data-run]")
        .first()
        .getAttribute("data-run", { timeout: 450 })
        .catch(() => null);
      await button(p, "Run scan").click();
      await p.waitForFunction(
        ({ old, count }) => {
          const e = document.querySelector("[data-run]");
          return e && e.dataset.run !== old && e.innerText.includes(count + " evaluated");
        },
        { old, count },
      );
    };
    const publish = async () => {
      await button(p, "Validate draft").click();
      await button(p, "Publish locally").click();
    };
    await goto(p, radar);
    await p.waitForSelector("[data-ledger=true]");
    await capture(p, "radar-empty");
    await link(p, "Open Studio").press("Enter");
    await ready(p);
    await publish();
    await button(p, "Activate for research").press("Enter");
    await link(p, "Open Radar").waitFor();
    await capture(p, "approved", true);
    await link(p, "Open Radar").click();
    await p.getByLabel("Scan size").selectOption("16");
    await run(16);
    const blocked = await state();
    assert.equal(blocked.items[0].state, "BLOCKED_DATA");
    await p.locator("button.rd-row").press("Enter");
    await p.locator(".rd-side [data-trace]").waitFor();
    await capture(p, "blocked");
    await p.getByLabel("Scan size").selectOption("1440");
    await run(1424);
    const full = await state();
    assert.equal(full.items[0].cursor, Date.parse(full.dataset.end) / 1000);
    const confirmed = p.locator('[data-kind="CONFIRMED"]').first();
    await confirmed.locator("button").first().press("Enter");
    const e = full.events.find((x) => x.kind === "CONFIRMED");
    const detail = await api("trace", { id: e.activation, t: Date.parse(e.time) / 1000, revision: 1 });
    await p.locator('[data-trace="' + detail.trace_hash + '"]').waitFor();
    await capture(p, "radar-confirmed");
    await button(confirmed, "Mark read").click();
    await confirmed.getByText("Read").waitFor();
    const url = p.url(),
      ack = await state();
    assert.equal(ack.items[0].state, full.items[0].state);
    assert.equal(ack.unread[e.activation], full.unread[e.activation] - 1);
    await link(p, "Market chart").click();
    await chart(p);
    await p.locator("[data-overlay]").waitFor();
    assert(Number(await p.locator("[data-overlay]").getAttribute("data-overlay")) > 0);
    assert.equal(new URL(p.url()).searchParams.get("asOf"), e.time);
    await p.locator(".pc-instrument summary").click();
    assert.equal(await p.locator(".orbit-table tbody th").first().innerText(), e.time);
    await p.locator(".pc-instrument summary").click();
    await capture(p, "linked-market");
    await p.goBack();
    await p.locator(".rd-side [data-trace]").waitFor();
    assert.equal(p.url(), url);
    await p.reload();
    await confirmed.getByText("Read").waitFor();
    await restart();
    await p.reload();
    await confirmed.getByText("Read").waitFor();
    assert.deepEqual(await state(), ack);
    await run(0);
    const after = await state();
    assert.deepEqual(after.items, ack.items);
    assert.deepEqual(after.events, ack.events);
    assert.equal(after.recent_runs[0].dedup, 1);
    report.restart = {
      sameSnapshot: true,
      readPreserved: true,
      unchangedEvents: true,
      retry: after.recent_runs[0],
      first: blocked.recent_runs[0],
      remaining: full.recent_runs[0],
      example: detail,
    };
    await capture(p, "restart");
    await goto(p, home);
    await p.waitForSelector("[data-summary]");
    assert.match(
      await p.locator("[data-summary]").innerText(),
      new RegExp(String(ack.unread[e.activation])),
    );
    await capture(p, "briefing-1440");
    await button(p, "Briefing language").click();
    await p.getByText("나의 시장 브리핑").waitFor();
    await capture(p, "briefing-ko");
    await button(p, "Briefing language").click();
    await p.setViewportSize({ width: 390, height: 844 });
    await capture(p, "briefing-390");
    await p.setViewportSize({ width: 1440, height: 960 });
    await goto(p, url);
    await link(p, "Refine in Studio").click();
    await ready(p);
    await button(p, "Run replay").click();
    await p.waitForSelector("[data-replay]");
    assert.equal(await p.locator(".studio section h2").last().innerText(), "TRUE");
    await p.getByLabel("4h bias · EMA length").fill("10");
    await publish();
    await p.getByLabel("Switch version").selectOption(e.activation);
    await button(p, "Switch active version").click();
    await link(p, "Open Radar").click();
    await p.waitForSelector("[data-ledger=true]");
    const switched = await state();
    assert.equal(switched.items[1].state, "INACTIVE");
    assert.equal(switched.items[0].cursor, null);
    await run(1440);
    await p.getByLabel("Filter state").selectOption("All");
    await capture(p, "versions");
    await button(p, "Toggle theme").click();
    await p.waitForSelector('[data-theme="light"]');
    await capture(p, "radar-light");
    await button(p, "Briefing language").click();
    await p.getByText("전략 레이더").waitFor();
    await capture(p, "radar-ko");
    await button(p, "Briefing language").click();
    await button(p, "Deactivate v2").click();
    await p.waitForFunction(
      () => document.querySelectorAll('button.rd-row [data-state="INACTIVE"]').length === 2,
    );
    await capture(p, "archive");
    await p.close();
  });
  await scenario("touch", async () => {
    const p = await page(390);
    await goto(p, studio + "&symbol=ETHUSDT");
    await p.waitForSelector(".studio[data-loaded=true]");
    await button(p, "Validate draft").tap();
    await button(p, "Publish locally").tap();
    await button(p, "Activate for research").tap();
    await capture(p, "touch-studio", true);
    await link(p, "Open Radar").tap();
    await button(p, "Run scan").tap();
    await p.waitForSelector("[data-run]");
    await capture(p, "touch-radar");
    await p.locator('[data-kind="CONFIRMED"] button').first().tap();
    await p.waitForSelector(".rd-side [data-trace]");
    await p.getByRole("dialog").waitFor();
    await capture(p, "touch-evidence");
    await link(p, "Market chart").tap();
    await chart(p);
    await p.waitForSelector("[data-overlay]");
    await capture(p, "touch-market");
    await p.setViewportSize({ width: 360, height: 800 });
    await goto(p, home);
    await p.waitForSelector("[data-summary]");
    await capture(p, "briefing-360");
    await p.close();
  });
  await scenario("radar-error", async () => {
    const p = await page();
    let free;
    const gate = new Promise((res) => (free = res));
    await p.route("**/api/radar", async (route) => {
      await gate;
      await route.fulfill({ status: 503, json: { code: "Local ledger unavailable" } });
    });
    await goto(p, radar);
    await p.getByText(/Loading research ledger/).waitFor();
    await capture(p, "ledger-loading");
    free();
    await button(p, "Retry").waitFor();
    await capture(p, "ledger-error");
    await p.unroute("**/api/radar");
    await button(p, "Retry").click();
    await p.waitForSelector("[data-ledger=true]");
    await p.close();
  });
}
