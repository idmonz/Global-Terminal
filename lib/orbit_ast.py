"""Canonical declarative strategy tree. Inputs are data, never code.

Versions one and two keep their original validators, evaluators and source hashes.
The optional availability map is for synthetic delayed observations only.
"""

from __future__ import annotations

import json
import re
from collections import deque
from dataclasses import replace
from functools import lru_cache

from . import orbit_rules as legacy
from .orbit_data import (
    CRYPTO,
    DURATIONS,
    aggregate,
    canonical,
    digest,
    epoch,
    iso,
    unpack,
    visible,
)
from .orbit_revision import _tail, _verified
from .orbit_ict import BOUNDS,KINDS,PARAMS,ict_example as ict_example,ict_exit as ict_exit,ict_dataset as ict_dataset
from .orbit_structure import PIVOTS, pivot_history

INDICATORS = legacy.INDICATORS
ENGINE = "orbit/ast-v3.0"
REQUIRES = {k: v for k, v in legacy.REQUIRES.items() if k != "intervals"}
SCALARS = ("field_ref", "literal", "indicator_ref")
LOGIC = ("all", "any", "not", "compare", "cross", "state", "edge", "within", "sequence")
CAPABILITIES = {
    "types": [*LOGIC, *SCALARS],
    "frames": list(DURATIONS),
    "indicators": [*INDICATORS, *PIVOTS],
    "fields": ["open", "high", "low", "close"],
    "operators": ["above", "below"],
    "requires": REQUIRES,
    "limits": {"nodes": 64, "depth": 8, "bars": 96, "period": 20},
}
VERSION = "3.0.0"
VERSION31="3.1.0"
VERSION32="3.2.0"
ENGINE32="orbit/ast-v3.2-bound.1"
ENGINE31="orbit/ast-v3.1-witness.1"
CAPABILITIES31=dict(CAPABILITIES, types=[*CAPABILITIES["types"],"structure"],limits=dict(CAPABILITIES["limits"],period=200,history=60000),
  structure=list(KINDS),defaults=PARAMS,bounds={k:list(v) for k,v in BOUNDS.items()},schema_version=VERSION31,
  policies={"clock":"UTC 24x7","displacement":"SMA of prior true ranges, integer bps","retest":"15m against latest active 1h FVG","cooldown":"source bars between CHOCH","min_gap":"pivot center to break"})


CAPABILITIES32=dict(CAPABILITIES31, schema_version=VERSION32,
                    policies=dict(CAPABILITIES31["policies"],retest="captured 1h FVG in left sequence"))


def _integer(v, lo, hi):
    return type(v) is int and lo <= v <= hi


def _matches(pattern, v):
    return type(v) is str and re.fullmatch(pattern, v)


def _validate(root, cadence, modern=False):
    seen = set()

    def visit(node, depth, path, scalar=False):
        if type(node) != dict or depth > 8 or len(seen) >= 64:
            raise ValueError(path + ".limit")
        name = node.get("id")
        kind = node.get("type")
        if not _matches(r"[a-z][a-z0-9_-]{0,31}", name) or name in seen:
            raise ValueError(path + ".id")
        seen.add(name)
        if modern and kind=="structure" and not scalar:
            if (set(node)!={"id","type","tf","kind","direction",*PARAMS}
                or node["kind"] not in KINDS or node["direction"] not in ("UP","DOWN")
                or node["tf"] not in CAPABILITIES["frames"] or DURATIONS[node["tf"]]<DURATIONS[cadence]
                or (node["kind"] in ("RETEST","INVALIDATED") and node["tf"]!="15m")
                or any(not _integer(node[k],*bounds) for k,bounds in BOUNDS.items())):
                raise ValueError(path+".structure")
            return None
        if kind not in (SCALARS if scalar else LOGIC):
            raise ValueError(path + ".type")
        fields = {"id", "type"}
        if scalar:
            fields.add("unit")
            if node.get("unit") != "ticks":
                raise ValueError(path + ".unit")
            if kind == "literal":
                if set(node) != fields | {"value"} or not _integer(node["value"], 0, 2**53 - 1):
                    raise ValueError(path + ".value")
                return None
            tf = node.get("tf")
            fields.add("tf")
            if tf not in CAPABILITIES["frames"] or DURATIONS[tf] < DURATIONS[cadence]:
                raise ValueError(path + ".tf")
            if kind == "field_ref":
                if set(node) != fields | {"field"} or node["field"] not in CAPABILITIES["fields"]:
                    raise ValueError(path + ".field")
            elif (
                set(node) != fields | {"indicator", "period"}
                or node["indicator"] not in CAPABILITIES["indicators"]
                or not _integer(node["period"], 2, 200 if modern and node["indicator"] not in PIVOTS else 20)
            ):
                raise ValueError(path + ".indicator")
            return tf
        fields.add("children")
        compare = kind in ("compare", "cross")
        if compare:
            fields.add("op")
            if node.get("op") not in CAPABILITIES["operators"]:
                raise ValueError(path + ".op")
        if kind in ("sequence", "within"):
            fields.add("bars")
            if not _integer(node.get("bars"), 1, 96):
                raise ValueError(path + ".bars")
        children = node.get("children")
        counts = range(1, 65) if kind in ("all", "any") else (2,) if compare or kind == "sequence" else (1,)
        if set(node) != fields or type(children) != list or len(children) not in counts:
            raise ValueError(path + ".children")
        frames = {
            visit(child, depth + 1, f"{path}.children[{i}]", compare) for i, child in enumerate(children)
        }
        if compare and len(frames - {None}) != 1:
            raise ValueError(path + ".mixed_or_missing_tf")

    visit(root, 1, "root")


def checked(spec):
    if type(spec) != dict or spec.get("schema_version") not in (VERSION,VERSION31,VERSION32):
        return legacy.checked(spec)
    if (
        set(spec)
        != {"schema_version", "strategy_id", "version", "title", "symbol", "cadence", "requires", "root"}
        or not _matches(r"rule-[a-z0-9-]{1,26}", spec["strategy_id"])
        or not _matches(r"[가-힣A-Za-z0-9 _-]{1,50}", spec["title"])
        or not spec["title"].strip()
        or spec["symbol"] not in CRYPTO
        or not _integer(spec["version"], 1, 32)
        or spec["cadence"] not in CAPABILITIES["frames"]
        or spec["requires"] != REQUIRES
    ):
        raise ValueError("invalid_strategy")
    _validate(spec["root"], spec["cadence"],spec["schema_version"] in (VERSION31,VERSION32))
    return {"spec": json.loads(canonical(spec)), "hash": digest(spec)}


def _predicate(name, tf, indicator, n, op):
    return {
        "id": name,
        "type": "cross" if op.startswith("crosses") else "compare",
        "op": op.split("-")[-1],
        "children": [
            {"type": "field_ref", "id": name + "_close", "field": "close", "tf": tf, "unit": "ticks"},
            {
                "type": "indicator_ref",
                "id": name + "_avg",
                "indicator": indicator,
                "period": n,
                "tf": tf,
                "unit": "ticks",
            },
        ],
    }


def migrate(spec, slug):
    """Explicit draft copy. v3 compare has shorter warmup than legacy v2; revalidate before use."""
    s = legacy.checked(spec)["spec"]
    nodes = []
    for node in s["graph"]["nodes"]:
        key = node["id"]
        leaf = _predicate(
            key, node["tf"], node.get("indicator", legacy.WINDOW), s["parameters"][key], node["op"]
        )
        nodes.append({"type": "not", "id": key + "_not", "children": [leaf]} if node.get("not") else leaf)
    return checked(
        {
            "schema_version": VERSION,
            "version": 1,
            "strategy_id": slug,
            "title": "Research copy",
            "symbol": s["symbol"],
            "cadence": "15m",
            "requires": REQUIRES,
            "root": {"type": s["graph"]["root"].lower(), "id": "group", "children": nodes},
        }
    )["spec"]


def example():
    trend = _predicate("trend", "4h", legacy.RECURSIVE, 8, "above")
    setup = _predicate("setup", "1h", legacy.SIMPLE, 6, "below")
    trigger = _predicate("trigger", "15m", legacy.WINDOW, 8, "crosses-above")
    alternative = _predicate("momentum", "1h", legacy.RECURSIVE, 4, "above")
    root = {
        "id": "root",
        "type": "all",
        "children": [
            {"id": "regime", "type": "state", "children": [trend]},
            {
                "id": "context",
                "type": "any",
                "children": [
                    {"id": "recent", "type": "within", "bars": 8, "children": [setup]},
                    {"id": "exclude", "type": "not", "children": [alternative]},
                ],
            },
            {"id": "entry", "type": "edge", "children": [trigger]},
        ],
    }
    return checked(
        {
            "schema_version": VERSION,
            "version": 1,
            "strategy_id": "rule-three-frame",
            "title": "Three frame research",
            "symbol": "BTCUSDT",
            "cadence": "15m",
            "requires": REQUIRES,
            "root": root,
        }
    )["spec"]


def evaluator(spec, data):
    return (
        TreeEvaluator(spec, data) if spec.get("schema_version") in (VERSION,VERSION31,VERSION32) else legacy.evaluator(spec, data)
    )


def engine_id(spec):
    if spec.get("schema_version")==VERSION32:
        return ENGINE32
    if spec.get("schema_version")==VERSION31:
        return ENGINE31
    return ENGINE if spec.get("schema_version") == VERSION else legacy.engine_id(spec)


@lru_cache(maxsize=4096)
def _stamp(t):
    return iso(t)


def _frames(data, symbol, limit,budget=1440):
    asset = data["instruments"][symbol]
    if any(asset[k] != REQUIRES[k] for k in ("native", "venue", "product", "tick")):
        raise ValueError("incompatible_dataset")
    rows = unpack(data, symbol, "15m")
    if not rows or len(rows) > budget or limit - rows[0].close_time >= budget * 900:
        raise ValueError("invalid_history")
    delays = data.get("availability", {}).get(symbol, {})
    if delays:
        if (
            type(delays) is not dict
            or not set(delays).issubset({str(b.close_time) for b in rows})
            or any(type(a) is not list or len(a) != 3 for a in delays.values())
        ):
            raise ValueError("invalid_availability")
        rows = [
            replace(bar, observed_at=a[0], retrieved_at=a[1], available_at=a[2])
            if (a := delays.get(str(bar.close_time)))
            else bar
            for bar in rows
        ]
        visible(rows, "15m", 2**53)
    # Build from complete native groups. Availability is checked separately per decision.
    return {
        tf: {b.close_time: b for b in (rows if tf == "15m" else aggregate(rows, tf, 2**53))}
        for tf in DURATIONS
    }


def _truth(ok):
    return "TRUE" if ok else "FALSE"


class TreeEvaluator:
    """Forward temporal cursor. Out-of-order reads rewind and reconstruct deterministically."""

    def __init__(self, spec, data, *, prior=None):
        version = checked(spec)
        self.version, self.spec = version["hash"], version["spec"]
        self.source = _verified(data)
        self.branch = data.get("revision")
        self.symbol = self.spec["symbol"]
        self.limit = epoch(data["clock"])
        self.cadence = DURATIONS[self.spec["cadence"]]
        self.bound=spec["schema_version"]==VERSION32
        self.modern=self.bound or spec["schema_version"]==VERSION31
        self.bars = _frames(data, self.symbol, self.limit,60000 if self.modern else 1440)
        self.structures={}
        self.revision=data["provenance"]["revision"]
        self.semantic=digest({"rules":{k:v for k,v in spec.items() if k not in ("version","dataset","strategy_id","title")},"engine":engine_id(spec)})
        native_start = min(self.bars["15m"])
        self.start = ((native_start - 1) // self.cadence + 1) * self.cadence
        self.history = {}
        self.pivot_centers = {}
        self.compiled = []
        self._compile(self.spec["root"], native_start, prior, data.get("revision"))
        self._reset()

    def _compile(self, node, start, prior, branch):
        kind = node["type"]
        if kind=="structure":
            from .orbit_structure import structure_index
            structure_index(self.structures,self.bars,node)
        if kind == "indicator_ref":
            tf, indicator, n = node["tf"], node["indicator"], node["period"]
            key = (tf, indicator, n)
            if key not in self.history and indicator in PIVOTS:
                self.history[key], self.pivot_centers[key] = pivot_history(self.bars[tf], tf, indicator, n)
            if key not in self.history:
                checkpoint = cut = None
                if prior:
                    if prior.version != self.version or not branch or prior.source != branch["parent"]:
                        raise ValueError("invalid_checkpoint")
                    checkpoint = prior.history[key]
                    delta = DURATIONS[tf]
                    cut = ((branch["edits"][0]["time"] - 1) // delta + 1) * delta
                self.history[key] = _tail(self.bars[tf], tf, indicator, n, start, self.limit, checkpoint, cut)
        for child in node.get("children", []):
            self._compile(child, start, prior, branch)
        if kind not in SCALARS:
            self.compiled.append(node)

    def _reset(self):
        if self.modern:
            from .orbit_witness import Witnesses
            self.witness=Witnesses(self)
        self.windows = {}
        self.antecedents = {}
        self.seen_crosses = {}
        self.previous = {}
        self.next_time = self.start

    def _value(self, node, tf, end):
        if node["type"] == "literal":
            return node["value"], 0
        if node["type"] == "field_ref":
            b = self.bars[tf].get(end)
            return (getattr(b, node["field"]), b.available_at) if b else (None, 0)
        stream = self.history[(tf, node["indicator"], node["period"])]
        return stream[end][1:] if end in stream else (None, 0)

    def _predicate(self, node, t):
        left, right = node["children"]
        tf = left.get("tf") or right["tf"]
        step = DURATIONS[tf]
        end = t // step * step
        is_cross = node["type"] == "cross"
        leaf = {
            "id": node["id"],
            "interval": tf,
            "indicator": right.get("indicator"),
            "expected": ("crosses-" if is_cross else "") + node["op"],
            "state": "UNKNOWN",
            "actual": None,
            "unit": "ticks",
            "open_time": _stamp(end - step),
            "close_time": _stamp(end),
            "observed_at": None,
            "retrieved_at": None,
            "available_at": None,
            "reason": "Missing, late or insufficient indicator history",
            "data_id": f"{self.source}:{self.symbol}:{tf}:{end}",
        }
        rows = [
            self._value(n, tf, at) for at in ([end, end - step] if is_cross else [end]) for n in (left, right)
        ]
        if any(v is None or at > t for v, at in rows):
            return leaf
        known = max(at for _, at in rows)
        bar = self.bars[tf][end]
        a, b = rows[0][0], rows[1][0]
        above = node["op"] == "above"
        match = a > b if above else a < b
        actual = {"left": str(a), "right": str(b), "close": bar.close}
        if right.get("indicator") in INDICATORS:
            actual["average"] = str(b)
        for side, scalar in (("left", left), ("right", right)):
            if scalar.get("indicator") in PIVOTS:
                center = self.pivot_centers[(tf, scalar["indicator"], scalar["period"])][end]
                actual[side + "_pivot_origin"] = _stamp(center)
                actual[side + "_pivot_confirmed"] = _stamp(center + scalar["period"] * step)
        if is_cross:
            pa, pb = rows[2][0], rows[3][0]
            actual.update(previous_left=str(pa), previous_right=str(pb))
            match = match and (pa <= pb if above else pa >= pb)
        leaf.update(
            state=_truth(match),
            actual=actual,
            observed_at=_stamp(bar.observed_at),
            retrieved_at=_stamp(bar.retrieved_at),
            available_at=_stamp(known),
            reason="Condition met" if match else "Condition not met",
        )
        return leaf

    def _pulse(self, key, child, current, t):
        if current == "UNKNOWN":
            return current
        if child["type"]=="structure" and child["kind"]!="BIAS":
            return current
        if child["type"] in ("edge", "sequence"):
            return current
        if child["type"] == "cross":
            tf = child["children"][0].get("tf") or child["children"][1]["tf"]
            end = t // DURATIONS[tf] * DURATIONS[tf]
            new = self.seen_crosses.get(key) != end
            self.seen_crosses[key] = end
            return _truth(new and current == "TRUE")
        return _truth(current == "TRUE" and self.previous.get(child["id"]) == "FALSE")

    def _temporal(self, node, states, t):
        key, kind = node["id"], node["type"]
        child = node["children"][0]
        current = states[0]
        if kind == "state":
            return current
        if kind == "edge":
            return self._pulse(key, child, current, t)
        if kind == "within":
            q = self.windows.setdefault(key, deque(maxlen=node["bars"]))
            q.append(current)
            if len(q) < node["bars"] or "UNKNOWN" in q:
                return "UNKNOWN"
            return _truth("TRUE" in q)
        # Require distinct rising edges. Observe pulses even when another input blocks the sequence.
        a, b = [
            self._pulse((key, c["id"]), c, value, t)
            for c, value in zip(node["children"], states, strict=True)
        ]
        if "UNKNOWN" in states:
            self.windows.pop(key, None)
            return "UNKNOWN"
        started = self.windows.get(key)
        if started is not None and t - started > node["bars"] * self.cadence:
            self.windows.pop(key)
            started = None
        matched = started is not None and b == "TRUE"
        if matched:
            self.windows.pop(key)
        elif a == "TRUE":
            self.windows[key] = t
        return _truth(matched)

    def _advance(self, t):
        bindings = {}
        trace = []
        nodes = []
        states = {}
        events = []
        event_sources = []
        dependencies = {}
        missing = False
        for node in self.compiled:
            key, kind = node["id"], node["type"]
            ids = [x["id"] for x in node.get("children",[])]
            if kind=="structure":
                from .orbit_structure import structure_leaf
                leaf=structure_leaf(self,node,t)
                trace.append(leaf)
                dependencies[key]=[leaf]
                state=leaf["state"]
            elif kind in ("compare", "cross"):
                leaf = self._predicate(node, t)
                trace.append(leaf)
                dependencies[key] = [leaf]
                for side, scalar in zip(("left", "right"), node["children"], strict=True):
                    nodes.append(
                        {
                            "id": scalar["id"],
                            "type": scalar["type"],
                            "children": [],
                            "unit": "ticks",
                            "actual": leaf["actual"][side] if leaf["actual"] else None,
                            "state": "KNOWN" if leaf["actual"] else "UNKNOWN",
                            "at": _stamp(t),
                        }
                    )
                state = leaf["state"]
            else:
                dependencies[key] = [leaf for child in ids for leaf in dependencies[child]]
                child_states = [states[i] for i in ids]
                if kind in ("all", "any"):
                    state = legacy.combine(kind.upper(), child_states)
                elif kind == "not":
                    state = legacy.negate(child_states[0])
                else:
                    started = self.windows.get(key) if kind == "sequence" else None
                    if self.bound and kind=="sequence" and started is not None and node["children"][1].get("kind")=="RETEST":
                        from .orbit_lineage import bind_sequence
                        link=bind_sequence(self.antecedents[key],dependencies[ids[1]][0])
                        if link and t-started<=node["bars"]*self.cadence:
                            bindings[key]=link
                            if not link["matched"]:
                                child_states[1]="FALSE"
                    state = self._temporal(node, child_states, t)
                    if kind == "sequence":
                        if state == "TRUE":
                            dependencies[key] = self.antecedents.pop(key) + dependencies[ids[1]]
                        elif self.windows.get(key) == t:
                            self.antecedents[key] = dependencies[ids[0]]
                        elif key not in self.windows:
                            self.antecedents.pop(key, None)
                    if kind in ("edge", "sequence") and state == "TRUE":
                        refs = [
                            {k: p[k] for k in ("id", "data_id", "close_time", "available_at")}
                            for p in dependencies[key]
                        ]
                        event = {
                            "node": key,
                            "at": _stamp(t),
                            "sources": refs,
                            "antecedent": _stamp(started) if started is not None else None,
                        }
                        event_id = digest([self.version, event])
                        events.append(event_id)
                        event_sources.append(dict(event, id=event_id))
            if self.modern:
                self.witness.record(node,state,t,dependencies[key])
            states[key] = state
            nodes.append({"id": key, "type": kind, "children": ids, "state": state, "at": _stamp(t)})
            missing = missing or state == "UNKNOWN"
        logic = states[self.spec["root"]["id"]]
        self.previous = states
        self.next_time = t + self.cadence
        result = {
            "time": _stamp(t),
            "expires": _stamp(self.next_time),
            "hash": self.version,
            "engine": ENGINE,
            "trace": trace,
            "nodes": nodes,
            "events": events,
            "event_sources": event_sources,
            "snapshot_mode": "REVISION_RESEARCH" if self.branch else "REPLAY_ELIGIBLE",
            "known_at": self.branch["known_at"] if self.branch else t,
            "logic": logic,
            "state": "UNKNOWN" if missing else logic,
        }

        if self.modern:
            self.witness.attach(result,t)
            if self.bound:
                result.update(engine=ENGINE32,bindings=bindings)
        return result

    def step(self, t):
        if type(t) != int or t % self.cadence or not self.start <= t <= self.limit:
            raise ValueError("invalid_close")
        if t < self.next_time:
            self._reset()
        while self.next_time < t:
            self._advance(self.next_time)
        return self._advance(t)

    def replay(self, cutoff):
        if self.modern and (type(cutoff)!=int or cutoff>self.limit or
           cutoff<self.start or cutoff-self.start>=2048*self.cadence):
            raise ValueError("use_bounded_partitions")
        return [self.step(t) for t in range(self.start, min(cutoff, self.limit) + 1, self.cadence)]
