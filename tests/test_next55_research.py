import json
import pytest
from lib.orbit_formula import compile_graph, Runner, registry, extended_registry
from lib.orbit_quant import contract, DEFAULT, Experiment
from lib.orbit_data import BarObservation
from backend.api.orbit_quant_api import linked


def obs(i, x, late=0):
    t = i * 900
    return BarObservation(t, 100 * x, 100 * x, 100 * x, 100 * x, i, t, t, t + late)


def compile_line(line, **kwargs):
    return compile_graph({"entry": "close>0", "exit": "close<0", "line": line}, extended=True, **kwargs)


def evaluate(expr, xs):
    r = Runner(compile_line(expr))
    return [r.step(i * 900, {"15m": obs(i, x) if x else None})["line"] for i, x in enumerate(xs, 1)]


@pytest.mark.parametrize("period", [200, 500, 1000])
def test_period(period):
    xs = list(range(1, period + 2))
    assert evaluate(f"sma(close,{period})", xs) == [None] * (period - 1) + [
        (period + 1) / 2,
        (period + 3) / 2,
    ]


@pytest.mark.parametrize(
    "bad",
    [
        "h4(ema(m15(close),3))",
        "h4(m15(close))",
        "m15(h1(close))",
        "h1(h4(close))",
        "vote(5,close>0,close<3,close<4,close<6)",
        "sma(close,1001)",
        "sma(close,-1)",
        "correlation(close,volume,4)",
        "beta(close,h4(eth_close()),5)",
        "score(close>1,1,close<2,3,volume,3)",
        "+".join(f"sma(close,{i})" for i in range(990, 997)),
    ],
)
def test_reject(bad):
    with pytest.raises(ValueError):
        compile_line(bad)


def test_prior_semantics():
    assert (
        registry()["implementation"]
        == "0e4c0bc9dfd90a462e1384729f776fea3f9287a0e2eaa21142b099f2f4187630"
    )
    assert len(registry()["items"]) == 49
    g = compile_graph(dict(line="h4(ema(m15(close),3))", entry="close>0", exit="close<0"))
    assert g["nodes"][g["outputs"]["line"]]["tf"] == "15m"
    for k, meta in extended_registry()["items"].items():
        assert meta["available"] and meta["rights"] == "SYNTHETIC_ONLY"
        compile_line(meta["example"])
        print(k, meta["example"])


def test_quorum_fsm():
    conditions = "close>2,close>3,close>4,close>sma(close,4)"
    assert evaluate("vote(2," + conditions + ")", [2, 3, 5, 7]) == [False, None, True, True]
    assert evaluate("score(close>2,2,close>3,3,close>4,4,close>sma(close,4),5)", [2, 3, 5, 7, 2]) == [
        None,
        None,
        None,
        14,
        0,
    ]
    assert evaluate("phase(close>2,close>5,close<2)", [2, 4, 6, 4, 1, 7, 7]) == [0, 1, 2, 2, 0, 1, 2]
    assert evaluate("phase(close>2,close>5,close<2)", [4, None, 7]) == [1, None, 1]


@pytest.mark.parametrize("expr", ["fn_wave(close,3)", "fn_wave(open,3)"])
def test_module(expr):
    g = compile_line(expr, modules={"fn_wave": "ema(src,length)-sma(src,length)"})
    r = Runner(g)
    assert [r.step(i * 900, {"15m": obs(i, v)})["line"] for i, v in enumerate([2, 4, 6, 10], 1)] == [
        None,
        None,
        0,
        pytest.approx(1 / 3),
    ]
    for body in ["fn_wave(src,length)", "src + close", "__import__(src)"]:
        with pytest.raises(ValueError):
            compile_line(expr, modules={"fn_wave": body})


def test_async_pair():
    g = compile_graph(
        dict(
            entry="close>eth_close()",
            exit="close<eth_close()",
            rho="correlation(close,eth_close(),3)",
            beta1="beta(close,eth_close(),3)",
            spread="close-eth_close()",
            rs="close/eth_close()",
        ),
        extended=True,
    )
    r = Runner(g)
    for i in range(1, 10):
        b = obs(i, i, 1 if i == 4 else 0) if i != 5 else None
        row = r.step(i * 900, {"15m": obs(i, 2 * i), ("ETHUSDT", "15m"): b})
        if not b or i == 4:
            assert all(x is None for x in row.values())
        else:
            assert row["rs"] == 2 and row["spread"] == i
            if i == 3 or i >= 8:
                assert row["rho"] == 1 and row["beta1"] == 2
            else:
                assert row["rho"] is None


@pytest.mark.parametrize(
    "expr",
    [
        "cross_up(close/eth_close(),ema(close/eth_close(),12))",
        "vote(3,close>open,close>sma(close,8),volume>0,rsi(close,5)>50)",
        "score(close>open,1,volume>0,1,close>0,1,close>0,1) > 3",
    ],
)
def test_study(expr):
    v = contract(
        dict(
            schema="4.1.0",
            symbol="BTCUSDT",
            history="1440",
            title="Closed SIM",
            policy=DEFAULT,
            formulas=dict(entry=expr, exit="close<open"),
        )
    )
    data = linked(v, "1440", ())
    a, b = Experiment(v, data), Experiment(v, data)
    for i in range(a.total):
        if i % 117 == 0:
            b = Experiment(v, data, json.loads(json.dumps(b.checkpoint())))
        assert a.tick() == b.tick()
    print(expr, a.metrics()["trades"], a.metrics()["trace"])
    assert a.metrics() == b.metrics() and a.metrics()["trades"] > 0
