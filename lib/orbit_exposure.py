"""Point-in-time demo exposure using the internal synthetic close series only."""

from __future__ import annotations

import math

import pandas as pd

from lib.orbit_data import unpack
from lib.risk import (
    compute_drawdown_series,
    compute_returns,
    compute_risk_contribution_proxy,
)

UNITS = {"BTCUSDT": 0.1, "ETHUSDT": 1.5, "SOLUSDT": 20}
BENCHMARK = "BTCUSDT"


def exposure(dataset: dict, t: int) -> dict:
    meta = dataset["provenance"]
    if meta["mode"] != "synthetic" or not meta["rights"]["derived"]:
        raise ValueError("blocked_rights")
    times = range(dataset["instruments"][BENCHMARK]["series"]["15m"][0][0], t + 1, 900)
    marks = {}
    for symbol in UNITS:
        asset = dataset["instruments"][symbol]
        if (asset["quote"], asset["venue"], asset["tick"]) != ("USDT", "SIM", "0.01"):
            raise ValueError("invalid_instrument")
        rows = [r for r in unpack(dataset, symbol, "15m") if r.available_at <= t]
        if not rows or [r.close_time for r in rows] != list(times) or times[-1] != t:
            raise ValueError("mark_gap")
        marks[symbol] = [r.close / 100 for r in rows]
    prices = pd.DataFrame(marks, index=times)
    values = prices.mul(pd.Series(UNITS))
    equity = values.sum(axis=1)
    weights = values.iloc[-1] / equity.iloc[-1]
    returns = compute_returns(prices)
    risk = {}
    if len(returns) >= 2:
        contribution = compute_risk_contribution_proxy(returns, weights.to_numpy())
        if math.isclose(contribution["risk_contribution"].sum(), 1):
            risk = contribution.set_index("asset")["risk_contribution"].to_dict()
    dd = -100 * compute_drawdown_series(equity)
    benchmark = prices[BENCHMARK] / prices[BENCHMARK].iloc[0] * equity.iloc[0]

    def number(v):
        return float(v) if math.isfinite(v) else None

    return {
        "t": t,
        "dataset": meta["dataset_hash"],
        "source": meta["source"],
        "mode": "synthetic demo",
        "currency": "USDT",
        "benchmark": BENCHMARK,
        "coverage": "3/3",
        "nav": float(equity.iloc[-1]),
        "return_pct": float(100 * (equity.iloc[-1] / equity.iloc[0] - 1)),
        "drawdown": float(dd.max()),
        "rows": [
            {
                "symbol": s,
                "quantity": q,
                "mark": float(prices[s].iloc[-1]),
                "value": float(values[s].iloc[-1]),
                "weight": float(weights[s]),
                "risk": risk.get(s),
            }
            for s, q in UNITS.items()
        ],
        "curve": [
            {"time": i, "nav": n, "drawdown": d, "benchmark": b}
            for i, n, d, b in zip(times, equity, dd, benchmark)
        ],
        "correlation": [[number(x) for x in row] for row in returns.corr().to_numpy()],
    }
