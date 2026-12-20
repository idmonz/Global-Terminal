"""Closed SIM replay. Uses ephemeral storage and no external services."""
from pathlib import Path
from tempfile import TemporaryDirectory
from backend.api.orbit_quant_api import linked, quant
from backend.api.orbit_research import initialize
from lib.orbit_data import CRYPTO, digest
from lib.orbit_quant import DEFAULT, Experiment, contract
from lib.setup_radar import SetupRadar


def replay(folder, symbol):
    path = folder / "study.db"
    initialize(SetupRadar(path))

    def req(op, **args):
        return quant(SetupRadar(path), "synthetic", op, args, lambda: False)

    peer = "btc" if symbol == "ETHUSDT" else "eth"
    spec = dict(
        schema="4.1.0",
        history="60000",
        symbol=symbol,
        title="Relative momentum",
        modules={"fn_gap": "ema(src,length) - sma(src,length)"},
        formulas=dict(
            relative=f"close / {peer}_close()",
            pulse="fn_gap(relative,12)",
            entry="vote(3, pulse>0, close>open, volume>0, rsi(close,14)>50)",
            exit="pulse<0",
        ),
        policy=DEFAULT,
    )
    study = contract(spec)
    pub = req("publish", spec=spec)
    root = req("activate", study=pub["key"])

    def reconcile(job):
        data = linked(study, "60000", tuple(map(tuple, job["edits"])))
        oracle = Experiment(study, data)
        points = {}
        while job["offset"] < 60000:
            if job["revision"] == 1:
                for op in ("pause", "resume"):
                    job = req(op, job=job["key"], revision=job["revision"])
            job = req("advance", job=job["key"], count=(431, 4177, 4800)[job["revision"] % 3],
                      revision=job["revision"])
            assert data["source"] == job["source"] and study["version"] == job["version"]
            for i in range(oracle.metrics()["bars"],job["offset"]):
                tick = oracle.tick()
                if i in (0,430,431,9998,9999,10000,59999):
                    points[i] = tick
            assert oracle.metrics() == job["metrics"], (symbol,job["offset"],job["metrics"])
            print("checkpoint",symbol,job["offset"],job["metrics"]["trace"],job["metrics"]["ledger"])
        for i,expected in points.items():
            page = req("page",job=job["key"],at=i)
            actual = page["rows"][i-page["first"]]
            assert actual.pop("trace") and actual == expected, (symbol,i)
        print("result",symbol,job["edits"],job["source"],job["version"],job["metrics"],flush=True)
        return job

    parent = reconcile(root)
    stamp = parent["first"] + 9999 * 900
    row = linked(study, "60000", ())["series"]["15m"][stamp]
    step = 1 if row.high > row.close else -1
    prior = {}
    for delta in (step, step * 2):
        if not row.low <= row.close + delta <= row.high:
            delta = -step
        branch = reconcile(req("branch", job=parent["key"], t=stamp, delta=delta))
        assert branch["source"] != parent["source"] and branch["source"] not in prior
        assert branch["parent"] == parent["key"] and req("run",job=parent["key"]) == parent
        assert all(req("run",job=v["key"]) == v for v in prior.values())
        prior[branch["source"]] = branch
    print("preserved",symbol,digest(parent),digest(prior),flush=True)


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        for asset in CRYPTO:
            replay(Path(tmp),asset)
