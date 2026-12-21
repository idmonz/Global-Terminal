"""Offline, deterministic extended OHLCV stress data. No calls to a vendor or a user DB."""
from __future__ import annotations

from dataclasses import astuple
from functools import lru_cache
import json

from .orbit_data import CLOCK, CRYPTO, DURATIONS, BarObservation, aggregate,canonical,digest,epoch,read_dataset

SEED="orbit-long-v1"
COUNT=60000
PAGE=1000


@lru_cache(maxsize=3)
def _encoded(symbol):
    # Fixed generator across all experiments. Timestamps and price increments are UTC/SIM.
    source=read_dataset()
    asset=source["instruments"][symbol]
    price={"BTCUSDT":6320000,"ETHUSDT":340000,"SOLUSDT":14000}[symbol]
    rows=[]
    stop=epoch(CLOCK)
    for t in range(stop-(COUNT-1)*900,stop+1,900):
        rnd=int(digest([SEED,symbol,t])[:12],16)
        close=max(100,price+round(price*(rnd%101-50)/10000))
        wick=max(1,price*(1+rnd//101%25)//10000)
        rows.append(BarObservation(t,price,max(price,close)+wick,max(1,min(price,close)-wick),close,100+rnd%12000,t,t,t))
        price=close
    for tf in DURATIONS:
        asset["series"][tf]=[list(astuple(b)[:6]) for b in (rows if tf=="15m" else aggregate(rows,tf,stop))]
    packed=asset["series"]["15m"]
    partitions=[digest(packed[i:i+PAGE]) for i in range(0,COUNT,PAGE)]
    payload={"schema_version":1,"seed":SEED,"clock":CLOCK,"instruments":{symbol:asset},
             "partitions":{"width":PAGE,"sha256":partitions}}
    return canonical(dict(payload,provenance=dict(source["provenance"],dataset_hash=digest(payload),
                         provider="ORBIT SIM extended",source="lib/orbit_history.py")))


def long_dataset(symbol="BTCUSDT"):
    if symbol not in CRYPTO:
        raise ValueError("invalid_symbol")
    # Cached immutable wire image. Never share a mutable dataset between callers.
    return json.loads(_encoded(symbol))


def partitions(engine,*,after=None,until=None,size=1000,cancel=None):
    """Resume at an exclusive, aligned close. Prefix reconstruction honours cancellation."""
    if (not engine.modern or type(size)!=int or not 1<=size<=2048
        or after is not None and (type(after)!=int or not engine.start<=after<=engine.limit or after%engine.cadence)
        or until is not None and (type(until)!=int or not engine.start<=until<=engine.limit or until%engine.cadence)):
        raise ValueError("invalid_partition")
    start=engine.start if after is None else after+engine.cadence
    end=engine.limit if until is None else until
    if start>end+engine.cadence:
        raise ValueError("invalid_range")
    if engine.next_time>start:
        engine._reset()
    batch=[]
    for t in range(engine.next_time,end+1,engine.cadence):
        if cancel and cancel():
            raise ValueError("cancelled")
        tick=engine.step(t)
        if t>=start:
            batch.append(tick)
        if len(batch)==size:
            yield batch
            batch=[]
    if batch:
        yield batch
