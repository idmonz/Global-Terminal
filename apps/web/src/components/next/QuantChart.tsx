"use client";
import { useEffect, useRef, useState } from "react";
import type { UTCTimestamp } from "lightweight-charts";
import { stamp } from "./model";

export type Observation = number | boolean | null;
export type Node4 = {
  op: string;
  tf: string | null;
  unit: string | Record<string, string>;
  args: number[];
  params: (string | number)[];
};
export type Graph = { nodes: Node4[]; outputs: Record<string, number>; hash: string };
export type Tick = {
  t: number;
  known: number;
  hash: string;
  ohlcv: number[] | null;
  trigger: string | null;
  risk: string;
  values: Record<string, Observation>;
  why: Record<string, string>;
  nav: number | null;
  drawdown: number | null;
  benchmark: number | null;
  orders: {
    id: string;
    position_id: string;
    bar_time: number;
    decision_time: number;
    side: string;
    price: number | null;
    fee: number;
    quantity: number;
    cash: number;
    realized: number;
    reason: string;
  }[];
  trace?: Graph & { values: Observation[]; why: (string | null)[]; witness: Record<string, unknown> };
};
export const colors = ["#53dfce", "#ffbd72", "#ae9af8", "#82bcff", "#f186a0", "#d4df76"];
export const fmt = (v: Observation | undefined, n = 3) =>
  typeof v === "number"
    ? v.toLocaleString("en-US", { maximumFractionDigits: n })
    : v == null
      ? "—"
      : String(v).toUpperCase();

export function QuantChart({
  rows,
  lines,
  selected,
  inspect,
}: {
  rows: Tick[];
  lines: { name: string; unit: string; color: string; pane: string }[];
  selected: Tick;
  inspect: (n: number) => void;
}) {
  const [split, setSplit] = useState<string[]>([]);
  const axis = (line: (typeof lines)[number]) => (split.includes(line.name) ? "own/" + line.name : line.pane);
  const panels = new Set(lines.map(axis).filter((p) => p !== "price")).size;
  const host = useRef<HTMLDivElement>(null),
    callback = useRef(inspect);
  const [hover, focus] = useState<number | null>(null),
    [fail, error] = useState("");
  const controls = useRef<(x: number) => void>(() => {});
  useEffect(() => {
    callback.current = inspect;
  });
  useEffect(() => {
    let closed = false,
      dispose = () => {};
    const el = host.current;
    if (!el || !rows.length) return;
    el.dataset.ready = "false";
    void import("lightweight-charts")
      .then((L) => {
        if (closed) return;
        const grid = { color: "#232b32" };
        const chart = L.createChart(el, {
          autoSize: true,
          layout: {
            background: { type: L.ColorType.Solid, color: "#11171c" },
            textColor: "#a4b2c0",
            fontSize: 11,
            panes: { separatorColor: "#35404a", enableResize: true },
          },
          grid: { vertLines: grid, horzLines: grid },
          rightPriceScale: { borderColor: "#33404a", scaleMargins: { top: 0.12, bottom: 0.14 } },
          timeScale: { timeVisible: true, secondsVisible: false, borderColor: "#35404a", rightOffset: 4 },
          crosshair: { mode: L.CrosshairMode.Normal },
        });
        dispose = () => chart.remove();
        const time = (t: number) => t as UTCTimestamp;
        const candle = chart.addSeries(L.CandlestickSeries, {
          upColor: "#66d5b2",
          downColor: "#ef7f85",
          wickUpColor: "#66d5b2",
          wickDownColor: "#ef7f85",
          borderVisible: false,
        });
        candle.setData(
          rows.map((r) =>
            r.ohlcv
              ? { time: time(r.t), open: r.ohlcv[0], high: r.ohlcv[1], low: r.ohlcv[2], close: r.ohlcv[3] }
              : { time: time(r.t) },
          ),
        );
        L.createSeriesMarkers(
          candle,
          rows
            .filter((r) => r.trigger)
            .map((r) => {
              const buy = r.trigger === "SIGNAL";
              return {
                time: time(r.t),
                position: buy ? "belowBar" : "aboveBar",
                color: buy ? "#7af7cc" : "#faab83",
                shape: buy ? "arrowUp" : "arrowDown",
                text: buy ? "IN" : "OUT",
                size: 1,
              };
            }),
        );
        const volume = chart.addSeries(L.HistogramSeries, {
          priceFormat: { type: "volume" },
          priceScaleId: "vol",
          lastValueVisible: false,
          priceLineVisible: false,
        });
        volume.priceScale().applyOptions({ scaleMargins: { top: 0.88, bottom: 0 } });
        volume.setData(
          rows.map((r) =>
            r.ohlcv && r.ohlcv[4] != null
              ? {
                  time: time(r.t),
                  value: r.ohlcv[4],
                  color: r.ohlcv[3] >= r.ohlcv[0] ? "#225044" : "#66353e",
                }
              : { time: time(r.t) },
          ),
        );
        const panes = new Map<string, number>();
        for (const line of lines) {
          const group = split.includes(line.name) ? "own/" + line.name : line.pane;
          if (group !== "price" && !panes.has(group)) panes.set(group, panes.size + 1);
          const pane = panes.get(group) ?? 0;
          const series = chart.addSeries(
            L.LineSeries,
            {
              color: line.color,
              lineWidth: 2,
              priceLineVisible: false,
              priceFormat: { type: "price", precision: pane ? 4 : 2, minMove: pane ? 0.0001 : 0.01 },
            },
            pane,
          );
          series.setData(
            rows.map((r) => {
              const v = r.values[line.name];
              return typeof v === "number" ? { time: time(r.t), value: v } : { time: time(r.t) };
            }),
          );
        }
        for (const pane of chart.panes().slice(1))
          pane.setHeight(Math.max(84, Math.min(145, Math.floor((el.clientHeight - 185) / panes.size))));
        const index = (t: unknown) => rows.findIndex((x) => x.t === t);
        chart.subscribeClick((e) => {
          const i = index(e.time);
          if (i >= 0) callback.current(i);
        });
        chart.subscribeCrosshairMove((e) => {
          const i = index(e.time);
          focus(i < 0 ? null : i);
        });
        const scale = chart.timeScale();
        scale.fitContent();
        controls.current = (by) => {
          if (!by) scale.fitContent();
          else {
            const range = scale.getVisibleLogicalRange();
            if (range)
              scale.setVisibleLogicalRange({
                from: Math.max(0, Math.min(range.to - 10, range.from + by)),
                to: range.to,
              });
          }
        };
        el.dataset.ready = "true";
      })
      .catch(() => {
        if (!closed) error("Chart unavailable");
      });
    return () => {
      closed = true;
      dispose();
    };
  }, [rows, lines, split]);
  const bar = (hover != null && rows[hover]) || selected;
  return (
    <>
      <div className="qt-read">
        <span>{stamp(bar.t)} UTC</span>
        {["O", "H", "L", "C", "V"].map((label, i) => (
          <span key={label}>
            {label} <b>{fmt(bar.ohlcv?.[i], 2)}</b>
          </span>
        ))}
        <div>
          <button aria-label="Zoom out" onClick={() => controls.current(-40)}>
            −
          </button>
          <button aria-label="Zoom in" onClick={() => controls.current(40)}>
            ＋
          </button>
          <button onClick={() => controls.current(0)}>Fit</button>
        </div>
      </div>
      {fail && <div role="alert">{fail}</div>}
      <div
        ref={host}
        style={{ minHeight: 200 + panels * 110 }}
        className="qt-plot"
        role="img"
        aria-label="SIM OHLCV and calculated study series"
      />
      <div className="qt-row">
        {lines.map((x) => (
          <button
            key={x.name}
            style={{ color: x.color }}
            aria-pressed={split.includes(x.name)}
            title="Toggle independent pane"
            onClick={() =>
              setSplit(split.includes(x.name) ? split.filter((a) => a !== x.name) : [...split, x.name])
            }
          >
            {x.name}　{fmt(bar.values[x.name], 5)}{" "}
            <small>{axis(x).startsWith("own/") ? "Separate" : x.pane} ↕</small>
          </button>
        ))}
      </div>
    </>
  );
}
