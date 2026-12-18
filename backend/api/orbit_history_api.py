"""Manual, bounded synthetic replay. No scheduler and no live adapters."""
from collections import Counter, deque
from functools import lru_cache
import json
from threading import Lock
from time import monotonic

from lib.orbit_ast import CAPABILITIES32, checked, ict_example, ict_exit
from lib.orbit_data import CLOCK, CRYPTO, DURATIONS, canonical, digest, epoch
from lib.orbit_execution import execution_spec, stream_execution
from lib.orbit_history import COUNT, long_dataset
from lib.orbit_revision import revise
from lib.research_workspace_db import get_connection
from lib.setup_radar import RadarError
from .orbit_research import fields

END=epoch(CLOCK)
FIRST=END-(COUNT-1)*900
STEP=2000
_lock=Lock()
_slot={}


@lru_cache(maxsize=3)
def _source(symbol, branch):
    data=long_dataset(symbol)
    for i,(t,close) in enumerate(branch):
        data=revise(data,symbol,[dict(time=t,close=close)],END+i+1)
    return data


def read(db,owner,key,kind):
    if not isinstance(key,str) or len(key)!=64:
        raise ValueError("invalid_reference")
    row=db.execute("SELECT body FROM orbit_history53 WHERE owner=? AND key=? AND kind=?",
                   (owner,key,kind)).fetchone()
    if not row:
        raise RadarError("unavailable_reference",404)
    return json.loads(row[0])


def save(db,owner,kind,body):
    key=digest([kind,body])
    encoded=canonical(body)
    if len(encoded)>600000:
        raise RadarError("record_budget",413)
    db.execute("BEGIN IMMEDIATE")
    if not db.execute("SELECT 1 FROM orbit_history53 WHERE owner=? AND key=?",(owner,key)).fetchone():
        if db.execute("SELECT count(*) FROM orbit_history53 WHERE owner=?",(owner,)).fetchone()[0]>=64:
            raise RadarError("history_quota",409)
        db.execute("INSERT INTO orbit_history53 VALUES(?,?,?,?)",(owner,key,kind,encoded))
    return dict(body,key=key)


def snapshot(db,owner,symbol,branch):
    if symbol not in CRYPTO:
        raise ValueError("symbol")
    edits=[]
    if branch is not None:
        b=read(db,owner,branch,"branch")
        if b["symbol"]!=symbol:
            raise ValueError("branch_symbol")
        edits=b["edits"]
    return _source(symbol,tuple(map(tuple,edits)))


def recent(db,owner,kind):
    rows=db.execute("SELECT key,body FROM orbit_history53 WHERE owner=? AND kind=? ORDER BY rowid DESC LIMIT 8",
                    (owner,kind))
    return [dict(json.loads(row[1]),key=row[0]) for row in rows]


def version(spec):
    if spec["schema_version"]!="3.2.0" or spec["cadence"]!="15m":
        raise ValueError("unsupported_version")
    result=checked(spec)
    def nodes(n):
        yield n
        for child in n.get("children",[]): yield from nodes(child)
    tree=list(nodes(spec["root"]))
    # Cap distinct expensive streams, including repeated structures with altered parameters.
    if len(tree)>32 or len({digest({k:v for k,v in n.items() if k not in ("id","direction","kind")})
                            for n in tree if n["type"] in ("structure","indicator_ref")})>6:
        raise RadarError("compile_budget",422)
    return result


class Replay:
    def __init__(self,contract,data):
        self.cancelled=False
        self.at=0
        self.segments=[]
        self.funnel=Counter()
        self.events=deque(maxlen=96)
        self.stream=stream_execution(contract["spec"],data,END,contract["settings"],lambda:self.cancelled)

    def advance(self,cancel):
        segment=[]
        for _ in range(STEP):
            if cancel():
                self.cancelled=True
                raise RadarError("cancelled",409)
            t,tick,h,row=next(self.stream)
            segment.append(h)
            self.at+=1
            self.funnel[tick["state"]]+=1
            for node in tick["nodes"]:
                if node["state"]=="TRUE":
                    self.funnel["node/"+node["id"]]+=1
            for leaf in tick["trace"]:
                evt=(leaf.get("actual") or {}).get("event")
                if evt and leaf["state"]=="TRUE" and evt["kind"]!="BIAS":
                    self.events.append(dict(t=t,node=leaf["id"],state=tick["state"],hash=h,event=evt,
                                            risk=row["risk_reason"],bindings=tick.get("bindings",{})))
        self.segments.append(digest(segment))
        progress=dict(done=self.at,total=COUNT,funnel=dict(self.funnel),segments=self.segments.copy())
        if self.at<COUNT:
            return progress
        try:
            next(self.stream)
        except StopIteration as completed:
            r=completed.value
        else:
            raise ValueError("unexpected_history_length")
        curve=r["curve"]
        return dict(progress,events=list(self.events),policy=r["id"],trace=r["trace_hash"],
                    metrics=r["metrics"],ledger_hash=digest(r["ledger"]),ledger=r["ledger"][-32:],
                    samples=[[v["time"],v["nav"],v["benchmark"],v["drawdown"]]
                             for v in curve[199::200]])


def advance(db,store,owner,args,cancel):
    fields(args,{"active","branch","offset"})
    active=args["active"]
    act=read(db,owner,active,"activation")
    contract=read(db,owner,act["version"],"version")
    offset=args["offset"]
    if type(offset)!=int or not 0<=offset<COUNT or offset%STEP:
        raise ValueError("invalid_offset")
    branch=args["branch"]
    data=snapshot(db,owner,contract["spec"]["symbol"],branch)
    source=data["provenance"]["dataset_hash"]
    identity=(str(store.db_path),owner,active,source)
    if not _lock.acquire(False):
        raise RadarError("replay_busy",409)
    try:
        now=monotonic()
        if _slot and now-_slot["last"]>120:
            _slot.clear()
        if _slot and _slot["identity"]!=identity:
            if _slot["identity"][:2]!=identity[:2]:
                raise RadarError("replay_busy",409)
            _slot.clear()
        if not _slot:
            if offset:
                raise RadarError("restart_from_zero",409)
            _slot.update(identity=identity,job=Replay(contract,data),last=now)
        job=_slot["job"]
        if offset!=job.at:
            raise RadarError("stale_cursor",409)
        try:
            result=job.advance(cancel)
            if cancel():
                raise RadarError("cancelled",409)
        except BaseException:
            _slot.clear()
            raise
        _slot["last"]=monotonic()
        if result["done"]<COUNT:
            return result
        _slot.clear()
        # Recheck references after the long calculation, before writing anything.
        read(db,owner,active,"activation")
        result.update(active=active,version=act["version"],strategy=contract["hash"],branch=branch,
                      source=source,symbol=contract["spec"]["symbol"],until=END,
                      known_at=data.get("revision",{}).get("known_at",END))
        return save(db,owner,"run",result)
    finally:
        _lock.release()


def history(store,owner,op,args,cancel):
    with get_connection(store.db_path) as db:
        if op=="open":
            fields(args,set())
            return dict(first=FIRST,end=END,count=COUNT,capabilities=CAPABILITIES32,
                        template=dict(ict_example(),schema_version="3.2.0"),
                        exit=dict(ict_exit(),schema_version="3.2.0"),
                        versions=recent(db,owner,"version"),activations=recent(db,owner,"activation"),
                        notes=recent(db,owner,"note"),branches=recent(db,owner,"branch"),
                        runs=[{k:r[k] for k in ("key","active","branch","source","symbol","metrics","strategy")}
                              for r in recent(db,owner,"run")])
        if op=="publish":
            fields(args,{"spec","settings"})
            v=version(args["spec"])
            cfg=args["settings"]
            if cfg["exit_spec"] is not None:
                version(cfg["exit_spec"])
            execution_spec(v["spec"],cfg)
            if not FIRST<=cfg["split"]<END:
                raise ValueError("invalid_split")
            return save(db,owner,"version",dict(v,settings=cfg))
        if op=="activate":
            fields(args,{"version"})
            read(db,owner,args["version"],"version")
            return save(db,owner,"activation",args)
        if op=="advance":
            return advance(db,store,owner,args,cancel)
        if op=="cancel":
            fields(args,{"active"})
            read(db,owner,args["active"],"activation")
            if _lock.acquire(False):
                try:
                    if _slot and _slot["identity"][:3]==(str(store.db_path),owner,args["active"]):
                        _slot.clear()
                finally:
                    _lock.release()
            return {"restart":0}
        if op=="run":
            fields(args,{"key"})
            return read(db,owner,args["key"],"run")
        if op=="branch":
            fields(args,{"symbol","parent","t","close"})
            prior=args["parent"]
            symbol=args["symbol"]
            parent=snapshot(db,owner,symbol,prior)
            edits=read(db,owner,prior,"branch")["edits"] if prior else []
            if len(edits)>=4:
                raise ValueError("branch_depth")
            updated=revise(parent,symbol,[dict(time=args["t"],close=args["close"])],END+len(edits)+1)
            return save(db,owner,"branch",dict(symbol=symbol,parent=prior,edits=edits+[[args["t"],args["close"]]],
                      source=updated["provenance"]["dataset_hash"],known_at=updated["revision"]["known_at"]))
        if op=="bars":
            fields(args,{"symbol","branch","tf","t"})
            tf,t=args["tf"],args["t"]
            if tf not in DURATIONS or type(t)!=int or not FIRST<=t<=END or t%900:
                raise ValueError("invalid_range")
            data=snapshot(db,owner,args["symbol"],args["branch"])
            series=data["instruments"][args["symbol"]]["series"]
            from bisect import bisect_right
            stop=bisect_right(series[tf],t,key=lambda b:b[0])
            return dict(source=data["provenance"]["dataset_hash"],rows=series[tf][max(0,stop-300):stop],
                        coverage={k:len(v) for k,v in series.items()},provider="ORBIT SIM extended",
                        known_at=data.get("revision",{}).get("known_at",t),end=t)
        if op in ("remember","cite"):
            fields(args,{"run","hash","t","event"}|({"text"} if op=="remember" else set()))
            run=read(db,owner,args["run"],"run")
            event=next((e for e in run["events"] if e["hash"]==args["hash"] and e["t"]==args["t"]
                        and e["event"]["id"]==args["event"]),None)
            if not event:
                raise RadarError("unknown_evidence",404)
            if op=="cite":
                return dict(evidence=event,source=run["source"],strategy=run["strategy"],
                            policy=run["policy"],model="BLOCKED_MODEL_ACCESS")
            if not isinstance(args["text"],str) or not 1<=len(args["text"].strip())<=320:
                raise ValueError("note_length")
            return save(db,owner,"note",args)
        raise ValueError("unsupported_history_action")
