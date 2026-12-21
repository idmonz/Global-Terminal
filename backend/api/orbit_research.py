"""Local ORBIT commands behind radar's session, CSRF, quotas and cancellation.

Mutations require explicit actions. Tool calls only get a query-only connection.
No model SDK, network, credentials or production route.
"""

from __future__ import annotations

import json
import logging
import re
import time
from typing import TypedDict

from lib.orbit_data import DURATIONS, canonical, digest
from lib.research_workspace_db import get_connection, new_id, utc_now
from lib.setup_radar import RadarError, activation, one

LOG = logging.getLogger("orbit.tools")

FIELDS = {
    "research": set(),
    "profile": {"profile"},
    "remember": {"note"},
    "forget": {"key"},
    "noteHistory": {"key"},
    "revise": {"version", "parent", "t", "close"},
    "simulate": {"version", "revision", "until", "settings"},
    "record": {"key"},
    "sample": {"version", "revision", "t"},
    "portfolio": {"t"},
    "explain": {"context"},
    "tool": {"tool", "args"},
    "resolve": {"ref"},
    "saveDraft": {"key", "expected", "base", "spec"},
    "discardDraft": {"key", "expected"},
    "previewBook": {"name", "csv"},
    "saveBook": {"name", "csv", "confirm", "key", "expected"},
    "deleteBook": {"key", "expected"},
    "valueBook": {"key", "t"},
    "overlay": {"version", "revision", "t"},
    "branch": {"version", "parent", "edits", "known_at"},
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS orbit_quant54(
 owner TEXT NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL, part INTEGER NOT NULL,
 body BLOB NOT NULL, PRIMARY KEY(owner,key,kind,part));
CREATE TABLE IF NOT EXISTS orbit_history53(
 owner TEXT NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL, body BLOB NOT NULL,
 PRIMARY KEY(owner,key));
CREATE TABLE IF NOT EXISTS orbit_personal(
 owner TEXT NOT NULL,kind TEXT NOT NULL,key TEXT NOT NULL,n INTEGER NOT NULL,body BLOB NOT NULL,
 PRIMARY KEY(owner,kind,key));
CREATE TABLE IF NOT EXISTS orbit_profile(
 owner TEXT PRIMARY KEY,body BLOB NOT NULL,updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orbit_note(
 owner TEXT NOT NULL,key TEXT NOT NULL,n INTEGER NOT NULL,body BLOB NOT NULL,
 PRIMARY KEY(owner,key,n));
CREATE TABLE IF NOT EXISTS orbit_record(
 owner TEXT NOT NULL,key TEXT NOT NULL,kind TEXT NOT NULL,summary BLOB NOT NULL,body BLOB NOT NULL,
 PRIMARY KEY(owner,key));
"""


class Context(TypedDict):
    version: str
    activation: str | None
    t: int
    tf: str
    revision: str | None
    experiment: str | None


def initialize(store):
    with get_connection(store.db_path) as db:
        db.executescript("BEGIN IMMEDIATE;" + SCHEMA + "COMMIT;")


def guard_erase(db, owner):
    if db.execute(
        "SELECT EXISTS(SELECT 1 FROM orbit_quant54 WHERE owner=?) OR "
        "EXISTS(SELECT 1 FROM orbit_note WHERE owner=?) OR "
        "EXISTS(SELECT 1 FROM orbit_record WHERE owner=?) OR "
        "EXISTS(SELECT 1 FROM orbit_personal WHERE owner=? AND kind='draft') OR EXISTS(SELECT 1 FROM orbit_history53 WHERE owner=?)",
        (owner, owner, owner, owner, owner),
    ).fetchone()[0]:
        raise RadarError("linked_records", 409)


def erase(db, owner):
    for table in ("orbit_profile", "orbit_note", "orbit_record", "orbit_personal", "orbit_history53", "orbit_quant54"):
        db.execute(f"DELETE FROM {table} WHERE owner=?", (owner,))


def fields(value, expected):
    if type(value) != dict or set(value) != set(expected):
        raise RadarError("invalid_fields")


def key(value, pattern=r"[0-9a-f]{64}"):
    if type(value) != str or not re.fullmatch(pattern, value):
        raise RadarError("invalid_key")
    return value


def plain(value, size, optional=False):
    if (
        type(value) != str
        or len(value) > size
        or (not optional and not value.strip())
        or any(ord(char) < 32 and char not in "\t\r\n" or 0xD800 <= ord(char) <= 0xDFFF for char in value)
    ):
        raise RadarError("invalid_text")


def check_profile(value, store):
    fields(value, ("goal", "method", "tf", "watchlist", "risk", "notes"))
    for field, size in [("goal", 160), ("method", 100), ("risk", 300), ("notes", 1200)]:
        plain(value[field], size, optional=True)
    watch = value["watchlist"]
    if (
        type(watch) != list
        or len(watch) > 16
        or any(type(s) != str or s not in store.data["instruments"] for s in watch)
        or len(watch) != len(set(watch))
        or value["tf"] not in tuple(DURATIONS)
    ):
        raise RadarError("invalid_profile")


def exposure(data, t):
    from lib.orbit_exposure import exposure as calculate

    try:
        return calculate(data, t)
    except ValueError as exc:
        raise RadarError("portfolio_mark_gap") from exc


class Session:
    def __init__(self, store, db, owner, check):
        self.store, self.db, self.owner, self.check = store, db, owner, check

    def timestamp(self, t):
        if type(t) != int or t % 900 or not self.store.start <= t <= self.store.end:
            raise RadarError("invalid_time")
        return t

    def spec(self, version):
        params = self.owner, key(version)
        row = self.db.execute("SELECT body FROM radar_version WHERE owner=? AND hash=?", params).fetchone()
        if row:
            return json.loads(row[0])["spec"]
        # Legacy v1 publications belong to preferences. Only already-authorized
        # Radar instances can supply this owner's exact historical spec.
        legacy = one(self.db, "SELECT body FROM radar_activation WHERE owner=? AND hash=?", params)
        spec = legacy["version"]["spec"]
        if spec["schema_version"] != "1.0.0" or digest(spec) != version:
            raise RadarError("not_found", 404)
        return spec

    def decision(self, spec, t):
        cadence = DURATIONS[spec.get("cadence", "15m")]
        effective = t - t % cadence
        if effective < self.store.start:
            raise RadarError("no_closed_bar")
        return effective

    def record(self, k, kind=None, summary=False):
        row = self.db.execute(
            "SELECT summary,kind FROM orbit_record WHERE owner=? AND key=?"
            if summary
            else "SELECT body,kind FROM orbit_record WHERE owner=? AND key=?",
            (self.owner, key(k)),
        ).fetchone()
        if not row or (kind and kind != row[1]):
            raise RadarError("not_found", 404)
        return json.loads(row[0])

    def snapshot(self, version, revision):
        from lib.orbit_revision import revise

        chain = []
        while revision is not None:
            self.check()
            item = self.record(revision, "revision", True)
            if item["version"] != version or len(chain) >= 8:
                raise RadarError("revision_conflict", 409)
            chain.append(item)
            revision = item["parent"]
        data = self.store.data
        for item in reversed(chain):
            self.check()
            data = revise(
                data,
                item["symbol"],
                item.get("edits", [{"time": item["t"], "close": item["close"]}]),
                item["known_at"],
            )
            if data["provenance"]["dataset_hash"] != item["dataset"]:
                raise RadarError("revision_unavailable", 409)
        return data

    def bind(self, ctx: Context):
        fields(ctx, Context.__annotations__)
        self.timestamp(ctx["t"])
        if ctx["tf"] not in tuple(DURATIONS):
            raise RadarError("invalid_timeframe")
        spec = self.spec(ctx["version"])
        effective = self.decision(spec, ctx["t"])
        if ctx["activation"] is not None:
            a = activation(self.db, self.owner, key(ctx["activation"], r"setup_[0-9a-f]{12}"))
            if a["version"]["hash"] != ctx["version"]:
                raise RadarError("activation_conflict", 409)
        dataset = self.store.dataset["hash"]
        known_at = ctx["t"]
        if ctx["revision"] is not None:
            rev = self.record(ctx["revision"], "revision", True)
            if rev["version"] != ctx["version"]:
                raise RadarError("revision_conflict", 409)
            dataset, known_at = rev["dataset"], rev["known_at"]
        if ctx["experiment"] is not None:
            run = self.record(ctx["experiment"], "experiment", True)
            if any(run[k] != ctx[k] for k in ("version", "revision")) or run["dataset"] != dataset:
                raise RadarError("experiment_conflict", 409)
        return {
            "symbol": spec["symbol"],
            "effective": effective,
            "cadence": spec.get("cadence", "15m"),
            "strategy": spec["strategy_id"],
            "n": spec["version"],
            "dataset": dataset,
            "known_at": known_at,
            "venue": "SIM",
            "product": "spot",
            "mode": "REVISION_RESEARCH" if ctx["revision"] else "synthetic",
        }

    def profile(self):
        row = self.db.execute(
            "SELECT body,updated FROM orbit_profile WHERE owner=?", (self.owner,)
        ).fetchone()
        return {
            "profile": json.loads(row[0]) if row else None,
            "profileUpdated": row[1] if row else None,
            "consent": "explicit local save" if row else None,
        }

    def notes(self):
        return [
            json.loads(row[0])
            for row in self.db.execute(
                "SELECT body FROM orbit_note n WHERE owner=? AND n=(SELECT MAX(m.n) FROM orbit_note m "
                "WHERE m.owner=n.owner AND m.key=n.key) ORDER BY rowid DESC",
                (self.owner,),
            )
        ]

    def research(self):
        from backend.api.orbit_personal import entries
        from lib.orbit_ast import CAPABILITIES, CAPABILITIES31, ict_example, ict_exit

        result = dict(
            **self.profile(),
            capabilities=CAPABILITIES,
            notes=self.notes(),
            experiments=[],
            revisions=[],
            capabilities31=CAPABILITIES31,
            ict=ict_example(),
            exit31=ict_exit(),
            drafts=entries(self, "draft"),
            portfolios=entries(self, "book"),
        )
        for row in self.db.execute(
            "SELECT kind,summary FROM orbit_record WHERE owner=? ORDER BY rowid DESC", (self.owner,)
        ):
            result[row[0] + "s"].append(json.loads(row[1]))
        return result

    def save_note(self, note):
        fields(note, ("key", "text", "tags", "context"))
        plain(note["text"], 2000)
        if type(note["tags"]) != list or len(note["tags"]) > 8:
            raise RadarError("invalid_tags")
        for tag in note["tags"]:
            plain(tag, 32)
        context = self.bind(note["context"])
        if note["key"] is None:
            if len(self.notes()) >= 100:
                raise RadarError("note_limit", 409)
            k = new_id("memo")
            version = 1
            trace = self.decision_trace(note["context"], context)
            anchor = {
                name: trace.get(name)
                for name in ("trace_hash", "time", "origin", "run", "episode", "truth", "state")
            }
        else:
            k = key(note["key"], r"memo_[0-9a-f]{12}")
            prev = one(
                self.db,
                "SELECT body FROM orbit_note WHERE owner=? AND key=? ORDER BY n DESC LIMIT 1",
                (self.owner, k),
            )
            if prev["context"] != note["context"] or prev["dataset"] != context["dataset"]:
                raise RadarError("note_conflict", 409)
            anchor = prev["anchor"]
            version = prev["edit"] + 1
            if version > 32:
                raise RadarError("note_edits_limit", 409)
        item = {**context, **note, "key": k, "edit": version, "updated": utc_now(), "anchor": anchor}
        self.db.execute("INSERT INTO orbit_note VALUES (?,?,?,?)", (self.owner, k, version, canonical(item)))

    def decision_trace(self, ctx: Context, binding: dict, snapshot=None):
        """Prefer an immutable owner step. Never substitute it for a corrected branch."""
        from lib.orbit_ast import evaluator

        aid, t = ctx["activation"], binding["effective"]
        if aid and ctx["revision"] is None:
            row = self.db.execute(
                "SELECT body FROM radar_step WHERE owner=? AND activation=? AND t=? AND revision=?",
                (self.owner, aid, t, self.store.dataset["revision"]),
            ).fetchone()
            if row:
                entry = json.loads(row[0])
                if entry["dataset"]["hash"] != binding["dataset"] or entry["hash"] != ctx["version"]:
                    raise RadarError("trace_conflict", 409)
                return {**entry, "origin": "radar_step"}
        data = snapshot() if snapshot else self.snapshot(ctx["version"], ctx["revision"])
        tick = evaluator(self.spec(ctx["version"]), data).step(t)
        return {
            **tick,
            "truth": tick["state"],
            "trace_hash": digest(tick),
            "origin": "REVISION_RESEARCH" if ctx["revision"] else "REPLAY",
        }

    def save_record(self, kind, summary, detail):
        k = digest([kind, summary])
        existing = self.db.execute(
            "SELECT body FROM orbit_record WHERE owner=? AND key=?", (self.owner, k)
        ).fetchone()
        if existing:
            return json.loads(existing[0])
        if (
            self.db.execute(
                "SELECT COUNT(*) FROM orbit_record WHERE owner=? AND kind=?", (self.owner, kind)
            ).fetchone()[0]
            >= 32
        ):
            raise RadarError("record_limit", 409)
        if self.db.execute("SELECT COUNT(*) FROM orbit_record").fetchone()[0] >= 2048:
            raise RadarError("record_capacity", 409)
        summary = dict(summary, key=k, updated=utc_now())
        body = {**summary, **detail}
        self.db.execute(
            "INSERT INTO orbit_record VALUES(?,?,?,?,?)",
            (self.owner, k, kind, canonical(summary), canonical(body)),
        )
        return body

    def revision(self, version, parent, t, close):
        self.timestamp(t)
        if type(close) != int or not 1 <= close < 10**10:
            raise RadarError("invalid_ticks")
        known = self.store.end if parent is None else self.record(parent, "revision", True)["known_at"]
        return self.branch(version, parent, [{"time": t, "close": close}], known + 1)

    def branch(self, version, parent, edits, known_at):
        from lib.orbit_revision import compare, revise

        spec = self.spec(version)
        depth = 1 if parent is None else self.record(parent, "revision", True)["depth"] + 1
        if depth > 8:
            raise RadarError("revision_depth", 409)
        data = self.snapshot(version, parent)
        # Simulated knowledge clock is strictly later than every original close.
        try:
            branch = revise(data, spec["symbol"], edits, known_at)
        except ValueError as exc:
            raise RadarError("invalid_branch") from exc
        self.check()
        diff = compare(spec, data, branch, self.store.end)
        self.check()
        summary = {
            "version": version,
            "parent": parent,
            "symbol": spec["symbol"],
            "t": edits[0]["time"],
            "close": edits[0]["close"],
            "edits": edits,
            "known_at": known_at,
            "depth": depth,
            "dataset": branch["provenance"]["dataset_hash"],
            "changed_count": diff["changed_count"],
            "after_hash": diff["after_hash"],
            "before_hash": diff["before_hash"],
        }
        return self.save_record("revision", summary, {"diff": diff})

    def simulate(self, version, revision, until, settings):
        from lib.orbit_simulator import simulate

        spec = self.spec(version)
        if spec["schema_version"] == "1.0.0":
            raise RadarError("unsupported_experiment_version")
        self.timestamp(until)
        data = self.snapshot(version, revision)

        def cancel():
            self.check()
            return False

        result = simulate(spec, data, until, settings, cancel=cancel)
        self.check()
        summary = {
            "version": version,
            "revision": revision,
            "until": until,
            "symbol": spec["symbol"],
            "dataset": data["provenance"]["dataset_hash"],
            "settings": settings,
            "metrics": result["metrics"],
            "run": result["id"],
        }
        return self.save_record("experiment", summary, {"result": result})

    def sample(self, version, revision, t):
        from lib.orbit_ast import evaluator

        spec = self.spec(version)
        self.timestamp(t)
        data = self.snapshot(version, revision)
        source = data["provenance"]["dataset_hash"]
        bars = data["instruments"][spec["symbol"]]["series"]["15m"]
        effective = self.decision(spec, t)
        result = evaluator(spec, data).step(effective)
        return {
            "trace": result,
            "effective": effective,
            "source": data["provenance"]["source"],
            "quality": data["provenance"]["quality"],
            "bars": [r for r in bars if r[0] <= t],
            "dataset": source,
            "known_at": data.get("revision", {}).get("known_at", t),
            "trace_hash": digest(result),
        }

    def command(self, action, params):
        if action in (
            "saveDraft",
            "discardDraft",
            "previewBook",
            "saveBook",
            "deleteBook",
            "valueBook",
            "overlay",
        ):
            from backend.api.orbit_personal import personal

            return personal(self, action, params)
        if action == "branch":
            return self.branch(**params)
        if action == "profile":
            profile = params["profile"]
            if profile is None:
                self.db.execute("DELETE FROM orbit_profile WHERE owner=?", (self.owner,))
            else:
                check_profile(profile, self.store)
                self.db.execute(
                    "INSERT INTO orbit_profile VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET body=excluded.body,updated=excluded.updated",
                    (self.owner, canonical(profile), utc_now()),
                )
        elif action == "remember":
            self.save_note(params["note"])
        elif action == "forget":
            if not self.db.execute(
                "DELETE FROM orbit_note WHERE owner=? AND key=?",
                (self.owner, key(params["key"], r"memo_[0-9a-f]{12}")),
            ).rowcount:
                raise RadarError("not_found", 404)
        elif action == "noteHistory":
            rows = self.db.execute(
                "SELECT body FROM orbit_note WHERE owner=? AND key=? ORDER BY n DESC",
                (self.owner, key(params["key"], r"memo_[0-9a-f]{12}")),
            )
            return {"items": [json.loads(row[0]) for row in rows]}
        elif action == "record":
            return self.record(params["key"])
        elif action == "revise":
            return self.revision(**params)
        elif action == "simulate":
            return self.simulate(**params)
        elif action == "sample":
            return self.sample(**params)
        elif action == "portfolio":
            return exposure(self.store.data, self.timestamp(params["t"]))
        elif action in ("explain", "tool", "resolve"):
            from backend.api.orbit_tools import read

            return read(self, action, params)
        elif action != "research":
            raise RadarError("unsupported_action")
        return self.research()


def dispatch(store, owner, body, cancel):
    action = body["action"]
    params = {k: v for k, v in body.items() if k != "action"}
    fields(params, FIELDS[action])
    deadline = time.monotonic() + 15

    def check():
        if cancel and cancel():
            raise RadarError("cancelled", 409)
        if time.monotonic() > deadline:
            raise RadarError("timeout", 408)

    check()
    with get_connection(store.db_path) as db:
        if action in {
            "profile",
            "remember",
            "forget",
            "revise",
            "simulate",
            "saveDraft",
            "discardDraft",
            "saveBook",
            "deleteBook",
            "branch",
        }:
            db.execute("BEGIN IMMEDIATE")
        else:
            db.execute("PRAGMA query_only=ON")
            db.execute("BEGIN")
        result = Session(store, db, owner, check).command(action, params)
        check()
        return result
