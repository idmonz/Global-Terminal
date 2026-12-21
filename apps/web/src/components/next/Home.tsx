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
  unit,
  pick,
  type Desk,
  type Act,
  type EventRow,
  type Trace,
  type Profile as Twin,
} from "./model";
import { LinkedChart } from "./Runtime";
import { sparkWindow } from "./visual-series";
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
  description,
  gapSeconds,
  times,
}: {
  values: number[];
  large?: boolean;
  reverse?: boolean;
  description?: string;
  gapSeconds?: number;
  times?: number[];
}) {
  if (!values.length) return <span aria-label="No observations">—</span>;
  const points = values.map((c, i) => ({ t: times?.[i] ?? i, c }));
  const window = sparkWindow(points, gapSeconds ?? 1, 400, 100, reverse);
  if (!window.count) return <span aria-label="No valid observations">—</span>;
  return (
    <svg
      className={large ? "trend" : "micro"}
      role="img"
      aria-label={description || fmt(window.min) + " — " + fmt(window.max)}
      viewBox="0 0 400 100"
      preserveAspectRatio="none"
    >
      {description && <title>{description}</title>}
      <path d={window.path} stroke="currentColor" strokeWidth="1.6"
        vectorEffect="non-scaling-stroke" fill="none" />
    </svg>
  );
}
export function Universe({ d, full = false }: { d: Desk; full?: boolean }) {
  const { data, p, go, s, l } = d,
    watch = s.research.profile?.watchlist || [];
  const watched = watch.length && !full ? watch.flatMap((x) => data.instruments.filter(a => a.symbol === x)) : [];
  const assets = [...watched, ...data.instruments.filter(a => !watched.some(w => w.symbol === a.symbol))];
  return (
    <>
      <div className="row">
        <h2>{!full && watch.length ? l("Watchlist & markets", "관심 종목과 시장") : l("Universe", "전체 종목")}</h2>
        <small className="push">{l("Δ last completed bar", "직전 확정 봉 대비")}</small>
      </div>
      <small className="quote-caption">{l("Up to 40 bars · independent scales · SIM", "최대 40개 봉 · 종목별 독립 눈금 · 모의 데이터")}
        {p.revision && " · " + l("Original snapshot", "정정 전 원본")}</small>
      <div className="universe-quotes">
      {assets.slice(0, full ? 16 : 6).map((a) => {
        const frame = a.series["15m"] ? p.tf : "1d",
          rows = bars(a, p.t, p.tf),
          seg = rows.slice(-40),
          c = rows.at(-1)?.[4],
          prev = rows.at(-2)?.[4],
          period = unit(frame),
          consecutive = rows.length > 1 && rows.at(-1)![0] - rows.at(-2)![0] === period,
          delta = consecutive && c != null && prev != null && prev !== 0 ? (c / prev - 1) * 100 : null,
          desc = seg.length
            ? a.symbol + " · " + a.currency + " · " + frame + " · " + seg.length + " bars · " +
              stamp(seg[0][0]) + " – " + stamp(seg.at(-1)![0]) + " UTC · SIM · own scale"
            : a.symbol + " · " + l("No observations", "관측 데이터 없음");
        return (
          <button
            className="quote"
            key={a.symbol}
            onClick={() => go("Markets", a.symbol === p.symbol ? {} : { ...detached, symbol: a.symbol })}
          >
            <b>
              {a.symbol}{!full && watch.includes(a.symbol) && <span className="home57-watched" title={l("Watchlist", "관심 종목")} aria-label={l("Watchlist", "관심 종목")}><Star /></span>}
              <small>
                {a.currency} · {a.series["15m"] ? p.tf : "1d"}
              </small>
            </b>
            <Trend values={seg.map((v) => v[4] / 100)} times={seg.map((v) => v[0])}
              gapSeconds={period} description={desc} />
            <span title={seg.length ? stamp(seg.at(-1)![0]) + " UTC · SIM" : desc}>{fmt(c == null ? null : c / 100)}</span>
            <span className={delta == null ? "" : delta < 0 ? "neg" : "pos"}>{delta == null ? "—" : (delta > 0 ? "+" : "") + fmt(delta) + "%"}</span>
          </button>
        );
      })}
      </div>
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
type HomeDensity = "auto" | "compact" | "comfortable";
function readHomeDensity(): HomeDensity {
  if (typeof window === "undefined") return "auto";
  try {
    const value = sessionStorage.getItem("orbit.home.density");
    return value === "compact" || value === "comfortable" ? value : "auto";
  } catch { return "auto"; }
}
export function Home({ d }: { d: Desk }) {
  const [density, setDensity] = useState<HomeDensity>(readHomeDensity);
  const { s, data, p, l, go } = d,
    profile = s.research.profile,
    a = s.items.filter((x) => x.enabled && (!x.cursor || x.cursor <= p.t)),
    attention = priority(d),
    first = attention[0],
    active = s.items.find((v) => v.id === first?.activation) || a[0],
    items = data.events
      .filter((e) => epoch(e.available) <= p.t)
      .sort((a, b) => epoch(b.available) - epoch(a.available)),
    previewFrame = d.asset.series["15m"] ? p.tf : "1d",
    pricePreview = p.revision ? [] : bars(d.asset, p.t, previewFrame).slice(-90),
    previewCloses = pricePreview.map(v => v[4] / 100);
  return (
    <main className="home home56 home57" data-density={density}>
        <section className="box home56-primary">
          <div className="row home56-top">
            <em>
              <ScanRadar /> {l("Attention", "확인할 신호")} /
              {p.t === d.end ? s.attentionCount : attention.length}
            </em>
            <div className="row home57-top-actions">
              <select aria-label={l("Content density", "정보 밀도")} value={density} onChange={(e) => {
                const value = e.target.value as HomeDensity;
                setDensity(value);
                try { sessionStorage.setItem("orbit.home.density", value); } catch {}
              }} title={l("Content density", "정보 밀도")}>
                <option value="auto">{l("Auto density", "자동 밀도")}</option>
                <option value="compact">{l("Compact", "간결하게")}</option>
                <option value="comfortable">{l("Comfortable", "여유롭게")}</option>
              </select>
              <button onClick={() => go("Profile")}>
                {profile?.method || l("Set profile", "프로필 설정")} <ArrowUpRight />
              </button>
            </div>
          </div>
          <div className="home57-primary-body">
          <div className="home57-intro">
          <div className="home56-hero">
            <div>
              <small className="home56-brand">ORBIT · {l("Personal intelligence", "개인 투자 연구")}</small>
              <h1>
            {first
              ? first.symbol + " · " + first.state
              : profile?.goal || l("Your research desk", "나의 연구 데스크")}
              </h1>
            </div>
            <Orb />
          </div>
          <div className="home56-metrics">
            <div><b>{a.length}</b><small>{l("Active strategies", "활성 전략")}</small></div>
            <div><b>{s.research.experiments.length}</b><small>{l("Experiments", "실험")}</small></div>
            <div><b>{s.research.notes.length}</b><small>{l("Notes", "연구 기록")}</small></div>
          </div>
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
          </div>
          <div className="home57-actions">
          <div className="home56-launches">
            <a className="launch54 home56-launch" href="?mode=fixture&research=4">
              <small>{l("Design a strategy", "전략 설계")}</small>
              <strong>{l("Formula Studio","수식 스튜디오")} <ArrowUpRight /></strong>
              <span>{l("Build rules or resume a study","조건을 만들거나 연구를 이어가세요.")}</span>
            </a>
            <button className="long53 home56-launch" onClick={() => window.dispatchEvent(new CustomEvent("orbit-long"))}>
              <small>{l("Historical research", "과거 데이터 연구")}</small>
              <strong>{l("Explore 625 days", "625일 탐색")} <ArrowUpRight /></strong>
              <span>60,000 × 15m · BTC / ETH / SOL · SIM</span>
            </button>
          </div>
          <div className="home57-footer">
          {!first && (
            <p className="home57-quiet">
              {l(
                "No new signals · past replays in Memory.",
                "새 신호 없음 · 지난 연구는 기록에서 확인",
              )}
            </p>
          )}
          <div className="row wrap">
            <button className="cta" onClick={() => go(a.length ? "Radar" : "Studio")}>
              {a.length ? l("Review Radar", "레이더 검토") : l("Build a strategy", "전략 만들기")}{" "}
              <ArrowUpRight />
            </button>
            {!profile && <button onClick={() => go("Profile")}>{l("Personalize", "연구 환경 설정")}</button>}
          </div>
          </div>
          </div>
          </div>
          {attention.slice(0, 3).map((e) => (
            <Change key={e.id} d={d} e={e} inbox />
          ))}
        </section>
      <section className="box home56-market">
        <Universe d={d} />
      </section>
      <section className="box cop home56-cop">
        <em>
          <AudioLines /> GLOBAL COPILOT
        </em>
        <h2 className="home57-cop-title">{l("What changed?", "무엇이 달라졌나요?")}</h2>
        <p>{l("Evidence summary · AI model not connected", "연구 근거 요약 · AI 모델 미연결")}</p>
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
              {l("Explain selection", "선택 근거 설명")} <ArrowUpRight />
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
        <div className="line">{profile?.risk || l("Risk policy unset", "위험 기준 미설정")}</div>
        <div className="line">
          SIM · {l("Synthetic only", "모의 데이터")}
          <small>{l("Live data awaiting approval", "실시간 데이터 연결 승인 대기")}</small>
        </div>
        <button className="row line home57-cop-link" onClick={() => go("Copilot")}>
          <span>{l("Open Copilot", "코파일럿 열기")}</span><ArrowUpRight className="push" />
        </button>
        <button className="row line home56-portfolio" onClick={() => go("Portfolio")}>
          <span><b>Portfolio X-Ray</b><small>{s.research.portfolios?.[0]?.name || l("Add holdings", "보유 자산 입력")}</small></span>
          <ArrowUpRight className="push" />
        </button>
      </section>
      <section className="box home56-related">
        <div className="home57-connection-group">
          <h2>{l("Connected intelligence", "연결 정보")}</h2>
          <Brief55 d={d} heading={false} />
        </div>
        <div className="home57-world-group">
        <h2>
          <Globe2 /> {l("World scenarios", "세계 시나리오")}
        </h2>
        {items.slice(0, 12).map((e, index) => (
          <button className={"line row" + (index >= 8 ? " home57-world-extra-xl" : index >= 6 ? " home57-world-extra-lg" : index >= 4 ? " home57-world-extra" : "")} key={e.id} onClick={() => go("World", { event: e.id })}>
            <span>
              {e.title}
              <small>
                {e.region} · {e.available.slice(5, 10)}
              </small>
            </span>
            <ArrowUpRight className="push" />
          </button>
        ))}
        {!items.length && <p>{l("No scenarios at this time", "해당 시점의 시나리오 없음")}</p>}
        <button className="home57-world-link" onClick={() => go("World")}>{l("Open World", "세계 지도 열기")} <ArrowUpRight /></button>
        </div>
      </section>
        <section className="box home56-log">
          <div className="row">
            <Layers />
            <h2>{l("Research log", "연구 일지")}</h2>
            <button className="push" onClick={() => go("Memory")}>
              {l("Memory", "기록")} <ArrowUpRight />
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
            {l("Research time (SIM)", "모의 연구 기준 시각")} · {stamp(p.t)} UTC
          </small>
          <div className="home57-preview">
            <div className="row home57-preview-title">
              <b>{l("Selected market", "선택 시장")} · {p.symbol}</b>
              <small className="push">{previewFrame} · {d.asset.currency} · SIM</small>
            </div>
            {p.revision ? (
              <p>{l("Original snapshot preview hidden · see revision on chart", "정정 자료는 시장 차트에서 확인하세요.")}</p>
            ) : pricePreview.length ? (
              <>
                <div className="home57-preview-metrics">
                  <div><small>{l("Last close", "최근 종가")}</small><strong>{fmt(pricePreview.at(-1)![4] / 100)}</strong></div>
                  <div><small>{l("Close range", "종가 범위")}</small><b>{fmt(Math.min(...previewCloses))} – {fmt(Math.max(...previewCloses))}</b></div>
                </div>
                <Trend large description={p.symbol + " · " + previewFrame + " · " + d.asset.currency + " · " + l("Last completed bars, individual scale (SIM)", "최근 확정 봉, 독립 눈금 (모의)")}
                  values={previewCloses} times={pricePreview.map(v => v[0])} gapSeconds={unit(previewFrame)} />
                <small className="home57-preview-asof">{pricePreview.length} {l("bars", "봉")} · {stamp(pricePreview.at(-1)![0])} UTC · {l("Independent scale", "독립 눈금")}</small>
              </>
            ) : <p>{l("No observations", "관측 데이터 없음")}</p>}
          </div>
          <button className="home57-chart-link" onClick={() => go("Markets")}>
            {l("Open market chart", "시장 차트 열기")} <ArrowUpRight />
          </button>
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
          <div className="radar56-empty">
            <ScanRadar aria-hidden="true" />
            <h2>{l("No active strategies", "활성 전략이 없습니다")}</h2>
            <p>{l("Activate a published version in Studio.", "스튜디오에서 저장한 버전을 활성화하면 이곳에서 신호를 확인할 수 있습니다.")}</p>
            <button className="cta" onClick={() => go("Studio")}>{l("Open Studio", "스튜디오 열기")} <ArrowUpRight /></button>
          </div>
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
        {!rows.length && <p role="status">{l("No matching observations", "조건에 맞는 관측 기록이 없습니다.")}</p>}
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
