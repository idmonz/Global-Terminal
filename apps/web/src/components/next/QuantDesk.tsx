"use client";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  Orbit,
  Undo2,
  Redo2,
  Plus,
  Play,
  Pause,
  Search,
  BookOpen,
  ChevronRight,
  ArrowUpRight,
  GitBranch,
  Activity,
  Braces,
  Database,
  Check,
  Trash2,
} from "lucide-react";
import { type Desk, stamp, save } from "./model";
import { QuantChart, fmt, colors, type Graph, type Tick } from "./QuantChart";
import "./quant.css";

type Spec = {
  schema: "4.0.0" | "4.1.0";
  modules?: Record<string, string>;
  title: string;
  symbol: string;
  history: string;
  formulas: Record<string, string>;
  policy: Record<string, number>;
};
type Version = { key: string; spec: Spec; version: string };
type Study = Version & { graph: Graph; rows: Tick[]; source: string };
type Job = {
  key: string;
  study: string;
  version: string;
  symbol: string;
  title: string;
  total: number;
  offset: number;
  status: string;
  revision: number;
  source: string;
  first: number;
  latest: number | null;
  edits: number[][];
  metrics: Record<string, number> | null;
  curve: number[][];
};
type Note = { key: string; symbol: string; hash: string; t: number; at: number; job: string; text: string };
type Entry = {
  example: string;
  category: string;
  inputs: string[];
  ports: Record<string, string>;
  warmup: string;
};
type Catalog = {
  registry41: { items: Record<string, Entry>; implementation: string };
  registry: { items: Record<string, Entry>; implementation: string };
  policy: Record<string, number>;
  bounds: Record<string, [number, number]>;
  versions: Version[];
  jobs: Job[];
  notes: Note[];
  examples: Record<string, Record<string, string>>;
  batch: number;
  page: number;
};
type Slice = { rows: Tick[]; first: number; at: number; job: string; source: string; version: string };
const views = ["Home", "Studio", "Markets", "Radar", "Lab", "Portfolio", "Memory", "Copilot"];
const labels = ["홈", "스튜디오", "시장", "레이더", "실험실", "포트폴리오", "메모리", "코파일럿"];
const trim = (v?: string) => v?.slice(0, 10) ?? "—";
const defaultSpec = (c: Catalog, title = "EMA crossover"): Spec => ({
  schema: "4.0.0",
  title,
  symbol: "BTCUSDT",
  history: "1440",
  policy: c.policy,
  formulas: c.examples[title] || { entry: "", exit: "" },
});
const empty: Tick[] = [];
function Curve({ curve, col }: { curve: number[][]; col: number }) {
  const vals = curve.map((x) => x[col]);
  const min = Math.min(...vals),
    max = Math.max(...vals);
  if (!vals.length || vals.some((v) => v == null)) return <p>Insufficient marks</p>;
  const points = vals
    .map((v, i) =>
      [(i * 800) / Math.max(1, vals.length - 1), 118 - (110 * (v - min)) / (max - min || 1)].join(","),
    )
    .join(" ");
  return (
    <svg
      viewBox="0 0 800 125"
      preserveAspectRatio="none"
      className="qt-curve"
      aria-label={["", "NAV", "Benchmark", "Drawdown"][col]}
    >
      <polygon points={"0,125 " + points + " 800,125"} fill="currentColor" opacity=".07" />
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export default function QuantDesk({ d }: { d: Desk }) {
  const { l } = d,
    query = d.r.query;
  const api = useCallback(
    (op: string, params: Record<string, unknown> = {}, signal?: AbortSignal) =>
      query("quant54", { op, params }, signal),
    [query],
  );
  const [data, setData] = useState<Catalog>(),
    [spec, edit] = useState<Spec>(),
    [study, check] = useState<Study>(),
    [published, publish] = useState<Version>(),
    [job, update] = useState<Job>(),
    [page, setPage] = useState<Slice>(),
    [cursor, select] = useState(0),
    [view, go] = useState("Studio"),
    [target, focus] = useState("entry"),
    [past, push] = useState<Spec[]>([]),
    [future, redo] = useState<Spec[]>([]),
    [busy, work] = useState(""),
    [issue, fail] = useState(""),
    [find, search] = useState(""),
    [name, rename] = useState("signal1"),
    [json, code] = useState(""),
    [mode, show] = useState("Builder"),
    [hint, help] = useState("ema"),
    [port, setPort] = useState(""),
    [expr, formula] = useState("ema(close, 20)"),
    [note, write] = useState(""),
    [filter, narrow] = useState(""),
    [disabled, hide] = useState<string[]>([]),
    [delta, change] = useState(1),
    [panel, tab] = useState("Builder"),
    [other, compare] = useState(""),
    [zoom, scale] = useState(100);
  const lock = useRef<AbortController | null>(null),
    seek = useRef(0),
    paused = useRef(false);
  const refresh = useCallback(async () => {
    const c: Catalog = await api("open");
    setData(c);
    return c;
  }, [api]);
  const run = async (title: string, fn: (signal: AbortSignal) => Promise<void>) => {
    if (lock.current) return;
    const c = new AbortController();
    lock.current = c;
    work(title);
    fail("");
    try {
      await fn(c.signal);
    } catch (e) {
      if (!c.signal.aborted) fail(e instanceof Error ? e.message : "Unavailable");
    } finally {
      if (lock.current === c) {
        lock.current = null;
        work("");
      }
    }
  };
  function route(j?: Job, at?: number) {
    const url = new URL(location.href);
    url.search = "?mode=fixture&research=4";
    if (j) url.searchParams.set("run", j.key);
    if (at !== undefined) url.searchParams.set("at", String(at));
    history.replaceState(null, "", url);
  }
  const load = useCallback(
    async (j: Job, at: number, hash?: string) => {
      const id = ++seek.current;
      const p: Slice = await api("page", { job: j.key, at });
      if (id !== seek.current) return;
      if (p.source !== j.source || p.version !== j.version || (hash && p.rows[at - p.first]?.hash !== hash))
        throw Error("Evidence mismatch");
      setPage(p);
      select(at - p.first);
      route(j, at);
    },
    [api],
  );
  const openJob = useCallback(
    async (c: Catalog, key: string, at?: number, hash?: string) => {
      const j: Job = await api("run", { job: key });
      const v = c.versions.find((x) => x.key === j.study);
      if (!v) throw Error("Version unavailable");
      const g: Study = await api("validate", { spec: v.spec });
      if (g.version !== j.version) throw Error("Engine version mismatch");
      edit(v.spec);
      check({ ...g, rows: [] });
      publish(v);
      update(j);
      setPage(undefined);
      focus("entry");
      push([]);
      redo([]);
      hide([]);
      if (j.offset) await load(j, at ?? (j.latest ? (j.latest - j.first) / 900 : j.offset - 1), hash);
      else route(j);
    },
    [api, load],
  );
  useEffect(() => {
    const c = new AbortController();
    async function init() {
      const cat: Catalog = await api("open", {}, c.signal);
      if (c.signal.aborted) return;
      setData(cat);
      const url = new URLSearchParams(location.search);
      const v = defaultSpec(cat);
      if (url.get("engine") === "41") {
        v.schema = "4.1.0";
        const instrument = url.get("instrument");
        if (instrument && ["BTCUSDT", "ETHUSDT", "SOLUSDT"].includes(instrument)) {
          v.symbol = instrument;
          const n = Number(url.get("period"));
          if ([5, 10, 20, 50].includes(n)) {
            v.title = "Hourly close · " + n;
            v.formulas = {
              price1: "align(h1(close))",
              baseline: "align(h1(sma(close," + n + ")))",
              entry: "price1 > baseline",
              exit: "price1 <= baseline",
            };
          }
        }
      }
      edit(v);
      if (url.get("run")) {
        await openJob(cat, url.get("run")!, url.has("at") ? Number(url.get("at")) : undefined);
        go("Markets");
        tab("Chart");
      } else {
        const g: Study = await api("preview", { spec: v }, c.signal);
        if (!c.signal.aborted) {
          check(g);
          const match = g.rows.findIndex((r) => r.t === Number(url.get("cursor")));
          select(match >= 0 ? match : g.rows.length - 1);
          if (url.has("cursor") && match < 0)
            fail("Requested hour outside 1,440-bar preview. Showing latest preview close.");
        }
      }
    }
    void init().catch((e) => {
      if (!c.signal.aborted) fail(e.message);
    });
    return () => {
      c.abort();
      lock.current?.abort();
    };
  }, [api, openJob]);
  const rows = page?.rows ?? (job ? empty : study?.rows) ?? empty;
  const selected = rows[cursor];
  const graph = study?.graph;
  const lines = useMemo(
    () =>
      Object.entries(graph?.outputs || {}).flatMap(([key, id], i) => {
        const node = graph?.nodes[id];
        const unit = node?.unit;
        // A price difference shares quote units with OHLC, but belongs on a distinct scale.
        const displacement = (index: number): boolean => {
          const n = graph?.nodes[index];
          if (!n) return false;
          if (["macd", "tr", "atr", "delta", "std", "slope", "-"].includes(n.op)) return true;
          return (
            ["port", "align", "lag", "ema", "wma", "sma", "rma", "abs"].includes(n.op) &&
            n.args.length > 0 &&
            displacement(n.args[0])
          );
        };
        return typeof unit === "string" && unit !== "bool" && !disabled.includes(key)
          ? [
              {
                name: key,
                unit,
                pane: unit === "price" && displacement(id) ? "Δ price" : unit,
                color: colors[i % colors.length],
              },
            ]
          : [];
      }),
    [graph, disabled],
  );
  if (!data || !spec)
    return (
      <div className="qt54">
        <p role="status">{issue || "Loading local catalog…"}</p>
        <a href="?mode=fixture">ORBIT</a>
      </div>
    );
  const c = data,
    v = spec;
  const fields = Object.keys(v.formulas);
  const current = fields.includes(target) ? target : "entry";
  const isGraph = mode === "Graph";
  const m = job?.metrics;
  const compareJob = c.jobs.find((x) => x.key === other && x.key !== job?.key);
  const prior = c.versions.find((x) => x.key === compareJob?.study)?.spec;
  const diff =
    prior &&
    [...new Set([...Object.keys(v.formulas), ...Object.keys(prior.formulas)])]
      .flatMap((k) => (v.formulas[k] === prior.formulas[k] ? [] : [[k, prior.formulas[k], v.formulas[k]]]))
      .concat(
        Object.keys(v.policy).flatMap((k) =>
          v.policy[k] === prior.policy[k] ? [] : [[k, String(prior.policy[k]), String(v.policy[k])]],
        ),
      );
  const libraryVersion = v.schema === "4.1.0" ? c.registry41 : c.registry;
  const activeHint = libraryVersion.items[hint] ? hint : "ema";
  const meta = libraryVersion.items[activeHint];
  const names = Object.keys(meta.ports);
  function draft(next: Spec, record = true) {
    if (record) {
      push([...past.slice(-39), v]);
      redo([]);
    }
    seek.current++;
    edit(next);
    check(undefined);
    publish(undefined);
    update(undefined);
    setPage(undefined);
    fail("");
    hide([]);
    route();
  }
  function setField(k: string, s: string) {
    draft({ ...v, formulas: { ...v.formulas, [k]: s } });
    focus(k);
  }
  function goto(x: string) {
    go(x);
    tab(x === "Studio" ? "Builder" : x === "Markets" ? "Chart" : "Trace");
  }
  function importDoc(raw: string) {
    void run("Import", async (signal) => {
      const g: Study = await api("preview", { spec: JSON.parse(raw) }, signal);
      draft(g.spec);
      check(g);
      select(g.rows.length - 1);
      focus("entry");
      show("Builder");
    });
  }
  function pickExample(key: string) {
    const next = { ...defaultSpec(c, key), schema: v.schema, symbol: v.symbol, history: v.history };
    draft(next);
    goto("Studio");
    show("Builder");
    focus("entry");
    if (c.examples[key])
      void run("Preview", async (signal) => {
        const g: Study = await api("preview", { spec: next }, signal);
        check(g);
        select(g.rows.length - 1);
      });
  }
  function indicator(k: string) {
    help(k);
    const e = libraryVersion.items[k];
    setPort(Object.keys(e.ports).find((p) => e.example.endsWith("." + p)) || "value");
    formula(e.example);
  }
  function add() {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(name) || name in v.formulas) {
      fail("Choose a unique series name");
      return;
    }
    setField(name, expr);
    rename("signal" + (fields.length + 1));
    show("Builder");
    tab("Builder");
  }
  function inspect(i: number) {
    if (busy) return;
    if (job && page) {
      void run("Inspect", async () => load(job, page.first + i));
    } else select(i);
    if (rows[i]?.trigger) focus(rows[i].trigger === "SIGNAL" ? "entry" : "exit");
  }
  async function execute(j: Job, signal: AbortSignal) {
    paused.current = false;
    setPage(undefined);
    if (j.status === "paused") {
      j = await api("resume", { job: j.key, revision: j.revision }, signal);
      update(j);
    }
    while (j.offset < j.total && !paused.current) {
      j = await api("advance", { job: j.key, revision: j.revision, count: c.batch }, signal);
      update(j);
    }
    if (j.offset < j.total) {
      j = await api("pause", { job: j.key, revision: j.revision }, signal);
      update(j);
    }
    await refresh();
    if (j.offset) await load(j, j.latest ? (j.latest - j.first) / 900 : j.offset - 1);
  }
  function reopen(j: Job, dest = "Lab") {
    void run("Load", async () => {
      await openJob(c, j.key);
      goto(dest);
    });
  }
  const full = job?.status === "complete";
  const stage = (
    <div className="qt-stage">
      {view === "Markets" && (
        <a
          className="fi-go"
          href={
            "?mode=fixture&desk=Markets&layout=Strategy&lens=" +
            v.symbol.slice(0, 3).toLowerCase() +
            "&asOf=" +
            (selected?.t ?? d.end)
          }
          target="_blank"
          rel="noopener"
        >
          Research lens · 1h SIM / separate source ↗
        </a>
      )}
      <div className="qt-row">
        <strong>
          {v.symbol} <small>15m · SIM</small>
        </strong>
        <small>
          {job
            ? job.status + " · " + trim(job.source)
            : study
              ? "Preview · 1,440 SIM bars"
              : "Draft · validate for chart"}
        </small>
        {job && page && (
          <>
            <button
              disabled={!page.first || !!busy}
              onClick={() => void run("Earlier", async () => load(job, page.first - 1))}
            >
              ← {c.page}
            </button>
            <button
              disabled={page.first + c.page >= job.offset || !!busy}
              onClick={() => void run("Later", async () => load(job, page.first + c.page))}
            >
              {c.page} →
            </button>
          </>
        )}
      </div>
      {selected ? (
        <>
          <QuantChart rows={rows} lines={lines} selected={selected} inspect={inspect} />
          <div className="qt-row">
            <input
              aria-label="Selected close"
              type="range"
              value={cursor}
              min={0}
              max={rows.length - 1}
              onChange={(e) => inspect(+e.target.value)}
            />
            <small>{stamp(selected.t)} UTC</small>
          </div>
        </>
      ) : (
        <div className="qt-empty">
          <Activity />
          <b>{job ? l("No evaluated close yet", "판정 대기") : l("Build from a formula", "수식으로 시작")}</b>
          <p>
            {l(
              "Validate the draft or run the published version.",
              "초안을 검증하거나 발행 버전을 실행하세요.",
            )}
          </p>
        </div>
      )}
    </div>
  );
  const bar = (
    <div className="qt-row qt-actions">
      <button
        disabled={!!busy}
        onClick={() =>
          void run("Validate", async (signal) => {
            const g: Study = await api("preview", { spec: v }, signal);
            check(g);
            if (!job) select(g.rows.length - 1);
            tab("Chart");
          })
        }
      >
        {l("Validate", "검증")}
      </button>
      {!published ? (
        <button
          disabled={!study || !!busy}
          onClick={() =>
            void run("Publish", async (signal) => {
              const version = await api("publish", { spec: v }, signal);
              publish(version);
              await refresh();
            })
          }
        >
          {l("Publish", "발행")}
        </button>
      ) : !job ? (
        <button
          className="qt-primary"
          disabled={!!busy}
          onClick={() =>
            void run("Activate", async (signal) => {
              const j: Job = await api("activate", { study: published.key }, signal);
              update(j);
              route(j);
              await refresh();
              if (j.offset) await load(j, j.offset - 1);
              goto("Radar");
            })
          }
        >
          {l("Activate SIM", "연구 활성화")}
        </button>
      ) : busy === "Replay" ? (
        <button
          onClick={() => {
            paused.current = true;
          }}
        >
          <Pause />
          {l("Pause", "중단")}
        </button>
      ) : full ? (
        <button className="qt-primary" onClick={() => goto("Lab")}>
          {l("Results", "결과")} ↗
        </button>
      ) : (
        <button
          className="qt-primary"
          disabled={!!busy}
          onClick={() => void run("Replay", (signal) => execute(job, signal))}
        >
          <Play />
          {job.offset ? l("Resume", "재개") : l("Run replay", "실행")}
        </button>
      )}
      {busy && <small role="status">{busy}…</small>}
    </div>
  );
  const library = (
    <div className="qt-library">
      <div className="qt-row">
        <Braces />
        <b>{l("Block library", "블록 라이브러리")}</b>
      </div>
      <label className="qt-search">
        <Search />
        <input
          aria-label="Find indicator"
          placeholder={l("Find a function", "함수 검색")}
          value={find}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="qt-list">
        {Object.entries(libraryVersion.items)
          .filter(([k, x]) => (k + " " + x.category).toLowerCase().includes(find.toLowerCase()))
          .map(([k, x]) => (
            <button key={k} aria-pressed={hint === k} onClick={() => indicator(k)}>
              <strong>{k}</strong>
              <small>{x.category}</small>
            </button>
          ))}
      </div>
      <div className="qt-compose">
        <div className="qt-row">
          <b>{hint}</b>
          {names.length > 1 && (
            <select
              aria-label="Output port"
              value={port || names[0]}
              onChange={(e) => {
                setPort(e.target.value);
                formula(expr.replace(/\.[a-z]+$/, "." + e.target.value));
              }}
            >
              {names.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          )}
        </div>
        <small>{meta.warmup}</small>
        <input aria-label="Series name" value={name} onChange={(e) => rename(e.target.value)} />
        <textarea value={expr} aria-label="Indicator formula" onChange={(e) => formula(e.target.value)} />
        <button className="qt-insert" disabled={!!busy} onClick={add}>
          <Plus />
          {l("Add series", "시계열 추가")}
        </button>
      </div>
    </div>
  );

  const graphNodes = graph?.nodes;
  const builder = (
    <div className="qt-builder">
      <div className="qt-row">
        <b>
          <GitBranch /> {l("Strategy DNA", "전략 DNA")}
        </b>
        {["Builder", "Graph", "JSON", "Risk"].map((x) => (
          <button
            key={x}
            aria-pressed={mode === x}
            onClick={() => {
              show(x);
              if (x === "JSON") code(JSON.stringify(v, null, 2));
            }}
          >
            {x}
          </button>
        ))}
        <button
          aria-label="Undo"
          disabled={!past.length || !!busy}
          onClick={() => {
            redo([v, ...future]);
            draft(past.at(-1)!, false);
            push(past.slice(0, -1));
          }}
        >
          <Undo2 />
        </button>
        <button
          aria-label="Redo"
          disabled={!future.length || !!busy}
          onClick={() => {
            push([...past, v]);
            draft(future[0], false);
            redo(future.slice(1));
          }}
        >
          <Redo2 />
        </button>
      </div>
      {mode === "JSON" ? (
        <>
          <textarea aria-label="Strategy JSON" rows={8} value={json} onChange={(e) => code(e.target.value)} />
          <div className="qt-row">
            <button onClick={() => importDoc(json)}>{l("Validate import", "가져오기 검증")}</button>
            <button onClick={() => save("orbit-formula", v)}>{l("Export JSON", "내보내기")}</button>
          </div>
        </>
      ) : mode === "Risk" ? (
        <div className="qt-policy">
          {Object.entries(v.policy).map(([k, num]) => (
            <label key={k}>
              {k.replaceAll("_", " ")}
              <input
                type="number"
                min={c.bounds[k][0]}
                max={c.bounds[k][1]}
                value={num}
                onChange={(e) => draft({ ...v, policy: { ...v.policy, [k]: +e.target.value } })}
              />
            </label>
          ))}
          <small>SIM · long / flat · close → next complete open · fee rounded up</small>
        </div>
      ) : (
        <>
          {isGraph && (
            <div className="qt-row">
              <button onClick={() => scale(Math.max(60, zoom - 10))}>−</button>
              <button onClick={() => scale(80)}>Fit</button>
              <button onClick={() => scale(Math.min(150, zoom + 10))}>+</button>
              <small>
                {zoom}% · {trim(graph?.hash)}
              </small>
            </div>
          )}
          <div className="qt-flow" data-graph={isGraph}>
            {fields.map((k, i) => (
              <button
                key={k}
                style={{
                  borderLeftColor:
                    k === "entry" ? "#67e3b8" : k === "exit" ? "#ff9c88" : colors[i % colors.length],
                }}
                aria-pressed={current === k}
                onClick={() => focus(k)}
              >
                <b>{k}</b>
                <code>{v.formulas[k] || "…"}</code>
                <ChevronRight />
              </button>
            ))}
          </div>
          {isGraph && (
            <div className="qt-flow" style={{ zoom: zoom / 100 }}>
              {graphNodes?.map((n, i) => (
                <button
                  key={i}
                  onClick={() => {
                    const seen = new Set<number>();
                    const depends = (index: number): boolean => {
                      if (index === i) return true;
                      if (seen.has(index)) return false;
                      seen.add(index);
                      return !!graphNodes[index]?.args.some(depends);
                    };
                    const root = fields.find((k) => depends(graph!.outputs[k]));
                    if (root) focus(root);
                  }}
                >
                  <b>
                    #{i} {n.op}
                  </b>
                  <small>
                    {n.tf} {n.params.join(",")}
                  </small>
                  <code>{n.args.map((a) => "#" + a).join(" + ")}</code>
                </button>
              )) || <small>Validate to compile graph</small>}
            </div>
          )}
          <div className="qt-row">
            <label htmlFor="qt-rule">{current}</label>
            <small>{l("Expressions · select a named output", "수식 · 출력 선택")}</small>
            {!["entry", "exit"].includes(current) && (
              <>
                <button
                  onClick={() =>
                    hide(
                      disabled.includes(current)
                        ? disabled.filter((x) => x !== current)
                        : [...disabled, current],
                    )
                  }
                >
                  {disabled.includes(current) ? "Show" : "Hide"}
                </button>
                <button
                  aria-label="Remove series"
                  onClick={() => {
                    const f = { ...v.formulas };
                    delete f[current];
                    draft({ ...v, formulas: f });
                    focus("entry");
                  }}
                >
                  <Trash2 />
                </button>
              </>
            )}
          </div>
          <textarea
            id="qt-rule"
            spellCheck={false}
            aria-label="Rule expression"
            value={v.formulas[current]}
            onChange={(e) => setField(current, e.target.value)}
          />
          <div className="qt-row">
            {["close", "volume", " and ", " or ", "align(h4(close))"].map((x) => (
              <button key={x} onClick={() => setField(current, v.formulas[current] + x)}>
                {x}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
  const trace = (
    <div className="qt-trace">
      <div className="qt-row">
        <Activity />
        <b>{l("Evidence", "판정 근거")}</b>
        <small>{selected ? trim(selected.hash) : "—"}</small>
      </div>
      {selected ? (
        <>
          <p>
            {stamp(selected.t)} UTC
            <br />
            <small>
              Known {stamp(selected.known)} · {trim(page?.source || study?.source)}
            </small>
          </p>
          {Object.entries(selected.values).map(([k, x]) => (
            <button key={k} className="qt-stat" aria-pressed={current === k} onClick={() => focus(k)}>
              <span>{k}</span>
              <b data-result={String(x)}>{x == null ? selected.why[k] || "UNKNOWN" : fmt(x, 5)}</b>
            </button>
          ))}
          <div className="qt-stat">
            Risk <b>{selected.risk}</b>
          </div>
          {selected.trace && (
            <details>
              <summary>{l("Node trace", "노드 근거")}</summary>
              {selected.trace.nodes.map((n, i) => (
                <div className="qt-stat" key={i}>
                  <span>
                    #{i} {n.op} {n.tf}
                  </span>
                  <code>{selected.trace?.why[i] || JSON.stringify(selected.trace?.values[i])}</code>
                </div>
              ))}
            </details>
          )}
          {job && page && (
            <button className="qt-insert" onClick={() => goto("Memory")}>
              <BookOpen />
              {l("Keep evidence", "근거 기록")}
            </button>
          )}
        </>
      ) : (
        <p>{l("Select a closed bar", "확정봉 선택")}</p>
      )}
      <h3>{l("Decision timeline", "판정 이력")}</h3>
      <div className="qt-events">
        {rows
          .flatMap((r, i) =>
            r.trigger
              ? [
                  <button
                    key={r.t}
                    onClick={() => {
                      goto("Markets");
                      inspect(i);
                    }}
                  >
                    <small>{stamp(r.t).slice(5)}</small>
                    <b>{r.trigger}</b>
                  </button>,
                ]
              : [],
          )
          .reverse()}
        {!rows.some((x) => x.trigger) && (
          <small>{l("No decisions in this window", "이 구간의 판정 없음")}</small>
        )}
      </div>
      <h3>{l("Published versions", "발행 버전")}</h3>
      {c.versions.map((x) => (
        <button
          key={x.key}
          className="qt-stat"
          onClick={() => {
            if (lock.current) return;
            draft(x.spec);
            publish(x);
            goto("Studio");
            void run("Load", async () => {
              const g: Study = await api("preview", { spec: x.spec });
              check(g);
              select(g.rows.length - 1);
            });
          }}
        >
          <span>{x.spec.title}</span>
          <small>{trim(x.version)}</small>
        </button>
      ))}
    </div>
  );
  const matrix = (
    <div className="qt-matrix">
      <div className="qt-row">
        <h2>{l("Research runs", "연구 실행")}</h2>
        <input
          aria-label="Filter runs"
          value={filter}
          onChange={(e) => narrow(e.target.value)}
          placeholder="Symbol / strategy"
        />
      </div>
      <small>{l("Manual research only · No live Attention", "수동 연구 · 실시간 알림 없음")}</small>
      {c.jobs
        .filter((j) => (j.title + j.symbol + j.status).toLowerCase().includes(filter.toLowerCase()))
        .map((j) => (
          <button
            key={j.key}
            data-run={j.key}
            className="qt-run"
            aria-pressed={job?.key === j.key}
            onClick={() => reopen(j, "Markets")}
          >
            <b>
              {j.symbol} · 15m
              <br />
              <small>{j.title}</small>
            </b>
            <span>
              {j.status}
              <br />
              <small>
                {j.offset.toLocaleString()} / {j.total.toLocaleString()}
              </small>
            </span>
            <span>
              {j.metrics ? j.metrics.trades + " trades" : "—"}
              <br />
              <small>{j.metrics?.unknown ?? "—"} UNKNOWN</small>
            </span>
            <small>
              {j.latest ? stamp(j.latest) : "No signal"}
              <br />
              {trim(j.version)}
              {j.edits.length ? " · Δ" + j.edits.length : ""}
            </small>
          </button>
        ))}
      {!c.jobs.length && (
        <p>
          {l("Publish and activate a SIM study to populate Radar.", "발행 후 활성화한 연구가 표시됩니다.")}
        </p>
      )}
    </div>
  );
  const results = (
    <div className="qt-results">
      {m && job ? (
        <>
          <div className="qt-row">
            <h2>{view === "Portfolio" ? "SIM positions" : l("Experiment", "실험")}</h2>
            <small>
              {trim(job.version)} · {trim(job.source)} ·{" "}
              {job.edits.length ? "Revision " + job.edits.length : "Original"}
            </small>
            <button onClick={() => save("orbit-study", { spec: v, job, page })}>Export window</button>
          </div>
          <div className="qt-metrics">
            {(view === "Portfolio"
              ? ["nav", "cash", "position", "exposure", "realized", "unrealized", "fees", "slippage"]
              : ["nav", "return_pct", "drawdown", "trades", "fees", "slippage", "unfilled", "unknown"]
            ).map((k) => (
              <div key={k}>
                <small>
                  {k.replaceAll("_", " ")}
                  {["return_pct", "drawdown"].includes(k) ? " %" : ""}
                </small>
                <strong>{fmt(m[k], 4)}</strong>
              </div>
            ))}
          </div>
          <small>
            USDT · {v.policy.cash} initial · {v.policy.fraction_bps / 100}% allocation · {v.policy.fee_bps}{" "}
            bps fee + {v.policy.slippage_bps} bps slip · {m.trades < 10 ? "LOW SAMPLE" : "SIM"}
          </small>
          {view === "Portfolio" && (
            <p>
              SIM only · {job.symbol} · FX unavailable ·{" "}
              <a href="?mode=fixture&desk=Portfolio">Personal book ↗</a>
            </p>
          )}
          <h3>Net asset value · USDT</h3>
          <Curve curve={job.curve} col={1} />
          <h3>Drawdown · %</h3>
          <Curve curve={job.curve} col={3} />
          <div className="qt-row">
            <label>
              Compare{" "}
              <select aria-label="Compare run" value={other} onChange={(e) => compare(e.target.value)}>
                <option value="">—</option>
                {c.jobs
                  .filter((j) => j.metrics && j.key !== job.key)
                  .map((j) => (
                    <option value={j.key} key={j.key}>
                      {j.title} · {j.symbol} · {trim(j.key)}
                    </option>
                  ))}
              </select>
            </label>
            {compareJob?.metrics && (
              <small>
                {compareJob.total === job.total && compareJob.symbol === job.symbol
                  ? "Same window size"
                  : "Different scope"}{" "}
                · NAV {fmt(compareJob.metrics.nav)} · {compareJob.metrics.trades} trades ·{" "}
                {trim(compareJob.source)}
              </small>
            )}
          </div>
          {diff && (
            <div className="qt-diff">
              <small>Compare → current · {diff.length} rule / policy changes</small>
              {diff.map(([key, old, value]) => (
                <code key={key}>
                  {key}　<del>{old ?? "∅"}</del> → {value ?? "∅"}
                </code>
              ))}
            </div>
          )}
          <h3>
            {l("Virtual ledger", "가상 원장")} · {rows.length} bars
          </h3>
          <div className="qt-ledger">
            {rows.flatMap((row, i) =>
              row.orders.map((o) => (
                <button
                  key={o.id}
                  onClick={() => {
                    goto("Markets");
                    inspect(i);
                  }}
                >
                  <small>{stamp(o.bar_time)}</small>
                  <b>{o.side}</b>
                  <span>
                    {fmt(o.quantity, 6)} × {fmt(o.price)}
                  </span>
                  <small>
                    {o.reason} · fee {fmt(o.fee, 5)} · cash {fmt(o.cash)}
                  </small>
                </button>
              )),
            )}
            {!rows.some((x) => x.orders.length) && <p>No fills in selected window</p>}
          </div>
          {full && selected && (
            <div className="qt-row">
              <label>
                Close Δ ticks <input type="number" value={delta} onChange={(e) => change(+e.target.value)} />
              </label>
              <button
                onClick={() =>
                  void run("Branch", async () => {
                    const j = await api("branch", { job: job.key, t: selected.t, delta });
                    await refresh();
                    setPage(undefined);
                    update(j);
                    route(j);
                  })
                }
              >
                Create branch
              </button>
            </div>
          )}
        </>
      ) : (
        <p>{l("Run a strategy to inspect its virtual ledger.", "가상 원장을 보려면 연구를 실행하세요.")}</p>
      )}
    </div>
  );
  const memory = (
    <div className="qt-results">
      <h2>{view === "Copilot" ? "Evidence summary" : l("Research memory", "연구 메모리")}</h2>
      {view === "Copilot" && (
        <p>{l("Deterministic · external model offline", "결정론적 요약 · 외부 모델 차단")}</p>
      )}
      {job && selected && page ? (
        <>
          <p>
            {v.title} · {v.symbol} · {stamp(selected.t)} UTC
          </p>
          <p>
            Entry {fmt(selected.values.entry)}　 Exit {fmt(selected.values.exit)}　 Risk {selected.risk}
          </p>
          <p>
            {Object.entries(selected.values)
              .filter(([k]) => !["entry", "exit"].includes(k))
              .map(([k, x]) => k + " " + fmt(x, 5))
              .join("　")}
          </p>
          <code>{selected.hash}</code>
          {view === "Memory" && (
            <>
              <textarea
                aria-label="Research note"
                value={note}
                maxLength={320}
                onChange={(e) => write(e.target.value)}
              />
              <button
                className="qt-primary"
                disabled={!note.trim() || !!busy}
                onClick={() =>
                  void run("Save", async () => {
                    await api("note", {
                      job: job.key,
                      at: page.first + cursor,
                      hash: selected.hash,
                      text: note,
                    });
                    write("");
                    await refresh();
                  })
                }
              >
                Save evidence
              </button>
            </>
          )}
          <button onClick={() => goto("Markets")}>Markets ↗</button>
        </>
      ) : (
        <p>Select a run and close first</p>
      )}
      {c.notes.map((n) => (
        <div key={n.key} className="qt-row">
          <button
            className="qt-note"
            onClick={() =>
              void run("Cite", async () => {
                await openJob(c, n.job, n.at, n.hash);
                goto("Copilot");
              })
            }
          >
            <small>
              {stamp(n.t)} · {n.symbol} · {trim(n.hash)}
            </small>
            <br />
            {n.text}
          </button>
          <button
            aria-label="Delete note"
            onClick={() =>
              void run("Forget", async () => {
                await api("forget", { note: n.key });
                await refresh();
              })
            }
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </div>
  );
  return (
    <div className="qt54" lang={d.ko ? "ko" : "en"} data-tab={panel}>
      <header>
        <a href="?mode=fixture">
          <Orbit /> ORBIT
        </a>
        <nav>
          {views.map((x, i) => (
            <button key={x} aria-current={view === x ? "page" : undefined} onClick={() => goto(x)}>
              {l(x, labels[i])}
            </button>
          ))}
        </nav>
        <a href="?mode=fixture&desk=World">
          World <ArrowUpRight />
        </a>
      </header>
      <div className="qt-top">
        <div>
          <small>
            ORBIT　 /　 {l("Strategy research", "전략 연구")}　 /　 {v.schema}
          </small>
          <input
            aria-label="Strategy title"
            value={v.title}
            disabled={!!busy}
            onChange={(e) => draft({ ...v, title: e.target.value })}
          />
        </div>
        <div className="qt-row">
          <button disabled={!!busy} onClick={() => pickExample("Untitled")}>
            <Plus />
            {l("Blank", "새 전략")}
          </button>
          {v.schema === "4.0.0" ? (
            <button disabled={!!busy} onClick={() => draft({ ...v, schema: "4.1.0" })}>
              Copy to 4.1
            </button>
          ) : (
            <button
              disabled={!!busy}
              onClick={() =>
                draft({
                  ...v,
                  title: "Relative momentum",
                  modules: { fn_gap: "ema(src,length) - sma(src,length)" },
                  formulas: {
                    relative: "close / eth_close()",
                    pulse: "fn_gap(relative,12)",
                    entry: "vote(3, pulse>0, close>open, volume>0, rsi(close,14)>50)",
                    exit: "pulse<0",
                  },
                })
              }
            >
              4.1 module
            </button>
          )}
          <select
            aria-label="Template"
            value=""
            disabled={!!busy}
            onChange={(e) => pickExample(e.target.value)}
          >
            <option value="">Templates</option>
            {Object.keys(c.examples).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select
            aria-label="Symbol"
            disabled={!!busy}
            value={v.symbol}
            onChange={(e) => draft({ ...v, symbol: e.target.value })}
          >
            {["BTCUSDT", "ETHUSDT", "SOLUSDT"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="History"
            disabled={!!busy}
            value={v.history}
            onChange={(e) => draft({ ...v, history: e.target.value })}
          >
            <option value="1440">1,440</option>
            <option value="60000">60,000</option>
          </select>
        </div>
        {bar}
      </div>
      <div className="qt-status">
        <Database /> ORBIT SIM · UTC ·{" "}
        {job ? "Research / " + job.status : published ? "Published" : study ? "Validated draft" : "Draft"} ·{" "}
        {trim(study?.version)}{" "}
        {job && (
          <>
            <progress max={job.total} value={job.offset} />
            {job.offset} / {job.total}
          </>
        )}
      </div>
      {issue && (
        <div className="qt-error" role="alert">
          {issue}
        </div>
      )}
      <div className="qt-switch">
        {["Builder", "Chart", "Trace"].map((x) => (
          <button key={x} aria-pressed={panel === x} onClick={() => tab(x)}>
            {x}
          </button>
        ))}
      </div>
      <div className="qt-grid" data-view={view}>
        <aside inert={!!busy}>{library}</aside>
        <main>
          {view === "Home" && (
            <div className="qt-intro">
              <small>LOCAL RESEARCH</small>
              <h2>{c.jobs.filter((x) => x.status === "complete").length} completed runs</h2>
              <p>
                {c.jobs.filter((x) => x.status !== "complete").length} pending · {c.notes.length} citations ·
                SIM
              </p>
            </div>
          )}
          {["Radar", "Home"].includes(view) && matrix}
          {["Lab", "Portfolio"].includes(view) && results}
          {["Copilot", "Memory"].includes(view) && memory}
          {view === "Studio" && <div inert={!!busy}>{builder}</div>}
          {stage}
          {view === "Markets" && <div inert={!!busy}>{builder}</div>}
        </main>
        <aside>{trace}</aside>
      </div>
      <footer>
        <Check /> {l("Synthetic OHLCV · Research only", "합성 OHLCV · 연구 전용")} · lib/orbit_history.py /
        scripts/export_orbit.py　 <a href="?mode=fixture&history=60k">ICT 3.2 ↗</a>
        <a href="?mode=fixture&desk=Portfolio">Personal book ↗</a>
      </footer>
    </div>
  );
}
