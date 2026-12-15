"""ORBIT v1. Research fixtures only. Wire prices use integral ticks, clocks use UTC seconds."""
from __future__ import annotations

import hashlib
import json
from dataclasses import astuple, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import TypedDict

ROOT = Path(__file__).resolve().parents[1]
CLOCK = "2026-06-16T00:00:00Z"
DURATIONS = {"15m": 900, "1h": 3600, "4h": 14400, "1d": 86400}
CRYPTO = ("BTCUSDT", "ETHUSDT", "SOLUSDT")
SEED = "orbit-ohlcv-1"


def canonical(value) -> bytes:
    return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":")).encode()


def digest(value) -> str:
    return hashlib.sha256(canonical(value)).hexdigest()


def epoch(value: str) -> int:
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.utcoffset() is None or dt.microsecond:
        raise ValueError("Expected offset-aware whole seconds")
    return int(dt.timestamp())


def iso(t: int) -> str:
    return datetime.fromtimestamp(t, timezone.utc).isoformat().replace("+00:00", "Z")


class DataProvenance(TypedDict):
    provider: str
    source: str
    mode: str
    quality: str
    rights: dict[str, bool]
    revision: int
    dataset_hash: str


@dataclass(frozen=True, slots=True)
class BarObservation:
    close_time: int
    open: int
    high: int
    low: int
    close: int
    volume: int
    observed_at: int
    retrieved_at: int
    available_at: int

    def open_time(self, seconds: int) -> int:
        return self.close_time - seconds


def visible(rows: list[BarObservation], interval: str, as_of: int) -> list[BarObservation]:
    """One immutable revision per input. Missing slots are gaps, never forward filled."""
    step = DURATIONS[interval]
    prior = -1
    result = []
    for b in rows:
        if (any(type(v) is not int or abs(v) >= 2**53 for v in astuple(b))
                or b.close_time <= prior or b.close_time % step or b.volume < 0
                or not 0 < b.low <= min(b.open, b.close) <= max(b.open, b.close) <= b.high
                or not b.close_time <= b.observed_at <= b.retrieved_at <= b.available_at):
            raise ValueError("Invalid OHLCV, order, alignment or availability")
        prior = b.close_time
        if b.available_at <= as_of:
            result.append(b)
    return result


def aggregate(rows: list[BarObservation], target: str, as_of: int) -> list[BarObservation]:
    step = DURATIONS[target]
    groups: dict[int, list[BarObservation]] = {}
    for bar in visible(rows, "15m", as_of):
        end = ((bar.close_time - 1) // step + 1) * step
        groups.setdefault(end, []).append(bar)
    return [BarObservation(
        end, group[0].open, max(r.high for r in group), min(r.low for r in group),
        group[-1].close, sum(r.volume for r in group), max(r.observed_at for r in group),
        max(r.retrieved_at for r in group), max(r.available_at for r in group),
    ) for end, group in groups.items() if len(group) == step // 900]


def generate(symbol: str, step: int, count: int, clock: int) -> list[BarObservation]:
    rows = []
    price = {"BTCUSDT": 6_320_000, "ETHUSDT": 340_000, "SOLUSDT": 14_000}.get(symbol, 18000)
    start = epoch("2026-06-01T00:00:00Z") if step == 900 else epoch("2026-04-01T00:00:00Z")
    for t in range(start + step, min(start + count * step, clock) + 1, step):
        rnd = int(digest([SEED, symbol, t])[:12], 16)
        delta = (rnd % 101 - 50) * (1 if step == 900 else 5)
        close = price + price * delta // 10000
        wick = max(1, price * (1 + rnd // 101 % 25) // 10000)
        rows.append(BarObservation(t, price, max(price, close)+wick, min(price, close)-wick, close,
                                   100 + rnd % 12000, t, t, t))
        price = close
    return rows


def build(clock: str = CLOCK) -> dict:
    end = epoch(clock)
    universe = json.loads((ROOT / "static/investor-profile-v1.json").read_bytes())["universe"]
    instruments = {}
    for symbol in universe:
        crypto = symbol in CRYPTO
        native = "15m" if crypto else "1d"
        base = generate(symbol, DURATIONS[native], 1440 if crypto else 76, end)
        series = {native: visible(base, native, end)}
        if crypto:
            series.update({tf: aggregate(base, tf, end) for tf in ("1h", "4h", "1d")})
        currency = "USDT" if crypto else "USD"
        instruments[symbol] = {
            "venue": "SIM", "product": "spot" if crypto else "daily-proxy",
            "base": symbol.removesuffix("USDT"), "quote": currency, "currency": currency,
            "tick": "0.01", "calendar": "UTC 24x7 simulation, no exchange holidays", "native": native,
            # v1 pack invariant: all three synthetic clocks equal bar close.
            "series": {tf: [astuple(r)[:6] for r in rows] for tf, rows in series.items()},
        }
    payload = {"schema_version": 1, "clock": iso(end), "seed": SEED, "instruments": instruments}
    meta: DataProvenance = dict(provider="ORBIT generator", source="scripts/export_orbit.py",
        mode="synthetic", quality="simulated clocks at close", revision=1, dataset_hash=digest(payload),
        rights=dict(display=True, store=True, derived=True, replay=True, paid=False))
    return {**payload, "provenance": meta}


def read_dataset(path=ROOT / "static/orbit-v1.json") -> dict:
    dataset = json.loads(path.read_bytes())
    meta = dataset.pop("provenance")
    if digest(dataset) != meta["dataset_hash"] or meta["mode"] != "synthetic" or not meta["rights"]["replay"]:
        raise ValueError("Dataset integrity or rights failure")
    return {**dataset, "provenance": meta}


def unpack(dataset: dict, symbol: str, tf: str) -> list[BarObservation]:
    rows = dataset["instruments"][symbol]["series"][tf]
    return visible([BarObservation(*row, *([row[0]] * 3)) for row in rows], tf, epoch(dataset["clock"]))
