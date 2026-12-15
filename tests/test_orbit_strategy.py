from copy import deepcopy
from dataclasses import replace
import subprocess
import sys

import pytest

from lib.orbit_data import read_dataset, digest, epoch, canonical
from lib.orbit_strategy import Evaluator, TEMPLATE, validate_spec, run_request, require_append


def test_exact_schema_and_version_history():
    first = validate_spec(TEMPLATE)
    assert first == validate_spec(dict(reversed(list(TEMPLATE.items()))))
    for key, val in [("version", True), ("version", 1.0), ("intervals", ["1d"]), ("mode", "live"),
                     ("symbol", "AAPL"), ("ui", {}), ("dataset", "other"), ("strategy_id", "__import__('os')")]:
        with pytest.raises(ValueError):
            validate_spec({**TEMPLATE, key: val})
    for value in [1, -3, 21, True, None, float("nan"), float("inf"), "9", [], {}]:
        with pytest.raises(ValueError):
            validate_spec({**TEMPLATE, "parameters": {"bias": value, "trigger": 10}})
    for refs in [["root"], ["bias"]*100, ["missing"], [], None]:
        with pytest.raises(ValueError):
            validate_spec({**TEMPLATE, "graph": {**TEMPLATE["graph"], "refs": refs}})
    for key, val in [("indicator", "Python"), ("op", "below"), ("tf", "1d"), ("unit", "USD"), ("id", "bias")]:
        bad = deepcopy(TEMPLATE)
        bad["graph"]["nodes"][1][key] = val
        with pytest.raises(ValueError):
            validate_spec(bad)
    second = validate_spec({**TEMPLATE, "version": 2})
    assert first["hash"] != second["hash"]
    require_append([first], [first, second])
    for new in [[second], [], [first], [first, dict(second, hash="wrong")],
                [validate_spec(dict(TEMPLATE, symbol="SOLUSDT")), second]]:
        with pytest.raises(ValueError):
            require_append([first], new)


def test_every_prefix_matches_replay_and_restart():
    data = read_dataset()
    e = Evaluator(TEMPLATE, data)
    results = e.replay(e.limit)
    assert len(results) == 1440
    assert {r["state"] for r in results} == {"TRUE", "FALSE", "UNKNOWN"}
    prefix = Evaluator(TEMPLATE, data)
    prefix.bars = {"15m": {}, "4h": {}}
    for row in results:
        now = epoch(row["time"])
        for tf, bars in e.bars.items():
            if now in bars:
                prefix.bars[tf][now] = bars[now]
        assert prefix.step(now) == row
        assert epoch(row["trace"][0]["close_time"]) == now // 14400 * 14400
        assert all(not r["available_at"] or epoch(r["available_at"]) <= now for r in row["trace"])
    code = ("from lib.orbit_strategy import Evaluator,TEMPLATE;from lib.orbit_data import digest,read_dataset;"
            "e=Evaluator(TEMPLATE,read_dataset());print(digest(e.replay(e.limit)))")
    assert digest(results) == subprocess.check_output([sys.executable, "-c", code], text=True).strip()
    t = epoch(next(r for r in results if r["state"] == "TRUE")["time"])
    old = e.step(t)
    bars = e.bars["15m"]
    bars[t+900] = replace(bars[t+900], close=1)
    assert old == e.step(t) == e.step(t)
    bars[t] = replace(bars[t], available_at=t+1)
    assert e.step(t)["state"] == "UNKNOWN"
    del bars[t]
    assert e.step(t)["state"] == "UNKNOWN"
    assert e.step(e.limit+900)["state"] == "UNKNOWN"
    with pytest.raises(ValueError):
        e.step(t+1)


def test_local_replay_boundary():
    data = read_dataset()
    body = dict(action="replay", spec=TEMPLATE, history=[validate_spec(TEMPLATE)], asOf="2026-06-14T23:59:59.999Z")
    response = run_request(body, data)
    assert response["latest"]["time"] == "2026-06-14T23:45:00Z"
    assert run_request(dict(body, asOf="2026-05-01T00:00:00Z"), data)["latest"] is None
    for invalid in [dict(body, history=[]), dict(body, action="execute"), dict(body, tenant="other")]:
        with pytest.raises(ValueError):
            run_request(invalid, data)


def test_research_versions_account_isolation_and_restart(tmp_path, monkeypatch):
    pytest.importorskip("fastapi")
    from backend.api import app as api
    from fastapi.testclient import TestClient

    monkeypatch.setenv("GLOBAL_TERMINAL_LOCAL_AUTH_ENABLED", "true")
    db = tmp_path / "tenant.db"
    api.reset_identity_runtime_for_tests(db)
    app = api.create_app()
    path = "/api/account/preferences/research-versions-v1"
    origin = {"Origin": "http://testserver"}

    def login(alias):
        c = TestClient(app)
        assert c.post("/api/account/local-session", json={"alias": alias}, headers=origin).status_code == 201
        return c, {**origin, "X-CSRF-Token": c.cookies.get("gt_csrf")}

    a, ha = login("analyst-a")
    b, hb = login("analyst-b")
    first = validate_spec(TEMPLATE)
    body = dict(expected_version=0, value={"versions": [first]})
    assert a.put(path, json=body, headers=origin).status_code == 403
    assert a.put(path, json=body, headers=ha).status_code == 200
    assert b.get(path).status_code == 404
    assert b.put(path, json=dict(body, expected_version=1), headers=hb).status_code == 409
    assert a.put(path, json=dict(body, expected_version=1), headers=ha).status_code == 422
    second = validate_spec(dict(TEMPLATE, version=2))
    assert a.put(path, json=dict(expected_version=1, value={"versions": [first, second]}), headers=ha).status_code == 200
    api.reset_identity_runtime_for_tests(db)
    app = api.create_app()
    restored, _ = login("analyst-a")
    assert restored.get(path).json()["data"]["value"]["versions"] == [first, second]


def test_world_marker_contract():
    from scripts.export_orbit_world import markers
    from lib.orbit_data import ROOT
    assert canonical(markers()) == (ROOT/"static/orbit-world-v1.json").read_bytes().strip()
    for row in markers():
        assert not row["marker_id"] or row["marker_id"] == "marker:"+row["event_id"]
        assert epoch(row["timestamp"]) <= epoch(row["fetched_at"]) <= epoch(row["available_at"])
