"""Bounded, pure StrategySpec v1. No expression language, orders or fills."""
from __future__ import annotations

import json
from decimal import Decimal, localcontext
from typing import TypedDict
from .orbit_data import ROOT, BarObservation, canonical, digest, epoch, iso, unpack

SCHEMA = json.loads((ROOT / "static/strategy-v1.schema.json").read_bytes())
TEMPLATE = SCHEMA["examples"][0]
KEY = "research-versions-v1"


class Published(TypedDict):
    spec: dict
    hash: str


def validate_spec(spec: dict) -> Published:
    # Exact graph matching rejects cycles, extra nodes, bad units, missing references and arbitrary operators.
    if type(spec) is not dict or set(spec) != set(SCHEMA["required"]):
        raise ValueError("Expected exact StrategySpec v1 fields")
    for field, rule in SCHEMA["properties"].items():
        value = spec[field]
        if "const" in rule and canonical(value) != canonical(rule["const"]):
            raise ValueError(f"{field}: unsupported value or structure")
        if "enum" in rule and value not in rule["enum"]:
            raise ValueError(f"{field}: unavailable scope")
    params = spec["parameters"]
    bounds = SCHEMA["properties"]["parameters"]["properties"]
    if type(params) is not dict or set(params) != set(bounds):
        raise ValueError("parameters: expected bias and trigger")
    for key, value in [("version", spec["version"]), *params.items()]:
        rule = SCHEMA["properties"]["version"] if key == "version" else bounds[key]
        if type(value) is not int or not rule["minimum"] <= value <= rule["maximum"]:
            raise ValueError(f"{key}: expected integer {rule['minimum']} to {rule['maximum']}")
    return {"spec": spec, "hash": digest(spec)}


def verify_history(rows: list) -> None:
    if type(rows) is not list or len(rows) > 12:
        raise ValueError("Invalid history size")
    for i, row in enumerate(rows, 1):
        if type(row) is not dict or row != validate_spec(row.get("spec")) or row["spec"]["version"] != i:
            raise ValueError("History hash or version mismatch")


def require_append(previous: list, new: list) -> None:
    verify_history(new)
    if new[:-1] != previous or not new:
        raise ValueError("Only one new research version may be appended")


def _window(index, end, step, n, now):
    rows = [index.get(end-i*step) for i in reversed(range(3*n+1))]
    if any(b is None or b.available_at > now or b.close_time > now for b in rows):
        return None
    return rows


def _ema(rows, n):
    # Deterministic truncated EMA. Seed first N of 3N closed observations with arithmetic mean.
    value = Decimal(sum(b.close for b in rows[:n])) / n
    for bar in rows[n:]:
        value += (bar.close - value) * 2 / (n+1)
    return value


def predicate(node, n, index, now, dataset, symbol):
    step = 14400 if node["tf"] == "4h" else 900
    end = now//step*step
    rows = _window(index, end, step, n, now)
    result = dict(id=node["id"], interval=node["tf"], state="UNKNOWN", expected=node["op"],
                  actual=None, unit="ticks", close_time=iso(end), available_at=None,
                  reason="Insufficient warmup, missing or late bar",
                  data_id=f"{dataset}:{symbol}:{node['tf']}:{end}")
    if rows:
        with localcontext() as ctx:
            ctx.prec = 34
            previous, current = _ema(rows[:-1], n), _ema(rows[1:], n)
            ok = rows[-1].close > current
            if node["op"] == "crosses-above":
                ok = ok and rows[-2].close <= previous
            result.update(state="TRUE" if ok else "FALSE", available_at=iso(max(b.available_at for b in rows)),
                          actual=dict(close=rows[-1].close, ema=str(current),
                                      prior=rows[-2].close, previous_ema=str(previous)),
                          reason="Closed price above EMA" if ok else "Condition not met")
    return result


class Evaluator:
    def __init__(self, spec: dict, dataset: dict):
        self.version = validate_spec(spec)["hash"]
        self.spec = json.loads(canonical(spec))
        if spec["dataset"] != dataset["provenance"]["dataset_hash"]:
            raise ValueError("Wrong dataset revision")
        self.limit = epoch(dataset["clock"])
        self.bars: dict[str, dict[int, BarObservation]] = {
            tf: {b.close_time: b for b in unpack(dataset, spec["symbol"], tf)} for tf in spec["intervals"]
        }

    def step(self, now: int) -> dict:
        s = self.spec
        if now % 900:
            raise ValueError("Closed 15m boundary required")
        trace = [predicate(node, s["parameters"][node["id"]], self.bars[node["tf"]], now,
                           s["dataset"], s["symbol"]) for node in s["graph"]["nodes"]]
        states = [p["state"] for p in trace]
        return dict(time=iso(now), expires=iso(now+900), hash=self.version, trace=trace,
                    state="UNKNOWN" if "UNKNOWN" in states else "FALSE" if "FALSE" in states else "TRUE")

    def replay(self, cutoff: int) -> list:
        return [self.step(t) for t in range(min(self.bars["15m"]), min(cutoff, self.limit)+1, 900)]


def chart_overlay(ticks):
    """Closed trigger values only. A gap breaks the displayed segment."""
    points=[]
    for tick in ticks[-240:]:
        trigger=tick["trace"][1]
        if not trigger["actual"]:
            points.clear()
            continue
        if points and epoch(tick["time"])-epoch(points[-1]["time"])!=900:
            points.clear()
        points.append(dict(time=tick["time"],value=trigger["actual"].get("average") or trigger["actual"]["ema"],
                           indicator=trigger.get("indicator","EMA_WINDOWED_V1"),
                           confirmed=tick.get("truth",tick["state"])=="TRUE"))
    return points


def run_request(body, data):
    if type(body) is not dict or set(body) != {"action", "spec", "history", "asOf"}:
        raise ValueError("Expected a research request")
    rows = body["history"]
    verify_history(rows)
    if body["action"] == "load":
        return {"versions": len(rows)}
    result = validate_spec(body["spec"])
    if body["action"] == "validate":
        return result
    if body["action"] != "replay" or result not in rows:
        raise ValueError("Select a published research version")
    cutoff = body["asOf"]
    if not isinstance(cutoff, str):
        raise ValueError("Invalid research time")
    engine = Evaluator(result["spec"], data)
    end = epoch(cutoff.split(".")[0]+"Z" if cutoff.endswith(".999Z") else cutoff) if cutoff else engine.limit
    ticks = engine.replay(end)
    return {"hash": result["hash"], "timeline": [[r["time"], r["state"]] for r in ticks],
            "overlay": chart_overlay(ticks), "latest": ticks[-1] if ticks else None}
