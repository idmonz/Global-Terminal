import pytest
from lib.orbit_formula import compile_graph, Runner
from lib.orbit_data import BarObservation


def bar(i, x, v=100, late=0):
    t = i * 900
    return BarObservation(t, x * 100, (x + 1) * 100, (x - 1) * 100, x * 100, v, t, t, t + late)


def values(formula, prices, volumes=None):
    g = compile_graph({"line": formula, "entry": "close > 0", "exit": "close < 0"})
    r = Runner(g)
    return [
        r.step(i * 900, {"15m": bar(i, x, volumes[i - 1] if volumes else 100) if x else None})["line"]
        for i, x in enumerate(prices, 1)
    ]


def test_seed_gap_and_hand_values():
    assert values("ema(close,3)", [1, 2, 3, 6, None, 4]) == [None, None, 2, 4, None, None]
    assert values("rma(close,3)", [1, 2, 3, 5])[-1] == 3
    assert values("wma(close,3)", [1, 2, 3])[-1] == pytest.approx(14 / 6)
    assert values("rsi(close,2)", [1, 2, 3, 2, 1]) == [None, None, 100, 50, 25]
    assert values("rsi(close,2)", [2, 2, 2])[-1] == 50
    assert values("rsi(close,2)", [4, 3, 2])[-1] == 0
    assert values("atr(2)", [1, 5]) == [None, 3.5]
    assert values("bb(close,3,2).upper", [1, 2, 3])[-1] == pytest.approx(2 + 2 * (2 / 3) ** 0.5)
    assert values("bb(close,3,2).pctb", [3, 3, 3])[-1] is None
    assert values("zscore(volume,2)", [1, 1])[-1] is None
    assert values("volume / sma(volume,2)", [1, 2], [0, 0])[-1] is None


@pytest.mark.parametrize(
    "bad",
    [
        "close + volume",
        "lag(close,-1)",
        "__import__('os')",
        "close.__class__",
        "ema(close,0)",
        "4 ** 12",
        "close > h4(close)",
        "1e999",
        "macd(close,9,3,2).line",
        "open('file')",
        "bb(close,4,2).fake",
        "[1]",
        "ema(close,99999)",
        "close > volume",
        "1/0 > 2 and close",
    ],
)
def test_reject(bad):
    with pytest.raises(ValueError):
        compile_graph({"line": bad, "entry": "close > 0", "exit": "close < 1"})


def test_all_functions_and_partition():
    from lib.orbit_formula import registry
    import json

    for key, meta in registry()["items"].items():
        expr = meta["example"]
        graph = compile_graph({"line": expr, "entry": "close >= open", "exit": "volume != 0"})
        r = Runner(graph)
        eligible = 0
        for i in range(1, 402):
            b = bar(i, 100 + (i % 11), i + 1)
            if key == "anchored":
                from dataclasses import replace

                t = 1780272000 + i * 900
                b = replace(b, close_time=t)
            t = b.close_time
            frames = {"15m": b, "4h": b}
            if i % 37 == 0:
                copy = Runner(graph, json.loads(json.dumps(r.state)))
                expected = copy.step(t, frames)
            v = r.step(t, frames)
            eligible += int(v["line"] is not None)
            if i % 37 == 0:
                assert v == expected and r.state == copy.state
        assert eligible, key
    assert (
        compile_graph({"entry": "close >= -0.1", "exit": "volume == 0"})["hash"]
        == compile_graph({"exit": "volume==0.0", "entry": "(close>=-0.10)"})["hash"]
    )
    with pytest.raises(ValueError):
        compile_graph({"entry": "exit", "exit": "entry"})


def test_independent_ports_and_temporal():
    prices = [1, 2, 3, 5, 4]
    # fast period 2 starts 1.5, slow 3 starts 2, signal 2 starts on fourth close
    for field, expected in [("line", 2 / 3), ("signal", 7 / 12), ("hist", 1 / 12)]:
        assert values("macd(close,2,3,2)." + field, prices)[3] == pytest.approx(expected)
    for field, expected in [("middle", 2), ("upper", 4), ("lower", 0), ("pctb", 0.75), ("width", 2)]:
        assert values("bb(close,2,2)." + field, [1, 3])[-1] == expected
    assert values("channel(2).upper", [1, 2, 8])[-1] == 3
    assert values("stoch(2,2).d", [1, 2, 3])[-1] == pytest.approx(200 / 3)
    assert values("dmi(2).plus", [1, 2, 3])[-1] == 50
    assert values("dmi(2).minus", [1, 2, 3])[-1] == 0
    assert values("dmi(2).adx", [1, 2, 3, 4])[-1] == 100
    assert values("roc(close,2)", [2, 3, 1])[-1] == -50
    assert values("obv()", [1, 3, 2], [1, 10, 4]) == [0, 10, 6]
    assert values("vwap()", [1, 3, 2], [0, 10, 10]) == [None, 3, 2.5]
    assert values("anchored(900)", [1, 3, 2], [1, 10, 10]) == [None, 3, 2.5]
    assert values("sequence(close < 2, close >= 3, 2)", prices) == [False, False, True, False, False]
    assert values("latch(close < 2, close > 4, 3)", prices) == [True, True, True, False, False]
    assert values("cooldown(close > 0, 3)", prices) == [True, False, False, True, False]
    assert values("cross_up(close,2)", [1, None, 4])[-1] is None
    assert values("close < 0 and close > sma(close,8)", [1]) == [False]
    assert values("close > 0 or close > sma(close,8)", [1]) == [True]
    assert values("rsi(ema(close,2),2)", [1, 2, 3, 4])[-1] == 100
    assert values("pct(atr(2) / close)", [1, 5])[-1] == 70
    import math

    assert values("volatility(close,2)", [1, 2, 1])[-1] == pytest.approx(
        math.log(2) * 100 * math.sqrt(365 * 96)
    )


def test_no_partial_or_late_higher_bar():
    g = compile_graph(dict(entry="close > align(h4(close))", exit="close < 0"))
    r = Runner(g)
    for i in range(1, 50):
        out = r.step(i * 900, {"15m": bar(i, 4), "4h": bar(i, 2, late=int(i == 32))})
        assert out["entry"] is (True if 16 <= i < 32 or i >= 48 else None)


def test_13_new_audit_equivalents():
    for expr in (
        "rsi(close,14)",
        "macd(close,12,26,9).hist",
        "atr(14)",
        "bb(close,20,2).upper",
        "dmi(14).adx",
        "vwap()",
        "obv()",
        "volume",
        "close > align(h1(sma(close,3)))",
        "close >= 12",
        "-2.5",
        "ratio(0.125)",
        "high + low",
    ):
        assert values(expr, [1, 2]) is not None
