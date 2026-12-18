"""Temporal proofs for the v3.1 decorator on the existing state machine.

References are to immutable node evaluations. Nested proofs are traversed
one edge at a time, never recursively copied into each Radar row.
"""
from collections import deque

from .orbit_data import digest,epoch


class Witnesses:
    def __init__(self,engine):
        self.engine=engine
        self.buffers={}
        self.pending={}
        self.current={}
        self.details={}

    def record(self,node,state,t,deps):
        e=self.engine
        key=node["id"]
        kind=node["type"]
        children=[self.current[c["id"]] for c in node.get("children",[]) if c["id"] in self.current]
        source_ids=[p["data_id"] for p in deps if p["available_at"]]
        known=max([epoch(p["available_at"]) for p in deps if p["available_at"]]+[0])
        origins=[epoch(p["close_time"]) for p in deps if p["available_at"]]
        if kind=="structure" and deps[0]["actual"]:
            evt=deps[0]["actual"].get("event")
            if evt:
                origins=[evt["origin"]]
        witness=None
        if kind in ("within","sequence","edge","state"):
            count=node.get("bars",1)
            witness={"policy":kind.upper()+"_V1","start":t-(count-1)*e.cadence,
                     "end":t,"cadence":e.cadence,"expected":count,"observed":1,
                     "missing":int(state=="UNKNOWN"),"current":children[0]["state"],
                     "count":int(state=="TRUE")}
            child=children[0]
            if kind=="within":
                q=self.buffers.setdefault(key,deque(maxlen=count))
                q.append(child)
                matches=[x for x in q if x["state"]=="TRUE"]
                missing=count-len(q)+sum(x["state"]=="UNKNOWN" for x in q)
                witness.update(inclusion="closed",selection="latest",observed=len(q),missing=missing,
                       count=len(matches),match=matches[-1] if matches else None)
                if matches:
                    origins=[matches[-1]["origin"]]
                    known=max(known,matches[-1]["available_at"])
            elif kind=="sequence":
                a=self.pending.get(key)
                witness.update(start=t-count*e.cadence,ordering="1..N/latest/consume",current=children[1]["state"])
                if state=="TRUE":
                    witness.update(a=a,b=children[1],match=children[1],consumed=a["hash"],
                              elapsed=(t-a["matched_at"])//e.cadence)
                    origins=[a["origin"]]
                elif state=="UNKNOWN":
                    witness.update(reset="missing")
                elif e.windows.get(key)==t:
                    self.pending[key]=child
                    witness.update(a=child,reset="armed" if a is None else "rearmed")
                elif key in e.windows:
                    witness["a"]=a
                else:
                    witness.update(reset="expired" if a else "idle")
                if "a" in witness:
                    witness["expires"]=witness["a"]["matched_at"]+count*e.cadence
                if key not in e.windows:
                    self.pending.pop(key,None)
            elif state=="TRUE":
                witness.update(match=child)
        if e.branch:
            known=max(known,e.branch["known_at"])
        # The source digest pins the entire dataset, including indicator history.
        certificate=[e.version,e.semantic,e.source,e.revision,t,key,state,source_ids,
                     [x["hash"] for x in children],witness]
        self.current[key]={"node":key,"state":state,"matched_at":t,"origin":min(origins,default=t),
                           "available_at":known or None,"hash":digest(certificate),"sources":source_ids}
        if witness:
            self.details[key]=witness

    def attach(self,result,t):
        from .orbit_ast import ENGINE31
        e=self.engine
        for n in result["nodes"]:
            key=n["id"]
            if key in self.current:
                n["evidence_hash"]=self.current[key]["hash"]
            if key in self.details:
                n["witness"]=self.details[key]
        result.update(engine=ENGINE31,proof={"semantic":e.semantic,"version":e.spec["version"],
            "dataset":e.source,"revision":e.revision,"cutoff":t,"cadence":e.cadence,
            "quality":"MISSING" if result["state"]=="UNKNOWN" else "SIM"})
        self.current={}
        self.details={}


def resolve_witness(engine,ref):
    """Caller selects an authorized immutable engine. Reject a mismatched or forged link."""
    if type(ref)!=dict or type(ref.get("matched_at"))!=int:
        raise ValueError("invalid_witness")
    result=engine.step(ref["matched_at"])
    node=next((x for x in result["nodes"] if x["id"]==ref.get("node")),None)
    if not node or not ref.get("hash") or node.get("evidence_hash")!=ref["hash"]:
        raise ValueError("invalid_witness")
    return result
