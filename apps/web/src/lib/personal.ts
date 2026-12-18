import type { ProductAssetClass } from "./product-routes";

export const universe = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "AAPL",
  "NVDA",
  "SPY",
  "QQQ",
  "MSFT",
  "TSLA",
  "JNJ",
  "TTE",
  "TMUS",
  "USO",
];
export const intervals = ["15m", "1h", "4h", "1d"];
export const methods = ["Price action", "Momentum", "Macro events"];
export const markets = ["crypto", "equity", "etf"];
export type Profile = {
  version: 1;
  assets: string[];
  market: string;
  interval: string;
  method: string;
  digest: boolean;
  density: "Focus" | "Pro";
  theme: "dark" | "light";
  onboarded: boolean;
};
export const defaults: Profile = {
  version: 1,
  assets: ["BTCUSDT", "ETHUSDT", "AAPL", "NVDA", "SPY", "TSLA"],
  market: "crypto",
  interval: "4h",
  method: "Price action",
  digest: true,
  density: "Focus",
  theme: "dark",
  onboarded: false,
};
export function parseProfile(input: unknown): Profile | null {
  if (!input || typeof input !== "object") return null;
  const p = input as Profile;
  if (
    Object.keys(p).some((k) => !Object.hasOwn(defaults, k)) ||
    p.version !== 1 ||
    !Array.isArray(p.assets) ||
    !p.assets.length ||
    p.assets.length > universe.length ||
    new Set(p.assets).size !== p.assets.length ||
    !p.assets.every((s) => universe.includes(s)) ||
    !markets.includes(p.market) ||
    !intervals.includes(p.interval) ||
    !methods.includes(p.method) ||
    !["Focus", "Pro"].includes(p.density) ||
    !["light", "dark"].includes(p.theme) ||
    typeof p.digest !== "boolean" ||
    typeof p.onboarded !== "boolean"
  )
    return null;
  return p;
}
export function prioritize<T extends { symbol: string; kind: string }>(rows: T[], p: Profile) {
  const rank = (r: T) =>
    p.assets.includes(r.symbol)
      ? p.assets.indexOf(r.symbol)
      : universe.length + Number(r.kind !== p.market);
  return [...rows].sort((a, b) => rank(a) - rank(b));
}
export type Bar = {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};
export type Series = Record<string, number[][]>;
export type Evidence = {
  links: string[];
  why: string;
  id: string;
  title: string;
  source: string;
  url: string;
  status: string;
  freshness: string;
  observed: string;
  retrieved: string;
  available: string;
  gap: string;
};
export type Instrument = Evidence & {
  symbol: string;
  kind: ProductAssetClass;
  name: string;
  currency: string;
  bars: Bar[];
  price: number | null;
  change: number | null;
  watched: boolean;
  series: Series;
  effective: string;
  panels: Record<string, Evidence[]>;
  hash: string;
};
export type WorldEvent = Evidence & {
  lat: number | null;
  lon: number | null;
  region: string;
  related: string[];
  severity: string;
  precision: string;
  marker: string;
  layer: string;
};
type Row = Record<string, unknown>;
export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
export function evidence(r: Row, id: string, title: string): Evidence {
  return {
    id,
    title,
    links: Array.isArray(r.linked_symbols) ? r.linked_symbols.map(str) : [],
    why: str(r.why_it_matters) || "Independent fixture context",
    source: str(r.provider) || str(r.source),
    url: str(r.source_url),
    status: str(r.source_status),
    freshness: str(r.freshness),
    observed: str(r.observed_at) || str(r.timestamp),
    retrieved: str(r.retrieved_at) || str(r.fetched_at),
    available: str(r.available_at),
    gap: str(r.data_gap) || str(r.caveat),
  };
}
export function eventsFrom(rows: Row[]): WorldEvent[] {
  const seen = new Set<string>();
  const coord = (v: unknown, max: number) => (typeof v === "number" && Math.abs(v) <= max ? v : null);
  return rows.flatMap((r) => {
    const id = str(r.event_id);
    if (!id || seen.has(id)) return [];
    seen.add(id);
    return [
      {
        ...evidence(r, id, str(r.title)),
        marker: str(r.marker_id),
        layer: Array.isArray(r.layer_ids) ? str(r.layer_ids[0]) || "Regional" : "Regional",
        lat: coord(r.lat, 90),
        lon: coord(r.lon, 180),
        region: str(r.region),
        severity: str(r.severity),
        precision: str(r.coordinate_method),
        related: Array.isArray(r.related_asset_node_ids)
          ? r.related_asset_node_ids.map(str).filter(Boolean)
          : [],
      },
    ];
  });
}
export function atTime(events: WorldEvent[], asOf: string) {
  return asOf ? events.filter((e) => Date.parse(e.available) <= Date.parse(asOf)) : events;
}
export function nextAtPoint(events: WorldEvent[], point: WorldEvent, selected: string) {
  const group = events.filter((e) => e.lat === point.lat && e.lon === point.lon);
  return group[(group.findIndex((e) => e.id === selected) + 1) % group.length]?.id ?? point.id;
}
export function globePoint(lat: number, lon: number): [number, number, number] {
  const a = (lat * Math.PI) / 180,
    b = (lon * Math.PI) / 180;
  return [Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b)];
}
export type Spec = {
  schema_version: "1.0.0";
  strategy_id: "orbit-ema";
  version: number;
  symbol: string;
  venue: "SIM";
  intervals: ["4h", "15m"];
  requires: ["closed", "OHLCV"];
  dataset: string;
  mode: "research-only";
  parameters: { bias: number; trigger: number };
  warmup: "3N+1";
  expiry_bars: 1;
  invalidation: "next-close";
  unknown: "block";
  graph: {
    root: "ALL";
    refs: ["bias", "trigger"];
    nodes: {
      id: "bias" | "trigger";
      tf: "4h" | "15m";
      input: "close";
      op: "above" | "crosses-above";
      indicator: "EMA";
      unit: "ticks";
    }[];
  };
};
export type DeskData = {
  template: Spec;
  instruments: Instrument[];
  events: WorldEvent[];
  brief: Evidence[];
  attention: Evidence[];
  gaps: string[];
  portfolio: Evidence[];
  memory: Evidence[];
  news: Evidence[];
  clock: string;
};

export type WorkspaceContext = {
  symbol: string;
  venue: "SIM";
  assetClass: string;
  requested: string;
  effective: string;
  range: number;
  asOf: string;
  mode: "fixture";
  origin: string;
  event: string;
  version?: string;
};
export function atBar(row: Instrument, requested: string, asOf: string, clock: string): Instrument {
  const effective = Object.hasOwn(row.series, requested) ? requested : "1d";
  const cutoff = Math.min(Date.parse(clock), Date.parse(asOf || clock));
  const bars = (row.series[effective] ?? [])
    .filter((b) => b[0] * 1000 <= cutoff)
    .map(([t, o, h, l, c, v]) => ({
      date: new Date(t * 1000).toISOString().replace(".000Z", "Z"),
      open: o / 100,
      high: h / 100,
      low: l / 100,
      close: c / 100,
      volume: v,
    }));
  const last = bars.at(-1),
    previous = bars.at(-2),
    date = last?.date ?? "";
  const step = ({ "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400 } as Record<string, number>)[
    effective
  ];
  const contiguous = last && previous && Date.parse(date) - Date.parse(previous.date) === step * 1000;
  const stale = last && Date.parse(asOf || clock) - Date.parse(date) >= step * 1000;
  return {
    ...row,
    bars,
    effective,
    price: last?.close ?? null,
    change: contiguous ? (last.close / previous.close - 1) * 100 : null,
    observed: date,
    available: date,
    retrieved: date,
    title: row.symbol + " · " + effective + " closed bars",
    freshness: !last ? "Unavailable" : stale ? "Stale simulation" : "Synthetic clock",
    why: "Selected instrument · SIM · " + bars.length + " closed bars",
    gap:
      (requested === effective ? "" : requested + " unavailable · daily proxy. ") +
      "Simulated UTC calendar · no exchange observations. " +
      (last ? "" : "No closed bars."),
  };
}
export function eligible(items: Evidence[], asOf: string) {
  return asOf ? items.filter((x) => Date.parse(x.available) <= Date.parse(asOf)) : items;
}
export function rankEvidence(item: Evidence, asset: string, p: Profile) {
  return (
    Number(item.links.includes(asset)) * 8 +
    Number(item.links.some((s) => p.assets.includes(s))) * 4 +
    Number(p.method === "Macro events" && item.links.length === 0) * 2 +
    Number(!!item.available)
  );
}
