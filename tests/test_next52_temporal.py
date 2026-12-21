from copy import deepcopy
import pytest
from lib.orbit_ast import checked, evaluator, example, CAPABILITIES31,ict_example,ict_dataset
from lib.orbit_data import read_dataset,epoch,digest


def test_invalid31():
    spec=ict_example()
    assert checked(spec)["spec"]==spec
    for change in [{"symbol":"USD"},{"funding":True},{"schema_version":"3.0.0"},{"cadence":"1h"}]:
        with pytest.raises(ValueError):
            checked(dict(spec,**change))
    leaf=spec["root"]["children"][0]
    for bad in [{"left":True},{"cooldown":float("nan")},{"kind":"OPEN_INTEREST"},{"tf":"m"},{"unit":"ticks"}]:
        with pytest.raises(ValueError):
            checked(dict(spec,root={**leaf,**bad}))
    cycle={"id":"bad","type":"all","children":[]}
    cycle["children"].append(cycle)
    with pytest.raises(ValueError):
        checked(dict(spec,root=cycle))
    assert CAPABILITIES31["limits"]["period"]==200


def test_witness_replays_286_exact_refs():
    data=read_dataset()
    legacy=evaluator(example(),data)
    original=legacy.replay(legacy.limit)
    assert digest([digest(x) for x in original])=="629a0b165a52d23ea10f8d1becfb14b81e9791f0e97936bdc0ed672c3369c343"
    engine=evaluator(dict(example(),schema_version="3.1.0"),data)
    ticks=engine.replay(engine.limit)
    assert [r["state"] for r in original]==[r["state"] for r in ticks]
    seen={}
    n=0
    for tick in ticks:
        t=epoch(tick["time"])
        nodes={x["id"]:x for x in tick["nodes"]}
        seen[t]=nodes
        if nodes["recent"]["state"]=="TRUE" and nodes["setup"]["state"]=="FALSE":
            n+=1
            w=nodes["recent"]["witness"]
            ref=w["match"]
            assert ref["matched_at"]==max(k for k in seen if seen[k]["setup"]["state"]=="TRUE")
            assert ref["hash"]==seen[ref["matched_at"]]["setup"]["evidence_hash"]
            assert ref["available_at"]<=ref["matched_at"]<t
            assert w["start"]==t-7*900 and w["count"]>=1
    assert n==286
    assert engine.step(engine.limit)==ticks[-1]


def test_ict_gold():
    data=ict_dataset()
    e=evaluator(ict_example(),data)
    positives=[r for r in e.replay(e.limit) if r["state"]=="TRUE"]
    assert len(positives)==1


def _tiny(values,missing=()):
    data=read_dataset()
    rows=data["instruments"]["BTCUSDT"]["series"]["15m"]
    for bar,p in zip(rows,values,strict=False):
        bar[1:5]=[p]*4
    times=[r[0] for r in rows[:len(values)]]
    data["instruments"]["BTCUSDT"]["series"]["15m"]=[r for i,r in enumerate(rows[:len(values)]) if i not in missing]
    data["provenance"]["dataset_hash"]=digest({k:v for k,v in data.items() if k!="provenance"})
    return data,times


def above(name,price):
    return {"id":name,"type":"compare","op":"above","children":[
        {"id":name+"a","type":"field_ref","field":"close","unit":"ticks","tf":"15m"},
        {"id":name+"b","type":"literal","value":price,"unit":"ticks"}]}


def tree(root):
    return dict(example(),schema_version="3.1.0",root=root)


def test_within_inclusive_gap_and_out_of_order_proofs():
    from lib.orbit_witness import resolve_witness
    from lib.orbit_history import partitions
    s=tree({"id":"w","type":"within","bars":3,"children":[above("ok",5)]})
    data,times=_tiny([1,7,9,4,3,1,3,8,2],missing=(6,))
    e=evaluator(s,data)
    ticks=e.replay(times[-1])
    assert [r["state"] for r in ticks]==["UNKNOWN","UNKNOWN","TRUE","TRUE","TRUE","FALSE","UNKNOWN","UNKNOWN","UNKNOWN"]
    w=ticks[3]["nodes"][-1]["witness"]
    assert (w["count"],w["start"],w["end"],w["missing"])==(2,times[1],times[3],0)
    assert w["match"]["matched_at"]==times[2]
    assert resolve_witness(e,w["match"])==ticks[2]
    with pytest.raises(ValueError):
        resolve_witness(e,dict(w["match"],hash="forged"))
    assert ticks[8]["nodes"][-1]["witness"]["missing"]==1
    for index in (8,2,5,4):
        assert e.step(times[index])==ticks[index]
    assert [x for batch in partitions(e,size=2,until=times[-1]) for x in batch]==ticks
    other=evaluator(s,data)
    assert [x for batch in partitions(other,size=2,after=times[2],until=times[-1]) for x in batch]==ticks[3:]


@pytest.mark.parametrize("prices,gaps,expected",[
    ([1,6,12],(),[(1,2)]),([1,6,6,6,12],(),[(1,4)]),([1,6,6,6,6,12],(),[]),
    ([1,12,1,6,12],(),[(3,4)]),([1,6,12,6,12],(),[(1,2)]),
    ([1,6,1,6,12],(),[(3,4)]),([1,6,1,12],(2,),[])])
def test_sequence_witness_boundaries(prices,gaps,expected):
    d,times=_tiny(prices,gaps)
    s=tree({"type":"sequence","id":"seq","bars":3,"children":[above("a",5),above("b",10)]})
    rows=evaluator(s,d).replay(times[-1])
    matches=[r["nodes"][-1]["witness"] for r in rows if r["state"]=="TRUE"]
    assert [(w["a"]["matched_at"],w["b"]["matched_at"]) for w in matches]==[(times[a],times[b]) for a,b in expected]
    assert all(1<=w["elapsed"]<=3 and w["consumed"]==w["a"]["hash"] for w in matches)


def test_cross_and_legacy_witness_parity():
    from lib.orbit_rules import draft
    from lib.orbit_ast import migrate
    from lib.orbit_strategy import TEMPLATE
    data=read_dataset()
    v2=draft(TEMPLATE,"rule-witness")
    v2["graph"]["nodes"][0]["op"]="crosses-above"
    end=epoch(data["clock"])
    held=[x for x in evaluator(v2,data).replay(end) if x["trace"][0]["state"]=="TRUE"]
    edge=tree({"id":"edge","type":"edge","children":[migrate(v2,"rule-wave")["root"]["children"][0]]})
    ticks=evaluator(edge,data).replay(end)
    cases=[epoch(x["time"]) for x in ticks if x["state"]=="TRUE"]
    assert len(held)==128 and sorted({epoch(x["trace"][0]["close_time"]) for x in held})==cases
    assert len(cases)==8
    first=cases[0]
    late=deepcopy(data)
    late["availability"]={"BTCUSDT":{str(first):[first,first+1,first+901]}}
    late["provenance"]["dataset_hash"]=digest({k:v for k,v in late.items() if k!="provenance"})
    e=evaluator(edge,late)
    delayed=e.replay(first+2700)
    assert [x["state"] for x in delayed[-4:]]==["UNKNOWN","UNKNOWN","TRUE","FALSE"]
    w=delayed[-2]["nodes"][-1]["witness"]["match"]
    assert w["origin"]==first and w["available_at"]==first+901 and w["matched_at"]==first+1800
    assert [x["state"] for x in delayed[:-4]]==[x["state"] for x in ticks[:len(delayed)-4]]


def test_required_unknown_and_nested_logic():
    data,times=_tiny([9,9,9],missing=(1,))
    s=tree({"id":"a","type":"any","children":[above("yes",1),
        {"id":"neg","type":"not","children":[{"id":"w","type":"within","bars":2,"children":[above("x",1)]}]}]})
    row=evaluator(s,data).step(times[-1])
    assert row["logic"]=="TRUE" and row["state"]=="UNKNOWN"


def test_ict_reversed_late_missing_and_expired_are_blocked():
    data=ict_dataset()
    t=epoch(data["clock"])-14*900
    s=ict_example()
    e=evaluator(s,data)
    row=e.step(t)
    assert row["state"]=="TRUE"
    assert [epoch(r["time"]) for r in e.replay(e.limit) if r["state"]=="TRUE"]==[t]
    assert all(r["available_at"] is None or epoch(r["available_at"])<=t for r in row["trace"])
    entry=row["nodes"][-2]["witness"]
    assert entry["elapsed"]==1
    incompatible=ict_example()
    incompatible["root"]["children"][-1]["children"][1]["ttl"]=1
    assert evaluator(incompatible,data).step(t)["state"]!="TRUE"
    reversed_order=ict_example()
    reversed_order["root"]["children"][-1]["children"].reverse()
    assert evaluator(reversed_order,data).step(t)["state"]!="TRUE"
    unconfirmed=ict_example()
    unconfirmed["root"]["children"][-1]["children"][0]["children"][1]["right"]=12
    assert evaluator(unconfirmed,data).step(t)["state"]!="TRUE"
    for mode in ("gap","late"):
        d=deepcopy(data)
        if mode=="gap":
            d["instruments"]["BTCUSDT"]["series"]["15m"].pop(-19)
        else:
            d["availability"]={"BTCUSDT":{str(t-1800):[t-1800,t,t+1]}}
        d["provenance"]["dataset_hash"]=digest({k:v for k,v in d.items() if k!="provenance"})
        assert evaluator(s,d).step(t)["state"]!="TRUE"
