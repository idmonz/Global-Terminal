"""Verify all three long SIM series without needing an account or any credential."""

from pathlib import Path
import tempfile
from time import perf_counter
from backend.api.orbit_quant_api import quant, feed_for
from backend.api.orbit_research import initialize
from lib.orbit_data import CRYPTO, digest
from lib.orbit_quant import DEFAULT, EXAMPLES, Experiment, contract
from lib.setup_radar import SetupRadar


def run(folder, symbol):
    start = perf_counter()
    path = folder / "test.db"
    initialize(SetupRadar(path))

    def req(op, **args):
        return quant(SetupRadar(path), "synthetic", op, args, lambda: False)

    s = dict(
        schema="4.0.0",
        history="60000",
        symbol=symbol,
        title="EMA crossover",
        formulas=EXAMPLES["EMA crossover"],
        policy=DEFAULT,
    )
    v = req("publish", spec=s)
    job = req("activate", study=v["key"])
    while job["status"] != "complete":
        count = [431, 1203, 4621, 3907, 4800][job["revision"] % 5]
        job = req("advance", job=job["key"], count=count, revision=job["revision"])
    print("checkpointed", symbol, perf_counter() - start, job["metrics"], flush=True)
    data = feed_for(symbol, "60000", ())
    assert data["source"] == job["source"] and job["version"] == contract(s)["version"]
    print("identity", symbol, job["source"], job["version"], flush=True)
    engine = Experiment(contract(s), data)
    points = {}
    for i in range(engine.total):
        row = engine.tick()
        if i in (0, 430, 431, 9999, 59231, 59999):
            points[i] = row
    assert engine.metrics() == job["metrics"] and job["metrics"]["trades"] > 0
    for i, row in points.items():
        page = req("page", job=job["key"], at=i)
        actual = page["rows"][i - page["first"]]
        assert actual.pop("trace") and actual == row
    print("PASS", symbol, digest(points), path.stat().st_size, flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        for symbol in CRYPTO:
            run(Path(tmp), symbol)
