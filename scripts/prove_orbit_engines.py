"""Emit reproducible synthetic-only NEXT engine evidence to stdout, without opening a user database."""

import json
import platform
import statistics
import sys
from collections import Counter
from pathlib import Path
from time import perf_counter

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lib.orbit_ast import CAPABILITIES, checked, evaluator, example, migrate
from lib.orbit_data import CRYPTO, digest, epoch, read_dataset
from lib.orbit_revision import compare, revise
from lib.orbit_rules import RECURSIVE, draft
from lib.orbit_simulator import simulate
from lib.orbit_strategy import TEMPLATE
from scripts.export_strategy_v3_schema import OUTPUT, schema


def _crosses(data, end):
    legacy = draft(TEMPLATE, "rule-audit")
    legacy["graph"]["nodes"][0]["op"] = "crosses-above"
    held = [
        tick["trace"][0]
        for tick in evaluator(legacy, data).replay(end)
        if tick["trace"][0]["state"] == "TRUE"
    ]
    spec = migrate(legacy, "rule-edge")
    spec["root"] = {"id": "once", "type": "edge", "children": [spec["root"]["children"][0]]}
    stream = evaluator(spec, data).replay(end)
    events = [tick["event_sources"][0] for tick in stream if tick["state"] == "TRUE"]
    assert len(held) == 128 and len(events) == 8
    assert sorted({t["close_time"] for t in held}) == [e["sources"][0]["close_time"] for e in events]
    return {"held": len(held), "edges": len(events), "events": events, "spec": spec}


def _summary(spec, data, branch, end):
    diff = compare(spec, data, branch, end)
    changes = diff.pop("changes")
    before = evaluator(spec, data)
    after = evaluator(spec, branch)
    probes = []
    t = branch["revision"]["edits"][0]["time"]
    for at in [t - 900, t, t + 900, t + 14400, end]:
        p = before.step(at)
        q = after.step(at)
        probes.append(
            {
                "time": at,
                "original": p["state"],
                "corrected": q["state"],
                "before": [x["actual"] for x in p["trace"]],
                "after": [x["actual"] for x in q["trace"]],
            }
        )
    return {
        "spec": checked(spec),
        "revision": diff,
        "effects": dict(Counter(x["kind"] for x in changes)),
        "state_changes": sum(x["before"] != x["after"] for x in changes),
        "changes_hash": digest(changes),
        "first_change": changes[0] if changes else None,
        "last_change": changes[-1] if changes else None,
        "probes": probes,
    }


def _lab(spec, data, end):
    settings = {
        "cash": 10000,
        "fraction_bps": 5000,
        "fee_bps": 10,
        "slippage_bps": 5,
        "hold_bars": 8,
        "split": end - 5 * 86400,
    }
    run = simulate(spec, data, end, settings)
    run["curve_hash"] = digest(run.pop("curve"))
    return run


def _benchmark(data, end):
    seconds = []
    rows = 0
    ids = []
    for _ in range(5):
        start = perf_counter()
        count = 0
        hashes = []
        for symbol in CRYPTO:
            e = evaluator(dict(example(), symbol=symbol), data)
            hashes.append(digest([digest(t) for t in e.replay(end)]))
            count += ((end - e.start) // e.cadence) + 1
        seconds.append(perf_counter() - start)
        rows = count
        ids.append(digest(hashes))
    assert len(set(ids)) == 1 and rows == 4320
    return {
        "work": "3 v3 specs (4 predicates each), 3 SIM symbols, compile + replay + hash, no DB or HTTP",
        "python": platform.python_version(),
        "os": platform.system(),
        "machine": platform.machine(),
        "rows_per_run": rows,
        "identical_digest": ids[0],
        "repetitions": len(seconds),
        "seconds": seconds,
        "median_seconds": statistics.median(seconds),
        "p95_nearest_rank_seconds": max(seconds),
    }


def prove():
    data = read_dataset()
    end = epoch(data["clock"])
    t = data["instruments"]["BTCUSDT"]["series"]["1d"][6][0]
    branch = revise(data, "BTCUSDT", [{"time": t, "close": 1}], end + 1)
    v2 = draft(TEMPLATE, "rule-cascade")
    for node in v2["graph"]["nodes"]:
        node.update(indicator=RECURSIVE, op="above")
    spec = example()
    assert json.loads(OUTPUT.read_bytes()) == schema()
    rollups = {}
    for tf in CAPABILITIES["frames"]:
        a, b = (
            next(r for r in d["instruments"]["BTCUSDT"]["series"][tf] if r[0] == t) for d in (data, branch)
        )
        rollups[tf] = {"before": a, "after": b}
    return {
        "mode": "Synthetic research only. Revised snapshot is hindsight at T+1, never an historical alert.",
        "dataset": data["provenance"],
        "end": end,
        "schema_hash": digest(schema()),
        "crosses": _crosses(data, end),
        "rollups": rollups,
        "v2": _summary(v2, data, branch, end),
        "v3": _summary(spec, data, branch, end),
        "baseline_lab": _lab(spec, data, end),
        "revised_lab": _lab(spec, branch, end),
        "benchmark": _benchmark(data, end),
    }


if __name__ == "__main__":
    print(json.dumps(prove(), ensure_ascii=False, allow_nan=False, indent=2))
