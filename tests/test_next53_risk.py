"""Independent synthetic close-trigger oracle. No external feeds."""
from copy import deepcopy

import pytest

from lib.orbit_ast import example
from lib.orbit_data import digest, epoch, iso, read_dataset
from lib.orbit_simulator import simulate

T = epoch("2026-06-01T00:00:00Z")


def fixture():
    d = read_dataset()
    d["clock"] = iso(T+8100)
    d["instruments"]["BTCUSDT"]["series"] = {"15m": [
        [T+900*i,p,p+20,p-20,p,70] for i,p in enumerate(
            [0,10000,10100,10200,10300,0,9000,8800,8700,8600]) if p
    ]}
    spec = dict(example(),schema_version="3.2.0",root={
        "id":"root","type":"compare","op":"above","children":[
            dict(id="px",type="field_ref",tf="15m",field="close",unit="ticks"),
            dict(id="sma",type="indicator_ref",tf="15m",indicator="SMA_V1",period=3,unit="ticks")]})
    cfg=dict(cash=1000,fraction_bps=5000,fee_bps=0,slippage_bps=0,hold_bars=8,split=T+3600,
             exit_spec=None,risk=dict(stop_bps=500,take_bps=0,hold=False,invalidate=False))
    return spec,d,cfg


def replay(s,d,c):
    d["provenance"]["dataset_hash"]=digest({k:v for k,v in d.items() if k!="provenance"})
    return simulate(s,d,epoch(d["clock"]),c)


def test_independent_risk_and_legacy_replay():
    s,d,c=fixture()
    old=replay(dict(s,schema_version="3.1.0"),d,c)
    assert old["ledger"][1]["bar_time"]==T+8100 and old["ledger"][1]["price"]==86
    for separate in [False,True]:
        if separate:
            c["exit_spec"]=deepcopy(s)
            c["exit_spec"]["root"]["op"]="below"
        result=replay(s,d,c)
        assert result==replay(s,d,c)
        buy,sell=result["ledger"]
        assert buy["position_id"]==sell["position_id"]
        assert (sell["decision_time"],sell["bar_time"],sell["price"])==(T+5400,T+6300,88)
        assert sell["entry_state"]=="UNKNOWN" and sell["exit_state"]==("UNKNOWN" if separate else "OFF")
        assert result["curve"][4]["risk_state"]=="UNKNOWN"
        assert result["curve"][5]["risk_reason"]=="STOP_CLOSE_TRIGGER"
        assert result["curve"][6]["risk_reason"]=="FLAT"
        assert result["curve"][-1]["nav"]==1000-4854368*15/1000000
        print(result["id"],sell)


@pytest.mark.parametrize("cause",["late","gap","end"])
def test_no_backfill(cause):
    s,d,c=fixture()
    if cause=="late":
        d["availability"]={"BTCUSDT":{str(T+6300):[T+6300,T+6301,T+6301]}}
    elif cause=="gap":
        del d["instruments"]["BTCUSDT"]["series"]["15m"][5]
    else:
        d["clock"]=iso(T+5400)
        del d["instruments"]["BTCUSDT"]["series"]["15m"][5:]
    sell=replay(s,d,c)["ledger"][1]
    assert sell["status"]=="UNFILLED" and sell["price"] is None
    assert sell["reason"]==("END_OF_SAMPLE" if cause=="end" else "MISSING_OR_LATE_BAR")


def test_simultaneous_close_and_costs():
    s,d,c=fixture()
    c.update(slippage_bps=5,fee_bps=10,exit_spec=deepcopy(s))
    c["exit_spec"]["root"]["op"]="below"
    d["instruments"]["BTCUSDT"]["series"]["15m"].insert(4,[T+4500,10400,10410,10390,10400,70])
    r=replay(s,d,c)
    b,x=r["ledger"]
    assert r["curve"][5]["conflict"] and x["trigger"]=="STOP_CLOSE_TRIGGER"
    assert (b["price"],x["price"])==(103.06,87.95)
    lots=500*10**8*10000//(10306*10010)
    assert int(x["cash_atoms"])==1000*10**8+lots*(8795-10306)-sum((p*lots+999)//1000 for p in (10306,8795))
