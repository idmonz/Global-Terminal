"use client";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { Orbit, Search, Sun, Moon, UserCircle, AudioLines, Undo2, X, ArrowUpRight } from "lucide-react";
import type { DeskData } from "@/lib/personal";
import { useRadar } from "../personal/useRadar";
import {
  detached,
  epoch,
  iso,
  stamp,
  tf,
  screens,
  unit,
  type Desk,
  type Snapshot,
  type Place,
  type Screen,
} from "./model";
import { Home, Radar, Profile } from "./Home";
import Studio from "./Studio";
import Markets from "./Markets";
import { Lab, Memory, Copilot, Portfolio } from "./Research";
import World from "./World";
import Intelligence from "./ResearchLens";
import QuantDesk from "./QuantDesk";
import HistoryDesk from "./HistoryDesk";
import type { Spec } from "./model";
const labels = [
  "홈",
  "시장",
  "레이더",
  "스튜디오",
  "실험실",
  "세계",
  "포트폴리오",
  "기록",
  "코파일럿",
  "프로필",
];
const renderers = { Home, Markets, Radar, Studio, Lab, World, Portfolio, Memory, Copilot, Profile };
const empty: Place = {
  ...detached,
  symbol: "BTCUSDT",
  tf: "4h",
  view: "Home",
  origin: "Home",
  event: "",
  t: 0,
};
export default function Workspace({ data, account }: { data: DeskData; account: boolean }) {
  const r = useRadar(account, false, true),
    s = r.snapshot as unknown as Snapshot | null;
  const [lens, setLens] = useState(false);
  const [quant, setQuant] = useState(false);
  const [long, mode] = useState<{ initial?: Spec } | null>(null);
  useEffect(() => {
    function open(e: Event) {
      if (document.querySelector("[data-unsaved=true]")) {
        const detail = (e as CustomEvent).detail;
        window.dispatchEvent(
          new CustomEvent("orbit-flush", {
            detail: () => window.dispatchEvent(new CustomEvent("orbit-long", { detail })),
          }),
        );
        return;
      }
      const u = new URL(location.href);
      u.search = "?mode=fixture&history=60k";
      history.pushState(null, "", u);
      mode({ initial: (e as CustomEvent).detail || undefined });
    }
    function pop() {
      setLens(new URLSearchParams(location.search).has("lens"));
      setQuant(new URLSearchParams(location.search).get("research") === "4");
      mode(new URLSearchParams(location.search).get("history") === "60k" ? {} : null);
    }
    const timer = setTimeout(pop, 0);
    window.addEventListener("popstate", pop);
    window.addEventListener("orbit-long", open);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", pop);
      window.removeEventListener("orbit-long", open);
    };
  }, []);
  const end = epoch(data.clock),
    start = end - 1440 * 900,
    [p, set] = useState({ ...empty, t: end }),
    [light, theme] = useState(false),
    [ko, lang] = useState(false),
    [q, search] = useState(""),
    menu = useRef<HTMLDialogElement>(null);
  const l = (a: string, b: string) => (ko ? b : a);
  function go(view: Screen, next: Partial<Place> = {}, replace = false) {
    if (p.view === "Studio" && document.querySelector("[data-unsaved=true]")) {
      window.dispatchEvent(new CustomEvent("orbit-flush", { detail: () => go(view, next, replace) }));
      return;
    }
    setLens(false);
    const v = { ...p, view, origin: view === p.view ? p.origin : p.view, ...next };
    if (!Number.isFinite(v.t) || v.t > end || v.t <= start || v.t % 900) return;
    const u = new URL(location.href);
    u.search = new URLSearchParams({
      mode: "fixture",
      desk: v.view,
      symbol: v.symbol,
      tf: v.tf,
      asOf: String(v.t),
    }).toString();
    history[replace ? "replaceState" : "pushState"]({ orbit: v }, "", u);
    try {
      sessionStorage.setItem("orbit.place", JSON.stringify({ location: u.search, v }));
    } catch {}
    set(v);
    menu.current?.close();
    if (p.view !== view) window.scrollTo(0, 0);
  }
  useEffect(() => {
    function read() {
      const x = new URLSearchParams(location.search),
        view = x.get("desk") as Screen,
        bar = Number(x.get("asOf")),
        past =
          history.state?.orbit ??
          (() => {
            try {
              if (
                (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)?.type !==
                "reload"
              )
                return;
              const stored = JSON.parse(sessionStorage.getItem("orbit.place") || "null");
              if (stored?.location === location.search) return stored.v;
            } catch {}
          })();
      const v = {
        ...empty,
        view: screens.includes(view) ? view : "Home",
        symbol: data.instruments.find((a) => a.symbol === x.get("symbol"))?.symbol ?? empty.symbol,
        tf: tf.find((f) => f === x.get("tf")) ?? empty.tf,
        t: bar > start && bar <= end && bar % 900 === 0 ? bar : end,
      };
      set(
        past?.view === v.view && past.symbol === v.symbol && past.tf === v.tf && past.t === v.t
          ? {
              ...v,
              version: typeof past.version === "string" ? past.version : "",
              activation: typeof past.activation === "string" ? past.activation : null,
              revision: typeof past.revision === "string" ? past.revision : null,
              experiment: typeof past.experiment === "string" ? past.experiment : null,
              event: typeof past.event === "string" ? past.event : "",
              episode: typeof past.episode === "string" ? past.episode : "",
            }
          : v,
      );
    }
    function keys(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        menu.current?.showModal();
      }
    }
    const timer = setTimeout(() => {
      read();
      try {
        theme(localStorage.getItem("orbit.light") === "1");
        lang(localStorage.getItem("orbit.ko") === "1");
      } catch {}
    }, 0);
    addEventListener("popstate", read);
    addEventListener("keydown", keys);
    return () => {
      clearTimeout(timer);
      removeEventListener("popstate", read);
      removeEventListener("keydown", keys);
    };
  }, [data, start, end]);
  const nav = (v: Screen) => (
    <button key={v} data-view={v} aria-current={v === p.view ? "page" : undefined} onClick={() => go(v)}>
      {l(v, labels[screens.indexOf(v)])}
    </button>
  );
  const qa = s?.qaFixture,
    scoped = qa
      ? {
          ...data,
          instruments: data.instruments.map((a) =>
            a.symbol === qa.symbol ? { ...a, series: qa.series } : a,
          ),
        }
      : data;
  const asset = scoped.instruments.find((a) => a.symbol === p.symbol),
    version = s?.library.find((v) => v.hash === p.version);
  const d: Desk | null =
    asset && s ? { s, p, asset, data: scoped, r, l, ko, light, version, end, start, go } : null;
  const View = renderers[p.view],
    invalid =
      p.version &&
      (!version ||
        version.spec.symbol !== p.symbol ||
        (p.activation && !s?.items.some((a) => a.id === p.activation && a.version.hash === p.version)) ||
        (p.experiment &&
          !s?.research.experiments.some(
            (e) => e.key === p.experiment && e.version === p.version && e.revision === p.revision,
          )) ||
        (p.revision && !s?.research.revisions.some((v) => v.key === p.revision && v.version === p.version)));
  if (quant && s && asset) return <QuantDesk d={d!} />;
  if (long && s && asset)
    return (
      <HistoryDesk
        d={d!}
        initial={long.initial}
        leave={() => {
          mode(null);
          go("Home", detached, true);
        }}
      />
    );
  return (
    <div className="nx" lang={ko ? "ko" : "en"} data-light={light} data-desk={p.view}>
      <header>
        <button className="brand" onClick={() => go("Home")}>
          <Orbit size={27} />
          ORBIT
        </button>
        <nav>{screens.slice(0, 8).map(nav)}</nav>
        <div className="row push">
          <button
            aria-label="Search"
            title="Ctrl K"
            onClick={() => {
              search("");
              menu.current?.showModal();
            }}
          >
            <Search />
          </button>
          <button
            aria-label="Theme"
            onClick={() => {
              theme(!light);
              localStorage.setItem("orbit.light", light ? "0" : "1");
            }}
          >
            {light ? <Moon /> : <Sun />}
          </button>
          <button
            aria-label="Language"
            onClick={() => {
              lang(!ko);
              localStorage.setItem("orbit.ko", ko ? "0" : "1");
            }}
          >
            {l("한", "EN")}
          </button>
          <button data-view="Copilot" aria-label="Copilot" onClick={() => go("Copilot")}>
            <AudioLines />
          </button>
          <button aria-label="Profile" data-view="Profile" onClick={() => go("Profile")}>
            <UserCircle />
          </button>
        </div>
      </header>
      {!(lens && p.view === "Markets") && (
        <div className="bar row">
          <a className="q54link" href="?mode=fixture&research=4">
            {l("Formula Studio", "수식 스튜디오")} <ArrowUpRight />
          </a>
          <button onClick={() => window.dispatchEvent(new CustomEvent("orbit-long"))}>60k <ArrowUpRight /></button>
          {qa && <small>ICT GOLD · SIM</small>}
          {p.view !== "Home" && (
            <button aria-label="Back" onClick={() => (history.state?.orbit ? history.back() : go("Home"))}>
              <Undo2 />
            </button>
          )}
          <em>SIM · {l("Local", "로컬")}</em>
          <b>{p.symbol}</b>
          <span>{p.tf}</span>
          {version && (
            <button onClick={() => go("Studio")}>
              {version.spec.title} · v{version.spec.version}
            </button>
          )}
          {p.revision && <strong>{l("Revision", "정정본")}</strong>}
          <span className="push" />
          <input
            aria-label="UTC"
            type="datetime-local"
            value={iso(p.t)}
            min={iso(start + 900)}
            max={iso(end)}
            step="900"
            onChange={(e) => {
              const t = epoch(e.target.value + "Z");
              if (t % unit(version?.spec.cadence || "15m") === 0) go(p.view, { t, experiment: null });
            }}
          />
          UTC
          <span className="wide">
            {account ? l("Account", "계정") : l("Guest", "게스트")}　/　{l("Synthetic", "합성")}
          </span>
        </div>
      )}
      {r.pending && (
        <div role="status" className="toast">
          {l("Working", "처리 중")} · {r.pending}
          <button onClick={r.cancel}>{l("Cancel", "중단")}</button>
        </div>
      )}
      {r.error && (
        <div role="alert" className="err row">
          {r.error}
          <button onClick={() => r.act("open")}>{l("Reconnect", "다시 연결")}</button>
        </div>
      )}
      {!s ? (
        <section className="box">
          <h1>ORBIT</h1>
          {r.error
            ? l("Local workspace offline. Start the loopback Radar API.", "로컬 연구 서버 연결을 확인하세요.")
            : l("Opening local research…", "로컬 연구 불러오는 중…")}
          <p>SIM · {stamp(end)} UTC</p>
        </section>
      ) : !asset || invalid ? (
        <section className="box" role="alert">
          {l(
            "Unavailable selection. The stored version or scope changed.",
            "선택한 버전 또는 사용자 범위가 달라졌습니다.",
          )}
          <button onClick={() => go("Home", detached)}>{l("Reset context", "선택 초기화")}</button>
        </section>
      ) : lens && p.view === "Markets" ? (
        <Intelligence d={d!} />
      ) : (
        <View d={d!} />
      )}
      <dialog ref={menu}>
        <div className="row">
          <Search />
          <input
            placeholder={l("Find a workspace or symbol", "화면 또는 종목 찾기")}
            aria-label="Command"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          <button aria-label="Close" onClick={() => menu.current?.close()}>
            <X />
          </button>
        </div>
        <div className="stack">
          {screens.filter((v, i) => (v + labels[i]).toLowerCase().includes(q.toLowerCase())).map(nav)}
          {data.instruments
            .filter((a) => a.symbol.includes(q.toUpperCase()))
            .map((a) => (
              <button key={a.symbol} onClick={() => go("Markets", { ...detached, symbol: a.symbol })}>
                {a.symbol} · SIM
              </button>
            ))}
          <Link prefetch={false} href="/?workspace=personal&mode=fixture">
            C3 Personal
          </Link>
          <Link prefetch={false} href="/?mode=fixture">
            Classic
          </Link>
        </div>
      </dialog>
    </div>
  );
}
