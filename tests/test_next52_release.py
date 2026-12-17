from datetime import datetime, timezone

from scripts import build_release_zip, export_api_fixtures


def test_typescript_build_state_stays_out_of_source():
    root = build_release_zip.ROOT / "apps/web"
    for name in ("tsconfig.tsbuildinfo", "next-env.d.ts"):
        assert build_release_zip._is_excluded(root / name)
    assert not build_release_zip._is_excluded(root / "tsconfig.json")


def test_export_ranks_attention_at_fixture_time(monkeypatch):
    monkeypatch.setattr(export_api_fixtures, "_FIXTURE_PAYLOAD_CACHE", {})
    clocks = []
    original = export_api_fixtures.build_attention_desk_from_payloads

    def capture(**kwargs):
        clocks.append(kwargs.get("now"))
        return original(**kwargs)

    monkeypatch.setattr(export_api_fixtures, "build_attention_desk_from_payloads", capture)
    payloads = export_api_fixtures.build_api_fixture_payloads()
    assert clocks == [datetime(2026, 8, 11, tzinfo=timezone.utc)]
    assert payloads["attention-desk.json"]["data"]["all_items"]
