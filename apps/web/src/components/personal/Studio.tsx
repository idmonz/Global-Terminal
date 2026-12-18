import { useEffect, useMemo, useRef, useState } from "react";
import { atBar, type Spec, type Instrument } from "@/lib/personal";
import { Candles } from "./MarketPanel";
import { Registration } from "./Radar";
import type { RadarClient, Overlay } from "./useRadar";
type Version = { hash: string; spec: Spec };
export type Trace = {
  id: string;
  state: string;
  expected: string;
  actual: null | { close: number; ema: string; prior: number; previous_ema: string };
  unit: string;
  interval: string;
  close_time: string;
  available_at: string | null;
  reason: string;
  data_id: string;
};
type Replay = {
  hash: string;
  overlay: Overlay;
  timeline: [string, string][];
  latest: null | { time: string; expires: string; state: string; trace: Trace[] };
};
const storage = "global-terminal.research-versions.v1";
const api = "/api/account/preferences/research-versions-v1";
const csrf = () =>
  document.cookie
    .split("; ")
    .find((x) => x.startsWith("gt_csrf="))
    ?.slice(8) ?? "";
const changed = "Storage or session changed. Reload before continuing.";
async function request<T>(
  action: string,
  spec: unknown,
  history: Version[],
  asOf: string,
  signal: AbortSignal,
): Promise<T> {
  const res = await fetch("/api/studio", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, spec, history, asOf }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.detail || "Validation failed");
  return data;
}
function explain(e: unknown) {
  return e instanceof Error && e.name === "Error"
    ? e.message
    : "Invalid file or local storage unavailable.";
}

export function Studio({
  radar,
  template,
  asset,
  account,
  asOf,
  clock,
  version,
  href,
}: {
  radar: RadarClient;
  template: Spec;
  asset: Instrument;
  account: boolean;
  asOf: string;
  clock: string;
  version?: string;
  href: (symbol: string, version?: string) => string;
}) {
  const [tab, step] = useState("Edit"),
    [dirty, mark] = useState(false),
    [overlay, draw] = useState<Overlay>([]);
  useEffect(() => {
    if (!dirty) return;
    function leave(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [dirty]);
  const [rows, setRows] = useState<Version[]>([]),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [candidate, setCandidate] = useState<Version | null>(null);
  const [params, setParams] = useState(template.parameters),
    [selected, select] = useState(""),
    [compare, setCompare] = useState("");
  const [run, setRun] = useState<Replay | null>(null),
    [detail, show] = useState<Replay["latest"]>(null);
  const lifecycle = useRef<AbortController | null>(null),
    token = useRef(""),
    prev = useRef<string | null>(null),
    mutex = useRef(false);
  const live = rows.find((x) => x.hash === selected),
    other = rows.find((x) => x.hash === compare);
  const chart = useMemo(
    () => atBar(asset, "15m", detail?.time ?? asOf, clock),
    [asset, detail?.time, asOf, clock],
  );
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal;
    lifecycle.current = controller;
    token.current = csrf();
    async function load() {
      let history: Version[] = [];
      if (account) {
        const result = await fetch(api, { cache: "no-store", signal });
        if (result.ok) history = (await result.json()).data.value.versions;
        else if (result.status !== 404) throw Error("Account versions unavailable.");
      } else {
        prev.current = localStorage.getItem(storage);
        history = JSON.parse(prev.current ?? "[]");
      }
      await request("load", null, history, "", signal);
      if (signal.aborted || token.current !== csrf()) return;
      const chosen = version
        ? history.find((x) => x.hash === version && x.spec.symbol === asset.symbol)
        : history.filter((x) => x.spec.symbol === asset.symbol).at(-1);
      if (version && !chosen) setError("Version unavailable in this scope.");
      setRows(history);
      select(chosen?.hash ?? "");
      setParams(chosen?.spec.parameters ?? template.parameters);
      setReady(true);
    }
    load().catch((e) => {
      if (!signal.aborted) setError(explain(e));
    });
    return () => controller.abort();
  }, [account, asset.symbol, version, template]);
  function edit(value: Spec["parameters"]) {
    mark(true);
    setParams(value);
    setCandidate(null);
    setRun(null);
    show(null);
    setError("");
  }
  async function task(fn: (s: AbortSignal) => Promise<void>) {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || mutex.current || !ready) return;
    mutex.current = true;
    setBusy(true);
    setError("");
    try {
      if (token.current !== csrf()) throw Error(changed);
      await fn(signal);
    } catch (e) {
      if (!signal.aborted) setError(explain(e));
    } finally {
      mutex.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  async function validate(signal: AbortSignal, file?: File) {
    setCandidate(null);
    show(null);
    setRun(null);
    let draft: Spec = {
      ...template,
      parameters: params,
      symbol: asset.symbol,
      version: rows.length + 1,
    };
    if (file) {
      if (file.size > 4096) throw Error("Spec exceeds 4096 bytes.");
      const input = JSON.parse(await file.text());
      const checked = await request<Version>("validate", input, rows, "", signal);
      if (checked.spec.symbol !== asset.symbol)
        throw Error("Open the matching instrument before importing.");
      draft = { ...checked.spec, version: rows.length + 1 };
    }
    const value = await request<Version>("validate", draft, rows, "", signal);
    if (!signal.aborted) {
      setParams(value.spec.parameters);
      setCandidate(value);
      mark(true);
    }
  }
  async function publish(signal: AbortSignal) {
    if (!candidate || !navigator.locks) throw Error("A validated draft and Web Locks are required.");
    const history = [...rows, candidate];
    await navigator.locks.request(storage, async () => {
      await request("load", null, history, "", signal);
      if (signal.aborted || token.current !== csrf()) throw Error(changed);
      if (account) {
        const response = await fetch(api, {
          method: "PUT",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": token.current },
          body: JSON.stringify({ value: { versions: history }, expected_version: rows.length }),
          signal,
        });
        if (!response.ok || token.current !== csrf()) throw Error(changed);
      } else {
        if (localStorage.getItem(storage) !== prev.current) throw Error(changed);
        localStorage.setItem(storage, JSON.stringify(history));
        prev.current = JSON.stringify(history);
      }
    });
    if (signal.aborted) return;
    mark(false);
    step("Replay");
    setRows(history);
    select(candidate.hash);
    setCompare(live?.hash ?? "");
    setCandidate(null);
    setRun(null);
    show(null);
    const url = new URL(location.href);
    url.searchParams.delete("setup");
    url.searchParams.delete("revision");
    url.searchParams.set("version", candidate.hash);
    window.history.replaceState(null, "", url);
  }
  async function replay(signal: AbortSignal, time?: string) {
    if (!live) return;
    const response = await request<Replay>("replay", live.spec, rows, time ?? asOf, signal);
    if (signal.aborted || response.hash !== live.hash) return;
    if (!time) setRun(response);
    step("Replay");
    draw(response.overlay ?? []);
    show(response.latest);
  }
  const disabled = busy || !ready;
  const different =
    !!live &&
    (live.spec.parameters.bias !== params.bias || live.spec.parameters.trigger !== params.trigger);
  return (
    <div className="studio" data-loaded={ready} data-step={tab}>
      <div className="rd-tabs">
        {["Edit", "Replay", "Evidence"].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => step(t)}>
            {t}
          </button>
        ))}
      </div>
      {error && (
        <p className="rd-error" role="alert">
          {error}
        </p>
      )}
      <section>
        <small>01 / RESEARCH TEMPLATE</small>
        <h2>EMA crossover</h2>
        <p>4h trend + 15m trigger · ALL</p>
        <fieldset disabled={disabled}>
          <legend>
            Draft v{rows.length + 1} · {asset.symbol}
          </legend>
          {(["bias", "trigger"] as const).map((k) => (
            <label key={k}>
              {k === "bias" ? "4h bias" : "15m trigger"} · EMA length
              <input
                type="number"
                min="2"
                max="20"
                step="1"
                value={Number.isNaN(params[k]) ? "" : params[k]}
                onChange={(e) => edit({ ...params, [k]: e.target.valueAsNumber })}
              />
            </label>
          ))}
          <button onClick={() => task((s) => validate(s))}>Validate draft</button>
          <button className="pc-primary" disabled={!candidate} onClick={() => task(publish)}>
            Publish locally
          </button>
          <label>
            Import spec
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void task((s) => validate(s, f));
                e.target.value = "";
              }}
            />
          </label>
        </fieldset>
        <small>
          {account ? "Local test account" : "This browser"} · {rows.length} / 12 versions
        </small>
        {candidate && <p>Validated · ready to publish</p>}
        <p>Research only · no fills or orders</p>
      </section>
      <section>
        <small>02 / {asset.symbol} · SIM / 15m</small>
        <h2>Condition replay</h2>
        <p>
          4h close above EMA({params.bias}) ∩ 15m close crosses above EMA({params.trigger})
        </p>
        <Candles asset={chart} range={96} overlay={detail ? overlay : undefined} />
        <div className="orbit-controls">
          <select
            aria-label="Published version"
            disabled={disabled}
            value={selected}
            onChange={(e) => {
              const v = rows.find((x) => x.hash === e.target.value);
              if (v) location.assign(href(v.spec.symbol, v.hash));
            }}
          >
            {!live && <option value="">Select saved version</option>}
            {rows.map((v) => (
              <option value={v.hash} key={v.hash}>
                v{v.spec.version} · {v.spec.symbol}
              </option>
            ))}
          </select>
          <button
            className="pc-primary"
            disabled={!live || disabled || different}
            onClick={() => task((s) => replay(s))}
          >
            Run replay
          </button>
          {live && (
            <a
              className="pc-link"
              download={"research-v" + live.spec.version + ".json"}
              href={"data:application/json," + encodeURIComponent(JSON.stringify(live.spec, null, 2))}
            >
              Export spec
            </a>
          )}
        </div>
        {different && <p>Draft differs from the published version. Publish or reload to replay.</p>}
        {live && (
          <>
            <Registration key={live.hash} r={radar} v={live} dirty={different || busy || !!candidate} />
            <small>Published · {live.hash}</small>
            <label>
              Compare with
              <select
                aria-label="Compare with"
                value={compare}
                onChange={(e) => setCompare(e.target.value)}
              >
                <option value="">Select version</option>
                {rows
                  .filter((v) => v.hash !== live.hash)
                  .map((v) => (
                    <option key={v.hash} value={v.hash}>
                      v{v.spec.version} · {v.spec.symbol}
                    </option>
                  ))}
              </select>
            </label>
            {other && (
              <p data-comparison>
                v{other.spec.version} → v{live.spec.version} · Bias {other.spec.parameters.bias} →{" "}
                {live.spec.parameters.bias} · Trigger {other.spec.parameters.trigger} →{" "}
                {live.spec.parameters.trigger}
              </p>
            )}
          </>
        )}
        {run && (
          <>
            <p data-replay>
              {run.timeline.filter((x) => x[1] === "TRUE").length} true / {run.timeline.length} steps ·{" "}
              {run.timeline.filter((x) => x[1] === "UNKNOWN").length} unknown
            </p>
            {run.timeline.length > 0 && (
              <label>
                Inspect closed bar
                <select
                  aria-label="Inspect closed bar"
                  value={detail?.time}
                  disabled={disabled}
                  onChange={(e) => {
                    const t = e.target.value;
                    void task((s) => replay(s, t));
                  }}
                >
                  {run.timeline
                    .slice()
                    .reverse()
                    .map(([t, state]) => (
                      <option value={t} key={t}>
                        {state} · {t}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </>
        )}
      </section>
      <section aria-live="polite">
        <small>03 / VALIDATION & TRACE</small>

        <h2>
          {busy
            ? "Checking…"
            : candidate
              ? "Validated"
              : (detail?.state ?? (ready ? "Research rules" : "Loading versions"))}
        </h2>
        {candidate && <p>Ready for approval · {candidate.hash}</p>}
        {detail && (
          <>
            <p>
              {detail.time} · expires {detail.expires}
            </p>
            {detail.trace.map((t) => (
              <div className="orbit-trace" key={t.id}>
                <strong>
                  {t.interval} · {t.state}
                </strong>
                <p>
                  {t.expected} · {t.reason}
                </p>
                {t.actual && (
                  <p>
                    {t.unit} · close {t.actual.close} / EMA {Number(t.actual.ema).toFixed(3)}
                    <br />
                    Previous {t.actual.prior} / EMA {Number(t.actual.previous_ema).toFixed(3)}
                  </p>
                )}
                <small>
                  Closed {t.close_time} · available {t.available_at ?? "Unknown"}
                </small>
                <details>
                  <summary>Precision & data ID</summary>
                  {t.actual && (
                    <p>
                      {t.actual.ema} / {t.actual.previous_ema}
                    </p>
                  )}
                  {t.data_id}
                </details>
              </div>
            ))}
          </>
        )}
        <p>
          3N + 1 closed bars per interval. Missing inputs block confirmation. Each result expires at the
          next 15m close.
        </p>
        <small>ORBIT v1 · synthetic UTC · 0.01 per tick · local replay only</small>
      </section>
    </div>
  );
}
