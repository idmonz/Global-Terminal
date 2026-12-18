"""Local, isolated C1 preference contract. No hosted services."""
from pathlib import Path
import json
import zipfile
import pytest


def test_c1_local_account_boundaries(monkeypatch, tmp_path: Path):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient
    from backend.api import app as api

    monkeypatch.setenv("GLOBAL_TERMINAL_LOCAL_AUTH_ENABLED", "true")
    api.reset_identity_runtime_for_tests(tmp_path / "isolated.db")
    app = api.create_app()
    a, b = TestClient(app), TestClient(app)
    path = "/api/account/preferences/investor-profile-v1"
    origin = {"Origin": "http://testserver"}
    for client, alias in [(a, "analyst-a"), (b, "analyst-b")]:
        assert client.post("/api/account/local-session", json={"alias": alias}, headers=origin).status_code == 201
    ha = {**origin, "X-CSRF-Token": a.cookies.get("gt_csrf")}
    hb = {**origin, "X-CSRF-Token": b.cookies.get("gt_csrf")}
    schema = json.loads(Path("static/investor-profile-v1.json").read_text())
    value = schema["valid"]
    for bad in [{"assets": ["AAPL"]}, *({**value, **v} for v in schema["invalid"]), {**value, "assets": ["x"*20000]}]:
        assert a.put(path, json={"expected_version": 0, "value": bad}, headers=ha).status_code == 422
    for extra in ({"expected_version": False}, {"expected_version": 0, "extra": 1}):
        assert a.put(path, json={"value": value, **extra}, headers=ha).status_code == 422
    body = {"expected_version": 0, "value": value}
    assert a.put(path, json=body, headers=origin).status_code == 403
    saved = a.put(path, json=body, headers=ha).json()["data"]
    assert a.put(path, json=body, headers=ha).status_code == 409
    assert b.get(path, params={"resource_id": saved["resource_id"]}).status_code == 404
    assert b.put(path, json={**body, "tenant_id": "other"}, headers=hb).status_code == 422
    assert b.put(path, json={**body, "expected_version": 1}, headers=hb).status_code == 409
    assert b.delete(path, params={"expected_version": 1}, headers=hb).status_code == 404
    assert b.put(path, json={**body, "value": {**value, "assets": ["AAPL"]}}, headers=hb).status_code == 200
    exported = b.get("/api/account/export")
    assert exported.status_code == 200 and "AAPL" in exported.text
    assert saved["resource_id"] not in exported.text and "BTCUSDT" not in exported.text
    assert a.get(path).json()["data"]["value"] == value
    assert a.delete(path, params={"expected_version": 1}, headers=ha).status_code == 200
    assert a.get(path).status_code == 404
    assert b.get(path).json()["data"]["value"]["assets"] == ["AAPL"]


def test_c1_release_boundary(tmp_path, monkeypatch):
    from scripts import build_release_zip as release
    monkeypatch.setattr(release, "DIST", tmp_path)
    monkeypatch.setattr(release, "REPORT", tmp_path / "report.md")
    built, _ = release.build_release()
    assert built.is_file()
    from scripts.build_release_zip import INCLUDE_ROOTS
    assert not {"GlobalTerminal_Astra_Handoff", "review_workspace", "external"} & set(INCLUDE_ROOTS)
    for archive in [built, *Path("dist").glob("global_market_terminal_*.zip")]:
        with zipfile.ZipFile(archive) as z:
            assert all(not name.startswith(("GlobalTerminal_Astra_Handoff/", "review_workspace/", "external/"))
                       for name in z.namelist())

def test_profile_nonfinite_and_two_writers(tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    from lib.identity_tenancy import PROFILE_KEY, validate_preference_body, PreferenceConflict, SQLiteTenantPreferenceAdapter, local_test_context
    value = json.loads(Path("static/investor-profile-v1.json").read_bytes())["valid"]
    for bad in [float("nan"), float("inf"), 1.0]:
        with pytest.raises(ValueError):
            validate_preference_body({"value": {**value, "version": bad}, "expected_version": 0}, PROFILE_KEY)
    path = tmp_path / "writers.db"
    adapter = SQLiteTenantPreferenceAdapter(path)
    ctx = local_test_context("analyst-a")
    def write(v):
        try:
            return adapter.save(ctx, PROFILE_KEY, value, expected_version=v)["version"]
        except PreferenceConflict:
            return -1
    with ThreadPoolExecutor(2) as pool:
        for v in (0, 1):
            assert sorted(pool.map(write, [v, v])) == [-1, v + 1]
