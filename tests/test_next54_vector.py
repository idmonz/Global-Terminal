"""Independent finite-vector references. No production windows, smoothing or checkpoints in oracle."""

from math import log, sqrt
from statistics import fmean, pstdev
import json

import pytest
from lib.orbit_data import BarObservation
from lib.orbit_formula import Runner, compile_graph


def decay(x, n, wilder=False):
    # Closed form of an SMA-seeded geometric series, not the engine recurrence.
    if len(x) < n:
        return None
    weight = 1 / n if wilder else 2 / (n + 1)
    return fmean(x[:n]) * (1 - weight) ** (len(x) - n) + sum(
        weight * v * (1 - weight) ** i for i, v in enumerate(reversed(x[n:]))
    )


def reference(x, v):
    n = 5
    tail = x[-n:]
    mu = fmean(tail)
    sd = pstdev(tail)
    diffs = [b - a for a, b in zip(x, x[1:])]
    macd = [decay(x[:i], 3) - decay(x[:i], 5) for i in range(5, len(x) + 1)]
    signal = decay(macd, 3)
    gains = decay([max(0, d) for d in diffs], 5, True)
    losses = decay([max(0, -d) for d in diffs], 5, True)
    true_ranges = [2] + [max(2, abs(d) + 1) for d in diffs]
    expected = {
        "sma(close,5)": mu,
        "ema(close,5)": decay(x, n),
        "rma(close,5)": decay(x, n, True),
        "wma(close,5)": sum(a * b for a, b in enumerate(tail, 1)) / 15,
        "std(close,5)": sd,
        "tr()": true_ranges[-1],
        "atr(5)": decay(true_ranges, n, True),
        "rsi(close,5)": 100 * gains / (gains + losses),
        "roc(close,5)": 100 * (x[-1] - x[-6]) / x[-6],
        "rvol(5)": v[-1] / fmean(v[-5:]),
        "zscore(volume,5)": (v[-1] - fmean(v[-5:])) / pstdev(v[-5:]),
        "volatility(close,5)": 100
        * sqrt(365 * 96)
        * pstdev([log(b) - log(a) for a, b in zip(x[-6:], tail)]),
        "vwap()": fmean(x, weights=v),
        "anchored(900)": fmean(x[1:], weights=v[1:]),
        "obv()": sum(size * ((d > 0) - (d < 0)) for size, d in zip(v[1:], diffs)),
        "macd(close,3,5,3).line": macd[-1],
        "macd(close,3,5,3).signal": signal,
        "macd(close,3,5,3).hist": macd[-1] - signal,
        "bb(close,5,2).middle": mu,
        "bb(close,5,2).upper": mu + 2 * sd,
        "bb(close,5,2).lower": mu - 2 * sd,
        "bb(close,5,2).width": 4 * sd / mu,
        "bb(close,5,2).pctb": (x[-1] - mu + 2 * sd) / (4 * sd),
        "channel(5).upper": max(x[-6:-1]) + 1,
        "channel(5).lower": min(x[-6:-1]) - 1,
        "channel(5).middle": (max(x[-6:-1]) + min(x[-6:-1])) / 2,
    }
    ks = [
        100 * (x[i] - min(x[i - 4 : i + 1]) + 1) / (max(x[i - 4 : i + 1]) - min(x[i - 4 : i + 1]) + 2)
        for i in range(len(x) - 3, len(x))
    ]
    expected["stoch(5,3).k"] = ks[-1]
    expected["stoch(5,3).d"] = fmean(ks)
    norm = decay(true_ranges[1:], 5, True)
    expected["dmi(5).plus"] = 100 * gains / norm
    expected["dmi(5).minus"] = 100 * losses / norm
    dx = []
    for i in range(5, len(diffs) + 1):
        pos = decay([max(0, d) for d in diffs[:i]], 5, True)
        neg = decay([max(0, -d) for d in diffs[:i]], 5, True)
        dx.append(100 * abs(pos - neg) / (pos + neg))
    expected["dmi(5).adx"] = decay(dx, 5, True)
    return expected


@pytest.mark.parametrize("revision", [0, 7])
def test_independent_reference(revision):
    x = [100 + (i**2 + 3 * i) % 17 for i in range(64)]
    x[30] += revision
    v = [(13 * i) % 41 for i in range(64)]
    refs = {j: reference(x[:j], v[:j]) for j in range(11, 65)}
    expressions = list(refs[11])
    for start in range(0, len(expressions), 10):
        names = {f"line{i}": e for i, e in enumerate(expressions[start : start + 10])}
        g = compile_graph(dict(names, entry="close > open", exit="close <= open"))
        r = Runner(g)
        for j, (value, size) in enumerate(zip(x, v), 1):
            t = j * 900
            bar = BarObservation(
                t, value * 100, (value + 1) * 100, (value - 1) * 100, value * 100, size, t, t, t
            )
            if j in (4, 13, 30, 32, 44):
                r = Runner(g, json.loads(json.dumps(r.state)))
            result = r.step(t, {"15m": bar})
            if j in refs:
                for key, formula in names.items():
                    assert result[key] == pytest.approx(refs[j][formula], abs=1e-8, rel=0), (j, formula)
    print("corrected ticks", revision * 100, len(expressions), "ports", len(refs), "closes")


def test_day_reset_missing_volume_and_stale():
    graph = compile_graph(
        dict(entry="close > open", exit="close < open", a="vwap()", b="rvol(2)", c="zscore(volume,2)")
    )
    runner = Runner(graph)
    for i, size in [(96, 5), (97, 4), (98, 0), (99, None), (100, 4)]:
        t = i * 900
        x = i * 100
        r = runner.step(t, {"15m": BarObservation(t, x, x, x, x, size, t, t, t)})
        assert r["a"] == {97: 97, 98: 97}.get(i)
        assert r["b"] == {97: pytest.approx(8 / 9), 98: 0}.get(i)
        assert r["c"] == {97: -1, 98: -1}.get(i)
