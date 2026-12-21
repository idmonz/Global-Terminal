import type { Overlay } from "./useRadar";
import { FinanceChart } from "@/components/FinanceChart";
import { useMemo } from "react";
import { eligible, type Evidence, type Instrument } from "@/lib/personal";
import { PriceChart } from "./PriceChart";

export function EvidenceRows({ rows, inspect }: { rows: Evidence[]; inspect: (e: Evidence) => void }) {
  if (!rows.length)
    return (
      <p role="status">No eligible records. Unknown availability is excluded at a selected time.</p>
    );
  return rows.map((r, i) => (
    <button key={r.id + i} className="orbit-item" onClick={() => inspect(r)}>
      <strong>{r.title || "Untitled record"}</strong>
      <small>
        {r.links.join(" · ") || "General context"} / {r.source || "Source unknown"} ·{" "}
        {r.status || "Status unknown"} · {r.freshness || "Age unknown"}
      </small>
      {r.gap && <span>{r.gap}</span>}
    </button>
  ));
}

export function Candles({
  asset,
  range,
  overlay,
}: {
  overlay?: Overlay;
  asset: Instrument;
  range: number;
}) {
  const chart = useMemo(() => {
    const rows = asset.bars.slice(-range);
    const valid = new Set(rows.map((x) => x.date));
    const line = overlay?.filter((x) => valid.has(x.time)) ?? [];
    return {
      markers: line
        .filter((x, i) => x.confirmed && !line[i - 1]?.confirmed)
        .map((x) => ({ time: x.time })),
      title: asset.symbol + " · " + asset.effective + " UTC",
      source_status: "fixture",
      chart_type: "candlestick",
      height_px: 360,
      series: [
        { name: "Close", points: rows.map((b) => ({ x: b.date, y: b.close })) },
        {
          name: line[0]?.indicator ?? "Mean",
          points: line.map((x) => ({ x: x.time, y: Number(x.value) / 100 })),
        },
      ],
      candles: rows.map((b) => ({ ...b, time: b.date })),
      volume: rows.map((b) => ({
        time: b.date,
        value: b.volume,
        direction: b.close < b.open ? "down" : "up",
      })),
    };
  }, [asset, range, overlay]);
  if (!chart.candles.length)
    return (
      <p className="rd-chart-gap" role="status">
        No closed bars available at this time.
      </p>
    );
  return (
    <>
      <FinanceChart chart={chart} />
      {!!chart.series[1].points.length && (
        <small data-overlay={chart.markers.length}>
          {chart.series[1].name} · 15m / 0.01 tick · {chart.markers.length} confirmed runs in view
        </small>
      )}
      <details>
        <summary>OHLCV table · {chart.candles.length} bars · UTC</summary>
        <div className="orbit-table" tabIndex={0} role="region" aria-label="Closed bars">
          <table>
            <thead>
              <tr>
                {["Close UTC", "Open", "High", "Low", "Close", "Volume"].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {chart.candles
                .slice()
                .reverse()
                .map((b) => (
                  <tr key={b.date}>
                    <th>{b.date}</th>
                    <td>{b.open}</td>
                    <td>{b.high}</td>
                    <td>{b.low}</td>
                    <td>{b.close}</td>
                    <td>{b.volume}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
export function MarketPanel({
  overlay,
  asset,
  pro,
  tab,
  pick,
  asOf,
  news,
  inspect,
  range,
}: {
  asset: Instrument;
  overlay?: Overlay;
  pro: boolean;
  tab: string;
  pick: (tab: string) => void;
  asOf: string;
  news: Evidence[];
  inspect: (e: Evidence) => void;
  range: number;
}) {
  return (
    <>
      <div className="orbit-tabs">
        {["Chart", "Derivatives", "Financials", "News"].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => pick(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === "Chart" ? (
        pro ? (
          <Candles asset={asset} range={range} overlay={overlay} />
        ) : (
          <PriceChart key={asset.symbol + asset.effective} bars={asset.bars} />
        )
      ) : (
        <>
          <EvidenceRows rows={eligible(asset.panels[tab] ?? [], asOf)} inspect={inspect} />
          {tab === "News" && (
            <>
              <h3>Market news · independent of symbol</h3>
              <EvidenceRows rows={eligible(news, asOf)} inspect={inspect} />
            </>
          )}
        </>
      )}
    </>
  );
}
