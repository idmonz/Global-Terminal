from dataclasses import replace
import json
import pytest
from lib.orbit_data import CLOCK, CRYPTO, aggregate, build, canonical, epoch, read_dataset, unpack, visible


def test_orbit_reproducible_coverage_and_alignment():
    data = read_dataset()
    assert canonical(build()) == canonical(data)
    assert len(data["instruments"]) == 13
    for s, item in data["instruments"].items():
        assert item["native"] == ("15m" if s in CRYPTO else "1d")
        for tf in item["series"]:
            bars = unpack(data, s, tf)
            assert bars[-1].close_time == epoch(CLOCK)
            if s in CRYPTO:
                assert bars == aggregate(unpack(data, s, "15m"), tf, epoch(CLOCK))
    old = build("2026-06-11T17:19:00+09:00")
    for s, item in old["instruments"].items():
        for tf in item["series"]:
            assert unpack(old, s, tf) == visible(unpack(data, s, tf), tf, epoch(old["clock"]))


def test_missing_late_corrections_and_dst():
    assert epoch("2026-11-01T01:30:00-05:00") - epoch("2026-11-01T01:30:00-04:00") == 3600
    with pytest.raises(ValueError):
        epoch("2026-06-16")
    bars = unpack(read_dataset(), "BTCUSDT", "15m")[:16]
    t = bars[-1].close_time
    assert bars[0].open_time(900) % 14400 == 0
    assert not aggregate(bars, "4h", t-1)
    assert not aggregate(bars[1:], "4h", t)
    late = [replace(bars[0], available_at=t+1), *bars[1:]]
    assert not aggregate(late, "4h", t)
    assert aggregate(late, "4h", t+1)[0].available_at == t+1
    for invalid in (bars[::-1], bars + bars[-1:]):
        with pytest.raises(ValueError):
            visible(invalid, "15m", t)
    for kw in (dict(low=0), dict(high=3), dict(volume=-1), dict(open=float("nan")),
               dict(close_time=t-4), dict(available_at=t-5), dict(volume=None)):
        with pytest.raises(ValueError):
            visible([replace(bars[-1], **kw)], "15m", t)
    assert visible([], "15m", t) == []


def test_unversioned_revision_rejected(tmp_path):
    data = read_dataset()
    data["instruments"]["BTCUSDT"]["series"]["15m"][9][4] += 1
    p = tmp_path / "corrupt.json"
    p.write_bytes(json.dumps(data).encode())
    with pytest.raises(ValueError):
        read_dataset(p)
