"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowUpRight,
  Bell,
  Bookmark,
  ChartCandlestick,
  ChevronRight,
  CircleUserRound,
  Command,
  Earth,
  FileText,
  Globe2,
  House,
  Layers3,
  LayoutGrid,
  ListFilter,
  Menu,
  Moon,
  Newspaper,
  PanelLeft,
  Search,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { canonicalAssetHref } from "@/lib/product-routes";
import {
  atTime,
  atBar,
  eligible,
  rankEvidence,
  type WorkspaceContext,
  defaults,
  intervals,
  markets,
  methods,
  prioritize,
  type DeskData,
  type Evidence,
  type Instrument,
  type Profile,
} from "@/lib/personal";
import { useProfile } from "./useProfile";
import { Spark, price, pct } from "./PriceChart";
import { Facts, FlatMap, World } from "./World";
import { MarketPanel, EvidenceRows } from "./MarketPanel";
import "./personal.css";
import "./orbit.css";
import { Radar as RadarIcon } from "lucide-react";
import { Briefing, Radar, ResearchTrace, useLinked } from "./Radar";
import { useRadar, link } from "./useRadar";
import "./radar.css";
import { RuleStudio } from "./RuleStudio";
import { Studio } from "./Studio";
const pages: Record<string, string> = {
  home: "Your market briefing",
  radar: "Setup Radar",
  asset: "Market workspace",
  "war-room-map": "World intelligence",
  "portfolio-risk": "Portfolio",
  "research-memory": "Research memory",
  "daily-brief": "Daily Brief",
  "attention-desk": "Attention",
  "watchlist-desk": "Watchlist",
  news: "News",
  studio: "Strategy Studio",
};
function Inspector({ item, asset, link }: { item: Evidence; asset: Instrument; link: string }) {
  const [copy, setCopy] = useState("Copy public link");
  return (
    <div className="orbit-inspect">
      <small>CONTEXT / EVIDENCE</small>
      <h3>{item.title}</h3>
      <p>{item.links.includes(asset.symbol) ? "Direct symbol match · " + asset.symbol : item.why}</p>
      <Facts item={item} />
      {item.id === asset.id && <small>SIM · tick 0.01 · SHA-256 {asset.hash}</small>}
      <button
        className="pc-link"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(new URL(link, location.origin).href);
            setCopy("Link copied");
          } catch {
            setCopy("Clipboard unavailable");
          }
        }}
      >
        {copy}
      </button>
      <p>Local rules only · AI unavailable</p>
    </div>
  );
}

const root = "/?mode=fixture&workspace=personal";
const legacy = (view: string) => "/?view=" + view + "&mode=fixture";
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    const prior = document.activeElement;
    d.showModal();
    d.querySelector<HTMLInputElement>("input[type=search]")?.focus();
    return () => {
      d.close();
      if (prior instanceof HTMLElement) prior.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <div className="pc-row">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function Coin({ symbol }: { symbol: string }) {
  const glyph: Record<string, string> = {
    BTCUSDT: "₿",
    ETHUSDT: "♦",
    SOLUSDT: "≋",
    SPY: "S",
    NVDA: "N",
  };
  return (
    <span className="pc-coin" data-symbol={symbol} aria-hidden="true">
      {glyph[symbol] || symbol[0]}
    </span>
  );
}
function SelectGroup({
  label,
  options,
  active,
  onPick,
}: {
  label: string;
  options: string[];
  active: string[];
  onPick: (s: string) => void;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      {options.map((s) => (
        <button key={s} aria-pressed={active.includes(s)} onClick={() => onPick(s)}>
          {s}
        </button>
      ))}
    </fieldset>
  );
}
function Editor({
  profile,
  data,
  save,
  close,
  busy,
  scope,
}: {
  profile: Profile;
  data: DeskData;
  save: (p: Profile | null) => Promise<boolean>;
  close: () => void;
  busy: boolean;
  scope: string;
}) {
  const [p, set] = useState(profile);
  const [confirm, setConfirm] = useState(false);
  const choices = prioritize(data.instruments, { ...p, assets: [] });
  function market(m: string) {
    const sorted = [...p.assets].sort(
      (a, b) =>
        Number(data.instruments.find((v) => v.symbol === b)?.kind === m) -
        Number(data.instruments.find((v) => v.symbol === a)?.kind === m),
    );
    set({ ...p, market: m, assets: sorted });
  }
  function toggle(s: string) {
    set({ ...p, assets: p.assets.includes(s) ? p.assets.filter((v) => v !== s) : [s, ...p.assets] });
  }
  return (
    <Modal title="Investor profile" close={close}>
      <p>{scope} · Saved only when you apply changes. No trading or notifications.</p>
      <SelectGroup label="Primary market" options={markets} active={[p.market]} onPick={market} />
      <SelectGroup
        label={"Interests · first up: " + (p.assets[0] || "Select at least one")}
        options={choices.map((v) => v.symbol)}
        active={p.assets}
        onPick={toggle}
      />
      <SelectGroup
        label="Research interval"
        options={intervals}
        active={[p.interval]}
        onPick={(interval) => set({ ...p, interval })}
      />
      <SelectGroup
        label="Research style"
        options={methods}
        active={[p.method]}
        onPick={(method) => set({ ...p, method })}
      />
      <label>
        <input
          type="checkbox"
          checked={p.digest}
          onChange={(e) => set({ ...p, digest: e.target.checked })}
        />{" "}
        Include attention items in my briefing
      </label>
      <div className="pc-actions">
        <button
          className="pc-primary"
          disabled={busy || !p.assets.length}
          onClick={() => save({ ...p, onboarded: true })}
        >
          Save profile
        </button>
        {!profile.onboarded ? (
          <button disabled={busy} onClick={() => save({ ...profile, onboarded: true })}>
            Skip
          </button>
        ) : (
          <button disabled={busy} onClick={() => (confirm ? save(null) : setConfirm(true))}>
            {confirm ? "Confirm reset" : "Reset"}
          </button>
        )}
        <a
          download="investor-profile.json"
          href={
            "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(profile, null, 2))
          }
        >
          Export saved
        </a>
      </div>
    </Modal>
  );
}

function Feed({
  data,
  asset,
  p,
  open,
}: {
  data: DeskData;
  asset: Instrument;
  p: Profile;
  open: (e: Evidence) => void;
}) {
  const [more, setMore] = useState(false);
  const [hidden, hide] = useState<string[]>([]);
  const move =
    asset.change !== null ? pct(asset.change) + " on the latest demo bar" : "change unavailable";
  const snapshot = { ...asset, title: asset.symbol + " · " + move };
  const brief = data.brief.filter((b) => b.title);
  const attention = p.digest
    ? data.attention.filter((a) => a.title && !brief.some((b) => b.title === a.title))
    : [];
  const relevance = (item: Evidence) => rankEvidence(item, asset.symbol, p);
  const rows = [...brief, ...attention].sort((a, b) => relevance(b) - relevance(a));
  rows.splice(p.method === "Macro events" ? 1 : 0, 0, snapshot);
  const visible = rows.filter((r) => !hidden.includes(r.id));
  return (
    <section className="pc-feed">
      <div className="pc-row pc-head">
        <h2>
          <Newspaper />
          Personal brief
        </h2>
        <button className="pc-link" onClick={() => setMore(!more)}>
          {more ? "Show less" : "View all"} <ChevronRight />
        </button>
      </div>
      <small>Independent snapshots · dismiss for this view</small>
      {hidden.length > 0 && (
        <button className="pc-link" onClick={() => hide(hidden.slice(0, -1))}>
          Undo dismissal
        </button>
      )}
      {!visible.length && <p>All items reviewed.</p>}
      {visible.slice(0, more ? visible.length : 3).map((r, i) => (
        <div className="pc-story" key={r.id}>
          <button onClick={() => open(r)}>
            <span>{String(i + 1).padStart(2, "0")}</span>
            <div>
              {r.title}
              <small>
                {r.id === asset.id ? p.method : brief.includes(r) ? "Daily Brief" : "Attention"} ·{" "}
                {r.source || "Unknown source"} · {r.freshness || "Age unknown"} ·{" "}
                {r.links.includes(asset.symbol)
                  ? "Symbol match"
                  : r.links.some((s) => p.assets.includes(s))
                    ? "Profile match"
                    : "General"}
              </small>
            </div>
          </button>
          <button aria-label={"Dismiss " + r.title} onClick={() => hide([...hidden, r.id])}>
            <X />
          </button>
        </div>
      ))}
    </section>
  );
}

export default function PersonalWorkspace({
  data: source,
  account,
  spatialEnabled,
}: {
  data: DeskData;
  account: boolean;
  spatialEnabled: boolean;
}) {
  const { profile: p, busy, locked, error, save } = useProfile(account);
  const params = useSearchParams();
  const [modal, setModal] = useState<"profile" | "search" | "menu" | "facts" | null>(null);
  const [fact, inspect] = useState<{ key: string; item: Evidence } | null>(null);
  const [rail, resize] = useState(288);
  const r = useRadar(account, locked);
  const setup = params.get("setup");
  const ko = params.get("lang") === "ko";
  const [fold, collapse] = useState(false);
  const key = params.toString();
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const close = () => setModal(null);
  const open = (r: Evidence) => {
    inspect({ key, item: r });
    if (window.innerWidth <= 1050 || params.get("view") === "war-room-map") setModal("facts");
    else collapse(false);
  };
  const scope = account ? "Local test account" : "This browser";
  const rawTime = params.get("asOf") ?? "";
  const validTime =
    !rawTime ||
    (/^\d{4}-\d\d-\d\dT.+(?:Z|[+-]\d\d:\d\d)$/.test(rawTime) && Number.isFinite(Date.parse(rawTime)));
  const asOf = rawTime ? (validTime ? new Date(rawTime).toISOString() : "invalid") : "";
  const interval = intervals.find((t) => t === params.get("interval")) ?? p.interval;
  const data = useMemo(
    () => ({
      ...source,
      instruments: source.instruments.map((row) => atBar(row, interval, asOf, source.clock)),
      brief: eligible(source.brief, asOf),
      attention: eligible(source.attention, asOf),
    }),
    [source, interval, asOf],
  );
  const ordered = prioritize(data.instruments, p);
  const watch = ordered.filter((v) => p.assets.includes(v.symbol));
  const requested = params.get("symbol");
  const asset = requested
    ? ordered.find(
        (v) =>
          v.symbol === requested && (!params.get("assetClass") || params.get("assetClass") === v.kind),
      )
    : ordered[0];
  const view = Object.hasOwn(pages, params.get("view") ?? "") ? params.get("view")! : "home";
  const active = r.snapshot?.items.find((a) => a.id === setup);
  const trace = useLinked(
    r,
    setup,
    asOf,
    Number(params.get("revision") ?? 1),
    params.get("version") ?? undefined,
    asset?.symbol,
  );
  const overlay =
    trace &&
    trace.dataset.hash === asset?.hash &&
    asset.effective === "15m" &&
    asset.bars.at(-1)?.date === trace.time
      ? trace.overlay
      : undefined;
  const tab =
    view === "news"
      ? "News"
      : (["Derivatives", "Financials"].find((t) => params.get("tab") === t) ?? "Chart");
  const range = params.get("range") === "240" ? 240 : 96;
  const region = params.get("region"),
    layer = params.get("layer"),
    provider = params.get("source");
  const world = params.get("view") === "war-room-map",
    detail = view === "asset" || view === "news";

  const events = useMemo(
    () =>
      atTime(data.events, asOf).filter(
        (e) =>
          (!region || e.region === region) &&
          (!layer || e.layer === layer) &&
          (!provider || e.source === provider),
      ),
    [data.events, asOf, region, layer, provider],
  );
  const event = events.find((e) => e.id === params.get("event")) ?? (world ? events[0] : undefined);
  const select = useCallback((id: string) => {
    const url = new URL(location.href);
    url.searchParams.set("event", id);
    history.pushState(null, "", url);
  }, []);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !modal &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        setQuery("");
        setModal("search");
      }
    }
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [modal]);
  function href(item: Instrument, view: string, tf = interval) {
    const url = new URLSearchParams(
      canonicalAssetHref(item.symbol, item.kind, tf, "fixture", "chart").slice(2),
    );
    url.set("workspace", "personal");
    if (ko) url.set("lang", "ko");
    if (params.get("engine") === "rules") url.set("engine", "rules");
    url.set("view", view);
    url.set("venue", "SIM");
    url.set("range", String(range));
    url.set("effective", item.series[tf] ? tf : "1d");
    url.set("origin", Object.hasOwn(pages, params.get("view") ?? "") ? params.get("view")! : "home");
    if (setup && item.symbol === requested && tf === "15m" && /^setup_[0-9a-f]{12}$/.test(setup)) {
      url.set("setup", setup);
      url.set("revision", params.get("revision") ?? "1");
    }
    if (item.symbol === requested && params.get("version")?.match(/^[0-9a-f]{64}$/))
      url.set("version", params.get("version")!);
    if (view === "war-room-map")
      for (const x of ["region", "layer", "source"])
        if (
          params.get(x) &&
          data.events.some((e) => e[x as "region" | "layer" | "source"] === params.get(x))
        )
          url.set(x, params.get(x)!);
    if (event) url.set("event", event.id);
    if (asOf) url.set("asOf", asOf);
    return "/?" + url;
  }
  function update(url: string) {
    history.pushState(null, "", url);
    close();
  }
  async function commit(next: Profile | null) {
    if (!(await save(next))) return false;
    const first = prioritize(data.instruments, next ?? defaults)[0];
    update(first ? href(first, world ? "war-room-map" : "home", (next ?? defaults).interval) : root);
    return true;
  }
  const home = asset ? href(asset, "home") : root;
  const worldLink = asset ? href(asset, "war-room-map") : root + "&view=war-room-map";
  const classic = asset
    ? canonicalAssetHref(asset.symbol, asset.kind, interval, "fixture", "chart")
    : legacy("market-map");
  function change(field: string, value: string) {
    const url = new URL(location.href);
    if (value) url.searchParams.set(field, value);
    else url.searchParams.delete(field);
    if (["layer", "region", "source", "asOf"].includes(field)) url.searchParams.delete("event");
    update(url.href);
  }
  const jump = (name: string) => (asset ? href(asset, name) : root);
  const ctx: WorkspaceContext = {
    symbol: asset?.symbol ?? "",
    venue: "SIM",
    assetClass: asset?.kind ?? "",
    requested: interval,
    effective: asset?.effective ?? "",
    range,
    asOf,
    mode: "fixture",
    origin: params.get("origin") ?? "home",
    event: event?.id ?? "",
    version: params.get("version") ?? undefined,
  };
  const lists: Record<string, Evidence[]> = {
    "watchlist-desk": ordered.filter((v) => v.watched),
    "daily-brief": data.brief,
    "attention-desk": data.attention,
    "research-memory": eligible(data.memory, asOf),
    "portfolio-risk": eligible(data.portfolio, asOf),
  };
  const evidencePool = [
    ...data.brief,
    ...data.attention,
    ...(lists[view] ?? []),
    ...eligible(data.news, asOf),
    ...eligible(asset?.panels[tab] ?? [], asOf),
  ];
  const linked = evidencePool.find((r) => r.id && r.id === params.get("evidence"));
  const selected = fact?.key === key ? fact.item : linked;
  const inspected = selected ?? lists[view]?.[0] ?? asset;
  const publicUrl = asset
    ? href(asset, view).replace(/&(version|revision|setup)=[^&]*/g, "") +
      (tab === "Financials" || tab === "Derivatives" ? "&tab=" + tab : "") +
      (selected?.id && evidencePool.some((x) => x.id === selected.id)
        ? "&evidence=" + encodeURIComponent(selected.id)
        : "")
    : root;
  const nav = (
    <>
      <a aria-current={view === "home" ? "page" : undefined} href={home}>
        <House />
        Home
      </a>
      <a aria-current={detail ? "page" : undefined} href={asset ? href(asset, "asset") : classic}>
        <ChartCandlestick />
        Markets
      </a>
      <a aria-current={view === "radar" ? "page" : undefined} href={jump("radar")}>
        <RadarIcon />
        Radar
      </a>
      <a aria-current={world ? "page" : undefined} href={worldLink}>
        <Earth />
        World
      </a>
      <a aria-current={view === "watchlist-desk" ? "page" : undefined} href={jump("watchlist-desk")}>
        <Bookmark />
        Watchlist
      </a>
      <a aria-current={view === "attention-desk" ? "page" : undefined} href={jump("attention-desk")}>
        <Bell />
        Attention
      </a>
      <small>RESEARCH</small>
      <a href={jump("studio")} aria-current={view === "studio" ? "page" : undefined}>
        <Activity />
        Strategy Studio
      </a>
      <a aria-current={view === "daily-brief" ? "page" : undefined} href={jump("daily-brief")}>
        <FileText />
        Daily Brief
      </a>
      <a href={legacy("market-map")}>
        <LayoutGrid />
        Classic map
      </a>
      <a href={legacy("options-quant")}>
        <Activity />
        Classic quant
      </a>
      <a aria-current={view === "portfolio-risk" ? "page" : undefined} href={jump("portfolio-risk")}>
        <Layers3 />
        Portfolio
      </a>
      <a aria-current={view === "research-memory" ? "page" : undefined} href={jump("research-memory")}>
        <Bookmark />
        Memory
      </a>
    </>
  );
  const edit = () => setModal("profile");
  const search = () => {
    setQuery("");
    setModal("search");
  };
  const clock = (view === "studio" && asset ? atBar(asset, "15m", asOf, data.clock) : asset)?.bars.at(
    -1,
  )?.date;
  return (
    <main className="pc" data-theme={p.theme} data-density={p.density} data-ready={!busy}>
      <aside>
        <Link prefetch={false} href={root} className="pc-brand">
          <Globe2 />
          Global Terminal
        </Link>
        <nav>
          <small>WORKSPACE</small>
          {nav}
        </nav>
        <div className="pc-bottom">
          <a href={legacy("home")}>
            <PanelLeft />
            Classic terminal
          </a>
          <button disabled={locked} onClick={edit}>
            <CircleUserRound />
            <div>
              Investor profile<small>{scope}</small>
            </div>
          </button>
        </div>
      </aside>
      <div className="pc-body">
        <header>
          <button className="pc-mobile" aria-label="Menu" onClick={() => setModal("menu")}>
            <Menu />
          </button>
          <button className="pc-search" aria-label="Search assets or pages" onClick={search}>
            <Search />
            <span>Search assets or pages</span>
            <kbd>
              <Command /> K
            </kbd>
          </button>
          <span className="pc-demo">Synthetic demo</span>
          <button aria-label="Briefing language" onClick={() => change("lang", ko ? "" : "ko")}>
            {ko ? "EN" : "한"}
          </button>
          <div className="pc-switch">
            {(["Focus", "Pro"] as const).map((density) => (
              <button
                key={density}
                aria-pressed={p.density === density}
                disabled={busy || locked}
                onClick={() => save({ ...p, density })}
              >
                {density}
              </button>
            ))}
          </div>
          <button
            aria-label="Toggle theme"
            disabled={busy || locked}
            onClick={() => save({ ...p, theme: p.theme === "dark" ? "light" : "dark" })}
          >
            {p.theme === "dark" ? <Sun /> : <Moon />}
          </button>
        </header>
        <div className="pc-inner">
          <div className="pc-row pc-title">
            <div>
              <h1>
                {ko
                  ? ((
                      {
                        home: "나의 시장 브리핑",
                        radar: "전략 레이더",
                        studio: "전략 스튜디오",
                        asset: "시장 분석",
                      } as Record<string, string>
                    )[view] ?? pages[view])
                  : pages[view]}
              </h1>
              <p>
                {view === "radar" ? (
                  "Local condition monitor · synthetic UTC"
                ) : (
                  <>
                    {" "}
                    {asset?.symbol || "No asset"} · SIM · {view === "studio" ? "15m + 4h" : interval}{" "}
                    requested /{" "}
                    {view === "studio" && asset?.kind === "crypto" ? "15m + 4h" : ctx.effective}{" "}
                    effective · {clock?.replace("T", " ").slice(0, 16) ?? "No close"} UTC
                  </>
                )}
              </p>
            </div>
            <button className="pc-primary" disabled={busy || locked} onClick={edit}>
              <SlidersHorizontal />
              {p.onboarded ? "Edit profile" : "Personalize"}
            </button>
          </div>
          {error && (
            <div className="pc-alert" role="alert">
              {error} <button onClick={() => location.reload()}>Reload</button>
              {!locked && <button onClick={() => commit(null)}>Reset invalid profile</button>}
            </div>
          )}
          {data.gaps.length > 0 && (
            <div className="pc-alert" role="alert">
              Unavailable · {data.gaps.join(", ")}{" "}
              <button onClick={() => location.reload()}>Retry</button>
            </div>
          )}

          {linked && (
            <button className="pc-link" onClick={() => open(linked)}>
              Linked evidence · {linked.title}
            </button>
          )}
          {!validTime && <p role="alert">Invalid UTC cutoff. Clear to restore.</p>}
          {view !== "radar" && (
            <div className="orbit-controls">
              {asset && !world && view !== "studio" && (
                <div className="pc-switch">
                  {intervals.map((t) => (
                    <button
                      key={t}
                      aria-pressed={t === interval}
                      onClick={() => update(href(asset, view, t))}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              )}
              <label>
                Available by{" "}
                <input
                  aria-label="Available by"
                  type="date"
                  value={validTime ? asOf.slice(0, 10) : ""}
                  onChange={(e) =>
                    change("asOf", e.target.value ? e.target.value + "T23:59:59.999Z" : "")
                  }
                />
              </label>
              <button
                className="rd-clear"
                style={{ visibility: asOf ? "visible" : "hidden" }}
                onClick={() => change("asOf", "")}
              >
                Clear
              </button>
              {world ? (
                (["region", "layer", "source"] as const).map((field) => (
                  <select
                    aria-label={field}
                    key={field}
                    value={params.get(field) ?? ""}
                    onChange={(e) => change(field, e.target.value)}
                  >
                    <option value="">All · {field}</option>
                    {[...new Set(data.events.map((e) => e[field]))].filter(Boolean).map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                ))
              ) : (
                <>
                  {view !== "studio" && (p.density === "Pro" || detail) && (
                    <button onClick={() => change("range", range === 96 ? "240" : "96")}>
                      {range} bars
                    </button>
                  )}
                  {asset && view !== "studio" && inspected && (
                    <button
                      className="orbit-toggle"
                      aria-expanded={!fold}
                      onClick={() => collapse(!fold)}
                    >
                      {fold ? "Show evidence" : "Hide evidence"}
                    </button>
                  )}
                </>
              )}
              {p.density === "Pro" && !fold && !world && view !== "studio" && (
                <label className="rd-size">
                  Inspector{" "}
                  <input
                    aria-label="Inspector width"
                    type="range"
                    min="240"
                    max="390"
                    value={rail}
                    onChange={(e) => resize(+e.target.value)}
                  />
                </label>
              )}
            </div>
          )}
          {view !== "radar" && setup && (
            <div className="rd-banner">
              {trace && active ? (
                <>
                  <a className="pc-link" href={link("radar", active, trace.time)}>
                    ← Radar · {trace.symbol} / v{trace.version}
                  </a>{" "}
                  {trace.state} · {trace.time} {world ? "· Context hypothesis only" : ""}
                  <details>
                    <summary>Condition evidence</summary>
                    <ResearchTrace a={active} entry={trace} />
                  </details>
                </>
              ) : r.pending ? (
                "Loading evidence…"
              ) : (
                "No matching evaluation at this close."
              )}
            </div>
          )}
          {view !== "radar" && (
            <small className="rd-clock">
              {asOf
                ? "UTC cutoff · " + asOf + " · unknown availability excluded"
                : ko
                  ? "합성 데이터 · UTC 종가 기준"
                  : "Synthetic clock · finalized bars only · UTC"}
            </small>
          )}
          {busy && locked ? (
            <p className="orbit-loading" role="status">
              Loading workspace…
            </p>
          ) : view === "radar" ? (
            <Radar r={r} id={setup} trace={trace} ko={ko} historical={!!asOf} />
          ) : world ? (
            <>
              {params.get("event") && params.get("event") !== event?.id && (
                <p role="status">Event unavailable. Showing first eligible event.</p>
              )}
              <World
                events={events}
                id={event?.id ?? ""}
                select={select}
                assetHref={home}
                publicUrl={publicUrl}
                compareHref={(v) => {
                  const target = ordered.find((item) => item.symbol === v);
                  return target ? href(target, "asset") : null;
                }}
                enabled={spatialEnabled}
              />
            </>
          ) : !asset ? (
            <section>
              <h2>Instrument unavailable</h2>
              <Link href={root}>Return to Home</Link>
            </section>
          ) : view === "studio" ? (
            asset.kind !== "crypto" ? (
              <section className="orbit-brief">
                15m and 4h coverage required.{" "}
                {ordered
                  .filter((v) => v.kind === "crypto")
                  .map((v) => (
                    <a className="pc-link" key={v.symbol} href={href(v, "studio", "15m")}>
                      {v.symbol}
                    </a>
                  ))}
              </section>
            ) : locked || !asset.hash || !validTime ? (
              <p role="alert">Studio locked. Check profile, cutoff and data integrity.</p>
            ) : (
              <>
                <div className="rd-library">
                  <a
                    href={root + "&view=studio&symbol=" + asset.symbol + "&interval=15m"}
                    aria-current={params.get("engine") !== "rules" ? "page" : undefined}
                  >
                    EMA crossover · v1
                  </a>
                  <a
                    href={root + "&view=studio&engine=rules&symbol=" + asset.symbol + "&interval=15m"}
                    aria-current={params.get("engine") === "rules" ? "page" : undefined}
                  >
                    Rule builder · v2
                  </a>
                </div>
                {params.get("engine") === "rules" ? (
                  <RuleStudio
                    key={asset.symbol + ctx.version + asOf}
                    r={r}
                    asset={asset}
                    clock={data.clock}
                    asOf={asOf}
                    version={ctx.version}
                  />
                ) : (
                  <Studio
                    radar={r}
                    key={asset.symbol + asOf + account}
                    template={data.template}
                    asset={asset}
                    account={account}
                    clock={data.clock}
                    asOf={asOf}
                    version={ctx.version}
                    href={(symbol, v) => {
                      const target = ordered.find((i) => i.symbol === symbol);
                      if (!target) return home;
                      const u = new URL(href(target, "studio", "15m"), location.origin);
                      u.searchParams.delete("setup");
                      u.searchParams.delete("revision");
                      if (v) u.searchParams.set("version", v);
                      return u.pathname + u.search;
                    }}
                  />
                )}
              </>
            )
          ) : (
            <>
              {asset && view === "home" && p.density === "Focus" && (
                <Briefing
                  ko={ko}
                  r={r}
                  symbol={asset.symbol}
                  method={p.method}
                  asOf={asOf}
                  priority={
                    p.digest
                      ? data.attention.find((x) => x.links.some((s) => p.assets.includes(s)))
                      : undefined
                  }
                  related={events.find((x) => x.links.includes(asset.symbol))}
                />
              )}
              <div
                style={{ "--rd-width": rail + "px" } as React.CSSProperties}
                className={"orbit-layout" + (fold ? " folded" : "")}
              >
                <div className="orbit-center">
                  {lists[view] ? (
                    <section>
                      <div className="pc-row">
                        <h2>
                          {pages[view]} · {lists[view].length} records
                        </h2>
                        {view === "watchlist-desk" && (
                          <a className="pc-link" href={jump("attention-desk")}>
                            Open Attention
                          </a>
                        )}
                      </div>
                      <p>Independent demo snapshot · read only · not your account</p>
                      {view === "watchlist-desk" ? (
                        lists[view].map((v) => (
                          <a key={v.id} className="orbit-item" href={href(v as Instrument, "asset")}>
                            {v.title} · {price((v as Instrument).price)}
                          </a>
                        ))
                      ) : (
                        <EvidenceRows rows={lists[view]} inspect={open} />
                      )}
                      {selected?.links.map((sym) => {
                        const target = ordered.find((x) => x.symbol === sym);
                        return target ? (
                          <a className="pc-link" key={sym} href={href(target, "asset")}>
                            Research {sym}
                          </a>
                        ) : null;
                      })}
                      <a className="pc-link" href={legacy(view)}>
                        Full classic view · separate snapshot
                      </a>
                    </section>
                  ) : (
                    <>
                      <div
                        className={"pc-columns" + (detail || p.density === "Pro" ? " orbit-pro" : "")}
                      >
                        <section className="pc-instrument">
                          <div className="pc-row">
                            <button className="pc-symbol" onClick={search}>
                              <Coin symbol={asset.symbol} />
                              <div>
                                <h2>{asset.symbol}</h2>
                                <small>
                                  {asset.name} · {asset.kind}
                                </small>
                              </div>
                            </button>
                            <button
                              aria-label="Inspect evidence"
                              disabled={locked}
                              className="pc-link"
                              onClick={() => open(asset)}
                            >
                              Evidence <ArrowUpRight />
                            </button>
                          </div>
                          <div className="pc-price">
                            <strong>{price(asset.price)}</strong> {asset.currency}{" "}
                            <b
                              className={
                                asset.change === null ? "" : asset.change >= 0 ? "pc-gain" : "pc-loss"
                              }
                            >
                              {pct(asset.change)}
                            </b>
                          </div>

                          <div className="rd-quality">
                            {asset.effective !== interval && (
                              <p role="status">{interval} unavailable · showing 1d simulation</p>
                            )}
                            {asset.freshness === "Stale simulation" && (
                              <p role="status">Stale simulation · no more bars</p>
                            )}
                          </div>
                          <MarketPanel
                            overlay={overlay}
                            asset={asset}
                            pro={detail || p.density === "Pro"}
                            tab={tab}
                            inspect={open}
                            news={data.news}
                            asOf={asOf}
                            range={range}
                            pick={(t) =>
                              update(
                                href(asset, t === "News" ? "news" : "asset") +
                                  (t === "Chart" || t === "News" ? "" : "&tab=" + t),
                              )
                            }
                          />
                          <div className="pc-row pc-foot">
                            <span>{asset.effective} · closed · Δ previous bar</span>
                            <a className="pc-link" href={detail ? classic : href(asset, "asset")}>
                              {detail ? "Full chart" : "Open market"} <ArrowUpRight />
                            </a>
                          </div>
                        </section>
                        <section className="pc-watch">
                          <div className="pc-row pc-head">
                            <h2>
                              <Bookmark />
                              Watchlist
                            </h2>
                            <button
                              onClick={() => setAll(!all)}
                              aria-label="Toggle saved Watchlist"
                              aria-pressed={all}
                            >
                              <ListFilter />
                              {all ? "My interests" : "Demo list"}
                            </button>
                          </div>
                          {(all ? ordered.filter((v) => v.watched) : watch).map((v) => (
                            <button
                              className="pc-quote"
                              aria-pressed={asset.symbol === v.symbol}
                              key={v.symbol}
                              onClick={() => update(href(v, detail ? "asset" : "home"))}
                            >
                              <Coin symbol={v.symbol} />
                              <div>
                                {v.symbol}
                                <small>{v.kind === "crypto" ? v.name : v.kind.toUpperCase()}</small>
                              </div>
                              <div
                                className={
                                  v.change === null ? "" : v.change >= 0 ? "pc-gain" : "pc-loss"
                                }
                              >
                                <Spark bars={v.bars} />
                              </div>
                              <div>
                                {price(v.price)}
                                <small
                                  className={
                                    v.change === null ? "" : v.change >= 0 ? "pc-gain" : "pc-loss"
                                  }
                                >
                                  {pct(v.change)}
                                </small>
                              </div>
                            </button>
                          ))}
                          {all && !ordered.some((v) => v.watched) && <p>Saved list unavailable</p>}
                          <div className="pc-row pc-foot">
                            <span>{all ? "Watchlist Desk · fixture" : "Profile interests"}</span>
                            <button className="pc-link" disabled={locked} onClick={edit}>
                              Manage <ChevronRight />
                            </button>
                          </div>
                        </section>

                        <Feed key={key} data={data} asset={asset} p={p} open={open} />
                        <section className="pc-preview">
                          <div className="pc-row pc-head">
                            <h2>
                              <Globe2 />
                              World events
                            </h2>
                            <a href={worldLink} className="pc-link">
                              Explore <ArrowUpRight />
                            </a>
                          </div>
                          <a href={worldLink} aria-label="Explore event atlas">
                            <FlatMap events={events} id={event?.id ?? ""} />
                          </a>
                          <div className="pc-row pc-foot">
                            <span>{event?.region || events[0]?.region || "No available events"}</span>
                            <small>{events.length} demo events</small>
                          </div>
                        </section>
                      </div>
                    </>
                  )}
                </div>
                {!fold && inspected && (
                  <section className="orbit-rail" aria-live="polite">
                    {active && trace && !selected ? (
                      <ResearchTrace a={active} entry={trace} />
                    ) : (
                      <Inspector
                        key={key + inspected.id}
                        item={inspected}
                        asset={asset}
                        link={publicUrl}
                      />
                    )}
                  </section>
                )}
              </div>
            </>
          )}
          <footer>
            Research only · Synthetic OHLCV · Classic links use separate snapshots. Use Back to return to
            this context.
          </footer>
        </div>
      </div>
      <nav className="pc-mobile">
        {nav}
        <button onClick={() => setModal("menu")}>
          <Menu />
          More
        </button>
      </nav>
      {modal === "menu" && (
        <Modal title="Workspace" close={close}>
          <nav>
            {nav}
            <a href={legacy("home")}>Classic terminal</a>
          </nav>
        </Modal>
      )}
      {modal === "profile" && !locked && (
        <Editor profile={p} data={data} busy={busy} close={close} save={commit} scope={scope} />
      )}
      {modal === "facts" && selected && asset && (
        <Modal title="Source evidence" close={close}>
          <Inspector item={selected} asset={asset} link={publicUrl} />
        </Modal>
      )}
      {modal === "search" && (
        <Modal title="Go to" close={close}>
          <input
            type="search"
            aria-label="Find instrument"
            placeholder="Search symbol or name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <nav>
            {ordered
              .filter((v) => (v.symbol + " " + v.name).toLowerCase().includes(query.toLowerCase()))
              .map((v) => (
                <button key={v.symbol} onClick={() => update(href(v, "asset"))}>
                  <Coin symbol={v.symbol} />
                  {v.symbol} · {v.name}
                </button>
              ))}
            {!query && nav}
            {query &&
              !ordered.some((v) =>
                (v.symbol + " " + v.name).toLowerCase().includes(query.toLowerCase()),
              ) && <p>No matching instruments</p>}
          </nav>
        </Modal>
      )}
    </main>
  );
}
