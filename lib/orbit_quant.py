"""Research-only StrategySpec 4. One SIM long position, explicit close decisions."""

from dataclasses import asdict

from .orbit_data import CRYPTO, DURATIONS, BarObservation, digest
from .orbit_execution import _candidate, risk_decision
from .orbit_formula import Runner, compile_graph
from .orbit_simulator import LIMITS, LOTS, USDT, _Account, _money

EXECUTION = "orbit/virtual-close-4.0.0"
DEFAULT = dict(
    cash=10000, fee_bps=10, slippage_bps=5, fraction_bps=5000, stop_bps=450, take_bps=0, hold_bars=96
)
POLICY = {**LIMITS, "stop_bps": (0, 9999), "take_bps": (0, 100000)}
del POLICY["split"]

# Examples are ordinary editable documents. There is no template switch in evaluation.
EXAMPLES = {
    "EMA crossover": dict(
        fast="ema(close, 12)",
        slow="ema(close, 26)",
        entry="cross_up(fast, slow)",
        exit="cross_down(fast, slow)",
    ),
    "MACD strength": dict(
        hist="macd(close, 12, 26, 9).hist",
        strength="dmi(14).adx",
        entry="cross_up(hist, 0) and strength > 15",
        exit="hist < 0",
    ),
    "RSI recovery": dict(
        pulse="rsi(close, 14)", entry="sequence(pulse < 30, pulse >= 30, 8)", exit="pulse >= 55"
    ),
    "Band reversion": dict(
        lower="bb(close, 20, 2).lower",
        mean="bb(close, 20, 2).middle",
        entry="cross_up(close, lower)",
        exit="close >= mean",
    ),
    "Channel breakout": dict(
        ceiling="channel(20).upper",
        floor="channel(10).lower",
        entry="close > ceiling",
        exit="close < floor",
    ),
    "Volume pullback": dict(
        fair="vwap()",
        activity="rvol(20)",
        entry="cross_up(close, fair) and activity > 1",
        exit="close < fair",
    ),
    "Momentum vote": dict(
        speed="roc(close, 8)",
        range_pct="pct(atr(14) / close)",
        entry="vote(2, speed > 1, rising(ema(close, 8), 3), range_pct > 1)",
        exit="speed < 0",
    ),
    "Multi-frame": dict(
        regime="align(h4(ema(close, 21)))",
        width="align(h1(bb(close, 10, 2).width))",
        pulse="rsi(ema(close, 3), 7)",
        entry="close > regime and width > 0 and cross_up(pulse, 50)",
        exit="pulse < 40 or close < regime",
    ),
}


def contract(spec):
    if not isinstance(spec, dict) or set(spec) - (
        {"modules"} if spec.get("schema") == "4.1.0" else set()
    ) != {
        "schema",
        "symbol",
        "title",
        "formulas",
        "policy",
        "history",
    }:
        raise ValueError("StrategySpec 4 fields")
    if (
        spec["schema"] not in ("4.0.0", "4.1.0")
        or spec["symbol"] not in CRYPTO
        or spec["history"] not in ("1440", "60000")
    ):
        raise ValueError("SIM scope only")
    if (
        not isinstance(spec["title"], str)
        or not 1 <= len(spec["title"].strip()) <= 64
        or not spec["title"].isprintable()
    ):
        raise ValueError("title required")
    cfg = spec["policy"]
    if (
        type(cfg) != dict
        or set(cfg) != set(POLICY)
        or any(type(cfg[k]) != int or not lo <= cfg[k] <= hi for k, (lo, hi) in POLICY.items())
    ):
        raise ValueError("invalid virtual execution policy")
    g = compile_graph(spec["formulas"], extended=spec["schema"] == "4.1.0", modules=spec.get("modules"))
    return dict(
        spec=spec,
        graph=g,
        version=digest([g["hash"], spec["symbol"], cfg, EXECUTION]),
        execution=EXECUTION,
    )


def dataset(data, symbol):
    """Rebuild HTF availability from the underlying slots, including late and missing inputs."""
    from .orbit_revision import _verified

    source = _verified(data)
    rows = data["instruments"][symbol]["series"]["15m"]
    times = data.get("availability", {}).get(symbol, {})
    series = {k: {} for k in DURATIONS}
    for row in rows:
        t = row[0]
        series["15m"][t] = BarObservation(*row, *times.get(str(t), [t, t, t]))
    for tf, step in list(DURATIONS.items())[1:]:
        group = []
        for t, b in series["15m"].items():
            if group and group[-1].close_time != t - 900:
                group = []
            group.append(b)
            if t % step == 0:
                if len(group) == step // 900:
                    series[tf][t] = BarObservation(
                        t,
                        group[0].open,
                        max(x.high for x in group),
                        min(x.low for x in group),
                        group[-1].close,
                        sum(x.volume for x in group)
                        if all(x.volume is not None for x in group)
                        else None,
                        max(x.observed_at for x in group),
                        max(x.retrieved_at for x in group),
                        max(x.available_at for x in group),
                    )
                group = []
    return dict(
        source=source,
        series=series,
        known=data.get("revision", {}).get("known_at", 0),
        symbol=symbol,
        first=rows[0][0],
        last=rows[-1][0],
    )


class Experiment:
    def __init__(self, study, feed, checkpoint=None):
        self.feed = feed
        self.study = study
        self.cfg = study["spec"]["policy"]
        self.identity = digest([study["version"], feed["source"], feed["known"]])
        if (
            feed["symbol"] != study["spec"]["symbol"]
            or checkpoint
            and checkpoint["identity"] != self.identity
        ):
            raise ValueError("different experiment")
        self.runner = Runner(study["graph"], checkpoint["graph"] if checkpoint else None)
        if checkpoint:
            self.account = _Account(**checkpoint["account"])
            self.state = checkpoint["state"]
        else:
            self.account = _Account(self.cfg["cash"] * USDT)
            self.state = dict(
                done=0,
                armed=True,
                position=None,
                pending=None,
                basis=0,
                peak=self.cfg["cash"] * USDT,
                drawdown=0,
                fees=0,
                slippage=0,
                signals=0,
                unknown=0,
                trades=0,
                hits=0,
                exposure=0,
                unfilled=0,
                gaps=0,
                fills=0,
                chain=self.identity,
                ledger=digest([]),
                start=None,
                nav=None,
            )
        self.risk = {**self.cfg, "hold": True}
        self.total = 1 + (feed["last"] - feed["first"]) // 900

    def checkpoint(self):
        return dict(
            identity=self.identity,
            account=asdict(self.account),
            state=self.state,
            graph=self.runner.state,
        )

    def tick(self):
        s = self.state
        account = self.account
        if s["done"] >= self.total:
            raise ValueError("end of feed")
        t = self.feed["first"] + 900 * s["done"]
        bars = {k: v.get(t) for k, v in self.feed["series"].items() if t % DURATIONS[k] == 0}
        for symbol, frames in self.feed.get("peers", {}).items():
            for tf, series in frames.items():
                if t % DURATIONS[tf] == 0:
                    bars[symbol, tf] = series.get(t)
        b = bars["15m"]
        valid = b is not None and max(b.available_at, b.retrieved_at, b.observed_at) <= t
        mark = b.close if valid else None
        if not s["done"]:
            s["start"] = mark
        fill = s["pending"]
        closed = False
        if fill:
            account.fill(fill, b if valid else None, self.cfg, 900)
            if fill["status"] == "FILLED":
                s["fills"] += 1
                s["fees"] += int(fill["fee_atoms"])
                s["slippage"] += int(fill["slippage_atoms"])
                fill.update(reason=fill["trigger"], available_at=b.available_at)
                if account.lots:
                    s["basis"] = (account.basis - int(fill["fee_atoms"])) // account.lots
                    s["position"] = fill["position_id"]
                else:
                    s["trades"] += 1
                    closed = True
                    s["position"] = None
            else:
                s["unfilled"] += 1
            s["pending"] = None
            s["ledger"] = digest([s["ledger"], fill])
        values = self.runner.step(t, bars)
        entry, exit_now = values["entry"], values["exit"]
        risk, reason = risk_decision(account, self.risk, mark, s["basis"], t)
        trigger = None
        if valid:
            if account.lots:
                if risk == "TRUE":
                    trigger = reason
                elif exit_now is True:
                    trigger = "EXIT_AST"
            elif entry is True and exit_now is False and s["armed"] and not closed:
                trigger = "SIGNAL"
        if entry is not None:
            s["armed"] = not entry
        s["unknown"] += entry is None
        s["hits"] += entry is True
        s["exposure"] += int(account.lots > 0)
        s["done"] += 1
        nav = account.cash + account.lots * mark if valid else None
        s["nav"] = nav
        if nav is None:
            s["gaps"] += 1
        else:
            s["peak"] = max(nav, s["peak"])
            s["drawdown"] = max(s["drawdown"], 100 * (s["peak"] - nav) / s["peak"])
        graph = self.runner.graph
        why = {
            k: self.runner.state["reasons"][i] for k, i in graph["outputs"].items() if values[k] is None
        }
        proof = digest(
            [self.identity, t, values, why, risk, reason, trigger, s["position"], s["ledger"]]
        )
        s["chain"] = digest([s["chain"], proof])
        expired = None
        if trigger:
            s["signals"] += 1
            order = _candidate(t, 900, trigger, account, proof, digest([t, exit_now]))
            order.update(
                id=digest([proof, trigger]),
                position_id=s["position"] or digest([proof, "long"]),
                decision_time=t,
                knowledge=max(self.feed["known"], t),
            )
            if s["done"] < self.total:
                s["pending"] = order
            else:
                expired = order
                s["unfilled"] += 1
                s["ledger"] = digest([s["ledger"], order])
        return dict(
            t=t,
            known=max(self.feed["known"], t),
            hash=proof,
            values=values,
            why=why,
            ohlcv=[b.open / 100, b.high / 100, b.low / 100, b.close / 100, b.volume] if valid else None,
            risk=reason,
            trigger=trigger,
            conflict=risk == "TRUE" and exit_now is True,
            orders=[x for x in [fill, expired] if x],
            nav=_money(nav),
            drawdown=100 * (s["peak"] - nav) / s["peak"] if valid else None,
            benchmark=self.cfg["cash"] * mark / s["start"] if valid and s["start"] else None,
        )

    def metrics(self):
        s = self.state
        a = self.account
        nav = _money(s["nav"])
        return dict(
            bars=s["done"],
            signals=s["signals"],
            trades=s["trades"],
            unknown=s["unknown"],
            hits=s["hits"],
            gaps=s["gaps"],
            unfilled=s["unfilled"],
            fills=s["fills"],
            low_sample=s["trades"] < 10,
            exposure=s["exposure"] / max(1, s["done"]),
            fees=_money(s["fees"]),
            slippage=_money(s["slippage"]),
            nav=nav,
            drawdown=s["drawdown"] if not s["gaps"] else None,
            position=a.lots / LOTS,
            cash=_money(a.cash),
            realized=_money(a.realized),
            unrealized=_money(s["nav"] - a.cash - a.basis) if nav is not None else None,
            return_pct=100 * (nav / self.cfg["cash"] - 1) if nav is not None else None,
            trace=s["chain"],
            ledger=s["ledger"],
        )
