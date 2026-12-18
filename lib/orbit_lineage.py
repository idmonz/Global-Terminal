"""Strategy 3.2. Identity is scoped to the immutable source, not array order."""
from .orbit_data import digest


def identify(engine, event, tf):
    result=dict(event, symbol=engine.symbol, tf=tf, dataset=engine.source, revision=engine.revision,
                confirmation=event["time"], parents=[])
    result["id"]=digest([engine.source,engine.symbol,tf,event["id"]])
    if event["kind"]=="FVG":
        result.update(zone_id=result["id"], lifecycle="AVAILABLE")
    return result


def registry(engine, hourly, ttl):
    active={}
    out={}
    last=None
    for t,b in engine.bars["15m"].items():
        if last and t-last!=900:
            active.clear()
        last=t
        # Never use the range of a candle which began before a late gap was knowable.
        for zid,(z,touched,known) in list(active.items()):
            if z["available_at"]>t-900:
                continue
            up=z["side"]=="UP"
            known=max(known,b.available_at)
            expired=t-z["time"]>ttl*900
            touch=b.low<=z["high"] if up else b.high>=z["low"]
            full=b.low<=z["low"] if up else b.high>=z["high"]
            returned=b.close>z["high"] if up else b.close<z["low"]
            if expired or full:
                del active[zid]
            else:
                active[zid]=(z,touched or touch,known)
            if not (touch or expired) or known>t:
                continue
            kind="EXPIRED" if expired else "INVALIDATED" if full else "RETEST" if returned else "TOUCH"
            out.setdefault(t,[]).append(dict(z, kind=kind, origin=z["time"], time=t, confirmation=t,
                available_at=known, tf="15m", parents=[zid], first_touch=not touched,
                lifecycle={"RETEST":"RETESTED","TOUCH":"TOUCHED"}.get(kind,kind),
                id=digest([zid,kind,t,known])))
        if t in hourly:
            for side in ("UP","DOWN"):
                evt=hourly[t][0].get(("FVG",side))
                if evt:
                    z=identify(engine,evt,"1h")
                    active[z["id"]]=(z,False,z["available_at"])
    return out


def bind_sequence(deps, right):
    captured=[p["actual"]["event"] for p in deps if p["indicator"]=="FVG"
              and p["state"]=="TRUE" and p["interval"]=="1h"]
    if not captured or right["indicator"]!="RETEST" or right["state"]!="TRUE":
        return None
    zid=captured[-1]["zone_id"]
    event=next((x for x in right["actual"]["matches"] if x["zone_id"]==zid),None)
    return dict(zone_id=zid, matched=event, reason="BOUND" if event else "ZONE_MISMATCH",
                parents=[p["actual"]["event"]["id"] for p in deps
                         if p["state"]=="TRUE" and p.get("actual") and p["actual"].get("event")])
