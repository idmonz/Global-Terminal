"""DATA-02. Bounded offline transport port. No credentials, URLs or live provider in this path."""

from __future__ import annotations

import json
import time
from dataclasses import asdict, astuple, dataclass
from typing import Protocol

from .orbit_data import ROOT, BarObservation, aggregate, canonical, digest, visible
from .research_workspace_db import get_connection

SIM = "orbit-sim"


@dataclass(frozen=True)
class InstrumentSpec:
    symbol: str = "BTCUSDT"
    base: str = "BTC"
    quote: str = "USDT"
    venue: str = "SIM"
    product: str = "spot"
    tick: str = "0.01"
    lot: str = "1 simulated unit"
    timezone: str = "UTC"
    calendar: str = "24/7 simulated"
    clock: str = "fixture epoch seconds"


@dataclass(frozen=True)
class ProviderCapability:
    source: str = SIM
    mode: str = "synthetic"
    instrument: InstrumentSpec = InstrumentSpec()
    native: str = "15m"
    derived: tuple = ("1h", "4h")


class ProviderRightsRegistry:
    def __init__(self):
        self.rules = json.loads((ROOT / "static/orbit-rights.json").read_bytes())

    def require(self, capability, actions):
        rule = self.rules.get(capability.source, {})
        if (
            capability != ProviderCapability()
            or rule.get("owner_status") != "fixture_only"
            or not actions
            or any(rule.get(k) is not True for k in actions)
        ):
            raise PermissionError("BLOCKED_RIGHTS")
        return rule.copy()


class Transport(Protocol):
    def __call__(self, since: int, until: int, *, timeout: int) -> tuple[int, dict]: ...


def fetch_page(transport, first, last, pause):
    for attempt in range(3):
        try:
            status, body = transport(first, last, timeout=3)
        except TimeoutError:
            status, body = 504, {}
        if status == 200:
            return body
        if status not in (429, 500, 502, 503, 504) or attempt == 2:
            break
        delay = body.get("retry_after", 0)
        if type(delay) is not int or not 0 <= delay <= 5:
            break
        pause(max(delay, 0.25 * 2**attempt))
    raise ConnectionError("Unavailable. Retry later.")


def _int(value):
    return type(value) is int and 0 < value < 2**53


def ingest(
    cap: ProviderCapability, transport: Transport, first: int, last: int, now: int, *, pause=time.sleep
):
    rights = ProviderRightsRegistry().require(
        cap, ("access", "display", "store", "historical_replay", "derived")
    )
    if (
        not all(map(_int, [first, last, now]))
        or not first <= last <= now
        or (last - first) // 900 >= 1440
        or first % 900
        or last % 900
    ):
        raise ValueError("Invalid closed window")
    hashes = []
    rows = []
    for start in range(first, last + 1, 128 * 900):
        end = min(start + 127 * 900, last)
        page = fetch_page(transport, start, end, pause)
        if (
            not isinstance(page, dict)
            or set(page) != {"source", "instrument", "clock", "bars"}
            or page["source"] != cap.source
            or page["instrument"] != asdict(cap.instrument)
            or not _int(page["clock"])
            or abs(page["clock"] - now) > 30
            or type(page["bars"]) is not list
            or len(page["bars"]) > 128
        ):
            raise ValueError("Source, clock or product mismatch")
        for wire in page["bars"]:
            if type(wire) is not list or len(wire) != 10 or not all(type(x) is int for x in wire):
                raise ValueError("Bad bar")
            opening, close, *observations = wire
            b = BarObservation(close, *observations)
            if not (
                opening == close - 900
                and start <= close <= end
                and close <= page["clock"]
                and b.retrieved_at <= now
                and b.available_at <= now
            ):
                raise ValueError("Incomplete or unavailable")
            rows.append(b)
        hashes.append(digest(page))
    bars = visible(rows, "15m", now)
    seen = {b.close_time for b in bars}
    missing = [t for t in range(first, last + 1, 900) if t not in seen]
    payload = {
        "capability": asdict(cap),
        "rights": rights,
        "first": first,
        "last": last,
        "retrieved_at": now,
        "policy": "Synthetic observation clocks only. No historical vendor availability inferred.",
        "quality": "UNKNOWN" if missing else "complete",
        "gaps": missing,
        "pages": hashes,
        "bars": [list(astuple(b)) for b in bars],
    }
    return json.loads(canonical(dict(payload, dataset_id=digest(payload))))


class IngestionLedger:
    """Independent scoped immutable revisions by source, contract, closed range and knowledge time."""

    def __init__(self, path):
        self.path = path
        with get_connection(path) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS orbit_ingest(
                tenant TEXT,series TEXT,revision INTEGER,known INTEGER,hash TEXT,body BLOB,
                PRIMARY KEY(tenant,series,revision), UNIQUE(tenant,series,hash))""")

    @staticmethod
    def key(cap, first, last):
        return digest([asdict(cap), first, last])

    def collect(self, tenant, cap, transport, first, last, now, *, pause=time.sleep):
        snapshot = ingest(cap, transport, first, last, now, pause=pause)
        series = self.key(cap, first, last)
        with get_connection(self.path) as db:
            db.execute("BEGIN IMMEDIATE")
            args = (tenant, series)
            old = db.execute(
                "SELECT revision FROM orbit_ingest WHERE tenant=? AND series=? AND hash=?",
                (*args, snapshot["dataset_id"]),
            ).fetchone()
            if old:
                return old[0]
            prev = db.execute(
                "SELECT revision,known,hash FROM orbit_ingest WHERE tenant=? AND series=? ORDER BY revision DESC LIMIT 1",
                args,
            ).fetchone()
            if prev and prev[1] >= now:
                raise ValueError("Nonmonotonic knowledge time")
            revision = prev[0] + 1 if prev else 1
            envelope = dict(snapshot, revision=revision, supersedes=prev[2] if prev else None)
            db.execute(
                "INSERT INTO orbit_ingest VALUES(?,?,?,?,?,?)",
                (*args, revision, now, snapshot["dataset_id"], canonical(envelope)),
            )
            return revision

    def read(self, tenant, cap, first, last, as_of):
        ProviderRightsRegistry().require(cap, ("display", "historical_replay", "derived"))
        if not _int(as_of):
            raise ValueError("Invalid knowledge time")
        with get_connection(self.path) as db:
            row = db.execute(
                "SELECT body,hash FROM orbit_ingest WHERE tenant=? AND series=? AND known<=? ORDER BY revision DESC LIMIT 1",
                (tenant, self.key(cap, first, last), as_of),
            ).fetchone()
        if row is None:
            return None
        record = json.loads(row[0])
        if row[1] != record["dataset_id"] or row[1] != digest(
            {k: v for k, v in record.items() if k not in {"dataset_id", "supersedes", "revision"}}
        ):
            raise ValueError("Checksum mismatch")
        stale = as_of - last >= 900
        bars = visible([BarObservation(*b) for b in record["bars"]], "15m", as_of)
        derived = {tf: [asdict(b) for b in aggregate(bars, tf, as_of)] for tf in cap.derived}
        return dict(record, derived=derived, stale=stale, eligible=not stale and not record["gaps"])
