"""Demo or explicit user snapshots valued at complete SIM closes."""

from __future__ import annotations

import math
from decimal import Decimal, localcontext

import pandas as pd

from lib.orbit_data import epoch, unpack
from lib.risk import (
    compute_drawdown_series,
    compute_returns,
    compute_risk_contribution_proxy,
)

UNITS = {"BTCUSDT": 0.1, "ETHUSDT": 1.5, "SOLUSDT": 20}
BENCHMARK = "BTCUSDT"


def exposure(dataset: dict, t: int, holdings=None) -> dict:
    meta = dataset["provenance"]
    if meta["mode"] != "synthetic" or not meta["rights"]["derived"]:
        raise ValueError("blocked_rights")
    times = range(dataset["instruments"][BENCHMARK]["series"]["15m"][0][0], t + 1, 900)
    units = (
        {r["symbol"]: Decimal(r["quantity"]) for r in holdings}
        if holdings is not None
        else {k: Decimal(str(v)) for k, v in UNITS.items()}
    )
    if not units or any(q <= 0 or not q.is_finite() for q in units.values()):
        raise ValueError("empty_portfolio")
    marks = {}
    for symbol in dict.fromkeys([*units, BENCHMARK]):
        asset = dataset["instruments"][symbol]
        if (asset["quote"], asset["venue"], asset["tick"]) != ("USDT", "SIM", "0.01"):
            raise ValueError("invalid_instrument")
        rows = [r for r in unpack(dataset, symbol, "15m") if r.available_at <= t]
        if not rows or [r.close_time for r in rows] != list(times) or times[-1] != t:
            raise ValueError("mark_gap")
        marks[symbol] = [r.close for r in rows]
    prices = pd.DataFrame({s: marks[s] for s in units}, index=times) / 100
    with localcontext() as context:
        context.prec = 50
        values = {s: units[s] * marks[s][-1] / 100 for s in units}
        history = [sum(q * marks[s][i] for s, q in units.items()) / 100 for i in range(len(times))]
        nav = history[-1]
        weights = pd.Series({s: float(v / nav) for s, v in values.items()})
        pnl = None
        if holdings and all(h["cost"] and (not h["acquired"] or epoch(h["acquired"]) <= t) for h in holdings):
            pnl = nav - sum(units[h["symbol"]] * Decimal(h["cost"]) for h in holdings)
    equity = pd.Series([float(x) for x in history], index=times)
    returns = compute_returns(prices)
    risk = {}
    covariance = None
    if len(returns) >= 2:
        covariance = returns.cov().to_numpy().tolist()
        contribution = compute_risk_contribution_proxy(returns, weights.to_numpy())
        if math.isclose(contribution["risk_contribution"].sum(), 1):
            risk = contribution.set_index("asset")["risk_contribution"].to_dict()
    # Scale to avoid the legacy helper's fractional-return heuristic below 1 USDT.
    dd = -100 * compute_drawdown_series(equity / equity.iloc[0])
    benchmark = pd.Series(marks[BENCHMARK], index=times) / marks[BENCHMARK][0] * equity.iloc[0]

    def number(v):
        return float(v) if math.isfinite(v) else None

    return {
        "t": t,
        "dataset": meta["dataset_hash"],
        "source": meta["source"],
        "mode": "synthetic demo" if holdings is None else "user snapshot · hypothetical",
        "pnl": float(pnl) if pnl is not None else None,
        "pnl_decimal": str(pnl) if pnl is not None else None,
        "nav_decimal": str(nav),
        "covariance": covariance,
        "observations": len(returns),
        "currency": "USDT",
        "benchmark": BENCHMARK,
        "coverage": f"{len(units)}/{len(units)}",
        "nav": float(equity.iloc[-1]),
        "return_pct": float(100 * (equity.iloc[-1] / equity.iloc[0] - 1)),
        "drawdown": float(dd.max()),
        "rows": [
            {
                "symbol": s,
                "quantity": float(q),
                "quantity_decimal": str(q),
                "mark": float(prices[s].iloc[-1]),
                "value": float(values[s]),
                "weight": float(weights[s]),
                "risk": risk.get(s),
            }
            for s, q in units.items()
        ],
        "curve": [
            {"time": i, "nav": n, "drawdown": d, "benchmark": b}
            for i, n, d, b in zip(times, equity, dd, benchmark)
        ],
        "correlation": [[number(x) for x in row] for row in returns.corr().to_numpy()],
    }
