"""Offline copy-on-write migration. The original DB is always the rollback target."""

import argparse
import sqlite3
from contextlib import closing
from pathlib import Path

from lib.setup_radar import SetupRadar


def clone(source: Path, target: Path, upgrade: bool = False):
    with closing(sqlite3.connect(source.resolve(strict=True).as_uri() + "?mode=ro", uri=True)) as origin:
        target.touch(exist_ok=False)
        with closing(sqlite3.connect(target)) as destination:
            origin.backup(destination)
            if destination.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("Invalid SQLite copy")
    if upgrade:
        SetupRadar(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("--upgrade", action="store_true")
    clone(**vars(parser.parse_args()))
