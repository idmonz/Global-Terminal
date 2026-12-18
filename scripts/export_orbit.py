"""Export ORBIT without touching legacy fixtures."""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from lib.orbit_data import CLOCK, ROOT, build, canonical

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--clock", default=CLOCK)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if (ROOT / "static/api-fixtures") in args.output.resolve().parents:
        parser.error("Legacy fixtures are read-only")
    data = build(args.clock)
    with args.output.open("xb") as f:
        f.write(canonical(data) + b"\n")
    print(data["clock"], data["provenance"]["dataset_hash"], len(data["instruments"]))
