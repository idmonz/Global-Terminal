"""Append-only SIM branches. Decision time stays separate from correction knowledge time.

Callers store the canonical edit chain, scoped by owner. Never point a Radar
activation at a rewritten snapshot. A branch is a hindsight research scenario.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import astuple
from decimal import Decimal, localcontext

from .orbit_data import (
    CRYPTO,
    DURATIONS,
    BarObservation,
    aggregate,
    digest,
    epoch,
    visible,
)
from .orbit_rules import RECURSIVE, WINDOW, RulesEvaluator, evaluator
from .orbit_strategy import _ema

NATIVE = "15m"
FIELDS = ("time", "open", "high", "low", "close", "volume")


def _hash(data):
    return digest({k: v for k, v in data.items() if k != "provenance"})


def _verified(data):
    p = data["provenance"]
    if (
        p["mode"] != "synthetic"
        or not all(p["rights"].get(x) is True for x in ("replay", "derived", "store"))
        or _hash(data) != p["dataset_hash"]
    ):
        raise ValueError("invalid_snapshot")
    return p["dataset_hash"]


def snapshot_at(chain, knowledge):
    """Require a single explicit ancestry path. Forks are not silently merged."""
    if not chain or type(knowledge) != int:
        raise ValueError("invalid_knowledge")
    prior = answer = None
    for data in chain:
        h = _verified(data)
        branch = data.get("revision")
        if prior is None:
            if branch:
                raise ValueError("missing_parent")
            # Base fixture observations arrive at close, visibility still gated by engine time.
            time = 0
        else:
            if not branch or branch["parent"] != prior or branch["known_at"] <= time:
                raise ValueError("ambiguous_branch")
            time = branch["known_at"]
        if time <= knowledge:
            answer = data
        prior = h
    return answer


def _affected(edits):
    return [
        {"tf": tf, "time": t}
        for tf, step in DURATIONS.items()
        for t in sorted({((e["time"] - 1) // step + 1) * step for e in edits})
    ]


def revise(data, symbol, edits, known_at):
    parent = _verified(data)
    end = epoch(data["clock"])
    if (
        symbol not in CRYPTO
        or type(known_at) != int
        or not data.get("revision", {}).get("known_at", end) < known_at < 2**40
        or type(edits) != list
        or not 1 <= len(edits) <= 16
    ):
        raise ValueError("invalid_revision")
    extended=data.get("seed")=="orbit-long-v1"
    result = deepcopy(data)
    series = result["instruments"][symbol]["series"]
    native = {r[0]: r for r in series[NATIVE]}
    prev = 0
    for e in edits:
        if (
            type(e) != dict
            or set(e) not in ({"time", "close"}, set(FIELDS))
            or any(type(v) != int for v in e.values())
        ):
            raise ValueError("invalid_edit")
        t, c = e["time"], e["close"]
        if not prev < t <= end or t % 900 or t <= end - (60000 if extended else 1440) * 900 or not 0 < c < 2**53:
            raise ValueError("invalid_edit")
        prev = t
        if "open" in e:
            row = [e[k] for k in FIELDS]
        elif t in native:
            _, o, h, l, _, v = native[t]
            # Single-close what-if expands the old range only as needed.
            row = [t, o, max(c, h), min(c, l), c, v]
        else:
            raise ValueError("missing_ohlcv")
        if native.get(t) == row:
            raise ValueError("unchanged_edit")
        native[t] = row
    raw = sorted(native.values())
    series[NATIVE] = raw
    bars = visible([BarObservation(*row, *([row[0]] * 3)) for row in raw], NATIVE, end)
    affected = _affected(edits)
    for tf, step in DURATIONS.items():
        if tf == NATIVE:
            continue
        bucket = {item["time"] for item in affected if item["tf"] == tf}
        keep = [r for r in series[tf] if r[0] not in bucket]
        subset = [bar for bar in bars if ((bar.close_time - 1) // step + 1) * step in bucket]
        changed = [list(astuple(b)[:6]) for b in aggregate(subset, tf, end)]
        series[tf] = sorted(keep + changed)
    if extended:
        width=result["partitions"]["width"]
        result["partitions"]["sha256"]=[digest(raw[i:i+width]) for i in range(0,len(raw),width)]
    result["revision"] = {
        "parent": parent,
        "known_at": known_at,
        "observed_at": known_at,
        "retrieved_at": known_at,
        "available_at": known_at,
        "raw_hash": digest(edits),
        "symbol": symbol,
        "edits": deepcopy(edits),
        "affected": affected,
        "mode": "REVISION_RESEARCH",
    }
    result["provenance"].update(
        revision=data["provenance"]["revision"] + 1,
        dataset_hash=_hash(result),
        quality="SIM hindsight only. Corrected values were not available at historical decision time.",
    )
    return result


def _tail(index, tf, indicator, n, start, end, previous=None, cut=None):
    """Checkpointed indicator series. Reuse only samples before the changed bucket."""
    step = DURATIONS[tf]
    first = ((start - 1) // step + 1) * step
    begin = max(first, cut or first)
    output = {t: v for t, v in (previous or {}).items() if t < begin}
    size = n * 3 if indicator == WINDOW else n
    recursive = indicator == RECURSIVE
    with localcontext() as ctx:
        ctx.prec = 34
        for t in range(max(first + (size - 1) * step, begin), end + 1, step):
            if recursive and t > first + (n - 1) * step:
                if t - step not in output or t not in index:
                    break
                _, value, known = output[t - step]
                bar = index[t]
                value += (bar.close - value) * 2 / (n + 1)
                known = max(known, bar.available_at)
            else:
                rows = [index.get(t - i * step) for i in reversed(range(size))]
                if None in rows:
                    if recursive:
                        break
                    continue
                known = max(row.available_at for row in rows)
                value = _ema(rows, n) if indicator == WINDOW else Decimal(sum(r.close for r in rows)) / n
            output[t] = (index[t].close, value, known)
    return output


class _V2Incremental(RulesEvaluator):
    def __init__(self, prior, branch):
        self.prior = prior
        self.cut = branch["revision"]["edits"][0]["time"]
        super().__init__(prior.spec, branch)

    def prepare(self):
        for node in self.spec["graph"]["nodes"]:
            tf = node["tf"]
            step = DURATIONS[tf]
            self.history[tf] = _tail(
                self.bars[tf],
                tf,
                node["indicator"],
                self.spec["parameters"][node["id"]],
                self.start,
                self.limit,
                self.prior.history[tf],
                ((self.cut - 1) // step + 1) * step,
            )


def _meaning(tick):
    # Snapshot identity changes for every row. Compare the actual observations, not that identity.
    return (
        tick["state"],
        [(p["state"], p["actual"], p["available_at"]) for p in tick["trace"]],
        [node.get("state") for node in tick.get("nodes", [])],
    )


def compare(spec, data, branch, until):
    parent = _verified(data)
    h = _verified(branch)
    r = branch.get("revision", {})
    if (
        parent != r.get("parent")
        or spec["symbol"] != r.get("symbol")
        or type(until) != int
        or not r["edits"][-1]["time"] <= until <= epoch(data["clock"])
        or until % 900
    ):
        raise ValueError("invalid_revision_context")
    if revise(data, r["symbol"], r["edits"], r["known_at"]) != branch:
        raise ValueError("invalid_lineage")
    if spec["schema_version"] == "2.0.0":
        old = evaluator(spec, data)
        checkpoint = _V2Incremental(old, branch)
        full = evaluator(spec, branch)
    elif spec["schema_version"] in ("3.0.0","3.1.0"):
        from .orbit_ast import TreeEvaluator

        old = TreeEvaluator(spec, data)
        checkpoint = TreeEvaluator(spec, branch, prior=old)
        full = TreeEvaluator(spec, branch)
    else:
        raise ValueError("unsupported_revision_version")
    step = DURATIONS[spec.get("cadence", NATIVE)]
    old_hashes = []
    new_hashes = []
    incremental = []
    changes = []
    for t in range(old.start, until + 1, step):
        before = old.step(t)
        after = full.step(t)
        old_hashes.append(digest(before))
        new_hashes.append(digest(after))
        incremental.append(digest(checkpoint.step(t)))
        if _meaning(before) != _meaning(after):
            changes.append(
                {
                    "time": t,
                    "before": before["state"],
                    "after": after["state"],
                    "before_hash": old_hashes[-1],
                    "after_hash": new_hashes[-1],
                    "kind": "RETRACT"
                    if before["state"] == "TRUE" and after["state"] != "TRUE"
                    else "SUPERSEDES",
                }
            )
    if incremental != new_hashes:
        raise ValueError("revision_parity_failure")
    return dict(
        r,
        hash=h,
        until=until,
        version=old.version,
        before_hash=digest(old_hashes),
        after_hash=digest(new_hashes),
        incremental_hash=digest(incremental),
        changes=changes,
        changed_count=len(changes),
    )
