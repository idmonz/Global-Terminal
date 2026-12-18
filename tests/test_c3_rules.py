from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from decimal import Decimal, localcontext
from itertools import product

import pytest

from lib.orbit_data import digest, read_dataset
from lib.orbit_rules import (
    RECURSIVE,
    SIMPLE,
    checked,
    combine,
    draft,
    evaluator,
    negate,
)
from lib.orbit_strategy import TEMPLATE, validate_spec
from lib.setup_radar import RadarError, SetupRadar, identity


def strategy():
    s = draft(TEMPLATE, "rule-confluence")
    trend, trigger = s["graph"]["nodes"]
    trend.update(indicator=SIMPLE)
    trigger.update(indicator=RECURSIVE, op="below")
    s["graph"]["root"] = "ANY"
    return s


def test_graph_truth_and_identity():
    for a, b in product(("TRUE", "UNKNOWN", "FALSE"), repeat=2):
        scale = ["FALSE", "UNKNOWN", "TRUE"]
        assert combine("ALL", [a, b]) == scale[min(scale.index(a), scale.index(b))]
        assert combine("ANY", [a, b]) == scale[max(scale.index(a), scale.index(b))]
        assert negate(a) == scale[2 - scale.index(a)]
    s = strategy()
    assert checked(s) == checked(dict(reversed(list(s.items()))))
    renamed = dict(s, title="Renamed", version=2)
    assert identity(renamed) == identity(s) and checked(s) != checked(renamed)
    for field, bad in [
        ("version", True),
        ("title", "https://invalid.test"),
        ("parameters", {"bias": 2.0, "trigger": 5}),
        ("symbol", "NVDA"),
        ("requires", {}),
        ("strategy_id", "orbit-ema"),
    ]:
        with pytest.raises(ValueError):
            checked(dict(s, **{field: bad}))
    for field, bad in [
        ("op", "eval"),
        ("indicator", "CHOCH"),
        ("tf", "1m"),
        ("not", 1),
        ("unit", "USD"),
        ("ref", "trigger"),
        ("id", "trigger"),
    ]:
        invalid = strategy()
        invalid["graph"]["nodes"][0][field] = bad
        with pytest.raises(ValueError):
            checked(invalid)
    c = strategy()
    c["graph"]["nodes"].append(c)
    with pytest.raises(ValueError):
        checked(c)


def test_migration_and_seed_oracle():
    data = read_dataset()
    original = evaluator(TEMPLATE, data)
    converted = evaluator(draft(TEMPLATE, "rule-legacy"), data)
    assert [r["state"] for r in original.replay(original.limit)] == [
        r["state"] for r in converted.replay(converted.limit)
    ]
    e = evaluator(strategy(), data)
    rows = data["instruments"]["BTCUSDT"]["series"]["15m"]
    with localcontext() as ctx:
        ctx.prec = 65
        mean = Decimal(sum(r[4] for r in rows[:12])) / 12
        for i, row in enumerate(rows[12:], 12):
            mean = (11 * mean + 2 * row[4]) / 13
            tick = e.step(row[0])
            assert abs(Decimal(tick["trace"][1]["actual"]["average"]) - mean) < Decimal("1e-25")
            if i < 143:
                assert tick["state"] == "UNKNOWN"
    higher = data["instruments"]["BTCUSDT"]["series"]["4h"]
    assert (
        Decimal(e.step(e.limit)["trace"][0]["actual"]["average"])
        == Decimal(sum(x[4] for x in higher[-8:])) / 8
    )
    t = rows[700][0]
    old = e.step(t)
    e.bars["15m"][t + 900] = replace(e.bars["15m"][t + 900], close=1)
    e.prepare()
    assert e.step(t) == old
    e.bars["15m"][t] = replace(e.bars["15m"][t], available_at=t + 1)
    e.prepare()
    assert e.step(t)["state"] == "UNKNOWN"
    del e.bars["15m"][t]
    e.prepare()
    assert e.step(e.limit)["state"] == "UNKNOWN"
    with pytest.raises(ValueError):
        evaluator(strategy(), dict(data, clock="2026-06-13T00:00:00Z"))


def test_two_ids_isolation_and_parity(tmp_path):
    s = SetupRadar(tmp_path / "studio.db")
    v = checked(strategy())
    one = validate_spec(TEMPLATE)
    s.activate("A", one, 0)
    s.publish("A", v)
    a = s.activate("A", v, 0)
    with pytest.raises(RadarError):
        s.activate("B", v, 0)
    with pytest.raises(RadarError):
        s.replay("B", v, s.end)
    assert s.overview("B")["library"] == []
    replay = s.replay("A", v, s.end)
    assert s.overview("A")["events"] == []
    scan = s.scan("A", 1440)
    assert scan["evaluated"] == 2880
    window = next(w for w in scan["windows"] if w["id"] == a["id"])
    assert replay["trace_hash"] == window["trace_hash"]
    steps = evaluator(strategy(), s.data)
    assert digest([digest(steps.step(t)) for t in range(s.start, s.end + 1, 900)]) == window["trace_hash"]
    assert s.evidence("A", a["id"], s.end, 1)["overlay"] == replay["entry"]["overlay"]
    before = s.overview("A")
    s.replay("A", v, s.end - 900)
    assert before == s.overview("A")

    def publish(i):
        try:
            return s.publish("A", checked(dict(strategy(), version=2, title="Alternative " + str(i))))
        except RadarError as e:
            assert e.code == "version_conflict"

    with ThreadPoolExecutor(2) as pool:
        assert len([v for v in pool.map(publish, [1, 2]) if v]) == 1
    for n in range(3, 14):
        s.publish("A", checked(dict(strategy(), version=n)))
    assert s.history("A", "rule-confluence", 0)["next"] == 6
    assert len(s.history("A", "rule-confluence", 6)["items"]) == 5
    assert not s.history("B", "rule-confluence", 0)["items"]
    assert s.scan("A", 1440)["dedup"] == 2
    s.erase("A")
    assert s.overview("A")["library"] == []
