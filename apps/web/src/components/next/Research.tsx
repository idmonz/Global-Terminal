import { useState, useEffect } from "react";
import { AudioLines, BookMarked, FlaskConical } from "lucide-react";
import {
  fmt,
  stamp,
  epoch,
  iso,
  selection,
  pick,
  save,
  detached,
  type Desk,
  type Metrics,
  type Experiment,
  type Note,
  type Spec,
  type Book,
} from "./model";
import { LinkedChart } from "./Runtime";
import { Orb } from "./Home";
type Curve = { time: number; nav: number; drawdown: number; benchmark?: number };
type Fill = {
  cash: number;
  realized: number;
  slippage: number;
  time: number;
  open_time: number;
  bar_time: number;
  side: string;
  price: number | null;
  quantity: number;
  fee: number;
  status: string;
  reason: string;
};
type Run = Experiment & {
  result: { metrics: Metrics; curve: Curve[]; ledger: Fill[]; split: { is: Metrics; oos: Metrics } };
};
function Versions({ d }: { d: Desk }) {
  return (
    <div className="stack">
      <small>{d.l("Published versions", "저장된 버전")}</small>
      {d.s.library
        .filter((v) => String(v.spec.schema_version) !== "1.0.0")
        .map((v) => (
          <button
            key={v.hash}
            aria-pressed={v.hash === d.p.version}
            onClick={() => d.go(d.p.view, pick(v))}
          >
            {v.spec.title} · {v.spec.symbol} · v{v.spec.version}
          </button>
        ))}
      <button onClick={() => d.go("Studio")}>＋ Studio</button>
    </div>
  );
}
function Series({ curve, orders = [] }: { curve: Curve[]; d: Desk; orders?: Fill[] }) {
  const [includeBenchmark, toggleBenchmark] = useState(true);
  const [row, choose] = useState(-1),
    current = curve[row] || curve.at(-1);
  if (!current) return <p>—</p>;
  const values = curve
      .flatMap((v) => [v.nav, (includeBenchmark ? v.benchmark : null) ?? v.nav])
      .filter((v) => v != null),
    min = Math.min(...values),
    max = Math.max(...values),
    dd = Math.max(0.01, ...curve.map((v) => v.drawdown));
  const x = (i: number) => (i * 1000) / Math.max(curve.length - 1, 1),
    y = (n: number) => 18 + (220 * (max - n)) / (max - min || 1);
  const line = (key: keyof Curve) =>
    curve
      .map((v, i) =>
        v[key] == null
          ? ""
          : (curve[i - 1]?.[key] == null ? "M" : "L") +
            x(i) +
            " " +
            (key === "drawdown" ? 268 + (70 * v.drawdown) / dd : y(v[key]!)),
      )
      .join(" ");
  return (
    <div className="line">
      <div className="row wrap">
        <em>NAV {fmt(current.nav)}</em>
        {current.benchmark != null && (
          <button aria-pressed={includeBenchmark} onClick={() => toggleBenchmark(!includeBenchmark)}>
            Benchmark {fmt(current.benchmark)}
          </button>
        )}
        <span className="neg">DD {fmt(current.drawdown)}%</span>
        <small className="push">{stamp(current.time)} UTC</small>
      </div>
      <svg
        className="curve"
        viewBox="0 0 1000 350"
        preserveAspectRatio="none"
        role="img"
        aria-label="NAV · Drawdown"
        onPointerMove={(e) =>
          choose(
            Math.round(
              ((e.clientX - e.currentTarget.getBoundingClientRect().left) /
                e.currentTarget.clientWidth) *
                (curve.length - 1),
            ),
          )
        }
      >
        {[18, 73, 128, 183, 238, 268, 338].map((v) => (
          <path key={v} d={"M0 " + v + "h1000"} stroke="var(--edge)" />
        ))}
        <path d={line("nav")} stroke="var(--mint)" fill="none" strokeWidth={2} />
        {includeBenchmark && <path d={line("benchmark")} stroke="#ad91ee" fill="none" />}
        <path d={line("drawdown")} stroke="var(--down)" strokeWidth={1.7} fill="none" />
        {orders.map((v) => {
          const i = curve.findIndex((c) => c.time === v.bar_time);
          return i < 0 || v.status !== "FILLED" ? null : (
            <circle
              key={i}
              cx={x(i)}
              cy={y(curve[i].nav)}
              fill={v.side === "BUY" ? "var(--up)" : "var(--down)"}
              r={4}
            />
          );
        })}
        <path stroke="var(--sub)" strokeDasharray="3 4" d={"M" + x(curve.indexOf(current)) + " 0v350"} />
      </svg>
      <input
        type="range"
        aria-label="NAV"
        value={curve.indexOf(current)}
        max={curve.length - 1}
        onChange={(e) => choose(+e.target.value)}
      />
      <div className="row">
        <small>{stamp(curve[0].time)}</small>
        <small className="push">{stamp(curve.at(-1)!.time)}</small>
      </div>
    </div>
  );
}
export function Lab({ d }: { d: Desk }) {
  return <ExperimentLab d={d} key={JSON.stringify(d.p)} />;
}
function ExperimentLab({ d }: { d: Desk }) {
  const { p, go, s, r, l, version } = d,
    act = r.act,
    records = s.research.experiments,
    prior = records.find((v) => v.key === p.experiment);
  const modern = version?.spec.schema_version === "3.1.0",
    ict = s.research.exit31;
  const initial = prior?.settings as unknown as
    | {
        exit_spec: Spec | null;
        risk: { hold: boolean; invalidate: boolean; stop_bps: number; take_bps: number };
      }
    | undefined;
  const [exit, chooseExit] = useState<Spec | null>(
    initial
      ? initial.exit_spec
      : modern && version?.spec.cadence === "15m"
        ? { ...ict, symbol: p.symbol }
        : null,
  );
  const [risk, policy] = useState(
    initial?.risk || { hold: !exit, invalidate: false, stop_bps: 0, take_bps: 0 },
  );
  const [tab, show] = useState(prior ? "Results" : "Settings");
  const [run, set] = useState<Run>(),
    [other, compare] = useState(""),
    [cfg, edit] = useState<Record<string, number>>(
      prior?.settings || {
        cash: 10000,
        fraction_bps: 5000,
        fee_bps: 10,
        slippage_bps: 5,
        hold_bars: 8,
        split: d.start + Math.floor(((p.t - d.start) * 0.7) / 86400) * 86400,
      },
    );
  useEffect(() => {
    let ok = true;
    const timer = setTimeout(async () => {
      if (p.experiment) {
        const v = (await act("record", { key: p.experiment })) as Run | undefined;
        if (ok) set(v);
      }
    }, 0);
    return () => {
      ok = false;
      clearTimeout(timer);
    };
  }, [act, p.experiment]);
  function open(v: Experiment) {
    go("Lab", {
      ...detached,
      version: v.version,
      symbol: v.symbol,
      t: v.until,
      experiment: v.key,
      revision: v.revision,
      ...(p.version === v.version && p.revision === v.revision
        ? { activation: p.activation, episode: p.episode }
        : {}),
    });
  }
  async function simulate() {
    const v = (await r.act("simulate", {
      version: p.version,
      revision: p.revision,
      until: p.t,
      settings: modern ? { ...cfg, risk, exit_spec: exit } : cfg,
    })) as Run | undefined;
    if (v) {
      set(v);
      open(v);
    }
  }
  const result = run?.result,
    compareWith = records.find((v) => v.key === other);
  return (
    <main className="split lab" data-panel={tab}>
      <div className="labtabs row">
        {["Settings", "Results", "Trades", "Compare"].map((x, i) => (
          <button key={x} aria-pressed={tab === x} onClick={() => show(x)}>
            {l(x, ["설정", "결과", "체결", "비교"][i])}
          </button>
        ))}
      </div>
      <aside className="dot pad stack">
        <em>
          <FlaskConical /> Experiment Lab
        </em>
        <Versions d={d} />
        {version && (
          <>
            <label>
              {l("Snapshot", "데이터셋")}
              <select
                value={p.revision || ""}
                onChange={(e) =>
                  go("Lab", { revision: e.target.value || null, experiment: null, activation: null })
                }
              >
                <option value="">SIM · original</option>
                {s.research.revisions
                  .filter((v) => v.version === p.version)
                  .map((v) => (
                    <option key={v.key} value={v.key}>
                      {v.dataset.slice(0, 12)} · {v.close}
                    </option>
                  ))}
              </select>
            </label>
            {["cash", "fraction_bps", "fee_bps", "slippage_bps", "hold_bars"].map((k, i) => (
              <label key={k}>
                {l(
                  ["Initial USDT", "Size · bp", "Fees · bp", "Slippage · bp", "Hold · bars"][i],
                  ["초기 자금 USDT", "비중 · bp", "수수료 · bp", "슬리피지 · bp", "보유 봉 수"][i],
                )}
                <input
                  type="number"
                  value={cfg[k]}
                  onChange={(e) => edit({ ...cfg, [k]: +e.target.value })}
                />
              </label>
            ))}
            <label>
              IS / OOS · UTC
              <input
                type="datetime-local"
                value={iso(cfg.split)}
                onChange={(e) => {
                  if (e.target.value) edit({ ...cfg, split: epoch(e.target.value + "Z") });
                }}
              />
            </label>
            {modern && (
              <>
                <em>Execution 2.0 · CLOSE_TRIGGER</em>
                <label>
                  {l("Exit strategy", "청산 조건")}
                  <select
                    aria-label="Exit strategy"
                    value={exit ? JSON.stringify(exit) : ""}
                    onChange={(e) => chooseExit(e.target.value ? JSON.parse(e.target.value) : null)}
                  >
                    <option value="">Risk only</option>
                    {version.spec.cadence === "15m" && (
                      <option value={JSON.stringify({ ...ict, symbol: p.symbol })}>
                        ICT · {ict.title}
                      </option>
                    )}
                    {s.library
                      .filter(
                        (x) =>
                          x.spec.symbol === p.symbol &&
                          x.spec.schema_version === "3.1.0" &&
                          x.spec.cadence === version.spec.cadence,
                      )
                      .map((x) => (
                        <option key={x.hash} value={JSON.stringify(x.spec)}>
                          {x.spec.title} v{x.spec.version}
                        </option>
                      ))}
                  </select>
                </label>
                {exit && (
                  <details>
                    <summary>Exit AST</summary>
                    <pre>{JSON.stringify(exit.root, null, 2)}</pre>
                  </details>
                )}
                {(["hold", "invalidate"] as const).map((k) => (
                  <button
                    key={k}
                    aria-pressed={risk[k]}
                    onClick={() => policy({ ...risk, [k]: !risk[k] })}
                  >
                    {k === "hold" ? "Fixed hold" : "Exit on entry FALSE"} · {risk[k] ? "ON" : "OFF"}
                  </button>
                ))}
                {(["stop_bps", "take_bps"] as const).map((k) => (
                  <label key={k}>
                    {k} · 0 off
                    <input
                      type="number"
                      value={risk[k]}
                      onChange={(e) => policy({ ...risk, [k]: +e.target.value })}
                    />
                  </label>
                ))}
                <small>Exit first · no re-entry · no intrabar fills</small>
                {p.t < d.end && (
                  <button onClick={() => go("Lab", { t: d.end, experiment: null })}>
                    Extend to SIM end ↗
                  </button>
                )}
              </>
            )}
            <button className="cta" disabled={!!r.pending} onClick={simulate}>
              {l("Run experiment", "실험 실행")}
            </button>
          </>
        )}
      </aside>
      <section className="pad">
        <h2>{l("Synthetic long / flat", "합성 보유 / 현금")} · SIM</h2>
        <p>
          {l(
            "Next eligible open · 0.01 tick · 0.000001 lot · marked at last close. No real orders.",
            "다음 적격 시가 · 가격 틱 0.01 · 수량 단위 0.000001 · 마지막 종가 평가. 실제 주문 없음.",
          )}
        </p>
        {records.length > 0 && (
          <div className="row wrap">
            {records.map((v) => (
              <button key={v.key} aria-pressed={v.key === p.experiment} onClick={() => open(v)}>
                {v.symbol} · {v.key.slice(0, 6)}
              </button>
            ))}
          </div>
        )}
        {result && run ? (
          <>
            <div className="row line wrap">
              <b>
                {run.key.slice(0, 10)} · {run.symbol} · {stamp(run.until)}
              </b>
              <button onClick={() => go("Memory")}>{l("Save note", "기록 저장")}</button>
              <button onClick={() => go("Copilot")}>Copilot</button>
              <button onClick={() => save("experiment", run)}>JSON</button>
            </div>
            <div className="labresults">
              <Series curve={result.curve} orders={result.ledger} d={d} />
              {modern && (
                <>
                  <p>
                    Benchmark {fmt(result.metrics.benchmark_nav)} USDT · PF{" "}
                    {fmt(result.metrics.profit_factor)} · Win % {fmt(result.metrics.win_rate_pct)}{" "}
                    {result.metrics.low_sample ? "· <10 closed trades" : ""}
                  </p>
                  <details>
                    <summary>Market · 15m / Fills</summary>
                    <LinkedChart d={d} />
                  </details>
                </>
              )}
            </div>
            <div className="labcompare">
              <label>
                {l("Compare run", "실험 비교")}
                <select value={other} onChange={(e) => compare(e.target.value)}>
                  <option value="">—</option>
                  {records
                    .filter((v) => v.key !== run.key)
                    .map((v) => (
                      <option key={v.key} value={v.key}>
                        {v.symbol} · v{s.library.find((x) => x.hash === v.version)?.spec.version} ·{" "}
                        {v.key.slice(0, 8)} · {stamp(v.until)}
                      </option>
                    ))}
                </select>
              </label>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "USDT",
                        "NAV",
                        "Return %",
                        "DD %",
                        "Fees",
                        "Exposure %",
                        "True",
                        "Signals",
                        "Orders",
                        "Fills",
                        "Trades",
                        "Blocked",
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[result.metrics, result.split.is, result.split.oos, compareWith?.metrics].map(
                      (m, i) =>
                        m && (
                          <tr key={i}>
                            <td>{["All", "IS", "OOS", "Reference"][i]}</td>
                            {[
                              "nav",
                              "return_pct",
                              "drawdown",
                              "fees",
                              "exposure_pct",
                              "conditions",
                              "signals",
                              "orders",
                              "fills",
                              "trades",
                              "blocked",
                            ].map((k, j) => (
                              <td key={k}>{fmt(m[k], j < 5 ? 2 : 0)}</td>
                            ))}
                          </tr>
                        ),
                    )}
                  </tbody>
                </table>
              </div>
              <details>
                <summary>{l("Run inputs and provenance", "실험 입력 및 출처")}</summary>
                <pre>
                  {JSON.stringify([records.find((v) => v.key === run.key), compareWith], null, 2)}
                </pre>
              </details>
            </div>
            <div className="labtrades">
              <h2>{l("Simulated ledger", "가상 체결 원장")}</h2>
              {!result.ledger.length ? (
                <p>{l("No simulated orders", "가상 주문 없음")}</p>
              ) : (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Decision UTC",
                          "Next open",
                          "Side",
                          "Status",
                          "Price",
                          "Qty",
                          "Fee",
                          "Slip",
                          "Cash",
                          "Realized",
                        ].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.ledger.map((v) => (
                        <tr key={v.time}>
                          <td>
                            <button
                              onClick={() =>
                                go("Markets", { t: v.time, tf: version?.spec.cadence || "15m" })
                              }
                            >
                              {stamp(v.time)} ↗
                            </button>
                          </td>
                          <td>{stamp(v.open_time)}</td>
                          <td>{v.side}</td>
                          <td>
                            {v.status} · {v.reason}
                          </td>
                          <td>{fmt(v.price)}</td>
                          <td>{fmt(v.quantity, 6)}</td>
                          <td>{fmt(v.fee, 6)}</td>
                          <td>{fmt(v.slippage, 6)}</td>
                          <td>{fmt(v.cash)}</td>
                          <td>{fmt(v.realized)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        ) : (
          <p>
            {l(
              "Choose a published version and run the simulator.",
              "저장된 버전과 실험 조건을 선택하세요.",
            )}
          </p>
        )}
      </section>
    </main>
  );
}
export function Memory({ d }: { d: Desk }) {
  const { l, s, r, go, p, version } = d,
    [text, write] = useState(""),
    [tags, tag] = useState(""),
    [q, search] = useState(""),
    [note, edit] = useState<Note>(),
    [history, show] = useState<unknown>();
  async function remember() {
    const v = await r.act("remember", {
      note: {
        text,
        key: note?.key || null,
        tags: tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        context: note?.context || selection(p),
      },
    });
    if (v) {
      write("");
      tag("");
      edit(undefined);
      show(undefined);
    }
  }
  return (
    <main className="home duo">
      <section className="box stack">
        <h2>
          <BookMarked /> Research Memory
        </h2>
        <Versions d={d} />
        {version && (
          <>
            <p>
              {note?.symbol || p.symbol} · {stamp(note?.context.t || p.t)} ·{" "}
              {note ? l("Editing saved context", "기존 문맥 편집") : version.spec.title}
            </p>
            <textarea aria-label="Note" rows={6} value={text} onChange={(e) => write(e.target.value)} />
            <input
              placeholder={l("Tags separated by commas", "쉼표로 태그 구분")}
              value={tags}
              onChange={(e) => tag(e.target.value)}
            />
            <button className="cta" disabled={!text.trim()} onClick={remember}>
              {l("Save research", "연구 기록 저장")}
            </button>
            <button onClick={() => go("Copilot")}>Copilot ↗</button>
          </>
        )}
      </section>
      <section className="box">
        <input
          aria-label="Search notes"
          placeholder={l("Search notes", "기록 검색")}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        {s.research.notes
          .filter((x) => (x.text + x.tags).toLowerCase().includes(q.toLowerCase()))
          .map((x) => (
            <div className="line" key={x.key}>
              <small>
                {x.symbol} · {stamp(x.context.t)} · {x.tags.join(" · ")}
              </small>
              <h2>{x.text}</h2>
              <div className="row wrap">
                {(["Markets", "Lab", "Copilot"] as const).map((v) => (
                  <button key={v} onClick={() => go(v, { ...x.context, symbol: x.symbol })}>
                    {v} ↗
                  </button>
                ))}
                <button
                  onClick={() => {
                    edit(x);
                    write(x.text);
                    tag(x.tags.join(","));
                  }}
                >
                  {l("Edit", "편집")}
                </button>
                <button onClick={async () => show(await r.act("noteHistory", { key: x.key }))}>
                  {l("History", "이력")}
                </button>
                <button onClick={() => save("research", x)}>JSON</button>
                <button
                  onClick={() => {
                    if (confirm(l("Delete this note?", "이 기록을 삭제할까요?"))) {
                      void r.act("forget", { key: x.key });
                      show(undefined);
                      edit(undefined);
                      write("");
                    }
                  }}
                >
                  {l("Delete", "삭제")}
                </button>
              </div>
            </div>
          ))}
        {!s.research.notes.length && <p>{l("No saved research", "저장한 기록 없음")}</p>}
        {history != null && <pre>{JSON.stringify(history, null, 2)}</pre>}
      </section>
    </main>
  );
}
type Summary = {
  summary: string;
  summary_ko: string;
  citations: { label: string; label_ko: string; tool: string; value: string; ref: unknown }[];
};
export function Copilot({ d }: { d: Desk }) {
  return <Explain d={d} key={JSON.stringify(d.p)} />;
}
function Explain({ d }: { d: Desk }) {
  const { s, l, ko, p, r, go, version } = d,
    [answer, set] = useState<Summary>(),
    [book, scope] = useState(""),
    [source, show] = useState<unknown>(),
    [key, choose] = useState("");
  const prior = s.library.filter(
    (v) => v.spec.strategy_id === version?.spec.strategy_id && v.hash !== p.version,
  );
  return (
    <main className="home duo">
      <section className="box cop">
        <em>
          <AudioLines /> GLOBAL COPILOT
        </em>
        <Orb />
        <h2>{l("Evidence summary · no model", "근거 요약 · 모델 미연결")}</h2>
        <p>BLOCKED_MODEL_ACCESS · {l("Read only", "읽기 전용")}</p>
        {version?.spec.schema_version === "3.1.0" && (
          <select
            aria-label="Portfolio context"
            value={book}
            onChange={(e) => {
              scope(e.target.value);
              set(undefined);
              show(undefined);
            }}
          >
            <option value="">No holdings</option>
            {s.research.portfolios.map((b) => (
              <option key={b.key} value={b.key}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        {version && (
          <button
            className="cta"
            onClick={async () => {
              show(undefined);
              set(
                (await r.act("explain", {
                  context: { ...selection(p), ...(book ? { portfolio: book } : {}) },
                })) as Summary | undefined,
              );
            }}
          >
            {l("Explain selection", "선택 근거 설명")}
          </button>
        )}
        <Versions d={d} />
      </section>
      <section className="box">
        <h2>
          {version?.spec.title || l("Select a strategy", "전략 선택")} · {stamp(p.t)}
        </h2>
        {prior.length > 0 && (
          <>
            <label>
              {l("Compare version", "버전 비교")}
              <select value={key} onChange={(e) => choose(e.target.value)}>
                <option value="">—</option>
                {prior.map((v) => (
                  <option key={v.hash} value={v.hash}>
                    v{v.spec.version}
                  </option>
                ))}
              </select>
            </label>
            {key && (
              <div className="row">
                <pre>{JSON.stringify(prior.find((v) => v.hash === key)?.spec, null, 2)}</pre>
                <pre>{JSON.stringify(version?.spec, null, 2)}</pre>
              </div>
            )}
          </>
        )}
        {answer && (
          <>
            <h2>{ko ? answer.summary_ko : answer.summary}</h2>
            <div className="row">
              <button onClick={() => go("Markets")}>Markets ↗</button>
              <button onClick={() => go("Memory")}>Memory ↗</button>
            </div>
            {source != null && <pre data-citation>{JSON.stringify(source, null, 2)}</pre>}
            {answer.citations.map((c, i) => (
              <button
                className="line row"
                key={c.tool}
                onClick={async () => show(await r.act("resolve", { ref: c.ref }))}
              >
                <em>
                  [{i + 1}] {ko ? c.label_ko : c.label}
                </em>
                {c.value}
              </button>
            ))}
          </>
        )}
      </section>
    </main>
  );
}
type Exposure = {
  nav: number;
  pnl?: number;
  covariance?: number[][];
  portfolio?: string;
  n?: number;
  coverage: string;
  drawdown: number;
  curve: Curve[];
  rows: {
    symbol: string;
    mark: number;
    value: number;
    quantity: number;
    weight: number;
    risk: number | null;
  }[];
  correlation: number[][];
  source: string;
};
export function Portfolio({ d }: { d: Desk }) {
  const [key, select] = useState<string | null>(d.s.research.portfolios?.[0]?.key ?? null);
  const book = d.s.research.portfolios?.find((v) => v.key === key);
  return <Positions key={key || "demo"} d={d} book={book} select={select} />;
}
function Positions({ d, book, select }: { d: Desk; book?: Book; select: (v: string | null) => void }) {
  const [name, rename] = useState(book?.name || "Research"),
    [csv, input] = useState(book?.csv || "symbol,quantity,cost,acquired\n");
  const [preview, check] = useState<{ book: Book; hash: string }>();
  const ref = { key: book?.key || null, expected: book?.n || 0 },
    id = book?.key;
  async function submit() {
    if (!preview) return;
    const result = (await d.r.act("saveBook", { name, csv, ...ref, confirm: preview.hash })) as
      | Book
      | undefined;
    if (result) {
      select(result.key);
      check(undefined);
    }
  }
  const { l, r, p, go } = d,
    act = r.act,
    [response, set] = useState<Exposure & { t: number }>();
  const x =
    response?.t === p.t && response.portfolio === id && response.n === book?.n ? response : undefined;
  useEffect(() => {
    let ok = true;
    const timer = setTimeout(async () => {
      const res = id ? await act("valueBook", { key: id, t: p.t }) : await act("portfolio", { t: p.t });
      if (ok) set(res as Exposure & { t: number });
    }, 0);
    return () => {
      ok = false;
      clearTimeout(timer);
    };
  }, [act, p.t, id, book?.n]);
  return (
    <main className="split">
      <section className="pad">
        <div className="row wrap">
          <button aria-pressed={!book} onClick={() => select(null)}>
            Demo
          </button>
          {d.s.research.portfolios?.map((v) => (
            <button key={v.key} aria-pressed={v.key === id} onClick={() => select(v.key)}>
              {v.name}
            </button>
          ))}
        </div>
        <em>
          {book
            ? l("MANUAL SNAPSHOT · HYPOTHETICAL HISTORY", "직접 입력 · 고정 수량 가정")
            : l("SYNTHETIC DEMO · ORIGINAL", "합성 예시 · 원본")}{" "}
          / X-RAY
        </em>
        {book && <p>Cost P&amp;L · {fmt(x?.pnl)} USDT · SIM</p>}
        {x && x.t === p.t ? (
          <>
            <h1>{fmt(x.nav)} USDT</h1>
            <p>
              BTC · {l("rebased benchmark", "기준점 조정 벤치마크")}　/　MDD {fmt(x.drawdown)}%　/　
              {l("Marks", "가격")} {x.coverage}
            </p>
            <Series curve={x.curve} d={d} />
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {["SIM", "Qty", "Mark", "USDT", "Weight %", "Risk %"].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {x.rows.map((v) => (
                    <tr key={v.symbol}>
                      <td>
                        <button onClick={() => go("Markets", { ...detached, symbol: v.symbol })}>
                          {v.symbol} ↗
                        </button>
                      </td>
                      <td>{v.quantity}</td>
                      <td>{fmt(v.mark)}</td>
                      <td>{fmt(v.value)}</td>
                      <td>{fmt(v.weight * 100)}</td>
                      <td>{fmt(v.risk == null ? null : v.risk * 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>{x.source} · SIM · UTC</p>
          </>
        ) : (
          <p>{l("No marks available", "가격 대기 중")}</p>
        )}
      </section>
      <section className="dock">
        <div className="stack">
          <h2>{book ? l("Edit holdings", "보유 자산 수정") : l("Add holdings", "보유 자산 입력")}</h2>
          <label>
            Name
            <input
              aria-label="Portfolio name"
              value={name}
              onChange={(e) => {
                rename(e.target.value);
                check(undefined);
              }}
            />
          </label>
          <label>
            CSV · SIM / USDT
            <textarea
              aria-label="Holdings CSV"
              rows={5}
              value={csv}
              onChange={(e) => {
                input(e.target.value);
                check(undefined);
              }}
            />
          </label>
          <small>BTCUSDT,0.02,60000,　·　ETHUSDT,1,,</small>
          <button
            className="soft"
            onClick={async () => check((await r.act("previewBook", { name, csv })) as typeof preview)}
          >
            Preview CSV
          </button>
          {preview && (
            <>
              <pre>{preview.book.csv}</pre>
              <small>Local session · until erased · no broker access</small>
              <button className="cta" onClick={submit}>
                {l("Confirm local save", "로컬 저장 동의")}
              </button>
            </>
          )}
          {book && (
            <div className="row wrap">
              <button onClick={() => save("holdings", book)}>Export JSON</button>
              <button
                onClick={async () => {
                  if (confirm("Delete local holdings?") && (await r.act("deleteBook", ref)))
                    select(null);
                }}
              >
                Delete holdings
              </button>
            </div>
          )}
        </div>
        {book && x?.covariance && (
          <details>
            <summary>Covariance</summary>
            <pre>{JSON.stringify(x.covariance, null, 2)}</pre>
          </details>
        )}
        <h2>{l("Allocation", "자산 비중")}</h2>
        {x?.t === p.t && (
          <>
            {x.rows.map((v) => (
              <div key={v.symbol} className="line">
                {v.symbol} · {fmt(v.weight * 100)}%
                <div className="weight" style={{ width: v.weight * 100 + "%" }} />
              </div>
            ))}
            <h2>{l("Correlation", "상관관계")}</h2>
            <div className="scroll">
              <table>
                <tbody>
                  {x.correlation.map((row, i) => (
                    <tr key={i}>
                      <th>{x.rows[i].symbol}</th>
                      {row.map((v, j) => (
                        <td key={j}>{fmt(v)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p>
          {book
            ? l("Constant holdings. No cash flows.", "고정 수량 가정 · 입출금 제외")
            : l(
                "Fixed demo positions. Your watchlist is separate.",
                "고정 예시 포지션입니다. 관심 종목과 별개입니다.",
              )}
        </p>
      </section>
    </main>
  );
}
