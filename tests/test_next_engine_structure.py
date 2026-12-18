"""Confirmed pivot timing and local structure vocabulary on closed synthetic observations."""

from dataclasses import replace

import pytest

from lib.orbit_ast import evaluator, example
from lib.orbit_data import BarObservation, digest, epoch, iso, read_dataset
from lib.orbit_structure import PIVOT_HIGH, PIVOT_LOW, structure_events

START = epoch("2026-06-01T00:00:00Z")


def observations():
    return [
        BarObservation(t, c, h, l, c, 100, t, t, t)
        for i, (h, l, c) in enumerate(
            [
                (8, 4, 6),
                (9, 5, 7),
                (12, 6, 8),
                (9, 5, 6),
                (10, 3, 5),
                (13, 5, 8),
                (11, 6, 7),
                (15, 6, 14),
                (14, 1, 2),
            ]
        )
        if (t := START + (i + 1) * 900)
    ]


def detect(rows, t, minimum=3):
    return structure_events(rows, "15m", t, left=2, right=2, min_gap=minimum)


def test_strict_confirmation_no_repaint_or_repeated_break():
    rows = observations()
    t = lambda i: rows[i].close_time
    events = detect(rows, t(8))
    for i in range(len(rows)):
        assert detect(rows, t(i)) == detect(rows[: i + 1], t(i))
        assert detect(rows, t(i)) == [e for e in events if e["time"] <= t(i)]
    assert [(x["kind"], x["origin"], x["time"]) for x in events if x["kind"] in [PIVOT_HIGH, PIVOT_LOW]] == [
        (PIVOT_HIGH, t(2), t(4)),
        (PIVOT_LOW, t(4), t(6)),
    ]
    assert [(x["kind"], x["side"], x["time"]) for x in events if x["kind"] in ("SWEEP", "BOS", "CHOCH")] == [
        ("SWEEP", "UP", t(5)),
        ("BOS", "UP", t(7)),
        ("CHOCH", "DOWN", t(8)),
    ]
    assert not any(x["kind"] in ("SWEEP", "BOS", "CHOCH") for x in detect(rows, t(8), 6))
    tied = rows[:5]
    tied[3] = replace(tied[3], high=12)
    assert not detect(tied, t(4))
    delayed = rows.copy()
    delayed[3] = replace(delayed[3], available_at=t(6))
    assert not detect(delayed, t(5))
    assert detect(delayed, t(6))[0]["available_at"] == t(6)
    assert not detect(rows[:2] + rows[3:6], t(5))
    with pytest.raises(ValueError):
        detect(rows, t(8), False)


def test_fvg_three_closes_and_full_fill():
    rows = observations()[:5]
    rows[2] = replace(rows[2], open=14, high=15, low=12, close=14)
    rows[3] = replace(rows[3], open=10, high=12, low=9, close=11)
    events = detect(rows, rows[-1].close_time)
    gaps = [x for x in events if x["kind"].startswith("FVG")]
    assert gaps[0]["kind"] == "FVG" and (gaps[0]["low"], gaps[0]["high"]) == (8, 12)
    assert gaps[0]["time"] == rows[2].close_time
    assert gaps[1]["kind"] == "FVG_INVALIDATED" and gaps[1]["time"] == rows[4].close_time


def test_pivot_indicator_and_sweep_ast():
    rows = observations()
    data = read_dataset()
    data["clock"] = iso(rows[-1].close_time)
    data["instruments"]["BTCUSDT"]["series"]["15m"] = [
        [b.close_time, b.open, b.high, b.low, b.close, b.volume] for b in rows
    ]
    data["provenance"]["dataset_hash"] = digest({k: v for k, v in data.items() if k != "provenance"})

    def cmp(field, op):
        return {
            "id": field,
            "type": "compare",
            "op": op,
            "children": [
                {"id": field + "_value", "type": "field_ref", "tf": "15m", "field": field, "unit": "ticks"},
                {
                    "id": field + "_pivot",
                    "type": "indicator_ref",
                    "tf": "15m",
                    "indicator": PIVOT_HIGH,
                    "period": 2,
                    "unit": "ticks",
                },
            ],
        }

    root = {"id": "sweep", "type": "all", "children": [cmp("high", "above"), cmp("close", "below")]}
    e = evaluator(dict(example(), root=root), data)
    result = e.replay(e.limit)
    assert [r["state"] for r in result[:6]] == ["UNKNOWN"] * 4 + ["FALSE", "TRUE"]
    actual = result[5]["trace"][0]["actual"]
    assert actual["right_pivot_origin"] == iso(rows[2].close_time)
    assert actual["right_pivot_confirmed"] == iso(rows[4].close_time)
    assert actual["right"] == "12"
