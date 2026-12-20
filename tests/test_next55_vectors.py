"""Raw reference windows, independent of production graph and runner state."""
import json
from statistics import correlation, linear_regression

import pytest

from lib.orbit_data import BarObservation
from lib.orbit_formula import Runner, compile_graph, extended_registry
from test_next54_vector import reference


def observations(x, v, peers):
    result = {}
    for j in range(11, len(x) + 1):
        a, b = x[j-1], x[j-2]
        w = x[j-5:j]
        f = [i > 107 for i in x[:j]]
        up = [i for i in range(j) if f[i]]
        rearmed = []
        for i in up:
            if not rearmed or i >= rearmed[-1] + 3:
                rearmed.append(i)
        y = peers[j-5:j]
        expected = reference(x[:j], v[:j])
        expected.update({
            "lag(close,2)": w[-3], "delta(close,2)": a-w[-3],
            "slope(close,2)": (a-w[-3])/2, "total(close,5)": sum(w),
            "lowest(close,5)": min(w), "highest(close,5)": max(w),
            "abs(close-107)": abs(a-107), "min(close,107)": min(a,107),
            "max(close,107)": max(a,107), "clamp(close,102,110)": min(max(a,102),110),
            "pct(close/eth_close())":100*round(a/y[-1],10), "bps(close/eth_close())":10000*round(a/y[-1],10),
            "ratio(pct(close/eth_close()))":a/y[-1], "between(close,102,110)":102<=a<=110,
            "cross_up(close,107)":b<=107<a, "cross_down(close,107)":b>=107>a,
            "rising(close,2)":w[-3]<b<a, "falling(close,2)":w[-3]>b>a,
            "edge(close>107)":f[-1] and not f[-2], "within(close>107,3)":any(f[-3:]),
            "consecutive(close>107,3)":all(f[-3:]),
            "cooldown(close>107,3)":j-1 in rearmed,
            "sequence(close<=107,close>107,3)": f[-1] and not f[-2],
            "latch(close>107,close<=107,3)":f[-1],
            "count(close>107,3)":sum(f[-3:]),
            "vote(3,close>107,close<110,volume>0,close>103)":sum([f[-1],a<110,v[j-1]>0,a>103])>=3,
            "score(close>107,2,close<110,5,volume>0,4,close>103,1)":2*f[-1]+5*(a<110)+4*(v[j-1]>0)+(a>103),
            "phase(close>107,close>107,close<=107)":int(f[-1])+int(all(f[-2:])),
            "session(8,16)":32<=j<64, "align(h1(close))":x[j//4*4-1],
            "btc_close()":a, "eth_close()":y[-1], "sol_close()":y[-1]+3,
            "correlation(close,eth_close(),5)":correlation(w,y),
            "beta(close,eth_close(),5)":linear_regression(y,w).slope,
        })
        result[j] = expected
    return result


@pytest.mark.parametrize("revision", [0, 7])
def test_registry_values(revision):
    xs = [100+(i*i+3*i)%17 for i in range(64)]
    xs[30] += revision
    v = [(13*i)%41 for i in range(64)]
    peers = [90+(7*i)%19 for i in range(64)]
    refs = observations(xs, v, peers)
    expressions = list(refs[11])
    assert {k.split("(")[0] for k in expressions} == set(extended_registry()["items"])
    for offset in range(0,len(expressions),8):
        batch = {f"line{i}":e for i,e in enumerate(expressions[offset:offset+8])}
        graph = compile_graph(dict(batch, entry="close>107", exit="close<=107"),extended=True)
        r = Runner(graph)
        for j,(a,size,b) in enumerate(zip(xs,v,peers),1):
            t=j*900

            def bar(price):
                return BarObservation(t,100*price,100*(price+1),100*(price-1),100*price,size,t,t,t)

            row = {"15m":bar(a), ("BTCUSDT","15m"):bar(a), ("ETHUSDT","15m"):bar(b), ("SOLUSDT","15m"):bar(b+3)}
            if j%4==0:
                row["1h"]=bar(a)
            if j in (4,12,30,32,43):
                r = Runner(graph,json.loads(json.dumps(r.state)))
            actual = r.step(t,row)
            if j in refs:
                for key,expr in batch.items():
                    want = refs[j][expr]
                    assert actual[key] == pytest.approx(want, abs=1e-8, rel=0), (j,expr)
                    if isinstance(want, bool):
                        assert actual[key] is want
    print("raw vectors",revision,len(expressions),len(refs))
