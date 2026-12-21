"""Compare incremental corrections against independently rebuilt UTC rollups and Decimal recurrences."""

from copy import deepcopy
from decimal import Decimal, localcontext
from itertools import groupby

import pytest

from lib.orbit_data import DURATIONS, digest, epoch, read_dataset
from lib.orbit_revision import compare, revise, snapshot_at
from lib.orbit_rules import RECURSIVE, checked, draft, evaluator
from lib.orbit_strategy import TEMPLATE
from lib.research_workspace_db import get_connection
from lib.setup_radar import SetupRadar


def ledger(path, aid):
    with get_connection(path) as db:
        return digest(
            [
                tuple(r)
                for r in db.execute(
                    "SELECT t,trace_hash FROM radar_step WHERE owner=? AND activation=? ORDER BY t",
                    ("A", aid),
                )
            ]
        )


SYMBOL = "BTCUSDT"


def v2():
    s = draft(TEMPLATE, "rule-cascade")
    for node in s["graph"]["nodes"]:
        node.update(indicator=RECURSIVE, op="above")
    return s


def series(data):
    return data["instruments"][SYMBOL]["series"]


def oracle_rollup(native, step):
    for bucket, group in groupby(native, key=lambda b: (b[0] - 1) // step):
        bars = list(group)
        if len(bars) == step // 900:
            yield [
                (bucket + 1) * step,
                bars[0][1],
                max(b[2] for b in bars),
                min(b[3] for b in bars),
                bars[-1][4],
                sum(b[5] for b in bars),
            ]


def assert_aggregate(data):
    for tf in ["1h", "4h", "1d"]:
        assert list(oracle_rollup(series(data)["15m"], DURATIONS[tf])) == series(data)[tf]


def test_v2_cascade_tail_frozen_radar_and_restart(tmp_path):
    path = tmp_path / "research.db"
    radar = SetupRadar(path)
    spec = v2()
    version = checked(spec)
    radar.publish("A", version)
    a = radar.activate("A", version, 0)
    radar.scan("A", 1440)
    event = radar.overview("A")["events"][0]
    radar.acknowledge("A", event["id"])
    original = radar.overview("A")
    baseline = ledger(path, a["id"])
    data = radar.data
    t = series(data)["1d"][6][0]
    edit = [{"time": t, "close": 1}]
    before = deepcopy(data)
    new = revise(data, SYMBOL, edit, radar.end + 1)
    assert data == before
    assert_aggregate(new)
    result = compare(spec, data, new, radar.end)
    assert {a["tf"] for a in result["affected"]} == set(DURATIONS)
    assert result["incremental_hash"] == result["after_hash"] != result["before_hash"]
    assert result["changed_count"] > 0 and all(c["time"] >= t for c in result["changes"])
    assert any(c["kind"] == "RETRACT" for c in result["changes"])
    original_engine, corrected = evaluator(spec, data), evaluator(spec, new)
    for tf, n in [("15m", 12), ("4h", 8)]:
        with localcontext() as ctx:
            ctx.prec = 70
            closes = series(new)[tf]
            mean = Decimal(sum(r[4] for r in closes[:n])) / n
            for r in closes[n:]:
                mean = (mean * (n - 1) + r[4] * 2) / (n + 1)
                assert abs(corrected.history[tf][r[0]][1] - mean) < Decimal("1e-24")
            assert original_engine.history[tf][t][1] != corrected.history[tf][t][1]
            assert original_engine.history[tf][t - DURATIONS[tf]] == corrected.history[tf][t - DURATIONS[tf]]
    restored = SetupRadar(path)
    assert restored.overview("A") == original
    assert ledger(path, a["id"]) == baseline
    assert compare(spec, restored.data, new, radar.end) == result


def test_branch_visibility_conflicts_and_atomicity():
    data = read_dataset()
    end = epoch(data["clock"])
    early = series(data)["15m"][3][0]
    edits = [{"time": early, "close": 1}, {"time": end - 900, "close": 2}]
    b = revise(data, SYMBOL, edits, end + 1)
    assert b == revise(data, SYMBOL, edits, end + 1)
    c = revise(b, SYMBOL, [{"time": early, "close": 2}], end + 2)
    assert_aggregate(c)
    for cutoff, expected in [(end, data), (end + 1, b), (end + 2, c)]:
        assert snapshot_at([data, b, c], cutoff) == expected
    d = revise(data, SYMBOL, [{"time": early, "close": 3}], end + 2)
    with pytest.raises(ValueError):
        snapshot_at([data, b, d], end + 2)
    for invalid in [
        [],
        edits[::-1],
        edits + edits,
        edits[:1],
        [{"time": early + 1, "close": 9}],
        [{"time": end + 900, "close": 1}],
        [{"time": early, "close": False}],
    ]:
        with pytest.raises(ValueError):
            revise(b, SYMBOL, invalid, end + 2)
    with pytest.raises(ValueError):
        revise(b, SYMBOL, [{"time": early, "close": 2}], end + 1)
    assert compare(v2(), data, b, end)["changed_count"]
    assert compare(v2(), b, c, end)["incremental_hash"] == compare(v2(), b, c, end)["after_hash"]


def test_gap_backfill_requires_complete_bar():
    data = read_dataset()
    end = epoch(data["clock"])
    rows = series(data)["15m"]
    t, o, h, l, c, v = rows.pop(512)
    for tf in ["1h", "4h", "1d"]:
        series(data)[tf] = list(oracle_rollup(rows, DURATIONS[tf]))
    data["provenance"]["dataset_hash"] = digest({k: v for k, v in data.items() if k != "provenance"})
    assert evaluator(v2(), data).step(end)["state"] == "UNKNOWN"
    with pytest.raises(ValueError):
        revise(data, SYMBOL, [{"time": t, "close": c}], end + 1)
    b = revise(data, SYMBOL, [{"time": t, "open": o, "high": h, "low": l, "close": c, "volume": v}], end + 1)
    assert_aggregate(b)
    assert evaluator(v2(), b).step(end)["state"] != "UNKNOWN"
    result = compare(v2(), data, b, end)
    assert result["changed_count"] and result["incremental_hash"] == result["after_hash"]
