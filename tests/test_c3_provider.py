from dataclasses import asdict, replace

import pytest

from lib.orbit_data import read_dataset
from lib.orbit_provider import (
    IngestionLedger,
    ProviderCapability,
    ProviderRightsRegistry,
    ingest,
)

CAP = ProviderCapability()
DATA = read_dataset()["instruments"]["BTCUSDT"]["series"]["15m"][:160]
FIRST, LAST = DATA[0][0], DATA[-1][0]


def fixture(now=LAST, mutate=lambda page: None):
    def fetch(first, last, *, timeout):
        assert timeout == 3
        page = {
            "source": CAP.source,
            "instrument": asdict(CAP.instrument),
            "clock": now,
            "bars": [[r[0] - 900, *r, r[0], r[0], r[0]] for r in DATA if first <= r[0] <= last],
        }
        mutate(page)
        return 200, page

    return fetch


def test_rights_deny_before_transport():
    for cap in [
        replace(CAP, source="binance-spot"),
        replace(CAP, source="other"),
        replace(CAP, mode="live"),
        replace(CAP, instrument=replace(CAP.instrument, product="perpetual")),
    ]:
        with pytest.raises(PermissionError):
            ingest(cap, lambda *a: pytest.fail("attempted network"), FIRST, LAST, LAST)
    for action in ["commercial", "redistribution", "arbitrary"]:
        with pytest.raises(PermissionError):
            ProviderRightsRegistry().require(CAP, [action])


def test_utc_aggregate_prefix_and_oracle(tmp_path):
    db = IngestionLedger(tmp_path / "ledger.db")
    assert db.collect("A", CAP, fixture(), FIRST, LAST, LAST) == 1
    assert db.collect("A", CAP, fixture(), FIRST, LAST, LAST) == 1
    assert db.read("B", CAP, FIRST, LAST, LAST) is None
    assert db.read("A", CAP, FIRST, LAST, LAST - 1) is None
    v = db.read("A", CAP, FIRST, LAST, LAST)
    assert len(v["pages"]) == 2 and v["eligible"]
    for k, n in [("4h", 16), ("1h", 4)]:
        expected = []
        for i in range(0, len(DATA), n):
            group = DATA[i : i + n]
            expected.append(
                [
                    group[-1][0],
                    group[0][1],
                    max(x[2] for x in group),
                    min(x[3] for x in group),
                    group[-1][4],
                    sum(x[5] for x in group),
                ]
            )
        assert [list(r.values())[:6] for r in v["derived"][k]] == expected
    assert db.read("A", CAP, FIRST, LAST, LAST + 900)["stale"]

    def revise(p):
        if p["bars"][-1][1] == LAST:
            p["bars"][-1][6] += 1
            p["bars"][-1][7:] = [LAST + 15] * 3

    assert db.collect("A", CAP, fixture(LAST + 15, revise), FIRST, LAST, LAST + 15) == 2
    assert db.read("A", CAP, FIRST, LAST, LAST) == v
    newer = db.read("A", CAP, FIRST, LAST, LAST + 15)
    assert newer["supersedes"] == v["dataset_id"] != newer["dataset_id"]
    assert newer["derived"]["4h"][:-1] == v["derived"]["4h"][:-1]
    assert newer["derived"]["4h"][-1]["available_at"] == LAST + 15
    with pytest.raises(ValueError):
        db.collect("A", CAP, fixture(LAST + 1), FIRST, LAST, LAST + 1)


def test_gap_blocks_htf(tmp_path):
    db = IngestionLedger(tmp_path / "gaps.db")
    db.collect("A", CAP, fixture(mutate=lambda p: p["bars"].pop(2)), FIRST, LAST, LAST)
    row = db.read("A", CAP, FIRST, LAST, LAST)
    assert not row["eligible"] and len(row["gaps"]) == 2
    assert len(row["derived"]["4h"]) == 8 and len(row["derived"]["1h"]) == 38


@pytest.mark.parametrize(
    "mutate",
    [
        lambda p: p.update(source="unknown"),
        lambda p: p["instrument"].update(product="perp"),
        lambda p: p.update(clock=LAST + 31),
        lambda p: p["bars"].reverse(),
        lambda p: p["bars"].__setitem__(3, p["bars"][1]),
        lambda p: p["bars"][0].__setitem__(0, FIRST),
        lambda p: p["bars"][0].__setitem__(6, -1),
        lambda p: p["bars"][0].__setitem__(5, 0),
        lambda p: p["bars"][0].__setitem__(3, float("nan")),
        lambda p: p["bars"][0].__setitem__(2, True),
        lambda p: p["bars"][0].__setitem__(9, LAST + 1),
    ],
)
def test_fail_closed(mutate):
    with pytest.raises(ValueError):
        ingest(CAP, fixture(mutate=mutate), FIRST, LAST, LAST)


def test_rate_limits_and_failures(tmp_path):
    calls = []
    pauses = []

    def flaky(*a, **kw):
        calls.append(a)
        if len(calls) == 1:
            return 429, {"retry_after": 2}
        if len(calls) == 2:
            raise TimeoutError
        return fixture()(*a, **kw)

    db = IngestionLedger(tmp_path / "retry.db")
    assert db.collect("A", CAP, flaky, FIRST, LAST, LAST, pause=pauses.append) == 1
    assert pauses == [2, 0.5] and len(calls) == 4
    assert db.collect("A", CAP, fixture(), FIRST, LAST, LAST) == 1
    with pytest.raises(ConnectionError):
        db.collect("A", CAP, lambda *a, **kw: (500, {}), FIRST, LAST, LAST + 900, pause=pauses.append)
    assert not db.read("A", CAP, FIRST, LAST, LAST + 900)["eligible"]
    with pytest.raises(ValueError):
        ingest(CAP, fixture(), FIRST, LAST + 900, LAST)
