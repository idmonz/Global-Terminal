from decimal import Decimal,localcontext

import pytest

from lib.orbit_ast import evaluator,example,ict_example,ict_dataset,ict_exit
from lib.orbit_data import BarObservation,epoch
from lib.orbit_history import long_dataset,partitions
from lib.orbit_ict import structure
from lib.orbit_structure import displacement,structure_index,zone_index


def test_sma_recursive_windowed_daily_oracle_and_partition():
    data=long_dataset("BTCUSDT")
    series=data["instruments"]["BTCUSDT"]["series"]
    assert [len(series[tf]) for tf in ("15m","1h","4h","1d")]==[60000,15000,3750,625]
    page=data["partitions"]["sha256"]
    assert len(set(page))==60
    daily=series["1d"]
    children=[]
    for kind in ("SMA_V1","EMA_RECURSIVE_SMA_SEED_V1","EMA_WINDOWED_V1"):
        for n in (20,60,75,100,200):
            i=str(len(children))
            children.append({"type":"cross","op":"above","id":"test"+i,"children":[
                {"id":"f"+i,"type":"field_ref","tf":"1d","field":"close","unit":"ticks"},
                {"id":"i"+i,"type":"indicator_ref","tf":"1d","unit":"ticks","period":n,"indicator":kind}]})
    spec=dict(example(),schema_version="3.1.0",cadence="1d",root={"id":"root","type":"all","children":children})
    e=evaluator(spec,data)
    assert e.step(daily[599][0])["state"]=="UNKNOWN"
    assert e.step(daily[600][0])["state"]!="UNKNOWN"
    closes=[r[4] for r in daily]
    with localcontext() as ctx:
        ctx.prec=80
        for (tf,kind,n),history in e.history.items():
            assert min(history)==daily[(3*n if "WINDOWED" in kind else n)-1][0]
            seq=closes[-3*n:] if "WINDOWED" in kind else closes
            if kind=="SMA_V1":
                expected=Decimal(sum(seq[-n:]))/n
            else:
                beta=Decimal(n-1)/(n+1)
                expected=Decimal(sum(seq[:n]))/n*beta**(len(seq)-n)
                expected+=sum(x*(1-beta)*beta**i for i,x in enumerate(reversed(seq[n:])))
            assert abs(history[daily[-1][0]][1]-expected)<Decimal("1e-22")
    d=long_dataset("BTCUSDT")
    assert data==d and data is not d
    start=daily[590][0]
    batch=next(partitions(e,after=start,size=10))
    assert batch[-1]==e.step(daily[600][0])
    with pytest.raises(ValueError,match="cancelled"):
        next(partitions(e,size=10,cancel=lambda:True))
    with pytest.raises(ValueError):
        next(partitions(e,size=2049))


def bar(i,o,h,l,c):
    t=i*900
    return BarObservation(t,o,h,l,c,1,t,t,t)


def test_displacement_prior_true_ranges_only():
    b=bar(1,100,120,100,115)
    assert displacement(b,[10,10],"UP",15000,7500)
    assert not displacement(b,[10,11],"UP",15000,7500)
    assert not displacement(b,[10,10],"UP",15000,7501)
    assert not displacement(b,[10,10],"DOWN",15000,7500)
    assert displacement(b,[0,0],"UP",15000,7500) is None
    assert displacement(bar(2,100,100,100,100),[10,10],"UP",15000,7500) is None
    # 2 preceding true ranges of 10; including the current 20 would fail the threshold.
    bars={r.close_time:r for r in [bar(1,100,105,95,100),bar(2,100,105,95,100),
         bar(3,100,105,95,100),bar(4,100,120,100,115)]}
    cache={}
    structure_index(cache,{"15m":bars},dict(structure("body","15m","DISPLACEMENT"),period=2))
    assert next(iter(cache.values()))[3600][0][("DISPLACEMENT","UP")]["atr_sum"]==20


def test_zone_rejection_and_full_fill_both_directions():
    for up in [True,False]:
        side="UP" if up else "DOWN"
        evt={"kind":"FVG","time":3600,"side":side,"low":90,"high":110,"id":"gap","available_at":3600}
        events={3600:({("FVG",side):evt},3600,True,2)}
        values=[(110,115,100,105),(105,120,95,115),(115,120,90,95)]
        bars={3600:bar(4,100,120,90,95)}
        for i,row in enumerate(values,5):
            o,h,l,c=row
            if not up:
                o,h,l,c=200-o,200-l,200-h,200-c
            bars[i*900]=bar(i,o,h,l,c)
        result=zone_index(bars,events,10)
        assert not result[3600]
        assert result[4500]["TOUCH",side]["first_touch"]
        assert not result[5400]["RETEST",side]["first_touch"]
        assert result[6300]["INVALIDATED",side]["time"]==6300
        assert not zone_index(bars,events,1)[5400]


def test_gold_pivot_times_sweep_choch_zone_exit():
    d=ict_dataset()
    e=evaluator(ict_example(),d)
    end=epoch(d["clock"])
    sweep=e.step(end-24*900)["trace"][2]["actual"]["event"]
    assert sweep["origin"]<sweep["confirmed"]<sweep["time"]==end-24*900
    choch=e.step(end-15*900)["trace"][-2]["actual"]["event"]
    assert choch["kind"]=="CHOCH" and choch["side"]=="UP"
    assert choch["origin"]<choch["confirmed"]<choch["time"]<=choch["available_at"]
    assert evaluator(ict_exit(),d).step(end-11*900)["state"]=="TRUE"
