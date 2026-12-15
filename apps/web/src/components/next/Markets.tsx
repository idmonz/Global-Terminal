import { useEffect, useRef, useState } from "react";
import type { UTCTimestamp } from "lightweight-charts";
import { Universe, Proof } from "./Home";
import { priceRows, fmt, stamp, tf, bars, type Desk, type Trace, type Revision } from "./model";
type Sample = { bars: number[][]; trace: Trace; known_at: number; dataset: string };
type Branch = Revision & {
  diff: {
    changes: { time: number; before: string; after: string; kind: string }[];
    affected: unknown[];
  };
};
function Canvas({
  rows,
  peer,
  light,
  marker,
}: {
  rows: number[][];
  peer: number[][];
  light: boolean;
  marker: string;
}) {
  const stage = useRef<HTMLDivElement>(null),
    other = useRef<HTMLDivElement>(null),
    [index, cursor] = useState(-1),
    [err, error] = useState(false);
  const move = useRef<(op: string) => void>(() => {});
  useEffect(() => {
    let closed = false,
      release = () => {};
    void import("lightweight-charts")
      .then((L) => {
        if (closed || !stage.current || !rows.length) return;
        const build = (el: HTMLDivElement, a: number[][]) => {
          const grid = { color: light ? "#ebebeb" : "#222426" },
            up = light ? "#187444" : "#b3e777",
            down = light ? "#b62347" : "#f37882";
          const chart = L.createChart(el, {
            autoSize: true,
            layout: {
              background: { color: light ? "#ffffff" : "#101113" },
              textColor: light ? "#313437" : "#c0c2c4",
              fontSize: 11,
            },
            grid: { vertLines: grid, horzLines: grid },
            timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 3 },
            crosshair: { mode: L.CrosshairMode.Normal },
          });
          const data = a.map(([t, o, h, l, c]) => ({
            time: t as UTCTimestamp,
            open: o / 100,
            high: h / 100,
            low: l / 100,
            close: c / 100,
          }));
          const series = chart.addSeries(L.CandlestickSeries, {
            upColor: up,
            downColor: down,
            wickUpColor: up,
            wickDownColor: down,
            borderVisible: false,
          });
          series.setData(data);
          series.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.26 } });
          const vol = chart.addSeries(L.HistogramSeries, {
            priceScaleId: "volume",
            priceFormat: { type: "volume" },
            lastValueVisible: false,
            priceLineVisible: false,
          });
          vol.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
          vol.setData(
            data.map((v, i) => ({
              time: v.time,
              value: a[i][5],
              color: (v.close >= v.open ? up : down) + "88",
            })),
          );
          const avg = chart.addSeries(L.LineSeries, {
            lineWidth: 1,
            color: light ? "#8246cb" : "#c5a5ff",
            priceLineVisible: false,
            lastValueVisible: false,
          });
          avg.setData(
            data.slice(19).map((v, i) => ({
              time: v.time,
              value: data.slice(i, i + 20).reduce((x, y) => x + y.close, 0) / 20,
            })),
          );
          if (marker && data.length)
            L.createSeriesMarkers(series, [
              {
                time: data.at(-1)!.time,
                position: "aboveBar",
                shape: "circle",
                color: light ? "#007653" : "#62deca",
                text: marker,
              },
            ]);
          const reset = () =>
            chart.timeScale().setVisibleLogicalRange({
              from: Math.max(0, a.length - Math.floor(el.clientWidth / 7)),
              to: a.length + 3,
            });
          reset();
          el.dataset.ready = "true";
          return { chart, series, data, reset };
        };
        const group = [build(stage.current, rows)];
        if (other.current && peer.length) group.push(build(other.current, peer));
        let syncing = false;
        group.forEach((v, i) =>
          v.chart.subscribeCrosshairMove((e) => {
            if (syncing) return;
            syncing = true;
            const target = group[1 - i],
              time = Number(e.time);
            if (!time) {
              cursor(-1);
              target?.chart.clearCrosshairPosition();
            } else {
              cursor(rows.findLastIndex((b) => b[0] <= time));
              const pt = target?.data.findLast((b) => b.time <= time);
              if (target && pt) target.chart.setCrosshairPosition(pt.close, pt.time, target.series);
            }
            syncing = false;
          }),
        );
        move.current = (op) =>
          group.forEach((v) => {
            const a = v.chart.timeScale(),
              range = a.getVisibleLogicalRange();
            if (op === "reset" || !range) return v.reset();
            const n = range.to - range.from,
              delta = op === "←" ? -8 : op === "→" ? 8 : 0;
            a.setVisibleLogicalRange({
              from: range.from + delta + (op === "+" ? 0.2 * n : op === "−" ? -0.25 * n : 0),
              to: range.to + delta,
            });
          });
        release = () => group.forEach((v) => v.chart.remove());
      })
      .catch(() => {
        if (!closed) error(true);
      });
    return () => {
      closed = true;
      release();
    };
  }, [rows, peer, light, marker]);
  const b = rows[index] || rows.at(-1);
  if (!b || err) return <p role="alert">{err ? "Renderer unavailable" : "No eligible closed bars"}</p>;
  return (
    <>
      <div className="row wrap">
        <small>{stamp(b[0])} UTC</small>
        {["O", "H", "L", "C"].map((x, i) => (
          <span key={x}>
            {x} {fmt(b[i + 1] / 100)}
          </span>
        ))}{" "}
        V {b[5]} <em>SMA20</em>
        <div className="row push">
          {["←", "→", "−", "+", "reset"].map((v) => (
            <button key={v} onClick={() => move.current(v)}>
              {v}
            </button>
          ))}
        </div>
      </div>
      <div className={"charts " + (peer.length ? "pair" : "")}>
        <div ref={stage} className="plot" />
        {peer.length > 0 && <div className="plot" ref={other} />}
      </div>
      <input
        type="range"
        aria-label="Candle"
        value={index < 0 ? rows.length - 1 : index}
        max={rows.length - 1}
        min={0}
        onChange={(e) => cursor(+e.target.value)}
      />
    </>
  );
}
export default function Markets({ d }: { d: Desk }) {
  return <Market key={JSON.stringify(d.p)} d={d} />;
}
function Market({ d }: { d: Desk }) {
  const { asset, p, r, l, go, s, light, version } = d,
    [sample, set] = useState<Sample>(),
    [branch, revision] = useState<Branch>(),
    [split, toggle] = useState(false),
    [tab, select] = useState(0),
    [hide, collapse] = useState(false),
    [close, tick] = useState(""),
    [width, resize] = useState(334);
  const act = r.act;
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const stored = JSON.parse(localStorage.getItem("orbit.layout") || "{}");
        if (stored.width >= 280 && stored.width <= 540) resize(stored.width);
        collapse(stored.hide === true);
      } catch {}
      if (!p.version) return;
      const value = (await act("sample", { version: p.version, revision: p.revision, t: p.t })) as
        | Sample
        | undefined;
      if (active && value) set(value);
      if (active && p.revision && value) {
        const v = (await act("record", { key: p.revision })) as Branch | undefined;
        if (active) revision(v);
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [act, p]);
  const frame = asset.series["15m"] ? p.tf : "1d",
    raw = sample?.bars || (p.revision ? [] : asset.series["15m"]),
    rows = raw ? priceRows(raw, p.t, frame) : bars(asset, p.t, frame);
  const peer = frame === "15m" ? "1h" : "15m",
    last = rows.at(-1),
    native = raw?.findLast((v) => v[0] <= p.t);
  const current = s.research.revisions.filter((v) => v.version === p.version);
  function layout(w: number, h: boolean) {
    resize(w);
    collapse(h);
    localStorage.setItem("orbit.layout", JSON.stringify({ width: w, hide: h }));
  }
  async function amend() {
    if (!native) return;
    const v = (await act("revise", {
      version: p.version,
      parent: p.revision,
      t: native[0],
      close: Number(close),
    })) as Branch | undefined;
    if (v) go("Markets", { revision: v.key, experiment: null, activation: null, episode: "" });
  }
  return (
    <main
      className="split market"
      style={{ gridTemplateColumns: hide ? "1fr" : "minmax(0,1fr) " + width + "px" }}
    >
      <section className="pad">
        <div className="row wrap">
          <h2>
            {asset.symbol}　{fmt(last ? last[4] / 100 : null)}
          </h2>
          <small>
            SIM · {asset.currency} · {asset.kind} / {frame}
          </small>
          {tf.map((x) => (
            <button
              key={x}
              aria-pressed={x === frame}
              disabled={!raw && x !== "1d"}
              onClick={() => go("Markets", { tf: x })}
            >
              {x}
            </button>
          ))}
          {raw && (
            <button aria-pressed={split} onClick={() => toggle(!split)}>
              Split · {peer}
            </button>
          )}
          <button className="push" onClick={() => layout(width, !hide)}>
            {hide ? l("Show dock", "패널 열기") : l("Focus", "집중")}
          </button>
        </div>
        {p.version && !sample ? (
          <p>{l("Waiting for exact sample", "해당 시점 데이터 대기")}</p>
        ) : (
          <Canvas
            rows={rows}
            peer={split ? priceRows(raw, p.t, peer) : []}
            light={light}
            marker={
              sample?.trace && last && Date.parse(sample.trace.time) === last[0] * 1000
                ? sample.trace.state
                : ""
            }
          />
        )}
        {last &&
          p.t - last[0] >= ({ "1d": 86400, "4h": 14400, "1h": 3600, "15m": 900 }[frame] || 900) && (
            <p role="alert">STALE · {stamp(last[0])}</p>
          )}
        <div className="row wrap line">
          {[
            l("Candles", "캔들"),
            l("Revisions", "데이터 정정"),
            l("Derivatives", "파생"),
            l("Source", "출처"),
          ].map((v, i) => (
            <button key={v} aria-pressed={tab === i} onClick={() => select(i)}>
              {v}
            </button>
          ))}
          {version && (
            <button className="cta push" onClick={() => go("Lab")}>
              Lab ↗
            </button>
          )}
        </div>
        {tab === 0 && (
          <div className="scroll" tabIndex={0} role="region" aria-label="OHLCV">
            <table>
              <thead>
                <tr>
                  {["UTC", "Open", "High", "Low", "Close", "Volume"].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows
                  .slice(-12)
                  .reverse()
                  .map((b) => (
                    <tr key={b[0]}>
                      <td>{stamp(b[0])}</td>
                      {b.slice(1).map((v, i) => (
                        <td key={i}>{i === 4 ? v : fmt(v / 100)}</td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
        {tab === 1 &&
          (version && native ? (
            <div className="stack">
              <p>
                {l(
                  "New offline branch · 15m close in integer ticks",
                  "별도 오프라인 분기 · 15분 종가 정수 틱",
                )}{" "}
                {native[4]} · {native[3]}–{native[2]}
              </p>
              <div className="row wrap">
                <input
                  aria-label="Ticks"
                  type="number"
                  value={close}
                  onChange={(e) => tick(e.target.value)}
                />
                <button className="cta" onClick={amend}>
                  {l("Compare revision", "정정 비교")}
                </button>
                <button onClick={() => go("Markets", { revision: null, experiment: null })}>
                  {l("Original", "원본")}
                </button>
              </div>
              {current.map((v) => (
                <button
                  key={v.key}
                  onClick={() => go("Markets", { revision: v.key, experiment: null, activation: null })}
                >
                  {v.dataset.slice(0, 10)} · {v.changed_count} Δ
                </button>
              ))}
            </div>
          ) : (
            <p>{l("Select a published version first.", "저장된 버전을 선택하세요.")}</p>
          ))}
        {branch && (
          <div className="line">
            <h2>
              {branch.changed_count} Δ · {new Date(branch.known_at * 1000).toISOString()}
            </h2>
            <p>
              {stamp(branch.t)} · {branch.parent?.slice(0, 8) || "v1"} → {branch.dataset.slice(0, 8)} ·{" "}
              {branch.close} ticks
            </p>
            {branch.diff.changes.slice(0, 12).map((v) => (
              <button key={v.time} onClick={() => go("Markets", { t: v.time })}>
                {stamp(v.time)}　{v.before} → {v.after} · {v.kind}
              </button>
            ))}
            <details>
              <summary>Lineage</summary>
              <pre>{JSON.stringify(branch.diff, null, 2)}</pre>
            </details>
          </div>
        )}
        {tab === 2 && <p>OI / Funding · BLOCKED_RIGHTS</p>}
        {tab === 3 && (
          <p>
            {asset.url} · {sample?.dataset || asset.hash} · SIM UTC ·{" "}
            {l("No exchange observations", "거래소 관측 없음")}
          </p>
        )}
      </section>
      {!hide && (
        <section className="dock">
          <input
            aria-label="Dock width"
            className="wide"
            type="range"
            min="280"
            max="540"
            value={width}
            onChange={(e) => layout(+e.target.value, false)}
          />
          {sample && (
            <>
              <Proof d={d} trace={sample.trace} />
              <small>
                {l("Knowledge", "지식 시점")} · {new Date(sample.known_at * 1000).toISOString()}
              </small>
              <button onClick={() => go("Copilot")}>Copilot ↗</button>
            </>
          )}
          <Universe d={d} full />
        </section>
      )}
    </main>
  );
}
