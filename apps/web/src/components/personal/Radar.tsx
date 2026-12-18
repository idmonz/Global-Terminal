import { useState, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  RadioTower,
  History,
  ChevronRight,
  ScanLine,
  RefreshCw,
  CheckCheck,
} from "lucide-react";
import { desk, link, type RadarClient, type Entry, type Setup, type Version } from "./useRadar";
import type { Evidence } from "@/lib/personal";

const stamp = (date: string) => date.slice(5, 16).replace("T", " ") + "Z";
function Status({ r }: { r: RadarClient }) {
  if (r.error)
    return (
      <div className="rd-msg" role="status">
        {r.snapshot ? "Stale · " : ""}
        {r.error}{" "}
        <button onClick={() => r.act("open")} disabled={!!r.pending}>
          <RefreshCw />
          Retry
        </button>
      </div>
    );
  if (!r.snapshot)
    return (
      <div className="rd-msg" role="status">
        Loading research ledger…
      </div>
    );
  return null;
}
function State({ value }: { value: string }) {
  return (
    <span className="rd-state" data-state={value}>
      {value.replaceAll("_", " ")}
    </span>
  );
}

function Empty() {
  return (
    <div className="rd-empty">
      <small>01 / YOUR FIRST SETUP</small>
      <h2>Define your research rules</h2>
      <p>Validate a strategy, save a version and activate it to follow changes here.</p>
      <div className="rd-actions">
        <a className="pc-primary" href={desk + "studio&symbol=BTCUSDT&interval=15m"}>
          Open Studio <ArrowUpRight />
        </a>
        <a className="pc-link" href={desk + "watchlist-desk"}>
          Watchlist
        </a>
      </div>
    </div>
  );
}

export function Briefing({
  r,
  priority,
  related,
  symbol,
  asOf,
  method,
  ko,
}: {
  ko: boolean;
  r: RadarClient;
  priority?: Evidence;
  related?: Evidence;
  symbol: string;
  asOf: string;
  method: string;
}) {
  const data = r.snapshot,
    live = data?.items.filter((x) => x.enabled) ?? [],
    latest = data?.events[0],
    focus = live.find((x) => x.symbol === symbol) ?? live[0];
  const count = Object.values(data?.unread ?? {}).reduce((n, m) => n + m, 0);
  const changed = data?.items.find((x) => x.id === latest?.activation);
  return (
    <section className="rd-brief">
      <div>
        <div className="rd-heading">
          <small>
            <RadioTower /> {ko ? "개인 전략 현황" : "PERSONAL RADAR"}
          </small>
          <a className="pc-link" href={desk + "radar"}>
            {ko ? "레이더 보기" : "View Radar"} <ChevronRight />
          </a>
        </div>
        <Status r={r} />
        {data &&
          (asOf ? (
            <p>Historical cutoff · open Radar for the current research ledger.</p>
          ) : focus ? (
            <>
              <div className="rd-counts" data-summary>
                <span>
                  <b>{live.length}</b> {ko ? "활성" : "Active"}
                </span>
                <span>
                  <b>{count}</b> {ko ? "미확인" : "Unread"}
                </span>
                <span>
                  <b>{live.filter((a) => a.state === "BLOCKED_DATA").length}</b>{" "}
                  {ko ? "데이터 결손" : "Blocked"}
                </span>
              </div>
              <a className="rd-context" href={link("radar", focus)}>
                <b>
                  {focus.symbol} · v{focus.version.spec.version}
                </b>
                <State value={focus.state} />
                <ChevronRight />
              </a>
              <p>
                {focus.strategy} · 4h / 15m ·{" "}
                {focus.latest ? stamp(focus.latest.time) : "Run a manual scan"}
              </p>
            </>
          ) : (
            <Empty />
          ))}
      </div>
      <div>
        <small>
          <History /> {ko ? "최근 상태 전이" : "LATEST CHANGE"}
        </small>
        {!asOf && latest && changed ? (
          <a className="rd-story" href={link("radar", changed, latest.time, latest.revision)}>
            <strong>
              {latest.symbol} · {latest.strategy} v{latest.version}
            </strong>
            <span>
              {latest.previous} → <State value={latest.kind} />
            </span>
            <small>
              {stamp(latest.time)} ·{" "}
              {ko
                ? latest.read
                  ? "확인함"
                  : "판정 근거 보기"
                : latest.read
                  ? "Read"
                  : "Review evidence"}
            </small>
          </a>
        ) : (
          <p>
            {asOf
              ? "Current inbox hidden at historical cutoffs."
              : data
                ? "No transitions recorded. Scans run only when you request one."
                : "Waiting for the local ledger."}
          </p>
        )}
      </div>
      <div>
        <small>RESEARCH / {method.toUpperCase()}</small>
        <a
          className="rd-story"
          href={desk + "attention-desk" + (asOf ? "&asOf=" + encodeURIComponent(asOf) : "")}
        >
          <strong>{priority?.title || "Review attention items"}</strong>
          <small>{priority?.source ?? "No profile match"} · Attention</small>
        </a>
        <a
          className="pc-link"
          href={
            desk +
            "war-room-map&symbol=" +
            symbol +
            (asOf ? "&asOf=" + encodeURIComponent(asOf) : "") +
            (related ? "&event=" + encodeURIComponent(related.id) : "")
          }
        >
          {related?.title || "Explore World events"} <ArrowUpRight />
        </a>
      </div>
    </section>
  );
}

export function Registration({ r, v, dirty }: { r: RadarClient; v: Version; dirty: boolean }) {
  const [bars, set] = useState(0),
    [replace, choose] = useState("");
  const current = r.snapshot?.items.find((x) => x.version.hash === v.hash);
  const others = r.snapshot?.items.filter(
    (x) => x.enabled && x.symbol === v.spec.symbol && x.strategy === v.spec.strategy_id,
  );
  const busy = !!r.pending || !!r.error || !r.snapshot;
  return (
    <div className="rd-registration">
      <small>SETUP RADAR · PUBLISHED V{v.spec.version}</small>
      <Status r={r} />
      {current ? (
        <>
          <div className="rd-actions">
            <State value={current.state} />
            <a className="pc-link" href={link("radar", current)}>
              Open Radar <ArrowUpRight />
            </a>
            {current.enabled && (
              <button disabled={busy} onClick={() => r.act("disable", { id: current.id })}>
                Deactivate
              </button>
            )}
          </div>
          {!current.enabled && <p>Archived. Publish a new version to resume research.</p>}
        </>
      ) : (
        r.snapshot && (
          <>
            <p>Manual simulation only. Saving a draft does not start a scan.</p>
            <div className="rd-actions">
              <label>
                Cooldown{" "}
                <select value={bars} onChange={(e) => set(+e.target.value)}>
                  {[0, 4, 16, 96].map((x) => (
                    <option key={x} value={x}>
                      {x} bars
                    </option>
                  ))}
                </select>
              </label>
              {!!others?.length && (
                <select
                  aria-label="Switch version"
                  value={replace}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Keep other versions</option>
                  {others.map((x) => (
                    <option key={x.id} value={x.id}>
                      Replace v{x.version.spec.version}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="pc-primary"
                disabled={busy || dirty}
                onClick={() =>
                  r.act("activate", { version: v, cooldown: bars, replace: replace || null })
                }
              >
                {replace ? "Switch active version" : "Activate for research"}
              </button>
            </div>
          </>
        )
      )}
    </div>
  );
}

export function ResearchTrace({ a, entry }: { a: Setup; entry: Entry }) {
  const e = entry;
  return (
    <div className="rd-proof" data-trace={e.trace_hash}>
      <small>
        SIM / {a.symbol} / v{e.version} · 15m + 4h
      </small>
      <div className="rd-heading">
        <State value={e.state} />
        <b>{e.truth}</b>
      </div>
      <p>
        {e.time} · {e.reason}
      </p>
      <p>
        {a.strategy} · {a.version.spec.graph?.root ?? "v3"} · {e.matched} matched / {e.eligible} eligible /{" "}
        {e.required} required · {e.unknown} unknown
      </p>
      {e.unknown > 0 && (
        <p>
          {a.version.spec.schema_version === "1.0.0"
            ? "Requires 3N+1 consecutive available closes on each interval."
            : "Check warmup, gaps and the source clock in Studio."}{" "}
          Last valid · {e.last_valid ? e.last_valid.time + " " + e.last_valid.state : "none"}
        </p>
      )}
      {e.trace.map((t) => (
        <div className="orbit-trace" key={t.id}>
          <b>
            {t.interval} · {t.id} / {t.state}
          </b>
          <p>
            {t.expected} {t.indicator ?? "EMA_WINDOWED_V1"}(
            {a.version.spec.parameters?.[t.id as "bias" | "trigger"]}) · {t.unit}
          </p>
          {t.actual ? (
            <>
              <p>
                Close {t.actual.close} / mean {Number(t.actual.average ?? t.actual.ema).toFixed(3)}
              </p>
              <p>
                Prior {t.actual.prior} / mean{" "}
                {Number(t.actual.previous_average ?? t.actual.previous_ema).toFixed(3)}
              </p>
            </>
          ) : (
            <p>{t.reason}</p>
          )}
          <small>
            Close {t.close_time}
            <br />
            Available {t.available_at ?? "Unknown"}
          </small>
          <details>
            <summary>Source & precision</summary>
            {t.data_id}
            <br />
            {t.actual?.average ?? t.actual?.ema}
            <br />
            {t.actual?.previous_average ?? t.actual?.previous_ema}
          </details>
        </div>
      ))}
      <p>
        {e.engine} · {e.dataset.source} / {e.dataset.mode} · r{e.dataset.revision}
      </p>
      <details>
        <summary>Run & identity</summary>Run {e.run}
        <br />
        Strategy {e.hash}
        <br />
        Semantics {e.semantic}
        <br />
        Dataset {e.dataset.hash}
        <br />
        Trace {e.trace_hash}
        <p>
          Recheck {e.expires} · cooldown {a.cooldown} bars. No activation TTL or invalidation rule.
        </p>
      </details>
      {a.id === "replay" ? null : e.dataset.revision === 1 ? (
        <div className="rd-actions">
          <a className="pc-link" href={link("asset", a, e.time)}>
            Market chart <ArrowUpRight />
          </a>
          <a className="pc-link" href={link("studio", a, e.time)}>
            Refine in Studio
          </a>
          <a className="pc-link" href={link("war-room-map", a, e.time)}>
            World
          </a>
        </div>
      ) : (
        <p>Correction only · original chart hidden</p>
      )}
    </div>
  );
}

export function Radar({
  r,
  id,
  trace,
  ko,
  historical,
}: {
  ko: boolean;
  historical: boolean;
  r: RadarClient;
  id: string | null;
  trace: Entry | null;
}) {
  const [filter, pick] = useState("Active"),
    [q, search] = useState(""),
    [sort, order] = useState("Latest"),
    [bars, batch] = useState(1440),
    [fold, collapse] = useState(false);
  const aside = useRef<HTMLElement>(null);
  const from = useRef<HTMLElement | null>(null);
  const [sheet, show] = useState(false);
  function closeSheet() {
    show(false);
    collapse(true);
    from.current?.focus();
  }
  useEffect(() => {
    const el = aside.current;
    if (!sheet || !el) return;
    el.focus({ preventScroll: true });
    el.scrollTop = 0;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        show(false);
        collapse(true);
        from.current?.focus();
      }
      if (e.key === "Tab" && el) {
        const focus = [...el.querySelectorAll<HTMLElement>("button:enabled,a,summary")].filter(
          (t) => t.offsetHeight,
        );
        if ((document.activeElement === focus[0] || document.activeElement === el) && e.shiftKey) {
          e.preventDefault();
          focus.at(-1)?.focus();
        } else if (document.activeElement === focus.at(-1) && !e.shiftKey) {
          e.preventDefault();
          focus[0]?.focus();
        }
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [sheet]);
  const s = r.snapshot,
    busy = !!r.pending;
  const active = s?.items.filter((a) => a.enabled) ?? [];
  const setup = s?.items.find((x) => x.id === id) ?? (!id ? active[0] : undefined);
  const entry = id && historical ? trace : setup?.latest;
  const events = s?.events ?? [];
  const run = s?.recent_runs.find((row) => row.action === "scan");
  function choose(a: Setup, t?: string, revision?: number) {
    from.current = document.activeElement as HTMLElement;
    show(innerWidth < 1150);
    collapse(false);
    history.pushState(null, "", link("radar", a, t, revision));
  }
  const rows = (s?.items ?? [])
    .filter(
      (x) =>
        (filter === "All" ||
          (filter === "Active"
            ? x.enabled
            : filter === "Archived"
              ? !!(!x.enabled && x.latest)
              : x.state === filter)) &&
        [x.symbol, x.strategy, "v" + x.version.spec.version]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort(
      (a, b) =>
        (sort === "Symbol"
          ? a.symbol.localeCompare(b.symbol)
          : sort === "State"
            ? a.state.localeCompare(b.state)
            : sort === "Unread"
              ? (s?.unread[b.id] ?? 0) - (s?.unread[a.id] ?? 0)
              : (b.cursor ?? 0) - (a.cursor ?? 0)) || b.version.spec.version - a.version.spec.version,
    );
  const step =
    s && active.length
      ? Math.min(
          ...active.map((a) => (a.cursor ?? Date.parse(s.dataset.start) / 1000 - 900) + bars * 900),
          Date.parse(s.dataset.end) / 1000,
        )
      : null;
  return (
    <div className="rd" data-ledger={!!s}>
      <section className="rd-command">
        <div>
          <small>
            <ScanLine /> LOCAL RESEARCH / MANUAL
          </small>
          <p>
            {s ? "SIM · synthetic 15m / 4h · through " + stamp(s.dataset.end) : "No auto refresh"} · No
            orders
          </p>
        </div>
        <div className="rd-actions">
          <a className="pc-link" href={desk + "studio&symbol=BTCUSDT&interval=15m"}>
            Strategy Studio
          </a>
          <select aria-label="Scan size" value={bars} onChange={(e) => batch(+e.target.value)}>
            <option value="16">Next 16 bars</option>
            <option value="1440">All remaining bars</option>
          </select>
          <button
            className="pc-primary"
            disabled={!active.length || busy || !!r.error}
            onClick={() => r.act("scan", { bars, until: bars === 1440 ? null : step })}
          >
            {ko
              ? r.pending === "scan"
                ? "스캔 중"
                : "조건 탐색"
              : r.pending === "scan"
                ? "Scanning"
                : "Run scan"}
          </button>
          {r.pending === "scan" && (
            <button className="rd-cancel" onClick={r.cancel}>
              Cancel
            </button>
          )}
        </div>
      </section>
      {(!r.snapshot || r.error) && <Status r={r} />}
      {s && !run && <div className="rd-run">No scans yet · choose a batch above.</div>}
      {run && (
        <div className="rd-run" role="status" data-run={run.id}>
          Last scan · {stamp(run.at)} <b>{run.evaluated} evaluated</b> {run.eligible} eligible ·{" "}
          {run.blocked} blocked · {run.skipped} skipped · {run.events} events · {run.dedup} dedup
        </div>
      )}
      {s && (
        <div className={"rd-grid" + (fold ? " folded" : "")}>
          <div>
            <section>
              <div className="rd-heading">
                <h2>{ko ? "연구 전략" : "Strategies"}</h2>
                <button
                  aria-expanded={!fold}
                  onClick={() => {
                    if (innerWidth < 1150) {
                      from.current = document.activeElement as HTMLElement;
                      show(true);
                      collapse(false);
                    } else collapse(!fold);
                  }}
                >
                  <span className="rd-wide">{fold ? "Show inspector" : "Hide inspector"}</span>
                  <span className="rd-small">Inspect</span>
                </button>
              </div>
              <div className="rd-actions">
                <select aria-label="Filter state" value={filter} onChange={(e) => pick(e.target.value)}>
                  {[
                    "Active",
                    "All",
                    "WATCHING",
                    "DEVELOPING",
                    "CONFIRMED",
                    "BLOCKED_DATA",
                    "INACTIVE",
                    "Archived",
                  ].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <input
                  type="search"
                  aria-label="Filter strategies"
                  placeholder="Symbol, rule, version"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
                <select
                  aria-label="Sort strategies"
                  value={sort}
                  onChange={(e) => order(e.target.value)}
                >
                  {["Latest", "Symbol", "State", "Unread"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </div>
              {!s.items.length ? (
                <Empty />
              ) : !rows.length ? (
                <p>No matching setups · try All.</p>
              ) : (
                <>
                  <div className="rd-row rd-cols">
                    <span>Strategy / SIM</span>
                    <span>State / conditions</span>
                    <span>Last close / data</span>
                    <span>Unread</span>
                  </div>
                  {rows.map((a) => (
                    <button
                      className="rd-row"
                      key={a.id}
                      aria-pressed={a.id === setup?.id}
                      onClick={() => choose(a)}
                    >
                      <span>
                        <b>
                          {a.symbol} · v{a.version.spec.version}
                        </b>
                        <small>
                          {a.strategy} {a.version.spec.parameters?.bias}/
                          {a.version.spec.parameters?.trigger} · 4h/15m
                        </small>
                      </span>
                      <span>
                        <State value={a.state} />
                        <small>
                          {a.latest
                            ? a.latest.matched + "/" + a.latest.required + " · " + a.latest.reason
                            : "Awaiting scan"}
                        </small>
                      </span>
                      <span>
                        {a.latest ? stamp(a.latest.time) : "—"}
                        <small>
                          {a.latest?.time === s.dataset.end
                            ? "At fixture end"
                            : a.latest
                              ? "Partial replay"
                              : "Unscanned"}
                        </small>
                      </span>
                      <b>{s.unread[a.id] ?? 0}</b>
                    </button>
                  ))}
                </>
              )}
            </section>
            <section>
              <div className="rd-heading">
                <h2>{ko ? "상태 변화 기록" : "Transition inbox"}</h2>
                <small>Newest first · UTC</small>
              </div>
              {!events.length && <p>No recorded changes.</p>}
              {events.map((e) => (
                <div className="rd-event" key={e.id} data-kind={e.kind}>
                  <button
                    onClick={() =>
                      choose(s.items.find((a) => a.id === e.activation)!, e.time, e.revision)
                    }
                  >
                    <span>
                      <b>
                        {e.symbol} · v{e.version}
                      </b>
                      <small>
                        {e.strategy} · {stamp(e.time)}
                      </small>
                    </span>
                    <span>
                      {e.previous} → <State value={e.kind} />
                    </span>
                  </button>
                  {e.read ? (
                    <small>Read</small>
                  ) : (
                    <button
                      disabled={busy || !!r.error}
                      aria-label="Mark read"
                      onClick={() => r.act("ack", { event: e.id })}
                    >
                      <CheckCheck />
                    </button>
                  )}
                </div>
              ))}
              <div className="rd-actions">
                <button disabled={busy} onClick={() => r.act("list")}>
                  Latest
                </button>
                <button disabled={busy || !s.next} onClick={() => r.act("list", { before: s.next })}>
                  Older
                </button>
              </div>
            </section>
          </div>
          {!fold && (
            <section
              tabIndex={-1}
              ref={aside}
              role={sheet ? "dialog" : undefined}
              aria-label="Evidence Inspector"
              aria-modal={sheet || undefined}
              className={"rd-side" + (sheet ? " rd-sheet" : "")}
            >
              <div className="rd-heading">
                <h2>{ko ? "판정 근거" : "Evidence Inspector"}</h2>
                <button onClick={closeSheet}>Close</button>
              </div>
              {setup ? (
                <>
                  {entry ? (
                    <ResearchTrace a={setup} entry={entry} />
                  ) : (
                    <p>
                      {setup.latest
                        ? "Select a recorded close to inspect."
                        : "Waiting for the first manual scan."}
                    </p>
                  )}
                  {setup.enabled && (
                    <button
                      disabled={busy || !!r.error}
                      onClick={() => r.act("disable", { id: setup.id })}
                    >
                      Deactivate v{setup.version.spec.version}
                    </button>
                  )}
                </>
              ) : (
                <p>{id ? "Setup unavailable in this workspace." : "Select a setup or inbox event."}</p>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

export function useLinked(
  r: RadarClient,
  id: string | null,
  asOf: string,
  revision: number,
  version?: string,
  symbol?: string,
) {
  const a = r.snapshot?.items.find(
    (x) => x.id === id && x.version.hash === version && x.symbol === symbol,
  );
  const t = Date.parse(asOf) / 1000;
  const match = !!a && !!a.cursor && Number.isFinite(t) && t <= a.cursor && t % 900 === 0;
  const { act, pending, entry, error } = r;
  const trace =
    match &&
    entry?.activation === id &&
    Date.parse(entry.time) / 1000 === t &&
    entry.dataset.revision === revision
      ? entry
      : null;
  useEffect(() => {
    if (match && !trace && !pending && !error) void act("trace", { id, t, revision });
  }, [match, trace, act, id, t, revision, pending, error]);
  return trace;
}
