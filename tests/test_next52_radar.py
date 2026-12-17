"""Snapshot keyset paging and owner boundaries on deterministic synthetic rows."""
import pytest
from lib.orbit_data import canonical,digest,iso
from lib.research_workspace_db import get_connection
from lib.setup_radar import SetupRadar,RadarError

def insert(s,owner,n,at=0):
    rows=[]
    with get_connection(s.db_path) as db:
        for i in range(at,at+n):
            key=digest([owner,i])
            t=s.end-(i%8)*900
            kind=("CONFIRMED","INVALIDATED","BLOCKED_DATA")[i%3]
            row={"id":key,"strategy":"rule-"+str(i%5),"symbol":"BTCUSDT" if i%2 else "ETHUSDT","kind":kind,
                 "time":iso(t),"run_mode":"LOCAL_OBSERVATION","activation":"setup_012345678901","revision":1}
            db.execute("INSERT INTO radar_event(owner,id,activation,t,kind,revision,body) VALUES(?,?,?,?,?,?,?)",
                       (owner,key,row["activation"],t,kind,1,canonical(row)))
            pinned=i%79==0
            db.execute("INSERT INTO radar_attention(owner,event,logical,pinned) VALUES(?,?,?,?)",(owner,key,key,pinned))
            rows.append((not pinned,{"BLOCKED_DATA":0,"CONFIRMED":1,"INVALIDATED":2}[kind],-t,key))
    return [r[-1] for r in sorted(rows)]

@pytest.mark.parametrize("n",[101,250,1000])
def test_whole_rank_stable_export(tmp_path,n):
    s=SetupRadar(tmp_path/"page.db")
    expected=insert(s,"A",n)
    first=s.page("A",None,100,{})
    assert first["count"]==n
    assert [r["id"] for r in first["items"]]==expected[:100]
    assert s.overview("A")["attention"]==first["items"]
    token=first["next"]
    with pytest.raises(RadarError):
        s.page("B",token,100,{})
    with pytest.raises(RadarError):
        s.page("A",token,100,{"read":"read"})
    s.inbox("A",expected[-1:],"ack")
    s.inbox("A",expected[-2:-1],"pin")
    insert(s,"A",1,n)
    # Reopen, then export older frozen snapshot. Inserts/pins/read cannot move any result.
    s=SetupRadar(s.db_path)
    all_rows=first["items"][:]
    while token:
        page=s.page("A",token,100,{})
        assert page["snapshot"]==first["snapshot"] and page["count"]==n
        all_rows.extend(page["items"])
        token=page["next"]
    assert [r["id"] for r in all_rows]==expected
    assert all(not r["read"] for r in all_rows)
    assert s.page("A",None,1,{"read":"read"})["items"][0]["id"]==expected[-1]
    assert s.page("A",None,1,{"read":"all"})["count"]==n+1
    assert s.page("A",None,1,{})["count"]==n
    s.inbox("A",expected[-1:],"unread")
    assert s.page("A",None,1,{})["count"]==s.overview("A")["attentionCount"]==n+1
    s.acknowledge("A",expected[-1])
    assert s.page("A",None,1,{"read":"read"})["count"]==1
    s.erase("B")
    assert s.page("A",first["next"],100,{})["items"]
    s.erase("A")
    with pytest.raises(RadarError):
        s.page("A",first["next"],100,{})

def test_filters_limits_and_cancellation(tmp_path):
    s=SetupRadar(tmp_path/"filter.db")
    insert(s,"A",1000)
    where={"mode":"LOCAL_OBSERVATION","symbol":"BTCUSDT","status":"BLOCKED_DATA","importance":"gap",
           "read":"unread","strategy":"rule-2","from":s.end-900*3,"until":s.end}
    rows=s.page("A",None,100,where)
    wanted={digest(["A",i]) for i in range(1000) if i%2 and i%3==2 and i%79 and i%5==2 and i%8<=3}
    assert wanted and {r["id"] for r in rows["items"]}==wanted
    assert not s.page("A",None,1,{"mode":"REPLAY"})["items"]
    for f in [{"owner":"B"},{"from":True},{"until":s.end+900},{"mode":"LIVE"},{"importance":"confidence"}]:
        with pytest.raises(RadarError):
            s.page("A",None,1,f)
    for size in [0,True,101]:
        with pytest.raises(RadarError):
            s.page("A",None,size,{})
    with pytest.raises(RadarError,match="cancelled"):
        s.page("A",None,1,{},cancel=lambda:True)

def test_http_owner_and_csrf(tmp_path):
    from fastapi.testclient import TestClient
    from backend.api.radar_local import local_app
    import hashlib
    db=tmp_path/"http.db"
    app=local_app(db)
    path="/api/account/radar"
    origin={"Origin":"http://testserver","X-Radar":"manual"}
    a,b=TestClient(app),TestClient(app)
    def open_at(client):
        return {**origin,"X-CSRF-Token":client.post(path,json={"action":"open"},headers=origin).json()["csrf"]}
    ha,hb=open_at(a),open_at(b)
    owner="guest/"+hashlib.sha256(a.cookies.get("gt_radar_guest").encode()).hexdigest()
    insert(SetupRadar(db),owner,101)
    q={"action":"attentionPage","cursor":None,"limit":25,"filters":{}}
    assert a.post(path,headers=origin,json=q).status_code==403
    assert a.post(path,headers=ha,json={**q,"owner":"B"}).status_code==422
    assert b.post(path,headers=hb,json=q).json()["items"]==[]
    token=a.post(path,headers=ha,json=q).json()["next"]
    assert b.post(path,headers=hb,json={**q,"cursor":token}).status_code==409
    assert a.post(path,headers=ha,json={**q,"cursor":token}).status_code==200


def test_ict_opt_in_prediction_trace_to_simulation(tmp_path):
    from fastapi.testclient import TestClient
    from scripts.radar52_qa import qa_app
    from lib.orbit_data import epoch
    from lib.orbit_ast import ict_example,ict_exit
    path="/api/account/radar"
    host="http://127.0.0.1:8052"
    app=qa_app(tmp_path/"proof.db",ict=True)
    c=TestClient(app,base_url=host)
    h={"X-Radar":"manual","Origin":host}
    for bad in ({"Origin":host+"/"},{"Origin":"http://127.0.0.1:8000"},{"Host":"127.0.0.1:8000"},{"Host":"testserver"}):
        assert c.post(path,headers={**h,**bad},json={"action":"open"}).status_code==403
    def command(action,**options):
        resp=c.post(path,headers=h,json={"action":action,**options})
        assert resp.status_code==200,resp.text[:150]
        return resp.json()
    h["X-CSRF-Token"]=command("open")["csrf"]
    page=command("list",before=0)
    assert len(page["qaFixture"]["series"]["15m"])==1440
    end=epoch(page["dataset"]["end"])
    version=command("validate",spec=ict_example())
    command("publish",version=version)
    replay=command("replay",version=version,until=end)
    event_time=end-14*900
    active=command("observe",version=version,cooldown=0,after=end-32*900,ttl=8)
    result=command("scanMode",bars=1440,until=end,policy="LOCAL_OBSERVATION")
    assert result["evaluated"]==32
    hits=command("attentionPage",cursor=None,limit=100,filters={"status":"CONFIRMED"})
    assert hits["count"]==1 and epoch(hits["items"][0]["time"])==event_time
    trace=command("trace",id=active["id"],t=event_time,revision=1)
    assert trace["truth"]=="TRUE" and trace["proof"]["cutoff"]==event_time
    assert any(n.get("witness") for n in trace["nodes"])
    policy={"cash":10000,"fraction_bps":5000,"fee_bps":10,"slippage_bps":5,"hold_bars":8,"split":end-86400,
            "exit_spec":ict_exit(),"risk":{"hold":False,"invalidate":False,"stop_bps":0,"take_bps":0}}
    lab=command("simulate",version=version["hash"],revision=None,until=end,settings=policy)
    run=lab["result"]
    assert run["trace_hash"]==replay["trace_hash"]
    assert run["ledger"][0]["trace_hash"]==trace["trace_hash"]
    assert run["ledger"][1]["time"]==end-11*900 and run["ledger"][1]["trigger"]=="EXIT_AST"
    assert run["metrics"]["trades"]==1
    assert command("simulate",version=version["hash"],revision=None,until=end,settings=policy)["key"]==lab["key"]
    other=TestClient(app,base_url=host)
    headers={"Origin":host,"X-Radar":"manual"}
    headers["X-CSRF-Token"]=other.post(path,headers=headers,json={"action":"open"}).json()["csrf"]
    assert other.post(path,headers=headers,json={"action":"record","key":lab["key"]}).status_code==404
    assert other.post(path,headers=headers,json={"action":"trace","id":active["id"],"revision":1,"t":event_time}).status_code==404
