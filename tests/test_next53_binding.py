import json

from lib.orbit_ast import checked, evaluator, ict_dataset, ict_example, ict_exit
from lib.orbit_data import epoch, digest
from lib.orbit_revision import revise
from lib.orbit_simulator import simulate


def overlap(hold=False):
    base=ict_dataset()
    end=epoch(base["clock"])
    t=end-16*900
    edits=[]
    for i in range(2,11):
        if i in (3,4) or (hold and i==2):
            continue
        o,h,l,c=(140,142,138,140) if i<5 else (160,165,155,160)
        if i==9:
            l=151
        if i==10:
            l,c=116,117
        edits.append(dict(time=t+900*i,open=o*60000,high=h*60000,low=l*60000,close=c*60000,volume=100))
    return revise(base,"BTCUSDT",edits,end+1),t


def test_distinct_zone_retest():
    data,t=overlap()
    at=t+8100
    old=evaluator(ict_example(),data).step(at)
    print(old["state"],old["trace"][-1]["actual"])
    assert old["state"]=="TRUE"
    version=dict(ict_example(),schema_version="3.2.0")
    result=evaluator(version,data).step(at)
    print(result.get("bindings"))
    assert result["state"]=="FALSE"
    assert result["bindings"]["entry"]["reason"]=="ZONE_MISMATCH"


def test_position_keeps_original_zone():
    data,t=overlap(True)
    spec=dict(ict_example(),schema_version="3.2.0")
    assert checked(json.loads(json.dumps(spec)))["hash"]==digest(spec)
    cfg=dict(cash=10000,fraction_bps=5000,fee_bps=10,slippage_bps=5,hold_bars=8,split=t,
             exit_spec=dict(ict_exit(),schema_version="3.2.0"),
             risk=dict(stop_bps=0,take_bps=0,hold=False,invalidate=False))
    r=simulate(spec,data,t+14400,cfg)
    buy,sell=r["ledger"]
    assert buy["zone_id"]==sell["zone_id"] and buy["zone_id"]
    assert sell["decision_time"]==t+9000
    print(buy["zone_id"],sell["decision_time"],r["id"])
