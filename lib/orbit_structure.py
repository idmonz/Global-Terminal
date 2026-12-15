"""Bounded descriptive structure events for closed UTC bars, not a forecast.

Definitions are local and deliberately explicit. No claims of compatibility with
external script conventions. Only confirmed pivot *prices* are scalar AST inputs.
"""

from __future__ import annotations

from collections import deque

from .orbit_data import DURATIONS, visible

PIVOT_HIGH = "CONFIRMED_PIVOT_HIGH_V1"
PIVOT_LOW = "CONFIRMED_PIVOT_LOW_V1"
PIVOTS = (PIVOT_HIGH, PIVOT_LOW)


def _confirmed(rows, left, right):
    if len(rows) != left + right + 1:
        return
    center = rows[left]
    peers = [r for i, r in enumerate(rows) if i != left]
    if center.high > max(r.high for r in peers):
        yield PIVOT_HIGH, center.high, center.close_time
    if center.low < min(r.low for r in peers):
        yield PIVOT_LOW, center.low, center.close_time


def pivot_history(index, tf, name, n):
    """Most recent confirmed level and its center per closed bar, reset on gaps."""
    result = {}
    centers = {}
    window = deque(maxlen=2 * n + 1)
    value = center = None
    known = 0
    for t, b in index.items():
        if window and t - window[-1].close_time != DURATIONS[tf]:
            window.clear()
            value = center = None
            known = 0
        window.append(b)
        known = max(known, b.available_at)
        for kind, price, origin in _confirmed(window, n, n):
            if kind == name:
                value, center = price, origin
        if value is not None:
            result[t] = (b.close, value, known)
            centers[t] = center
    return result, centers


def structure_events(rows, tf, as_of, *, left, right, min_gap):
    """Small offline oracle. Closed breaks, wick rejections and three-candle gaps.

    min_gap is measured in source bars from the pivot center, inclusive.
    Unknown order is never resolved from high/low. Events at the same close
    are co-observations. The serialized order is not an intrabar sequence.
    """
    if (
        tf not in DURATIONS
        or type(as_of) != int
        or not all(type(x) == int for x in (left, right, min_gap))
        or not 1 <= left <= 20
        or not 1 <= right <= 20
        or not 1 <= min_gap <= 96
        or len(rows) > 1440
    ):
        raise ValueError("invalid_structure")
    output = []
    active = {}
    gaps = []
    direction = None
    step = DURATIONS[tf]
    window = deque(maxlen=left + right + 1)
    known = 0
    for bar in visible(rows, tf, 2**53):
        t = bar.close_time
        if t > as_of:
            break
        if window and t - window[-1].close_time != step:
            window.clear()
            active.clear()
            gaps.clear()
            direction = None
            known = 0
        # A late bar can affect every subsequent break and direction change.
        known = max(known, bar.available_at)
        if known > as_of:
            break
        common = {"time": t, "available_at": known, "interval": tf}
        if window:
            previous = window[-1]
            for name, (price, origin) in list(active.items()):
                up = name == PIVOT_HIGH
                side = "UP" if up else "DOWN"
                broke = previous.close <= price < bar.close if up else previous.close >= price > bar.close
                swept = bar.high > price > bar.close if up else bar.low < price < bar.close
                if broke:
                    del active[name]
                if t - origin < step * min_gap:
                    continue
                if broke or swept:
                    kind = "SWEEP"
                    if broke:
                        kind = "CHOCH" if direction is not None and side != direction else "BOS"
                        direction = side
                    output.append(dict(common, kind=kind, side=side, origin=origin, price=price))
        remain = []
        for gap in gaps:
            filled = bar.low <= gap["low"] if gap["side"] == "UP" else bar.high >= gap["high"]
            if filled:
                output.append(dict(common, kind="FVG_INVALIDATED", side=gap["side"], origin=gap["time"]))
            else:
                remain.append(gap)
        gaps = remain
        if len(window) >= 2:
            first = window[-2]
            if first.high < bar.low or first.low > bar.high:
                up = first.high < bar.low
                gap = dict(
                    common,
                    kind="FVG",
                    side="UP" if up else "DOWN",
                    origin=first.close_time,
                    low=first.high if up else bar.high,
                    high=bar.low if up else first.low,
                )
                output.append(gap)
                gaps.append(gap)
        window.append(bar)
        for name, price, origin in _confirmed(window, left, right):
            active[name] = (price, origin)
            output.append(dict(common, kind=name, origin=origin, price=price))
    return output
