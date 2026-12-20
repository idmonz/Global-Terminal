"""Independent close -> next open model. The oracle receives no engine rows."""
from fractions import Fraction
from math import ceil, floor

import pytest

from lib.orbit_data import BarObservation
from lib.orbit_quant import DEFAULT, Experiment, contract


def oracle(bars):
    cash = peak = 10000 * 10**8
    lots = basis = realized = fee_total = slip = trades = 0
    entry_tick = expiry = 0
    drawdown = 0
    pending = None
    armed = True
    for j, (op, close, size) in enumerate(bars):
        bought = pending == "SIGNAL"
        sold = pending and not bought
        fill = None
        if pending:
            price = Fraction(op) * (1 + Fraction(5 if bought else -5, 10000))
            tick = ceil(price) if bought else floor(price)
            if bought:
                lots = floor(Fraction(cash // 2, tick) / Fraction(1001, 1000))
            cost = tick * lots
            fee = ceil(Fraction(cost, 1000))
            fee_total += fee
            slip += lots * abs(tick - op)
            pnl = 0
            if bought:
                basis = cost + fee
                cash -= basis
                entry_tick = tick
                expiry = j + 2  # third bar counted from open
            else:
                pnl = cost - fee - basis
                cash += cost - fee
                realized += pnl
                trades += 1
            fill = (pending, "BUY" if bought else "SELL", tick/100, lots/10**6, fee, cash, pnl)
            if sold:
                lots = basis = 0
        entry = None if size is None else size > 5
        exit_now = close < 9600
        pending = None
        risk = "FLAT"
        if lots:
            ratio = Fraction(close, entry_tick)
            if ratio <= Fraction(95, 100):
                risk = pending = "STOP_CLOSE_TRIGGER"
            elif ratio >= Fraction(110, 100):
                risk = pending = "TAKE_CLOSE_TRIGGER"
            elif j >= expiry:
                risk = pending = "FIXED_HOLD"
            else:
                risk = "NO_TRIGGER"
                if exit_now:
                    pending = "EXIT_AST"
        elif entry and armed and not sold and not exit_now:
            pending = "SIGNAL"
        if entry is not None:
            armed = not entry
        nav = cash + lots * close
        peak = max(peak,nav)
        dd = 100 * (peak-nav) / peak
        drawdown = max(dd,drawdown)
        yield (entry, exit_now, risk, pending, fill, nav/1e8, dd, dict(
            cash=cash/1e8, position=lots/1e6, fees=fee_total/1e8, slippage=slip/1e8,
            realized=realized/1e8, unrealized=(lots*close-basis)/1e8, drawdown=drawdown, trades=trades))


@pytest.mark.parametrize("case", ["flat","stop","take","expiry","exit"])
def test_raw_orders(case):
    mark = {"flat":10000, "stop":9300, "take":11200, "expiry":10000, "exit":9550}[case]
    bars = [(9900,10000,0 if case=="flat" else 8),(10001,mark,None),
            (9803,9900,1),(9841,9837,0),(9939,9900,0),(9900,9900,0)]
    prices = {i*900:BarObservation(i*900,o,max(o,c),min(o,c),c,v,i*900,i*900,i*900)
              for i,(o,c,v) in enumerate(bars,1)}
    spec = contract(dict(schema="4.1.0",title="Raw reference",history="1440",symbol="BTCUSDT",
                         formulas=dict(entry="volume>5", exit="close<96"),
                         policy=dict(DEFAULT, stop_bps=500, take_bps=1000, hold_bars=3)))
    exp = Experiment(spec,dict(first=900,last=len(bars)*900,known=0,symbol="BTCUSDT",source="SIM",
                               series={"15m":prices}))
    for i,(entry,exit_now,risk,trigger,fill,nav,dd,want) in enumerate(oracle(bars)):
        row = exp.tick()
        assert row["values"] == {"entry":entry, "exit":exit_now}, i
        assert (row["risk"],row["trigger"]) == (risk,trigger), i
        assert (row["nav"],row["drawdown"]) == pytest.approx((nav,dd),rel=0,abs=1e-9), i
        if fill:
            order, = row["orders"]
            assert order["status"] == "FILLED" and order["bar_time"] == (i+1)*900
            assert (order["trigger"],order["side"],order["price"],order["quantity"],
                    int(order["fee_atoms"]),int(order["cash_atoms"]),int(order["realized_atoms"])) == fill, i
        else:
            assert not row["orders"], i
        actual = exp.metrics()
        for k,v in want.items():
            assert actual[k] == pytest.approx(v,abs=1e-9,rel=0), (i,k)
        print(case,i,entry,risk,trigger,fill,nav,dd)
