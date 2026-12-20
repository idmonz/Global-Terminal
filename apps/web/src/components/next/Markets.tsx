import { useEffect, useState } from "react";

import { Universe, Proof } from "./Home";
import { priceRows, fmt, stamp, tf, bars, type Desk, type Trace, type Revision } from "./model";
type Sample = { bars: number[][]; trace: Trace; known_at: number; dataset: string };
type Branch = Revision & {
  diff: {
    changes: { time: number; before: string; after: string; kind: string }[];
    affected: unknown[];
  };
};
import { route55 } from "./ResearchLens";
import { Chart } from "./Runtime";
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
        toggle(localStorage.getItem("orbit.split") === "1");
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
          <a
            className="fi-go"
            href={route55(
              asset.kind === "crypto" ? asset.symbol.slice(0, 3).toLowerCase() : "aur-us",
              "Market",
              p.t,
            )}
          >
            {l("Research lens", "연결 분석")} ↗
          </a>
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
            <button
              aria-pressed={split}
              onClick={() => {
                toggle(!split);
                localStorage.setItem("orbit.split", split ? "0" : "1");
              }}
            >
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
          <Chart
            d={d}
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
        {last && p.t - last[0] >= ({ "1d": 86400, "4h": 14400, "1h": 3600, "15m": 900 }[frame] || 900) && (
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
