"""Hand-labelled structural witnesses on a tiny price lattice, independent of the SIM generator."""
from types import SimpleNamespace

import pytest

from lib.orbit_data import BarObservation
from lib.orbit_ict import structure
from lib.orbit_lineage import registry
from lib.orbit_structure import structure_index


def candle(i, high, low, close, reflect=False):
    t = 900 * i
    if reflect:
        high, low, close = 200 - low, 200 - high, 200 - close
    return BarObservation(t, close, high, low, close, 100, t, t, t)


@pytest.mark.parametrize("reflect", [False, True])
@pytest.mark.parametrize("delta", [9, 10])
def test_change_cooldown_and_pivot_lag(reflect, delta):
    # Pivot 2 confirmed at 3, broken at 4. Opposite pivot 3 broken at 5.
    prices = [(102, 96, 100), (110, 98, 100), (104, 90, 100),
              (115, 97, 112), (100, 80, 85)]
    prices.extend([(100, 83, 89)] * (delta - 1))
    prices.append((119, 87, 118))
    rows = {i * 900: candle(i, *v, reflect) for i, v in enumerate(prices, 1)}
    cfg = dict(structure("test", "15m", "CHOCH"), left=1, right=1)
    assert cfg["cooldown"] == 10
    cache = {}
    structure_index(cache, {"15m": rows}, cfg)
    events = next(iter(cache.values()))
    up, down = ("DOWN", "UP") if reflect else ("UP", "DOWN")
    assert ("BOS", up) not in events[2700][0]
    pivot = events[3600][0]["BOS", up]
    assert (pivot["origin"], pivot["confirmed"], pivot["time"]) == (1800, 2700, 3600)
    assert events[4500][0]["CHOCH", down]["origin"] == 2700
    last = events[900 * (5 + delta)][0]
    assert (("CHOCH", up) in last) == (delta == 10)
    assert (("COOLDOWN", up) in last) == (delta == 9)


@pytest.mark.parametrize("reflect", [False, True])
def test_zone_boundary_late_open_and_discontinuity(reflect):
    side = "DOWN" if reflect else "UP"
    zone = dict(kind="FVG", id="A", side=side, time=3600, available_at=3601,
                low=96 if reflect else 100, high=100 if reflect else 104)
    hourly = {3600: ({("FVG", side): zone},)}
    # Bar 5 began one second before knowledge. Its range cannot be used.
    rows = {i * 900: candle(i, 109, 99 if i == 5 else 102, 108, reflect) for i in range(4, 8)}
    engine = SimpleNamespace(bars={"15m": rows}, symbol="SIM", source="source", revision=1)
    result = registry(engine, hourly, 2)
    assert set(result) == {5400, 6300}
    touch, expired = result[5400][0], result[6300][0]
    assert touch["kind"] == "RETEST" and touch["first_touch"]
    assert expired["kind"] == "EXPIRED" and expired["zone_id"] == touch["zone_id"]
    assert expired["id"] != touch["id"] and touch["parents"] == [touch["zone_id"]]
    del rows[4500]
    assert registry(engine, hourly, 2) == {}
