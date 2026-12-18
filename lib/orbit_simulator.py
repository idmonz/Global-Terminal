"""Offline, synthetic-only one-position accounting. No broker, credentials or network.

USDT ledgers use integer 10^-8 atoms. One 0.01 tick × one 10^-6 lot
equals one atom, so the entire accounting path is integer arithmetic.
"""

from __future__ import annotations

from dataclasses import dataclass

from .orbit_ast import engine_id, evaluator
from .orbit_data import DURATIONS, digest
from .orbit_revision import _verified

SIMULATOR = "orbit/sim-long-flat-v1"
USDT = 100_000_000
LOTS = 1_000_000
BPS = 10_000
LIMITS = {
    "cash": (1, 100_000_000),
    "fraction_bps": (1, BPS),
    "fee_bps": (0, 1000),
    "slippage_bps": (0, 1000),
    "hold_bars": (1, 1440),
    "split": (1, 2**40),
}


def _ceil(n, d):
    return (n + d - 1) // d


def _money(atoms):
    return None if atoms is None else atoms / USDT


@dataclass
class _Account:
    cash: int
    lots: int = 0
    basis: int = 0
    realized: int = 0
    exit_due: int = 0

    def fill(self, order, bar, settings, step):
        if bar is None or bar.available_at > order["bar_time"]:
            order["reason"] = "MISSING_OR_LATE_BAR"
            return
        buy = order["side"] == "BUY"
        slip = settings["slippage_bps"]
        bps = settings["fee_bps"]
        if buy:
            ticks = _ceil(bar.open * (BPS + slip), BPS)
            budget = self.cash * settings["fraction_bps"] // BPS
            lots = budget * BPS // (ticks * (BPS + bps))
        else:
            ticks = bar.open * (BPS - slip) // BPS
            lots = self.lots
        if not lots or not ticks:
            order["reason"] = "BELOW_LOT_OR_TICK"
            return
        value = lots * ticks
        fee = _ceil(value * bps, BPS)
        pnl = 0
        if buy:
            self.basis = value + fee
            self.cash -= self.basis
            self.lots = lots
            self.exit_due = order["open_time"] + step * settings["hold_bars"]
        else:
            self.cash += value - fee
            pnl = value - fee - self.basis
            self.realized += pnl
            self.basis = self.lots = self.exit_due = 0
        if self.cash < 0:
            raise ArithmeticError("cash_underflow")
        order.update(
            status="FILLED",
            reason="SIGNAL" if buy else "FIXED_HOLD",
            quantity=lots / LOTS,
            price=ticks / 100,
            fee=_money(fee),
            cash=_money(self.cash),
            realized=_money(pnl),
            slippage=_money(lots * abs(ticks - bar.open)),
            fee_atoms=str(fee),
            slippage_atoms=str(lots * abs(ticks - bar.open)),
            cash_atoms=str(self.cash),
            realized_atoms=str(pnl),
            position=self.lots / LOTS,
        )


def _metrics(curve, ledger, initial):
    last = curve[-1]
    peak = initial
    dd = 0
    gaps = 0
    for row in curve:
        nav = row["nav"]
        if nav is None:
            gaps += 1
            continue
        if peak is None:
            continue
        peak = max(peak, nav)
        dd = max(dd, 100 * (peak - nav) / peak if peak else 0)
    nav = last["nav"]
    fills = [o for o in ledger if o["status"] == "FILLED"]
    return {
        "nav": nav,
        "drawdown": None if gaps or initial is None else dd,
        "missing_marks": gaps,
        "return_pct": 100 * (nav - initial) / initial if nav is not None and initial else None,
        "realized": _money(sum(int(x["realized_atoms"]) for x in fills)),
        "unrealized": last["unrealized"],
        "fees": _money(sum(int(x["fee_atoms"]) for x in fills)),
        "slippage": _money(sum(int(x["slippage_atoms"]) for x in fills)),
        "exposure_pct": 100 * sum(r["quantity"] > 0 for r in curve) / len(curve),
        "conditions": sum(r["state"] == "TRUE" for r in curve),
        "signals": sum(r["signal"] for r in curve),
        "orders": len(ledger),
        "fills": len(fills),
        "trades": sum(x["side"] == "SELL" for x in fills),
        "blocked": sum(x["state"] == "UNKNOWN" for x in curve),
        "bars": len(curve),
        "unfilled": len(ledger) - len(fills),
        "position": last["quantity"],
        "cash": last["cash"],
    }


def simulate(spec, data, until, settings, cancel=None):
    """Chronological audit ledger, continuous capital across the IS/OOS boundary."""
    if type(spec)==dict and spec.get("schema_version") in ("3.1.0","3.2.0"):
        from .orbit_execution import simulate31
        return simulate31(spec,data,until,settings,cancel)
    if (
        type(settings) != dict
        or set(settings) != set(LIMITS)
        or any(type(settings[k]) != int or not lo <= settings[k] <= hi for k, (lo, hi) in LIMITS.items())
    ):
        raise ValueError("invalid_experiment_settings")
    if cancel and cancel():
        raise ValueError("cancelled")
    source = _verified(data)
    engine = evaluator(spec, data)
    step = DURATIONS[spec.get("cadence", "15m")]
    split = settings["split"]
    if (
        type(until) != int
        or until % step
        or not engine.start <= split < until <= engine.limit
        or split // step * step < engine.start
    ):
        raise ValueError("invalid_experiment_range")
    policy = {
        "simulator": SIMULATOR,
        "engine": engine_id(spec),
        "version": engine.version,
        "dataset": source,
        "symbol": spec["symbol"],
        "venue": "SIM",
        "mode": "REVISION_RESEARCH" if "revision" in data else "REPLAY",
        "known_at": data.get("revision", {}).get("known_at", until),
        "start": engine.start,
        "until": until,
        "calendar": "UTC 24x7",
        "cadence": spec.get("cadence", "15m"),
        "quote": "USDT",
        "tick": "0.01",
        "lot": "0.000001",
        "settings": settings.copy(),
        "timing": "next complete open; fixed hold; no intrabar orders",
    }
    account = _Account(settings["cash"] * USDT)
    peak = account.cash
    series = engine.bars[policy["cadence"]]
    curve = []
    ledger = []
    hashes = []
    armed = True
    pending = None
    warmup = 0
    valid = False
    for t in range(engine.start, until + 1, step):
        if cancel and cancel():
            raise ValueError("cancelled")
        bar = series.get(t)
        if pending is not None:
            account.fill(pending, bar, settings, step)
            pending = None
        decision = engine.step(t)
        hashes.append(digest(decision))
        state = decision["state"]
        if state != "UNKNOWN":
            valid = True
        if not valid:
            warmup += 1
        signal = state == "TRUE" and armed
        if state != "UNKNOWN":
            armed = state == "FALSE"
        mark = bar.close if bar and bar.available_at <= t else None
        nav = account.cash
        unrealized = 0
        if account.lots:
            if mark is None:
                nav = unrealized = None
            else:
                nav += account.lots * mark
                unrealized = account.lots * mark - account.basis
        if nav is not None:
            if nav != settings["cash"] * USDT + account.realized + unrealized:
                raise ArithmeticError("ledger_mismatch")
            peak = max(peak, nav)
        curve.append(
            {
                "time": t,
                "nav": _money(nav),
                "drawdown": 100 * (peak - nav) / peak if nav is not None else None,
                "cash": _money(account.cash),
                "quantity": account.lots / LOTS,
                "mark": mark / 100 if mark is not None else None,
                "realized": _money(account.realized),
                "unrealized": _money(unrealized),
                "state": state,
                "signal": signal,
            }
        )
        if (account.lots and t >= account.exit_due) or (not account.lots and signal):
            pending = {
                "time": t,
                "open_time": t,
                "bar_time": t + step,
                "side": "SELL" if account.lots else "BUY",
                "status": "UNFILLED",
                "reason": "END_OF_SAMPLE",
                "quantity": 0,
                "price": None,
                "fee": 0,
                "slippage": 0,
                "cash": _money(account.cash),
                "position": account.lots / LOTS,
                "realized": 0,
                "trace_hash": hashes[-1],
            }
            ledger.append(pending)
    pivot = (split - engine.start) // step + 1
    last_is = curve[pivot - 1]
    # Count costs on settlement bars, including an OOS fill from the final IS decision.
    return dict(
        policy,
        id=digest(policy),
        trace_hash=digest(hashes),
        curve=curve,
        ledger=ledger,
        warmup=warmup,
        metrics=_metrics(curve, ledger, settings["cash"]),
        split={
            "is": _metrics(curve[:pivot], [x for x in ledger if x["bar_time"] <= split], settings["cash"]),
            "oos": _metrics(
                curve[pivot:],
                [x for x in ledger if x["bar_time"] > split],
                last_is["nav"],
            ),
        },
    )
