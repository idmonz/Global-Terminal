"""Network-free verification of the complete manual API replay. Run as a module."""
import json
from pathlib import Path
import tempfile
import time

from backend.api.orbit_history_api import END, history
from backend.api.orbit_research import initialize
from lib.orbit_data import canonical, digest
from lib.setup_radar import SetupRadar


def run(root):
    store=SetupRadar(root/"test.db")
    initialize(store)
    def request(op,**args):
        return history(store,"example",op,args,lambda: False)
    info=request("open")
    v=request("publish",spec=info["template"],settings=dict(split=END-12000*900,cash=10000,
        fraction_bps=5000,fee_bps=10,slippage_bps=5,hold_bars=8,exit_spec=info["exit"],
        risk=dict(stop_bps=500,take_bps=0,hold=False,invalidate=False)))
    a=request("activate",version=v["key"])
    offset=0
    started=time.monotonic()
    for _ in range(31):
        r=request("advance",active=a["key"],branch=None,offset=offset)
        offset=r["done"]
        print(json.dumps(dict(seconds=time.monotonic()-started,done=offset,
                         bytes=len(canonical(r)),hash=digest(r))),flush=True)
        if offset==info["count"]:
            break
    assert offset==60000 and r["funnel"]["UNKNOWN"]==959 and not r["metrics"]["conditions"]
    print(json.dumps({k:r[k] for k in ("funnel","segments","metrics","trace","ledger_hash","policy","source")}))
    assert request("run",key=r["key"])["trace"]==r["trace"]
    evt=r["events"][-1]
    ref=dict(run=r["key"],hash=evt["hash"],event=evt["event"]["id"],t=evt["t"])
    request("remember",text="Synthetic check",**ref)
    assert request("cite",**ref)["evidence"]==evt
    print("PASS database bytes",store.db_path.stat().st_size)


if __name__=="__main__":
    with tempfile.TemporaryDirectory() as temp:
        run(Path(temp))
