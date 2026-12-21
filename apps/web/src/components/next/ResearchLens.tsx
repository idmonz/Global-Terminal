"use client";
import { useEffect, useMemo, useState, useRef, useId } from "react";
import {
  Search,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  Maximize2,
  Pin,
  Layers,
  PanelLeft,
  Link2,
  LockKeyhole,
  FileText,
  Network,
  Orbit,
} from "lucide-react";
import { type Desk } from "./model";
import {
  assets,
  universe,
  lookup,
  fixture,
  delta,
  documents,
  financials,
  neighbors,
  exposure,
  accepts,
  iso55,
  finite,
  END,
  START,
  type Point,
  type Asset,
  type Source,
  type Group,
} from "./intelligence";
import "./lens.css";
import { sparkWindow } from "./visual-series";
const nf = (v: number | null | undefined, d = 2) =>
  finite(v) ? v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : "N/A";
const signed = (v: number | null, suffix = "") => (finite(v) ? (v > 0 ? "+" : "") + nf(v) + suffix : "N/A");
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
const mean = (series: Point[], i: number, n: number) => {
  if (i < n - 1) return null;
  let sum = 0;
  for (let j = i - n + 1; j <= i; j++) {
    const v = series[j]?.c;
    if (!finite(v)) return null;
    sum += v;
  }
  return sum / n;
};
const presets = ["Market", "Company", "Event", "Portfolio", "Strategy"] as const;
type Mode = (typeof presets)[number];
const sections = ["Overview", "News", "Network", "Study", "Memory"];
const fromTime = (t: number) => clamp(Number.isFinite(t) ? Math.floor((t - START) / 3600) : 359, 0, 359);
export const route55 = (id: string, mode: Mode = "Company", at = END, doc = "") =>
  "?mode=fixture&desk=Markets&lens=" +
  encodeURIComponent(id) +
  "&layout=" +
  mode +
  "&asOf=" +
  at +
  (doc ? "&source=" + encodeURIComponent(doc) : "");
const demo = [
  ["aur-us", 45],
  ["aur-eu", 35],
  ["tide", 56],
] as const;
const icon = (n: number) => ["A", "A", "T", "T", "G", "N", "N", "€", "₿", "Ξ", "S"][n];
const tint = [
  "#77e2c6",
  "#77e2c6",
  "#b8abfb",
  "#b8abfb",
  "#c0d5a3",
  "#efbc79",
  "#efbc79",
  "#97c5fa",
  "#e9b374",
  "#bfb0ff",
  "#9fe9dd",
];
function line(series: (number | null)[], x: (i: number) => number, y: (v: number) => number) {
  let active = false,
    path = "";
  series.forEach((v, i) => {
    if (!finite(v)) {
      active = false;
      return;
    }
    path += (active ? "L" : "M") + x(i).toFixed(2) + " " + y(v).toFixed(2);
    active = true;
  });
  return path;
}
function Spark({ rows, currency }: { rows: Point[]; currency: string }) {
  const w = sparkWindow(rows, 3600, 104, 32);
  const change = delta(rows.at(-1)?.c ?? null, rows[0]?.c ?? null);
  const desc = rows.length
    ? `${currency} · ${iso55(rows[0].t)} – ${iso55(rows.at(-1)!.t)} UTC · ${w.count}/${rows.length} observations · independent scale · SIM`
    : `${currency} · no observations · SIM`;
  return w.count ? (
    <svg viewBox="0 0 104 32" role="img" aria-label={desc} className="fi-spark">
      <title>{desc}</title>
      <path d={w.path} fill="none"
        stroke={change.abs === null ? "#a1b2c1" : change.abs >= 0 ? "#6ee5bc" : "#ff988b"}
        strokeWidth="1.8" />
    </svg>
  ) : <span className="fi-spark" aria-label={desc}>—</span>;
}
export function Brief55({ d, heading = true }: { d: Desk; heading?: boolean }) {
  return (
    <div className="fi-brief">
      {heading && <small>{d.l("Connected intelligence", "연관 시장 정보")}</small>}
      <small>{d.l("Up to 72 hours · independent scales · SIM", "최대 72시간 · 종목별 독립 눈금 · 모의 데이터")}</small>
      {["aur-us", "tide", "oil"].map((id) => {
        const a = assets.get(id)!,
          rows = fixture(a)
            .filter((p) => p.t <= d.p.t)
            .slice(-72);
        return (
          <a key={id} href={route55(id, "Company", d.p.t)}>
            <strong>{a.name}</strong>
            <Spark rows={rows} currency={a.currency} />
            <span>{signed(delta(rows.at(-1)?.c ?? null, rows[0]?.c ?? null).pct, "%")}</span>
            <ArrowUpRight />
          </a>
        );
      })}
    </div>
  );
}
type Range = [number, number];
type View = {
  id: string;
  peer: string;
  at: number;
  doc: string;
  mode: Mode;
  tab: string;
  range: Range;
  brush: Range;
  pin: boolean;
  hidden: string[];
  group: Group;
  locked: boolean;
  lockAt: number;
  lockRange: Range;
  left: boolean;
  right: boolean;
  reverse: boolean;
  width: number;
};
function read(): View {
  const p = new URLSearchParams(location.search),
    mode = presets.find((x) => x === p.get("layout")) ?? "Market";
  const id = p.get("lens") || "aur-us",
    at = fromTime(Number(p.get("asOf") || END));
  const peer = assets.has(p.get("peer") || "") ? p.get("peer")! : id === "tide" ? "aur-us" : "tide";
  const parse = (k: string, def: Range): Range => {
    const [a, b] = (p.get(k) || "").split(",").map(Number);
    return Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b < 360 && b - a >= 1 ? [a, b] : def;
  };
  const range = parse("window", [Math.max(0, at - 119), Math.min(359, Math.max(6, at))]);
  const doc = p.get("source") || "";
  return {
    id,
    peer,
    at,
    doc,
    mode,
    tab:
      sections.find((x) => x === p.get("panel")) ??
      (doc ? "News" : mode === "Strategy" ? "Study" : "Overview"),
    range,
    brush: parse("brush", range),
    pin: p.has("pin") ? p.get("pin") === "1" : !!doc,
    hidden: (p.get("hide") || "").split(",").filter(Boolean),
    group: p.get("group") === "B" ? "B" : "A",
    locked: p.get("lock") === "1",
    lockAt: clamp(Math.floor(Number(p.get("fixed") || at) || 0), 0, 359),
    lockRange: parse("fixedRange", range),
    left: p.get("left") !== "0",
    right: p.get("right") !== "0",
    reverse: p.get("flip") === "1",
    width: clamp(Number(p.get("width")) || 286, 226, 400),
  };
}
function write(v: View, replace = false) {
  const u = new URL(location.href);
  u.search = route55(v.id, v.mode, START + 3600 * v.at, v.doc);
  for (const [k, value] of Object.entries({
    peer: v.peer,
    panel: v.tab,
    window: v.range,
    brush: v.brush,
    pin: +v.pin,
    hide: v.hidden,
    group: v.group,
    lock: +v.locked,
    fixed: v.lockAt,
    fixedRange: v.lockRange,
    left: +v.left,
    right: +v.right,
    flip: +v.reverse,
    width: v.width,
  }))
    u.searchParams.set(k, String(value));
  history[replace ? "replaceState" : "pushState"]({ lens: true }, "", u);
}

function Pane({
  a,
  rows,
  range,
  cursor,
  hidden,
  mark,
  pick,
  hover,
  compact,
  pin,
  events,
}: {
  a: Asset;
  rows: Point[];
  range: Range;
  cursor: number;
  hidden: string[];
  mark: (s: Source) => void;
  pick: (i: number) => void;
  hover: (i: number | null) => void;
  compact: boolean;
  pin: boolean;
  events: Source[];
}) {
  const rid = useId();
  const [lo, hi] = range;
  const H = compact ? 135 : 362;
  const X = (i: number) => 12 + (782 * (i - lo)) / (hi - lo);
  const geometry = useMemo(() => {
    const segment = rows.slice(lo, hi + 1);
    const high = Math.max(...segment.map((r) => r.h ?? -Infinity)),
      low = Math.min(...segment.map((r) => r.l ?? Infinity));
    if (!Number.isFinite(high) || !Number.isFinite(low))
      return <text x="445" y={H / 2} textAnchor="middle">No observations in this window · SIM</text>;
    const amount = Math.max(1, ...segment.map((r) => r.v ?? 0));
    const step = Math.max(0.001, high - low);
    const y = (n: number) => 12 + ((high - n) * (H - 32)) / step;
    const width = clamp(460 / (hi - lo + 1), 1, 12);
    const values = segment.map((p) => p.c);
    const path = (values: (number | null)[]) => line(values, (i) => 12 + (782 * i) / (hi - lo), y);
    const layers = segment.map((p, j) => {
      const x = 12 + (782 * j) / (hi - lo);
      if (!finite(p.c) || !finite(p.o) || !finite(p.h) || !finite(p.l))
        return <rect key={p.t} x={x - 3} width={6} height={H} fill="#eeb566" opacity=".38" />;
      const fill = p.c >= p.o ? "#64dcb9" : "#fa938b";
      return (
        <g key={p.t}>
          <line
            opacity={hidden.includes("Price") ? 0 : 1}
            x1={x}
            x2={x}
            y1={y(p.h)}
            y2={y(p.l)}
            stroke={fill}
          />
          <rect
            opacity={hidden.includes("Price") ? 0 : 1}
            x={x - width / 2}
            y={Math.min(y(p.o), y(p.c))}
            width={width}
            height={Math.max(1, Math.abs(y(p.o) - y(p.c)))}
            fill={fill}
          />
          {!hidden.includes("Volume") && (
            <rect
              x={x - width / 2}
              width={width}
              height={((p.v ?? 0) * 42) / amount}
              y={H + 35 - ((p.v ?? 0) * 42) / amount}
              fill={fill}
              opacity=".38"
            />
          )}
        </g>
      );
    });
    return (
      <>
        {Array.from({ length: compact ? 3 : 6 }, (_, i) => {
          const n = high - (i * step) / (compact ? 2 : 5);
          return (
            <g key={i}>
              <path d={"M5 " + y(n) + "H800"} stroke="#28333a" />
              <text x="883" textAnchor="end" y={y(n) + 5}>
                {nf(n, a.kind === "FX" ? 4 : 2)}
              </text>
            </g>
          );
        })}
        {compact ? (
          <path d={path(values)} fill="none" stroke="#a8a5fe" strokeWidth="2.5" />
        ) : (
          <>
            {layers}
            {!hidden.includes("SMA 20") && (
              <path
                d={path(segment.map((_, j) => mean(rows, j + lo, 20)))}
                stroke="#ffcb83"
                strokeWidth="2"
                fill="none"
              />
            )}
          </>
        )}
        {Array.from({ length: 5 }, (_, i) => {
          const j = Math.round(((hi - lo) * i) / 4);
          return (
            <text
              key={i}
              x={12 + (782 * j) / (hi - lo)}
              y={H + (compact ? 8 : 58)}
              textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
            >
              {iso55(segment[j].t).slice(5, 13)}h
            </text>
          );
        })}
      </>
    );
  }, [rows, lo, hi, H, compact, hidden, a.kind]);
  const x = X(cursor),
    current = rows[cursor];
  function index(e: React.PointerEvent<SVGSVGElement>) {
    const b = e.currentTarget.getBoundingClientRect();
    return clamp(Math.round(lo + ((((e.clientX - b.left) / b.width) * 890 - 12) * (hi - lo)) / 782), lo, hi);
  }
  return (
    <div
      className={"fi-pane " + (compact ? "peer" : "main")}
      data-ready={!!rows.length}
      data-cursor={current.t}
      data-range={range.join(":")}
    >
      <div className="fi-ohlc">
        <b>
          {a.symbol} · {a.venue}
        </b>
        <span>{iso55(current.t)} UTC</span>
        {compact ? (
          <b>
            {nf(current.c)} {a.currency}
          </b>
        ) : (
          ["o", "h", "l", "c", "v"].map((k, i) => (
            <span key={k}>
              {k.toUpperCase()} <b>{nf(current[k as keyof Point], i === 4 ? 0 : a.kind === "FX" ? 4 : 2)}</b>
            </span>
          ))
        )}
      </div>
      <svg
        className="fi-plot"
        aria-label={compact ? "Peer chart" : "Price chart"}
        tabIndex={0}
        role="slider"
        aria-valuemin={lo}
        aria-valuemax={hi}
        aria-valuenow={clamp(cursor, lo, hi)}
        aria-valuetext={iso55(current.t) + " UTC " + nf(current.c)}
        viewBox={"0 0 890 " + (H + (compact ? 14 : 66))}
        onPointerMove={(e) => {
          if (!pin) hover(index(e));
        }}
        onPointerLeave={() => hover(null)}
        onPointerDown={(e) => pick(index(e))}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            pick(clamp(cursor + (e.key === "ArrowLeft" ? -1 : 1), lo, hi));
          } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pick(clamp(cursor, lo, hi));
          }
        }}
      >
        <title id={rid}>ORBIT SIM · UTC · {a.name}</title>
        {geometry}
        {cursor >= lo && cursor <= hi && (
          <path
            d={"M" + x + " 0V" + (H + (compact ? 0 : 35))}
            stroke="#dfeaf0"
            strokeDasharray="5 4"
            strokeWidth="1.3"
          />
        )}
      </svg>
      {!compact && (
        <div className="fi-events">
          {events
            .filter((s) => s.available >= rows[lo].t && s.available <= rows[hi].t)
            .map((s, i) => (
              <button
                key={s.key}
                title={s.title}
                aria-label={"Event " + s.title}
                style={{ left: (X(fromTime(s.available)) / 890) * 100 + "%", top: i % 2 ? 19 : 0 }}
                onClick={() => mark(s)}
              >
                {s.kind[0]}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

export default function Intelligence({ d }: { d: Desk }) {
  const [v, set] = useState(read),
    [hover, point] = useState<number | null>(null),
    [q, search] = useState(""),
    [kind, filter] = useState(""),
    [mobile, switchTo] = useState(v.doc ? "Info" : "Chart"),
    [historyMode, versions] = useState(false),
    [notes, note] = useState<{ id: string; t: number; doc: string; text: string }[]>([]),
    [body, input] = useState(""),
    [show, consent] = useState(false),
    [period, choosePeriod] = useState(20),
    [updated, save] = useState(false);
  const [trail, push] = useState<Range[]>([]);
  const counter = useRef(0),
    frame = useRef(0);
  const series = useMemo(
    () =>
      Object.fromEntries(
        universe.map((a) => [
          a.id,
          fixture(a, d.data.instruments.find((x) => x.symbol === a.symbol)?.series["15m"]),
        ]),
      ),
    [d.data],
  );
  useEffect(() => {
    function pop() {
      const restored = read();
      set(restored);
      switchTo(restored.doc ? "Info" : "Chart");
      point(null);
      search("");
      filter("");
      push([]);
    }
    addEventListener("popstate", pop);
    return () => {
      removeEventListener("popstate", pop);
      cancelAnimationFrame(frame.current);
    };
  }, []);
  const a = assets.get(v.id) ?? universe[0],
    peer = assets.get(v.peer) ?? universe[2];
  const sync = v.group === "A" && !v.locked;
  const range = v.range,
    [lo, hi] = range;
  const cursor = v.pin || hover === null ? v.at : hover;
  const rows = series[a.id],
    now = rows[cursor],
    known = rows[v.at].t;
  const change = delta(now.c, rows[lo].c);
  const current = documents(a.id, known, kind, "", historyMode);
  const doc = documents(a.id, known, "", "", true).find((r) => r.key === v.doc);
  const metrics = financials(a, known);
  const relations = neighbors(a.id, known);
  const window = rows.slice(lo, hi + 1);
  const ma = mean(rows, cursor, period),
    above = finite(now.c) && finite(ma) ? now.c > ma : null;
  const contents = lookup(q, known);
  const events = documents(a.id, known, "", "", true);
  const global = q ? documents("", known, "", q).slice(0, 6) : [];
  function commit(p: Partial<View>, replace = false) {
    const next = { ...v, ...p };
    cancelAnimationFrame(frame.current);
    point(null);
    set(next);
    write(next, replace);
    save(false);
  }
  function setHover(i: number | null) {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => point(i));
  }
  function select(i: number) {
    commit({ at: i, pin: !v.pin || i !== v.at, doc: "" });
  }
  function openSource(s: Source, id = a.id) {
    const i = fromTime(s.available),
      w = hi - lo;
    const start = clamp(i - Math.floor(w * 0.58), 0, 359 - w);
    commit({ id, doc: s.key, at: i, pin: true, tab: "News", right: true, range: [start, start + w] });
    switchTo("Info");
    filter("");
    search("");
  }
  function openAsset(id: string) {
    commit({ id, tab: "Overview", doc: "", peer: v.peer === id ? a.id : v.peer });
    switchTo("Chart");
    search("");
    filter("");
  }
  function viewport(r: Range) {
    push([...trail.slice(-15), range]);
    commit({ range: r, at: clamp(v.at, ...r), doc: "" });
  }
  function zoom(n: number) {
    const w = clamp(n - 1, 6, 359);
    const start = clamp(Math.round(v.at - w * 0.6), 0, 359 - w);
    viewport([start, start + w]);
  }
  const demoRows = demo.map(([id, n]) => {
    const p = series[id][v.at],
      fx = series.fx[v.at];
    return { a: assets.get(id)!, n, usd: exposure(assets.get(id)!, n, p, fx, known) };
  });
  const total = demoRows.some((x) => x.usd === null)
    ? null
    : demoRows.reduce((s, item) => s + (item.usd ?? 0), 0);
  const selection = rows.slice(v.brush[0], v.brush[1] + 1);
  const closes = selection.flatMap((x) => (finite(x.c) ? [x.c] : []));
  function tab(name: string) {
    commit({ tab: name, right: true, doc: name === "News" ? v.doc : "" });
    switchTo("Info");
  }
  const preview = ({ id, symbol, name, venue, currency }: Asset) => {
    const seg = series[id].slice(lo, hi + 1),
      n = series[id][v.at];
    const diff = delta(n.c, seg[0].c);
    return (
      <button
        className="fi-symbol"
        key={id}
        aria-pressed={a.id === id}
        data-id={id}
        onClick={() => openAsset(id)}
      >
        <span className="fi-token" style={{ color: tint[universe.findIndex((x) => x.id === id)] }}>
          {icon(universe.findIndex((x) => x.id === id))}
        </span>
        <span>
          <b>{symbol}</b>
          <small>{venue}</small>
        </span>
        <Spark rows={seg} currency={currency} />
        <span title={name + " · " + currency}>
          <b>{nf(n.c, currency === "USD" && id === "fx" ? 4 : 2)}</b>
          <small data-dir={diff.abs !== null && diff.abs < 0 ? "down" : "up"}>{signed(diff.pct, "%")}</small>
        </span>
      </button>
    );
  };
  const strip = (
    <div className="fi-strip">
      <div className="fi-label">
        <span>Universe</span>
        <b>{contents.length}</b>
      </div>
      <label className="fi-search">
        <Search />
        <input
          type="search"
          aria-label="Search intelligence"
          placeholder="Issuer, sector, news…"
          value={q}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") search("");
            if (e.key === "Enter") {
              if (contents.length === 1) openAsset(contents[0].id);
              else if (!contents.length && global.length === 1) openSource(global[0], global[0].ids[0]);
            }
          }}
        />
      </label>
      {global.map((s) => (
        <button key={s.key} className="fi-result" onClick={() => openSource(s, s.ids[0])}>
          <FileText />
          {s.title}
        </button>
      ))}
      {!contents.length && !global.length && <p role="status">No matching SIM instruments or documents.</p>}
      {contents.map(preview)}
      <small>{window.length} hourly slots · own scale · Δ from window start to selected hour · SIM</small>
    </div>
  );
  const active = universe.findIndex((x) => x.id === a.id);
  const info = (
    <div className="fi-info">
      <div className="fi-label">
        Asset lens <span>{a.kind}</span>
      </div>
      <div className="fi-identity">
        <span className="fi-token" style={{ color: tint[active] }}>
          {icon(active)}
        </span>
        <div>
          <h2>{a.name}</h2>
          <small>
            {a.symbol} / {a.venue} · {a.currency}
          </small>
        </div>
      </div>
      <p>{a.basis}</p>
      <div className="fi-tabs">
        {sections.map((k) => (
          <button key={k} onClick={() => tab(k)} aria-pressed={v.tab === k}>
            {k}
          </button>
        ))}
      </div>
      <small>Knowledge · {iso55(known)} UTC</small>
      {v.tab === "Overview" && (
        <>
          {metrics ? (
            <>
              <div className="fi-label">
                Financials <span>{metrics.period}</span>
              </div>
              <button
                className="fi-kpi"
                onClick={() => openSource(metrics.source)}
                title={metrics.source.title + " · " + metrics.source.section}
              >
                <small>Revenue · {metrics.currency} million</small>
                <strong>
                  {nf(metrics.actual, 0)}M <ArrowUpRight />
                </strong>
                <b data-dir="up">{signed(metrics.yoy.pct, "%")} YoY</b>
                <span className="fi-columns">
                  {[metrics.annual, metrics.prior, metrics.actual].map((v, i) => (
                    <span key={i}>
                      <i
                        style={{
                          width: (v / Math.max(metrics.actual, metrics.annual, metrics.prior)) * 100 + "%",
                        }}
                      />
                      {["Q1 ’25", "Q4 ’25", "Q1 ’26"][i]}　{v}
                    </span>
                  ))}
                </span>
              </button>
              <dl>
                {[
                  ["QoQ", signed(metrics.qoq.pct, "%")],
                  ["Estimate · pre-filing", nf(metrics.estimate, 0) + "M"],
                  ["Surprise", signed(metrics.surprise.abs, "M")],
                  ["Operating margin", metrics.margin + "%"],
                  ["YoY margin", signed(metrics.pp, " pp")],
                ].map(([k, t]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{t}</dd>
                  </div>
                ))}
              </dl>
              <small>
                {metrics.basis} · r{metrics.source.rev} / {metrics.source.section}
              </small>
            </>
          ) : (
            <p className="fi-msg">
              {a.issuer ? "No filing available at this close." : "Issuer metrics N/A · " + a.kind}
            </p>
          )}
          <div className="fi-label">
            Latest evidence <span>{current.length}</span>
          </div>
        </>
      )}
      {v.tab === "News" && (
        <>
          <div className="fi-controls">
            <select aria-label="Document type" value={kind} onChange={(e) => filter(e.target.value)}>
              <option value="">All documents</option>
              {["News", "Filing", "Event", "Calendar"].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <button aria-pressed={historyMode} onClick={() => versions(!historyMode)}>
              Revisions
            </button>
          </div>
          {doc ? (
            <article className="fi-source">
              <small>
                OFFLINE SOURCE · {doc.provider} / r{doc.rev}
              </small>
              <h3>{doc.title}</h3>
              <p>{doc.body}</p>
              <small>
                {doc.key} · {doc.section}
              </small>
              <dl>
                {(["published", "received", "available"] as const).map((k) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{iso55(doc[k])}</dd>
                  </div>
                ))}
              </dl>
              <small>{doc.rights} · UTC</small>
              <div className="fi-controls">
                {doc.ids.map((id) => (
                  <button key={id} onClick={() => openAsset(id)}>
                    {assets.get(id)?.symbol} ↗
                  </button>
                ))}
              </div>
              <button onClick={() => tab("Network")}>Related exposures →</button>
            </article>
          ) : v.doc ? (
            <p role="alert">Source unavailable at this time.</p>
          ) : null}
        </>
      )}
      {["Overview", "News"].includes(v.tab) && (
        <>
          {!current.length && <p>No available evidence</p>}
          {current.slice(0, v.tab === "News" ? 12 : 3).map((s) => (
            <button key={s.key} className="fi-doc" onClick={() => openSource(s)}>
              <small>
                {s.kind} · {s.provider}　{iso55(s.available).slice(5)} UTC
              </small>
              <b>{s.title}</b>
            </button>
          ))}
        </>
      )}
      {v.tab === "Network" && (
        <>
          <div className="fi-label">
            Relationships <Network />
          </div>
          <button
            className="fi-doc"
            onClick={() => {
              search(a.sector);
              commit({ left: true });
              switchTo("List");
            }}
          >
            {a.sector} →
          </button>
          {relations.map(({ from, to, kind, source, peer, hypothesis }) => (
            <div className="fi-edge" key={from + to}>
              <small>{hypothesis ? "Hypothesis · unverified" : "SIM relationship"}</small>
              <button onClick={() => openAsset(peer.id)}>
                {assets.get(from)!.symbol} → {assets.get(to)!.symbol} · {peer.venue}
              </button>
              <button onClick={() => openSource(source)}>{kind} / evidence ↗</button>
            </div>
          ))}
          {!relations.length && <p>Relationships unavailable</p>}
        </>
      )}
      {v.tab === "Study" && (
        <>
          <div className="fi-label">Close / SMA · {period}h</div>
          <p>Current closed bar above the simple moving average. No fills or order intent.</p>
          <label>
            Window{" "}
            <select aria-label="Study window" value={period} onChange={(e) => choosePeriod(+e.target.value)}>
              {[5, 10, 20, 50].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <h2>{above === null ? "UNKNOWN" : above ? "TRUE" : "FALSE"}</h2>
          <code>
            close {nf(now.c)} &gt; SMA {nf(ma)} {a.currency}
          </code>
          <p>
            {iso55(now.t)} UTC · {period} consecutive closes required.
          </p>
          {a.kind === "Spot" ? (
            <a
              className="fi-go"
              href={
                "?mode=fixture&research=4&engine=41&instrument=" +
                a.symbol +
                "&period=" +
                period +
                "&cursor=" +
                now.t
              }
            >
              Edit hourly rule in Studio ↗
            </a>
          ) : (
            <p>Execution unavailable for this instrument. Local study only.</p>
          )}
          <button onClick={() => tab("Memory")}>Save observation →</button>
        </>
      )}
      {v.tab === "Memory" && (
        <>
          <h3>Research notebook</h3>
          <p>Private to this open view. Cleared when leaving or refreshing. No model connected.</p>
          <textarea
            aria-label="Observation"
            maxLength={240}
            value={body}
            onChange={(e) => input(e.target.value)}
          />
          <button
            disabled={!body.trim() || notes.length >= 20}
            onClick={() => {
              note([{ id: a.id, t: known, doc: v.doc, text: body }, ...notes]);
              input("");
            }}
          >
            Save to view
          </button>
          {notes.map((n, i) => (
            <div className="fi-edge" key={i}>
              <button
                onClick={() =>
                  commit({
                    id: n.id,
                    at: fromTime(n.t),
                    doc: n.doc,
                    tab: n.doc ? "News" : "Overview",
                    pin: true,
                  })
                }
              >
                {n.text} · {n.id} / {iso55(n.t)}
              </button>
              <button onClick={() => note(notes.filter((x) => x !== n))}>Delete</button>
            </div>
          ))}
        </>
      )}
      <div className="fi-foot">
        SIM / 55.1 · synthetic observations
        <br />
        No live data · no external model
      </div>
    </div>
  );

  const lockedCursor = sync ? cursor : v.lockAt;
  const peerRange = sync ? range : v.lockRange;
  const price = (
    <div className="fi-stage">
      <div className="fi-head">
        <div>
          <small>
            {a.sector}　 /　{a.kind}
          </small>
          <h1>{a.name}</h1>
        </div>
        <div className="fi-price">
          <strong>{nf(now.c, a.kind === "FX" ? 4 : 2)}</strong> {a.currency}
          <div data-dir={(change.abs ?? 0) < 0 ? "down" : "up"}>
            {signed(change.abs)}　{signed(change.pct, "%")}
          </div>
        </div>
      </div>
      <div className="fi-controls">
        {["Price", "SMA 20", "Volume"].map((key, i) => (
          <div className="fi-legend" key={key}>
            <button
              aria-pressed={!v.hidden.includes(key)}
              onClick={() =>
                commit({
                  hidden: v.hidden.includes(key) ? v.hidden.filter((x) => x !== key) : [...v.hidden, key],
                })
              }
            >
              <i style={{ background: ["#65dabb", "#ffc66f", "#8d9da8"][i] }} />
              {key}
            </button>
            <button
              aria-label={"Solo " + key}
              onClick={() => commit({ hidden: ["Price", "SMA 20", "Volume"].filter((x) => x !== key) })}
            >
              ◎
            </button>
          </div>
        ))}
        <button aria-label="Reset legend" onClick={() => commit({ hidden: [] })}>
          <RotateCcw />
        </button>
        <button aria-pressed={v.pin} onClick={() => commit({ pin: !v.pin })}>
          <Pin />
          {v.pin ? "Unpin" : "Pin"}
        </button>
      </div>
      <Pane
        a={a}
        rows={rows}
        range={range}
        cursor={cursor}
        hidden={v.hidden}
        mark={(s) => openSource(s)}
        pick={select}
        hover={setHover}
        compact={false}
        pin={v.pin}
        events={events}
      />
      <div className="fi-tooltip" role="status">
        <b>{iso55(now.t)} UTC</b>
        <span>
          {a.currency} · {now.c === null ? "GAP" : "SIM close"}
          {now.c !== null && " " + nf(now.c, a.kind === "FX" ? 4 : 2)}
        </span>
        <span title="Change is relative to the leftmost visible close">Δ {signed(change.abs)} / {signed(change.pct, "%")}</span>
        {!v.hidden.includes("SMA 20") && <span>SMA 20　{nf(mean(rows, cursor, 20))}</span>}
        <span>
          Above SMA {period}　{above === null ? "UNKNOWN" : above ? "TRUE" : "FALSE"}
        </span>
        <span>{a.kind === "Spot" ? "orbit-v1 / 15m → 1h" : "ORBIT 55.1 / 1h"}</span>
      </div>
      <div className="fi-controls fi-zoom">
        {[24, 72, 168, 360].map((n) => (
          <button key={n} onClick={() => zoom(n)} aria-pressed={hi - lo + 1 === n}>
            {n === 360 ? "All" : n / 24 + "D"}
          </button>
        ))}
        <button
          aria-label="Pan left"
          disabled={lo === 0}
          onClick={() => viewport([Math.max(0, lo - 12), hi - Math.min(lo, 12)])}
        >
          <ChevronLeft />
        </button>
        <button
          aria-label="Pan right"
          disabled={hi === 359}
          onClick={() => viewport([lo + Math.min(359 - hi, 12), Math.min(359, hi + 12)])}
        >
          <ChevronRight />
        </button>
        <button
          aria-label="Undo range"
          disabled={!trail.length}
          onClick={() => {
            const r = trail.at(-1)!;
            commit({ range: r, at: clamp(v.at, ...r), doc: "" });
            push(trail.slice(0, -1));
          }}
        >
          Undo
        </button>
        <button aria-label="Reset range" onClick={() => viewport([0, 359])}>
          <Maximize2 />
        </button>
      </div>
      <div className="fi-peer">
        <div className="fi-controls">
          <Link2 />
          <select
            aria-label="Compare instrument"
            value={v.peer}
            onChange={(e) => commit({ peer: e.target.value })}
          >
            {universe.map((p) => (
              <option key={p.id} value={p.id}>
                {p.symbol} / {p.venue}
              </option>
            ))}
          </select>
          <button
            onClick={() => commit({ group: v.group === "A" ? "B" : "A", lockAt: v.at, lockRange: v.range })}
          >
            Group {v.group}
          </button>
          <button
            aria-pressed={v.locked}
            onClick={() => commit({ locked: !v.locked, lockAt: v.at, lockRange: v.range })}
          >
            <LockKeyhole />
            {v.locked ? "Unlock" : "Lock"}
          </button>
          <small>{sync ? "Linked · A" : "Independent"}</small>
        </div>
        <Pane
          a={peer}
          rows={series[peer.id]}
          range={peerRange}
          cursor={lockedCursor}
          hidden={v.hidden}
          mark={(s) => openSource(s)}
          pick={(i) => (sync ? select(i) : commit({ lockAt: i }))}
          hover={(i) => {
            const msg = {
              group: v.group,
              origin: "peer",
              revision: ++counter.current,
              t: START + (i ?? v.at) * 3600,
            };
            if (accepts(msg, "A", v.locked, "price", counter.current - 1)) setHover(i);
          }}
          compact
          pin={v.pin}
          events={[]}
        />
      </div>
      <div className="fi-brush">
        <div className="fi-label">
          Research interval{" "}
          <span>
            {selection.length}h · {selection.length - closes.length} gaps
          </span>
        </div>
        <div className="fi-sliders">
          {[0, 1].map((i) => (
            <label key={i}>
              {iso55(rows[v.brush[i]].t).slice(5)}
              <input
                type="range"
                aria-label={i ? "Brush end" : "Brush start"}
                min={i ? v.brush[0] + 1 : 0}
                max={i ? 359 : v.brush[1] - 1}
                value={v.brush[i]}
                onChange={(e) =>
                  commit({ brush: i ? [v.brush[0], +e.target.value] : [+e.target.value, v.brush[1]] }, true)
                }
              />
            </label>
          ))}
        </div>
        <div className="fi-controls">
          <button onClick={() => commit({ brush: range })}>Use viewport</button>
          <button onClick={() => viewport(v.brush)}>Zoom to brush</button>
          <span>
            Close range　{nf(Math.min(...closes))} — {nf(Math.max(...closes))} {a.currency}
          </span>
        </div>
        <small>Descriptive only · replay scope unchanged · Δ from {iso55(rows[lo].t)} UTC</small>
      </div>
    </div>
  );
  if (!assets.has(v.id))
    return (
      <div className="fi55" role="alert">
        <div className="fi-empty">
          <h1>Instrument not found</h1>
          <p>This local research link does not identify an available instrument.</p>
          <a className="fi-go" href={route55("aur-us")}>Open research workspace</a>
          <a href="?mode=fixture">Return home</a>
        </div>
      </div>
    );
  return (
    <div className="fi55" data-mobile={mobile} data-id={a.id} data-layout={v.mode}>
      <div className="fi-tools">
        <b>
          <Orbit /> Research
        </b>
        <select
          aria-label="Workspace preset"
          value={v.mode}
          onChange={(e) => {
            const mode = e.target.value as Mode;
            commit({
              mode,
              left: true,
              right: true,
              tab: mode === "Strategy" ? "Study" : mode === "Event" ? "News" : "Overview",
              doc: "",
              width: mode === "Company" ? 272 : 245,
            });
            switchTo(mode === "Company" ? "Info" : "Chart");
          }}
        >
          {presets.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <button aria-label="Toggle universe" aria-pressed={v.left} onClick={() => commit({ left: !v.left })}>
          <PanelLeft />
        </button>
        <button
          aria-label="Swap side panels"
          aria-pressed={v.reverse}
          onClick={() => commit({ reverse: !v.reverse })}
        >
          ⇄
        </button>
        <button
          aria-label="Toggle details"
          aria-pressed={v.right}
          onClick={() => commit({ right: !v.right })}
        >
          <Layers />
        </button>
        <input
          type="range"
          aria-label="Universe width"
          min="226"
          max="400"
          value={v.width}
          onChange={(e) => commit({ width: +e.target.value }, true)}
        />
        <button
          className="fi-layout-action"
          disabled={!v.left && !v.right}
          onClick={() => {
            try {
              sessionStorage.setItem(
                "orbit55.layout",
                JSON.stringify({ left: v.left, right: v.right, width: v.width, reverse: v.reverse }),
              );
              save(true);
            } catch {
              save(false);
            }
          }}
        >
          {updated ? "Saved" : "Save layout"}
        </button>
        <button
          className="fi-layout-action"
          onClick={() => {
            try {
              const x = JSON.parse(sessionStorage.getItem("orbit55.layout") || "null");
              commit(
                x &&
                  typeof x.left === "boolean" &&
                  typeof x.right === "boolean" &&
                  typeof x.reverse === "boolean" &&
                  finite(x.width)
                  ? { left: x.left, right: x.right, width: clamp(x.width, 226, 400), reverse: x.reverse }
                  : { left: true, right: true, width: 286, reverse: false },
              );
            } catch {
              save(false);
            }
          }}
        >
          Restore
        </button>
        <div className="fi-time-actions">
          <button aria-label="Previous research hour" disabled={v.at === 0}
            onClick={() => commit({at: v.at - 1, pin: true, doc: "", range: v.at <= lo ? [Math.max(0, v.at - 1), Math.max(0, v.at - 1) + hi - lo] : range})}><ChevronLeft /></button>
          <small className="fi-asof" role="status">SIM · {iso55(known)} UTC · {events.length} available sources</small>
          <button aria-label="Next research hour" disabled={v.at === 359}
            onClick={() => commit({at: v.at + 1, pin: true, doc: "", range: v.at >= hi ? [Math.min(359, v.at + 1) - (hi - lo), Math.min(359, v.at + 1)] : range})}><ChevronRight /></button>
          <button onClick={() => {
            const width = hi - lo;
            commit({at:359,pin:true,doc:"",range:[359-width,359]});
          }} disabled={v.at === 359}>Latest SIM</button>
        </div>
        <a href="?mode=fixture&desk=Markets">Candles ↗</a>
      </div>
      {v.mode === "Portfolio" && (
        <div className="fi-book">
          <button aria-pressed={show} onClick={() => consent(!show)}>
            {show ? "Clear demo" : "Load SIM holdings"}
          </button>
          {show ? (
            <>
              <b>USD {nf(total)} · assets only</b>
              {demoRows.map((r) => (
                <button key={r.a.id} onClick={() => openAsset(r.a.id)}>
                  {r.a.symbol} · {r.a.venue} / {r.n} × {r.a.currency} → $ {nf(r.usd)} ·{" "}
                  {total && finite(r.usd) ? nf((r.usd * 100) / total) + "%" : "N/A"}
                  <Spark rows={series[r.a.id].slice(lo, hi + 1)} currency={r.a.currency} />
                </button>
              ))}
              <small>
                EURUSD {nf(series.fx[v.at].c, 4)} · {iso55(known)} UTC · SIM
              </small>
            </>
          ) : (
            <span>Two currencies · illustrative units only · no personal positions loaded</span>
          )}
        </div>
      )}
      <div className="fi-mobile">
        {["List", "Chart", "Info"].map((name) => (
          <button aria-pressed={mobile === name} key={name} onClick={() => switchTo(name)}>
            {name}
          </button>
        ))}
      </div>
      <div
        className="fi-grid"
        data-reverse={v.reverse}
        style={{
          gridTemplateColumns: [
            v.left ? `min(${v.width}px, 23vw)` : "0px",
            "minmax(0,1fr)",
            v.right ? "clamp(262px,24vw,410px)" : "0px",
          ]
            .filter(Boolean)
            [v.reverse ? "reverse" : "slice"]()
            .join(" "),
        }}
      >
        <aside className="fi-list" data-show={v.left}>
          {strip}
        </aside>
        <main>{price}</main>
        <aside className="fi-detail" data-show={v.right}>
          {info}
        </aside>
      </div>
    </div>
  );
}
