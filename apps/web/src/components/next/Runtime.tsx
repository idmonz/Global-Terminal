import { useEffect, useRef, useState, useMemo } from "react";
import type { UTCTimestamp } from "lightweight-charts";
import { overlays, priceRows, stamp, fmt, type Desk, type Trace } from "./model";
function studies(rows: number[][]) {
  return overlays(rows, Math.min(...rows.slice(1).map((row, i) => row[0] - rows[i][0])));
}
type Mark = { node: string; t: number; label: string; hash: string };
type Ledger = {
  result: { ledger: { status: string; bar_time: number; side: string; trace_hash: string }[] };
};
export function LinkedChart({ d }: { d: Desk }) {
  const { version, revision, t } = d.p,
    query = d.r.query,
    key = JSON.stringify([version, revision, t]);
  const [data, set] = useState<{ key: string; bars: number[][]; trace: Trace }>(),
    [failure, error] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    if (version)
      void query("sample", { version, revision, t }, ctrl.signal)
        .then((v) => set({ ...v, key }))
        .catch((e) => {
          if (!ctrl.signal.aborted) error(e.message);
        });
    return () => ctrl.abort();
  }, [key, version, revision, t, query]);
  return data?.key === key ? (
    <div className="linked">
      <Chart
        d={d}
        rows={priceRows(data.bars, t, "15m")}
        peer={[]}
        light={d.light}
        marker={data.trace.state}
      />
    </div>
  ) : (
    <p>{failure || "15m · SIM …"}</p>
  );
}
export function Chart({
  d,
  rows,
  peer,
  light,
  marker,
  pins: supplied,
  onPick,
  zone,
}: {
  d: Desk;
  rows: number[][];
  peer: number[][];
  light: boolean;
  marker: string;
  pins?: Mark[];
  onPick?: (time: number) => void;
  zone?: { low: number; high: number };
}) {
  const { version, t, revision, experiment } = d.p,
    query = d.r.query,
    scope = JSON.stringify([version, t, revision, experiment]);
  const [marks, update] = useState<{ scope: string; events: Mark[]; error?: string }>(),
    [average, selectAverage] = useState<"sma" | "ema">("sma"),
    [visible, toggle] = useState(true),
    [linked, sync] = useState(true),
    [page, turn] = useState(0);
  const primary = useMemo(() => studies(rows), [rows]);
  const jump = useRef(d.go);
  useEffect(() => {
    jump.current = d.go;
  }, [d.go]);
  const selectBar = useRef(onPick);
  useEffect(() => {
    selectBar.current = onPick;
  }, [onPick]);
  const modern = d.version?.spec.schema_version === "3.1.0";
  useEffect(() => {
    if (!version || (!modern && !experiment)) return;
    const ctrl = new AbortController();
    void (async () => {
      const events: Mark[] = modern
        ? (await query("overlay", { version, t, revision }, ctrl.signal)).events
        : [];
      if (experiment) {
        const run: Ledger = await query("record", { key: experiment }, ctrl.signal);
        for (const v of run.result.ledger)
          if (v.status === "FILLED" && v.bar_time <= t)
            events.push({ t: v.bar_time, node: v.side, label: "FILL", hash: v.trace_hash });
      }
      if (!ctrl.signal.aborted) update({ scope, events: events.sort((a, b) => b.t - a.t) });
    })().catch((e) => {
      if (!ctrl.signal.aborted) update({ scope, events: [], error: e.message });
    });
    return () => ctrl.abort();
  }, [version, modern, revision, experiment, t, query, scope]);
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
            (a === rows ? primary : studies(a)).map((v) =>
              v[average] == null
                ? { time: v.time as UTCTimestamp }
                : { time: v.time as UTCTimestamp, value: v[average] },
            ),
          );
          const pins = new Map<number, string[]>();
          for (const v of (a === rows ? supplied : []) ??
            (visible && marks?.scope === scope ? marks.events : [])) {
            const group = pins.get(v.t) || [];
            if (v.label === "FILL") group.unshift(v.node);
            else group.push(v.node);
            pins.set(v.t, group);
          }
          if (a === rows) {
            if (zone)
              for (const level of [zone.low, zone.high])
                series.createPriceLine({
                  price: level / 100,
                  color: "#59b9ac",
                  lineWidth: 1,
                  lineStyle: 2,
                  axisLabelVisible: true,
                  title: "FVG",
                });
            chart.subscribeClick(({ time }) => {
              if (typeof time !== "number") return;
              if (selectBar.current) selectBar.current(time);
              else if (pins.has(time)) jump.current("Markets", { t: time, tf: "15m", experiment: null });
            });
          }
          const dense = pins.size > 24;
          const history = data
            .filter((b) => pins.has(b.time))
            .map((b) => ({
              time: b.time,
              position: "belowBar" as const,
              shape: "circle" as const,
              size: dense ? 0.55 : 1,
              color: light ? "#7144ac" : "#c4aeff",
              text:
                !dense || pins.get(b.time)?.some((v) => v === "BUY" || v === "SELL")
                  ? pins.get(b.time)!.join(" · ")
                  : "",
            }));
          L.createSeriesMarkers(series, [
            ...history,
            ...(marker && data.length && data.at(-1)?.time === t
              ? [
                  {
                    time: data.at(-1)!.time,
                    position: "aboveBar" as const,
                    shape: "circle" as const,
                    color: light ? "#007653" : "#62deca",
                    text: marker,
                  },
                ]
              : []),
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
        if (linked && group.length === 2)
          group.forEach(({ chart }, i) =>
            chart.timeScale().subscribeVisibleTimeRangeChange((range) => {
              if (!range || syncing || closed) return;
              const o = group[1 - i],
                a = o.data;
              const from = Math.max(Number(range.from), a[0].time),
                to = Math.min(Number(range.to), a.at(-1)!.time);
              if (from >= to) return;
              syncing = true;
              try {
                o.chart.timeScale().setVisibleRange({ from: from as UTCTimestamp, to: to as UTCTimestamp });
              } finally {
                syncing = false;
              }
            }),
          );
        group.forEach((v, i) =>
          v.chart.subscribeCrosshairMove((e) => {
            if (syncing) return;
            syncing = true;
            const target = linked ? group[1 - i] : undefined,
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
  }, [rows, peer, light, marker, visible, marks, scope, linked, t, average, primary, supplied, zone]);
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
        V {b[5]}{" "}
        <button onClick={() => selectAverage(average === "sma" ? "ema" : "sma")}>
          {average.toUpperCase()}20
        </button>
        <small>ATR14 · {fmt(primary[index < 0 ? rows.length - 1 : index]?.atr)}</small>
        {peer.length > 0 && (
          <button aria-pressed={linked} onClick={() => sync(!linked)}>
            Sync
          </button>
        )}
        {marks?.scope === scope && (
          <button aria-pressed={visible} onClick={() => toggle(!visible)}>
            Events · {marks.events.length}
          </button>
        )}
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
      {marks?.scope === scope &&
        (marks.error ? (
          <p role="alert">{marks.error}</p>
        ) : (
          <details>
            <summary>
              {d.l("Evidence timeline", "근거 시계열")} · {marks.events.length} · 15m
            </summary>
            <div className="row wrap">
              <button disabled={!page} onClick={() => turn(page - 1)}>
                ←
              </button>
              <button disabled={(page + 1) * 10 >= marks.events.length} onClick={() => turn(page + 1)}>
                →
              </button>
            </div>
            {marks.events.slice(page * 10, page * 10 + 10).map((e, i) => (
              <button
                key={i}
                className="line row"
                onClick={() => d.go("Markets", { t: e.t, tf: "15m", experiment: null })}
              >
                {stamp(e.t)} · {e.label} · {e.node} · {e.hash?.slice(0, 9)} ↗
              </button>
            ))}
          </details>
        ))}
    </>
  );
}
