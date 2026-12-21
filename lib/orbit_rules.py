"""Typed local two-operand rule tree. No executable expressions or remote inputs."""

from __future__ import annotations

import json
import re
from decimal import Decimal, localcontext
from hashlib import sha256
from pathlib import Path

from .orbit_data import CRYPTO, canonical, digest, epoch, iso, unpack
from .orbit_strategy import Evaluator, _ema, validate_spec

WINDOW = "EMA_WINDOWED_V1"
RECURSIVE = "EMA_RECURSIVE_SMA_SEED_V1"
SIMPLE = "SMA_V1"
ENGINE = "orbit/rules-v2.0"
REQUIRES = {
    "venue": "SIM",
    "product": "spot",
    "native": "15m",
    "intervals": ["4h", "15m"],
    "unit": "ticks",
    "tick": "0.01",
    "availability": "closed",
    "mode": "synthetic",
}
IDS = ("bias", "trigger")


def implementation(path):
    return sha256(Path(path).read_bytes().replace(b"\r\n", b"\n")).hexdigest()


INDICATORS = {
    key: {
        "version": key,
        "unit": "ticks",
        "shape": "scalar",
        "input": "closed close",
        "warmup": warmup,
        "availability": "max required close and availability",
        "implementation_hash": implementation(Path(__file__).with_name(source)),
    }
    for key, warmup, source in [
        (WINDOW, "3N+1", "orbit_strategy.py"),
        (SIMPLE, "N+1", "orbit_rules.py"),
        (RECURSIVE, "N+1 from first dataset close", "orbit_rules.py"),
    ]
}


def checked(spec):
    if not isinstance(spec, dict) or spec.get("schema_version") != "2.0.0":
        return validate_spec(spec)
    if (
        set(spec)
        != {"schema_version", "strategy_id", "version", "title", "symbol", "requires", "graph", "parameters"}
        or not isinstance(spec["strategy_id"], str)
        or not re.fullmatch(r"rule-[a-z0-9-]{1,26}", spec["strategy_id"])
        or not isinstance(spec["title"], str)
        or not re.fullmatch(r"[가-힣A-Za-z0-9 _-]{1,50}", spec["title"])
        or not spec["title"].strip()
        or spec["symbol"] not in CRYPTO
        or canonical(spec["requires"]) != canonical(REQUIRES)
        or type(spec["version"]) != int
        or not 1 <= spec["version"] <= 32
    ):
        raise ValueError("invalid_strategy")
    g = spec["graph"]
    lengths = spec["parameters"]
    if (
        type(g) != dict
        or set(g) != {"root", "nodes"}
        or g["root"] not in ("ALL", "ANY")
        or type(g["nodes"]) != list
        or len(g["nodes"]) != 2
        or type(lengths) != dict
        or set(lengths) != set(IDS)
    ):
        raise ValueError("invalid_graph")
    for index, key in enumerate(IDS):
        node = g["nodes"][index]
        if (
            type(node) != dict
            or set(node) != {"id", "tf", "input", "indicator", "unit", "op", "not"}
            or node["id"] != key
            or node["input"] != "close"
            or node["unit"] != "ticks"
            or node["tf"] != ("4h", "15m")[index]
            or not isinstance(node["indicator"], str)
            or node["indicator"] not in INDICATORS
            or type(node["not"]) != bool
            or node["op"] not in ("above", "below", "crosses-above", "crosses-below")
            or type(lengths[key]) != int
            or not 2 <= lengths[key] <= 20
        ):
            raise ValueError("invalid_predicate")
    spec = json.loads(canonical(spec))
    return {"spec": spec, "hash": digest(spec)}


def draft(legacy, slug):
    """Explicit opt-in conversion. Never modifies or republishes the input."""
    s = validate_spec(legacy)["spec"]
    return checked(
        {
            "schema_version": "2.0.0",
            "strategy_id": slug,
            "version": 1,
            "title": "Windowed EMA copy",
            "symbol": s["symbol"],
            "requires": REQUIRES,
            "parameters": s["parameters"],
            "graph": {
                "root": "ALL",
                "nodes": [{**node, "indicator": WINDOW, "not": False} for node in s["graph"]["nodes"]],
            },
        }
    )["spec"]


def negate(value):
    return {"TRUE": "FALSE", "FALSE": "TRUE", "UNKNOWN": "UNKNOWN"}[value]


def combine(root, values):
    dominant, other = {"ALL": ("FALSE", "TRUE"), "ANY": ("TRUE", "FALSE")}[root]
    return dominant if dominant in values else "UNKNOWN" if "UNKNOWN" in values else other


class RulesEvaluator:
    def __init__(self, spec, data):
        version = checked(spec)
        self.version, self.spec = version["hash"], version["spec"]
        self.limit = epoch(data["clock"])
        self.source = data["provenance"]["dataset_hash"]
        asset = data["instruments"][spec["symbol"]]
        if (
            data["provenance"]["mode"] != "synthetic"
            or not data["provenance"]["rights"]["replay"]
            or any(asset[k] != REQUIRES[k] for k in ("native", "venue", "product", "tick"))
            or digest({k: v for k, v in data.items() if k != "provenance"}) != self.source
        ):
            raise ValueError("incompatible_dataset")
        self.bars = {
            tf: {b.close_time: b for b in unpack(data, spec["symbol"], tf)} for tf in REQUIRES["intervals"]
        }
        self.start = min(self.bars["15m"])
        self.history = {}
        self.prepare()

    def prepare(self):
        for node in self.spec["graph"]["nodes"]:
            tf = node["tf"]
            n = self.spec["parameters"][node["id"]]
            delta = 900 if tf == "15m" else 14400
            first = ((self.start + delta - 1) // delta) * delta
            index = self.bars[tf]
            series = self.history[tf] = {}
            rows = []
            known = 0
            value = None
            for end in range(first, self.limit + 1, delta):
                bar = index.get(end)
                recursive = node["indicator"] == RECURSIVE
                if bar is None:
                    if recursive:
                        break
                    rows.clear()
                    continue
                rows.append(bar)
                size = 3 * n if node["indicator"] == WINDOW else n
                if len(rows) < size:
                    continue
                tail = rows[-size:]
                with localcontext() as ctx:
                    ctx.prec = 34
                    if node["indicator"] == WINDOW:
                        value = _ema(tail, n)
                    elif recursive and value is not None:
                        value += (bar.close - value) * 2 / (n + 1)
                    else:
                        value = Decimal(sum(x.close for x in tail)) / n
                    known = max(known if recursive else 0, max(x.available_at for x in tail))
                    series[end] = (bar.close, value, known)

    def predicate(self, node, t):
        tf = node["tf"]
        step = 900 if tf == "15m" else 14400
        end = t // step * step
        sample = self.history[tf].get(end)
        prior = self.history[tf].get(end - step)
        op = node["op"]
        result = {
            "id": node["id"],
            "interval": tf,
            "indicator": node["indicator"],
            "expected": ("NOT " if node["not"] else "") + op,
            "state": "UNKNOWN",
            "actual": None,
            "unit": "ticks",
            "close_time": iso(end),
            "available_at": None,
            "reason": "Missing, late or insufficient indicator history",
            "data_id": f"{self.source}:{self.spec['symbol']}:{tf}:{end}",
        }
        if not sample or not prior or max(sample[2], prior[2]) > t:
            return result
        close, value, _ = sample
        previous, old, _ = prior
        above = op.endswith("above")
        match = close > value if above else close < value
        if op.startswith("crosses"):
            match = match and (previous <= old if above else previous >= old)
        state = "TRUE" if match else "FALSE"
        if node["not"]:
            state = negate(state)
        result.update(
            state=state,
            reason="Condition met" if state == "TRUE" else "Condition not met",
            available_at=iso(max(sample[2], prior[2])),
            actual={"close": close, "prior": previous, "average": str(value), "previous_average": str(old)},
        )
        return result

    def step(self, t):
        if type(t) != int or t % 900:
            raise ValueError("invalid_close")
        graph = self.spec["graph"]
        trace = [self.predicate(node, t) for node in graph["nodes"]]
        states = [x["state"] for x in trace]
        logic = combine(graph["root"], states)
        return {
            "time": iso(t),
            "expires": iso(t + 900),
            "hash": self.version,
            "trace": trace,
            "logic": logic,
            "state": "UNKNOWN" if "UNKNOWN" in states else logic,
        }

    def replay(self, cutoff):
        return [self.step(t) for t in range(self.start, min(cutoff, self.limit) + 1, 900)]


def evaluator(spec, data):
    return RulesEvaluator(spec, data) if spec.get("schema_version") == "2.0.0" else Evaluator(spec, data)


def engine_id(spec):
    return ENGINE if spec["schema_version"] == "2.0.0" else "orbit/" + WINDOW
