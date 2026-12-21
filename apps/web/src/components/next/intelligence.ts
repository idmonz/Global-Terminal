// Versioned, first-party simulation only. All time values are UTC close seconds.
export const END = Date.UTC(2026, 5, 16) / 1000,
  START = END - 359 * 3600;
export const hour = (day: number, h = 0) => Date.UTC(2026, 5, day, h) / 1000;
export type Point = {
  t: number;
  o: number | null;
  h: number | null;
  l: number | null;
  c: number | null;
  v: number | null;
};
export type Asset = {
  id: string;
  symbol: string;
  venue: string;
  currency: string;
  kind: string;
  name: string;
  issuer: string;
  sector: string;
  basis: string;
  seed: number;
  start: number;
  until: number;
};
function instrument(
  id: string,
  symbol: string,
  venue: string,
  currency: string,
  kind: string,
  name: string,
  issuer: string,
  sector: string,
  basis: string,
  seed: number,
): Asset {
  return {
    id,
    symbol,
    venue,
    currency,
    kind,
    name,
    issuer,
    sector,
    basis,
    seed,
    start: START,
    until: kind === "Future" ? hour(30) : Infinity,
  };
}
export const universe = [
  instrument(
    "aur-us",
    "AUR",
    "XNAS-SIM",
    "USD",
    "Equity",
    "Aurora Grid",
    "aurora",
    "Power systems",
    "Common shares · US listing",
    84,
  ),
  instrument(
    "aur-eu",
    "AUR",
    "XETR-SIM",
    "EUR",
    "Equity",
    "Aurora Grid",
    "aurora",
    "Power systems",
    "European secondary listing",
    72,
  ),
  instrument(
    "tide",
    "TDE",
    "XAMS-SIM",
    "EUR",
    "Equity",
    "Tideworks",
    "tideworks",
    "Energy logistics",
    "Ordinary shares",
    47,
  ),
  instrument(
    "tide-adr",
    "TDE",
    "ADR-SIM",
    "USD",
    "ADR",
    "Tideworks",
    "tideworks",
    "Energy logistics",
    "Depositary receipt · 2 ordinary shares",
    106,
  ),
  instrument(
    "fund",
    "GRID",
    "ARCX-SIM",
    "USD",
    "ETF",
    "Transition basket",
    "",
    "Power systems",
    "Aurora 35% · Tideworks 25% · other 40%",
    125,
  ),
  instrument(
    "oil",
    "NSEA",
    "PHYS-SIM",
    "USD",
    "Commodity",
    "North Sea blend",
    "",
    "Energy logistics",
    "Physical proxy · USD / barrel · inventory N/A",
    70,
  ),
  instrument(
    "front",
    "NSEA",
    "FUT-SIM",
    "USD",
    "Future",
    "North Sea · Jun 26",
    "",
    "Energy logistics",
    "June contract · expires Jun 30 · roll N/A",
    74,
  ),
  instrument(
    "fx",
    "EURUSD",
    "FX-SIM",
    "USD",
    "FX",
    "Euro / US dollar",
    "",
    "Currencies",
    "USD per EUR · fixing at each close · rates N/A",
    1.12,
  ),
  ...["BTC", "ETH", "SOL"].map((s, i) =>
    instrument(
      s.toLowerCase(),
      s + "USDT",
      "SIM",
      "USDT",
      "Spot",
      ["Bitcoin", "Ethereum", "Solana"][i],
      "",
      "Networks",
      "Spot · native protocol · cap and funding N/A",
      0,
    ),
  ),
];
export const assets = new Map(universe.map((a) => [a.id, a]));
export function lookup(q: string, at: number) {
  const term = q.toLowerCase().trim();
  return universe.filter(
    (a) =>
      a.start <= at &&
      at < a.until &&
      [a.name, a.id, a.symbol, a.kind, a.sector, a.venue].some((v) => v.toLowerCase().includes(term)),
  );
}
export const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
export const delta = (now: number | null, base: number | null) => {
  const abs = finite(base) && finite(now) ? now - base : null;
  return { abs, pct: abs !== null && base ? (100 * abs) / Math.abs(base) : null };
};
export function atOrBefore(series: Point[], t: number) {
  let l = 0,
    h = series.length;
  while (l < h) {
    const m = (l + h) >>> 1;
    if (series[m].t <= t) l = m + 1;
    else h = m;
  }
  return l - 1;
}
export function fixture(a: Asset, raw?: number[][]): Point[] {
  if (a.kind === "Spot") {
    const index = new Map(raw?.map((r) => [r[0], r]));
    return Array.from({ length: 360 }, (_, i) => {
      const t = START + i * 3600,
        group = [2700, 1800, 900, 0].map((d) => index.get(t - d));
      if (group.some((r) => !r)) return { t, o: null, h: null, l: null, c: null, v: null };
      const rs = group as number[][];
      return {
        t,
        o: rs[0][1] / 100,
        h: Math.max(...rs.map((r) => r[2])) / 100,
        l: Math.min(...rs.map((r) => r[3])) / 100,
        c: rs[3][4] / 100,
        v: rs.reduce((s, r) => s + r[5], 0),
      };
    });
  }
  let prev = a.seed,
    seed = Math.round(1e4 * a.seed);
  function rand() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  return Array.from({ length: 360 }, (_, i) => {
    const t = START + 3600 * i,
      o = prev,
      k = a.kind === "FX" ? 0.001 : 0.009;
    const c = o * (1 + k * (rand() - 0.455 + 0.21 * Math.sin(i / 11 + a.seed) + 0.14 * Math.sin(i / 19)));
    prev = c;
    const h = Math.max(o, c) * (1 + (rand() * k) / 2),
      l = Math.min(o, c) * (1 - (rand() * k) / 2),
      v = Math.round(rand() * 85000) + 10000;
    return i === 97 || (i === 271 && a.id === "tide")
      ? { t, o: null, h: null, l: null, c: null, v: null }
      : { t, o, h, l, c, v };
  });
}
export type Source = {
  key: string;
  doc: string;
  provider: string;
  rev: number;
  title: string;
  section: string;
  body: string;
  kind: string;
  ids: string[];
  published: number;
  received: number;
  available: number;
  rights: string;
};
function record(
  doc: string,
  rev: number,
  provider: string,
  kind: string,
  ids: string[],
  published: number,
  title: string,
  body: string,
  section = "§1",
  delay = 3600,
): Source {
  return {
    key: doc + "-" + provider + "-" + rev,
    doc,
    provider,
    kind,
    ids,
    title,
    body,
    section,
    rev,
    published,
    received: published + Math.min(1800, delay),
    available: published + delay,
    rights: "Original SIM · offline",
  };
}
export const sources = [
  record(
    "grid-q1",
    1,
    "IR",
    "Filing",
    ["aur-us", "aur-eu", "fund"],
    hour(7, 11),
    "Aurora · Q1 results",
    "Grid sales reached USD 126 million. Operating margin was 18%. Fiscal quarter ended March 31.",
    "§2.1",
  ),
  record(
    "grid-q1",
    2,
    "IR",
    "Filing",
    ["aur-us", "aur-eu", "fund"],
    hour(12, 8),
    "Aurora · Q1 restatement",
    "Revised Q1 revenue of USD 124 million supersedes 126 million after two invoices moved to Q2. Margin stays at 18%.",
    "§2.1R",
  ),
  record(
    "grid-orders",
    1,
    "Wire",
    "News",
    ["aur-us", "aur-eu", "tide"],
    hour(13, 6),
    "Grid orders move offshore",
    "Aurora and Tideworks are studying a cable interchange. No order is confirmed.",
  ),
  record(
    "grid-orders",
    1,
    "Wire",
    "News",
    ["aur-us", "aur-eu", "tide"],
    hour(13, 6),
    "Grid orders move offshore",
    "Aurora and Tideworks are studying a cable interchange. No order is confirmed.",
  ),
  record(
    "grid-orders",
    1,
    "Desk",
    "News",
    ["aur-us", "aur-eu", "tide"],
    hour(13, 8),
    "Tideworks reviews cable project",
    "The scope of the preliminary review is not public.",
  ),
  record(
    "tide-q1",
    1,
    "IR",
    "Filing",
    ["tide", "tide-adr", "fund"],
    hour(9, 13),
    "Tideworks · Q1 statement",
    "Revenue of EUR 88 million. Margin was 12%. Energy terminals generated most of the change.",
    "Note 4",
  ),
  record(
    "scenario-v1-04",
    1,
    "World",
    "Event",
    ["oil", "front", "tide", "aur-us"],
    hour(6, 12),
    "Offshore supply interruption",
    "North Sea · facility N4. An interruption is simulated. Links to energy costs are research hypotheses.",
  ),
  record(
    "scenario-v1-08",
    1,
    "World",
    "Event",
    ["oil", "front", "tide", "aur-us"],
    hour(10, 12),
    "Terminal throughput review",
    "West Africa · terminal W8. Throughput is under review. No measured price impact.",
  ),
  record(
    "fx-note",
    1,
    "Desk",
    "Calendar",
    ["fx", "tide", "aur-eu"],
    hour(11, 15),
    "EUR fixing window",
    "Closing conversion uses synchronized EURUSD quotes. Rates are unavailable.",
  ),
  record("next", 1, "IR", "Filing", ["aur-us"], hour(16), "Unreleased update", "Outside the fixture cutoff."),
];
export function documents(id: string, at: number, kind = "", q = "", history = false) {
  const latest = new Map<string, Source>();
  for (const row of sources) {
    if (row.available > Math.min(at, END) || (id && !row.ids.includes(id)) || (kind && row.kind !== kind))
      continue;
    const key = row.doc + "/" + row.provider + (history ? "/" + row.rev : "");
    if ((latest.get(key)?.rev ?? 0) < row.rev) latest.set(key, row);
  }
  return [...latest.values()]
    .filter((d) =>
      [d.title, d.body, d.provider, d.kind, d.doc].join(" ").toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort((a, b) => b.available - a.available);
}
const data = [
  ["aurora", 100, 115, 120, 126, 18, 16, "grid-q1"],
  ["tideworks", 80, 90, 92, 88, 12, 14, "tide-q1"],
] as const;
export function financials(asset: Asset, at: number) {
  const row = data.find((r) => r[0] === asset.issuer);
  if (!row) return null;
  const [, annual, prior, estimate, initial, margin, previous, doc] = row;
  const source = documents(asset.id, at, "Filing").find((r) => r.doc === doc);
  if (!source) return null;
  const actual = source.rev === 2 ? 124 : initial;
  return {
    actual,
    estimate,
    annual,
    prior,
    margin,
    previous,
    yoy: delta(actual, annual),
    qoq: delta(actual, prior),
    surprise: delta(actual, estimate),
    pp: margin - previous,
    currency: row[0] === "aurora" ? "USD" : "EUR",
    period: "Q1 FY26 · Mar 31",
    basis: "SIM reported",
    source,
  };
}
export const edges = [
  ["aur-us", "aur-eu", "SAME_ISSUER", "grid-q1"],
  ["tide", "tide-adr", "UNDERLYING", "tide-q1"],
  ["fund", "aur-us", "HOLDS", "grid-q1"],
  ["fund", "tide", "HOLDS", "tide-q1"],
  ["tide", "aur-us", "STUDIES_PROJECT", "grid-orders"],
  ["front", "oil", "UNDERLYING", "scenario-v1-04"],
  ["oil", "tide", "HYPOTHESIS", "scenario-v1-04"],
  ["oil", "aur-us", "HYPOTHESIS", "scenario-v1-08"],
  ["tide", "fx", "EXPOSED_TO", "fx-note"],
];
export function neighbors(id: string, t: number, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw Error("Invalid cursor");
  const list = documents("", t);
  return edges
    .flatMap(([from, to, kind, doc]) => {
      const source = list.find((a) => a.doc === doc);
      const peer = assets.get(from === id ? to : from);
      return (from === id || to === id) && source && peer && t >= peer.start && t < peer.until
        ? [{ from, to, kind, source, peer, hypothesis: kind === "HYPOTHESIS" }]
        : [];
    })
    .slice(offset, offset + 6);
}
export type Group = "A" | "B";
export type Link = { origin: string; revision: number; group: Group; t: number };
export function accepts(msg: Link, group: Group, locked: boolean, origin: string, revision: number) {
  return (
    !locked &&
    msg.group === group &&
    msg.origin !== origin &&
    msg.revision > revision &&
    Number.isSafeInteger(msg.t) &&
    msg.t <= END
  );
}
export function exposure(asset: Asset, qty: number, p: Point | undefined, fx: Point | undefined, t: number) {
  if (!p || p.t !== t || !finite(p.c) || !(qty > 0) || !finite(qty)) return null;
  const rate =
    asset.currency === "USD"
      ? 1
      : asset.currency === "EUR" && fx?.t === t && finite(fx.c) && fx.c > 0
        ? fx.c
        : null;
  return rate === null ? null : p.c * qty * rate;
}
export const iso55 = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
