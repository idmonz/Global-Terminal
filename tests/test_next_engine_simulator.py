"""Research-only fills: hand arithmetic, conservative gaps, independent full-curve identities."""

from copy import deepcopy
from decimal import Decimal

import pytest

from lib.orbit_ast import evaluator, example
from lib.orbit_data import digest, epoch, iso, read_dataset
from lib.orbit_revision import revise
from lib.orbit_simulator import simulate

BASE = epoch("2026-06-01T00:00:00Z")
END = BASE + 4 * 900
S = {
    "cash": 100,
    "fraction_bps": 10000,
    "fee_bps": 0,
    "slippage_bps": 0,
    "hold_bars": 1,
    "split": BASE + 1800,
}


def fixture(gap=()):
    data = read_dataset()
    data["clock"] = iso(END)
    data["instruments"]["BTCUSDT"]["series"] = {
        "15m": [
            [BASE + i * 900, o, max(o, c) + 300, min(o, c) - 300, c, 50]
            for i, (o, c) in enumerate([(1000, 1000), (1000, 800), (1200, 1000), (1000, 1500)], 1)
            if i not in gap
        ]
    }
    data["provenance"]["dataset_hash"] = digest({k: v for k, v in data.items() if k != "provenance"})
    return data


def spec(threshold=1):
    return dict(
        example(),
        root={
            "type": "compare",
            "id": "ok",
            "op": "above",
            "children": [
                {"type": "field_ref", "id": "field", "field": "close", "unit": "ticks", "tf": "15m"},
                {"type": "literal", "id": "cut", "value": threshold, "unit": "ticks"},
            ],
        },
    )


def test_hand_ledger_boundary_and_split():
    run = simulate(spec(), fixture(), END, S)
    m = run["metrics"]
    buy, sell = run["ledger"]
    assert buy["time"] == buy["open_time"] == BASE + 900 and buy["bar_time"] == BASE + 1800
    assert sell["time"] == sell["open_time"] == BASE + 1800 and sell["bar_time"] == BASE + 2700
    assert buy["price"] == 10 and sell["price"] == 12 and buy["quantity"] == sell["quantity"] == 10
    assert [r["nav"] for r in run["curve"]] == [100, 80, 120, 120]
    assert (m["conditions"], m["signals"], m["orders"], m["fills"], m["trades"]) == (4, 1, 2, 2, 1)
    assert m["drawdown"] == 20 and m["exposure_pct"] == 25 and m["realized"] == 20
    assert run["split"]["is"]["return_pct"] == -20
    assert run["split"]["oos"]["return_pct"] == 50
    assert run["split"]["oos"]["trades"] == 1
    # Entry 1010 ticks, 1000 units, 101 fee. Exit 1188 ticks × 1000 less 118.80.
    charged = simulate(spec(), fixture(), END, dict(S, cash=10201, fee_bps=100, slippage_bps=100))
    a, b = charged["ledger"]
    assert (a["price"], a["quantity"], a["fee"], a["cash"]) == (10.1, 1000, 101, 0)
    assert (b["price"], b["fee"], b["cash"]) == (11.88, 118.8, 11761.2)
    assert charged["metrics"]["fees"] == 219.8 and charged["metrics"]["slippage"] == 220
    assert charged["metrics"]["realized"] == 1560.2 and charged["id"] != run["id"]


def test_lot_tick_rounding_conservative_and_no_credit():
    run = simulate(spec(), fixture(), END, dict(S, cash=1, fee_bps=1, slippage_bps=1))
    buy, sell = run["ledger"]
    assert buy["price"] == 10.01 and sell["price"] == 11.99
    assert 0 <= buy["cash"] < 0.00001002 and buy["quantity"] == 0.099890
    # Fee = ceil(0.099890 × 10.01 × 1 bp, 8 decimal places).
    assert buy["fee"] == 0.00009999
    too_small = simulate(spec(), fixture(), END, dict(S, cash=1, fraction_bps=1))
    assert too_small["ledger"][0]["quantity"] == 0.00001
    real = read_dataset()
    t = epoch(real["clock"])
    tiny = simulate(spec(), real, t, dict(S, split=t - 86400, cash=1, fraction_bps=1))
    assert tiny["ledger"][0]["reason"] == "BELOW_LOT_OR_TICK" and not tiny["metrics"]["fills"]


def test_no_trade_warmup_unfilled_end_and_mark_gap():
    assert not simulate(spec(99999), fixture(), END, S)["ledger"]
    blocked = simulate(example(), fixture(), END, S)
    assert not blocked["ledger"] and blocked["warmup"] == blocked["metrics"]["blocked"] == 4
    missing = simulate(spec(), fixture([2]), END, S)
    assert missing["metrics"]["fills"] == 0 and missing["ledger"][0]["reason"] == "MISSING_OR_LATE_BAR"
    exit_gap = simulate(spec(), fixture([3]), END, S)
    assert exit_gap["metrics"]["missing_marks"] == 1 and exit_gap["curve"][2]["nav"] is None
    assert exit_gap["metrics"]["drawdown"] is None
    assert exit_gap["ledger"][1]["status"] == "UNFILLED" and exit_gap["ledger"][2]["status"] == "FILLED"
    last = simulate(spec(1200), fixture(), END, S)
    assert last["ledger"][0]["reason"] == "END_OF_SAMPLE" and last["metrics"]["fills"] == 0
    open_position = simulate(spec(), fixture(), END, dict(S, hold_bars=8))
    assert open_position["metrics"]["realized"] == 0 and open_position["metrics"]["unrealized"] == 50
    assert open_position["metrics"]["trades"] == 0 and open_position["metrics"]["nav"] == 150


@pytest.mark.parametrize(
    "bad",
    [
        {"cash": False},
        {"cash": 0},
        {"fraction_bps": 10001},
        {"slippage_bps": -1},
        {"fee_bps": -200},
        {"hold_bars": 0},
        {"hold_bars": 1.0},
        {"split": END},
        {"stop": 10},
        {"target": 20},
        {"execution": "live"},
    ],
)
def test_forbidden_configuration(bad):
    with pytest.raises(ValueError):
        simulate(spec(), fixture(), END, {**S, **bad})


def test_out_of_range_cancellation_and_prefix():
    with pytest.raises(ValueError):
        simulate(spec(), fixture(), END + 900, S)
    with pytest.raises(ValueError, match="cancelled"):
        simulate(spec(), fixture(), END, S, cancel=lambda: True)
    data = fixture()
    revised = deepcopy(data)
    revised["instruments"]["BTCUSDT"]["series"]["15m"][-1][1:5] = [9000, 9000, 9000, 9000]
    revised["provenance"]["dataset_hash"] = digest({k: v for k, v in revised.items() if k != "provenance"})
    original = simulate(spec(), data, END, dict(S, hold_bars=8))
    after = simulate(spec(), revised, END, dict(S, hold_bars=8))
    assert original["curve"][:-1] == after["curve"][:-1]
    assert original["curve"][-1] != after["curve"][-1]
    assert simulate(spec(), data, END - 900, dict(S, hold_bars=8))["curve"] == original["curve"][:-1]


def test_numeric_oracle_full_replay_and_revision():
    data = read_dataset()
    end = epoch(data["clock"])
    config = dict(
        S, cash=10000, fraction_bps=5000, fee_bps=10, slippage_bps=5, hold_bars=8, split=end - 86400 * 5
    )
    strategy = example()
    run = simulate(strategy, data, end, config)
    assert run == simulate(strategy, data, end, config)
    engine = evaluator(strategy, data)
    assert run["trace_hash"] == digest([digest(r) for r in engine.replay(end)])
    d = lambda x: Decimal(str(x))
    peak = d(config["cash"])
    max_dd = 0
    for row in run["curve"]:
        nav = d(row["nav"])
        assert nav == d(row["cash"]) + d(row["quantity"]) * d(row["mark"])
        assert nav == d(config["cash"]) + d(row["realized"]) + d(row["unrealized"])
        peak = max(nav, peak)
        max_dd = max(max_dd, 100 * (1 - nav / peak))
    assert abs(max_dd - d(run["metrics"]["drawdown"])) < d("1e-10")
    ledger = run["ledger"]
    assert d(run["metrics"]["fees"]) == sum(d(x["fee"]) for x in ledger)
    assert d(run["metrics"]["realized"]) == sum(d(x["realized"]) for x in ledger)
    changed = revise(data, "BTCUSDT", [{"time": ledger[0]["time"], "close": 1}], end + 1)
    revised = simulate(strategy, changed, end, config)
    assert revised["mode"] == "REVISION_RESEARCH" and revised["known_at"] == end + 1
    assert revised["id"] != run["id"] and revised["metrics"] != run["metrics"]
    assert revised["curve"][:100] == run["curve"][:100]
