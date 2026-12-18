import { useEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw, Globe2, Map as MapIcon, ArrowUpRight } from "lucide-react";
import land from "@/lib/land.json";
import { type WorldEvent, type Evidence } from "@/lib/personal";
import type { mountScene } from "./scene";

export function FlatMap({
  events,
  id,
  select,
}: {
  events: WorldEvent[];
  id: string;
  select?: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  useEffect(() => {
    const el = host.current!;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const groups: WorldEvent[][] = [];
  for (const event of events) {
    if (event.lat === null || event.lon === null) continue;
    const cluster = groups.find(
      ([p]) =>
        (Math.max(Math.abs(p.lon! - event.lon!), Math.abs(p.lat! - event.lat!)) * width) / 360 <
        (select ? 48 : 13),
    );
    if (cluster) cluster.push(event);
    else groups.push([event]);
  }
  return (
    <div className="pc-flat" ref={host}>
      <svg viewBox="0 0 3600 1800" aria-hidden="true">
        <defs>
          <pattern id="latlon" width="150" height="150" patternUnits="userSpaceOnUse">
            <path d="M0 150V0H150" fill="none" stroke="var(--grid)" strokeWidth="3" />
          </pattern>
        </defs>
        <path d={land} fillRule="evenodd" fill="var(--land)" stroke="var(--coast)" strokeWidth="3" />
        <rect width="3600" height="1800" fill="url(#latlon)" />
      </svg>
      {groups.map((group) => {
        const p = group[0];
        const active = group.findIndex((x) => x.id === id);
        const style = { left: (180 + p.lon!) / 3.6 + "%", top: (90 - p.lat!) / 1.8 + "%" };
        return select ? (
          <button
            key={p.id}
            style={style}
            aria-pressed={active >= 0}
            aria-label={"Cycle events · " + [...new Set(group.map((v) => v.region))].join(", ")}
            onClick={() => select(group[(active + 1) % group.length].id)}
          >
            <i />
            {group.length > 1 && <b>{group.length}</b>}
          </button>
        ) : (
          <i style={style} key={p.id} />
        );
      })}
    </div>
  );
}

export function Facts({ item }: { item: Evidence }) {
  return (
    <div className="pc-facts">
      <dl>
        {[
          ["Source", item.source],
          ["Status", item.status],
          ["Freshness", item.freshness],
          ["Observed", item.observed],
          ["Retrieved", item.retrieved],
          ["Available", item.available],
          ["Source URL", item.url],
          ["Rights", "Local demo only"],
        ].map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value || "Unknown"}</dd>
          </div>
        ))}
      </dl>
      <p>{item.gap || "No coverage statement supplied."}</p>
    </div>
  );
}

export function World({
  events,
  id,
  select,
  assetHref,
  publicUrl,
  compareHref,
  enabled,
}: {
  events: WorldEvent[];
  id: string;
  select: (id: string) => void;
  assetHref: string;
  publicUrl: string;
  compareHref: (symbol: string) => string | null;
  enabled: boolean;
}) {
  const [copied, setCopied] = useState("");
  const [spatial, setSpatial] = useState(false);
  const [error, setError] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof mountScene> | null>(null);
  const current = useRef({ id, select });
  useEffect(() => {
    current.current = { id, select };
    scene.current?.focus(id);
  }, [id, select]);
  useEffect(() => {
    if (!spatial) return;
    let alive = true;
    function fail(reason: string) {
      if (alive) {
        setError(reason + " · Showing 2D");
        setSpatial(false);
      }
    }
    import("./scene")
      .then(({ mountScene }) => {
        if (!alive || !host.current) return;
        scene.current = mountScene(
          host.current,
          events,
          current.current.id,
          (key) => current.current.select(key),
          fail,
        );
      })
      .catch(() => fail("WebGL2 or scene unavailable"));
    return () => {
      alive = false;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [spatial, events]);
  const selected = events.find((e) => e.id === id);
  return (
    <div className="pc-columns pc-world">
      <div>
        <section>
          <div className="pc-row pc-head">
            <h2>Event atlas</h2>
            <div className="pc-switch">
              <button
                aria-pressed={!spatial}
                onClick={() => {
                  setSpatial(false);
                  setError("");
                }}
              >
                <MapIcon />
                2D
              </button>
              {enabled && (
                <button
                  aria-pressed={spatial}
                  onClick={() => {
                    setError("");
                    setSpatial(true);
                  }}
                >
                  <Globe2 />
                  Spatial
                </button>
              )}
            </div>
          </div>
          {error && (
            <p className="pc-alert" role="status">
              {error}
            </p>
          )}
          <div className="pc-stage">
            {spatial ? (
              <>
                <div className="pc-host" ref={host}>
                  <span>Loading globe…</span>
                </div>
                <div className="pc-tools">
                  {[
                    ["Zoom in", -0.35],
                    ["Zoom out", 0.35],
                    ["Reset view", 0],
                  ].map(([name, n], i) => (
                    <button
                      key={name}
                      aria-label={String(name)}
                      onClick={() => (n ? scene.current?.zoom(Number(n)) : scene.current?.reset())}
                    >
                      {i === 0 ? <Plus /> : i === 1 ? <Minus /> : <RotateCcw />}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <FlatMap events={events} id={id} select={select} />
            )}
          </div>
          <div className="pc-row pc-foot">
            <span>Natural Earth · 1:110m · amber proxy · ring selected · count grouped</span>
            <span>{spatial ? "Drag to orbit · " : ""}Select a point to cycle events</span>
          </div>
        </section>
        <section>
          <div className="pc-row pc-head">
            <h2>Event catalog</h2>
            <small>{events.length} records</small>
          </div>
          {!events.length && <p>No events with known availability in this window.</p>}
          {events.map((e) => (
            <button
              className="pc-event"
              key={e.id}
              data-event={e.id}
              aria-pressed={e.id === id}
              onClick={() => {
                select(e.id);
                scene.current?.focus(e.id);
              }}
            >
              <span>{e.region || "Unlocated"}</span>
              {e.title}
              <ArrowUpRight />
            </button>
          ))}
        </section>
      </div>
      <section className="pc-inspector" aria-live="polite" data-event-detail={selected?.id}>
        <h2>Event evidence</h2>
        {selected ? (
          <>
            <small>
              {selected.layer} · {selected.marker || selected.id}
            </small>
            <h3>{selected.title}</h3>
            <p>
              {selected.lat === null || selected.lon === null
                ? "Location unknown"
                : selected.lat + "°, " + selected.lon + "°"}{" "}
              · {selected.precision || "Precision unknown"}
            </p>
            <Facts item={selected} />
            <button
              className="pc-link"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(new URL(publicUrl, location.origin).href);
                  setCopied(publicUrl);
                } catch {
                  setCopied("error");
                }
              }}
            >
              {copied === publicUrl
                ? "Link copied"
                : copied === "error"
                  ? "Clipboard unavailable"
                  : "Copy public link"}
            </button>
            <h3>Related themes</h3>
            <p>Hypotheses only · no observed impact</p>
            <div className="pc-tags">
              {selected.related.map((r) => (
                <span key={r}>{r.split(":").pop()?.replaceAll("_", " ")}</span>
              ))}
            </div>
            {[
              ["index:sp500", "SPY"],
              ["commodity:wti-crude", "USO"],
              ["crypto_pair:btcusd", "BTCUSDT"],
            ].map(([theme, symbol]) => {
              const href = compareHref(symbol);
              return href && selected.related.includes(theme) ? (
                <a className="pc-link" href={href} key={theme}>
                  Explore {symbol} · proxy for {theme.split(":")[1]} <ArrowUpRight />
                </a>
              ) : null;
            })}
            <a className="pc-link" href={assetHref}>
              Return to selected asset <ArrowUpRight />
            </a>
          </>
        ) : (
          <p>Select an event with available evidence.</p>
        )}
        {selected?.marker && !id.startsWith("scenario-") ? (
          <a
            className="pc-link"
            href={"/?view=war-room-map&mode=fixture&event=" + encodeURIComponent(selected.marker)}
          >
            Classic Leaflet map <ArrowUpRight />
          </a>
        ) : (
          <small>Scenario unavailable on Classic</small>
        )}
      </section>
    </div>
  );
}
