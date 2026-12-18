import json
import sqlite3

import pytest

from backend.api.orbit_history_api import END, FIRST, history
from backend.api.orbit_research import initialize
from lib.orbit_data import digest
from lib.orbit_revision import revise
from lib.orbit_ast import TreeEvaluator, ict_example, ict_dataset
from lib.setup_radar import RadarError, SetupRadar


def test_long_range_revision_isolation_and_backup(tmp_path):
    store=SetupRadar(tmp_path/"study.db")
    initialize(store)
    def call(op,who="A",**args):
        return history(store,who,op,args,lambda:False)
    info=call("open")
    q=dict(symbol="BTCUSDT",tf="15m",branch=None,t=FIRST+900)
    orig=call("bars",**q)
    assert len(orig["rows"])==2 and orig["coverage"]=={"15m":60000,"1h":15000,"4h":3750,"1d":625}
    edit=call("branch",symbol=q["symbol"],parent=None,t=q["t"],close=orig["rows"][-1][4]+1)
    assert orig==call("bars",**q)
    q.update(branch=edit["key"])
    assert call("bars",**q)["source"]!=orig["source"]
    with pytest.raises(RadarError):
        call("bars","B",**q)
    with pytest.raises(ValueError):
        call("bars",**dict(q,t=END+900))
    cfg=dict(cash=10000,fee_bps=10,slippage_bps=5,hold_bars=8,fraction_bps=5000,
             split=END-9000,exit_spec=None,risk=dict(stop_bps=500,take_bps=0,hold=False,invalidate=False))
    v=call("publish",spec=info["template"],settings=cfg)
    assert call("publish",spec=json.loads(json.dumps(v["spec"])),settings=cfg)==v
    with pytest.raises(RadarError):
        call("activate","B",version=v["key"])
    call("activate",version=v["key"])
    from contextlib import closing
    with closing(sqlite3.connect(store.db_path)) as src, closing(sqlite3.connect(tmp_path/"copy.db")) as dest:
        src.backup(dest)
        assert dest.execute("pragma integrity_check").fetchone()==("ok",)
    restored=SetupRadar(tmp_path/"copy.db")
    initialize(restored)
    snapshot=call("open")
    assert history(restored,"A","open",{},lambda:False)==snapshot
    print("backup",digest(snapshot))
    assert not call("open","B")["activations"]


def test_multigeneration_checkpoint_parity():
    base=ict_dataset()
    spec=dict(ict_example(),schema_version="3.2.0")
    original=TreeEvaluator(spec,base)
    first=END-90*900
    old=original.bars["15m"][first].close
    before=digest(original.step(END))
    for index in [1,2]:
        parent=base
        prior=original
        for depth in [1,2]:
            child=revise(parent,"BTCUSDT",[dict(time=first,close=old+index*10+depth),
                dict(time=first+3600,close=old+depth)],END+depth)
            full=TreeEvaluator(spec,child)
            resumed=TreeEvaluator(spec,child,prior=prior)
            assert resumed.history==full.history
            for tf in full.bars:
                assert full.bars[tf]==resumed.bars[tf]
            left=[digest(full.step(t)) for t in range(first,END+1,900)]
            right=[digest(resumed.step(t)) for t in range(first,END+1,900)]
            assert left==right
            print(index,depth,child["revision"]["affected"],digest(left))
            parent,prior=child,resumed
    assert digest(original.step(END))==before
