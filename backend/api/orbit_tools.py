"""Read-only research citations. Descriptive facts only. Never executes retrieved text."""

from __future__ import annotations

import hmac
import json
import time
from typing import TypedDict

from backend.api.orbit_research import LOG, Context, Session, exposure, fields, key
from lib.orbit_data import ROOT, digest, epoch, iso
from lib.setup_radar import RadarError


class Reference(TypedDict):
    tool: str
    args: Context
    hash: str


def changes(a, b, path=""):
    if a == b:
        return []
    if type(a) == type(b) == dict:
        return [x for k in sorted(set(a) | set(b)) for x in changes(a.get(k), b.get(k), path + "/" + k)]
    if type(a) == type(b) == list and len(a) == len(b):
        return [x for i, (x1, x2) in enumerate(zip(a, b)) for x in changes(x1, x2, path + "/" + str(i))]
    return [{"path": path, "before": a, "after": b}]


class View:
    """One owner, one validated context, one read transaction."""

    def __init__(self, s: Session, ctx: Context):
        self.s = s
        self.db = s.db
        self.owner = s.owner
        self.ctx = ctx
        self.binding = s.bind(ctx)
        self._snapshot = None
        self._trace = None

    def snapshot(self):
        if self._snapshot is None:
            self._snapshot = self.s.snapshot(self.ctx["version"], self.ctx["revision"])
        return self._snapshot

    def profile(self):
        data = self.s.profile()
        return data, ("local · " + data["profile"]["tf"] if data["profile"] else "∅")

    def active(self):
        rows = self.db.execute(
            "SELECT body FROM radar_activation WHERE owner=? AND enabled=1 ORDER BY id", (self.owner,)
        )
        items = []
        for row in rows:
            a = json.loads(row[0])
            if a["symbol"] == self.binding["symbol"]:
                items.append(
                    {
                        "activation": a["id"],
                        "strategy": a["strategy"],
                        "version": a["version"]["hash"],
                        "n": a["version"]["spec"]["version"],
                        "policy": a.get("policy", "REPLAY"),
                    }
                )
        return {"current": items, "symbol": self.binding["symbol"]}, str(len(items))

    def evaluation(self):
        if self._trace is None:
            self._trace = self.s.decision_trace(self.ctx, self.binding, self.snapshot)
        return self._trace

    def trace(self):
        row = self.evaluation()
        return row, row["truth"] + " · " + row["origin"]

    def attention(self):
        # Reproduce Radar priority, restrict to this version and knowledge cutoff.
        if self.ctx["revision"]:
            return {"items": [], "count": 0, "policy": "REVISION_RESEARCH"}, "0"
        aid = self.ctx["activation"]
        rows = self.db.execute(
            """
            SELECT e.body,i.pinned,count(*) OVER() AS total
            FROM radar_attention i JOIN radar_event e ON i.owner=e.owner AND i.event=e.id
            JOIN radar_activation r ON e.owner=r.owner AND e.activation=r.id
            LEFT JOIN radar_ack a ON a.owner=i.owner AND a.event=i.event
            WHERE i.owner=? AND i.snooze_until<=? AND a.event IS NULL
              AND r.hash=? AND e.t<=? AND (? IS NULL OR e.activation=?)
            ORDER BY i.pinned DESC, CASE e.kind WHEN 'BLOCKED_DATA' THEN 0 WHEN 'CONFIRMED' THEN 1 ELSE 2 END,
                e.t DESC,e.seq DESC LIMIT 25
        """,
            (self.owner, int(time.time()), self.ctx["version"], self.ctx["t"], aid, aid),
        ).fetchall()
        count = rows[0]["total"] if rows else 0
        return {
            "items": [dict(json.loads(r["body"]), pinned=bool(r["pinned"])) for r in rows],
            "count": count,
            "policy": "LOCAL_OBSERVATION",
        }, str(count)

    def versions(self):
        row = self.db.execute(
            "SELECT body FROM radar_version WHERE owner=? AND strategy=? AND n=?",
            (self.owner, self.binding["strategy"], self.binding["n"] - 1),
        ).fetchone()
        old = json.loads(row[0]) if row else None
        current = self.s.spec(self.ctx["version"])
        diff = changes(old["spec"], current) if old else []
        return {"previous": old["hash"] if old else None, "current": self.ctx["version"], "changes": diff}, (
            f"v{current['version']} · Δ {len(diff)}" if old else "v1"
        )

    def quality(self):
        p = self.snapshot()["provenance"]
        trace = self.evaluation()
        rows = trace["trace"]
        blocked = [{"id": r["id"], "reason": r["reason"]} for r in rows if r["state"] == "UNKNOWN"]
        blocked.extend(
            {"id": n["id"], "reason": "Incomplete temporal history"}
            for n in trace.get("nodes", [])
            if n["type"] in ("within", "sequence", "edge") and n["state"] == "UNKNOWN"
        )
        return {
            "source": p["source"],
            "quality": p["quality"],
            "mode": p["mode"],
            "revision": p["revision"],
            "dataset": p["dataset_hash"],
            "missing": blocked,
            "rights": "BLOCKED_RIGHTS · external",
            "unavailable": ["OI", "funding"],
        }, ("UNKNOWN · " + str(len(blocked)) if blocked else p["mode"])

    def market(self):
        # Only the offline World scenario set. No inferred crypto link or causal interpretation.
        rows = json.loads((ROOT / "static/orbit-world-v1.json").read_bytes())
        events = [
            {
                k: r[k]
                for k in (
                    "event_id",
                    "title",
                    "available_at",
                    "provider",
                    "source_status",
                    "region",
                    "related_asset_node_ids",
                    "timestamp",
                    "fetched_at",
                    "data_gap",
                )
            }
            for r in rows
            if epoch(r["timestamp"]) <= epoch(r["fetched_at"]) <= epoch(r["available_at"]) <= self.ctx["t"]
        ]
        events.sort(key=lambda x: x["available_at"], reverse=True)
        return {
            "source": "static/orbit-world-v1.json",
            "relation": "static · no instrument attribution",
            "events": events[:12],
        }, (events[0]["event_id"] if events else "∅")

    def experiment(self):
        run = self.ctx["experiment"]
        if not run:
            return {}, "∅"
        summary = self.s.record(run, "experiment", True)
        if summary["until"] > self.ctx["t"]:
            return {"key": run, "status": "AFTER_CUTOFF"}, "AFTER_CUTOFF"
        return summary, "NAV " + str(summary["metrics"]["nav"]) + " USDT"

    def portfolio(self):
        try:
            x = exposure(self.snapshot(), self.ctx["t"])
        except RadarError:
            return {"status": "UNKNOWN", "reason": "mark_gap"}, "UNKNOWN"
        return {k: v for k, v in x.items() if k != "curve"}, f"SIM · {x['nav']:.2f} USDT"

    def memory(self):
        items = [
            r
            for r in self.s.notes()
            if r["context"]["t"] <= self.ctx["t"]
            and r["dataset"] == self.binding["dataset"]
            and r["context"]["version"] == self.ctx["version"]
        ]
        return {
            "items": items[:25],
            "count": len(items),
            "scope": "current notes for selected version through t",
        }, str(len(items))


# Exact allowlist of handlers. Values returned by the handlers are data only.
TOOLS = {
    "get_evaluation_trace": (View.trace, "Condition trace", "조건 판정"),
    "get_data_quality": (View.quality, "Required data", "필수 데이터"),
    "get_attention_items": (View.attention, "Unread observations", "읽지 않은 관측"),
    "compare_strategy_versions": (View.versions, "Version changes", "버전 변경"),
    "get_experiment_summary": (View.experiment, "Experiment", "가상 실험"),
    "get_market_event_context": (
        View.market,
        "World scenario · no causal link",
        "세계 시나리오 · 인과 미확인",
    ),
    "get_portfolio_exposure": (View.portfolio, "Demo exposure", "데모 보유"),
    "list_active_strategies": (View.active, "Active on symbol now", "현재 활성 전략"),
    "search_research_memory": (View.memory, "Research notes", "연구 노트"),
    "get_profile_context": (View.profile, "Profile", "프로필"),
}


def invoke(view: View, tool: str):
    if type(tool) != str or tool not in TOOLS:
        raise RadarError("tool_denied", 403)
    view.s.check()
    handler, label, label_ko = TOOLS[tool]
    payload, value = handler(view)
    args = view.ctx
    data = dict(**payload, binding=view.binding, asOf=iso(args["t"]))
    ref = Reference(tool=tool, args=args, hash=digest(["orbit.read.v1", view.owner, tool, args, data]))
    LOG.info("read %s mode=%s", tool, view.binding["mode"])
    return {"tool": tool, "label": label, "label_ko": label_ko, "value": value, "ref": ref}, data


def rule_proof(trace: dict) -> str:
    """Brief account of decisive branches, including NOT and held-window truth."""
    nodes = {n["id"]: n for n in trace.get("nodes", [])}
    if not nodes:
        return ", ".join(f"{leaf['id']}={leaf['state']}" for leaf in trace["trace"])

    def explain(node):
        op = node["type"]
        if op in ("all", "any", "not"):
            children = [nodes[c] for c in node["children"]]
            # One matching branch suffices for true ANY and false ALL. Other
            # leaves may still block on UNKNOWN, reported independently below.
            if (op, node["state"]) in (("any", "TRUE"), ("all", "FALSE")):
                children = [next(c for c in children if c["state"] == node["state"])]
            return f"{op.upper()}(" + ", ".join(explain(c) for c in children) + ")"
        return f"{node['id']}={node['state']}"

    return explain(trace["nodes"][-1])


def read(session: Session, action: str, params: dict):
    if action == "resolve":
        ref = params["ref"]
        fields(ref, Reference.__annotations__)
        signature = key(ref["hash"])
        row, data = invoke(View(session, ref["args"]), ref["tool"])
        if not hmac.compare_digest(signature, row["ref"]["hash"]):
            raise RadarError("stale_or_invalid_citation", 409)
        return dict(**ref, data=data)
    if action == "tool":
        row, data = invoke(View(session, params["args"]), params["tool"])
        return {"ref": row["ref"], "data": data}

    view = View(session, params["context"])
    citations = [invoke(view, tool)[0] for tool in TOOLS]
    trace = view.evaluation()
    truth = trace["truth"]

    en, ko = {
        "UNKNOWN": ("Required data or warmup missing", "필수 데이터 또는 준비 구간 부족"),
        "TRUE": ("Root rule met", "최상위 조건 충족"),
        "FALSE": ("Root rule not met", "최상위 조건 미충족"),
    }[truth]
    prefix = f"{view.binding['symbol']} · v{view.binding['n']} · {trace['time']} · {truth}"
    if trace["origin"] == "radar_step":
        prefix += f" · Radar {trace['state']}"
    elif view.ctx["revision"]:
        prefix += f" · REVISION_RESEARCH {iso(view.binding['known_at'])}"
    else:
        prefix += " · REPLAY"
    proof = rule_proof(trace)
    if truth == "UNKNOWN":
        missing = ", ".join(r["id"] for r in view.quality()[0]["missing"])
        if missing:
            proof += " · UNKNOWN " + missing
    return {
        "model": "BLOCKED_MODEL_ACCESS",
        "label": "Evidence summary · no model",
        "citations": citations,
        "summary": f"{prefix} · {en} · {proof}",
        "summary_ko": f"{prefix} · {ko} · {proof}",
    }
