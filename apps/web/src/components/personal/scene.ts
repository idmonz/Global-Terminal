import * as T from "three";
import land from "@/lib/land.json";
import { globePoint, nextAtPoint, type WorldEvent } from "@/lib/personal";

function atlas(relief: boolean) {
  const bitmap = document.createElement("canvas");
  bitmap.width = 2048;
  bitmap.height = 1024;
  const ctx = bitmap.getContext("2d")!;
  ctx.scale(bitmap.width / 3600, bitmap.height / 1800);
  ctx.fillStyle = "#0a2136";
  ctx.fillRect(0, 0, 3600, 1800);
  const path = new Path2D(land);
  ctx.fillStyle = "#217779";
  ctx.fill(path, "evenodd");
  ctx.strokeStyle = "#65d6cf";
  ctx.lineWidth = 1.8;
  ctx.stroke(path);
  ctx.strokeStyle = "#aadce630";
  ctx.lineWidth = 1;
  for (let x = 0; x < 3600; x += 150) ctx.strokeRect(x, 0, 150, 1800);
  for (let y = 0; y < 1800; y += 150) ctx.strokeRect(0, y, 3600, 150);
  if (relief) {
    // Offline cartographic styling. This noise encodes neither elevation nor observations.
    const cells = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const a = cells.data;
    let seed = 1729;
    const grain = Float32Array.from(
      { length: 65536 },
      () => ((seed = (Math.imul(1664525, seed) + 1013904223) | 0) >>> 0) / 4294967296,
    );
    const value = (x: number, y: number) => grain[(x & 255) + ((y & 255) << 8)];
    function noise(x: number, y: number) {
      const i = x | 0,
        j = y | 0,
        u = x - i,
        v = y - j;
      return (
        ((1 - u) * value(i, j) + u * value(i + 1, j)) * (1 - v) +
        ((1 - u) * value(i, j + 1) + u * value(i + 1, j + 1)) * v
      );
    }
    for (let y = 0; y < bitmap.height; y++)
      for (let x = 0; x < bitmap.width; x++) {
        const i = (y * bitmap.width + x) * 4,
          lat = Math.abs(y / bitmap.height - 0.5) * 180;
        const n =
          noise(x / 61, y / 53) * 0.4 +
          noise(x / 18, y / 16) * 0.28 +
          noise(x / 5, y / 4) * 0.18 +
          value(x, y) * 0.14;
        const coast = a[i + 1] > 144;
        if (a[i + 1] > 92) {
          const dry = Math.max(0, 1 - Math.abs(lat - 26) / 19),
            ice = Math.max(0, lat - 59) * 6;
          a[i] = 61 + dry * 92 + n * 71 + ice;
          a[i + 1] = 94 + dry * 25 + n * 76 + ice;
          a[i + 2] = 77 + n * 55 + ice;
          if (coast) a[i + 2] += 55;
        } else {
          a[i] = 7 + 13 * n;
          a[i + 1] = 31 + 36 * n;
          a[i + 2] = 47 + 49 * n;
        }
      }
    ctx.putImageData(cells, 0, 0);
  }
  const texture = new T.CanvasTexture(bitmap);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

export function mountScene(
  host: HTMLDivElement,
  events: WorldEvent[],
  initial: string,
  select: (id: string) => void,
  fail: (reason: string) => void,
  relief = false,
) {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!gl) throw Error("WebGL2 unavailable");
  const renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
  const camera = new T.PerspectiveCamera(39, 1, 0.05, 20);
  const scene = new T.Scene();
  const texture = atlas(relief);
  const earth = new T.Mesh(
    new T.SphereGeometry(1, 96, 64),
    new T.MeshPhongMaterial({ map: texture, shininess: 9, specular: 0x124252 }),
  );
  const light = new T.DirectionalLight(0xeeffff, 2.6);
  const rim = relief
    ? new T.Mesh(
        new T.SphereGeometry(1.022, 96, 64),
        new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
          vertexShader:
            "varying float v;void main(){vec4 p=modelViewMatrix*vec4(position,1.);v=dot(normalize(normalMatrix*normal),normalize(-p.xyz));gl_Position=projectionMatrix*p;}",
          fragmentShader:
            "varying float v;void main(){gl_FragColor=vec4(.25,.70,1.,.58*pow(1.-abs(v),5.));}",
        }),
      )
    : null;
  if (rim) scene.add(rim);
  scene.add(earth, new T.AmbientLight(0x94c7eb, 1.05), light);
  const points = events.filter((e) => e.lat !== null && e.lon !== null);
  const unique = Array.from(new Map(points.map((p) => [p.lat + "," + p.lon, p])).values());
  const markers = new T.InstancedMesh(
    new T.SphereGeometry(0.024, 16, 12),
    new T.MeshBasicMaterial({ color: 0xffba54 }),
    unique.length,
  );
  const positions = unique.map((p) =>
    new T.Vector3(...globePoint(p.lat!, p.lon!)).multiplyScalar(1.018),
  );
  const counts = new Map<string, number>();
  for (const p of points) {
    const key = p.lat + "," + p.lon;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  positions.forEach((v, i) => {
    const p = unique[i];
    const scale = Math.min(1.55, Math.sqrt(counts.get(p.lat + "," + p.lon) ?? 1));
    markers.setMatrixAt(i, new T.Matrix4().makeScale(scale, scale, scale).setPosition(v));
  });
  const halo = new T.Mesh(
    new T.RingGeometry(0.042, 0.049, 48),
    new T.MeshBasicMaterial({ color: 0xffdc96, side: T.DoubleSide }),
  );
  scene.add(markers, halo);
  let selected = initial,
    lat = 15,
    lon = 30,
    distance = 3.25,
    visible = true,
    frame = 0,
    disposed = false;
  function draw() {
    frame = 0;
    if (disposed || document.hidden || !visible) return;
    camera.position.set(...globePoint(lat, lon)).multiplyScalar(distance);
    camera.lookAt(0, 0, 0);
    light.position.copy(camera.position).add(new T.Vector3(-1.3, 2, 0));
    try {
      renderer.render(scene, camera);
      canvas.dataset.ready = "true";
      canvas.dataset.instances = String(unique.length);
    } catch {
      fail("3D rendering failed");
    }
  }
  function request() {
    if (!frame && !disposed) frame = requestAnimationFrame(draw);
  }
  function focus(id: string, center = true) {
    selected = id;
    const p = points.find((e) => e.id === id);
    halo.visible = !!p;
    if (p) {
      halo.position.set(...globePoint(p.lat!, p.lon!)).multiplyScalar(1.015);
      halo.lookAt(0, 0, 0);
      if (center) {
        lat = Math.min(85, Math.max(-85, p.lat!));
        lon = p.lon!;
      }
    }
    request();
  }
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, w < 768 ? 1.5 : 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? (2 * Math.atan((0.355 * h) / w) * 180) / Math.PI : 39;
    camera.updateProjectionMatrix();
    request();
  }
  const listener = new AbortController(),
    opts = { signal: listener.signal };
  let drag: { x: number; y: number; a: number; b: number; id: number } | undefined;
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, a: lat, b: lon, id: e.pointerId };
    },
    opts,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (drag?.id !== e.pointerId) return;
      lon = drag.b - (e.clientX - drag.x) * 0.3;
      lat = Math.max(-85, Math.min(85, drag.a + (e.clientY - drag.y) * 0.3));
      request();
    },
    opts,
  );
  canvas.addEventListener(
    "pointercancel",
    () => {
      drag = undefined;
    },
    opts,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      const start = drag;
      drag = undefined;
      if (!start || Math.hypot(start.x - e.clientX, start.y - e.clientY) > 5) return;
      const r = canvas.getBoundingClientRect(),
        ray = new T.Raycaster();
      ray.setFromCamera(
        new T.Vector2(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          1 - ((e.clientY - r.top) / r.height) * 2,
        ),
        camera,
      );
      const hit = ray.intersectObjects([earth, markers], false)[0];
      if (hit?.object === markers && hit.instanceId !== undefined) {
        const id = nextAtPoint(points, unique[hit.instanceId], selected);
        focus(id, false);
        select(id);
      }
    },
    opts,
  );
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      fail("Graphics context lost");
    },
    opts,
  );
  document.addEventListener("visibilitychange", request, opts);
  const observer = new ResizeObserver(resize);
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) request();
  });
  observer.observe(host);
  intersection.observe(host);
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);
  resize();
  focus(initial);
  return {
    focus,
    zoom: (by: number) => {
      distance = Math.min(5, Math.max(1.6, distance + by));
      request();
    },
    reset: () => {
      distance = 3.25;
      lat = 15;
      lon = 30;
      focus(selected, false);
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
      listener.abort();
      observer.disconnect();
      intersection.disconnect();
      markers.dispose();
      rim?.geometry.dispose();
      rim?.material.dispose();
      texture.dispose();
      for (const obj of [earth, markers, halo]) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
