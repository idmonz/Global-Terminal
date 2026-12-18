"""Synthetic ICT research fixture and explicit, editable grouped strategy examples."""
from dataclasses import astuple

from .orbit_data import BarObservation, aggregate,digest,epoch,read_dataset

KINDS=("BIAS","BOS","CHOCH","SWEEP","FVG","RETEST","INVALIDATED","DISPLACEMENT")
PARAMS={"left":2,"right":2,"min_gap":1,"cooldown":10,"ttl":24,"period":14,"multiple_bps":15000,"location_bps":7500}
BOUNDS={"left":(1,20),"right":(1,20),"min_gap":(1,96),"cooldown":(1,96),"ttl":(1,96),
        "period":(2,200),"multiple_bps":(1,100000),"location_bps":(0,10000)}


def structure(name,tf,kind,direction="UP"):
    return {"id":name,"tf":tf,"type":"structure","kind":kind,"direction":direction,**PARAMS}


def _group(name,kind,*children,**params):
    return dict(id=name,type=kind,children=list(children),**params)


def ict_example():
    from .orbit_ast import checked,REQUIRES,_predicate
    s=structure
    g=_group
    impulse=g("impulse","sequence",s("sweep","1h","SWEEP","DOWN"),s("displacement","1h","DISPLACEMENT"),bars=8)
    zone=g("setup","sequence",impulse,s("fvg","1h","FVG"),bars=8)
    confirmation=g("confirm","sequence",zone,s("choch","15m","CHOCH"),bars=8)
    root=g("root","all",s("bias","4h","BIAS"),
           _predicate("trend","4h","EMA_RECURSIVE_SMA_SEED_V1",60,"above"),
           g("entry","sequence",confirmation,s("retest","15m","RETEST"),bars=8))
    return checked(dict(schema_version="3.1.0",symbol="BTCUSDT",strategy_id="rule-ict-mtf",version=1,
        title="ICT-MTF-Research-v1",requires=REQUIRES,cadence="15m",root=root))["spec"]


def ict_exit():
    from .orbit_ast import checked
    return checked(dict(ict_example(),strategy_id="rule-ict-exit",title="ICT zone invalidation",
          root=structure("invalid","15m","INVALIDATED")))["spec"]


def ict_dataset():
    """Deliberately constructed timing proof. No performance tuning. Same 15-day clock."""
    data=read_dataset()
    end=epoch(data["clock"])
    anchor=end-16*900
    rows=[]
    for t in range(end-1439*900,end+1,900):
        i=(t-anchor)//900
        o,h,l,c=100,101,99,100
        if -96<i<=-80: o,h,l,c=110,112,109,110
        elif -80<i<=-64: o,h,l,c=103,106,102,103
        elif -64<i<=-48: o,h,l,c=106,107,105,106
        elif -48<i<=-32: o,h,l,c=107,108,106,107
        elif -32<i<=-28: o,h,l,c=114,115,109,114
        elif -28<i<=-24: o,h,l,c=111,112,104,111
        elif -24<i<=-20: o,h,l,c=114,115,110,114
        elif -20<i<=-16: o,h,l,c=121,122,117,121
        elif -16<i<=-12: o,h,l,c=119,120,114 if i==-12 else 117,119
        elif -12<i<=-9: o,h,l,c=119,121,116,119
        elif i==-8: o,h,l,c=119,120,103,110
        elif -8<i<=-4: o,h,l,c=110,155 if i==-4 else 125,109,150 if i==-4 else 120
        elif -4<i<=0: o,h,l,c=140,148,130,140
        elif i==1: o,h,l,c=140,159,139,156
        elif i==2: o,h,l,c=156,157,125,140
        elif i==5: o,h,l,c=140,141,116,117
        elif i>2: o,h,l,c=140,142,138,140
        rows.append(BarObservation(t,o*60000,h*60000,l*60000,c*60000,100,t,t,t))
    series=data["instruments"]["BTCUSDT"]["series"]
    for tf in series:
        series[tf]=[list(astuple(b)[:6]) for b in aggregate(rows,tf,end)]
    data["seed"]="ict-hand-authored-v1"
    data["provenance"].update(provider="ORBIT hand-authored SIM",source="lib/orbit_ict.py",
        dataset_hash=digest({k:v for k,v in data.items() if k!="provenance"}))
    return data
