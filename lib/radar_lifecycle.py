"""Manual SIM episodes and owner-scoped attention. No network, timers or delivery."""

from __future__ import annotations

import json
import time

from .orbit_data import DURATIONS, canonical, digest, epoch, iso

REPLAY = "REPLAY"
OBSERVE = "LOCAL_OBSERVATION"
REVISION = "REVISION_RESEARCH"

ACTIVATIONS = """CREATE TABLE IF NOT EXISTS radar_activation(
 owner TEXT NOT NULL,id TEXT NOT NULL,hash TEXT NOT NULL,enabled INTEGER NOT NULL,
 body TEXT NOT NULL,PRIMARY KEY(owner,id))"""
EXTENSION = """
CREATE TABLE IF NOT EXISTS radar_episode(
 owner TEXT NOT NULL,id TEXT NOT NULL,phase TEXT NOT NULL,body BLOB NOT NULL,
 PRIMARY KEY(owner,id,phase));
CREATE TABLE IF NOT EXISTS radar_attention(
 owner TEXT NOT NULL,event TEXT NOT NULL,logical TEXT NOT NULL,pinned INTEGER NOT NULL DEFAULT 0,
 snooze_until INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(owner,event), UNIQUE(owner,logical));
"""


class RadarError(Exception):
    def __init__(self, code, status=422):
        self.code, self.status = code, status
        super().__init__(code)


def initialize(db, schema):
    """Upgrade a copy of the C3 file atomically. Preserve all payload bytes and rowids."""
    db.executescript("BEGIN IMMEDIATE;" + ACTIVATIONS + ";" + schema + EXTENSION)
    if any(r["origin"] == "u" for r in db.execute("PRAGMA index_list(radar_activation)")):
        db.execute("ALTER TABLE radar_activation RENAME TO radar_activation_c3")
        db.execute(ACTIVATIONS)
        db.execute(
            "INSERT INTO radar_activation(rowid,owner,id,hash,enabled,body) SELECT rowid,owner,id,hash,enabled,body FROM radar_activation_c3"
        )
        db.execute("DROP TABLE radar_activation_c3")
    db.execute("""CREATE UNIQUE INDEX IF NOT EXISTS radar_live_scope ON radar_activation(
        owner,hash,COALESCE(json_extract(CAST(body AS TEXT),'$.policy'),'REPLAY')) WHERE enabled=1""")


def normalize(a):
    """Read legacy rows lazily. Disabled means paused, not archived."""
    a.setdefault("policy", REPLAY)
    a.setdefault("generation", 0)
    a.setdefault("lifecycle", "ACTIVE" if a["enabled"] else "PAUSED")
    a.setdefault("after", None)
    a.setdefault("ttl", None)
    return a


def interval(spec):
    return DURATIONS[spec.get("cadence", "15m")]


def sources(a, entry, t):
    """A v2 positive cross remains a state; expose its occurrence once, never per sample."""
    if a["version"]["spec"]["schema_version"] != "2.0.0":
        return entry.get("events", [])
    out = []
    for leaf in entry["trace"]:
        if leaf["state"] == "TRUE" and leaf["expected"].startswith("crosses-"):
            first = leaf["available_at"]
            if first and t - 900 < epoch(first) <= t:
                key = digest([a["semantic"], leaf["id"], leaf["data_id"]])
                ref = {k: leaf[k] for k in ("id", "data_id", "close_time", "available_at")}
                entry.setdefault("event_sources", []).append(
                    {"id": key, "at": first, "node": leaf["id"], "sources": [ref]}
                )
                out.append(key)
    return out


def episode(a, entry, t):
    """Advance the episode projection independently of the engine truth and step hash.

    Wall time never advances this clock. An unknown sample is not a false sample.
    End an expired episode at the first eligible step at or after its deadline.
    """
    state = entry["state"]
    active = a.get("episode")
    if active:
        entry["episode"] = active["id"]
        entry["deadline"] = iso(active["deadline"])
    if state == "BLOCKED_DATA":
        return "BLOCKED_DATA" if a["state"] != "BLOCKED_DATA" else None
    if state != "CONFIRMED":
        a["armed"] = True
    if active and (t >= active["deadline"] or state != "CONFIRMED"):
        kind = "EXPIRED" if t >= active["deadline"] else "INVALIDATED"
        entry.update(
            state=kind,
            reason="Episode deadline reached" if kind == "EXPIRED" else "Required expression became false",
        )
        a["episode"] = None
        a["expiry"] = None
        return kind
    if state != "CONFIRMED":
        return state if state != a["state"] else None
    if active:
        return "RECOVERED" if a["state"] == "BLOCKED_DATA" else None
    if not a.get("armed", True):
        entry.update(state="WATCHING", reason="Awaiting false before rearm")
        return "WATCHING" if a["state"] != "WATCHING" else None
    a["armed"] = False
    seconds = interval(a["version"]["spec"])
    if a["last_confirmed"] is not None and t - a["last_confirmed"] < seconds * a["cooldown"]:
        entry.update(state="WATCHING", reason="Cooldown; awaiting false before rearm")
        return "COOLDOWN"
    key = digest([a["id"], a["version"]["hash"], a["pinned"], t, entry["sourceEvents"]])
    deadline = t + seconds * a["ttl"]
    a["episode"] = {"id": key, "start": t, "deadline": deadline}
    a["expiry"] = iso(deadline)
    entry["episode"] = key
    entry["deadline"] = a["expiry"]
    return "CONFIRMED"


def record_episode(db, owner, a, entry, kind, t):
    key = entry.get("episode")
    if key and kind in ("CONFIRMED", "INVALIDATED", "EXPIRED"):
        row = {
            "activation": a["id"],
            "id": key,
            "time": t,
            "kind": kind,
            "event": entry["event"],
            "deadline": entry["deadline"],
            "trace_hash": entry["trace_hash"],
            "sourceEvents": entry["sourceEvents"],
        }
        db.execute(
            "INSERT INTO radar_episode VALUES(?,?,?,?)",
            (owner, key, "OPEN" if kind == "CONFIRMED" else "CLOSE", canonical(row)),
        )
    if (
        a["policy"] == OBSERVE
        and t > a["after"]
        and kind in ("CONFIRMED", "INVALIDATED", "EXPIRED", "BLOCKED_DATA")
    ):
        # Suppress the same observation across restart epochs, even after acknowledgement.
        logical = digest([a["version"]["hash"], a["pinned"], t, kind])
        db.execute(
            "INSERT INTO radar_attention(owner,event,logical) VALUES(?,?,?) ON CONFLICT(owner,logical) DO NOTHING",
            (owner, entry["event"], logical),
        )


def attention(db, owner, limit=100):
    rows = db.execute(
        """
      SELECT e.body,e.seq,i.pinned,count(*) OVER() AS total
      FROM radar_attention i JOIN radar_event e ON e.owner=i.owner AND e.id=i.event
      LEFT JOIN radar_ack a ON a.owner=i.owner AND a.event=i.event
      WHERE i.owner=? AND i.snooze_until<=? AND a.event IS NULL
      ORDER BY i.pinned DESC, CASE e.kind WHEN 'BLOCKED_DATA' THEN 0 WHEN 'CONFIRMED' THEN 1 ELSE 2 END,
        e.t DESC,e.seq DESC LIMIT ?
    """,
        (owner, int(time.time()), limit),
    ).fetchall()
    return (
        [
            dict(
                json.loads(r["body"]),
                seq=r["seq"],
                read=False,
                pinned=bool(r["pinned"]),
                whyNow="Pinned" if r["pinned"] else "New local observation after cutoff",
            )
            for r in rows
        ],
        rows[0]["total"] if rows else 0,
    )
