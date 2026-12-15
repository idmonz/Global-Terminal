import { useState } from "react";
import type { Bar } from "@/lib/personal";

export const price = (n: number | null) =>
  n === null
    ? "Unknown"
    : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (n: number | null) =>
  n === null ? "Unknown" : (n > 0 ? "+" : "") + n.toFixed(2) + "%";
export function Spark({ bars }: { bars: Bar[] }) {
  const values = bars.slice(-22).map((b) => b.close);
  if (values.length < 2) return <span>—</span>;
  const lo = Math.min(...values),
    range = Math.max(...values) - lo;
  return (
    <svg aria-hidden="true" width="76" height="30" viewBox="0 0 76 30">
      <polyline
        points={values
          .map((v, i) =>
            [(i * 74) / (values.length - 1) + 1, 27 - (24 * (v - lo)) / (range || 1)].join(","),
          )
          .join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export function PriceChart({ bars }: { bars: Bar[] }) {
  const [cursor, setCursor] = useState<number | null>(null);
  const [length, setLength] = useState(48);
  const rows = bars.slice(-length);
  if (rows.length < 2) return <p role="status">Closed bars unavailable</p>;
  const values = rows.map((b) => b.close),
    lo = Math.min(...values),
    hi = Math.max(...values);
  const maxVol = Math.max(...rows.map((r) => r.volume ?? 0), 1);
  const step = 660 / (rows.length - 1);
  const y = (v: number) => 182 - ((v - lo) / (hi - lo || 1)) * 160;
  const line = values.map((v, i) => [i * step, y(v)].join(",")).join(" ");
  const i = Math.min(cursor ?? rows.length - 1, rows.length - 1);
  const bar = rows[i];
  return (
    <div className="pc-chart">
      <div className="pc-row">
        <div className="pc-range">
          {[7, 30, 48].map((n) => (
            <button
              key={n}
              aria-pressed={length === n}
              onClick={() => {
                setLength(n);
                setCursor(null);
              }}
            >
              {n} bars
            </button>
          ))}
        </div>
        <output>
          {bar.date} · {price(bar.close)}
        </output>
      </div>
      <div
        className="pc-plot"
        role="slider"
        aria-label="Bar close"
        aria-valuenow={i}
        aria-valuemin={0}
        aria-valuemax={rows.length - 1}
        aria-valuetext={bar.date + " " + price(bar.close)}
        tabIndex={0}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setCursor(
            Math.max(
              0,
              Math.min(
                rows.length - 1,
                Math.round(((e.clientX - rect.left) / rect.width) * (rows.length - 1)),
              ),
            ),
          );
        }}
        onPointerLeave={() => setCursor(null)}
        onKeyDown={(e) => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
            e.preventDefault();
            setCursor(
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? rows.length - 1
                  : Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowLeft" ? -1 : 1))),
            );
          }
        }}
      >
        <svg data-renderer="personal-history" viewBox="0 0 660 235" preserveAspectRatio="none">
          <defs>
            <linearGradient id="pc-fill" x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".34" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4].map((k) => (
            <path
              key={k}
              d={"M0 " + (22 + 40 * k) + "H660"}
              stroke="var(--edge)"
              strokeDasharray="4 4"
            />
          ))}
          <polygon fill="url(#pc-fill)" points={"0,227 " + line + " 660,227"} />
          {rows.map((r, j) =>
            r.volume === null ? null : (
              <rect
                key={r.date}
                x={j * step - step * 0.31}
                y={235 - (29 * r.volume) / maxVol}
                width={step * 0.62}
                height={(29 * r.volume) / maxVol}
                fill={j && r.close < rows[j - 1].close ? "var(--red)" : "currentColor"}
                opacity=".4"
              />
            ),
          )}
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
          <path d={"M" + i * step + " 0V235"} stroke="var(--faint)" strokeDasharray="3 4" />
        </svg>
        <i style={{ left: (i * step) / 6.6 + "%", top: y(bar.close) / 2.35 + "%" }} />
        {[0, 1, 2, 3, 4].map((k) => (
          <span key={k} style={{ top: (22 + 40 * k) / 2.35 + "%" }}>
            {price(hi - (k * (hi - lo)) / 4)}
          </span>
        ))}
      </div>
      <div className="pc-dates">
        {[0, 1, 2, 3, 4].map((k) => (
          <span key={k}>
            {rows[Math.round((k * (rows.length - 1)) / 4)].date
              .slice(
                rows[0].date.slice(0, 10) === rows.at(-1)?.date.slice(0, 10) ? 11 : 5,
                rows[0].date.slice(0, 10) === rows.at(-1)?.date.slice(0, 10) ? 16 : 10,
              )
              .replace("-", "/")}
          </span>
        ))}
      </div>
    </div>
  );
}
