"""Synthetic and isolated real SQLite and loopback API acceptance."""

from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

import pytest

from backend.api.orbit_research import dispatch, initialize
from lib.orbit_ast import checked, example
from lib.orbit_data import epoch
from lib.setup_radar import RadarError, SetupRadar

HEADER = "symbol,quantity,cost,acquired\n"
CSV = HEADER + "BTCUSDT,0.002,60200.15,2026-06-11T00:00:00Z\nETHUSDT,0.001,2000,"


@pytest.fixture
def repo(tmp_path):
    store = SetupRadar(tmp_path / "personal.db")
    initialize(store)
    store.publish("A", checked(example()))
    return store


def api(store, action, owner="A", cancel=None, **kw):
    return dispatch(store, owner, dict(action=action, **kw), cancel)


def draft(store):
    v = checked(example())
    return {"key": None, "expected": 0, "base": v["hash"], "spec": dict(v["spec"], title="Copy", version=2)}


def ctx(repo, **kw):
    return dict(
        {
            "version": checked(example())["hash"],
            "tf": "15m",
            "t": repo.end,
            "activation": None,
            "experiment": None,
            "revision": None,
        },
        **kw,
    )


def test_two_tabs_cas_and_recovery(repo):
    before = repo.overview("A")["library"]
    incoming = draft(repo)
    original = api(repo, "saveDraft", **incoming)
    assert original["valid"] and original["dirty"]
    incoming.update(key=original["key"], expected=1)

    def edit(title):
        try:
            return api(repo, "saveDraft", **dict(incoming, spec=dict(incoming["spec"], title=title)))
        except RadarError as e:
            return e.status

    with ThreadPoolExecutor(2) as pool:
        out = list(pool.map(edit, ["One", "Two"]))
    assert out.count(409) == 1
    saved = next(x for x in out if x != 409)
    restarted = SetupRadar(repo.db_path)
    assert api(restarted, "research")["drafts"] == [saved]
    assert api(restarted, "research", "B")["drafts"] == []
    assert saved["n"] == 2 and restarted.overview("A")["library"] == before
    for who, n in [("A", 1), ("B", 2), ("A", True)]:
        with pytest.raises(RadarError):
            api(repo, "discardDraft", who, key=saved["key"], expected=n)
    bad = api(repo, "saveDraft", **dict(incoming, expected=2, spec=dict(incoming["spec"], root={})))
    assert not bad["valid"] and bad["error"]
    with pytest.raises(RadarError):
        api(repo, "saveDraft", "B", **draft(repo))
    api(repo, "discardDraft", key=saved["key"], expected=3)
    assert not api(repo, "research")["drafts"]


def book(repo, csv=CSV):
    preview = api(repo, "previewBook", name="Sample", csv=csv)
    assert not api(repo, "research")["portfolios"]
    kw = {"key": None, "expected": 0, "name": "Sample", "csv": csv, "confirm": preview["hash"]}
    with pytest.raises(RadarError):
        api(repo, "saveBook", **dict(kw, confirm="0" * 64))
    return api(repo, "saveBook", **kw)


def test_book_preview_cost_and_deletion(repo):
    x = book(repo)
    assert api(SetupRadar(repo.db_path), "research")["portfolios"] == [x]
    assert not api(repo, "research", "B")["portfolios"]
    args = {"key": x["key"], "t": repo.end}
    val = api(repo, "valueBook", **args)
    assert val["nav"] == pytest.approx(
        float(Decimal("0.002") * Decimal("78269.08") + Decimal("0.001") * Decimal("3027.27"))
    )
    assert val["pnl"] == pytest.approx(val["nav"] - 0.002 * 60200.15 - 0.001 * 2000)
    assert api(repo, "valueBook", **dict(args, t=repo.start))["pnl"] is None
    assert sum(r["risk"] for r in val["rows"]) == pytest.approx(1)
    assert len(val["covariance"]) == 2
    ref = api(repo, "tool", tool="get_own_portfolio", args=ctx(repo, portfolio=x["key"]))["ref"]
    assert api(repo, "resolve", ref=ref)["data"]["nav"] == val["nav"]
    with pytest.raises(RadarError):
        api(repo, "valueBook", "B", **args)
    with pytest.raises(RadarError):
        api(repo, "deleteBook", "B", key=x["key"], expected=1)
    api(repo, "deleteBook", key=x["key"], expected=1)
    with pytest.raises(RadarError):
        api(repo, "resolve", ref=ref)
    assert not api(repo, "research")["portfolios"]


@pytest.mark.parametrize(
    "row",
    [
        "BTCUSDT,1,,\nBTCUSDT,1,,",
        "BTCUSD,1,,",
        "ETHUSDT,-1,,",
        "SOLUSDT,=1+1,,",
        "SOLUSDT,0,,",
        "BTCUSDT,1e308,,",
        "ETHUSDT,1,+23,",
        "ETHUSDT,1,,@HYPERLINK",
        "BTCUSDT,1,1,2026-06-45T00:00:00Z",
    ],
)
def test_bad_import(repo, row):
    with pytest.raises(RadarError):
        api(repo, "previewBook", name="Sample", csv=HEADER + row)


def test_no_cost_and_zero_variance(repo):
    b = book(repo, HEADER + "ETHUSDT,2,,")
    for row in repo.data["instruments"]["ETHUSDT"]["series"]["15m"]:
        row[1:5] = [1, 1, 1, 1]
    val = api(repo, "valueBook", key=b["key"], t=repo.end)
    assert val["pnl"] is None and val["rows"][0]["risk"] is None and val["correlation"] == [[None]]
    assert val["drawdown"] == 0
    repo.data["instruments"]["ETHUSDT"]["series"]["15m"].pop()
    with pytest.raises(RadarError):
        api(repo, "valueBook", key=b["key"], t=repo.end)


def test_sibling_descendant_knowledge_and_legacy_notes(repo):
    from backend.api.orbit_research import Session
    from lib.orbit_revision import snapshot_at
    from lib.orbit_rules import RECURSIVE, draft
    from lib.orbit_rules import checked as v2
    from lib.orbit_strategy import TEMPLATE
    from lib.research_workspace_db import get_connection

    s = draft(TEMPLATE, "rule-branch")
    s["graph"]["nodes"][0]["indicator"] = RECURSIVE
    repo.publish("A", v2(s))
    owner_before = repo.overview("A")
    t = repo.end - 96 * 900
    note = {"key": None, "context": ctx(repo), "text": "Parent", "tags": []}
    saved = api(repo, "remember", note=note)["notes"]
    for spec in [s, example(), dict(example(), schema_version="3.1.0", strategy_id="rule-witness")]:
        v = checked(spec)
        repo.publish("A", v)
        inputs = {
            "version": v["hash"],
            "parent": None,
            "edits": [{"time": t, "close": 7200000}, {"time": t + 900, "close": 7100000}],
            "known_at": repo.end + 90,
        }
        a = api(repo, "branch", **inputs)
        b = api(repo, "branch", **dict(inputs, edits=[{"time": t, "close": 6800000}]))
        c = api(
            repo,
            "branch",
            **dict(inputs, parent=a["key"], known_at=repo.end + 180, edits=[{"time": t, "close": 6900000}]),
        )
        assert len({i["dataset"] for i in (a, b, c)}) == 3
        assert a["diff"]["parent"] == b["diff"]["parent"] == repo.dataset["hash"]
        for row in [a, b, c]:
            assert row["diff"]["after_hash"] == row["diff"]["incremental_hash"]
            assert row["changed_count"] > 0
        assert c["diff"]["parent"] == a["dataset"]
        with get_connection(repo.db_path) as db:
            session = Session(repo, db, "A", lambda: None)
            chain = [repo.data, session.snapshot(v["hash"], a["key"]), session.snapshot(v["hash"], c["key"])]
            for known, idx in [(repo.end + 89, 0), (repo.end + 90, 1), (repo.end + 180, 2)]:
                assert snapshot_at(chain, known) == chain[idx]
        with pytest.raises(RadarError):
            api(repo, "branch", **dict(inputs, parent=a["key"]))
        with pytest.raises(RadarError):
            api(repo, "record", owner="B", key=c["key"])
        with pytest.raises(RadarError):
            api(repo, "branch", cancel=lambda: True, **inputs)
        assert api(SetupRadar(repo.db_path), "record", key=a["key"]) == a
    assert api(repo, "research")["notes"] == saved
    assert repo.overview("A")["events"] == owner_before["events"]


def test_exact_ict_witness_and_execution(tmp_path):
    from lib.orbit_ast import ict_dataset, ict_example, ict_exit

    store = SetupRadar(tmp_path / "ict.db", data=ict_dataset())
    initialize(store)
    v = checked(ict_example())
    store.publish("A", v)
    t = store.end - 14 * 900
    query = {"version": v["hash"], "revision": None, "t": t}
    sample = api(store, "sample", **query)
    assert sample["trace"]["state"] == "TRUE"
    overlay = api(store, "overlay", **query)
    assert overlay["events"] and max(e["t"] for e in overlay["events"]) == t
    assert any(e["hash"] == sample["trace_hash"] for e in overlay["events"] if e["t"] == t)
    scope = ctx(store, **query)
    explain = api(store, "explain", context=scope)
    assert explain["model"] == "BLOCKED_MODEL_ACCESS"
    assert len(explain["citations"]) == 17
    nodes = api(store, "tool", tool="get_temporal_witness", args=scope)["data"]["nodes"]
    ref = next(n["witness"]["a"] for n in nodes if n["id"] == "entry")
    out = api(store, "tool", tool="get_temporal_witness", args=dict(scope, witness=ref))
    assert epoch(out["data"]["historical"]["time"]) == ref["matched_at"] < t
    assert len(out["data"]["bars"]) and all(r["bar"][0] <= ref["matched_at"] for r in out["data"]["bars"])
    with pytest.raises(RadarError):
        api(
            store,
            "tool",
            tool="get_temporal_witness",
            args=dict(scope, witness=dict(ref, matched_at=t + 900)),
        )
    with pytest.raises(RadarError):
        api(store, "resolve", "B", ref=out["ref"])
    with pytest.raises(RadarError):
        api(store, "overlay", "B", **query)
    settings = {
        "cash": 10000,
        "fraction_bps": 5000,
        "fee_bps": 10,
        "slippage_bps": 5,
        "hold_bars": 8,
        "split": store.end - 86400 * 5,
        "exit_spec": ict_exit(),
        "risk": {"stop_bps": 0, "take_bps": 0, "hold": False, "invalidate": False},
    }
    run = api(store, "simulate", version=v["hash"], revision=None, until=store.end, settings=settings)
    c = dict(scope, experiment=run["key"])
    assert api(store, "tool", tool="get_execution_ledger", args=c)["data"]["status"] == "AFTER_CUTOFF"
    detail = api(store, "tool", tool="get_execution_ledger", args=dict(c, t=store.end))["data"]
    assert detail["ledger"][0]["trace_hash"] == sample["trace_hash"]
    assert len(detail["ledger"]) == 2
