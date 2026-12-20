import { useCallback, useEffect, useRef, useState } from "react";
import type { Spec } from "@/lib/personal";
import type { Trace } from "./Studio";

export type Overlay = { time: string; value: string; indicator: string; confirmed: boolean }[];
export type RuleNode = {
  id: "bias" | "trigger";
  tf: "4h" | "15m";
  input: "close";
  unit: "ticks";
  indicator: string;
  not: boolean;
  op: string;
};
export type Rule = {
  schema_version: "2.0.0";
  strategy_id: string;
  title: string;
  version: number;
  symbol: string;
  requires: {
    venue: string;
    product: string;
    unit: string;
    tick: string;
    native: string;
    intervals: string[];
    availability: string;
    mode: string;
  };
  graph: { root: string; nodes: RuleNode[] };
  parameters: Spec["parameters"];
};
export type SavedRule = { hash: string; spec: Rule };
export type Version = { hash: string; spec: Spec | Rule };
export type Entry = {
  time: string;
  expires: string;
  hash: string;
  trace: (Omit<Trace, "actual"> & {
    indicator?: string;
    actual: null | {
      prior: number;
      close: number;
      ema?: string;
      previous_ema?: string;
      average?: string;
      previous_average?: string;
    };
  })[];
  state: string;
  reason: string;
  truth: string;
  engine: string;
  run: string;
  activation: string;
  symbol: string;
  version: number;
  semantic: string;
  trace_hash: string;
  event?: string;
  dataset: Dataset;
  matched: number;
  eligible: number;
  required: number;
  unknown: number;
  overlay?: Overlay;
  last_valid?: { time: string; state: string };
};
export type Setup = {
  id: string;
  version: Version;
  symbol: string;
  strategy: string;
  state: string;
  enabled: boolean;
  latest: Entry | null;
  cursor: number | null;
  cooldown: number;
};
type Change = {
  strategy: string;
  id: string;
  seq: number;
  activation: string;
  symbol: string;
  kind: string;
  state: string;
  version: number;
  previous: string;
  read: boolean;
  time: string;
  revision: number;
};
type Dataset = {
  source: string;
  hash: string;
  revision: number;
  start: string;
  end: string;
  mode: string;
};
type Summary = {
  id: string;
  action: string;
  at: string;
  eligible: number;
  evaluated: number;
  blocked: number;
  events: number;
  skipped: number;
  dedup: number;
  cutoff: string;
};
type Snapshot = {
  library: SavedRule[];
  registry: Record<string, { warmup: string; implementation_hash: string }>;
  dataset: Dataset;
  items: Setup[];
  events: Change[];
  unread: Record<string, number>;
  recent_runs: Summary[];
  next: number | null;
};
const token = () =>
  document.cookie
    .split("; ")
    .find((v) => v.startsWith("gt_csrf="))
    ?.slice(8) ?? "";
export const desk = "/?workspace=personal&mode=fixture&view=";
export function link(view: string, a: Setup, time = a.latest?.time, revision = 1) {
  const p = new URLSearchParams({
    symbol: a.symbol,
    venue: "SIM",
    interval: "15m",
    effective: "15m",
    version: a.version.hash,
    setup: a.id,
    revision: String(revision),
  });
  if (a.version.spec?.schema_version === "2.0.0") p.set("engine", "rules");
  if (time) p.set("asOf", time);
  return desk + view + "&" + p;
}
export function useRadar(account: boolean, locked: boolean, orbit = false) {
  const [snapshot, set] = useState<Snapshot | null>(null),
    [error, fail] = useState(""),
    [pending, wait] = useState("open"),
    [entry, show] = useState<Entry | null>(null);
  const current = useRef<AbortController | null>(null),
    reading = useRef(false),
    proof = useRef(""),
    session = useRef("");
  // Read-only and optimistic draft requests have separate lifetimes from a foreground mutation.
  const query = useCallback(
    async (action: string, fields: Record<string, unknown>, signal?: AbortSignal) => {
      if (
        locked ||
        !orbit ||
        ![
          "history53",
          "quant54",
          "saveDraft",
          "discardDraft",
          "overlay",
          "attentionPage",
          "sample",
          "record",
          "valueBook",
        ].includes(action)
      )
        throw Error("Unavailable");
      const same = () => session.current === token() && Boolean(token()) === account;
      if (!same()) throw Error("Session changed");
      const r = await fetch("/api/radar", {
        method: "POST",
        cache: "no-store",
        body: JSON.stringify({ action, ...fields }),
        headers: {
          "Content-Type": "application/json",
          "X-Radar": "manual",
          "X-CSRF-Token": account ? session.current : proof.current,
        },
        signal: AbortSignal.any([AbortSignal.timeout(18000), ...(signal ? [signal] : [])]),
      });
      const value = await r.json();
      if (!same() || signal?.aborted) throw Error("Session changed");
      if (!r.ok) throw Error(value.code || "Unavailable");
      return value;
    },
    [locked, orbit, account],
  );
  const act = useCallback(
    async (action: string, fields: Record<string, unknown> = {}) => {
      if (locked) return;
      if (current.current) {
        if (!orbit || !reading.current) return;
        current.current.abort();
      }
      reading.current =
        orbit &&
        ["sample", "portfolio", "record", "explain", "resolve", "trace", "tool", "noteHistory"].includes(
          action,
        );
      const control = new AbortController();
      current.current = control;
      const signal = AbortSignal.any([control.signal, AbortSignal.timeout(22000)]);
      const changed = () => session.current !== token() || Boolean(token()) !== account;
      async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
        if (changed()) throw Error("Session changed");
        const r = await fetch("/api/radar", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Radar": "manual",
            "X-CSRF-Token": account ? session.current : proof.current,
          },
          body: JSON.stringify({ action: name, ...args }),
          signal,
          cache: "no-store",
        });
        const result = await r.json();
        if (changed() || signal.aborted || current.current !== control) throw Error("Session changed");
        if (!r.ok) throw Error(result.code || "Request failed");
        return result;
      }
      wait(action);
      fail("");
      try {
        if (action === "open") {
          const opened = await rpc<{ scope: string; csrf: string }>("open", {});
          if (opened.scope !== (account ? "account" : "browser")) throw Error("Session mismatch");
          proof.current = opened.csrf || "";
        }
        if (
          orbit &&
          ["trace", "explain", "sample", "portfolio", "record", "resolve", "tool"].includes(action)
        )
          return await rpc<unknown>(action, fields);
        if (action === "trace") {
          show(null);
          show(await rpc<Entry>(action, fields));
          return;
        }
        if (action === "validate" || action === "replay") return await rpc<unknown>(action, fields);
        const result =
          action !== "open" && action !== "list" ? await rpc<unknown>(action, fields) : null;
        const page = await rpc<Snapshot>("list", { before: fields.before ?? 0 });
        if (orbit) Object.assign(page, { research: await rpc("research", {}) });
        else {
          page.library = page.library.filter((v) => v.spec.schema_version === "2.0.0");
          page.items = page.items.filter((a) => !String(a.version.spec.schema_version).startsWith("3."));
          page.events = page.events.filter((e) => page.items.some((a) => a.id === e.activation));
        }
        set(page);
        if (["scan", "erase"].includes(action)) show(null);
        return result;
      } catch (e) {
        if (current.current !== control) return;
        if (changed()) {
          set(null);
          show(null);
        }
        fail(
          signal.aborted
            ? "Interrupted · refresh to check committed state"
            : e instanceof Error
              ? e.message
              : "Storage unavailable",
        );
      } finally {
        if (current.current === control) {
          current.current = null;
          wait("");
        }
      }
    },
    [locked, account, orbit],
  );
  useEffect(() => {
    if (locked) return;
    session.current = token();
    let mounted = true;
    void Promise.resolve().then(() => {
      if (mounted) void act("open");
    });
    const invalidate = () => {
      if (token() !== session.current) {
        current.current?.abort();
        set(null);
        show(null);
        fail("Session changed · reload");
      }
    };
    window.addEventListener("focus", invalidate);
    window.addEventListener("pageshow", invalidate);
    return () => {
      mounted = false;
      current.current?.abort();
      current.current = null;
      window.removeEventListener("focus", invalidate);
      window.removeEventListener("pageshow", invalidate);
    };
  }, [locked, act]);
  // Dedicated, non-exportable key for opt-in guest checkpoints. No cookie or proof in storage.
  const vault = useCallback(async () => {
    if (locked || account || !orbit || !proof.current || token()) throw Error("Unavailable");
    const material = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("orbit/recovery/v1/" + proof.current),
    );
    return crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
  }, [locked, account, orbit]);
  return {
    vault: !locked && orbit && !account ? vault : null,
    snapshot: locked ? null : snapshot,
    entry: locked ? null : entry,
    act,
    query,
    error: locked ? "Profile locked" : error,
    pending: locked ? "" : pending,
    cancel: () => current.current?.abort(),
  };
}
export type RadarClient = ReturnType<typeof useRadar>;
