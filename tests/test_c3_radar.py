"""Network-free research ledger regressions."""

import json
from concurrent.futures import ThreadPoolExecutor

import pytest

from lib.orbit_data import digest, epoch, read_dataset
from lib.orbit_strategy import TEMPLATE, Evaluator, validate_spec
from lib.setup_radar import RadarError, SetupRadar, classify


def test_state_priority():
    assert classify("UNKNOWN", "TRUE", enabled=False) == "INACTIVE"
    assert classify("UNKNOWN", "FALSE") == "BLOCKED_DATA"
    assert classify("FALSE", "TRUE") == "WATCHING"
    assert classify("TRUE", "FALSE") == "DEVELOPING"
    assert classify("TRUE", "TRUE") == "CONFIRMED"


def test_ledger(tmp_path):
    store = SetupRadar(tmp_path / "demo.db")
    a = store.activate("a", validate_spec(TEMPLATE), 0)
    assert a["state"] == "WATCHING"
    assert store.scan("a", 1440)["evaluated"] == 1440
    assert store.scan("a", 1440)["evaluated"] == 0


def test_atomic_recovery_parity_and_dedup(tmp_path):
    path = tmp_path / "restart.db"
    data = read_dataset()
    store = SetupRadar(path, data)
    a = store.activate("a", validate_spec(TEMPLATE), 0)

    def fail(t):
        if t == store.start + 900:
            raise RuntimeError("simulated process failure before commit")

    with pytest.raises(RuntimeError):
        store.scan("a", 1440, hook=fail)
    with pytest.raises(RadarError, match="cancelled"):
        store.scan("a", 1440, cancel=lambda: True)
    assert store.overview("a")["items"][0]["cursor"] is None
    assert not store.overview("a")["events"]
    assert store.scan("a", 16)["blocked"] == 16
    assert store.scan("a", 10, until=store.start)["dedup"] == 1
    with ThreadPoolExecutor(2) as pool:
        runs = list(pool.map(lambda _: SetupRadar(path, data).scan("a", 1440), range(2)))
    assert sum(r["evaluated"] for r in runs) == 1424
    assert sum(r["dedup"] for r in runs) == 1
    from lib.research_workspace_db import get_connection

    with get_connection(path) as db:
        observed = [json.loads(r[0]) for r in db.execute("SELECT body FROM radar_step ORDER BY t")]
    expected = Evaluator(TEMPLATE, data).replay(store.end)
    assert [x["trace_hash"] for x in observed] == [digest(x) for x in expected]
    assert all(x["truth"] == y["state"] for x, y in zip(observed, expected))
    e = store.overview("a")["events"][0]
    store.acknowledge("a", e["id"])
    reopened = SetupRadar(path)
    old = reopened.overview("a")
    assert old["events"][0]["read"]
    assert reopened.scan("a", 1440)["events"] == 0
    assert reopened.overview("a")["events"] == old["events"]
    assert reopened.overview("a")["items"] == old["items"]
    assert reopened.overview("a", old["next"])["events"][0]["seq"] < old["next"]
    assert a["id"] == e["activation"]


def test_corrections_append_without_cursor_change(tmp_path):
    from dataclasses import astuple

    from lib.orbit_data import aggregate, unpack

    store = SetupRadar(tmp_path / "audit.db")
    a = store.activate("a", validate_spec(TEMPLATE), 0)
    store.scan("a", 1440)
    initial = store.overview("a")
    event = next(e for e in initial["events"] if e["kind"] == "CONFIRMED")
    t = epoch(event["time"])
    before = store.trace("a", a["id"], t)
    revised = read_dataset()
    series = revised["instruments"]["BTCUSDT"]["series"]
    series["15m"] = [r for r in series["15m"] if r[0] != t]
    native = unpack(revised, "BTCUSDT", "15m")
    for tf in ("1h", "4h", "1d"):
        series[tf] = [list(astuple(r)[:6]) for r in aggregate(native, tf, store.end)]
    revised["provenance"].update(
        revision=2, dataset_hash=digest({k: v for k, v in revised.items() if k != "provenance"})
    )
    result = store.reconcile("a", a["id"], t, revised, t + 900)
    assert result["state"] == "BLOCKED_DATA"
    assert store.reconcile("a", a["id"], t, revised, t + 900) == result
    assert store.trace("a", a["id"], t) == before
    assert store.trace("a", a["id"], t, 2) == result
    now = store.overview("a")
    assert now["items"] == initial["items"]
    assert now["events"][0]["kind"] == "RETRACT" and now["events"][0]["supersedes"] == event["id"]


def test_isolation_replacement_and_cooldown(tmp_path):
    from lib.setup_radar import TABLES, transition

    store = SetupRadar(tmp_path / "tenant.db")
    v = validate_spec(TEMPLATE)
    a = store.activate("a", v, 3)
    assert store.activate("a", v, 3) == a
    store.scan("a", 1)
    event = store.overview("a")["events"][0]
    for fn, args in [
        (store.disable, [a["id"]]),
        (store.trace, [a["id"], store.start]),
        (store.acknowledge, [event["id"]]),
    ]:
        with pytest.raises(RadarError, match="not_found"):
            fn("b", *args)
    for table in TABLES:
        assert store.export_page("b", table, 0)["rows"] == []
    store.erase("b")
    newer = validate_spec(dict(TEMPLATE, version=2))
    x = store.activate("a", newer, 0, a["id"])
    assert x["replaces"] == a["id"]
    assert store.overview("a")["items"][1]["state"] == "INACTIVE"
    assert transition("CONFIRMED", "CONFIRMED", 1800, 900, 0) is None
    assert transition("WATCHING", "CONFIRMED", 1800, 900, 2) == "COOLDOWN"
    assert transition("WATCHING", "CONFIRMED", 2700, 900, 2) == "CONFIRMED"
    store.erase("a")
    assert not store.overview("a")["items"]


def test_loopback_api_guest_and_account(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from backend.api.radar_local import local_app

    monkeypatch.setenv("GLOBAL_TERMINAL_LOCAL_AUTH_ENABLED", "true")
    app = local_app(tmp_path / "api.db", test_accounts=True)
    a, b, g = [TestClient(app) for _ in range(3)]
    path = "/api/account/radar"
    origin = {"Origin": "http://testserver", "X-Radar": "manual"}
    v = validate_spec(TEMPLATE)
    body = {"action": "activate", "version": v, "cooldown": 0, "replace": None}
    assert g.post(path, json=body, headers=origin).status_code == 401
    token = g.post(path, json={"action": "open"}, headers=origin).json()["csrf"]
    hg = {**origin, "X-CSRF-Token": token}
    assert g.post(path, json=body, headers=origin).status_code == 403
    assert g.post(path, json=body, headers=hg).status_code == 200
    assert g.post(path, json=dict(body, tenant="a"), headers=hg).status_code == 422
    for payload in [
        {"action": "scan", "bars": False, "until": None},
        {"action": "list", "before": -1},
        dict(body, cooldown=1.5),
    ]:
        assert g.post(path, json=payload, headers=hg).status_code == 422
    assert g.post(path, json=dict(body, extra="x" * 17000), headers=hg).status_code == 413
    assert g.get(path).status_code == 405
    for client, alias in [(a, "analyst-a"), (b, "analyst-b")]:
        assert (
            client.post("/api/account/local-session", json={"alias": alias}, headers=origin).status_code
            == 201
        )
    ha = {**origin, "X-CSRF-Token": a.cookies.get("gt_csrf")}
    hb = {**origin, "X-CSRF-Token": b.cookies.get("gt_csrf")}
    assert a.post(path, json=body, headers=origin).status_code == 403
    assert a.post(path, json=body, headers=ha).status_code == 403
    assert (
        a.put(
            "/api/account/preferences/research-versions-v1",
            json={"value": {"versions": [v]}, "expected_version": 0},
            headers=ha,
        ).status_code
        == 200
    )
    aid = a.post(path, json=body, headers=ha).json()["id"]
    assert (
        a.post(path, json={"action": "scan", "bars": 2, "until": None}, headers=ha).json()["evaluated"] == 2
    )
    assert b.post(path, json={"action": "disable", "id": aid}, headers=hb).status_code == 404
    assert b.post(path, json={"action": "list", "before": 0}, headers=hb).json()["items"] == []
    snapshot = a.post(path, json={"action": "list", "before": 0}, headers=ha).json()
    event = snapshot["events"][0]
    trace = {"action": "trace", "id": aid, "t": epoch(event["time"]), "revision": 1}
    assert a.post(path, json=trace, headers=ha).json()["activation"] == aid
    assert b.post(path, json=trace, headers=hb).status_code == 404
    assert b.post(path, json={"action": "ack", "event": event["id"]}, headers=hb).status_code == 404
    assert not b.post(path, json={"action": "export", "table": "radar_step", "after": 0}, headers=hb).json()[
        "rows"
    ]
    assert b.post(path, json={"action": "erase", "confirm": "ERASE_LOCAL_RADAR"}, headers=hb).json()["erased"]
    assert a.post(path, json={"action": "list", "before": 0}, headers=ha).json() == snapshot
    assert (
        a.post(
            path,
            content='{"action":"list","before":0,"before":0}',
            headers={**ha, "Content-Type": "application/json"},
        ).status_code
        == 422
    )
    assert (
        a.post(
            path,
            json={"action": "scan", "bars": 1, "until": None},
            headers={**ha, "Origin": "https://invalid.test"},
        ).status_code
        == 403
    )
    assert g.post(path, json={"action": "list", "before": 0}, headers=hg).json()["items"][0]["id"] != aid
    assert a.post("/api/account/signout", headers=ha).status_code == 200
    assert a.post(path, json={"action": "disable", "id": aid}, headers=ha).status_code == 401
    resumed = TestClient(local_app(tmp_path / "api.db", test_accounts=True))
    resumed.post("/api/account/local-session", json={"alias": "analyst-a"}, headers=origin)
    new_header = {**origin, "X-CSRF-Token": resumed.cookies.get("gt_csrf")}
    assert resumed.post(path, json={"action": "list", "before": 0}, headers=new_header).json() == snapshot
    assert resumed.post(path, json=trace, headers=ha).status_code == 403


def test_offline_migration_restore(tmp_path):
    from lib.research_workspace_db import get_connection
    from scripts.radar_workspace import clone

    path = tmp_path / "old.db"
    with get_connection(path) as db:
        db.execute("CREATE TABLE prior(id TEXT)")
        db.execute("INSERT INTO prior VALUES('preserved')")
    upgraded = tmp_path / "new.db"
    clone(path, upgraded, True)
    with pytest.raises(FileExistsError):
        clone(path, upgraded)
    repo = SetupRadar(upgraded)
    repo.activate("A", validate_spec(TEMPLATE), 0)
    repo.scan("A", 2)
    restored = tmp_path / "restored.db"
    clone(upgraded, restored)
    assert SetupRadar(restored).overview("A") == repo.overview("A")
    for target in [path, upgraded, restored]:
        with get_connection(target) as db:
            assert db.execute("SELECT id FROM prior").fetchone()[0] == "preserved"
            assert bool(db.execute("SELECT name FROM sqlite_master WHERE name='radar_step'").fetchone()) == (
                target != path
            )


def test_late_higher_close_and_recovery(tmp_path):
    from dataclasses import replace

    repo = SetupRadar(tmp_path / "late.db")
    engine = Evaluator(TEMPLATE, repo.data)
    now = repo.end - 14400
    bar = engine.bars["4h"][now]
    expected = engine.step(now)
    engine.bars["4h"][now] = replace(bar, available_at=now + 1)
    assert engine.step(now)["state"] == "UNKNOWN"
    assert engine.step(now + 900)["state"] != "UNKNOWN"
    engine.bars["4h"][now] = bar
    assert engine.step(now) == expected
    assert engine.step(repo.end + 900)["state"] == "UNKNOWN"


def test_boundaries_and_bad_windows(tmp_path):
    s = SetupRadar(tmp_path / "bounded.db")
    for b in (-1, 0, False, 1.2, 1441):
        with pytest.raises(RadarError):
            s.scan("A", b)
    for t in [s.end + 900, False, s.start - 900, s.start + 1]:
        with pytest.raises(RadarError):
            s.scan("A", 1, until=t)
    for i in range(6):
        s.activate("A", validate_spec(dict(TEMPLATE, version=i + 1)), 0)
    with pytest.raises(RadarError, match="activation_quota"):
        s.activate("A", validate_spec(dict(TEMPLATE, version=7)), 0)
    assert s.scan("A", 1)["evaluated"] == 6
