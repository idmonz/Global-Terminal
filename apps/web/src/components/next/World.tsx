import { useState, useEffect, useMemo, useRef } from "react";
import { Globe2, Layers, Pause, Play } from "lucide-react";
import { FlatMap } from "../personal/World";
import type { mountScene } from "../personal/scene";
import { epoch, stamp, detached, type Desk } from "./model";
export default function World({ d }: { d: Desk }) {
  const { p, go, data, l, s } = d,
    host = useRef<HTMLDivElement>(null),
    scene = useRef<ReturnType<typeof mountScene> | null>(null);
  const [space, set] = useState<boolean | null>(null),
    [err, fail] = useState(""),
    [distance, radius] = useState(3.25),
    [layers, open] = useState(true),
    [panel, show] = useState(true),
    [skip, toggle] = useState<string[]>([]),
    [play, run] = useState(false);
  const events = useMemo(
    () =>
      data.events
        .filter((v) => epoch(v.available) <= p.t && !skip.includes(v.layer))
        .sort((a, b) => epoch(b.available) - epoch(a.available)),
    [data, p.t, skip],
  );
  const grid = distance <= 2.5 ? 5 : distance < 3.25 ? 10 : distance <= 4 ? 20 : 40;
  function zoom(by: number) {
    scene.current?.zoom(by);
    radius((v) => Math.min(5, Math.max(1.6, v + by)));
  }
  const regions = new Map<string, typeof events>();
  for (const e of events) {
    const key =
      e.lat === null || e.lon === null
        ? "unlocated"
        : Math.floor(e.lat / grid) + "/" + Math.floor(e.lon / grid);
    regions.set(key, [...(regions.get(key) || []), e]);
  }
  const active = events.find((v) => v.id === p.event) || events.find((v) => v.lat !== null) || events[0];
  const id = active?.id || "";
  const choose = (event: string) => {
    go("World", { event }, true);
    show(true);
  };
  const currentDistance = useRef(distance);
  const callback = useRef(choose);
  useEffect(() => {
    callback.current = choose;
    currentDistance.current = distance;
  });
  useEffect(() => {
    const timer = setTimeout(() => {
      if (space === null) set(window.innerWidth >= 768);
    }, 0);
    return () => clearTimeout(timer);
  }, [space]);
  useEffect(() => {
    if (!space) return;
    let valid = true;
    import("../personal/scene")
      .then(({ mountScene }) => {
        if (!valid || !host.current) return;
        scene.current = mountScene(
          host.current,
          events,
          "",
          (id) => callback.current(id),
          (msg) => {
            fail(msg);
            set(false);
          },
          true,
        );
        scene.current.focus(host.current.dataset.focus || "");
        scene.current.zoom(currentDistance.current - 3.25);
      })
      .catch(() => {
        if (valid) {
          set(false);
          fail("WebGL2 unavailable");
        }
      });
    return () => {
      valid = false;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [space, events]);
  useEffect(() => {
    scene.current?.focus(id);
  }, [id]);
  function jump(t: number) {
    go("World", { t, event: "", experiment: null }, true);
  }
  useEffect(() => {
    if (!play) return;
    const t = setTimeout(() => {
      const later = data.events
        .map((e) => epoch(e.available))
        .sort((a, b) => a - b)
        .find((v) => v > p.t);
      if (later) go("World", { t: later, event: "", experiment: null }, true);
      else run(false);
    }, 1500);
    return () => clearTimeout(t);
  }, [play, data, go, p.t]);
  const symbol = active?.related.includes("index:sp500")
    ? "SPY"
    : active?.related.includes("commodity:wti-crude")
      ? "USO"
      : active?.links.find((x) => data.instruments.some((a) => a.symbol === x));
  return (
    <main className="atlas">
      <div className="geo" data-focus={id} ref={host}>
        {!space && <FlatMap events={events} id={id} select={choose} />}
      </div>
      <section className="float layer">
        <div className="row wrap">
          <button onClick={() => open(!layers)}>
            <Layers />
            {l("Layers", "레이어")}
          </button>
          <button
            onClick={() => {
              set(!space);
              fail("");
            }}
          >
            <Globe2 />
            {space ? "2D" : "3D"}
          </button>
        </div>
        {space && (
          <div className="row">
            <button onClick={() => zoom(-0.25)}>＋</button>
            <button onClick={() => zoom(0.25)}>−</button>
            <button
              onClick={() => {
                scene.current?.reset();
                radius(3.25);
              }}
            >
              {l("Reset", "초기화")}
            </button>
          </div>
        )}
        {err && <p>{err}</p>}
        {layers && (
          <div className="layers">
            {[...new Set(data.events.map((v) => v.layer))].map((v) => (
              <button
                key={v}
                aria-pressed={!skip.includes(v)}
                onClick={() => toggle(skip.includes(v) ? skip.filter((k) => k !== v) : [...skip, v])}
              >
                {skip.includes(v) ? "○" : "●"} {v}
              </button>
            ))}
            <small>{l("Amber · approximate SIM events", "황색 · 합성 근사 좌표")}</small>
            <small>Natural Earth · {l("Illustrative relief", "도식화 지형")}</small>
          </div>
        )}
      </section>
      <section className="float info">
        <button onClick={() => show(!panel)}>
          {l("Events", "사건")} · {events.length}　{panel ? "−" : "＋"}
        </button>
        {panel &&
          (active ? (
            <>
              <em>SIM · {active.layer}</em>
              <h2>{active.title}</h2>
              {["Offshore supply interruption", "Terminal throughput review"].includes(active.title) && (
                <a
                  className="fi-go"
                  href={
                    "?mode=fixture&desk=Markets&lens=oil&layout=Event&asOf=" +
                    epoch(active.available) +
                    "&source=" +
                    (active.title === "Offshore supply interruption" ? "scenario-v1-04" : "scenario-v1-08") +
                    "-World-1"
                  }
                >
                  Supply chain · SIM ↗
                </a>
              )}
              <p>
                {active.region}　{active.lat ?? "—"}° / {active.lon ?? "—"}°
              </p>
              <small>
                {active.source} · {active.precision}
              </small>
              <small>{active.available}</small>
              <div className="line">
                <small>{l("Static proxy · no causal evidence", "고정 프록시 · 인과 근거 없음")}</small>
                {active.related.join(", ")}
                {symbol && (
                  <button className="cta" onClick={() => go("Markets", { ...detached, symbol, tf: "1d" })}>
                    → {symbol}
                  </button>
                )}
              </div>
              <details className="line relations">
                <summary>{l("Research graph", "연구 관계도")} ↗</summary>
                <p>
                  SIM · {active.region} → {active.layer}
                </p>
                <small>
                  {l("Static proxy · hypothesis only", "고정 프록시 · 가설")} → {symbol || "—"}
                </small>
                {symbol &&
                  s.research.portfolios?.map(
                    (b) =>
                      b.holdings.some((h) => h.symbol === symbol) && (
                        <button key={b.key} onClick={() => go("Portfolio")}>
                          {b.name} · {symbol} ↗
                        </button>
                      ),
                  )}
                {s.items
                  .filter((a) => a.symbol === symbol)
                  .map((a) => (
                    <button
                      key={a.id}
                      onClick={() =>
                        go("Radar", {
                          ...detached,
                          symbol: a.symbol,
                          version: a.version.hash,
                          activation: a.id,
                        })
                      }
                    >
                      {a.strategy} ↗
                    </button>
                  ))}
                <p>{l("No observed causal link. Procedural terrain.", "인과 근거 없음 · 절차적 지형")}</p>
              </details>
              <p>
                {s.items.filter((a) => a.enabled && a.symbol === symbol).length}{" "}
                {l("linked strategies", "연결 전략")}
              </p>
              <details className="line">
                <summary>
                  {l("Spatial groups", "공간 그룹")} · {regions.size} / {grid}°
                </summary>
                {[...regions].map(([key, group]) => (
                  <details key={key}>
                    <summary>
                      {key === "unlocated" ? l("Unknown location", "위치 미상") : group[0].region} ·{" "}
                      {group.length}
                    </summary>
                    {group.map((e) => (
                      <button className="line" key={e.id} onClick={() => choose(e.id)}>
                        {e.title}
                      </button>
                    ))}
                  </details>
                ))}
              </details>
              {events.map((e) => (
                <button className="line" key={e.id} aria-pressed={e.id === id} onClick={() => choose(e.id)}>
                  {e.available.slice(5, 10)}　 {e.region} · {e.title}
                </button>
              ))}
            </>
          ) : (
            <p>{l("No known events", "가용 사건 없음")}</p>
          ))}
      </section>
      <div className="float timeline row">
        <button
          aria-label="Playback"
          onClick={() => {
            if (
              !play &&
              p.t >=
                epoch(
                  data.events
                    .map((v) => v.available)
                    .sort()
                    .at(-1)!,
                )
            )
              jump(d.start + 900);
            run(!play);
          }}
        >
          {play ? <Pause /> : <Play />}
        </button>
        <input
          type="range"
          aria-label="Knowledge time"
          min={d.start + 900}
          max={d.end}
          step={900}
          value={p.t}
          onChange={(e) => {
            run(false);
            jump(+e.target.value);
          }}
        />
        <small>{stamp(p.t)} UTC</small>
      </div>
    </main>
  );
}
