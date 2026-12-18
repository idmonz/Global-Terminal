"""v3 acceptance. Do not redefine the legacy v2 held sample-and-hold cross."""

import json
from copy import deepcopy
from decimal import Decimal, localcontext
from itertools import product

import pytest

from lib.orbit_ast import CAPABILITIES, checked, engine_id, evaluator, example, migrate
from lib.orbit_data import digest, epoch, read_dataset
from lib.orbit_revision import compare, revise
from lib.orbit_rules import draft
from lib.orbit_strategy import TEMPLATE


def group(name, kind, *children, **kwargs):
    return dict(id=name, type=kind, children=list(children), **kwargs)


def threshold(name, price=1, tf="15m", op="above"):
    return group(
        name,
        "compare",
        {"id": name + "a", "type": "field_ref", "tf": tf, "field": "close", "unit": "ticks"},
        {"id": name + "b", "type": "literal", "unit": "ticks", "value": price},
        op=op,
    )


def rehash(data):
    data["provenance"]["dataset_hash"] = digest({k: v for k, v in data.items() if k != "provenance"})
    return data


def test_canonical_validator_and_roundtrip():
    spec = example()
    assert checked(spec) == checked(json.loads(json.dumps(dict(reversed(list(spec.items()))))))
    assert checked(spec)["hash"] != checked(dict(spec, version=2))["hash"]
    assert len(CAPABILITIES["types"]) >= 12
    assert "v3" in engine_id(spec)
    bad = threshold("bad")
    bad["children"][1].update(type="field_ref", tf="4h", field="open")
    del bad["children"][1]["value"]
    cyclic = group("x", "not")
    cyclic["children"].append(cyclic)
    deep = threshold("y")
    for n in range(8):
        deep = group("deep" + str(n), "not", deep)
    for root in [
        bad,
        cyclic,
        deep,
        group("g", "all", threshold("same"), threshold("same")),
        group("x", "not"),
        group("z", "within", threshold("ok"), bars=97),
        group("z", "sequence", threshold("ok"), bars=1),
        group("z", "all", *[threshold("n" + str(i)) for i in range(22)]),
        threshold("a", True),
        threshold("a", 1.2),
        threshold("a", float("nan")),
        threshold("a", tf="1m"),
        threshold("a", op="exec"),
        dict(threshold("q"), unit="currency"),
        dict(threshold("s"), type="exec"),
        dict(threshold("s"), type=[]),
    ]:
        with pytest.raises(ValueError, match="root"):
            checked(dict(spec, root=root))
    for key, value in [
        ("version", True),
        ("symbol", "QQQ"),
        ("title", "https://"),
        ("cadence", "5m"),
        ("requires", {}),
        ("strategy_id", "__proto__"),
        ("dataset", "abc"),
    ]:
        with pytest.raises(ValueError):
            checked(dict(spec, **{key: value}))


def test_unknown_gate_truth_all_any_not():
    data = read_dataset()
    t = data["instruments"]["BTCUSDT"]["series"]["15m"][0][0]
    options = ["FALSE", "UNKNOWN", "TRUE"]
    for kind, a, b in product(["all", "any"], range(3), range(3)):

        def item(key, n):
            return threshold(key, tf="4h") if n == 1 else threshold(key, op="below" if not n else "above")

        root = group("n", "not", group("g", kind, item("one", a), item("two", b)))
        tick = evaluator(dict(example(), root=root), data).step(t)
        assert tick["logic"] == options[2 - (min(a, b) if kind == "all" else max(a, b))]
        assert tick["state"] == ("UNKNOWN" if 1 in (a, b) else tick["logic"])


def test_v2_migration_cross_oracle_and_late_bar():
    data = read_dataset()
    s = draft(TEMPLATE, "rule-audit")
    s["graph"]["nodes"][0]["op"] = "crosses-above"
    legacy = evaluator(s, data)
    held = [r["trace"][0]["state"] for r in legacy.replay(legacy.limit)]
    assert held.count("TRUE") == 128
    rows = data["instruments"][s["symbol"]]["series"]["4h"]
    # Independent direct geometric-weight form of a truncated 3N EMA.
    with localcontext() as ctx:
        ctx.prec = 60
        a = Decimal(2) / 9
        above = []
        for i in range(23, len(rows)):
            tail = [r[4] for r in rows[i - 23 : i + 1]]
            mean = sum(tail[:8]) * ((1 - a) ** 16) / 8 + sum(
                c * a * (1 - a) ** j for j, c in enumerate(tail[:7:-1])
            )
            above.append(tail[-1] > mean)
        oracle = [rows[i + 23][0] for i in range(1, len(above)) if above[i] and not above[i - 1]]
    assert len(oracle) == 8
    spec = migrate(s, "rule-edges")
    cross = spec["root"]["children"][0]
    e = evaluator(dict(spec, root=group("s", "state", cross)), data)
    assert [r["state"] for r in e.replay(e.limit)] == held
    edge = dict(spec, root=group("e", "edge", cross))
    engine = evaluator(edge, data)
    results = engine.replay(engine.limit)
    ticks = [r for r in results if r["state"] == "TRUE"]
    assert [epoch(r["time"]) for r in ticks] == oracle
    assert len({r["events"][0] for r in ticks}) == 8
    assert [epoch(r["event_sources"][0]["sources"][0]["close_time"]) for r in ticks] == oracle
    first = oracle[0]
    assert engine.step(first) == ticks[0]
    delayed = deepcopy(data)
    delayed["availability"] = {s["symbol"]: {str(first): [first, first + 1, first + 901]}}
    e = evaluator(edge, rehash(delayed))
    assert [e.step(first + i * 900)["state"] for i in range(4)] == ["UNKNOWN", "UNKNOWN", "TRUE", "FALSE"]
    assert e.step(first + 1800)["trace"][0]["close_time"] == ticks[0]["time"]
    delayed["availability"][s["symbol"]][str(first)] = [first + 100, first + 1, first + 901]
    with pytest.raises(ValueError):
        evaluator(edge, rehash(delayed))


def test_temporal_windows_consume_once_and_reset():
    data = read_dataset()
    rows = data["instruments"]["BTCUSDT"]["series"]["15m"]
    t = rows[300][0]
    for i, p in enumerate([5, 5, 15, 5, 25, 5, 25, 5, 15, 5, 5, 25]):
        rows[300 + i][1:5] = [p, p, p, p]
    # sequence of distinct equality bands with lag <= 2; a second B cannot reuse A.
    a = group("a", "edge", group("ag", "all", threshold("above", 10), threshold("below", 20, op="below")))
    b = group("b", "edge", threshold("big", 20))
    data = rehash(data)
    within = evaluator(dict(example(), root=group("w", "within", a, bars=2)), data)
    sequence = evaluator(dict(example(), root=group("s", "sequence", a, b, bars=2)), data)
    for i in range(1, 12):
        assert (within.step(t + i * 900)["state"] == "TRUE") == (i in [2, 3, 8, 9])
        assert (sequence.step(t + i * 900)["state"] == "TRUE") == (i == 4)


@pytest.mark.parametrize(
    "symbol,cadence", [("BTCUSDT", "15m"), ("ETHUSDT", "1h"), ("SOLUSDT", "4h"), ("BTCUSDT", "1d")]
)
def test_batch_step_correction_and_prefix(symbol, cadence):
    data = read_dataset()
    s = dict(example(), symbol=symbol, cadence=cadence)
    if cadence != "15m":
        s["root"] = group("abc", "not", threshold("close", 1, tf=cadence))
    e = evaluator(s, data)
    cut = e.limit - 7 * 86400
    ticks = e.replay(e.limit)
    assert e.replay(cut) == [r for r in ticks if epoch(r["time"]) <= cut]
    assert all(e.step(epoch(row["time"])) == row for row in ticks)
    if cadence == "15m":
        assert any(r["state"] == "TRUE" for r in ticks)
    with pytest.raises(ValueError):
        e.step(e.limit + 900)
    changed = revise(data, symbol, [{"time": cut, "close": 1}], e.limit + 1)
    diff = compare(s, data, changed, e.limit)
    assert diff["incremental_hash"] == diff["after_hash"]
    assert diff["changed_count"] and all(c["time"] >= cut for c in diff["changes"])
    corrected = evaluator(s, changed)
    assert [r["state"] for r in corrected.replay(cut - 1)] == [r["state"] for r in e.replay(cut - 1)]
    assert e.step(e.limit) == ticks[-1]


def test_structural_schema_example_and_limits():
    from scripts.export_strategy_v3_schema import OUTPUT, schema

    s = json.loads(OUTPUT.read_bytes())
    assert s == schema() and checked(s["examples"][0]) == checked(example())
    assert s["properties"]["requires"]["const"] == CAPABILITIES["requires"]


def test_three_strategies_two_versions_same_radar_and_lab_inputs(tmp_path):
    from lib.orbit_simulator import simulate
    from lib.setup_radar import SetupRadar

    db = tmp_path / "three.db"
    radar = SetupRadar(db)
    settings = {
        "cash": 10000,
        "fraction_bps": 5000,
        "fee_bps": 10,
        "slippage_bps": 5,
        "hold_bars": 8,
        "split": radar.end - 86400,
    }
    for i, symbol in enumerate(["BTCUSDT", "ETHUSDT", "SOLUSDT"]):
        spec = dict(example(), symbol=symbol, strategy_id=f"rule-editor-{i}")
        if i == 1:
            spec.update(
                cadence="1h",
                root=group(
                    "two",
                    "any",
                    threshold("range", 340000, tf="1h"),
                    threshold("prior", 335000, tf="4h", op="below"),
                ),
            )
        if i == 2:
            spec.update(
                cadence="4h",
                root=group(
                    "seq",
                    "sequence",
                    group("a", "edge", threshold("base", 14000, tf="4h")),
                    group("b", "edge", threshold("peak", 14500, tf="4h")),
                    bars=20,
                ),
            )
        v1 = radar.publish("A", checked(spec))
        v2 = radar.publish("A", checked(dict(spec, version=2, root=group("inverse", "not", spec["root"]))))
        assert v1 != v2
        for version in (v1, v2):
            aid = radar.activate("A", version, 0)["id"]
            scan = radar.scan("A", 1440)
            window = next(x for x in scan["windows"] if x["id"] == aid)
            replay = radar.replay("A", version, radar.end)
            lab = simulate(version["spec"], radar.data, radar.end, settings)
            assert replay["trace_hash"] == window["trace_hash"] == lab["trace_hash"]
            radar.disable("A", aid)
        assert len(SetupRadar(db).history("A", spec["strategy_id"], 0)["items"]) == 2
    assert len(radar.overview("A")["library"]) == 6
    assert not radar.overview("B")["library"]


def test_sequence_needs_a_later_rising_event_and_carries_both_source_times():
    data = read_dataset()
    rows = data["instruments"]["BTCUSDT"]["series"]["15m"]
    for i, p in enumerate([5, 10, 10, 10, 5, 10, 20, 20, 20]):
        rows[i][1:5] = [p, p, p, p]

    def sequence(price):
        root = group("seq", "sequence", threshold("a", 7), threshold("b", price), bars=2)
        return evaluator(dict(example(), root=root), rehash(data)).replay(rows[8][0])

    assert all(row["state"] == "FALSE" for row in sequence(7))
    result = sequence(12)
    assert [i for i, r in enumerate(result) if r["state"] == "TRUE"] == [6]
    refs = result[6]["event_sources"][0]["sources"]
    assert [epoch(src["close_time"]) for src in refs] == [rows[5][0], rows[6][0]]
