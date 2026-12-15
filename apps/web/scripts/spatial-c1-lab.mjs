import ts from "typescript";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Isolate load generation from the product and its event catalog.
export async function runSpatialLab(browser, count = 300) {
  const read = (file) => readFile(new URL("../" + file, import.meta.url), "utf8");
  const compile = async (file) =>
    ts.transpileModule(await read(file), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
  const sources = {
    "/scene.js": (await compile("src/components/personal/scene.ts"))
      .replace('"three"', '"./three.module.js"')
      .replace('"@/lib/personal"', '"./personal.js"')
      .replace('"@/lib/land.json"', '"./land.js"'),
    "/personal.js": await compile("src/lib/personal.ts"),
    "/land.js": "export default " + (await read("src/lib/land.json")),
    "/three.module.js": await read("node_modules/three/build/three.module.js"),
    "/three.core.js": await read("node_modules/three/build/three.core.js"),
  };
  const results = [];
  for (const width of [1440, 390]) {
    const p = await browser.newPage({
      viewport: { width, height: 844 },
      deviceScaleFactor: width === 390 ? 3 : 1,
    });
    await p.route("**/*", (r) => {
      const key = new URL(r.request().url()).pathname;
      if (key === "/")
        return r.fulfill({
          contentType: "text/html",
          body: '<div id="host" style="width:min(730px,92vw);aspect-ratio:1.6"></div>',
        });
      return sources[key]
        ? r.fulfill({ contentType: "text/javascript", body: sources[key] })
        : r.abort();
    });
    await p.goto("http://localhost/");
    const result = await p.evaluate(async (count) => {
      const { mountScene } = await import("/scene.js");
      const host = document.getElementById("host");
      const events = Array.from({ length: count }, (_, i) => ({
        id: String(i),
        lat: (i % 15) * 10 - 70,
        lon: Math.floor(i / 15) * (360 / Math.ceil(count / 15)) - 180,
      }));
      const next = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const mount = () =>
        mountScene(
          host,
          events,
          "150",
          () => {},
          (msg) => {
            throw Error(msg);
          },
        );
      let listeners = 0,
        observers = 0,
        contextsLost = 0;
      const add = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (type, fn, opts) {
        if (opts?.signal && (this === document || this instanceof HTMLCanvasElement)) {
          listeners++;
          opts.signal.addEventListener("abort", () => listeners--, { once: true });
        }
        return add.call(this, type, fn, opts);
      };
      for (const key of ["ResizeObserver", "IntersectionObserver"]) {
        window[key] = class extends window[key] {
          observe(el) {
            observers++;
            super.observe(el);
          }
          disconnect() {
            observers--;
            super.disconnect();
          }
        };
      }
      let gpu,
        renderDpr,
        frames = [];
      const mounts = [],
        heap = [];
      for (let cycle = 0; cycle < 20; cycle++) {
        const start = performance.now();
        const scene = mount();
        await next();
        await next();
        const canvas = host.querySelector("canvas");
        mounts.push(performance.now() - start);
        heap.push(performance.memory?.usedJSHeapSize ?? null);
        if (canvas.dataset.instances !== String(count) || host.childElementCount !== 1)
          throw Error("Scene not ready");
        const gl = canvas.getContext("webgl2");
        if (cycle === 0) {
          const debug = gl.getExtension("WEBGL_debug_renderer_info");
          gpu = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
          renderDpr = canvas.width / host.clientWidth;
          let last = await next();
          for (let i = 0; i < 100; i++) {
            scene.focus(String((i * 15 + 7) % count));
            const t = await next();
            if (i >= 10) frames.push(t - last);
            last = t;
          }
        }
        scene.dispose();
        await next();
        if (gl.isContextLost()) contextsLost++;
        if (host.childElementCount || listeners || observers) throw Error("Retained scene resources");
      }
      frames.sort((a, b) => a - b);
      return {
        width: innerWidth,
        dpr: devicePixelRatio,
        renderDpr,
        gpu,
        cycles: 20,
        contextsLost,
        listeners,
        observers,
        events: count,
        coldMountMs: mounts[0],
        warmMeanMs: mounts.slice(1).reduce((a, b) => a + b) / 19,
        heap,
        frames: frames.length,
        medianFps: 1000 / frames[45],
        p95ms: frames[85],
        over33ms: frames.filter((ms) => ms > 33.4).length,
      };
    }, count);
    console.log(result);
    assert.equal(result.contextsLost, 20);
    results.push(result);
    await p.close();
  }
  return results;
}
