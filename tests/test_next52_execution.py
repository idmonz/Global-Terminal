"""Hand-built SIM arithmetic, never actual orders."""
from copy import deepcopy
from decimal import Decimal
import pytest
from lib.orbit_ast import example
from lib.orbit_data import digest,read_dataset,epoch,iso
from lib.orbit_simulator import simulate

T=epoch("2026-06-01T00:00:00Z")
SETTINGS={"cash":10000,"fraction_bps":5000,"fee_bps":10,"slippage_bps":5,"hold_bars":8,"split":1781136000}

def test_v51_exact_policy_and_result():
    d=read_dataset()
    r=simulate(example(),d,epoch(d["clock"]),SETTINGS)
    assert r["id"]=="bdc4ce2c4a5b5b0fbeff062dff7be5bdfa80d0009e49dcbcfdaa3541aac1a063"
    m=r["metrics"]
    assert (m["nav"],m["cash"],m["realized"],m["unrealized"])==(9561.02063384,4759.83872848,-480.37805877,41.39869261)
    assert (m["fills"],m["trades"],m["conditions"])==(97,48,82)
    assert m["drawdown"]==pytest.approx(5.3591134224)

def rule(threshold=9999):
    return {**example(),"schema_version":"3.1.0","root":{"id":"check","type":"compare","op":"above",
            "children":[{"type":"field_ref","id":"a","field":"close","tf":"15m","unit":"ticks"},
                        {"type":"literal","id":"b","value":threshold,"unit":"ticks"}]}}

def fixture(closes=(10000,10500,11000,12000),gap=None):
    d=read_dataset()
    d["clock"]=iso(T+len(closes)*900)
    d["instruments"]["BTCUSDT"]["series"]={"15m":[[T+i*900,c,max(c,last)+500,min(c,last)-500,last,70]
          for i,(c,last) in enumerate(zip([10000,10000,11000]+list(closes[2:]),closes,strict=False),1) if i!=gap]}
    d["provenance"]["dataset_hash"]=digest({k:v for k,v in d.items() if k!="provenance"})
    return d

def settings(**risk):
    return {"cash":1000,"fraction_bps":2000,"fee_bps":0,"slippage_bps":0,"hold_bars":1,"split":T+1800,
            "exit_spec":rule(10499),"risk":{"stop_bps":0,"take_bps":0,"hold":False,"invalidate":False,**risk}}

def run(config=None,d=None,spec=None):
    data=d or fixture()
    return simulate(spec or rule(),data,epoch(data["clock"]),config or settings())

def test_independent_exit_ledger_trade_and_conflict():
    r=run()
    a,b=r["ledger"]
    assert a["quantity"]==2 and a["price"]==100 and b["price"]==110
    assert b["trigger"]=="EXIT_AST" and b["exit_trace_hash"]
    assert b["time"]==T+1800 and b["bar_time"]==T+2700
    assert (r["metrics"]["trades"],r["metrics"]["nav"],r["metrics"]["benchmark_nav"])==(1,1020,1200)
    assert r["metrics"]["profit_factor"] is None and r["metrics"]["low_sample"]
    assert r["trades"][0]["pnl"]==20
    second=run({**settings(),"exit_spec":rule()})
    assert not second["ledger"] and not second["metrics"]["trades"] and second["metrics"]["conflicts"]>0
    assert second["metrics"]["win_rate_pct"] is None
    assert second["id"]!=r["id"]
    assert run(settings(stop_bps=100))["execution_hash"]!=r["execution_hash"]
    assert r==run()

def test_no_blind_exit_gap_end_cancelled_and_prefix():
    assert run(d=fixture(gap=2))["ledger"][0]["reason"]=="MISSING_OR_LATE_BAR"
    r=run(d=fixture(gap=3))
    assert r["curve"][2]["nav"] is None and r["metrics"]["drawdown"] is None
    assert r["curve"][2]["exit_state"]=="UNKNOWN"
    assert not any(x["time"]==T+2700 for x in r["ledger"])
    assert r["ledger"][-1]["reason"]=="END_OF_SAMPLE"
    assert r["curve"][:2]==run()["curve"][:2]
    with pytest.raises(ValueError,match="cancelled"):
        simulate(rule(),fixture(),T+3600,settings(),cancel=lambda:True)

@pytest.mark.parametrize("cfg,close,trigger",[
    ({"take_bps":500},10500,"TAKE_CLOSE_TRIGGER"),({"stop_bps":100},9900,"STOP_CLOSE_TRIGGER"),
    ({"invalidate":True},9900,"INVALIDATION"),({"hold":True},10200,"FIXED_HOLD")])
def test_exit_reasons(cfg,close,trigger):
    r=run({**settings(**cfg),"exit_spec":None},fixture((10000,close,11000,12000)))
    assert r["ledger"][1]["trigger"]==trigger
    assert r["ledger"][1]["price"]==110

def test_cost_oracle_and_nav_every_step():
    r=run({**settings(),"fee_bps":10,"slippage_bps":5})
    buy,sell=r["ledger"]
    # 10000*1.0005 -> 10005; 11000*0.9995 -> 10994.
    lots=200*10**8*10000//(10005*10010)
    fee=lambda ticks:(lots*ticks+999)//1000
    pnl=lots*(10994-10005)-fee(10005)-fee(10994)
    assert buy["quantity"]==lots/1e6 and sell["realized"]==pnl/1e8
    assert r["metrics"]["nav"]==(1000*10**8+pnl)/1e8
    for x in r["curve"]:
        d=lambda field:Decimal(str(x[field]))
        assert d("cash")>=0 and d("nav")==d("cash")+d("quantity")*d("mark")
        assert d("nav")==1000+d("realized")+d("unrealized")

def test_invalid_exit_risk_and_version_constraints():
    for bad in [settings(stop_bps=True),settings(take_bps=-1),settings(short=True),
                {**settings(),"exit_spec":None},{**settings(),"exit_spec":{**rule(),"symbol":"SOLUSDT"}},
                {**settings(),"exit_spec":example()}]:
        with pytest.raises(ValueError):
            run(bad)
    with pytest.raises(ValueError):
        run(SETTINGS)
    c=deepcopy(settings())
    c["risk"]["intrabar"]=True
    with pytest.raises(ValueError):
        run(c)
