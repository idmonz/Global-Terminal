import { useEffect, useMemo, useState } from "react";
import { atBar, type Instrument } from "@/lib/personal";
import { Candles } from "./MarketPanel";
import { Registration, ResearchTrace } from "./Radar";
import {
  desk,
  type RadarClient,
  type Entry,
  type Rule,
  type RuleNode,
  type SavedRule,
} from "./useRadar";

type Run = { entry: Entry; timeline: [string, string][]; trace_hash: string };
type Props = { asset: Instrument; asOf: string; clock: string; r: RadarClient; version?: string };
function template(symbol: string): Rule {
  return {
    schema_version: "2.0.0",
    strategy_id: "rule-" + symbol.toLowerCase(),
    title: "Trend and pullback",
    symbol,
    version: 1,
    requires: {
      venue: "SIM",
      product: "spot",
      unit: "ticks",
      tick: "0.01",
      native: "15m",
      intervals: ["4h", "15m"],
      availability: "closed",
      mode: "synthetic",
    },
    parameters: { bias: 8, trigger: 12 },
    graph: {
      root: "ALL",
      nodes: [
        {
          id: "bias",
          tf: "4h",
          input: "close",
          indicator: "SMA_V1",
          op: "above",
          not: false,
          unit: "ticks",
        },
        {
          id: "trigger",
          tf: "15m",
          input: "close",
          indicator: "EMA_RECURSIVE_SMA_SEED_V1",
          op: "below",
          not: false,
          unit: "ticks",
        },
      ],
    },
  };
}
export function RuleStudio(props: Props) {
  const { r, version, asset } = props;
  if (!r.snapshot)
    return (
      <p role="status">
        {r.error || "Loading your strategy library…"}{" "}
        {r.error && <button onClick={() => r.act("open")}>Retry</button>}
      </p>
    );
  const selected = version
    ? r.snapshot.library.find((v) => v.hash === version && v.spec.symbol === asset.symbol)
    : undefined;
  if (version && !selected) return <p role="alert">Version unavailable in this workspace.</p>;
  return <Editor {...props} initial={selected} />;
}

function Editor({ r, asset, clock, asOf, initial }: Props & { initial?: SavedRule }) {
  const [draft, write] = useState<Rule>(initial?.spec ?? template(asset.symbol));
  const [valid, check] = useState<SavedRule | null>(null),
    [live, select] = useState(initial),
    [dirty, mark] = useState(false),
    [tab, step] = useState(initial ? "Replay" : "Edit");
  const [run, show] = useState<Run | null>(null),
    [timeline, times] = useState<Run["timeline"]>([]),
    [problem, warn] = useState("");
  const all = r.snapshot!.library;
  const versions = all.filter((v) => v.spec.strategy_id === draft.strategy_id);
  const next = (versions[0]?.spec.version ?? 0) + 1;
  const busy = !!r.pending;
  const chart = useMemo(
    () => atBar(asset, "15m", run?.entry.time ?? asOf, clock),
    [asset, run?.entry.time, asOf, clock],
  );
  useEffect(() => {
    if (!dirty) return;
    function block(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", block);
    return () => window.removeEventListener("beforeunload", block);
  }, [dirty]);
  function edit(s: Rule) {
    mark(true);
    check(null);
    show(null);
    times([]);
    write(s);
    warn("");
  }
  function node(index: number, patch: Partial<RuleNode>) {
    edit({
      ...draft,
      graph: {
        ...draft.graph,
        nodes: draft.graph.nodes.map((n, i) => (i === index ? { ...n, ...patch } : n)),
      },
    });
  }
  async function validate() {
    check(null);
    warn("");
    const v = (await r.act("validate", { spec: { ...draft, version: next } })) as SavedRule | undefined;
    if (v) check(v);
  }
  async function publish() {
    if (!valid) return;
    const v = (await r.act("publish", { version: valid })) as SavedRule | undefined;
    if (!v) return;
    mark(false);
    select(v);
    check(null);
    show(null);
    times([]);
    write(v.spec);
    step("Replay");
    const url = new URL(location.href);
    url.searchParams.set("version", v.hash);
    url.searchParams.delete("setup");
    url.searchParams.delete("revision");
    window.history.replaceState(null, "", url);
  }
  async function replay(t?: string) {
    if (!live || dirty) return;
    const until = Math.floor(Date.parse(t ?? (asOf || clock)) / 900000) * 900;
    const result = (await r.act("replay", { version: live, until })) as Run | undefined;
    if (result && result.entry.hash === live.hash) {
      show(result);
      if (!t) times(result.timeline);
      step("Replay");
    }
  }
  async function load(file: File) {
    try {
      if (file.size > 8000) throw Error();
      const spec = JSON.parse(await file.text());
      if (spec?.schema_version !== "2.0.0" || spec.symbol !== asset.symbol) throw Error();
      const v = (await r.act("validate", { spec })) as SavedRule | undefined;
      if (v) edit(v.spec);
    } catch {
      warn("Import a valid v2 JSON for this instrument (up to 8 kB).");
    }
  }
  return (
    <div className="studio rd-builder" data-step={tab}>
      <div className="rd-tabs">
        {["Edit", "Replay", "Evidence"].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => step(t)}>
            {t}
          </button>
        ))}
      </div>
      {(problem || r.error) && (
        <p role="alert" className="rd-error">
          {problem || r.error} · Check ID, lengths (2–20), supported fields and data window.
        </p>
      )}
      <section>
        <small>01 / RULE TREE · v2</small>
        <h2>Define conditions</h2>
        <fieldset disabled={busy}>
          <legend>
            {asset.symbol} · draft v{next}
          </legend>
          <label>
            Strategy ID
            <input
              value={draft.strategy_id}
              onChange={(e) => edit({ ...draft, strategy_id: e.target.value })}
            />
          </label>
          <label>
            Title
            <input value={draft.title} onChange={(e) => edit({ ...draft, title: e.target.value })} />
          </label>
          <label>
            Combine
            <select
              value={draft.graph.root}
              onChange={(e) => edit({ ...draft, graph: { ...draft.graph, root: e.target.value } })}
            >
              <option>ALL</option>
              <option>ANY</option>
            </select>
          </label>
          {draft.graph.nodes.map((n, i) => (
            <div className="rd-node" key={n.id}>
              <b>{n.tf} · close</b>
              <select
                aria-label={n.id + " operator"}
                value={n.op}
                onChange={(e) => node(i, { op: e.target.value })}
              >
                {["above", "below", "crosses-above", "crosses-below"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select
                value={n.indicator}
                aria-label={n.id + " indicator"}
                onChange={(e) => node(i, { indicator: e.target.value })}
              >
                {Object.keys(r.snapshot!.registry).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <label>
                Length
                <input
                  type="number"
                  aria-label={n.id + " length"}
                  min={2}
                  max={20}
                  value={draft.parameters[n.id] || ""}
                  onChange={(e) =>
                    edit({
                      ...draft,
                      parameters: { ...draft.parameters, [n.id]: Number(e.target.value) },
                    })
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={n.not}
                  onChange={(e) => node(i, { not: e.target.checked })}
                />{" "}
                NOT · {n.id}
              </label>
            </div>
          ))}
          <button onClick={validate}>Validate rules</button>
          <button className="pc-primary" disabled={!valid} onClick={publish}>
            Publish rules
          </button>
          <label>
            Import v2 JSON
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void load(file);
                e.target.value = "";
              }}
            />
          </label>
        </fieldset>
      </section>
      <section>
        <small>02 / {asset.symbol} · SIM / 15m</small>
        <h2>{draft.title}</h2>
        <p>
          {draft.graph.root} ·{" "}
          {draft.graph.nodes
            .map(
              (n) =>
                (n.not ? "NOT " : "") +
                n.tf +
                " close " +
                n.op +
                " " +
                n.indicator +
                " (" +
                draft.parameters[n.id] +
                ")",
            )
            .join(" / ")}
        </p>
        <Candles asset={chart} range={96} overlay={run?.entry.overlay} />
        <div className="rd-actions">
          <select
            aria-label="Rule library"
            value={live?.hash ?? ""}
            disabled={busy}
            onChange={(e) => {
              const v = all.find((x) => x.hash === e.target.value);
              if (v)
                location.assign(
                  desk +
                    "studio&engine=rules&interval=15m&symbol=" +
                    v.spec.symbol +
                    "&version=" +
                    v.hash,
                );
            }}
          >
            <option value="">Choose a saved rule</option>
            {all.map((x) => (
              <option value={x.hash} key={x.hash}>
                {x.spec.strategy_id} · v{x.spec.version} · {x.spec.symbol}
              </option>
            ))}
          </select>
          <button disabled={!live || dirty || busy} className="pc-primary" onClick={() => replay()}>
            Replay rules
          </button>
        </div>
        {live && (
          <>
            <Registration key={live.hash} v={live} r={r} dirty={busy || dirty || !!valid} />
            <a
              className="pc-link"
              download={live.spec.strategy_id + ".json"}
              href={"data:application/json," + encodeURIComponent(JSON.stringify(live.spec, null, 2))}
            >
              Export published rules
            </a>
          </>
        )}
        {dirty && <p>Unsaved draft. Publish to replay or activate the changes.</p>}
        {run && (
          <>
            <p data-rule-run={run.trace_hash}>
              {timeline.length} steps · {timeline.filter((x) => x[1] === "TRUE").length} true ·{" "}
              {timeline.filter((x) => x[1] === "UNKNOWN").length} unknown
            </p>
            <label>
              Evaluation close
              <select value={run.entry.time} disabled={busy} onChange={(e) => replay(e.target.value)}>
                {timeline
                  .slice()
                  .reverse()
                  .map(([t, state]) => (
                    <option value={t} key={t}>
                      {t} · {state}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
      </section>
      <section>
        <small>03 / EVIDENCE</small>
        <h2>{valid ? "Validated" : (run?.entry.state ?? "Research contract")}</h2>
        {valid && <p>Draft {valid.hash}</p>}
        {run && live && (
          <ResearchTrace
            entry={run.entry}
            a={{
              id: "replay",
              version: live,
              strategy: live.spec.strategy_id,
              symbol: asset.symbol,
              enabled: false,
              latest: run.entry,
              cursor: null,
              state: run.entry.state,
              cooldown: 0,
            }}
          />
        )}
        <p>
          Required data gaps block confirmation even for ANY. A recursive mean starts at the first
          fixture close. No fills or orders.
        </p>
        {draft.graph.nodes.map((n) => (
          <details key={n.id}>
            <summary>{n.indicator}</summary>
            <p>Warmup · {r.snapshot!.registry[n.indicator].warmup}</p>
            <small>
              Implementation SHA-256 · {r.snapshot!.registry[n.indicator].implementation_hash}
            </small>
          </details>
        ))}
      </section>
    </div>
  );
}
