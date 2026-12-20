import { Brief55 } from "./ResearchLens";
import { useState, useId, useEffect } from "react";
import {
  ArrowUpRight,
  AudioLines,
  ChartCandlestick,
  Radar as ScanRadar,
  Globe2,
  Star,
  Check,
  Layers,
} from "lucide-react";
import {
  bars,
  fmt,
  detached,
  epoch,
  stamp,
  save,
  tf,
  pick,
  type Desk,
  type Act,
  type EventRow,
  type Trace,
  type Profile as Twin,
} from "./model";
import { LinkedChart } from "./Runtime";
export function Orb() {
  const gradient = useId();
  return (
    <svg aria-hidden="true" className="orb" viewBox="-166 -130 332 260">
      <defs>
        <linearGradient id={gradient} x1="0" y1=".1" x2="1" y2=".7">
          {["#ffe4b0", "#70e4ba", "#073433", "#4effd7", "#195151"].map((c, i) => (
            <stop key={i} offset={i / 4} stopColor={c} />
          ))}
        </linearGradient>
      </defs>
      {Array.from({ length: 60 }, (_, i) => (
        <ellipse
          key={i}
          rx={105 - i * 0.62}
          ry={34 + i * 0.45}
          transform={"rotate(" + (i * 2.55 - 74) + ") translate(" + (18 + 24 * Math.sin(i / 11)) + ",0)"}
          stroke={"url(#" + gradient + ")"}
          strokeWidth={2.7}
          fill="#082120bf"
        />
      ))}
    </svg>
  );
}
export function Trend({
  values,
  large = false,
  reverse = false,
}: {
  values: number[];
  large?: boolean;
  reverse?: boolean;
}) {
  const lo = Math.min(...values),
    hi = Math.max(...values);
  if (!values.length) return <>—</>;
  const line = values
    .map((n, i) =>
      [
        ((i * 400) / Math.max(1, values.length - 1)).toFixed(2),
        ((reverse ? 1 : 97) + ((reverse ? 96 : -96) * (n - lo)) / (hi - lo || 1)).toFixed(2),
      ].join(","),
    )
    .join(" ");
  return (
    <svg
      className={large ? "trend" : "micro"}
      role="img"
      aria-label={fmt(lo) + " — " + fmt(hi)}
      viewBox="0 0 400 100"
      preserveAspectRatio="none"
    >
      <polygon points={"0,100 " + line + " 400,100"} fill="currentColor" opacity=".08" />
      <polyline
        stroke="currentColor"
        strokeWidth="1.6"
        vectorEffect="non-scaling-stroke"
        fill="none"
        points={line}
      />
    </svg>
  );
}
export function Universe({ d, full = false }: { d: Desk; full?: boolean }) {
  const { data, p, go, s, l } = d,
    watch = s.research.profile?.watchlist || [];
  const assets = (
    watch.length && !full ? watch.map((x) => data.instruments.find((a) => a.symbol === x)!) : data.instruments
  ).filter(Boolean);
  return (
    <>
      <div className="row">
        <h2>{!full && watch.length ? l("Watchlist", "관심 종목") : l("Universe", "전체 종목")}</h2>
        <small className="push">{l("Δ last bar", "직전 봉 대비")}</small>
      </div>
      {assets.slice(0, full ? 16 : 6).map((a) => {
        const rows = bars(a, p.t, p.tf),
          c = rows.at(-1)?.[4],
          prev = rows.at(-2)?.[4],
          delta = c && prev ? (c / prev - 1) * 100 : null;
        return (
          <button
            className="quote"
            key={a.symbol}
            onClick={() => go("Markets", a.symbol === p.symbol ? {} : { ...detached, symbol: a.symbol })}
          >
            <b>
              {a.symbol}
              <small>
                {a.currency} · {a.series["15m"] ? p.tf : "1d"}
              </small>
            </b>
            <Trend values={rows.slice(-40).map((v) => v[4])} />
            <span>{fmt(c ? c / 100 : null)}</span>
            <span className={delta == null ? "" : delta < 0 ? "neg" : "pos"}>{fmt(delta)}%</span>
          </button>
        );
      })}
    </>
  );
}
export function Proof({ d, trace }: { d: Desk; trace: Trace }) {
  const { l } = d;
  return (
    <div data-proof={trace.time}>
      <div className="row">
        <b>{trace.state}</b>
        <em>{trace.truth}</em>
      </div>
      <p>
        {trace.reason ? trace.reason + " · " : ""}
        {trace.time}
      </p>
      {trace.nodes?.map(
        ({ id, witness: w, state }) =>
          w && (
            <div className="line stack" key={id}>
              <strong>
                {id} · {state}
              </strong>
              <small>
                {stamp(w.start)} → {stamp(w.end)} UTC · {l("Current", "현재")} {w.current} · {w.count} matches
                · {w.missing} gaps
              </small>
              {[w.a, w.b || w.match].map(
                (ref, i) =>
                  ref && (
                    <button
                      key={i}
                      className="soft"
                      data-witness={ref.hash}
                      onClick={() => d.go("Markets", { t: ref.matched_at, tf: "15m", experiment: null })}
                    >
                      {ref.node} ↗ {stamp(ref.matched_at)} · {ref.hash.slice(0, 8)}
                    </button>
                  ),
              )}
            </div>
          ),
      )}
      {trace.trace.map((n) => (
        <div className="line" key={n.id}>
          <div className="row">
            <b>
              {n.interval} · {n.id}
            </b>
            <strong className="push">{n.state}</strong>
          </div>
          {n.actual ? (
            <p>
              {n.actual.left ?? n.actual.close} {n.expected} {n.actual.right ?? n.actual.average} {n.unit}
            </p>
          ) : (
            <p>{n.reason}</p>
          )}
          <small>
            {l("Available", "가용 시각")} · {n.available_at || "—"}
          </small>
        </div>
      ))}
      <details>
        <summary>{l("Technical evidence", "기술 근거")}</summary>
        <pre>{JSON.stringify(trace, null, 2)}</pre>
      </details>
    </div>
  );
}
function Change({ d, e, inbox }: { d: Desk; e: EventRow; inbox: boolean }) {
  const { s, r, l, go } = d,
    [entry, show] = useState<Trace>(),
    a = s.items.find((v) => v.id === e.activation);
  const action = (op: string) => r.act("inbox", { events: [e.id], op });
  async function inspect() {
    if (entry) {
      show(undefined);
      return;
    }
    show((await r.act("trace", { id: e.activation, t: epoch(e.time), revision: e.revision })) as Trace);
  }
  return (
    <div className="line" data-event={e.id}>
      <div className="row wrap">
        <b>{e.symbol}</b>
        <em>{e.state}</em>
        <small>
          v{e.version} · {stamp(epoch(e.time))}
        </small>
      </div>
      <p>
        {e.strategy} · {e.previous} → {e.state} {e.whyNow}{" "}
      </p>
      <div className="row wrap">
        <button className="soft" onClick={inspect}>
          {l("Evidence", "근거")}
        </button>
        {a && (
          <button
            onClick={() =>
              go("Markets", {
                ...pick(a.version),
                activation: a.id,
                episode: e.episode,
                t: epoch(e.time),
              })
            }
          >
            <ChartCandlestick />
            {l("Chart", "차트")}
          </button>
        )}
        {inbox && (
          <>
            <button
              aria-label="Pin"
              aria-pressed={!!e.pinned}
              onClick={() => action(e.pinned ? "unpin" : "pin")}
            >
              <Star />
            </button>
            <button onClick={() => action("snooze")}>1h</button>
            <button
              aria-label={e.read ? "Mark unread" : "Acknowledge"}
              onClick={() => action(e.read ? "unread" : "ack")}
            >
              <Check />
            </button>
          </>
        )}
      </div>
      {entry && (
        <Proof
          d={
            a
              ? {
                  ...d,
                  go: (view, next) =>
                    go(view, { ...pick(a.version), activation: a.id, episode: e.episode, ...next }),
                }
              : d
          }
          trace={entry}
        />
      )}
    </div>
  );
}
function priority(d: Desk) {
  const w = d.s.research.profile?.watchlist || [];
  return d.s.attention
    .filter((e) => epoch(e.time) <= d.p.t)
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) || Number(w.includes(b.symbol)) - Number(w.includes(a.symbol)),
    );
}
export function Home({ d }: { d: Desk }) {
  const { s, data, p, l, go } = d,
    profile = s.research.profile,
    a = s.items.filter((x) => x.enabled && (!x.cursor || x.cursor <= p.t)),
    attention = priority(d),
    first = attention[0],
    active = s.items.find((v) => v.id === first?.activation) || a[0],
    items = data.events
      .filter((e) => epoch(e.available) <= p.t)
      .sort((a, b) => epoch(b.available) - epoch(a.available));
  return (
    <main className="home">
      <div className="stack">
        <section className="box">
          <div className="row">
            <em>
              <ScanRadar /> {l("ATTENTION", "주의 항목")}　/　
              {p.t === d.end ? s.attentionCount : attention.length}
            </em>
            <button className="push" onClick={() => go("Profile")}>
              {profile?.method || l("Set profile", "프로필 설정")} <ArrowUpRight />
            </button>
          </div>
          <h1>
            {first
              ? first.symbol + " · " + first.state
              : profile?.goal || l("Your research desk", "나의 연구 데스크")}
          </h1>
          <p>
            {a.length} {l("active", "활성 전략")}　/　{s.research.experiments.length}{" "}
            {l("experiments", "실험")}　/　{s.research.notes.length} {l("notes", "기록")}
          </p>
          {profile && (
            <div className="row wrap">
              <small>
                {profile.method} / {profile.tf} · {l("Research list", "관찰 목록")}
              </small>
              {profile.watchlist.map((symbol) => (
                <button key={symbol} onClick={() => go("Markets", { ...detached, symbol })}>
                  {symbol} ↗
                </button>
              ))}
            </div>
          )}
          <Brief55 d={d}/>
          <a className="launch54" href="?mode=fixture&research=4">
            <small>{l("MY STRATEGIES","내 전략")} / SIM</small>
            <strong>{l("Formula Studio","수식 스튜디오")} ↗</strong>
            <span>{l("Build a rule or resume a replay","새 조건 작성 또는 연구 이어보기")}</span>
          </a>
          <button className="long53" onClick={() => window.dispatchEvent(new CustomEvent("orbit-long"))}>
            <em>STRATEGY RESEARCH　/　3.2</em>
            <strong>{l("Explore 625 days", "625일 탐색")} ↗</strong>
            <small>60,000 × 15m　·　BTC / ETH / SOL　·　SIM</small>
          </button>
          {!first && (
            <p>
              {l(
                "No new observations. Historical replays stay in the audit timeline.",
                "새 관측이 없습니다. 과거 재생은 감사 이력에서 확인하세요.",
              )}
            </p>
          )}
          <div className="row wrap">
            <button className="cta" onClick={() => go(a.length ? "Radar" : "Studio")}>
              {a.length ? l("Review Radar", "레이더 검토") : l("Build a strategy", "전략 만들기")}{" "}
              <ArrowUpRight />
            </button>
            {!profile && <button onClick={() => go("Profile")}>{l("Personalize", "개인화")}</button>}
          </div>
          {attention.slice(0, 3).map((e) => (
            <Change key={e.id} d={d} e={e} inbox />
          ))}
        </section>
        <section className="box">
          <div className="row">
            <Layers />
            <h2>{l("Research log", "연구 일지")}</h2>
            <button className="push" onClick={() => go("Memory")}>
              {l("Memory", "기록")} ↗
            </button>
          </div>
          {s.items.length ? (
            s.items
              .filter((x) => !x.cursor || x.cursor <= p.t)
              .slice(0, 4)
              .map((x) => (
                <button
                  className="line row"
                  key={x.id}
                  onClick={() => go("Radar", { ...pick(x.version), activation: x.id })}
                >
                  <b>{x.symbol}</b>
                  {x.strategy}
                  <small className="push">
                    {x.lifecycle} · {x.state}
                  </small>
                </button>
              ))
          ) : (
            <p>{l("No activated versions", "활성화된 버전이 없습니다.")}</p>
          )}
          <small>
            {l("Synthetic clock", "합성 시계")} · {stamp(p.t)} UTC
          </small>
          {p.revision ? (
            <p>
              {l(
                "Original snapshot preview hidden · see revision on chart",
                "정정 자료는 시장 차트에서 확인하세요.",
              )}
            </p>
          ) : (
            <Trend
              large
              values={bars(d.asset, p.t, p.tf)
                .slice(-90)
                .map((v) => v[4])}
            />
          )}
          <button onClick={() => go("Markets")}>
            {p.symbol} · {p.tf} ↗
          </button>
        </section>
      </div>
      <section className="box">
        <Universe d={d} />
        <br />
        <h2>
          <Globe2 /> {l("World scenarios", "세계 시나리오")}
        </h2>
        {items.slice(0, 4).map((e) => (
          <button className="line row" key={e.id} onClick={() => go("World", { event: e.id })}>
            <span>
              {e.title}
              <small>
                {e.region} · {e.available.slice(5, 10)}
              </small>
            </span>
            <ArrowUpRight className="push" />
          </button>
        ))}
      </section>
      <section className="box cop">
        <button className="row line" onClick={() => go("Portfolio")}>
          Portfolio X-Ray ↗　{s.research.portfolios?.[0]?.name || l("Add holdings", "보유 자산 입력")}
        </button>
        <em>
          <AudioLines /> GLOBAL COPILOT
        </em>
        <Orb />
        <h2>{l("What changed?", "무엇이 바뀌었나요?")}</h2>
        <p>{l("Evidence summary · no model", "근거 요약 · 모델 미연결")}</p>
        {active ? (
          <>
            <h2>
              {active.strategy} · v{active.version.spec.version}
            </h2>
            <p>{active.latest?.reason || active.lifecycle}</p>
            <button
              className="cta"
              onClick={() =>
                go("Copilot", {
                  ...pick(active.version),
                  activation: active.id,
                  t: first ? epoch(first.time) : active.cursor || p.t,
                })
              }
            >
              {l("Explain selection", "선택 근거 설명")} ↗
            </button>
          </>
        ) : (
          <p>
            {l(
              "Select a saved version to inspect its conditions and data gaps.",
              "저장된 버전을 선택해 조건과 데이터 결손을 확인하세요.",
            )}
          </p>
        )}
        <div className="line">{profile?.risk || l("Risk policy unset", "위험 정책 미설정")}</div>
        <div className="line">
          SIM · {l("Synthetic only", "합성 전용")}
          <small>BLOCKED_RIGHTS</small>
        </div>
        <button onClick={() => go("Portfolio")}>{l("Demo exposure", "예시 익스포저")} ↗</button>
      </section>
    </main>
  );
}
export function Profile({ d }: { d: Desk }) {
  const { s, l, r, go, data } = d,
    [v, set] = useState<Twin>(
      s.research.profile || { goal: "", method: "", tf: "4h", risk: "", watchlist: [], notes: "" },
    );
  async function update(profile: Twin | null) {
    if (await r.act("profile", { profile }))
      go("Home", profile ? { ...detached, symbol: profile.watchlist[0] || "BTCUSDT", tf: profile.tf } : {});
  }
  return (
    <main className="box centered stack">
      <em>ORBIT / {l("Personal profile", "개인 설정")}</em>
      <h1>{l("Research preferences", "연구 환경 설정")}</h1>
      {(["goal", "method", "risk", "notes"] as const).map((k, i) => (
        <label key={k}>
          {l(k, ["목표", "분석 방법", "위험 정책", "메모"][i])}
          <input value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />
        </label>
      ))}
      <div className="row wrap">
        {tf.map((t) => (
          <button key={t} aria-pressed={v.tf === t} onClick={() => set({ ...v, tf: t })}>
            {t}
          </button>
        ))}
      </div>
      <p>{l("Watchlist · interests only", "관심 종목 · 보유 정보와 별개")}</p>
      <div className="row wrap">
        {data.instruments.map(({ symbol: x }) => (
          <button
            key={x}
            aria-pressed={v.watchlist.includes(x)}
            onClick={() =>
              set({
                ...v,
                watchlist: v.watchlist.includes(x) ? v.watchlist.filter((a) => x !== a) : [...v.watchlist, x],
              })
            }
          >
            {x}
          </button>
        ))}
      </div>
      <p>
        {l(
          "Explicit local save only. No external analytics.",
          "명시적으로 저장한 설정만 로컬에 보관합니다. 외부 분석 전송 없음.",
        )}
      </p>
      <div className="row wrap">
        <button className="cta" onClick={() => update(v)}>
          {l("Save profile", "프로필 저장")}
        </button>
        <button onClick={() => save("profile", v)}>JSON</button>
        <button onClick={() => update(null)}>{l("Delete profile", "프로필 삭제")}</button>
      </div>
    </main>
  );
}
function Instance({ d, a }: { d: Desk; a: Act }) {
  const { r, go, l, p } = d,
    [show, open] = useState(false);
  return (
    <div className="line" data-activation={a.id}>
      <div className="matrix">
        <button aria-pressed={p.activation === a.id} onClick={() => go("Studio", pick(a.version))}>
          <b>{a.symbol}</b> v{a.version.spec.version}
        </button>
        <span>
          {a.strategy}
          <small>{a.policy}</small>
        </span>
        <em>{a.lifecycle === "ACTIVE" ? a.state : a.lifecycle}</em>
        <span>
          {a.latest ? a.latest.matched + " / " + a.latest.required + " · ? " + a.latest.unknown : "—"}
        </span>
        <small>{a.cursor ? stamp(a.cursor) : "—"}</small>
      </div>
      <div className="row wrap">
        {a.latest && (
          <>
            <button className="soft" onClick={() => open(!show)}>
              {l("Evidence", "근거")}
            </button>
            <button onClick={() => go("Markets", { ...pick(a.version), activation: a.id, t: a.cursor! })}>
              {l("Chart", "차트")} ↗
            </button>
          </>
        )}
        {(a.lifecycle === "ARCHIVED" ? ["restart"] : [a.enabled ? "pause" : "resume", "archive"]).map(
          (op) => (
            <button key={op} onClick={() => r.act("lifecycle", { id: a.id, generation: a.generation, op })}>
              {l(
                op,
                (
                  { pause: "중지", resume: "재개", archive: "보관", restart: "새로 시작" } as Record<
                    string,
                    string
                  >
                )[op],
              )}
            </button>
          ),
        )}
      </div>
      {show && a.latest && <Proof trace={a.latest} d={d} />}
    </div>
  );
}
export function Radar({ d }: { d: Desk }) {
  const { s, r, l, p, go } = d,
    [tab, select] = useState(0),
    [q, filter] = useState(""),
    [sort, toggle] = useState(false);
  const items = s.items
    .filter((v) => (v.state + v.symbol + v.strategy + v.lifecycle).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) =>
      sort ? a.symbol.localeCompare(b.symbol) : Number(b.id === p.activation) - Number(a.id === p.activation),
    );
  type Page = { items: EventRow[]; next: string | null; count: number; snapshot: string };
  const [read, seen] = useState("unread"),
    [importance, rank] = useState(""),
    [cursors, move] = useState<(string | null)[]>([null]),
    [page, load] = useState<Page>(),
    [failure, fail] = useState("");
  const query = r.query,
    until = p.t,
    cursor = cursors.at(-1) ?? null;
  useEffect(() => {
    if (tab) return;
    const controller = new AbortController();
    void query(
      "attentionPage",
      { cursor, limit: 20, filters: { until, read, ...(importance ? { importance } : {}) } },
      controller.signal,
    )
      .then((v) => {
        load(v);
        fail("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [query, until, read, importance, cursor, tab, s]);
  async function exportQueue() {
    if (!page) return;
    const items = [...page.items];
    let next = page.next;
    try {
      while (next) {
        const v: Page = await query("attentionPage", {
          cursor: next,
          limit: 100,
          filters: { until, read, ...(importance ? { importance } : {}) },
        });
        items.push(...v.items);
        next = v.next;
      }
      if (items.length === page.count) save("attention", { until, read, importance, items });
    } catch {
      fail("Snapshot expired");
    }
  }
  const queue = page?.items || [];
  const rows =
    tab === 0
      ? queue
      : s.events.filter((v) => epoch(v.time) <= p.t && (tab === 2 || v.run_mode === "REPLAY"));
  const focus = items.find((x) => x.latest && x.cursor && x.cursor <= p.t);
  const track = focus && d.data.instruments.find((x) => x.symbol === focus.symbol);
  const series =
    track && focus ? bars(track, focus.cursor!, focus.version.spec.cadence || "15m").slice(-96) : [];
  return (
    <main className="split">
      <section className="pad">
        <div className="row wrap">
          <h2>Setup Radar</h2>
          <input
            aria-label="Filter"
            placeholder={l("Find strategy", "전략 검색")}
            value={q}
            onChange={(e) => filter(e.target.value)}
          />
          <button onClick={() => go("Studio")}>＋ Studio</button>
        </div>
        <div className="row line wrap">
          <button
            className="cta"
            onClick={() => r.act("scanMode", { bars: 1440, until: p.t, policy: "LOCAL_OBSERVATION" })}
          >
            {l("Scan observations", "관측 평가")}
          </button>
          <button onClick={() => r.act("scanMode", { bars: 1440, until: p.t, policy: "REPLAY" })}>
            {l("Run replay", "과거 재생")}
          </button>
          <small>SIM · {stamp(p.t)} UTC</small>
        </div>
        <div className="matrix">
          <button onClick={() => toggle(!sort)}>{l("Symbol", "종목")} ↕</button>
          <small>{l("Strategy", "전략")}</small>
          <small>{l("State", "상태")}</small>
          <small>{l("Matched / required", "충족 / 필수")}</small>
          <small>UTC</small>
        </div>
        {items.map((a) => (
          <Instance key={a.id} d={d} a={a} />
        ))}
        {!items.length && (
          <p>{l("Activate a published version in Studio.", "스튜디오에서 저장한 버전을 활성화하세요.")}</p>
        )}
        {focus?.latest && (
          <div className="line">
            <div className="row wrap">
              <h2>
                {focus.symbol} · {focus.strategy}
              </h2>
              <small className="push">
                SIM · {focus.version.spec.cadence || "15m"} · {focus.latest.time}
              </small>
            </div>
            <div className="row wrap">
              <em>
                {l("Last close", "마지막 종가")} {fmt(series.at(-1)?.[4] ? series.at(-1)![4] / 100 : null)}
              </em>
              <small>
                {series.length} {l("closed candles", "확정 봉")}
              </small>
            </div>
            {focus.version.spec.schema_version === "3.1.0" ? (
              <LinkedChart
                d={{
                  ...d,
                  p: { ...p, ...pick(focus.version), t: focus.cursor! },
                  version: focus.version,
                }}
              />
            ) : (
              <Trend large values={series.map((b) => b[4])} />
            )}
            <div className="row wrap">
              {focus.latest.trace.map((n) => (
                <button
                  className="soft"
                  key={n.id}
                  onClick={() =>
                    go("Markets", {
                      ...pick(focus.version),
                      activation: focus.id,
                      t: focus.cursor!,
                      tf: n.interval,
                    })
                  }
                >
                  {n.interval} · {n.id} <strong>{n.state}</strong> ↗
                </button>
              ))}
            </div>
          </div>
        )}
        <details>
          <summary>{l("Recent runs", "최근 실행")}</summary>
          <pre>{JSON.stringify(s.recent_runs, null, 2)}</pre>
        </details>
      </section>
      <section className="dock">
        <div className="row wrap">
          {[
            l("Attention", "주의") + " " + (p.t === d.end ? s.attentionCount : queue.length),
            l("Replay", "재생"),
            l("Audit", "감사"),
          ].map((v, i) => (
            <button key={i} aria-pressed={tab === i} onClick={() => select(i)}>
              {v}
            </button>
          ))}
        </div>
        {tab === 0 && (
          <div className="row line wrap">
            <select
              aria-label="Read state"
              value={read}
              onChange={(e) => {
                move([null]);
                seen(e.target.value);
              }}
            >
              {["unread", "read", "all"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select
              aria-label="Priority"
              value={importance}
              onChange={(e) => {
                move([null]);
                rank(e.target.value);
              }}
            >
              <option value="">Priority</option>
              {["pinned", "gap", "confirmed", "change"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <button disabled={!cursor} onClick={() => move(cursors.slice(0, -1))}>
              ←
            </button>
            <small>
              {cursors.length} / {Math.max(1, Math.ceil((page?.count || 0) / 20))}
            </small>
            <button disabled={!page?.next} onClick={() => move([...cursors, page!.next])}>
              →
            </button>
            <button disabled={!!cursor || !page?.count} onClick={exportQueue}>
              Export {page?.count}
            </button>
            {failure && <p role="alert">{failure}</p>}
          </div>
        )}
        {tab === 0 && rows.length > 0 && (
          <button onClick={() => r.act("inbox", { op: "ack", events: rows.slice(0, 10).map((v) => v.id) })}>
            {l("Acknowledge first", "일괄 읽음")} {Math.min(rows.length, 10)}
          </button>
        )}
        {!rows.length && <p>{l("No matching observations", "해당 관측이 없습니다.")}</p>}
        {rows.map((e) => (
          <Change key={e.id} e={e} d={d} inbox={!tab} />
        ))}
        {tab > 0 && (
          <div className="row">
            <button onClick={() => r.act("list")}>{l("Latest", "최신")}</button>
            {s.next && (
              <button onClick={() => r.act("list", { before: s.next })}>{l("Older", "이전")}</button>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
