"""Bounded descriptive structure events for closed UTC bars, not a forecast.

Definitions are local and deliberately explicit. No claims of compatibility with
external script conventions. Only confirmed pivot *prices* are scalar AST inputs.
"""

from __future__ import annotations

from collections import deque

from .orbit_data import DURATIONS, visible

PIVOT_HIGH = "CONFIRMED_PIVOT_HIGH_V1"
PIVOT_LOW = "CONFIRMED_PIVOT_LOW_V1"
PIVOTS = (PIVOT_HIGH, PIVOT_LOW)


def _confirmed(rows, left, right):
    if len(rows) != left + right + 1:
        return
    center = rows[left]
    peers = [r for i, r in enumerate(rows) if i != left]
    if center.high > max(r.high for r in peers):
        yield PIVOT_HIGH, center.high, center.close_time
    if center.low < min(r.low for r in peers):
        yield PIVOT_LOW, center.low, center.close_time


def pivot_history(index, tf, name, n):
    """Most recent confirmed level and its center per closed bar, reset on gaps."""
    result = {}
    centers = {}
    window = deque(maxlen=2 * n + 1)
    value = center = None
    known = 0
    for t, b in index.items():
        if window and t - window[-1].close_time != DURATIONS[tf]:
            window.clear()
            value = center = None
            known = 0
        window.append(b)
        known = max(known, b.available_at)
        for kind, price, origin in _confirmed(window, n, n):
            if kind == name:
                value, center = price, origin
        if value is not None:
            result[t] = (b.close, value, known)
            centers[t] = center
    return result, centers


def structure_events(rows, tf, as_of, *, left, right, min_gap):
    """Small offline oracle. Closed breaks, wick rejections and three-candle gaps.

    min_gap is measured in source bars from the pivot center, inclusive.
    Unknown order is never resolved from high/low. Events at the same close
    are co-observations. The serialized order is not an intrabar sequence.
    """
    if (
        tf not in DURATIONS
        or type(as_of) != int
        or not all(type(x) == int for x in (left, right, min_gap))
        or not 1 <= left <= 20
        or not 1 <= right <= 20
        or not 1 <= min_gap <= 96
        or len(rows) > 1440
    ):
        raise ValueError("invalid_structure")
    output = []
    active = {}
    gaps = []
    direction = None
    step = DURATIONS[tf]
    window = deque(maxlen=left + right + 1)
    known = 0
    for bar in visible(rows, tf, 2**53):
        t = bar.close_time
        if t > as_of:
            break
        if window and t - window[-1].close_time != step:
            window.clear()
            active.clear()
            gaps.clear()
            direction = None
            known = 0
        # A late bar can affect every subsequent break and direction change.
        known = max(known, bar.available_at)
        if known > as_of:
            break
        common = {"time": t, "available_at": known, "interval": tf}
        if window:
            previous = window[-1]
            for name, (price, origin) in list(active.items()):
                up = name == PIVOT_HIGH
                side = "UP" if up else "DOWN"
                broke = previous.close <= price < bar.close if up else previous.close >= price > bar.close
                swept = bar.high > price > bar.close if up else bar.low < price < bar.close
                if broke:
                    del active[name]
                if t - origin < step * min_gap:
                    continue
                if broke or swept:
                    kind = "SWEEP"
                    if broke:
                        kind = "CHOCH" if direction is not None and side != direction else "BOS"
                        direction = side
                    output.append(dict(common, kind=kind, side=side, origin=origin, price=price))
        remain = []
        for gap in gaps:
            filled = bar.low <= gap["low"] if gap["side"] == "UP" else bar.high >= gap["high"]
            if filled:
                output.append(dict(common, kind="FVG_INVALIDATED", side=gap["side"], origin=gap["time"]))
            else:
                remain.append(gap)
        gaps = remain
        if len(window) >= 2:
            first = window[-2]
            if first.high < bar.low or first.low > bar.high:
                up = first.high < bar.low
                gap = dict(
                    common,
                    kind="FVG",
                    side="UP" if up else "DOWN",
                    origin=first.close_time,
                    low=first.high if up else bar.high,
                    high=bar.low if up else first.low,
                )
                output.append(gap)
                gaps.append(gap)
        window.append(bar)
        for name, price, origin in _confirmed(window, left, right):
            active[name] = (price, origin)
            output.append(dict(common, kind=name, origin=origin, price=price))
    return output


# v3.1 structural streams are built once per parameter set, not once per AST leaf.
def _key(node):
    return tuple(node[k] for k in ("tf","left","right","min_gap","cooldown","ttl","period","multiple_bps","location_bps"))


def displacement(bar,ranges,direction,multiple_bps,location_bps):
    """Integer comparison against SMA of the preceding N true ranges. No rounding."""
    span=bar.high-bar.low
    total=sum(ranges)
    if not span or not total:
        return None
    up=direction=="UP"
    body=(bar.close-bar.open)*(1 if up else -1)
    location=bar.close-bar.low if up else bar.high-bar.close
    return (body*len(ranges)*10000>=multiple_bps*total and
            location*10000>=location_bps*span)


def structure_index(cache,bars,node):
    """Per-source history. Gaps reset all pivots, trend, ATR and cooldown."""
    from .orbit_data import digest
    key=_key(node)
    if key in cache:
        return
    result=cache[key]={}
    tf,left,right,min_gap,cooldown,ttl,n,multiple,location=key
    step=DURATIONS[tf]
    window=deque(maxlen=left+right+1)
    trs=deque(maxlen=n)
    active={}
    direction=last_change=None
    known=0
    for t,b in bars[tf].items():
        if window and t-window[-1].close_time!=step:
            window.clear()
            trs.clear()
            active.clear()
            direction=last_change=None
            known=0
        known=max(known,b.available_at)
        events={}
        ready=len(window)>=left+right
        if window:
            previous=window[-1]
            if len(trs)==n:
                for side in ("UP","DOWN"):
                    value=displacement(b,trs,side,multiple,location)
                    if value:
                        events["DISPLACEMENT",side]={"origin":t,"atr_sum":sum(trs),"atr_n":n}
                    elif value is None:
                        events["DISPLACEMENT",side]=None
            trs.append(max(b.high-b.low,abs(b.high-previous.close),abs(b.low-previous.close)))
            for name,(price,origin,confirmed) in list(active.items()):
                up=name==PIVOT_HIGH
                side="UP" if up else "DOWN"
                broke=previous.close<=price<b.close if up else previous.close>=price>b.close
                swept=b.high>price>b.close if up else b.low<price<b.close
                if broke:
                    del active[name]
                if t-origin<min_gap*step or not (broke or swept):
                    continue
                event={"price":price,"origin":origin,"confirmed":confirmed}
                if broke:
                    kind="CHOCH" if direction is not None and direction!=side else "BOS"
                    direction=side
                    if kind=="CHOCH":
                        if last_change is not None and t-last_change<cooldown*step:
                            events["COOLDOWN",side]=dict(event,prior=last_change)
                            continue
                        last_change=t
                    events[kind,side]=event
                else:
                    events["SWEEP",side]=event
        if len(window)>=2:
            first=window[-2]
            if first.high<b.low or first.low>b.high:
                up=first.high<b.low
                events["FVG","UP" if up else "DOWN"]={"origin":first.close_time,
                    "low":first.high if up else b.high,"high":b.low if up else first.low}
        if direction:
            events["BIAS",direction]={"origin":t}
        for (kind,side),evt in events.items():
            if evt is not None:
                evt.update(kind=kind,side=side,time=t,available_at=known,id=digest([kind,side,t,evt,tf]))
        window.append(b)
        for name,price,origin in _confirmed(window,left,right):
            active[name]=(price,origin,t)
        result[t]=(events,known,ready,len(trs))


def zone_index(bars,events,ttl):
    """Latest 1h gap per direction. A 15m close can touch only an older, active gap."""
    from .orbit_data import digest
    zones={}
    result={}
    prev=None
    for t,b in bars.items():
        if prev and t-prev!=900:
            zones.clear()
        prev=t
        out={}
        for side,(zone,touched,available) in list(zones.items()):
            if t-zone["time"]>ttl*900:
                del zones[side]
                continue
            up=side=="UP"
            touch=b.low<=zone["high"] if up else b.high>=zone["low"]
            full=b.low<=zone["low"] if up else b.high>=zone["high"]
            returned=b.close>zone["high"] if up else b.close<zone["low"]
            kind="INVALIDATED" if full else "RETEST" if touch and returned else "TOUCH"
            available=max(available,b.available_at)
            if touch:
                event=dict(zone,kind=kind,origin=zone["time"],time=t,
                           first_touch=not touched,available_at=available,id=digest([zone["id"],kind,t]))
                out[kind,side]=event
            if full:
                del zones[side]
            else:
                zones[side]=(zone,touched or touch,available)
        if t%3600==0:
            if t not in events:
                zones.clear()
            else:
                for side in ("UP","DOWN"):
                    z=events[t][0].get(("FVG",side))
                    if z:
                        zones[side]=(z,False,z["available_at"])
        result[t]=out
    return result


def structure_leaf(engine,node,t):
    from .orbit_data import iso
    tf=node["tf"]
    step=DURATIONS[tf]
    end=t//step*step
    kind,side=node["kind"],node["direction"]
    leaf={"id":node["id"],"interval":tf,"indicator":kind,"expected":kind+" "+side,
          "state":"UNKNOWN","actual":None,"unit":"event","open_time":iso(end-step),
          "close_time":iso(end),"observed_at":None,"retrieved_at":None,"available_at":None,
          "reason":"Missing, delayed or incomplete structure history",
          "data_id":f"{engine.source}:{engine.symbol}:{tf}:{end}"}
    key=_key(node)
    cache=engine.structures
    row=cache[key].get(end)
    if not row:
        return leaf
    events,available,ready,warm=row
    if kind in ("RETEST","INVALIDATED"):
        hourly=dict(node,tf="1h")
        index=("zone",key)
        if index not in cache:
            structure_index(cache,engine.bars,hourly)
            if engine.bound:
                from .orbit_lineage import registry
                cache[index]=registry(engine,cache[_key(hourly)],node["ttl"])
            else:
                cache[index]=zone_index(engine.bars["15m"],cache[_key(hourly)],node["ttl"])
        if engine.bound:
            matches=[z for z in cache[index].get(end,[]) if z["kind"]==kind and z["side"]==side]
            events={(kind,side):matches[-1]} if matches else {}
        else:
            events=cache[index].get(end,{})
    if kind=="DISPLACEMENT":
        prior=cache[key].get(end-step)
        ready=bool(prior and prior[3]==node["period"] and events.get((kind,side),False) is not None)
    if not ready or available>t:
        return leaf
    event=events.get((kind,side))
    if event and event["available_at"]>t:
        return leaf
    bar=engine.bars[tf][end]
    # Evidence for an HTF event is a single pulse at first eligible evaluation.
    match=bool(event and (kind=="BIAS" or t-engine.cadence<available))
    actual={"close":bar.close,"event":event}
    if engine.bound:
        if kind in ("RETEST","INVALIDATED"):
            actual["matches"]=matches
        elif event:
            from .orbit_lineage import identify
            actual["event"]=identify(engine,event,tf)
    if kind=="CHOCH" and ("COOLDOWN",side) in events:
        actual["suppressed"]=events["COOLDOWN",side]
    leaf.update(state="TRUE" if match else "FALSE",actual=actual,observed_at=iso(bar.observed_at),
        retrieved_at=iso(bar.retrieved_at),available_at=iso(available),
        reason="Observed" if match else "No eligible event")
    return leaf
