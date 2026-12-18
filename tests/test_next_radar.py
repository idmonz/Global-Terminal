"""C3-R lifecycle, replay/observation segregation and migration contracts."""

import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import pytest

from lib.orbit_data import canonical, epoch
from lib.orbit_rules import checked, draft
from lib.orbit_strategy import TEMPLATE, validate_spec
from lib.setup_radar import RadarError, SetupRadar


@pytest.fixture
def s(tmp_path):
    return SetupRadar(tmp_path / "isolated.db")


def published(s, owner="A", **args):
    spec = draft(TEMPLATE, "rule-sample")
    spec["graph"]["nodes"][0].update(**args)
    return s.publish(owner, checked(spec))


def test_legacy_disable_and_reactivate_same_published_version(s):
    for v in (validate_spec(TEMPLATE), published(s)):
        a = s.activate("A", v, 0)
        s.scan("A", 10)
        paused = s.disable("A", a["id"])
        assert paused["state"] == "INACTIVE"
        resumed = s.activate("A", v, 0)
        assert resumed["id"] == a["id"]
        assert resumed["cursor"] == s.start + 9 * 900
        assert resumed["state"] == resumed["latest"]["state"] == "BLOCKED_DATA"
        assert s.activate("A", v, 0) == resumed


def test_lifecycle_generation_cas_and_restart(s):
    v = published(s)
    a = s.activate("A", v, 0)
    s.scan("A", 4)
    row = s.overview("A")["items"][0]
    aid = row["id"]
    with pytest.raises(RadarError, match="stale"):
        s.lifecycle("A", aid, a["generation"], "pause")
    p = s.lifecycle("A", aid, row["generation"], "pause")
    assert not p["enabled"] and p["lifecycle"] == "PAUSED"
    assert s.scan("A", 2)["evaluated"] == 0
    with pytest.raises(RadarError, match="resume_required"):
        s.activate("A", v, 0)
    with pytest.raises(RadarError, match="invalid_switch"):
        s.activate("A", s.publish("A", checked(dict(v["spec"], version=2))), 0, aid)
    with pytest.raises(RadarError, match="not_found"):
        s.lifecycle("B", aid, p["generation"], "resume")
    ar = s.lifecycle("A", aid, p["generation"], "resume")
    assert ar["cursor"] == row["cursor"] and ar["enabled"]
    archived = s.lifecycle("A", aid, ar["generation"], "archive")
    assert not archived["enabled"] and archived["lifecycle"] == "ARCHIVED"
    with pytest.raises(RadarError, match="invalid_lifecycle"):
        s.lifecycle("A", aid, archived["generation"], "resume")
    restarted = s.lifecycle("A", aid, archived["generation"], "restart")
    assert restarted["id"] != aid and restarted["cursor"] is None
    assert restarted["replaces"] == aid and restarted["version"] == v
    assert s.overview("A")["items"][1] == archived
    assert s.scan("A", 1)["evaluated"] == 1
    assert s.trace("A", aid, s.start)["trace_hash"] == s.trace("A", restarted["id"], s.start)["trace_hash"]


def test_concurrent_activate_and_restart(s):
    v = published(s)
    with ThreadPoolExecutor(max_workers=3) as pool:
        rows = list(pool.map(lambda _: s.activate("A", v, 0), range(5)))
    assert len({a["id"] for a in rows}) == 1
    a = rows[0]

    def restart(_):
        try:
            return s.lifecycle("A", a["id"], a["generation"], "restart")
        except RadarError as exc:
            assert exc.status == 409

    with ThreadPoolExecutor(max_workers=3) as pool:
        assert sum(bool(x) for x in pool.map(restart, range(5))) == 1
    new, old = s.overview("A")["items"]
    assert new["enabled"] and old["lifecycle"] == "ARCHIVED"


def test_research_never_attention_and_scoped_bulk_ops(s, monkeypatch):
    v = published(s)
    replay = s.activate("A", v, 0)
    s.scan("A", 1440)
    result = s.overview("A")
    assert result["unread"][replay["id"]] > 0
    assert result["attentionCount"] == 0 and not result["attention"]
    a = s.observe("A", v, 0, s.end - 900 * 300, 8)
    assert s.observe("A", v, 0, a["after"], 8) == a
    with pytest.raises(RadarError):
        s.observe("A", v, 0, a["after"] + 900, 8)
    with pytest.raises(RadarError):
        s.inbox("A", [result["events"][0]["id"]], "ack")
    assert s.scan("A", 1440)["evaluated"] == 300
    view = s.overview("A")
    inbox = view["attention"]
    assert 2 <= len(inbox) <= view["attentionCount"]
    assert all(e["activation"] == a["id"] and epoch(e["time"]) > a["after"] for e in inbox)
    ids = [e["id"] for e in inbox[:2]]
    with pytest.raises(RadarError, match="not_found"):
        s.inbox("B", ids, "ack")
    with pytest.raises(RadarError, match="not_found"):
        s.inbox("A", [ids[0], "a" * 64], "ack")
    assert s.overview("A") == view
    s.inbox("A", ids[1:], "pin")
    assert s.overview("A")["attention"][0]["id"] == ids[1]
    s.inbox("A", ids, "snooze")
    assert s.overview("A")["attentionCount"] == view["attentionCount"] - 2
    import time

    now = time.time()
    monkeypatch.setattr(time, "time", lambda: now + 3601)
    assert s.overview("A")["attentionCount"] == view["attentionCount"]
    s.inbox("A", ids, "ack")
    old = SetupRadar(s.db_path).overview("A")
    assert old["attentionCount"] == view["attentionCount"] - 2
    resumed = old["items"][0]
    s.lifecycle("A", resumed["id"], resumed["generation"], "restart")
    s.scan("A", 1440)
    assert s.overview("A")["attention"] == old["attention"]
    assert s.overview("B")["attention"] == []


def test_old_db_copy_upgrade_without_promoting_history(tmp_path):
    from scripts.radar_workspace import clone

    old = tmp_path / "legacy.db"
    store = SetupRadar(old)
    a = store.activate("A", validate_spec(TEMPLATE), 0)
    store.scan("A", 16)
    store.acknowledge("A", store.overview("A")["events"][0]["id"])
    store.disable("A", a["id"])
    with closing(sqlite3.connect(old)) as db:
        row = json.loads(db.execute("SELECT body FROM radar_activation").fetchone()[0])
        for key in ("policy", "generation", "lifecycle", "ttl", "after", "pausedState"):
            row.pop(key, None)
        db.execute("DROP TABLE radar_activation")
        db.execute(
            "CREATE TABLE radar_activation(owner TEXT NOT NULL,id TEXT NOT NULL,hash TEXT NOT NULL,enabled INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(owner,id),UNIQUE(owner,hash))"
        )
        db.execute(
            "INSERT INTO radar_activation(rowid,owner,id,hash,enabled,body) VALUES(12,?,?,?,?,?)",
            ("A", a["id"], a["version"]["hash"], 0, canonical(row)),
        )
        db.commit()
    baseline = old.read_bytes()
    destination = tmp_path / "copy.db"
    clone(old, destination, True)
    assert old.read_bytes() == baseline
    upgraded = SetupRadar(destination)
    snap = upgraded.overview("A")
    assert snap["events"][0]["read"] and not snap["attention"]
    assert upgraded.export_page("A", "radar_activation", 0)["rows"][0]["cursor"] == 12
    same = upgraded.activate("A", a["version"], 0)
    assert same["id"] == a["id"] and same["cursor"] == row["cursor"]
    upgraded.lifecycle("A", same["id"], same["generation"], "restart")
    assert upgraded.scan("A", 1)["evaluated"] == 1
    assert old.read_bytes() == baseline


def test_crash_and_committed_retry(s):
    v = published(s)
    a = s.observe("A", v, 0, s.end - 900 * 150, 4)

    def crash(t):
        if t == s.end:
            raise RuntimeError("before commit")

    with pytest.raises(RuntimeError):
        s.scan("A", 1440, hook=crash)
    restored = SetupRadar(s.db_path)
    assert restored.overview("A")["items"][0] == a
    assert not restored.overview("A")["events"]
    restored.scan("A", 1440)
    committed = restored.overview("A")
    after = SetupRadar(s.db_path)
    assert after.scan("A", 1440)["evaluated"] == 0
    for key in ("items", "events", "attention", "unread"):
        assert committed[key] == after.overview("A")[key]


def test_v3_cadence_snapshot_vs_exact_replay_and_step(s):
    from lib.orbit_ast import checked as verify
    from lib.orbit_ast import evaluator, example
    from lib.orbit_data import DURATIONS, digest

    initial = example()
    for version, tf in enumerate(["15m", "1h", "4h", "1d"], 1):
        spec = example()
        spec.update(cadence=tf, version=version)
        if tf != "15m":
            base = spec["root"]["children"][0]
            for child in base["children"][0]["children"]:
                child.update(tf=tf)
            spec.update(root=base)
        v = s.publish("A", verify(spec))
        a = s.activate("A", v, 0)
        e = evaluator(spec, s.data)
        rows = s.replay("A", v, s.end)
        summary = s.scan("A", 1440)
        window = summary["windows"][0]
        assert window["trace_hash"] == rows["trace_hash"]
        assert summary["evaluated"] == 1440 * 900 // DURATIONS[tf]
        assert epoch(window["start"]) == e.start
        assert s.evidence("A", a["id"], s.end, 1)["overlay"] == rows["entry"]["overlay"]
        with closing(sqlite3.connect(s.db_path)) as db:
            for t, h in db.execute(
                "SELECT t,trace_hash FROM radar_step WHERE owner='A' AND activation=? ORDER BY t", (a["id"],)
            ):
                assert h == digest(e.step(t))
        if tf != "15m":
            with pytest.raises(RadarError, match="invalid_replay"):
                s.replay("A", v, s.end - 900)
    assert s.history("A", initial["strategy_id"], 0)["items"][3]["spec"] == initial
    assert s.overview("A")["attentionCount"] == 0


def test_edge_sample_hold_and_replay_never_promote(s):
    from lib.orbit_ast import checked as verify
    from lib.orbit_ast import migrate

    v = published(s, op="crosses-above")
    legacy = s.activate("A", v, 0)
    spec = migrate(v["spec"], "rule-edge")
    spec.update(root={"id": "occurrence", "type": "edge", "children": [spec["root"]["children"][0]]})
    edge = s.publish("A", verify(spec))
    a = s.activate("A", edge, 0)
    s.scan("A", 600)
    s = SetupRadar(s.db_path)
    s.scan("A", 1440, policy="REPLAY")
    with closing(sqlite3.connect(s.db_path)) as db:

        def steps(i):
            return [
                json.loads(r[0])
                for r in db.execute("SELECT body FROM radar_step WHERE activation=? ORDER BY t", (i,))
            ]

        held = [r for r in steps(legacy["id"]) if r["trace"][0]["state"] == "TRUE"]
        actual = [r for r in steps(a["id"]) if r["truth"] == "TRUE"]
        assert len(held) == 128
        actual_sources = [x for r in held for x in r.get("event_sources", [])]
        assert len([x for x in actual_sources if x["node"] == "bias"]) == 8
        assert len([x for x in actual_sources if x["node"] == "trigger"]) == 9
        assert len({x for r in held for x in r["sourceEvents"]}) == 17
        assert {x["id"] for x in actual_sources} == {x for r in held for x in r["sourceEvents"]}
        assert len(actual) == 8 and len({x for r in actual for x in r["sourceEvents"]}) == 8
        assert {r["trace"][0]["close_time"] for r in held} == {r["time"] for r in actual}
    assert s.overview("A")["attention"] == []
    t = epoch(actual[0]["time"])
    obs = s.observe("A", edge, 0, t, 8)
    assert s.scan("A", 1440, policy="REPLAY")["evaluated"] == 0
    assert s.overview("A")["items"][0] == obs
    s.scan("A", 1440, policy="LOCAL_OBSERVATION")
    after = s.overview("A")
    observed = {r["time"] for r in after["attention"] if r["kind"] == "CONFIRMED"}
    assert observed == {r["time"] for r in actual[1:]}
    assert all(e["episode"] and e["activation"] == obs["id"] for e in after["attention"])


def test_held_preexisting_state_never_becomes_new_attention(s):
    from lib.orbit_ast import checked as verify
    from lib.orbit_ast import example

    spec = example()
    spec["root"] = spec["root"]["children"][0]["children"][0]
    spec["root"]["children"][1] = {"type": "literal", "value": 0, "unit": "ticks", "id": "floor"}
    v = s.publish("A", verify(spec))
    obs = s.observe("A", v, 0, s.end - 32 * 900, 1)
    assert obs["baseline"]["truth"] == "TRUE"
    s.scan("A", 1440)
    assert not s.overview("A")["attention"]
    assert s.trace("A", obs["id"], s.end)["truth"] == "TRUE"
    assert s.trace("A", obs["id"], s.end)["state"] == "WATCHING"


def test_ttl_invalidation_rearm_unknown_precedence(s):
    from lib.radar_lifecycle import episode

    a = s.observe("A", published(s), 6, s.start, 3)

    def advance(i, state):
        entry = {"state": state, "sourceEvents": []}
        t = s.start + i * 900
        kind = episode(a, entry, t)
        if kind == "CONFIRMED":
            a["last_confirmed"] = t
        a.update(state=entry["state"])
        return kind, entry.get("episode")

    assert advance(1, "DEVELOPING") == ("DEVELOPING", None)
    k, first = advance(2, "CONFIRMED")
    assert k == "CONFIRMED" and first
    assert advance(3, "BLOCKED_DATA") == ("BLOCKED_DATA", first)
    assert advance(4, "CONFIRMED") == ("RECOVERED", first)
    assert advance(5, "BLOCKED_DATA") == ("BLOCKED_DATA", first)
    assert advance(6, "CONFIRMED") == ("EXPIRED", first)
    assert advance(7, "CONFIRMED") == ("WATCHING", None)
    assert advance(8, "CONFIRMED") == (None, None)
    assert advance(9, "DEVELOPING") == ("DEVELOPING", None)
    k, second = advance(10, "CONFIRMED")
    assert k == "CONFIRMED" and first != second
    assert advance(11, "WATCHING") == ("INVALIDATED", second)
    assert advance(12, "CONFIRMED") == ("COOLDOWN", None)
    assert advance(16, "CONFIRMED") == (None, None)
    assert advance(17, "WATCHING") == (None, None)
    assert advance(18, "CONFIRMED")[0] == "CONFIRMED"


def test_local_http_lifecycle_guest_isolation_and_mode(s):
    from fastapi.testclient import TestClient

    from backend.api.radar_local import local_app
    from lib.orbit_ast import example

    app = local_app(s.db_path)
    url = "/api/account/radar"

    def api():
        c = TestClient(app)
        h = {"Origin": "http://testserver", "X-Radar": "manual"}
        h["X-CSRF-Token"] = c.post(url, json={"action": "open"}, headers=h).json()["csrf"]

        def call(action, status=200, **kw):
            resp = c.post(url, json={"action": action, **kw}, headers=h)
            assert resp.status_code == status, resp.text
            return resp.json()

        return call

    a, b = api(), api()
    v = a("validate", spec=example())
    a("publish", version=v)
    args = {"version": v, "cooldown": 0, "ttl": 6, "after": s.end - 900 * 300}
    b("observe", 404, **args)
    for item in ({"after": True}, {"ttl": 0}, {"after": s.end}, {"after": s.end - 1}, {"cooldown": 0.1}):
        a("observe", 422, **{**args, **item})
    obs = a("observe", **args)
    a("scanMode", 422, policy="LIVE", bars=1, until=None)
    assert a("scanMode", policy="REPLAY", bars=1, until=None)["evaluated"] == 0
    assert a("scanMode", policy="LOCAL_OBSERVATION", bars=1440, until=None)["evaluated"] == 300
    snap = a("list", before=0)
    item = snap["items"][0]
    event = snap["attention"][0]
    for client, status in [(b, 404), (a, 409)]:
        client("lifecycle", status, id=obs["id"], op="pause", generation=obs["generation"])
    p = a("lifecycle", id=obs["id"], op="pause", generation=item["generation"])
    assert p["lifecycle"] == "PAUSED"
    b("inbox", 404, op="pin", events=[event["id"]])
    a("inbox", op="pin", events=[event["id"]])
    a("inbox", op="ack", events=[event["id"]])
    assert a("list", before=0)["attentionCount"] == snap["attentionCount"] - 1
    a("lifecycle", id=obs["id"], op="resume", generation=p["generation"])
    a("lifecycle", 409, id=obs["id"], op="resume", generation=p["generation"])
    assert not b("list", before=0)["attention"]
    for table in ("radar_attention", "radar_episode"):
        assert a("export", table=table, after=0)["rows"]
        assert not b("export", table=table, after=0)["rows"]
