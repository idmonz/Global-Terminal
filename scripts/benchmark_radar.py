"""Run as python -m scripts.benchmark_radar. No application storage."""

import json
import math
import os
import platform
import statistics
import tempfile
from pathlib import Path
from time import perf_counter

from lib.orbit_data import CRYPTO, read_dataset
from lib.orbit_strategy import TEMPLATE, validate_spec
from lib.setup_radar import RadarError, SetupRadar


def peak_kib():
    if os.name == "nt":
        import ctypes as c

        # PROCESS_MEMORY_COUNTERS starts with cb, PageFaultCount, PeakWorkingSetSize.
        fields = (c.c_size_t * 12)()
        handle = c.c_void_p(-1)
        if not c.windll.psapi.GetProcessMemoryInfo(handle, c.byref(fields), c.sizeof(fields)):
            raise OSError("process memory unavailable")
        return fields[8 // c.sizeof(c.c_size_t)] // 1024
    import resource

    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss


def measure(n=5, *, ast=False):
    runs = []
    data = read_dataset()
    for i in range(n):
        with tempfile.TemporaryDirectory() as root:
            db = Path(root) / "research.db"
            repo = SetupRadar(db, data)
            for j, symbol in enumerate(CRYPTO, 1):
                if ast:
                    from lib.orbit_ast import checked, example

                    version = repo.publish(
                        "research",
                        checked(dict(example(), symbol=symbol, strategy_id="rule-" + symbol.lower())),
                    )
                else:
                    version = validate_spec(dict(TEMPLATE, symbol=symbol, version=j))
                repo.activate("research", version, 0)
            start = perf_counter()
            try:
                repo.scan("research", 1440, cancel=lambda start=start: perf_counter() - start > 0.06)
            except RadarError as error:
                assert error.code == "cancelled"
            assert all(a["cursor"] is None for a in repo.overview("research")["items"])
            cancelled = perf_counter() - start
            start = perf_counter()
            result = repo.scan("research", 1440)
            elapsed = perf_counter() - start
            assert result["evaluated"] == 4320
            reopened = SetupRadar(db, data)
            start = perf_counter()
            retry = reopened.scan("research", 1440)
            assert retry["dedup"] == 3 and retry["events"] == 0
            runs.append(
                {
                    "seconds": elapsed,
                    "retry_seconds": perf_counter() - start,
                    "cancel_seconds": cancelled,
                    "peak_process_KiB": peak_kib(),
                    "db_bytes": db.stat().st_size,
                    "scan": result,
                }
            )
    samples = sorted(x["seconds"] for x in runs)
    print(
        json.dumps(
            {
                "N": n,
                "strategy": "v3 three-frame" if ast else "v1 8/12",
                "platform": platform.system(),
                "python": platform.python_version(),
                "symbols": CRYPTO,
                "p50": statistics.median(samples),
                "p95_nearest_rank": samples[math.ceil(0.95 * n) - 1],
                "samples": runs,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ast", action="store_true", help="Measure three-frame v3 on the same 4,320 closes")
    measure(ast=parser.parse_args().ast)
