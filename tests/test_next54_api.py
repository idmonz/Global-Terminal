from concurrent.futures import ThreadPoolExecutor
import pytest
from backend.api.orbit_quant_api import quant
from backend.api.orbit_research import initialize, erase
from lib.orbit_quant import DEFAULT, EXAMPLES
from lib.setup_radar import SetupRadar, RadarError
from lib.research_workspace_db import get_connection


def test_user_job(tmp_path):
    db = tmp_path / "fixture.db"

    def req(op, user="A", stop=False, **args):
        return quant(SetupRadar(db), user, op, args, lambda: stop)

    initialize(SetupRadar(db))
    spec = dict(
        schema="4.0.0",
        history="1440",
        symbol="BTCUSDT",
        title="Test",
        policy=DEFAULT,
        formulas=EXAMPLES["EMA crossover"],
    )
    preview = req("preview", spec=spec)
    assert len(preview["rows"])==240 and not req("open")["versions"]
    version = req("publish", spec=spec)
    assert version["version"]==preview["version"]
    assert version["version"] == req("validate", spec=spec)["version"]
    j = req("activate", study=version["key"])
    k = j["key"]
    for user in ("B", "C"):
        with pytest.raises(RadarError):
            req("activate", user, study=version["key"])
        with pytest.raises(RadarError):
            req("run", user, job=k)
    with pytest.raises(RadarError):
        req("advance", job=k, count=40, revision=0, stop=True)
    assert req("run", job=k) == j

    def race(_):
        try:
            return req("advance", job=k, count=293, revision=0)
        except RadarError:
            return None

    with ThreadPoolExecutor(2) as threads:
        assert sum(x is not None for x in threads.map(race, [1, 2])) == 1
    assert req("pause", job=k, revision=1)["offset"] == 293
    with pytest.raises(RadarError):
        req("advance", job=k, count=10, revision=2)
    req("resume", job=k, revision=2)
    j = req("advance", job=k, count=1440, revision=3)
    assert j["status"] == "complete" and j["metrics"]["trades"] > 0
    at = 243
    proof = req("page", job=k, at=at)["rows"][3]
    with pytest.raises(RadarError):
        req("note", job=k, at=at, text="test", hash="0" * 64)
    note = req("note", job=k, at=at, text="test", hash=proof["hash"])
    with pytest.raises(RadarError):
        req("forget", "C", note=note["key"])
    q = req("branch", job=k, t=proof["t"], delta=1)
    j2 = req("advance", job=q["key"], count=2000, revision=0)
    assert j2["metrics"]["trace"] != j["metrics"]["trace"]
    assert req("run", job=k) == j
    assert req("open")["notes"] == [note]
    req("forget", note=note["key"])
    assert not req("open")["notes"]
    with get_connection(db) as conn:
        erase(conn, "A")
    assert req("open")["jobs"] == []
    with pytest.raises(RadarError):
        req("page", job=k, at=at)
