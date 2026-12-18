import { useState, useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2, Undo2, Redo2, Boxes } from "lucide-react";
import {
  tf,
  cryptoList,
  save,
  pick,
  iso,
  epoch,
  unit,
  bars,
  detached,
  type Desk,
  type NodeSpec as N,
  type Spec,
  type Published,
  type Draft,
  type Trace,
  type Act,
} from "./model";
import { Recovery } from "./Recovery";
import { Proof, Trend } from "./Home";
import { LinkedChart } from "./Runtime";
const comparisons = ["compare", "cross"],
  groups = ["all", "any"],
  wrappers = ["not", "edge", "state", "within"],
  scalar = ["indicator_ref", "field_ref", "literal"];
const uid = () => "n" + crypto.randomUUID().slice(0, 8);
function leaf(id: string, frame: string, period = 5): N {
  return {
    id,
    type: "compare",
    op: "above",
    children: [
      { type: "field_ref", id: id + "a", field: "close", unit: "ticks", tf: frame },
      { id: id + "b", type: "indicator_ref", tf: frame, indicator: "SMA_V1", period, unit: "ticks" },
    ],
  };
}
function initial(d: Desk): Spec {
  return {
    schema_version: "3.0.0",
    strategy_id: "rule-orbit",
    title: d.l("Three frame trend", "세 시간축 추세"),
    symbol: cryptoList.includes(d.p.symbol) ? d.p.symbol : "BTCUSDT",
    version: 1,
    cadence: "15m",
    requires: d.s.research.capabilities.requires,
    root: {
      id: "root",
      type: "all",
      children: [
        leaf("trend", "4h"),
        {
          id: "context",
          type: "any",
          children: [
            leaf("setup", "1h", 8),
            { id: "inverse", type: "not", children: [leaf("slow", "1h", 12)] },
          ],
        },
        { id: "timing", type: "within", bars: 4, children: [leaf("confirm", "15m")] },
      ],
    },
  };
}
function descend(n: N): N[] {
  return [n, ...(n.children || []).flatMap(descend)];
}
function fork(n: N): N {
  return { ...n, id: uid(), ...(n.children ? { children: n.children.map(fork) } : {}) };
}
function label(n: N) {
  return n.type === "indicator_ref" ? n.indicator + " (" + n.period + ")" : n.field || String(n.value);
}
function Option({
  name,
  value,
  list,
  change,
}: {
  name: string;
  value: string;
  list: string[];
  change: (x: string) => void;
}) {
  return (
    <label>
      {name}
      <select value={value} onChange={(e) => change(e.target.value)}>
        {list.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function editValue(n: N, key: string, value: string | number) {
  return { ...n, [key]: value };
}
export default function Studio({ d }: { d: Desk }) {
  return <Editor key={d.p.version || d.p.symbol} d={d} />;
}
function Editor({ d }: { d: Desk }) {
  const { s, r, p, go, l, version } = d,
    resume = s.research.drafts?.find((v) => v.base === (p.version || null) && v.spec.symbol === p.symbol);
  const [draft, set] = useState<Spec>(
      resume?.spec || (version?.spec.schema_version.startsWith("3.") ? version.spec : initial(d)),
    ),
    [back, past] = useState<Spec[]>([]),
    [front, future] = useState<Spec[]>([]),
    [target, select] = useState(draft.root.id),
    [valid, agree] = useState<Published>(),
    [filter, find] = useState(""),
    [json, code] = useState(""),
    [problem, warn] = useState(""),
    [proof, trace] = useState<Trace>(),
    [after, cutoff] = useState(d.end - 86400 * 3),
    [ttl, expire] = useState(8),
    [cooldown, wait] = useState(0),
    [zoom, scale] = useState(100),
    [mode, view] = useState("Tree"),
    [sheet, show] = useState(false),
    [saved, mark] = useState<Draft | undefined>(resume),
    [issue, fail] = useState(""),
    [busy, waitSave] = useState(false);
  const modern = draft.schema_version === "3.1.0",
    registry = s.research.capabilities31,
    cap = modern ? registry : s.research.capabilities;
  const deferred = useRef<(() => void) | null>(null);
  const lock = useRef(false),
    dirty = !!back.length || !!front.length;
  const changed = dirty && JSON.stringify(draft) !== JSON.stringify(saved?.spec);
  const query = r.query;
  const persist = async (copy = false) => {
    if (lock.current) return;
    lock.current = true;
    waitSave(true);
    try {
      const v: Draft = await query("saveDraft", {
        key: copy ? null : (saved?.key ?? null),
        expected: copy ? 0 : (saved?.n ?? 0),
        base: p.version || null,
        spec: draft,
      });
      mark({ ...v, spec: draft });
      fail("");
      await r.act("list");
      return v;
    } catch (e) {
      fail(e instanceof Error ? e.message : "Offline");
    } finally {
      lock.current = false;
      waitSave(false);
    }
  };
  useEffect(() => {
    if (issue) {
      deferred.current = null;
      return;
    }
    if (!changed && !busy && deferred.current) {
      const nav = deferred.current;
      deferred.current = null;
      nav();
      return;
    }
    if (!changed || busy) return;
    const timer = setTimeout(() => void persist(), 550);
    return () => clearTimeout(timer);
  });
  useEffect(() => {
    if (!changed) return;
    const flush = (e: Event) => {
      deferred.current = (e as CustomEvent).detail;
      if (!busy) void persist();
    };
    window.addEventListener("orbit-flush", flush);
    const protect = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", protect);
    return () => {
      window.removeEventListener("beforeunload", protect);
      window.removeEventListener("orbit-flush", flush);
    };
  });
  async function discard() {
    if (busy) return;
    if (saved)
      try {
        await query("discardDraft", { key: saved.key, expected: saved.n });
      } catch {
        fail("Conflict · reload");
        return;
      }
    mark(undefined);
    past([]);
    future([]);
    restore(version?.spec || initial(d));
    fail("");
    void r.act("list");
  }
  const versions = s.library.filter((v) => v.spec.strategy_id === draft.strategy_id),
    next = Math.max(0, ...versions.map((v) => v.spec.version)) + 1;
  const nodes = descend(draft.root),
    node = nodes.find((x) => x.id === target) || draft.root,
    parent = nodes.find((n) => n.children?.includes(node)),
    k = node.type,
    cmp = comparisons.includes(k),
    siblings = parent?.children || [],
    i = siblings.indexOf(node);
  const live =
    version?.spec.schema_version.startsWith("3.") && version.spec === draft
      ? version
      : version?.spec.schema_version.startsWith("3.") &&
          JSON.stringify(version.spec) === JSON.stringify(draft)
        ? version
        : undefined;
  function restore(v: Spec) {
    set(v);
    agree(undefined);
    trace(undefined);
    warn("");
  }
  function edit(v: Spec) {
    past([...back.slice(-39), draft]);
    future([]);
    restore(v);
  }
  function replace(a: N, b: N) {
    function update(x: N): N {
      return a.id === x.id ? b : x.children ? { ...x, children: x.children.map(update) } : x;
    }
    edit({ ...draft, root: update(draft.root) });
    select(b.id);
  }
  function reorder(delta: number) {
    if (!parent) return;
    const rows = [...siblings];
    rows.splice(i, 1);
    rows.splice(i + delta, 0, node);
    replace(parent, { ...parent, children: rows });
    select(node.id);
  }
  function add(type: string) {
    let v: N = { id: uid(), type, children: [node] };
    if (type === "sequence" || type === "within") v.bars = 4;
    if (type === "sequence") v.children = [node, leaf(uid(), draft.cadence)];
    if (type === "structure") {
      const val: N = { id: uid(), type, tf: "1h", kind: "SWEEP", direction: "UP", ...registry.defaults };
      replace(
        node,
        groups.includes(k)
          ? { ...node, children: [...(node.children || []), val] }
          : { type: "all", id: uid(), children: [node, val] },
      );
      select(val.id);
      show(true);
    } else if (comparisons.includes(type)) {
      v = { ...leaf(uid(), draft.cadence), type };
      if (groups.includes(k)) replace(node, { ...node, children: [...node.children!, v] });
      else replace(node, { type: "all", id: uid(), children: [node, v] });
      select(v.id);
    } else replace(node, v);
  }
  async function validate(spec: Spec = { ...draft, version: next }, importing = false) {
    agree(undefined);
    warn("");
    const v = (await r.act("validate", { spec })) as Published | undefined;
    if (!v) {
      warn(
        l(
          "Check rule paths, depth, frame, units and version.",
          "노드 경로·깊이·시간축·단위·버전을 확인하세요.",
        ),
      );
      return;
    }
    if (!v.spec.schema_version.startsWith("3.")) {
      warn("StrategySpec v3 only");
      return;
    }
    if (importing) {
      edit(v.spec);
      select(v.spec.root.id);
    }
    agree(v);
  }
  async function publish() {
    if (!valid || changed || busy) return;
    const v = (await r.act("publish", { version: valid })) as Published | undefined;
    if (v) {
      set(v.spec);
      agree(undefined);
      go("Studio", pick(v));
    }
  }
  async function activate(obs: boolean) {
    if (!live) return;
    const a = (await r.act(
      obs ? "observe" : "activate",
      obs ? { version: live, after, ttl, cooldown } : { version: live, cooldown, replace: null },
    )) as Act | undefined;
    if (a) go("Radar", { ...pick(live), activation: a.id });
  }
  function diagram(x: N): React.ReactNode {
    const pair = x.children || [],
      leaf = comparisons.includes(x.type);
    return (
      <div className="flow" key={x.id}>
        <button
          data-node={x.id}
          aria-pressed={x.id === node.id}
          className={"vertex " + (leaf ? "cmp" : x.kind ? "evt" : x.bars ? "window" : "group")}
          onClick={() => {
            select(x.id);
            show(true);
          }}
        >
          <em>
            {(x.kind || x.type).toUpperCase()}　{x.tf || pair[0]?.tf || ""}
          </em>
          <strong>
            {leaf
              ? label(pair[0]) + (x.op === "above" ? " > " : " < ") + label(pair[1])
              : x.kind
                ? x.direction
                : x.bars
                  ? "1…" + x.bars + " × " + draft.cadence
                  : x.id}
          </strong>
        </button>
        {!leaf && pair.length > 0 && <div className="edges">{pair.map(diagram)}</div>}
      </div>
    );
  }
  function branch(x: N, depth = 0): React.ReactNode {
    const c = comparisons.includes(x.type),
      pair = x.children || [],
      frame = pair.find((v) => v.tf)?.tf;
    return (
      <div key={x.id} className={depth ? "branch" : ""}>
        <button
          className={"block " + (c ? "compare" : x.bars ? "temporal" : "")}
          data-node={x.id}
          aria-pressed={node.id === x.id}
          onClick={() => {
            select(x.id);
            show(true);
          }}
        >
          <b>{x.type.toUpperCase()}</b>
          {x.kind ? (
            <span>
              {x.tf}　{x.kind}　{x.direction === "UP" ? "↗" : "↘"}　
              {x.kind === "CHOCH" ? "Δ " + x.cooldown + " bars" : ""}
            </span>
          ) : c ? (
            <span>
              {frame}　 {label(pair[0])}　{x.op === "above" ? ">" : "<"}　{label(pair[1])}
            </span>
          ) : (
            <span>{x.bars ? x.bars + " × " + draft.cadence : pair.length + " " + l("branches", "분기")}</span>
          )}
          <small className="push">{x.id}</small>
        </button>
        {!c && pair.map((v) => branch(v, depth + 1))}
      </div>
    );
  }
  const fields = node.children || [],
    frame = fields.find((v) => v.tf)?.tf || draft.cadence;
  function operand(j: number, op: N) {
    const children = fields.slice();
    children[j] = op;
    replace(node, { ...node, children });
  }
  const chartAsset = d.data.instruments.find((a) => a.symbol === draft.symbol)!;
  const lib = (
    <div className="stack">
      <label>
        {l("Block library", "블록 라이브러리")}
        <input placeholder={l("Search…", "검색…")} value={filter} onChange={(e) => find(e.target.value)} />
      </label>
      {cap.types
        .filter((t) => !scalar.includes(t) && t.includes(filter.toLowerCase()))
        .map((t) => (
          <button className="line" key={t} onClick={() => add(t)}>
            <Plus />
            {t.toUpperCase()}
            <small className="push">{comparisons.includes(t) ? l("Add", "추가") : l("Wrap", "감싸기")}</small>
          </button>
        ))}
      <small>OI / Funding · BLOCKED_RIGHTS</small>
    </div>
  );
  return (
    <main className="studio" data-unsaved={changed}>
      <aside className="pad stack">
        <h2>
          <Boxes /> Strategy DNA
        </h2>
        {registry && (
          <>
            <button
              className="soft"
              onClick={() => {
                edit(s.research.ict);
                select(s.research.ict.root.id);
                view("Tree");
              }}
            >
              ICT-MTF · 3.1
            </button>
            {!modern && (
              <button onClick={() => edit({ ...draft, schema_version: "3.1.0" })}>Upgrade draft → 3.1</button>
            )}
            <div className="draftbar stack">
              <div className="row wrap">
                <button disabled={busy} onClick={() => persist()}>
                  {l("Save draft", "초안 저장")}
                </button>
                <button disabled={busy} onClick={discard}>
                  {l("Discard", "폐기")}
                </button>
              </div>
              <small role="status">
                {busy
                  ? "…"
                  : issue
                    ? issue
                    : changed
                      ? "Unsaved"
                      : saved
                        ? "Saved · r" + saved.n
                        : "Local · session required"}
              </small>
              {saved && !changed && !saved.valid && <small>{saved.error}</small>}
              {issue && <button onClick={() => persist(true)}>Save as copy</button>}
              {r.vault && <Recovery vault={r.vault} base={p.version || ""} draft={draft} disabled={busy} issue={issue} recover={(spec) => {
                if (changed && !window.confirm("Replace unsaved edits with this separate draft?")) return;
                deferred.current = null;
                mark(undefined);
                fail("Recovered locally · review before saving");
                past([draft]);
                future([]);
                restore(spec);
                select(spec.root.id);
              }} />}
              <select
                aria-label="Restore draft"
                value={saved?.key || ""}
                disabled={busy || changed}
                onChange={(e) => {
                  const a = s.research.drafts.find((v) => v.key === e.target.value);
                  if (a) {
                    mark(a);
                    restore(a.spec);
                    past([]);
                    future([]);
                    select(a.spec.root.id);
                    fail("");
                  }
                }}
              >
                <option value="">Restore…</option>
                {[
                  ...s.research.drafts.filter((v) => v.base === (p.version || null) && v.key !== saved?.key),
                  ...(saved ? [saved] : []),
                ].map((v) => (
                  <option key={v.key} value={v.key}>
                    {v.spec.title} · r{v.n}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <label>
          {l("Title", "이름")}
          <input
            aria-label="Title"
            value={draft.title}
            onChange={(e) => edit({ ...draft, title: e.target.value })}
          />
        </label>
        <label>
          ID
          <input
            aria-label="Strategy ID"
            value={draft.strategy_id}
            onChange={(e) => edit({ ...draft, strategy_id: e.target.value })}
          />
        </label>
        <Option
          name={l("Instrument", "종목")}
          list={cryptoList}
          value={draft.symbol}
          change={(symbol) => edit({ ...draft, symbol })}
        />
        <Option
          name={l("Cadence", "평가 간격")}
          list={tf}
          value={draft.cadence}
          change={(cadence) => edit({ ...draft, cadence })}
        />
        <label>
          {l("Library", "전략 목록")}
          <select
            value={live?.hash || ""}
            onChange={(e) => {
              const v = s.library.find((v) => v.hash === e.target.value);
              go("Studio", v ? pick(v) : detached);
            }}
          >
            <option value="">{l("Draft", "초안")}</option>
            {s.library
              .filter((v) => v.spec.schema_version.startsWith("3."))
              .map((v) => (
                <option key={v.hash} value={v.hash}>
                  {v.spec.title} · {v.spec.symbol} · v{v.spec.version}
                </option>
              ))}
          </select>
        </label>
        {versions.map((v) => (
          <button key={v.hash} onClick={() => go("Studio", pick(v))}>
            {v.spec.title} · v{v.spec.version}
          </button>
        ))}
        <div className="wide">{lib}</div>
      </aside>
      <section className="dot">
        <div className="tools row wrap">
          <button
            aria-label="Undo"
            disabled={!back.length}
            onClick={() => {
              future([draft, ...front]);
              past(back.slice(0, -1));
              restore(back.at(-1)!);
            }}
          >
            <Undo2 />
          </button>
          <button
            aria-label="Redo"
            disabled={!front.length}
            onClick={() => {
              past([...back, draft]);
              future(front.slice(1));
              restore(front[0]);
            }}
          >
            <Redo2 />
          </button>
          <em>
            {live
              ? "v" + live.spec.version + " · " + l("Published", "저장됨")
              : valid
                ? l("Validated", "검증됨")
                : l("Draft", "초안")}
          </em>
          <small>{nodes.length}/64</small>
          <button aria-label="Zoom out" onClick={() => scale(Math.max(75, zoom - 10))}>
            −
          </button>
          {zoom}%
          <button aria-label="Zoom in" onClick={() => scale(Math.min(140, zoom + 10))}>
            ＋
          </button>
          <button className="cta push" disabled={!!r.pending} onClick={() => validate()}>
            {l("Validate", "검증")} v{next}
          </button>
          {valid && (
            <button className="cta" disabled={!!r.pending || changed || busy} onClick={publish}>
              {l("Publish", "버전 저장")} v{valid.spec.version}
            </button>
          )}
        </div>
        {problem && <p role="alert">{problem}</p>}
        <div className="row wrap pad">
          <button onClick={() => window.dispatchEvent(new CustomEvent("orbit-long", { detail: draft }))}>
            60k Studio ↗
          </button>
          {mode === "Graph" && (
            <button
              onClick={() => {
                const graph = document.querySelector<HTMLElement>(".tree.graph");
                const diagram = graph?.querySelector<HTMLElement>(".flow");
                if (graph && diagram)
                  scale(
                    Math.max(
                      25,
                      Math.min(
                        100,
                        Math.floor((zoom * (graph.clientWidth - 60)) / diagram.getBoundingClientRect().width),
                      ),
                    ),
                  );
              }}
            >
              Fit graph
            </button>
          )}
          {["Tree", "Graph", "Chart"].map((v) => (
            <button key={v} aria-pressed={mode === v} onClick={() => view(v)}>
              {v}
            </button>
          ))}
          <small>
            {nodes.length}/64 · {draft.schema_version}
          </small>
        </div>
        {mode === "Chart" ? (
          <div className="pad">
            {live ? (
              <LinkedChart d={d} />
            ) : (
              <p>{l("Publish to inspect immutable evidence", "발행 후 차트 근거를 확인하세요")}</p>
            )}
          </div>
        ) : (
          <div className={"tree " + (mode === "Graph" ? "graph" : "")} style={{ fontSize: zoom + "%" }}>
            {mode === "Graph" ? (
              <div style={{ zoom: zoom / 100, fontSize: 14 }}>{diagram(draft.root)}</div>
            ) : (
              branch(draft.root)
            )}
            <button hidden={mode === "Graph"} className="soft" onClick={() => add("compare")}>
              ＋ {l("Add condition", "조건 추가")}
            </button>
          </div>
        )}
        <details className="pad mobile">
          <summary>{l("Add block", "블록 추가")}</summary>
          {lib}
        </details>
        <details className="pad">
          <summary>JSON · {l("Review and import", "검토 및 가져오기")}</summary>
          <textarea aria-label="JSON" rows={7} value={json} onChange={(e) => code(e.target.value)} />
          <button
            onClick={() => save(draft.strategy_id, live?.spec || valid?.spec || { ...draft, version: next })}
          >
            {l("Export", "내보내기")}
          </button>
          <button
            onClick={() => {
              try {
                void validate(JSON.parse(json), true);
              } catch {
                warn("Invalid JSON");
              }
            }}
          >
            {l("Validate import", "가져오기 검증")}
          </button>
        </details>
        {live && (
          <section className="pad activate">
            <h2>
              {l("Local research", "로컬 연구")} · v{live.spec.version}
            </h2>
            <p>
              {l(
                "Only changes after this SIM close enter Attention. Replay is separate.",
                "이 합성 종가 이후의 변화만 주의 목록에 표시됩니다. 재생은 별도입니다.",
              )}
            </p>
            <div className="row wrap">
              <label>
                UTC
                <input
                  type="datetime-local"
                  aria-label="After"
                  step={unit(draft.cadence)}
                  value={iso(after)}
                  onChange={(e) => {
                    if (e.target.value) cutoff(epoch(e.target.value + "Z"));
                  }}
                />
              </label>
              <label>
                TTL
                <input type="number" min={1} max={96} value={ttl} onChange={(e) => expire(+e.target.value)} />
              </label>
              <label>
                {l("Cooldown", "대기 봉")}
                <input
                  type="number"
                  min={0}
                  max={96}
                  value={cooldown}
                  onChange={(e) => wait(+e.target.value)}
                />
              </label>
            </div>
            <div className="row wrap">
              <button className="cta" onClick={() => activate(true)}>
                {l("Activate observation", "관측 활성화")}
              </button>
              <button onClick={() => activate(false)}>{l("Activate replay", "재생 활성화")}</button>
              <button onClick={() => go("Lab")}>Lab ↗</button>
            </div>
          </section>
        )}
      </section>
      <aside
        className={"dock stack inspector" + (sheet ? " sheet" : "")}
        onKeyDown={(e) => {
          if (e.key === "Escape") show(false);
        }}
      >
        <button
          className="mobile"
          onClick={() => {
            show(false);
            document.querySelector<HTMLButtonElement>('[data-node="' + node.id + '"]')?.focus();
          }}
        >
          Close inspector
        </button>
        <em>
          {l("INSPECTOR", "노드 설정")} / {node.id}
        </em>
        <div className="row wrap">
          <button aria-label="Up" disabled={i <= 0} onClick={() => reorder(-1)}>
            <ArrowUp />
          </button>
          <button aria-label="Down" disabled={i < 0 || i >= siblings.length - 1} onClick={() => reorder(1)}>
            <ArrowDown />
          </button>
          <button
            aria-label="Duplicate"
            onClick={() => {
              const copy = fork(node);
              if (parent && groups.includes(parent.type))
                replace(parent, { ...parent, children: [...siblings, copy] });
              else replace(node, { type: "all", id: uid(), children: [node, copy] });
              select(copy.id);
            }}
          >
            <Copy />
          </button>
          <button
            aria-label="Delete"
            disabled={!parent || siblings.length < 2 || !groups.includes(parent.type)}
            onClick={() =>
              parent && replace(parent, { ...parent, children: siblings.filter((v) => v !== node) })
            }
          >
            <Trash2 />
          </button>
          {fields.length === 1 && (
            <button onClick={() => replace(node, fields[0])}>{l("Unwrap", "해제")}</button>
          )}
        </div>
        {node.kind ? (
          <>
            <Option
              name="Event"
              list={registry.structure}
              value={node.kind}
              change={(kind) => replace(node, { ...node, kind })}
            />
            <Option
              name="Timeframe"
              list={tf}
              value={node.tf!}
              change={(tf) => replace(node, { ...node, tf })}
            />
            <Option
              name="Direction"
              list={["UP", "DOWN"]}
              value={node.direction!}
              change={(direction) => replace(node, { ...node, direction })}
            />
            {Object.keys(registry.defaults).map((a) => (
              <label key={a}>
                {a} · {registry.bounds[a]?.join("–")}
                <input
                  type="number"
                  value={Number(node[a as keyof N])}
                  onChange={(e) => replace(node, editValue(node, a, +e.target.value))}
                />
              </label>
            ))}
            <small>min_gap · pivot → break / cooldown · CHOCH → CHOCH</small>
          </>
        ) : (
          <Option
            name={l("Block", "블록")}
            value={k}
            list={cmp ? comparisons : groups.includes(k) ? groups : k === "sequence" ? [k] : wrappers}
            change={(type) => {
              const n = { ...node, type };
              delete n.bars;
              if (type === "within") n.bars = 4;
              replace(node, n);
            }}
          />
        )}
        {node.bars !== undefined && (
          <label>
            {l("Closed bars", "확정 봉 수")}
            <input
              type="number"
              value={node.bars}
              onChange={(e) => replace(node, { ...node, bars: +e.target.value })}
            />
          </label>
        )}
        {cmp && (
          <>
            <Option
              name={l("Timeframe", "시간축")}
              value={frame}
              list={tf}
              change={(tf) =>
                replace(node, {
                  ...node,
                  children: fields.map((f) => (f.type === "literal" ? f : { ...f, tf })),
                })
              }
            />
            <Option
              name={l("Operator", "연산")}
              value={node.op!}
              list={cap.operators}
              change={(op) => replace(node, { ...node, op })}
            />
            {fields.map((x, j) => (
              <div key={x.id} className="line stack">
                <Option
                  name={(j ? "R" : "L") + " · ticks"}
                  value={x.type}
                  list={scalar}
                  change={(type) =>
                    operand(j, {
                      id: x.id,
                      type,
                      unit: "ticks",
                      ...(type === "literal"
                        ? { value: 1 }
                        : type === "field_ref"
                          ? { tf: frame, field: "close" }
                          : { tf: frame, indicator: "SMA_V1", period: 5 }),
                    })
                  }
                />
                {x.field && (
                  <Option
                    name={l("Field", "필드")}
                    list={cap.fields}
                    value={x.field}
                    change={(v) => operand(j, editValue(x, "field", v))}
                  />
                )}
                {x.indicator && (
                  <Option
                    name={l("Indicator", "지표")}
                    list={cap.indicators}
                    value={x.indicator}
                    change={(v) => operand(j, editValue(x, "indicator", v))}
                  />
                )}
                {!x.field && (
                  <label>
                    {x.indicator ? l("Period", "기간") : "Ticks"}
                    <input
                      aria-label={x.indicator ? "Period" : "Ticks"}
                      type="number"
                      value={x.period ?? x.value}
                      onChange={(e) =>
                        operand(j, editValue(x, x.indicator ? "period" : "value", +e.target.value))
                      }
                    />
                  </label>
                )}
                {x.indicator && (
                  <small>
                    {s.registry[x.indicator]?.warmup || l("Closed history required", "확정 이력 필요")}
                  </small>
                )}
              </div>
            ))}
          </>
        )}
        <p>
          {draft.symbol} · {frame} · SIM
        </p>
        <Trend
          large
          values={bars(chartAsset, p.t, frame)
            .slice(-64)
            .map((v) => v[4])}
        />
        {live && (
          <>
            <button
              className="soft"
              onClick={async () => {
                const result = (await r.act("replay", { version: live, until: p.t })) as
                  | { entry: Trace }
                  | undefined;
                trace(result?.entry);
              }}
            >
              {l("Preview trace", "판정 미리보기")}
            </button>
            <button onClick={() => go("Markets")}>{l("Open chart", "차트 열기")} ↗</button>
          </>
        )}
        {proof && <Proof trace={proof} d={d} />}
      </aside>
    </main>
  );
}
