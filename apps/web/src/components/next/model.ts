import type { DeskData, Instrument } from "@/lib/personal";
import type { RadarClient, Setup } from "../personal/useRadar";
export const screens = [
  "Home",
  "Markets",
  "Radar",
  "Studio",
  "Lab",
  "World",
  "Portfolio",
  "Memory",
  "Copilot",
  "Profile",
] as const;
export type Screen = (typeof screens)[number];
export const tf = ["15m", "1h", "4h", "1d"];
export const unit = (s: string) => [900, 3600, 14400, 86400][tf.indexOf(s)];
export const cryptoList = ["BTCUSDT", "ETHUSDT", "SOLUSDT"];
export const epoch = (s: string) => Date.parse(s) / 1000;
export const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16);
export const stamp = (t: number) => iso(t).replace("T", " ");
export const fmt = (n?: number | null, d = 2) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const save = (name: string, obj: unknown) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
export type NodeSpec = {
  id: string;
  type: string;
  kind?: string;
  direction?: string;
  left?: number;
  right?: number;
  min_gap?: number;
  cooldown?: number;
  ttl?: number;
  multiple_bps?: number;
  location_bps?: number;
  children?: NodeSpec[];
  bars?: number;
  tf?: string;
  indicator?: string;
  period?: number;
  field?: string;
  unit?: "ticks";
  value?: number;
  op?: string;
};
export type Spec = {
  schema_version: "3.0.0" | "3.1.0";
  strategy_id: string;
  title: string;
  symbol: string;
  version: number;
  cadence: string;
  requires: Record<string, string>;
  root: NodeSpec;
};
export type Published = { hash: string; spec: Spec };
export type Selection = {
  version: string;
  activation: string | null;
  t: number;
  experiment: string | null;
  revision: string | null;
  tf: string;
};
export type Place = Selection & {
  view: Screen;
  symbol: string;
  event: string;
  episode: string;
  origin: Screen;
};
export const detached = { version: "", activation: null, experiment: null, revision: null, episode: "" };
export const selection = (p: Place): Selection => ({
  version: p.version,
  activation: p.activation,
  t: p.t,
  tf: p.tf,
  experiment: p.experiment,
  revision: p.revision,
});
export const pick = (v: Published) => ({
  ...detached,
  version: v.hash,
  symbol: v.spec.symbol,
  tf: v.spec.cadence || "15m",
});
export type MatchRef = {
  node: string;
  matched_at: number;
  origin: number;
  available_at: number;
  hash: string;
  sources: string[];
};
export type Draft = {
  key: string;
  n: number;
  spec: Spec;
  base: string | null;
  updated: string;
  valid: boolean;
  error: string;
};
export type Book = {
  key: string;
  n: number;
  name: string;
  csv: string;
  holdings: { symbol: string; quantity: string; cost: string }[];
};
export type Trace = {
  time: string;
  state: string;
  truth?: string;
  reason?: string;
  nodes?: { id: string; type: string; state: string; witness?: Trace["trace"][number]["witness"] }[];
  trace: {
    id: string;
    state: string;
    interval: string;
    expected: string;
    unit: string;
    reason: string;
    actual: null | { left?: string; right?: string; close?: number; average?: string };
    available_at?: string;
    witness?: {
      start: number;
      end: number;
      current: string;
      count: number;
      missing: number;
      match?: MatchRef;
      a?: MatchRef;
      b?: MatchRef;
    };
  }[];
};
export type Act = Omit<Setup, "version" | "latest"> & {
  version: Published;
  lifecycle: string;
  generation: number;
  policy: string;
  after: number;
  ttl: number;
  latest: null | (Trace & { required: number; matched: number; unknown: number });
};
export type EventRow = NonNullable<RadarClient["snapshot"]>["events"][number] & {
  run_mode: string;
  episode: string;
  pinned: boolean;
  whyNow: string;
};
export type Profile = {
  goal: string;
  method: string;
  tf: string;
  watchlist: string[];
  risk: string;
  notes: string;
};
export type Note = { text: string; key: string; tags: string[]; context: Selection; symbol: string };
export type Metrics = Record<string, number>;
export type Experiment = {
  key: string;
  dataset: string;
  version: string;
  symbol: string;
  revision: string | null;
  until: number;
  settings: Record<string, number>;
  metrics: Metrics;
};
export type Revision = {
  key: string;
  parent: string | null;
  version: string;
  t: number;
  close: number;
  symbol: string;
  known_at: number;
  dataset: string;
  changed_count: number;
};
export type Snapshot = Omit<NonNullable<RadarClient["snapshot"]>, "library" | "items" | "events"> & {
  qaFixture?: { symbol: string; series: Instrument["series"] };
  items: Act[];
  events: EventRow[];
  attention: EventRow[];
  attentionCount: number;
  library: Published[];
  research: {
    profile: Profile | null;
    drafts: Draft[];
    portfolios: Book[];
    ict: Spec;
    exit31: Spec;
    capabilities31: Snapshot["research"]["capabilities"] & {
      structure: string[];
      defaults: Record<string, number>;
      bounds: Record<string, number[]>;
    };
    notes: Note[];
    experiments: Experiment[];
    revisions: Revision[];
    capabilities: {
      types: string[];
      operators: string[];
      fields: string[];
      indicators: string[];
      requires: Spec["requires"];
    };
  };
};
export type Desk = {
  s: Snapshot;
  p: Place;
  data: DeskData;
  end: number;
  start: number;
  go: (view: Screen, next?: Partial<Place>, replace?: boolean) => void;
  asset: Instrument;
  l: (en: string, ko: string) => string;
  r: RadarClient;
  version?: Published;
  light: boolean;
  ko: boolean;
};
export function priceRows(raw: number[][], end: number, frame: string, native = "15m") {
  const stride = unit(frame),
    n = stride / unit(native),
    out: number[][] = [];
  for (let i = 0; i < raw.length; i++) {
    const [t, , , , c] = raw[i];
    if (t > end) break;
    if (t % stride || i < n - 1) continue;
    const rows = raw.slice(i + 1 - n, i + 1);
    if (rows.some(([time], j) => time !== t - (n - j - 1) * unit(native))) continue;
    out.push([
      t,
      rows[0][1],
      Math.max(...rows.map((v) => v[2])),
      Math.min(...rows.map((v) => v[3])),
      c,
      rows.reduce((sum, v) => sum + v[5], 0),
    ]);
  }
  return out;
}
// Descriptive chart studies only. The server trace remains the decision authority.
export function overlays(rows: number[][], seconds: number) {
  let ema = 0,
    prev = 0,
    count = 0;
  const ranges: number[] = [],
    closes: number[] = [];
  return rows.map(([time, , h, l, c], i) => {
    if (i && time !== rows[i - 1][0] + seconds) {
      ema = 0;
      count = 0;
      ranges.length = 0;
      closes.length = 0;
    }
    if (count) ranges.push(Math.max(h - l, Math.abs(h - prev), Math.abs(l - prev)));
    if (ranges.length > 14) ranges.shift();
    prev = c;
    closes.push(c);
    count++;
    if (closes.length > 20) closes.shift();
    const sma = count >= 20 ? closes.reduce((a, b) => a + b, 0) / 20 : null;
    if (count === 20) ema = sma!;
    if (count > 20) ema += ((c - ema) * 2) / 21;
    return {
      time,
      ema: count >= 20 ? ema / 100 : null,
      sma: sma === null ? null : sma / 100,
      atr: ranges.length === 14 ? ranges.reduce((a, b) => a + b, 0) / 1400 : null,
    };
  });
}
export function bars(a: Instrument, t: number, f: string) {
  return a.series["15m"]
    ? priceRows(a.series["15m"], t, f)
    : priceRows(a.series["1d"] || [], t, "1d", "1d");
}
