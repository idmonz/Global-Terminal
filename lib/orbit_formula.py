"""ORBIT 4 closed-bar expression graph. Python grammar is parsed only, never executed."""

from __future__ import annotations

import ast
import math
import hashlib
from pathlib import Path

from .orbit_data import DURATIONS, digest

ENGINE = "orbit/formula-4.0.0"
SOURCE = {"open": "price", "high": "price", "low": "price", "close": "price", "volume": "volume"}
FRAMES = {"m15": "15m", "h1": "1h", "h4": "4h", "d1": "1d"}
LIMITS = {"nodes": 96, "depth": 14, "period": 400, "characters": 3200, "outputs": 12}
# Signatures describe positional, immutable arguments. The last column is a working example.
LIBRARY = {}


def register(names, group, inputs, output, example, warmup="first complete input"):
    for name in names.split():
        LIBRARY[name] = dict(
            category=group,
            inputs=inputs.split() if inputs else [],
            ports=dict(p.split(":") for p in output.split()) if ":" in output else {"value": output},
            example=example.replace("$", name),
            warmup=warmup,
        )


register("sma ema wma rma", "Trend", "number period", "same", "$(close, 20)", "n observations, SMA seed")
register(
    "rsi",
    "Momentum",
    "number period",
    "percent",
    "rsi(close, 14)",
    "n changes, Wilder averages, flat 50",
)
register(
    "macd",
    "Momentum",
    "number period period period",
    "line:same signal:same hist:same",
    "macd(close, 12, 26, 9).hist",
    "slow, then signal SMA seed",
)
register("tr", "Range", "", "price", "tr()", "first high minus low")
register("atr", "Range", "period", "price", "atr(14)", "n TR then Wilder")
register(
    "bb",
    "Range",
    "number period factor",
    "middle:same upper:same lower:same pctb:ratio width:ratio",
    "bb(close, 20, 2).upper",
    "n samples, population std",
)
register(
    "dmi",
    "Trend",
    "period",
    "plus:percent minus:percent adx:percent",
    "dmi(14).adx",
    "n changes, 2n-1 changes for ADX",
)
register(
    "stoch", "Momentum", "period period", "k:percent d:percent", "stoch(14, 3).k", "n bars then d SMA"
)
register(
    "channel",
    "Range",
    "period",
    "upper:price lower:price middle:price",
    "channel(20).upper",
    "n prior closed bars",
)
register("vwap", "Volume", "", "price", "vwap()", "UTC session from midnight, HLC3")
register("anchored", "Volume", "epoch", "price", "anchored(1780272000)", "exact UTC open anchor, HLC3")
register("obv", "Volume", "", "volume", "obv()", "zero seed, signed base volume")
register("rvol", "Volume", "period", "ratio", "rvol(20)", "n bars inclusive mean")
register("roc", "Momentum", "number period", "percent", "roc(close, 12)", "n+1 samples")
register(
    "volatility",
    "Range",
    "number period",
    "percent",
    "volatility(close, 20)",
    "n log changes, 365 day annualization",
)
register(
    "lag delta slope",
    "Transform",
    "number period",
    "same",
    "$(close, 1)",
    "n+1, endpoint change per bar for slope",
)
register(
    "zscore", "Transform", "number period", "ratio", "zscore(volume, 20)", "n samples, population std"
)
register("std lowest highest total", "Transform", "number period", "same", "$(close, 20)", "n samples")
register("abs", "Transform", "number", "same", "abs(roc(close, 5))")
register("min max", "Transform", "number number", "same", "$(open, close)")
register("clamp", "Transform", "number number number", "same", "clamp(rsi(close, 14), 20, 80)")
register("pct bps", "Transform", "ratio", "percent", "$(atr(14) / close)")
LIBRARY["bps"]["ports"] = {"value": "bps"}
register("ratio", "Transform", "number", "ratio", "ratio(rsi(close, 14))")
register("between", "Logic", "number number number", "bool", "between(rsi(close, 14), 30, 70)")
register(
    "cross_up cross_down",
    "Logic",
    "number number",
    "bool",
    "$(close, ema(close, 20))",
    "previous and current",
)
register("rising falling", "Logic", "number period", "bool", "$(close, 3)", "n consecutive changes")
register("edge", "Time", "bool", "bool", "edge(close > open)", "previous and current")
register("within consecutive cooldown", "Time", "bool period", "bool", "$(close > open, 3)", "n bars")
register(
    "sequence",
    "Time",
    "bool bool period",
    "bool",
    "sequence(close < open, close > open, 5)",
    "strictly later, consume once",
)
register(
    "latch",
    "Time",
    "bool bool period",
    "bool",
    "latch(close > open, close < open, 8)",
    "reset first, expires after n bars",
)
register("count", "Time", "bool period", "count", "count(close > open, 5)", "n observations")
register(
    "vote",
    "Logic",
    "votes bool bool bool",
    "bool",
    "vote(2, close > open, rsi(close, 14) > 50, volume > 0)",
)
register(
    "score", "Logic", "bool factor bool factor", "ratio", "score(close > open, 0.6, volume > 0, 0.4)"
)
register(
    "align", "Time", "series", "same", "align(h4(ema(close, 21)))", "latest exact closed bucket only"
)
register("session", "Time", "hour hour", "bool", "session(8, 16)", "UTC close hour, half-open")
# Immutable 4.0 semantic identity from 252d888. New compiler features require explicit opt-in.
CODE = "0e4c0bc9dfd90a462e1384729f776fea3f9287a0e2eaa21142b099f2f4187630"
NEXT_CODE = hashlib.sha256(Path(__file__).read_bytes().replace(b"\r\n", b"\n")).hexdigest()
PARAMS = {
    "period": (1, 400, 14),
    "votes": (1, 3, 2),
    "factor": (0, 100, 2),
    "hour": (0, 23, 8),
    "epoch": (0, 2**40, 1780272000),
}


def registry():
    return dict(
        engine=ENGINE,
        implementation=CODE,
        limits=LIMITS,
        fields=SOURCE,
        frames=FRAMES,
        sources="SIM spot, USDT price in cents / 100, synthetic base volume, UTC 24x7",
        availability="closed on time only, no partial bars. Bind to immutable revision and knowledge time",
        precision="binary64, canonical output rounded to 10 decimal places, magnitude limited to 1e15",
        gaps="reset affected streams on missing or late input. undefined division is UNKNOWN",
        checkpoint="formula-4 JSON, native per-node registers and clocks, max 400 observations per window",
        parameters=PARAMS,
        items={
            name: dict(
                meta,
                id=name + ".v1",
                implementation=CODE,
                pane="overlay"
                if name in "sma ema rma wma bb channel vwap anchored".split()
                else "lower",
                cost="bounded period" if "period" in meta["inputs"] else "constant",
                frames=list(DURATIONS),
            )
            for name, meta in LIBRARY.items()
        },
    )


PEERS = {x.lower() + "_close": x + "USDT" for x in ("BTC", "ETH", "SOL")}


def extended_registry():
    table = registry()
    table.update(
        engine="orbit/formula-4.1.0",
        implementation=NEXT_CODE,
        limits={**LIMITS, "period": 1000, "window_slots": 6000},
        parameters={**PARAMS, "period": (1, 1000, 14), "votes": (1, 12, 2)},
        checkpoint="4.1 closed slots. Maximum 6000 declared lookback periods per graph.",
    )
    for name in [*PEERS, "correlation", "beta", "phase"]:
        peer = name in PEERS
        fsm = name == "phase"
        table["items"][name] = dict(
            id=name + ".v1",
            category="State" if fsm else "Relative",
            inputs=[] if peer else (["bool"] * 3 if fsm else ["number", "number", "period"]),
            ports={"value": "price" if peer else "ratio"},
            example=name
            + (
                "()"
                if peer
                else "(close>open, volume>0, close<open)"
                if fsm
                else "(close, eth_close(), 30)"
            ),
            pane="overlay" if peer else "lower",
            frames=list(DURATIONS),
            warmup="same closed USDT slot"
            if peer
            else "start 0, reset first"
            if fsm
            else "n paired observations",
            cost="constant" if peer or fsm else "bounded period",
        )
    for name, item in table["items"].items():
        item.update(
            implementation=NEXT_CODE,
            available=True,
            rights="SYNTHETIC_ONLY",
            cadence="closed UTC slot",
            missing=table["gaps"],
            reference="lib/orbit_formula.py#" + name,
        )
    table["items"]["vote"]["arity"] = "threshold + 2..12 predicates"
    table["items"]["score"]["arity"] = "2..12 (predicate,weight) pairs"
    return table


def compile_graph(expressions, *, extended=False, modules=None):
    cfg = extended_registry() if extended else None
    library = cfg["items"] if cfg else LIBRARY
    bounds = cfg["parameters"] if cfg else PARAMS
    wrappers = []
    window_cost = 0
    if modules is None:
        modules = {}
    if type(modules) != dict or len(modules) > 6 or modules and not extended:
        raise ValueError("module budget or schema")
    definitions = {}
    for key, body in modules.items():
        if (
            type(key) != str
            or not key.isascii()
            or not key.startswith("fn_")
            or not key.isidentifier()
            or len(key) > 32
            or type(body) != str
            or not body.isascii()
            or len(body) > 320
            or "#" in body
            or "\\" in body
        ):
            raise ValueError("expected fn_ module with bounded ASCII body")
        try:
            tree = ast.parse(body.strip(), mode="eval").body
        except (SyntaxError, ValueError, RecursionError):
            raise ValueError("module syntax") from None
        if any(
            isinstance(n, ast.Name) and n.id not in {"src", "length", *library} for n in ast.walk(tree)
        ):
            raise ValueError("modules must be non-recursive and use src and length only")
        if not any(isinstance(n, ast.Name) and n.id == "src" for n in ast.walk(tree)):
            raise ValueError("module source required")
        definitions[key] = tree
    visits = 0
    if (
        type(expressions) != dict
        or not {"entry", "exit"} <= expressions.keys()
        or not 2 <= len(expressions) <= LIMITS["outputs"]
        or any(type(s) != str or not s.strip() for s in expressions.values())
        or sum(map(len, expressions.values())) > LIMITS["characters"]
    ):
        raise ValueError("Expected entry, exit and bounded named formulas")
    trees = {}
    for name, s in expressions.items():
        if (
            not isinstance(name, str)
            or not name.isascii()
            or not name.isidentifier()
            or len(name) > 32
            or name.startswith("_")
            or name in SOURCE
            or name in library
            or name in definitions
            or name in FRAMES
        ):
            raise ValueError("Invalid or reserved output name")
        if not s.isascii() or "#" in s or "\\" in s:
            raise ValueError(name + ": ASCII expressions only")
        try:
            trees[name] = ast.parse(s.strip(), mode="eval").body
        except (SyntaxError, RecursionError, ValueError) as exc:
            raise ValueError(f"{name} at {getattr(exc, 'offset', 1)}: expression syntax") from None
    nodes = []
    memo = {}
    stack = []
    refs = {}

    def add(op, tf, unit, args=(), params=()):
        key = (op, tf, str(unit), tuple(args), tuple(params))
        if key not in memo:
            if len(nodes) >= LIMITS["nodes"]:
                raise ValueError("node budget")
            memo[key] = len(nodes)
            nodes.append(dict(op=op, tf=tf, unit=unit, args=list(args), params=list(params)))
        return memo[key]

    def visit(x, tf, depth):
        def fail(msg):
            raise ValueError(f"{stack[-1]} at {x.col_offset + 1}:{x.end_col_offset} · {msg}")

        nonlocal visits
        visits += 1
        if extended and visits > 1800:
            fail("compiler work budget")
        if depth > LIMITS["depth"]:
            fail("depth budget")

        def child(a, frame=tf):
            return visit(a, frame, depth + 1)

        if isinstance(x, ast.Name):
            if x.id in SOURCE:
                return add(x.id, tf, SOURCE[x.id])
            if x.id not in trees or x.id in stack:
                fail("unknown or cyclic reference")
            if (x.id, tf) in refs:
                return refs[x.id, tf]
            stack.append(x.id)
            out = child(trees[x.id])
            stack.pop()
            refs[x.id, tf] = out
            return out
        if (
            isinstance(x, ast.Constant)
            or isinstance(x, ast.UnaryOp)
            and isinstance(x.op, ast.USub)
            and isinstance(x.operand, ast.Constant)
        ):
            n = x.value if isinstance(x, ast.Constant) else x.operand.value
            if type(n) not in (float, int) or not -1e12 <= n <= 1e12:
                fail("finite decimal required")
            return add(
                "literal",
                None,
                "literal",
                params=[float(n if isinstance(x, ast.Constant) else -n) or 0.0],
            )
        if isinstance(x, ast.Attribute):
            i = child(x.value)
            ports = nodes[i]["unit"]
            if not isinstance(ports, dict) or x.attr not in ports:
                fail("unsupported output port")
            return add("port", nodes[i]["tf"], ports[x.attr], [i], [x.attr])
        args = []
        params = []
        if isinstance(x, ast.Call) and isinstance(x.func, ast.Name) and not x.keywords:
            op = x.func.id
            if op in definitions:
                import copy

                if (
                    len(x.args) != 2
                    or not isinstance(x.args[1], ast.Constant)
                    or type(x.args[1].value) != int
                    or not 1 <= x.args[1].value <= 1000
                ):
                    fail("module requires (series, length 1..1000)")

                class Substitute(ast.NodeTransformer):
                    def visit_Name(self, node):
                        return {"src": x.args[0], "length": x.args[1]}.get(node.id, node)

                return child(Substitute().visit(copy.deepcopy(definitions[op])))
            if op in FRAMES and len(x.args) == 1:
                if extended and wrappers:
                    fail("nested cadence is ambiguous; align outside the frame")
                wrappers.append(op)
                try:
                    return child(x.args[0], FRAMES[op])
                finally:
                    wrappers.pop()
            meta = library.get(op)
            if extended and op == "vote" and 3 <= len(x.args) <= 13:
                meta = dict(meta, inputs=["votes"] + ["bool"] * (len(x.args) - 1))
            if extended and op == "score" and 4 <= len(x.args) <= 24 and not len(x.args) % 2:
                meta = dict(meta, inputs=["bool", "factor"] * (len(x.args) // 2))
            if not meta or len(x.args) != len(meta["inputs"]):
                fail("unsupported function or wrong arity")
            for a, kind in zip(x.args, meta["inputs"]):
                if kind in bounds:
                    v = a.value if isinstance(a, ast.Constant) else None
                    lo, hi, _ = bounds[kind]
                    if (
                        type(v) not in ((int, float) if kind == "factor" else (int,))
                        or not lo <= v <= hi
                    ):
                        fail(f"{kind} must be {lo}..{hi}")
                    if extended and kind == "period":
                        nonlocal window_cost
                        window_cost += v
                        if window_cost > 6000:
                            fail("lookback memory budget")
                    if extended and kind == "votes" and v >= len(x.args):
                        fail("quorum exceeds inputs")
                    params.append(v)
                else:
                    i = child(a)
                    unit = nodes[i]["unit"]
                    if (
                        isinstance(unit, dict)
                        or (unit == "bool") != (kind == "bool")
                        and kind != "series"
                        or kind == "ratio"
                        and unit not in ("literal", "ratio")
                    ):
                        fail(f"expected {kind}, got {unit}")
                    args.append(i)
            if op == "macd" and params[0] >= params[1]:
                fail("fast must precede slow")
        elif isinstance(x, ast.Compare) and len(x.ops) == 1:
            op = {
                ast.Gt: ">",
                ast.GtE: ">=",
                ast.Lt: "<",
                ast.LtE: "<=",
                ast.Eq: "==",
                ast.NotEq: "!=",
            }.get(type(x.ops[0]))
            args = [child(x.left), child(x.comparators[0])]
        elif isinstance(x, ast.BinOp):
            op = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.Div: "/"}.get(type(x.op))
            args = [child(x.left), child(x.right)]
        elif isinstance(x, ast.BoolOp):
            op = "and" if isinstance(x.op, ast.And) else "or"
            args = [child(a) for a in x.values]
        elif isinstance(x, ast.UnaryOp) and isinstance(x.op, (ast.Not, ast.USub)):
            op = "not" if isinstance(x.op, ast.Not) else "neg"
            args = [child(x.operand)]
        else:
            fail("expression not permitted")
        if not op:
            fail("unsupported operator")
        frames = {nodes[i]["tf"] for i in args if nodes[i]["tf"]}
        if len(frames) > 1:
            fail("use align(h4(...)) before mixing timeframes")
        frame = next(iter(frames), tf)
        units = [nodes[i]["unit"] for i in args]
        if any(isinstance(u, dict) for u in units):
            fail("select a named port")
        typed = set(units) - {"literal"}
        unit = next(iter(typed), "literal")
        if op == "align":
            if DURATIONS[frame] <= DURATIONS[tf]:
                fail("expected a higher timeframe")
            return add(op, tf, unit, args)
        if op in ("and", "or", "not"):
            if set(units) != {"bool"}:
                fail("boolean required")
            unit = "bool"
        elif op in ("*", "/"):
            a, b = units
            if "bool" in units:
                fail("numeric operands required")
            if op == "/" and a == b:
                unit = "ratio"
            elif b in ("literal", "ratio"):
                unit = a
            elif op == "*" and a in ("literal", "ratio"):
                unit = b
            else:
                fail("incompatible dimensions")
        else:
            if len(typed) > 1 or ("bool" in units and op not in library):
                fail("incompatible units")
            if op in library:
                if op == "ratio" and unit not in ("percent", "bps", "literal", "ratio"):
                    fail("conversion requires ratio, percent or bps")
                ports = {k: (unit if v == "same" else v) for k, v in meta["ports"].items()}
                unit = ports.get("value", ports)
            elif op in (">", ">=", "<", "<=", "==", "!="):
                unit = "bool"
        return add(op, frame, unit, args, params)

    outputs = {}
    for name in sorted(trees):
        stack.append(name)
        i = visit(trees[name], "15m", 0)
        stack.pop()
        node = nodes[i]
        if isinstance(node["unit"], dict) or (
            name in ("entry", "exit") and (node["unit"] != "bool" or node["tf"] != "15m")
        ):
            raise ValueError(name + ": select a port or align a boolean decision")
        outputs[name] = i
    graph = dict(
        engine=cfg["engine"] if cfg else ENGINE,
        implementation=NEXT_CODE if cfg else CODE,
        nodes=nodes,
        outputs=outputs,
    )
    if definitions:
        if any(
            not any(
                isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == name
                for tree in trees.values()
                for n in ast.walk(tree)
            )
            for name in definitions
        ):
            raise ValueError("unused module")
        graph["modules"] = modules
    return dict(graph, hash=digest(graph))


def window(s, key, x, n):
    a = s.setdefault(key, [])
    a.append(x)
    if len(a) > n:
        a.pop(0)
    return a if len(a) == n else None


def smooth(s, key, x, n, wilder=False):
    if key in s:
        s[key] += (x - s[key]) * (1 / n if wilder else 2 / (n + 1))
    else:
        a = window(s, key + "Seed", x, n)
        if a is not None:
            s[key] = sum(a) / n
            del s[key + "Seed"]
    return s.get(key)


def dev(a):
    m = sum(a) / len(a)
    return math.sqrt(sum((x - m) ** 2 for x in a) / len(a))


def div(a, b):
    return a / b if b else None


def calculate(op, x, p, s, b, t, step, units):
    if op == "literal":
        return p[0]
    if op == "and":
        return False if False in x else None if None in x else True
    if op == "or":
        return True if True in x else None if None in x else False
    if op == "vote":
        yes = x.count(True)
        return True if yes >= p[0] else False if yes + x.count(None) < p[0] else None
    if op == "phase":
        # 0 waiting -> 1 armed -> 2 confirmed. Reset takes priority.
        if x[2] is True:
            s["phase"] = 0
        elif None in x:
            return None
        elif s.get("phase", 0) == 0 and x[0]:
            s["phase"] = 1
        elif s.get("phase") == 1 and x[1]:
            s["phase"] = 2
        return s.get("phase", 0)
    if None in x:
        s.clear()
        return None
    if op == "port":
        return x[0][p[0]]
    if op in SOURCE:
        return b.volume if op == "volume" else getattr(b, op) / 100
    a = x[0] if x else None
    c = x[1] if len(x) > 1 else None
    n = p[0] if p else 0
    if op == "not":
        return not a
    if op == "neg":
        return -a
    if op == "+":
        return a + c
    if op == "-":
        return a - c
    if op == "*":
        return a * c
    if op == "/":
        return div(a, c)
    if op == ">":
        return a > c
    if op == ">=":
        return a >= c
    if op == "<":
        return a < c
    if op == "<=":
        return a <= c
    if op == "==":
        return a == c
    if op == "!=":
        return a != c
    if op == "abs":
        return abs(a)
    if op == "min":
        return min(x)
    if op == "max":
        return max(x)
    if op == "clamp":
        return min(max(a, c), x[2]) if c <= x[2] else None
    if op == "between":
        return c <= a <= x[2]
    if op == "score":
        if len(p) == 2:
            return n * a + p[1] * c
        return sum(weight * predicate for weight, predicate in zip(p, x))
    if op in ("correlation", "beta"):
        pairs = window(s, "pairs", [a, c], n)
        if not pairs:
            return None
        left, right = zip(*pairs)
        ma, mb = sum(left) / n, sum(right) / n
        cov = sum((u - ma) * (v - mb) for u, v in pairs)
        var = sum((v - mb) ** 2 for v in right)
        return div(cov, var if op == "beta" else math.sqrt(sum((u - ma) ** 2 for u in left) * var))
    if op == "pct":
        return 100 * a
    if op == "bps":
        return 10000 * a
    if op == "ratio":
        return a / {"percent": 100, "bps": 10000}.get(units[0], 1)
    if op == "session":
        hour = t // 3600 % 24
        return n <= hour < p[1] if n < p[1] else hour >= n or hour < p[1]
    if op in ("cross_up", "cross_down", "edge"):
        prior = s.get("last")
        s["last"] = a if op == "edge" else a - c
        if prior is None:
            return None
        if op == "edge":
            return a and not prior
        return prior <= 0 < a - c if op == "cross_up" else prior >= 0 > a - c
    if op in ("latch", "sequence", "cooldown", "within"):
        start = s.get("start")
        age = (t - start) // step if start is not None else None
        if op == "sequence":
            hit = c and age is not None and 0 < age <= n
            if hit or age is not None and age >= n:
                s.clear()
            if a and not hit:
                s["start"] = t
            if hit:
                s["witness"] = [start, t]
            return hit
        if op == "cooldown":
            if not a or age is not None and age < n:
                return False
            s["start"] = t
            return True
        if op == "latch" and c:
            s.clear()
            return False
        if a:
            s["start"] = t
        return a or age is not None and age < n
    if op in ("ema", "rma"):
        return smooth(s, "ma", a, n, op == "rma")
    if op == "rsi":
        prev = s.get("close")
        s["close"] = a
        if prev is None:
            return None
        u = smooth(s, "gain", max(0, a - prev), n, True)
        d = smooth(s, "loss", max(0, prev - a), n, True)
        if u is None:
            return None
        return 100 * u / (u + d) if u + d else 50
    if op == "macd":
        fast = smooth(s, "fast", a, n)
        slow = smooth(s, "slow", a, p[1])
        if slow is None:
            return None
        line = fast - slow
        signal = smooth(s, "signal", line, p[2])
        return dict(line=line, signal=signal, hist=line - signal if signal is not None else None)
    if op in ("lag", "delta", "roc", "slope", "rising", "falling"):
        w = window(s, "w", a, n + 1)
        if not w:
            return None
        if op == "lag":
            return w[0]
        if op == "roc":
            return 100 * (a / w[0] - 1) if w[0] else None
        if op == "rising":
            return all(u < v for u, v in zip(w, w[1:]))
        if op == "falling":
            return all(u > v for u, v in zip(w, w[1:]))
        return (a - w[0]) / (n if op == "slope" else 1)
    if op in ("vwap", "anchored", "rvol", "obv") and b.volume is None:
        s.clear()
        return None
    if op == "rvol":
        a = b.volume
    if op == "volatility":
        prev = s.get("prev")
        s["prev"] = a
        if a <= 0 or not prev or prev <= 0:
            s.pop("w", None)
            return None
        a = math.log(a / prev)
    if op in (
        "consecutive",
        "count",
        "sma",
        "std",
        "wma",
        "bb",
        "total",
        "zscore",
        "highest",
        "lowest",
        "rvol",
        "volatility",
    ):
        w = window(s, "w", a, n)
        if not w:
            return None
        if op == "consecutive":
            return all(w)
        if op == "count" or op == "total":
            return sum(w)
        if op == "highest":
            return max(w)
        if op == "lowest":
            return min(w)
        if op == "wma":
            return sum(i * v for i, v in enumerate(w, 1)) * 2 / (n * (n + 1))
        mid = sum(w) / n
        if op == "sma":
            return mid
        if op == "rvol":
            return div(a, mid)
        sd = dev(w)
        if op == "std":
            return sd
        if op == "volatility":
            return 100 * sd * math.sqrt(365 * 86400 / step)
        if op == "zscore":
            return div(a - mid, sd)
        d = p[1] * sd
        return dict(
            middle=mid, upper=mid + d, lower=mid - d, pctb=div(a - mid + d, 2 * d), width=div(2 * d, mid)
        )
    hi, lo, close = b.high / 100, b.low / 100, b.close / 100
    if op in ("channel", "stoch"):
        prior = op == "channel"
        w = window(s, "ranges", [hi, lo], n + int(prior))
        if not w:
            return None
        if prior:
            w = w[:-1]
        top = max(row[0] for row in w)
        bottom = min(row[1] for row in w)
        if prior:
            return dict(upper=top, lower=bottom, middle=(top + bottom) / 2)
        if top == bottom:
            s.pop("k", None)
            return None
        k = 100 * (close - bottom) / (top - bottom)
        values = window(s, "k", k, p[1])
        return dict(k=k, d=sum(values) / p[1] if values else None)
    if op in ("vwap", "anchored"):
        anchor = (t - 1) // 86400 * 86400 if op == "vwap" else n
        if t - step == anchor:
            s.update(start=anchor, value=0, weight=0)
        if s.get("start") != anchor:
            return None
        s["value"] += (hi + lo + close) * b.volume
        s["weight"] += b.volume
        return div(s["value"], 3 * s["weight"])
    prev = s.get("bar")
    s["bar"] = [hi, lo, close]
    if op == "obv":
        if prev is None:
            s["obv"] = 0
        else:
            s["obv"] += b.volume * ((close > prev[2]) - (close < prev[2]))
        return s["obv"]
    tr = hi - lo if prev is None else max(hi, prev[2]) - min(lo, prev[2])
    if op == "tr":
        return tr
    if op == "atr":
        return smooth(s, "tr", tr, n, True)
    if op == "dmi":
        if prev is None:
            return None
        up, down = hi - prev[0], prev[1] - lo
        tr = smooth(s, "tr", tr, n, True)
        pos = smooth(s, "plus", up if up > max(0, down) else 0, n, True)
        neg = smooth(s, "minus", down if down > max(0, up) else 0, n, True)
        if not tr:
            return None
        dx = 100 * abs(pos - neg) / (pos + neg) if pos + neg else 0
        return dict(plus=100 * pos / tr, minus=100 * neg / tr, adx=smooth(s, "adx", dx, n, True))
    raise ValueError("unknown function")


def quantize(x):
    if type(x) in (int, float):
        return round(x, 10) if math.isfinite(x) and abs(x) <= 1e15 else None
    if isinstance(x, dict):
        return {k: quantize(v) for k, v in x.items()}
    return x


class Runner:
    """Consume every 15-minute slot. Checkpoints contain JSON values only."""

    def __init__(self, graph, checkpoint=None):
        self.graph = graph
        nodes = graph["nodes"]
        if checkpoint and checkpoint["graph"] != graph["hash"]:
            raise ValueError("checkpoint mismatch")
        self.state = checkpoint or dict(
            graph=graph["hash"],
            t=None,
            values=[None] * len(nodes),
            registers=[{} for _ in nodes],
            reasons=[None] * len(nodes),
        )
        self.plan = [
            (
                i,
                v["op"],
                v["tf"],
                DURATIONS.get(v["tf"], 900),
                v["args"],
                v["params"],
                [nodes[j]["unit"] for j in v["args"]],
            )
            for i, v in enumerate(nodes)
        ]

    def step(self, t, bars):
        state = self.state
        if t % 900 or state["t"] is not None and t != state["t"] + 900:
            raise ValueError("non-sequential clock")
        state["t"] = t
        values = state["values"]
        why = state["reasons"]
        for i, op, tf, step, args, params, units in self.plan:
            if t % step:
                continue
            s = state["registers"][i]
            b = bars.get((PEERS[op], tf)) if op in PEERS else bars.get(tf)
            if op == "align":
                values[i] = values[args[0]]
                why[i] = why[args[0]]
                continue
            if tf and (
                not b or b.close_time != t or max(b.available_at, b.observed_at, b.retrieved_at) > t
            ):
                s.clear()
                values[i] = None
                why[i] = "GAP" if not b else "NOT_AVAILABLE"
                continue
            xs = [values[j] for j in args]
            raw = b.close / 100 if op in PEERS else calculate(op, xs, params, s, b, t, step, units)
            values[i] = quantize(raw)
            why[i] = None
            if values[i] is None:
                why[i] = next((why[j] for j in args if why[j]), None) or (
                    "OVERFLOW"
                    if raw is not None
                    else "ZERO_DENOMINATOR"
                    if op == "/" or op == "port" and xs[0] is not None and params[0] in ("pctb", "width")
                    else "MISSING_VOLUME"
                    if op == "volume"
                    else "WARMUP_OR_UNDEFINED"
                )
        return {name: values[i] for name, i in self.graph["outputs"].items()}
