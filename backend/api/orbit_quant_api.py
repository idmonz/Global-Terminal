"""Bounded, user-driven replay. A request can only advance its own job."""

import json
import time
from functools import lru_cache
from threading import BoundedSemaphore
from zlib import compress, decompress

from lib.orbit_data import canonical, digest, read_dataset
from lib.orbit_formula import PEERS, extended_registry, registry
from lib.orbit_history import long_dataset
from lib.orbit_quant import DEFAULT, EXAMPLES, POLICY, Experiment, contract, dataset
from lib.orbit_revision import revise
from lib.research_workspace_db import get_connection
from lib.setup_radar import RadarError
from .orbit_research import fields, key

PAGE = 240
MAX_ADVANCE = 4800
SLOTS = BoundedSemaphore(2)


@lru_cache(maxsize=3)
def feed_for(symbol, history, edits):
    source = long_dataset(symbol) if history == "60000" else read_dataset()
    rows = source["instruments"][symbol]["series"]["15m"]
    for index, (t, delta) in enumerate(edits):
        close = next(r[4] for r in source["instruments"][symbol]["series"]["15m"] if r[0] == t)
        source = revise(source, symbol, [dict(time=t, close=close + delta)], rows[-1][0] + index + 1)
    return dataset(source, symbol)


def read(db, owner, id, kind, part=0):
    row = db.execute(
        "SELECT body FROM orbit_quant54 WHERE owner=? AND key=? AND kind=? AND part=?",
        (owner, key(id), kind, part),
    ).fetchone()
    if not row:
        raise RadarError("Unavailable reference", 404)
    return json.loads(decompress(row[0]))


def write(db, owner, id, kind, obj, part=0):
    b = compress(canonical(obj), 1)
    if len(b) > 512000:
        raise RadarError("Study storage limit", 413)
    db.execute(
        "INSERT INTO orbit_quant54 VALUES(?,?,?,?,?) ON CONFLICT(owner,key,kind,part) DO UPDATE SET body=excluded.body",
        (owner, id, kind, part, b),
    )
    if (
        db.execute("SELECT sum(length(body)) FROM orbit_quant54 WHERE owner=?", (owner,)).fetchone()[0]
        > 64000000
    ):
        raise RadarError("Workspace storage limit", 413)


def listing(db, owner, kind):
    rows = db.execute(
        "SELECT body FROM orbit_quant54 WHERE owner=? AND kind=? ORDER BY rowid DESC LIMIT 64",
        (owner, kind),
    )
    return [json.loads(decompress(r[0])) for r in rows]


def study(spec):
    try:
        return contract(spec)
    except ValueError as error:
        raise RadarError(str(error)[:180], 422) from None


def linked(v, history, edits):
    sym = v["spec"]["symbol"]
    data = feed_for(sym, history, edits)
    others = sorted({PEERS[n["op"]] for n in v["graph"]["nodes"] if n["op"] in PEERS})
    if not others:
        return data
    peers = {}
    hashes = []
    for symbol in others:
        peer = data if symbol == sym else feed_for(symbol, history, ())
        if (data["first"], data["last"]) != (peer["first"], peer["last"]):
            raise RadarError("peer clock mismatch", 422)
        peers[symbol] = peer["series"]
        hashes.append([symbol, peer["source"]])
    return dict(data, peers=peers, source=digest([data["source"], hashes]))


def feed(v, job):
    s = v["spec"]
    return linked(v, s["history"], tuple(map(tuple, job["edits"])))


def stored(db, owner, id):
    v = read(db, owner, id, "version")
    current = study(v["spec"])
    if current["version"] != v["version"]:
        raise RadarError("Historical implementation required", 409)
    return current


def start(db, owner, id, edits, parent=None):
    v = stored(db, owner, id)
    k = digest([id, edits])
    if db.execute(
        "SELECT 1 FROM orbit_quant54 WHERE owner=? AND key=? AND kind='job'", (owner, k)
    ).fetchone():
        return read(db, owner, k, "job")
    if len(listing(db, owner, "job")) >= 64:
        raise RadarError("Run quota", 409)
    job = dict(
        key=k,
        study=id,
        version=v["version"],
        edits=edits,
        parent=parent,
        symbol=v["spec"]["symbol"],
        title=v["spec"]["title"],
        total=int(v["spec"]["history"]),
        offset=0,
        status="ready",
        revision=0,
        updated=int(time.time()),
        metrics=None,
        curve=[],
        latest=None,
    )
    write(db, owner, k, "job", job)
    return job


def advance(db, owner, a, cancel):
    fields(a, {"job", "revision", "count"})
    k = a["job"]
    j = read(db, owner, k, "job")
    if (
        type(a["revision"]) != int
        or j["revision"] != a["revision"]
        or j["status"] in ("complete", "paused")
    ):
        raise RadarError("Refresh stale checkpoint", 409)
    if type(a["count"]) != int or not 1 <= a["count"] <= MAX_ADVANCE:
        raise ValueError("batch limit")
    v = stored(db, owner, j["study"])
    data = feed(v, j)
    saved = read(db, owner, k, "cursor") if j["offset"] else None
    engine = Experiment(v, data, saved)
    if engine.state["done"] != j["offset"] or j["total"] != engine.total:
        raise RadarError("Invalid checkpoint", 409)
    end = min(engine.total, j["offset"] + a["count"])
    checkpoints = []
    for offset in range(j["offset"], end):
        if offset % 20 == 0 and cancel():
            raise RadarError("Cancelled", 409)
        if offset % PAGE == 0:
            checkpoints.append((offset, canonical(engine.checkpoint())))
        row = engine.tick()
        if (offset + 1) % (engine.total // 240) == 0:
            j["curve"].append([row["t"], row["nav"], row["benchmark"], row["drawdown"]])
        if row["trigger"]:
            j["latest"] = row["t"]
    db.execute("BEGIN IMMEDIATE")
    now = read(db, owner, k, "job")
    if now["revision"] != j["revision"] or cancel():
        raise RadarError("Checkpoint changed", 409)
    for offset, raw in checkpoints:
        write(db, owner, k, "checkpoint", json.loads(raw), offset)
    write(db, owner, k, "cursor", engine.checkpoint())
    j.update(
        offset=end,
        revision=j["revision"] + 1,
        status="complete" if end == engine.total else "running",
        updated=int(time.time()),
        metrics=engine.metrics(),
        source=data["source"],
        first=data["first"],
        known=data["known"],
    )
    write(db, owner, k, "job", j)
    return j


def page(db, owner, j, at):
    if type(at) != int or not 0 <= at < j["offset"]:
        raise ValueError("page range")
    v = stored(db, owner, j["study"])
    first = at // PAGE * PAGE
    engine = Experiment(v, feed(v, j), read(db, owner, j["key"], "checkpoint", first))
    rows = []
    for offset in range(first, min(first + PAGE, j["offset"])):
        row = engine.tick()
        if offset == at:
            row["trace"] = dict(
                values=engine.runner.state["values"].copy(),
                why=engine.runner.state["reasons"].copy(),
                nodes=v["graph"]["nodes"],
                outputs=v["graph"]["outputs"],
                witness={
                    i: dict(s)
                    for i, s in enumerate(engine.runner.state["registers"])
                    if "witness" in s or "start" in s
                },
            )
        rows.append(row)
    return dict(rows=rows, first=first, at=at, job=j["key"], version=j["version"], source=j["source"])


def dispatch(db, owner, op, a, cancel):
    if op == "open":
        fields(a, set())
        jobs = listing(db, owner, "job")
        return dict(
            registry=registry(),
            registry41=extended_registry(),
            examples=EXAMPLES,
            policy=DEFAULT,
            bounds=POLICY,
            page=PAGE,
            batch=MAX_ADVANCE,
            jobs=[{k: v for k, v in j.items() if k != "curve"} for j in jobs],
            versions=listing(db, owner, "version"),
            notes=listing(db, owner, "note"),
        )
    if op in ("preview", "validate", "publish"):
        fields(a, {"spec"})
        v = study(a["spec"])
        version = dict(spec=v["spec"], key=digest(v["spec"]), version=v["version"])
        if op == "preview":
            # Draft-only, never hydrate a 60k run or write a checkpoint implicitly.
            preview = linked(v, "1440", ())
            engine = Experiment(v, preview)
            rows = []
            for offset in range(engine.total):
                if offset % 40 == 0 and cancel():
                    raise RadarError("Interrupted", 409)
                tick = engine.tick()
                if offset >= engine.total - PAGE:
                    rows.append(tick)
            return dict(version, graph=v["graph"], rows=rows, source=preview["source"])
        if op == "validate":
            return dict(version, graph=v["graph"])
        db.execute("BEGIN IMMEDIATE")
        if len(listing(db, owner, "version")) >= 64:
            raise RadarError("Version quota", 409)
        write(db, owner, version["key"], "version", version)
        return version
    if op == "activate":
        fields(a, {"study"})
        db.execute("BEGIN IMMEDIATE")
        return start(db, owner, a["study"], [])
    if op == "advance":
        return advance(db, owner, a, cancel)
    if op == "forget":
        fields(a, {"note"})
        db.execute("BEGIN IMMEDIATE")
        read(db, owner, a["note"], "note")
        db.execute(
            "DELETE FROM orbit_quant54 WHERE owner=? AND kind='note' AND key=?", (owner, a["note"])
        )
        return dict(deleted=True)
    if op in ("pause", "resume", "branch", "note"):
        db.execute("BEGIN IMMEDIATE")
    j = read(db, owner, a["job"], "job")
    if op == "run":
        fields(a, {"job"})
        return j
    if op == "branch":
        fields(a, {"job", "t", "delta"})
        if (
            j["status"] != "complete"
            or len(j["edits"]) >= 4
            or type(a["t"]) != int
            or a["t"] % 900
            or type(a["delta"]) != int
            or not 0 < abs(a["delta"]) <= 10000
        ):
            raise ValueError("invalid correction")
        v = stored(db, owner, j["study"])
        b = feed(v, j)["series"]["15m"].get(a["t"])
        if not b or not b.low <= b.close + a["delta"] <= b.high:
            raise RadarError("Close outside observed range", 422)
        return start(db, owner, j["study"], j["edits"] + [[a["t"], a["delta"]]], j["key"])
    if op in ("pause", "resume"):
        fields(a, {"job", "revision"})
        if j["status"] == "complete" or type(a["revision"]) != int or a["revision"] != j["revision"]:
            raise RadarError("Refresh stale checkpoint", 409)
        j.update(revision=j["revision"] + 1, status="paused" if op == "pause" else "ready")
        write(db, owner, j["key"], "job", j)
        return j
    if op == "page":
        fields(a, {"job", "at"})
        return page(db, owner, j, a["at"])
    if op == "note":
        fields(a, {"job", "at", "hash", "text"})
        if (
            type(a["text"]) != str
            or not 1 <= len(a["text"].strip()) <= 320
            or len(listing(db, owner, "note")) >= 64
        ):
            raise ValueError("note limit")
        result = page(db, owner, j, a["at"])
        proof = result["rows"][a["at"] - result["first"]]
        if key(a["hash"]) != proof["hash"]:
            raise RadarError("Invalid evidence", 409)
        note = dict(
            a, key=digest(a), version=j["version"], source=j["source"], t=proof["t"], symbol=j["symbol"]
        )
        write(db, owner, note["key"], "note", note)
        return note
    raise ValueError("invalid study action")


def quant(store, owner, op, params, cancel):
    if not SLOTS.acquire(blocking=False):
        raise RadarError("Research busy", 429)
    try:
        with get_connection(store.db_path) as db:
            return dispatch(db, owner, op, params, cancel)
    finally:
        SLOTS.release()
