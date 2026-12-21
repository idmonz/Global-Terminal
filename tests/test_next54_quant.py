import json
import pytest
from lib.orbit_quant import DEFAULT, EXAMPLES, Experiment, contract, dataset
from lib.orbit_data import read_dataset, digest
from lib.orbit_revision import revise
from lib.orbit_data import BarObservation


def bar(i, x):
    t = i * 900
    return BarObservation(t, x * 100, (x + 1) * 100, (x - 1) * 100, x * 100, 100, t, t, t)


def spec(formulas, symbol="BTCUSDT"):
    return dict(
        schema="4.0.0",
        history="1440",
        symbol=symbol,
        title="Untitled",
        policy=DEFAULT,
        formulas=formulas,
    )


def run(study, feed, chunk=0):
    engine = Experiment(study, feed)
    rows = []
    for i in range(engine.total):
        rows.append(engine.tick())
        if chunk and (i + 1) % chunk == 0:
            engine = Experiment(study, feed, json.loads(json.dumps(engine.checkpoint())))
    return engine.metrics(), rows


@pytest.mark.parametrize("name", list(EXAMPLES))
def test_research(name):
    data = read_dataset()
    study = contract(spec(EXAMPLES[name]))
    feed = dataset(data, "BTCUSDT")
    m, rows = run(study, feed)
    assert (m, rows) == run(study, feed, 73)
    print(name, m["trades"], m["unknown"], m["trace"])
    assert m["trades"] > 0 and m["unknown"] > 0
    assert m["nav"] == pytest.approx(DEFAULT["cash"] + m["realized"] + m["unrealized"])
    alt = contract(spec(dict(EXAMPLES[name], entry="close < -1")))
    assert run(alt, feed)[0]["fills"] == 0
    t = feed["last"] - 50 * 900
    branch = revise(
        data, "BTCUSDT", [dict(time=t, close=feed["series"]["15m"][t].close + 1)], feed["last"] + 1
    )
    revised = dataset(branch, "BTCUSDT")
    trial = run(study, revised)
    assert trial == run(study, revised, 31)
    assert trial[0]["trace"] != m["trace"]
    assert all(a["values"] == b["values"] for a, b in zip(rows, trial[1]) if a["t"] < t)


def small(prices, forms, **policy):
    study = contract(dict(spec(forms), policy=dict(DEFAULT, **policy)))
    feed = dict(
        source=digest(prices),
        symbol="BTCUSDT",
        known=0,
        first=900,
        last=len(prices) * 900,
        series={"15m": {i * 900: bar(i, p) for i, p in enumerate(prices, 1) if p}},
    )
    return run(study, feed, 2)


def test_known_exit_when_entry_unknown_and_lot_conservation():
    forms = dict(entry="close > sma(close, 3)", exit="close < 100")
    m, rows = small([100, 101, 102, 103, None, 90, 88, 87], forms, cash=1000)
    buy, sell = [o for r in rows for o in r["orders"]]
    assert rows[5]["conflict"] and rows[5]["values"]["entry"] is None
    assert sell["trigger"] == "STOP_CLOSE_TRIGGER" and sell["bar_time"] == 6300
    assert buy["position_id"] == sell["position_id"]
    assert (buy["price"], sell["price"]) == (103.06, 87.95)
    lots = 500 * 10**8 * 10000 // (10306 * 10010)
    balance = 1000 * 10**8 + lots * (8795 - 10306) - sum((p * lots + 999) // 1000 for p in (10306, 8795))
    assert m["cash"] == m["nav"] == balance / 1e8
    assert m["drawdown"] is None and m["trades"] == 1
    m, rows = small([100, 101, 102, 103, None, 90, 88, 87], forms, stop_bps=0)
    assert rows[5]["trigger"] == "EXIT_AST"


def test_unfilled_and_known_counts():
    f = dict(entry="close > 10", exit="close < 10")
    m, rows = small([11, None, 20, 9, 11], f)
    assert m["unfilled"] == 2 and m["fills"] == 0
    assert rows[1]["orders"][0]["reason"] == "MISSING_OR_LATE_BAR"
    assert rows[-1]["orders"][0]["reason"] == "END_OF_SAMPLE"
    m, _ = small([11, 12, 8, 7, 11, 12, 8, 7], f, fee_bps=0, slippage_bps=0, stop_bps=0)
    assert m["trades"] == 2 and m["fills"] == 4
    m, _ = small([100000, 100000], f, cash=1, fraction_bps=1)
    assert m["fills"] == 0 and m["unfilled"] == 1
