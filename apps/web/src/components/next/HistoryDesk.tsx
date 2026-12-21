"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Orbit, ArrowLeft, Database, ArrowUpRight } from "lucide-react";
import { Chart } from "./Runtime";
import { stamp, type Desk, type NodeSpec, type Spec } from "./model";

type Settings = {
  cash: number;
  fraction_bps: number;
  fee_bps: number;
  slippage_bps: number;
  hold_bars: number;
  split: number;
  exit_spec: Spec | null;
  risk: { stop_bps: number; take_bps: number; hold: boolean; invalidate: boolean };
};
type Version = { key: string; spec: Spec; settings: Settings; hash: string };
type Ref = {
  t: number;
  hash: string;
  node: string;
  state: string;
  risk: string;
  event: {
    kind: string;
    id: string;
    zone_id?: string;
    side: string;
    low?: number;
    high?: number;
    origin: number;
    available_at: number;
  };
};
type Summary = {
  key: string;
  version: string;
  active: string;
  source: string;
  strategy: string;
  symbol: string;
  branch: string | null;
  metrics: Record<string, number | null>;
};
type Run = Summary & {
  events: Ref[];
  trace: string;
  policy: string;
  known_at: number;
  ledger_hash: string;
  ledger: { bar_time: number; price: number; side: string; status: string; trigger: string }[];
  samples: number[][];
  funnel: Record<string, number>;
};
type Note = { key: string; text: string; run: string; hash: string; t: number; event: string };
type List = {
  first: number;
  end: number;
  template: Spec;
  exit: Spec;
  versions: Version[];
  activations: { key: string; version: string }[];
  notes: Note[];
  branches: { key: string; symbol: string }[];
  runs: Summary[];
};
type Page = {
  identity: string;
  source: string;
  rows: number[][];
  end: number;
  known_at: number;
  coverage: Record<string, number>;
};
const tabs = ["Studio", "Radar", "Markets", "Lab", "Memory", "Copilot"],
  symbols = ["BTCUSDT", "ETHUSDT", "SOLUSDT"];
const empty: number[][] = [];
const shorten = (s?: string) => s?.slice(0, 10) ?? "—";
function flat(n: NodeSpec): NodeSpec[] {
  return [n, ...(n.children || []).flatMap(flat)];
}
function curve(samples: number[][], column: number) {
  const values = samples.map((r) => r[column]),
    min = Math.min(...values),
    max = Math.max(...values);
  return values
    .map((v, i) => [(i * 700) / (values.length - 1), 120 - ((v - min) * 110) / (max - min || 1)].join(","))
    .join(" ");
}

export default function HistoryDesk({ d, leave, initial }: { d: Desk; leave: () => void; initial?: Spec }) {
  const { l } = d,
    query = d.r.query;
  const api = useCallback(
    (op: string, params: Record<string, unknown> = {}, signal?: AbortSignal) =>
      query("history53", { op, params }, signal),
    [query],
  );
  const [info, setInfo] = useState<List>(),
    [symbol, asset] = useState(initial?.symbol || symbols[0]),
    [tab, view] = useState("Studio"),
    [active, activate] = useState(""),
    [version, publish] = useState(""),
    [branch, fork] = useState<string | null>(null),
    [stop, risk] = useState(500),
    [tf, frame] = useState("15m"),
    [t, at] = useState(d.end),
    [split, compare] = useState(""),
    [bars, setBars] = useState<Page>(),
    [peer, setPeer] = useState<Page>(),
    [spec, setSpec] = useState<Spec>(),
    [run, save] = useState<Run>(),
    [selected, pick] = useState<Ref>(),
    [busy, work] = useState(""),
    [done, progress] = useState(0),
    [error, warn] = useState(""),
    [note, text] = useState(""),
    [citation, cite] = useState(""),
    [target, inspect] = useState("choch"),
    [delta, adjust] = useState(1);
  const ctrl = useRef<AbortController | null>(null);
  const restore = useCallback(
    async (key: string, ref?: string) => {
      const result: Run = await api("run", { key });
      const e = ref ? result.events.find((x) => x.event.id === ref) : result.events.at(-1);
      if (ref && !e) throw Error("Missing event");
      const list: List = await api("open");
      const v = list.versions.find((v) => v.key === result.version);
      if (!v) throw Error("Study version unavailable");
      setSpec(v.spec);
      risk(v.settings.risk.stop_bps);
      frame("15m");
      asset(result.symbol);
      activate(result.active);
      publish(result.version);
      fork(result.branch);
      save({ ...result, key });
      pick(e);
      if (e) inspect(e.node);
      at(e?.t || d.end);
      progress(60000);
    },
    [api, d.end],
  );
  useEffect(() => {
    const c = new AbortController();
    api("open", {}, c.signal)
      .then(async (s: List) => {
        if (c.signal.aborted) return;
        setInfo(s);
        setSpec(initial ? { ...initial, schema_version: s.template.schema_version } : s.template);
        const k = new URLSearchParams(location.search);
        if (k.get("run") && !initial) {
          await restore(k.get("run")!, k.get("event") || undefined);
          if (c.signal.aborted) return;
          const timeframe = k.get("frame") || "15m";
          const secondary = k.get("peer") || "";
          const cursor = Number(k.get("cursor"));
          if (["15m", "1h", "4h", "1d"].includes(timeframe)) frame(timeframe);
          if (symbols.includes(secondary)) compare(secondary);
          if (Number.isSafeInteger(cursor) && cursor >= s.first && cursor <= s.end && cursor % 900 === 0)
            at(cursor);
          view("Markets");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) warn(e.message);
      });
    return () => {
      c.abort();
      ctrl.current?.abort();
    };
  }, [api, initial, restore]);
  useEffect(() => {
    const c = new AbortController();
    const page = async (name: string, b: string | null) => ({
      ...(await api("bars", { symbol: name, tf, t, branch: b }, c.signal)),
      identity: JSON.stringify([name, tf, t, b]),
    });
    Promise.all([page(symbol, branch), split ? page(split, null) : Promise.resolve(undefined)])
      .then(([a, b]) => {
        if (!c.signal.aborted) {
          setBars(a);
          setPeer(b);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) warn(e.message);
      });
    return () => c.abort();
  }, [api, symbol, branch, tf, t, split]);
  useEffect(() => {
    if (!run) return;
    const u = new URL(location.href);
    if (u.searchParams.get("run") !== run.key) return;
    u.searchParams.set("frame", tf);
    u.searchParams.set("cursor", String(t));
    if (split) u.searchParams.set("peer", split);
    else u.searchParams.delete("peer");
    history.replaceState(null, "", u);
  }, [run, split, tf, t, selected]);
  function url(key?: string, id?: string) {
    const u = new URL(location.href);
    u.search = "?mode=fixture&history=60k";
    if (key) u.searchParams.set("run", key);
    if (id) u.searchParams.set("event", id);
    history.replaceState(null, "", u);
  }
  function select(e: Ref) {
    pick(e);
    at(e.t);
    frame("15m");
    inspect(e.node);
    view("Markets");
    cite("");
    url(run?.key, e.event.id);
  }
  function reset() {
    save(undefined);
    pick(undefined);
    cite("");
    progress(0);
    url();
  }
  async function action(name: string, fn: (c: AbortSignal) => Promise<void>) {
    if (ctrl.current) return;
    const c = new AbortController();
    ctrl.current = c;
    work(name);
    warn("");
    try {
      await fn(c.signal);
    } catch (e) {
      if (!c.signal.aborted) warn(e instanceof Error ? e.message : "Unavailable");
    } finally {
      if (ctrl.current === c) {
        ctrl.current = null;
        work("");
      }
    }
  }
  const pins = useMemo(
    () =>
      tf === "15m"
        ? run?.events
            .filter((e) => e.t <= t)
            .map((e) => ({ t: e.t, label: e.event.kind, node: e.event.kind, hash: e.hash }))
        : [],
    [run, t, tf],
  );
  const zone = useMemo(
    () =>
      selected?.event.low && selected.event.high && selected.t === t
        ? { low: selected.event.low, high: selected.event.high }
        : undefined,
    [selected, t],
  );
  const chartDesk = {
    ...d,
    version: undefined,
    p: { ...d.p, version: "", revision: null, experiment: null, t, symbol, tf },
  };

  const ready =
    bars?.end === t &&
    bars.identity === JSON.stringify([symbol, tf, t, branch]) &&
    (!split || peer?.identity === JSON.stringify([split, tf, t, null])) &&
    (!run || run.source === bars.source);
  const nodes = spec ? flat(spec.root) : [];
  const current = nodes.find((n) => n.id === target) || nodes[0];
  useEffect(() => {
    document
      .querySelector(".route53 button[aria-pressed=true]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [target, tab]);
  const reload = async () => setInfo(await api("open"));
  function edit(field: string, value: number) {
    if (busy) return;
    const next = structuredClone(spec!);
    Object.assign(flat(next.root).find((n) => n.id === current.id)!, { [field]: value });
    setSpec(next);
    publish("");
    activate("");
    reset();
  }
  function settings(): Settings {
    return {
      cash: 10000,
      fraction_bps: 5000,
      fee_bps: 10,
      slippage_bps: 5,
      hold_bars: 8,
      split: d.end - 12000 * 900,
      exit_spec: info ? { ...info.exit, symbol } : null,
      risk: { stop_bps: stop, take_bps: 0, hold: false, invalidate: false },
    };
  }
  const openRun = (r: Summary) =>
    action("Load", async () => {
      await restore(r.key);
      url(r.key);
      cite("");
      view("Lab");
    });
  const choose = (n: Note) =>
    action("Resolve", async () => {
      const proof = await api("cite", { run: n.run, t: n.t, hash: n.hash, event: n.event });
      await restore(n.run, n.event);
      url(n.run, n.event);
      cite(proof.evidence.hash);
      view("Copilot");
    });
  function step() {
    void action("Replay", async (signal) => {
      let offset = 0;
      progress(0);
      reset();
      while (offset < 60000) {
        const p = await api("advance", { active, branch, offset }, signal);
        if (signal.aborted) return;
        offset = p.done;
        progress(offset);
        if (offset === 60000) {
          save(p);
          pick(p.events.at(-1));
          url(p.key);
          await reload();
        }
      }
    });
  }
  function stopRun() {
    ctrl.current?.abort();
    void api("cancel", { active }).catch(() => {});
    progress(0);
    warn(l("Cancelled · restart from first close", "중단됨 · 처음부터 재실행"));
  }
  const q = selected?.event;
  return (
    <div className="nx h53" data-light={d.light}>
      <header>
        <button className="brand" onClick={leave}>
          <Orbit />
          ORBIT
        </button>
        <nav>
          {tabs.map((x) => (
            <button key={x} aria-current={tab === x ? "page" : undefined} onClick={() => view(x)}>
              {x}
            </button>
          ))}
        </nav>
        <button onClick={leave}>
          <ArrowLeft size={16} /> 1,440
        </button>
      </header>
      <div className="row wrap strip53">
        <Database size={16} />
        <em>60,000 · SIM</em>
        <select
          aria-label="Study symbol"
          disabled={!!busy}
          value={symbol}
          onChange={(e) => {
            asset(e.target.value);
            reset();
            activate("");
            publish("");
            fork(null);
            at(d.end);
            setBars(undefined);
          }}
        >
          {symbols.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <span>Spot / USDT</span>
        <span>UTC · {stamp(t)}</span>
        <small>
          {branch ? "Revision " + shorten(branch) : "Original"} · {shorten(bars?.source)}
        </small>
        {busy && (
          <span role="status">
            {busy} · {done.toLocaleString()} / 60,000
          </span>
        )}
        {busy === "Replay" && <button onClick={stopRun}>{l("Cancel", "중단")}</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {!info || !spec ? (
        <p>Opening synthetic history…</p>
      ) : (
        <main className="stage53">
          <section className="work53">
            <div className="row wrap">
              <h2>{tab}</h2>
              <small>ORBIT SIM extended · orbit-long-v1</small>
              <div className="row push">
                {["15m", "1h", "4h", "1d"].map((f) => (
                  <button
                    key={f}
                    aria-pressed={tf === f}
                    onClick={() => {
                      setBars(undefined);
                      frame(f);
                      if (tf === f) setBars(bars);
                    }}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <select
                aria-label="Compare symbol"
                value={split}
                onChange={(e) => {
                  compare(e.target.value);
                  setPeer(undefined);
                }}
              >
                <option value="">Single</option>
                {symbols.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            {tab === "Studio" && (
              <>
                <div className="row wrap">
                  <b>{spec.title}</b> <small>Entry AST · 3.2</small>
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      setSpec(info.template);
                      activate("");
                      publish("");
                      reset();
                    }}
                  >
                    ICT template
                  </button>
                </div>
                <div className="route53" aria-label="Strategy nodes">
                  {nodes.map((n) => (
                    <button key={n.id} aria-pressed={current.id === n.id} onClick={() => inspect(n.id)}>
                      <em>{n.tf || n.type}</em>
                      {n.kind || n.indicator || n.id}
                    </button>
                  ))}
                </div>
              </>
            )}
            {tab === "Lab" && run && (
              <div className="perf53">
                <b>
                  NAV {run.metrics.nav} USDT　·　DD {run.metrics.drawdown}%
                </b>
                <small>　Purple · gross spot benchmark</small>
                <svg viewBox="0 0 700 130" role="img" aria-label="Equity and benchmark">
                  {[2, 1].map((i) => (
                    <polyline
                      key={i}
                      fill="none"
                      strokeWidth="2"
                      stroke={i === 1 ? "var(--mint)" : "var(--logic)"}
                      points={curve(run.samples, i)}
                    />
                  ))}
                </svg>
                <small>
                  200-bar samples · each series scaled independently · {run.metrics.orders} candidates /{" "}
                  {run.metrics.fills} fills / {run.metrics.trades} round trips · fee {run.metrics.fees} / slip{" "}
                  {run.metrics.slippage} USDT
                </small>
                {run.ledger.map((x) => (
                  <button
                    key={x.bar_time}
                    onClick={() => {
                      at(x.bar_time);
                      frame("15m");
                      view("Markets");
                    }}
                  >
                    {stamp(x.bar_time)} {x.side} {x.price} · {x.status} {x.trigger}
                  </button>
                ))}
              </div>
            )}
            {tab === "Memory" && (
              <>
                <textarea
                  aria-label="Research note"
                  maxLength={320}
                  value={note}
                  onChange={(e) => text(e.target.value)}
                />
                <button
                  disabled={!note.trim() || !selected || !run || !!busy}
                  onClick={() =>
                    action("Save", async () => {
                      await api("remember", {
                        text: note,
                        run: run!.key,
                        hash: selected!.hash,
                        t: selected!.t,
                        event: q!.id,
                      });
                      text("");
                      await reload();
                    })
                  }
                >
                  Save evidence
                </button>
              </>
            )}
            {(tab === "Memory" || tab === "Copilot") && (
              <>
                <p>
                  {l(
                    "Research memory · select a note to resolve the citation",
                    "연구 기록 · 메모를 선택해 근거 확인",
                  )}
                </p>
                {info.notes.map((n) => (
                  <button className="line" key={n.key} onClick={() => choose(n)}>
                    {stamp(n.t)}　{n.text} ↗
                  </button>
                ))}
              </>
            )}
            {tab === "Copilot" && (
              <p>
                Evidence Summary · BLOCKED_MODEL_ACCESS
                <br />
                {citation && selected && run ? (
                  <button onClick={() => select(selected)}>
                    {" "}
                    {run.symbol} · {q?.kind} {q?.side} · {selected.state} · {shorten(citation)} ↗
                  </button>
                ) : (
                  "No citation selected"
                )}
              </p>
            )}
            {ready && bars && bars.rows.length > 1 ? (
              <Chart
                key={symbol + tf + t + branch}
                d={chartDesk}
                rows={bars.rows}
                peer={peer?.rows || empty}
                marker={selected?.t === t ? selected.state : ""}
                light={d.light}
                pins={pins}
                zone={zone}
                onPick={(time) => {
                  const item = run?.events.find((e) => e.t === time);
                  if (item) select(item);
                }}
              />
            ) : (
              <p>{ready ? "No complete bars" : "Loading range…"}</p>
            )}
            <input
              aria-label="History close"
              type="range"
              min={info.first}
              max={info.end}
              step={900}
              value={t}
              onChange={(e) => at(+e.target.value)}
            />
            <div className="row wrap">
              <button onClick={() => at(Math.max(info.first, t - 300 * 900))}>−300 × 15m</button>
              <button onClick={() => at(info.end)}>Latest</button>
              <small>
                {bars?.coverage[tf]} bars · {tf} · up to 300 visible · known {bars && stamp(bars.known_at)}{" "}
                UTC
              </small>
            </div>
          </section>
          <aside className="side53">
            {tab === "Studio" && (
              <>
                <h3>
                  {current.id} · {current.kind || current.type}
                </h3>
                {(["bars", "period", "cooldown", "ttl", "min_gap", "left", "right"] as const)
                  .filter((k) => current[k] !== undefined)
                  .map((k) => (
                    <label key={k}>
                      {k}
                      <input type="number" value={current[k]} onChange={(e) => edit(k, +e.target.value)} />
                    </label>
                  ))}
                <p>
                  Exit AST · 15m INVALIDATED
                  <br />
                  Risk · Independent CLOSE_TRIGGER
                </p>
                <label>
                  Stop · bp
                  <input
                    disabled={!!busy}
                    type="number"
                    value={stop}
                    onChange={(e) => {
                      risk(+e.target.value);
                      activate("");
                      publish("");
                      reset();
                    }}
                  />
                </label>
                <button
                  disabled={!!busy}
                  onClick={() =>
                    action("Publish", async () => {
                      const v = await api("publish", { spec: { ...spec, symbol }, settings: settings() });
                      publish(v.key);
                      activate("");
                      reset();
                      await reload();
                    })
                  }
                >
                  Validate & publish
                </button>
                {version && (
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      action("Activate", async () => {
                        const a = await api("activate", { version });
                        activate(a.key);
                        await reload();
                        view("Radar");
                      })
                    }
                  >
                    Activate research
                  </button>
                )}
              </>
            )}
            <h3>Research replay</h3>
            <small>
              v{shorten(run?.strategy || version)} · {active ? "Active" : "Select a published study"}
            </small>
            <progress value={done} max={60000} />
            <button className="go53" disabled={!active || !!busy} onClick={step}>
              {l("Run 60k", "6만 봉 실행")}
            </button>
            <small>
              Replay only · no Attention writes
              <br />
              10,000 USDT · 50% · 10 / 5 bp fee / slip
            </small>
            {run && (
              <>
                <h3>
                  {run.metrics.conditions} matches · {run.funnel.UNKNOWN} unknown
                </h3>
                {nodes
                  .filter((n) => !["indicator_ref", "field_ref", "literal"].includes(n.type))
                  .map((n) => n.id)
                  .map((x) => (
                    <div key={x} className="row">
                      <span>{x}</span>
                      <b className="push">{run.funnel["node/" + x] ?? 0}</b>
                    </div>
                  ))}
                <small>Node TRUE counts · not trade counts</small>
                {q && selected && (
                  <section className="proof53">
                    <h3>
                      {q.kind} / {q.side}
                    </h3>
                    <span>{stamp(selected.t)} UTC</span>
                    <small>
                      {selected.node} · {selected.state} · {selected.risk}
                      <br />
                      Event {shorten(q.id)} · Zone {shorten(q.zone_id)}
                      <br />
                      Trace {shorten(selected.hash)} · policy {shorten(run.policy)}
                    </small>
                    <button
                      onClick={() => {
                        inspect(selected.node);
                        view("Studio");
                      }}
                    >
                      Node ↗
                    </button>
                    <button onClick={() => select(selected)}>Markets ↗</button>
                  </section>
                )}
                {tab === "Lab" && (
                  <>
                    <label>
                      Correct close · ticks Δ
                      <input type="number" value={delta} onChange={(e) => adjust(+e.target.value)} />
                    </label>
                    <button
                      disabled={!!busy || tf !== "15m" || !ready || !bars?.rows.length || !delta}
                      onClick={() =>
                        action("Revision", async () => {
                          const b = await api("branch", {
                            symbol,
                            parent: branch,
                            t,
                            close: bars!.rows.at(-1)![4] + delta,
                          });
                          setBars(undefined);
                          fork(b.key);
                          reset();
                          await reload();
                        })
                      }
                    >
                      Create branch
                    </button>
                  </>
                )}
                <details open={tab === "Radar"}>
                  <summary>Last {run.events.length} structural events</summary>
                  <div className="events53">
                    {[...run.events].reverse().map((e) => (
                      <button className="line" key={e.event.id + e.node} onClick={() => select(e)}>
                        {stamp(e.t)}　{e.event.kind}
                        <ArrowUpRight size={13} />
                      </button>
                    ))}
                  </div>
                </details>
              </>
            )}
            <details open>
              <summary>Saved runs</summary>
              {info.runs.map((r) => (
                <button className="line" key={r.key} onClick={() => openRun(r)}>
                  {r.symbol} · {r.branch ? "Revision" : "Original"} {shorten(r.source)} · NAV {r.metrics.nav}
                </button>
              ))}
            </details>
            <details>
              <summary>Published studies</summary>
              {info.versions.map((v) => (
                <button
                  disabled={!!busy}
                  key={v.key}
                  onClick={() => {
                    setSpec(v.spec);
                    risk(v.settings.risk.stop_bps);
                    asset(v.spec.symbol);
                    publish(v.key);
                    activate("");
                    fork(null);
                    reset();
                    view("Studio");
                  }}
                >
                  {v.spec.symbol} · {shorten(v.key)}
                </button>
              ))}
            </details>
          </aside>
        </main>
      )}
    </div>
  );
}
