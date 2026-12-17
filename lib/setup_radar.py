"""Manual strategy observation adapter for the local watchlist alert store."""

from __future__ import annotations

import json
import time
from pathlib import Path

from .alert_state_machine import classify_alert_transition
from .orbit_ast import CAPABILITIES, INDICATORS, checked, engine_id, evaluator
from .orbit_data import canonical, digest, epoch, iso, read_dataset
from .orbit_strategy import chart_overlay
from .radar_lifecycle import (
    OBSERVE,
    REPLAY,
    REVISION,
    RadarError,
    episode,
    initialize,
    interval,
    normalize,
    record_episode,
    sources,
)
from .radar_queue import ACK, attention,event_page,SCHEMA as QUEUE_SCHEMA
from .research_workspace_db import get_connection, new_id, utc_now
from .watchlist_alert_manager import WatchlistAlertManagerStore

ENGINE = "orbit/EMA_WINDOWED_V1"
TABLES = (
    "radar_activation",
    "radar_step",
    "radar_event",
    "radar_run",
    "radar_ack",
    "radar_version",
    "radar_episode",
    "radar_attention",
    "radar_unread",
)
SCHEMA = """
CREATE TABLE IF NOT EXISTS radar_version(
 owner TEXT NOT NULL,strategy TEXT NOT NULL,n INTEGER NOT NULL,hash TEXT NOT NULL,body BLOB NOT NULL,
 PRIMARY KEY(owner,strategy,n),UNIQUE(owner,hash));
CREATE TABLE IF NOT EXISTS radar_step(
 owner TEXT NOT NULL,activation TEXT NOT NULL,t INTEGER NOT NULL,revision INTEGER NOT NULL,
 run TEXT NOT NULL,trace_hash TEXT NOT NULL,body TEXT NOT NULL,
 PRIMARY KEY(owner,activation,t,revision));
CREATE TABLE IF NOT EXISTS radar_event(
 seq INTEGER PRIMARY KEY,owner TEXT NOT NULL,id TEXT NOT NULL,activation TEXT NOT NULL,
 t INTEGER NOT NULL,kind TEXT NOT NULL,revision INTEGER NOT NULL,body TEXT NOT NULL,
 UNIQUE(owner,id));
CREATE INDEX IF NOT EXISTS radar_inbox ON radar_event(owner,seq DESC);
CREATE TABLE IF NOT EXISTS radar_run(
 seq INTEGER PRIMARY KEY,owner TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,UNIQUE(owner,id));
CREATE TABLE IF NOT EXISTS radar_ack(
 owner TEXT NOT NULL,event TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(owner,event));
"""


def classify(bias, trigger, *, enabled=True):
    if not enabled:
        return "INACTIVE"
    if "UNKNOWN" in (bias, trigger):
        return "BLOCKED_DATA"
    if bias != "TRUE":
        return "WATCHING"
    return "CONFIRMED" if trigger == "TRUE" else "DEVELOPING"


def transition(previous, state, t, last, cooldown):
    if state == previous:
        return None
    edge = classify_alert_transition(previous == "CONFIRMED", state == "CONFIRMED", "evaluated")
    if edge == "new_trigger" and last and t - last < cooldown * 900:
        return "COOLDOWN"
    return state


def checked_version(version):
    if not isinstance(version, dict) or checked(version.get("spec")) != version:
        raise RadarError("invalid_version")
    return version["spec"]


def identity(spec):
    semantic = {k: v for k, v in spec.items() if k not in ("version", "dataset", "strategy_id", "title")}
    return digest({"rules": semantic, "engine": engine_id(spec)})


def dataset_info(data):
    p = data["provenance"]
    return {
        "hash": p["dataset_hash"],
        "revision": p["revision"],
        "source": p["provider"],
        "mode": p["mode"],
        "venue": "SIM",
        "intervals": ["4h", "15m"],
        "end": data["clock"],
        "start": iso(data["instruments"]["BTCUSDT"]["series"]["15m"][0][0]),
        "policy": "available at close",
    }


def one(db, sql, args):
    row = db.execute(sql, args).fetchone()
    if not row:
        raise RadarError("not_found", 404)
    return json.loads(row["body"])


def activation(db, owner, aid):
    return normalize(one(db, "SELECT body FROM radar_activation WHERE owner=? AND id=?", (owner, aid)))


def save(db, owner, a):
    a["generation"] += 1
    a["updated"] = utc_now()
    db.execute(
        "UPDATE radar_activation SET body=?,enabled=? WHERE owner=? AND id=?",
        (canonical(a), a["enabled"], owner, a["id"]),
    )


def audit(db, owner, action, **info):
    row = dict(id=new_id("scan"), action=action, at=utc_now(), **info)
    db.execute("INSERT INTO radar_run(owner,id,body) VALUES(?,?,?)", (owner, row["id"], canonical(row)))
    return row


def emit(db, owner, a, t, kind, revision, previous, run, supersedes=None):
    logical = [owner, a["id"], a["version"]["hash"], a["symbol"], t, kind]
    latest = a.get("latest") or {}
    if not supersedes and latest.get("episode"):
        logical.extend([latest["episode"], latest["sourceEvents"]])
    if supersedes:
        logical += [revision, supersedes]
    event = {
        "id": digest(logical),
        "activation": a["id"],
        "symbol": a["symbol"],
        "version": a["version"]["spec"]["version"],
        "strategy": a["strategy"],
        "kind": kind,
        "previous": previous,
        "time": iso(t),
        "revision": revision,
        "state": a["state"],
        "run": run,
        "supersedes": supersedes,
        "run_mode": REVISION if supersedes else a["policy"],
        "episode": None if supersedes else latest.get("episode"),
        "sourceEvents": [] if supersedes else latest.get("sourceEvents", []),
    }
    db.execute(
        "INSERT INTO radar_event(owner,id,activation,t,kind,revision,body) VALUES(?,?,?,?,?,?,?)",
        (owner, event["id"], a["id"], t, kind, revision, canonical(event)),
    )
    return event["id"]


def annotate(a, result, dataset, run, t):
    trace = result["trace"]
    spec = a["version"]["spec"]
    if spec["schema_version"] in ("3.0.0","3.1.0"):
        state = {
            "TRUE": "CONFIRMED",
            "FALSE": "DEVELOPING" if any(p["state"] == "TRUE" for p in trace) else "WATCHING",
            "UNKNOWN": "BLOCKED_DATA",
        }[result["state"]]
    else:
        state = classify(*(p["state"] for p in trace))
        if spec["schema_version"] == "2.0.0" and result["state"] == "TRUE":
            state = "CONFIRMED"
    unknown = sum(p["state"] == "UNKNOWN" for p in trace)
    info = dict(
        result,
        activation=a["id"],
        strategy=a["strategy"],
        semantic=a["semantic"],
        symbol=a["symbol"],
        version=spec["version"],
        engine=engine_id(spec),
        dataset=dataset,
        mode="manual",
        run=run,
        state=state,
        matched=sum(p["state"] == "TRUE" for p in trace),
        eligible=len(trace) - unknown,
        required=len(trace),
        unknown=unknown,
        reason=next(
            (p["reason"] for p in trace if p["state"] == "UNKNOWN"),
            "Rule confirmed"
            if state == "CONFIRMED"
            else "Awaiting final condition"
            if state == "DEVELOPING"
            else "Bias not met",
        ),
        truth=result["state"],
    )
    info["trace_hash"] = digest(result)
    info["run_mode"] = a.get("policy", REPLAY)
    if spec["schema_version"] in ("3.0.0","3.1.0"):
        info["dataset"] = dict(dataset, intervals=["15m", "1h", "4h", "1d"])
        info["cadence"] = spec["cadence"]
        if state != "CONFIRMED":
            info["reason"] = (
                "Missing input or history" if state == "BLOCKED_DATA" else "Root expression is false"
            )
    return info


def overlay(rows):
    if not rows or "nodes" not in rows[-1]:
        return chart_overlay(rows)
    points = []
    for tick in rows[-240:]:
        leaf = next(
            (
                p
                for p in tick["trace"]
                if p.get("interval") == "15m"
                and p.get("indicator")
                and (p.get("actual") or {}).get("average") is not None
            ),
            None,
        )
        if leaf is None:
            points.clear()
        else:
            points.append(
                {
                    "time": tick["time"],
                    "value": leaf["actual"]["average"],
                    "indicator": leaf["indicator"],
                    "confirmed": tick.get("truth", tick["state"]) == "TRUE",
                }
            )
    return points


class SetupRadar(WatchlistAlertManagerStore):
    """No scheduler. Only caller-supplied tenant scope from the server session."""

    def __init__(self, db_path: Path, data=None):
        super().__init__(db_path)
        self.data = data or read_dataset()
        self.dataset = dataset_info(self.data)
        self.start = self.data["instruments"]["BTCUSDT"]["series"]["15m"][0][0]
        self.end = epoch(self.data["clock"])
        with get_connection(db_path) as db:
            initialize(db, SCHEMA+QUEUE_SCHEMA)

    def publish(self, owner, version):
        spec = checked_version(version)
        if spec["schema_version"] not in ("2.0.0", "3.0.0","3.1.0"):
            raise RadarError("legacy_publish_in_studio")
        with get_connection(self.db_path) as db:
            db.execute("BEGIN IMMEDIATE")
            slug = spec["strategy_id"]
            current = db.execute(
                "SELECT n,hash FROM radar_version WHERE owner=? AND strategy=? ORDER BY n DESC LIMIT 1",
                (owner, slug),
            ).fetchone()
            if current and current[1] == version["hash"]:
                return version
            if spec["version"] != (current[0] + 1 if current else 1):
                raise RadarError("version_conflict", 409)
            if (
                not current
                and db.execute(
                    "SELECT count(DISTINCT strategy) FROM radar_version WHERE owner=?", (owner,)
                ).fetchone()[0]
                >= 12
            ):
                raise RadarError("strategy_quota", 409)
            db.execute(
                "INSERT INTO radar_version VALUES(?,?,?,?,?)",
                (owner, slug, spec["version"], version["hash"], canonical(version)),
            )
            audit(db, owner, "publish", strategy=slug, version=spec["version"], hash=version["hash"])
            return version

    def history(self, owner, strategy, before):
        if type(strategy) != str or len(strategy) > 32 or type(before) != int or not 0 <= before <= 33:
            raise RadarError("invalid_page")
        with get_connection(self.db_path) as db:
            versions = [
                json.loads(r[0])
                for r in db.execute(
                    "SELECT body FROM radar_version WHERE owner=? AND strategy=? AND n<? ORDER BY n DESC LIMIT 9",
                    (owner, strategy, before or 33),
                )
            ]
        return {"items": versions[:8], "next": versions[7]["spec"]["version"] if len(versions) > 8 else None}

    def resolve(self, db, owner, version):
        found = one(db, "SELECT body FROM radar_version WHERE owner=? AND hash=?", (owner, version["hash"]))
        if found != version:
            raise RadarError("not_published", 403)

    def replay(self, owner, version, until):
        spec = checked_version(version)
        if (
            spec["schema_version"] not in ("2.0.0", "3.0.0","3.1.0")
            or type(until) != int
            or until % interval(spec)
            or not self.start <= until <= self.end
        ):
            raise RadarError("invalid_replay")
        with get_connection(self.db_path) as db:
            self.resolve(db, owner, version)
        ticks = evaluator(spec, self.data).replay(until)
        if not ticks:
            raise RadarError("invalid_replay")
        run = digest([version["hash"], self.dataset["hash"], engine_id(spec), until, "replay"])
        a = {
            "id": "replay",
            "symbol": spec["symbol"],
            "strategy": spec["strategy_id"],
            "semantic": identity(spec),
            "version": version,
        }
        entry = annotate(a, ticks[-1], self.dataset, run, until)
        entry.update(mode="replay", overlay=overlay(ticks))
        return {
            "entry": entry,
            "timeline": [[x["time"], x["state"]] for x in ticks],
            "trace_hash": digest([digest(x) for x in ticks]),
        }

    def activate(self, owner, version, cooldown, replace=None):
        return self._register(owner, version, cooldown, REPLAY, None, None, replace)

    def observe(self, owner, version, cooldown, after, ttl):
        return self._register(owner, version, cooldown, OBSERVE, after, ttl, None)

    @staticmethod
    def _scope(db, owner, version, policy):
        rows = db.execute(
            "SELECT body FROM radar_activation WHERE owner=? AND hash=? ORDER BY enabled DESC,rowid DESC",
            (owner, version["hash"]),
        )
        for row in rows:
            a = normalize(json.loads(row[0]))
            if a["policy"] == policy and a["lifecycle"] != "ARCHIVED":
                return a
        return None

    def _register(self, owner, version, cooldown, policy, after, ttl, replace):
        spec = checked_version(version)
        if type(cooldown) is not int or not 0 <= cooldown <= 96:
            raise RadarError("invalid_cooldown")
        if policy == OBSERVE and (
            type(after) != int
            or after % interval(spec)
            or not self.start <= after < self.end
            or type(ttl) != int
            or not 1 <= ttl <= 96
        ):
            raise RadarError("invalid_observation")
        if spec.get("dataset", self.dataset["hash"]) != self.dataset["hash"]:
            raise RadarError("dataset_mismatch")
        if spec["schema_version"] in ("3.0.0","3.1.0") and policy == REPLAY:
            ttl = 8
        with get_connection(self.db_path) as db:
            db.execute("BEGIN IMMEDIATE")
            if spec["schema_version"] != "1.0.0":
                self.resolve(db, owner, version)
            old = self._scope(db, owner, version, policy)
            if old and (old["cooldown"], old["after"], old["ttl"], old["pinned"]) != (
                cooldown,
                after,
                ttl,
                self.dataset["hash"],
            ):
                raise RadarError("policy_conflict", 409)
            if replace:
                other = activation(db, owner, replace)
                if (
                    not other["enabled"]
                    or other["policy"] != policy
                    or other["symbol"] != spec["symbol"]
                    or other["strategy"] != spec["strategy_id"]
                    or other["version"]["hash"] == version["hash"]
                ):
                    if old and old["enabled"] and old.get("replaces") == replace:
                        return old
                    raise RadarError("invalid_switch", 409)
                self._pause(db, owner, other, "archive")
            if old:
                if old["enabled"]:
                    return old
                if old.get("pauseOp") == "pause":
                    raise RadarError("resume_required", 409)
                return self._resume(db, owner, old)
            return self._create(db, owner, version, cooldown, policy, after, ttl, replace)

    @staticmethod
    def _capacity(db, owner, new):
        total, live = db.execute(
            "SELECT count(*),coalesce(sum(enabled),0) FROM radar_activation WHERE owner=?", (owner,)
        ).fetchone()
        if live >= 6 or (new and total >= 24):
            raise RadarError("activation_quota", 409)

    def _create(self, db, owner, version, cooldown, policy, after, ttl, replace):
        self._capacity(db, owner, True)
        spec = version["spec"]
        if self._scope(db, owner, version, policy):
            raise RadarError("instance_conflict", 409)
        if spec.get("dataset", self.dataset["hash"]) != self.dataset["hash"]:
            raise RadarError("dataset_mismatch")
        a = {
            "id": new_id("setup"),
            "strategy": spec["strategy_id"],
            "symbol": spec["symbol"],
            "semantic": identity(spec),
            "version": version,
            "pinned": self.dataset["hash"],
            "enabled": True,
            "cooldown": cooldown,
            "expiry": None,
            "created": utc_now(),
            "updated": utc_now(),
            "cursor": after,
            "last_valid": None,
            "last_confirmed": None,
            "state": "WATCHING",
            "latest": None,
            "mode": "manual",
            "replaces": replace,
            "generation": 1,
            "lifecycle": "ACTIVE",
            "policy": policy,
            "after": after,
            "ttl": ttl,
            "armed": True,
            "episode": None,
        }
        if policy == OBSERVE:
            # Establish the boundary without promoting a pre-existing true condition.
            prior = evaluator(spec, self.data).step(after)
            a["armed"] = prior["state"] != "TRUE"
            if prior["state"] == "UNKNOWN":
                a["state"] = "BLOCKED_DATA"
            a["baseline"] = {"truth": prior["state"], "time": iso(after), "trace_hash": digest(prior)}
        db.execute(
            "INSERT INTO radar_activation VALUES(?,?,?,?,?)",
            (owner, a["id"], version["hash"], 1, canonical(a)),
        )
        audit(
            db,
            owner,
            "activate",
            activation=a["id"],
            replaces=replace,
            hash=version["hash"],
            policy=policy,
            after=after,
            ttl=ttl,
        )
        return a

    def _pause(self, db, owner, a, op):
        if a["lifecycle"] == "ARCHIVED":
            raise RadarError("invalid_lifecycle", 409)
        if a["enabled"]:
            a["pausedState"] = a["state"]
        a["pauseOp"] = op
        a.update(enabled=False, state="INACTIVE", lifecycle="ARCHIVED" if op == "archive" else "PAUSED")
        save(db, owner, a)
        audit(db, owner, op, activation=a["id"], generation=a["generation"])
        return a

    def _resume(self, db, owner, a):
        if a["lifecycle"] != "PAUSED":
            raise RadarError("invalid_lifecycle", 409)
        self._capacity(db, owner, False)
        if self._scope(db, owner, a["version"], a["policy"])["id"] != a["id"]:
            raise RadarError("instance_conflict", 409)
        a.pop("pauseOp", None)
        a.update(
            enabled=True,
            state=a.pop("pausedState", (a["latest"] or {}).get("state", "WATCHING")),
            lifecycle="ACTIVE",
        )
        save(db, owner, a)
        audit(db, owner, "resume", activation=a["id"], generation=a["generation"])
        return a

    def lifecycle(self, owner, aid, generation, op):
        if type(generation) != int or generation < 0 or op not in ("pause", "resume", "archive", "restart"):
            raise RadarError("invalid_lifecycle")
        with get_connection(self.db_path) as db:
            db.execute("BEGIN IMMEDIATE")
            a = activation(db, owner, aid)
            if generation != a["generation"]:
                raise RadarError("stale_generation", 409)
            if op in ("pause", "archive"):
                if op == "pause" and not a["enabled"]:
                    raise RadarError("invalid_lifecycle", 409)
                return self._pause(db, owner, a, op)
            if a["pinned"] != self.dataset["hash"]:
                raise RadarError("pinned_revision_unavailable", 409)
            if op == "resume":
                return self._resume(db, owner, a)
            if a["lifecycle"] != "ARCHIVED":
                self._pause(db, owner, a, "archive")
            return self._create(
                db, owner, a["version"], a["cooldown"], a["policy"], a["after"], a["ttl"], aid
            )

    def disable(self, owner, aid):
        with get_connection(self.db_path) as db:
            db.execute("BEGIN IMMEDIATE")
            a = activation(db, owner, aid)
            return self._pause(db, owner, a, "disable") if a["enabled"] else a

    def scan(self, owner, bars, *, until=None, cancel=None, hook=None, policy=None):
        if policy not in (None, REPLAY, OBSERVE):
            raise RadarError("invalid_mode")
        if type(bars) is not int or not 1 <= bars <= 1440:
            raise RadarError("invalid_batch")
        cutoff = self.end if until is None else until
        if type(cutoff) is not int or cutoff % 900 or not self.start <= cutoff <= self.end:
            raise RadarError("invalid_window")
        deadline = time.monotonic() + 15

        def check():
            if cancel and cancel():
                raise RadarError("cancelled", 409)
            if time.monotonic() > deadline:
                raise RadarError("scan_timeout", 408)

        with get_connection(self.db_path) as db:
            db.execute("BEGIN IMMEDIATE")
            items = db.execute(
                "SELECT body FROM radar_activation WHERE owner=? AND enabled=1 ORDER BY id", (owner,)
            ).fetchall()
            items = [normalize(json.loads(row[0])) for row in items]
            if policy:
                items = [a for a in items if a["policy"] == policy]
            run = new_id("scan")
            summary = {
                "id": run,
                "action": "scan",
                "run_modes": sorted({a["policy"] for a in items}),
                "mode": "manual",
                "at": utc_now(),
                "cutoff": iso(cutoff),
                "engine": ENGINE,
                "dataset": self.dataset,
                "active": len(items),
                "eligible": 0,
                "blocked": 0,
                "evaluated": 0,
                "skipped": 0,
                "dedup": 0,
                "events": 0,
                "windows": [],
            }
            for a in items:
                check()
                step = interval(a["version"]["spec"])
                if a.get("pinned", a["version"]["spec"].get("dataset")) != self.dataset["hash"]:
                    raise RadarError("pinned_revision_unavailable", 409)
                cursor = a["cursor"] or ((self.start - 1) // step) * step
                end = min(cutoff // step * step, cursor + bars * step)
                if cursor >= end:
                    summary["skipped"] += 1
                    summary["dedup"] += 1
                    continue
                engine = evaluator(a["version"]["spec"], self.data)
                hashes = []
                for t in range(cursor + step, end + 1, step):
                    if (t - cursor) // step % 16 == 1:
                        check()
                    result = engine.step(t)
                    entry = annotate(a, result, self.dataset, run, t)
                    prior = a["state"]
                    entry["sourceEvents"] = sources(a, entry, t)
                    if a["ttl"] is None:
                        kind = transition(prior, entry["state"], t, a["last_confirmed"], a["cooldown"])
                    else:
                        kind = episode(a, entry, t)
                    state = entry["state"]
                    if state != "BLOCKED_DATA":
                        a["last_valid"] = {"time": iso(t), "state": state}
                    if kind == "CONFIRMED":
                        a["last_confirmed"] = t
                    a.update(cursor=t, state=state, latest=entry)
                    revision = self.dataset["revision"]
                    if kind:
                        entry["event"] = emit(db, owner, a, t, kind, revision, prior, run)
                        record_episode(db, owner, a, entry, kind, t)
                        summary["events"] += 1
                    entry["last_valid"] = a["last_valid"]
                    hashes.append(entry["trace_hash"])
                    db.execute(
                        "INSERT INTO radar_step VALUES(?,?,?,?,?,?,?)",
                        (owner, a["id"], t, revision, run, entry["trace_hash"], canonical(entry)),
                    )
                    summary["evaluated"] += 1
                    summary["blocked" if state == "BLOCKED_DATA" else "eligible"] += 1
                    if hook:
                        hook(t)
                summary["windows"].append(
                    {
                        "id": a["id"],
                        "start": iso(cursor + step),
                        "cadence": a["version"]["spec"].get("cadence", "15m"),
                        "run_mode": a["policy"],
                        "end": iso(end),
                        "strategy": a["strategy"],
                        "version": a["version"]["hash"],
                        "semantic": a["semantic"],
                        "engine": engine_id(a["version"]["spec"]),
                        "trace_hash": digest(hashes),
                    }
                )
                save(db, owner, a)
            check()
            engines = sorted({engine_id(x["version"]["spec"]) for x in items})
            summary["engine"] = " + ".join(engines) or "none"
            db.execute("INSERT INTO radar_run(owner,id,body) VALUES(?,?,?)", (owner, run, canonical(summary)))
        return summary

    def page(self, owner, cursor, limit, filters, cancel=None):
        with get_connection(self.db_path) as db:
            return event_page(db,owner,cursor,limit,filters,self.end,cancel)

    def overview(self, owner, before=0, limit=25):
        if (
            type(limit) is not int
            or not 1 <= limit <= 100
            or type(before) is not int
            or not 0 <= before < 2**63
        ):
            raise RadarError("invalid_page")
        with get_connection(self.db_path) as db:
            db.execute("BEGIN")
            rows = [
                normalize(json.loads(r[0]))
                for r in db.execute(
                    "SELECT body FROM radar_activation WHERE owner=? ORDER BY rowid DESC", (owner,)
                )
            ]
            join = " FROM radar_event e" + ACK + " WHERE e.owner=?"
            unread = dict(
                db.execute(
                    "SELECT e.activation,count(*)" + join + " AND a.event IS NULL GROUP BY e.activation",
                    (owner,),
                ).fetchall()
            )
            events = [
                dict(json.loads(r[0]), seq=r[1], read=r[2] is not None)
                for r in db.execute(
                    "SELECT e.body,e.seq,a.at" + join + " AND e.seq<? ORDER BY e.seq DESC LIMIT ?",
                    (owner, before or 2**63 - 1, limit + 1),
                )
            ]
            runs = [
                json.loads(r[0])
                for r in db.execute(
                    "SELECT body FROM radar_run WHERE owner=? ORDER BY seq DESC LIMIT 10", (owner,)
                )
            ]
            library = [
                json.loads(x[0])
                for x in db.execute(
                    "SELECT body FROM radar_version WHERE owner=? ORDER BY strategy,n DESC", (owner,)
                )
            ]
            attention_rows, attention_count = attention(db, owner)
            for event in events:
                event.setdefault("run_mode", REVISION if event.get("supersedes") else REPLAY)
            return {
                "attention": attention_rows,
                "attentionCount": attention_count,
                "library": library,
                "registry": INDICATORS,
                "capabilities": CAPABILITIES,
                "items": rows,
                "events": events[:limit],
                "unread": unread,
                "recent_runs": runs,
                "next": events[limit - 1]["seq"] if len(events) > limit else None,
                "dataset": self.dataset,
            }

    def trace(self, owner, aid, t, revision=1):
        with get_connection(self.db_path) as db:
            return one(
                db,
                "SELECT body FROM radar_step WHERE owner=? AND activation=? AND t=? AND revision=?",
                (owner, aid, t, revision),
            )

    def evidence(self, owner, aid, t, revision):
        entry = self.trace(owner, aid, t, revision)
        with get_connection(self.db_path) as db:
            rows = [
                json.loads(r[0])
                for r in db.execute(
                    "SELECT body FROM radar_step WHERE owner=? AND activation=? AND t<=? AND revision=? ORDER BY t DESC LIMIT 240",
                    (owner, aid, t, revision),
                )
            ]
        return dict(entry, overlay=overlay(rows[::-1]))

    def acknowledge(self, owner, event):
        with get_connection(self.db_path) as db:
            db.execute("BEGIN IMMEDIATE")
            one(db, "SELECT body FROM radar_event WHERE owner=? AND id=?", (owner, event))
            cleared=db.execute("DELETE FROM radar_unread WHERE owner=? AND event=?",(owner,event)).rowcount
            if cleared or db.execute(
                "INSERT OR IGNORE INTO radar_ack VALUES(?,?,?)", (owner, event, utc_now())
            ).rowcount:
                audit(db, owner, "ack", event=event)

    def inbox(self, owner, events, op):
        if (
            not isinstance(events, list)
            or not 1 <= len(events) <= 100
            or any(type(key) != str or len(key) != 64 for key in events)
            or len(set(events)) != len(events)
            or op not in ("ack", "unread","pin", "unpin", "snooze")
        ):
            raise RadarError("invalid_inbox")
        with get_connection(self.db_path) as db:
            db.execute("BEGIN IMMEDIATE")
            at = utc_now()
            until = int(time.time()) + 3600
            for key in events:
                if not db.execute(
                    "SELECT 1 FROM radar_attention WHERE owner=? AND event=?", (owner, key)
                ).fetchone():
                    raise RadarError("not_found", 404)
                if op == "unread":
                    db.execute("INSERT OR IGNORE INTO radar_unread SELECT owner,event FROM radar_ack WHERE owner=? AND event=?", (owner,key))
                elif op == "ack":
                    db.execute("DELETE FROM radar_unread WHERE owner=? AND event=?",(owner,key))
                    db.execute("INSERT OR IGNORE INTO radar_ack VALUES(?,?,?)", (owner, key, at))
                elif op == "snooze":
                    db.execute(
                        "UPDATE radar_attention SET snooze_until=? WHERE owner=? AND event=?",
                        (until, owner, key),
                    )
                else:
                    db.execute(
                        "UPDATE radar_attention SET pinned=? WHERE owner=? AND event=?",
                        (op == "pin", owner, key),
                    )
            audit(db, owner, "inbox", op=op, events=events)
        return {"processed": len(events)}

    def export_page(self, owner, table, after):
        if type(table) != str or table not in TABLES or type(after) is not int or not 0 <= after < 2**63:
            raise RadarError("invalid_export")
        with get_connection(self.db_path) as db:
            rows = db.execute(
                f"SELECT rowid AS cursor,* FROM {table} WHERE owner=? AND rowid>? ORDER BY rowid LIMIT 51",
                (owner, after),
            ).fetchall()
            return {
                "rows": [
                    {k: (json.loads(r[k]) if k == "body" else r[k]) for k in dict(r) if k != "owner"}
                    for r in rows[:50]
                ],
                "next": rows[49]["cursor"] if len(rows) > 50 else None,
            }

    def erase(self, owner, extra=None):
        with get_connection(self.db_path) as db:
            db.execute("BEGIN IMMEDIATE")
            if extra:
                extra(db, owner)
            for table in (*TABLES,"radar_page_row","radar_page"):
                db.execute(f"DELETE FROM {table} WHERE owner=?", (owner,))

    def reconcile(self, owner, aid, t, revised, known_at):
        """Trusted offline revision audit. Never rewrite a pinned live cursor or a prior trace."""
        metadata = dataset_info(revised)
        revision = metadata["revision"]
        payload = {k: v for k, v in revised.items() if k != "provenance"}
        if (
            type(revision) is not int
            or not 2 <= revision <= 99999
            or known_at < t
            or metadata["hash"] != digest(payload)
            or metadata["mode"] != "synthetic"
            or revised["clock"] != self.data["clock"]
        ):
            raise RadarError("invalid_revision")
        with get_connection(self.db_path) as db:
            db.execute("BEGIN IMMEDIATE")
            a = activation(db, owner, aid)
            if a["version"]["spec"]["schema_version"] in ("3.0.0","3.1.0"):
                raise RadarError("revision_branch_required", 409)
            prev = one(
                db,
                "SELECT body FROM radar_step WHERE owner=? AND activation=? AND t=? ORDER BY revision DESC LIMIT 1",
                (owner, aid, t),
            )
            if revision == prev["dataset"]["revision"] and metadata["hash"] == prev["dataset"]["hash"]:
                return prev
            if revision <= prev["dataset"]["revision"] or known_at < prev.get("known_at", t):
                raise RadarError("revision_order", 409)
            # The approved semantic adapter keeps the published hash. Only this audit branch
            # reads the new synthetic revision. The active v1 policy stays bound to revision 1.
            engine = evaluator(a["version"]["spec"], self.data)
            from .orbit_data import aggregate, unpack

            symbol = a["symbol"]
            base = unpack(revised, symbol, "15m")
            for tf in engine.bars:
                rows = unpack(revised, symbol, tf)
                if tf == "4h" and aggregate(base, tf, self.end) != rows:
                    raise RadarError("unaligned_revision")
                engine.bars[tf] = {b.close_time: b for b in rows}
            if hasattr(engine, "prepare"):
                engine.prepare()
            result = engine.step(t)
            for item in result["trace"]:
                item["data_id"] = item["data_id"].replace(self.dataset["hash"], metadata["hash"])
            run = audit(db, owner, "correction", activation=aid, prior=prev["trace_hash"], dataset=metadata)
            entry = annotate(a, result, metadata, run["id"], t)
            entry.update(
                run_mode=REVISION, known_at=known_at, mode="correction", supersedes=prev["trace_hash"]
            )
            kind = (
                "RETRACT" if prev["state"] == "CONFIRMED" and entry["state"] != "CONFIRMED" else "SUPERSEDES"
            )
            entry["event"] = emit(
                db,
                owner,
                {**a, "state": entry["state"]},
                t,
                kind,
                revision,
                prev["state"],
                run["id"],
                prev.get("event") or prev["trace_hash"],
            )
            db.execute(
                "INSERT INTO radar_step VALUES(?,?,?,?,?,?,?)",
                (owner, aid, t, revision, run["id"], entry["trace_hash"], canonical(entry)),
            )
            return entry
